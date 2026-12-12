import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Sparkles,
  RefreshCw,
  FileText,
  AlertTriangle,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  Check,
  Cpu,
} from 'lucide-react';
import {
  api,
  type AiStatus,
  type CertificateDetails,
  type CertificateTemplate,
  type CertificateType,
} from '../services/api';
import { apiErrorMessage } from '../services/apiErrors';
import { useAuth } from '../contexts/AuthContext';
import { useWallet } from '../contexts/WalletContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { cn } from '../lib/utils';

/** State handed to the Issue page; the PDF then follows the normal hash → draft → wallet flow. */
export interface AiGeneratedHandoff {
  file: File;
  certificateId: string;
}

const CERTIFICATE_TYPES: { value: CertificateType; label: string }[] = [
  { value: 'completion', label: 'Course Completion' },
  { value: 'achievement', label: 'Achievement' },
  { value: 'participation', label: 'Participation' },
  { value: 'merit', label: 'Merit' },
  { value: 'degree', label: 'Degree' },
];

const TEMPLATES: { value: CertificateTemplate; label: string; hint: string }[] = [
  { value: 'classic', label: 'Classic', hint: 'Serif, framed border' },
  { value: 'modern', label: 'Modern', hint: 'Sans-serif, side band' },
];

const AI_ERRORS: Record<string, string> = {
  AI_UNAVAILABLE: 'The local AI service (Ollama) is not reachable. Start Ollama and try again.',
  AI_MODEL_MISSING: 'The configured Ollama model is not installed. Pull it with `ollama pull <model>` and try again.',
  AI_TIMEOUT: 'The AI model took too long to respond. Try again, or use a smaller model.',
  AI_OUTPUT_INVALID: 'The AI returned unusable text. Click Generate again.',
  AI_FAILED: 'The AI service returned an error. Try again.',
  VALIDATION_ERROR: 'Some fields are missing or invalid. Check the details and try again.',
};

function aiError(err: unknown, fallback: string) {
  const code = (err as { code?: string } | null)?.code;
  return (code && AI_ERRORS[code]) || apiErrorMessage(err, fallback);
}

function randomCertificateId() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fileNameFor(name: string) {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'certificate';
  return `${slug}-certificate.pdf`;
}

const inputClass =
  'mt-1 block w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors';

export default function AiGenerate() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { isCorrectNetwork } = useWallet();

  const [details, setDetails] = useState<CertificateDetails>(() => ({
    institutionName: 'Indian Institute of Information Technology, Lucknow',
    recipientName: '',
    certificateType: 'completion',
    courseOrEvent: '',
    issueDate: new Date().toISOString().slice(0, 10),
    grade: '',
    signatoryName: '',
    signatoryTitle: '',
    notes: '',
    template: 'classic',
  }));
  const [title, setTitle] = useState('');
  const [citation, setCitation] = useState('');
  const [model, setModel] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [hasWording, setHasWording] = useState(false);

  const [pdf, setPdf] = useState<Blob | null>(null);
  const [approved, setApproved] = useState(false);
  const [certificateId] = useState(randomCertificateId);

  const [status, setStatus] = useState<AiStatus | null>(null);
  const [generating, setGenerating] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewUrl = useMemo(() => (pdf ? URL.createObjectURL(pdf) : null), [pdf]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  useEffect(() => {
    if (!isAuthenticated || !isCorrectNetwork) return;
    let active = true;
    api.ai.status().then((s) => { if (active) setStatus(s); }).catch(() => {});
    return () => { active = false; };
  }, [isAuthenticated, isCorrectNetwork]);

  // Any change to the content invalidates the preview and the issuer's approval.
  const invalidatePreview = () => {
    setPdf(null);
    setApproved(false);
  };
  const update = <K extends keyof CertificateDetails>(key: K, value: CertificateDetails[K]) => {
    setDetails((d) => ({ ...d, [key]: value }));
    invalidatePreview();
  };

  // Optional fields are omitted rather than sent empty (the backend rejects empty strings).
  const payload = (): CertificateDetails => ({
    ...details,
    grade: details.grade?.trim() || undefined,
    notes: details.notes?.trim() || undefined,
  });

  const requiredFilled =
    details.institutionName.trim() &&
    details.recipientName.trim() &&
    details.courseOrEvent.trim() &&
    details.signatoryName.trim() &&
    details.signatoryTitle.trim() &&
    details.issueDate;

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!requiredFilled) {
      setError('Fill in all required fields before generating.');
      return;
    }
    try {
      setGenerating(true);
      setError(null);
      const res = await api.ai.generateText(payload());
      setTitle(res.title);
      setCitation(res.citation);
      setModel(res.model);
      setWarnings(res.warnings);
      setHasWording(true);
      invalidatePreview();
    } catch (err) {
      setError(aiError(err, 'Failed to generate certificate text.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleRender = async () => {
    try {
      setRendering(true);
      setError(null);
      const blob = await api.ai.renderPdf({ ...payload(), title: title.trim(), citation: citation.trim(), certificateId });
      setPdf(blob);
      setApproved(false);
    } catch (err) {
      setError(aiError(err, 'Failed to render the certificate PDF.'));
    } finally {
      setRendering(false);
    }
  };

  const handleContinue = () => {
    if (!pdf || !approved) return;
    const file = new File([pdf], fileNameFor(details.recipientName), { type: 'application/pdf' });
    const handoff: AiGeneratedHandoff = { file, certificateId };
    navigate('/issue', { state: { aiGenerated: handoff } });
  };

  if (!isAuthenticated || !isCorrectNetwork) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center">
        <Card className="p-8">
          <ShieldCheck className="h-12 w-12 text-slate-400 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-slate-900">Issuer Authorization Required</h2>
          <p className="mt-2 text-sm text-slate-500">
            Connect your issuer wallet and sign in before generating certificates.
          </p>
          <div className="mt-6">
            <Button onClick={() => navigate('/dashboard')} variant="outline" size="sm">
              Return to Dashboard
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const step = pdf ? 3 : hasWording ? 2 : 1;
  const steps = [
    { number: 1, name: 'Details' },
    { number: 2, name: 'AI Wording & Review' },
    { number: 3, name: 'Preview & Approve' },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-12">
      <div>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 mb-3 transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-brand-600" />
            AI-Assisted Certificate
          </h1>
          <AiStatusBadge status={status} />
        </div>
        <p className="mt-1 text-xs sm:text-sm text-slate-500">
          A local AI model (Ollama) drafts the wording, you review and edit it, and the PDF is rendered from an
          approved template. Nothing is issued until you sign the blockchain transaction yourself.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-4">
        {steps.map((s, idx) => (
          <div key={s.number} className="flex items-center gap-2">
            <div
              className={cn(
                'h-6 w-6 rounded-full flex items-center justify-center text-xs font-semibold',
                step === s.number
                  ? 'bg-brand-600 text-white'
                  : step > s.number
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-400'
              )}
            >
              {step > s.number ? <Check className="h-3.5 w-3.5" /> : s.number}
            </div>
            <span className={cn('text-xs font-medium hidden sm:inline', step === s.number ? 'text-slate-900 font-semibold' : 'text-slate-400')}>
              {s.name}
            </span>
            {idx < steps.length - 1 && <ChevronRight className="h-4 w-4 text-slate-300 ml-2 hidden sm:inline" />}
          </div>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 border border-rose-200 p-4 flex items-start gap-3 text-rose-800">
          <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <span className="font-semibold">Error: </span>
            {error}
          </div>
        </div>
      )}

      {/* Step 1: details */}
      <Card className="shadow-xs">
        <form onSubmit={handleGenerate} className="p-6 sm:p-8 space-y-5">
          <h2 className="text-sm font-semibold text-slate-900 uppercase tracking-wide">1. Certificate details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Institution name" required className="sm:col-span-2">
              <input aria-label="Institution name" className={inputClass} value={details.institutionName} maxLength={120}
                onChange={(e) => update('institutionName', e.target.value)} />
            </Field>
            <Field label="Recipient name" required>
              <input aria-label="Recipient name" className={inputClass} value={details.recipientName} maxLength={100}
                onChange={(e) => update('recipientName', e.target.value)} placeholder="e.g. Asha Verma" />
            </Field>
            <Field label="Certificate type" required>
              <select aria-label="Certificate type" className={inputClass} value={details.certificateType}
                onChange={(e) => update('certificateType', e.target.value as CertificateType)}>
                {CERTIFICATE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Course / event" required className="sm:col-span-2">
              <input aria-label="Course or event" className={inputClass} value={details.courseOrEvent} maxLength={160}
                onChange={(e) => update('courseOrEvent', e.target.value)} placeholder="e.g. Blockchain Fundamentals" />
            </Field>
            <Field label="Issue date" required>
              <input aria-label="Issue date" type="date" className={inputClass} value={details.issueDate}
                onChange={(e) => update('issueDate', e.target.value)} />
            </Field>
            <Field label="Grade / distinction">
              <input aria-label="Grade" className={inputClass} value={details.grade} maxLength={80}
                onChange={(e) => update('grade', e.target.value)} placeholder="Optional, e.g. A+" />
            </Field>
            <Field label="Signatory name" required>
              <input aria-label="Signatory name" className={inputClass} value={details.signatoryName} maxLength={80}
                onChange={(e) => update('signatoryName', e.target.value)} placeholder="e.g. Dr. R. Sharma" />
            </Field>
            <Field label="Signatory title" required>
              <input aria-label="Signatory title" className={inputClass} value={details.signatoryTitle} maxLength={80}
                onChange={(e) => update('signatoryTitle', e.target.value)} placeholder="e.g. Head of Department" />
            </Field>
            <Field label="Highlights for the AI" className="sm:col-span-2" hint="Optional facts the wording may mention. The AI is told to use only what you enter.">
              <textarea aria-label="Highlights" className={cn(inputClass, 'min-h-[72px]')} value={details.notes} maxLength={500}
                onChange={(e) => update('notes', e.target.value)} placeholder="e.g. Built a smart-contract based voting system as the final project" />
            </Field>
          </div>

          <div>
            <span className="block text-sm font-semibold text-slate-800">Approved template</span>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {TEMPLATES.map((t) => (
                <button key={t.value} type="button" onClick={() => update('template', t.value)}
                  className={cn('rounded-lg border p-3 text-left transition-colors cursor-pointer',
                    details.template === t.value ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300')}>
                  <span className="block text-sm font-semibold text-slate-900">{t.label}</span>
                  <span className="block text-xs text-slate-500">{t.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" isLoading={generating} loadingText="Generating with AI…"
              leftIcon={hasWording ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}>
              {hasWording ? 'Regenerate Wording' : 'Generate Wording with AI'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Step 2: review wording */}
      {hasWording && (
        <Card className="shadow-xs">
          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 uppercase tracking-wide">2. Review AI wording</h2>
              {model && (
                <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 border border-violet-200 px-2 py-0.5 text-[11px] font-medium text-violet-800">
                  <Sparkles className="h-3 w-3" /> AI-generated by {model}. Edit freely.
                </span>
              )}
            </div>

            {warnings.length > 0 && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-amber-900 text-sm space-y-1">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-600" /> Please double-check
                </div>
                <ul className="list-disc pl-6 text-xs space-y-0.5">
                  {warnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              </div>
            )}

            <Field label="Certificate title" required>
              <input aria-label="Certificate title" className={inputClass} value={title} maxLength={80}
                onChange={(e) => { setTitle(e.target.value); invalidatePreview(); }} />
            </Field>
            <Field label="Citation" required hint={`${citation.length}/700 characters`}>
              <textarea aria-label="Citation" className={cn(inputClass, 'min-h-[120px] leading-relaxed')} value={citation} maxLength={700}
                onChange={(e) => { setCitation(e.target.value); invalidatePreview(); }} />
            </Field>

            <div className="flex justify-end">
              <Button onClick={handleRender} isLoading={rendering} loadingText="Rendering PDF…" variant="navy"
                disabled={!title.trim() || !citation.trim()} leftIcon={<FileText className="h-4 w-4 text-brand-400" />}>
                {pdf ? 'Re-render Preview' : 'Render PDF Preview'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Step 3: preview and approve */}
      {pdf && previewUrl && (
        <Card className="shadow-xs">
          <div className="p-6 sm:p-8 space-y-5">
            <h2 className="text-sm font-semibold text-slate-900 uppercase tracking-wide">3. Preview & approve</h2>
            <iframe title="Certificate preview" src={previewUrl} className="w-full aspect-[842/595] rounded-lg border border-slate-200 bg-slate-100" />
            <div className="text-xs text-slate-500 font-mono break-all">Certificate ID: {certificateId}</div>

            <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4 cursor-pointer">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={approved}
                onChange={(e) => setApproved(e.target.checked)} aria-label="I approve this certificate" />
              <span className="text-sm text-slate-700">
                I have reviewed this certificate and confirm that every detail is correct. I understand that the AI
                only drafted the wording and that I am responsible for the document I issue.
              </span>
            </label>

            <div className="flex justify-end">
              <Button onClick={handleContinue} disabled={!approved} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                Continue to Hash & Sign
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function Field({ label, required, hint, className, children }: {
  label: string; required?: boolean; hint?: string; className?: string; children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <span className="block text-sm font-semibold text-slate-800">
        {label} {required && <span className="text-rose-500">*</span>}
      </span>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

function AiStatusBadge({ status }: { status: AiStatus | null }) {
  if (!status) return null;
  const ready = status.available && status.modelInstalled;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium',
        ready ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
      )}
      title={ready ? 'Local Ollama model is ready' : 'Start Ollama and pull the model'}
    >
      <Cpu className="h-3.5 w-3.5" />
      {!status.available
        ? 'Ollama offline'
        : !status.modelInstalled
        ? `Model ${status.model} not pulled`
        : `Ollama · ${status.model}`}
    </span>
  );
}
