import React, { useState, useRef, useEffect } from 'react';
import { api } from '../services/api';
import { 
  Search, 
  Upload, 
  FileText, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  Clock, 
  WifiOff, 
  X, 
  ShieldCheck, 
  Copy, 
  Check, 
  HelpCircle, 
  ScanSearch,
  ChevronDown,
  Hash, 
  User, 
  Shield, 
  Layers, 
  Building2,
  CalendarClock,
  FileBadge
} from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Skeleton } from '../components/ui/Skeleton';
import { Card } from '../components/ui/Card';

export default function Verify() {
  // QR codes on college documents open /?id=<certificate ID>; that lookup runs automatically.
  const linkedId = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('id');
  const [certId, setCertId] = useState(linkedId && /^0x[0-9a-fA-F]{64}$/.test(linkedId) ? linkedId : '');
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestVersion = useRef(0);

  const invalidateResult = () => {
    requestVersion.current++;
    setResult(null);
    setError(null);
    setIsLoading(false);
  };

  const changeCertificateId = (value: string) => {
    invalidateResult();
    setCertId(value);
  };

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const validateAndSetFile = (selectedFile: File) => {
    invalidateResult();
    if (selectedFile.size > 10 * 1024 * 1024) {
      setError('File exceeds 10 MiB limit. Please select a smaller PDF.');
      return false;
    }
    if (selectedFile.type !== 'application/pdf' && !selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setError('Unsupported format. Only authentic PDF documents (.pdf) can be verified.');
      return false;
    }
    setFile(selectedFile);
    setError(null);
    return true;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleVerify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmedId = certId.trim();
    if (!trimmedId) {
      setError('Certificate ID is required to look up records on the registry');
      return;
    }

    const version = ++requestVersion.current;
    const submittedFile = file;
    try {
      setIsLoading(true);
      setError(null);
      setResult(null);

      let res;
      if (submittedFile) {
        res = await api.certificates.verifyPdf(trimmedId, submittedFile);
      } else {
        res = await api.certificates.verify(trimmedId);
      }
      if (version !== requestVersion.current) return;
      if (res?.certificateId && res.certificateId.toLowerCase() !== trimmedId.toLowerCase()) {
        throw new Error('The verification response does not match the submitted certificate ID.');
      }
      setResult({
        ...res,
        certificateId: trimmedId,
        mode: submittedFile ? 'pdf' : 'id',
        status: res?.reason === 'CONFIRMATION_PENDING' || res?.transactionStatus === 'CONFIRMATION_PENDING'
          ? 'CONFIRMATION_PENDING' : res?.status,
      });
    } catch (err: any) {
      if (version === requestVersion.current) setError(err.message || 'Verification failed. The network or registry could not be queried.');
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  };

  const autoVerified = useRef(false);
  useEffect(() => {
    if (autoVerified.current || !certId) return;
    autoVerified.current = true;
    void handleVerify();
    // Runs once for a scanned link; later edits use the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusConfig: Record<string, {
    badgeStatus: 'VALID' | 'MODIFIED' | 'REVOKED' | 'UNKNOWN' | 'UNAVAILABLE' | 'CONFIRMATION_PENDING' | 'EXPIRED' | 'PENDING_APPROVAL';
    title: string;
    description: string;
    headerBg: string;
    icon: React.ComponentType<{ className?: string }>;
    accentColor: string;
  }> = {
    VALID: {
      badgeStatus: 'VALID',
      title: result?.mode === 'pdf' && result?.documentMatch === true ? 'Authentic Certificate' : 'Certificate Record Found',
      description: result?.mode === 'pdf' && result?.documentMatch === true
        ? 'This PDF is exactly the file the department signed, and it has not been revoked.'
        : result?.mode === 'pdf'
          ? 'This ID belongs to a genuine, unrevoked document, but the uploaded PDF could not be matched to it.'
          : 'This ID belongs to a genuine document that has not been revoked. This ID lookup does not establish that a PDF matches the stored hash.',
      headerBg: 'bg-emerald-50 ring-emerald-200',
      icon: CheckCircle2,
      accentColor: 'text-emerald-600',
    },
    MODIFIED: {
      badgeStatus: 'MODIFIED',
      title: 'Tampered Document',
      description: 'This PDF is not the file the department signed. It has been changed after signing, so do not trust it.',
      headerBg: 'bg-amber-50 ring-amber-200',
      icon: AlertTriangle,
      accentColor: 'text-amber-600',
    },
    REVOKED: {
      badgeStatus: 'REVOKED',
      title: 'Revoked Certificate',
      description: 'This document was issued, but the college has since cancelled it.',
      headerBg: 'bg-rose-50 ring-rose-200',
      icon: XCircle,
      accentColor: 'text-rose-600',
    },
    UNKNOWN: {
      badgeStatus: 'UNKNOWN',
      title: 'Certificate Not Found',
      description: 'No document with this ID was found. Check the ID for typing mistakes.',
      headerBg: 'bg-slate-50 ring-slate-200',
      icon: HelpCircle,
      accentColor: 'text-slate-600',
    },
    UNAVAILABLE: {
      badgeStatus: 'UNAVAILABLE',
      title: 'Registry Unavailable',
      description: 'The blockchain could not be reached right now. Please try again in a moment.',
      headerBg: 'bg-orange-50 ring-orange-200',
      icon: WifiOff,
      accentColor: 'text-orange-600',
    },
    EXPIRED: {
      badgeStatus: 'EXPIRED',
      title: 'Document Expired',
      description: 'This document was genuinely issued, but its validity period has ended. Ask the student for a freshly issued copy.',
      headerBg: 'bg-slate-50 ring-slate-300',
      icon: Clock,
      accentColor: 'text-slate-600',
    },
    PENDING_APPROVAL: {
      badgeStatus: 'PENDING_APPROVAL',
      title: 'Awaiting Department Approvals',
      description: 'The issuing department has signed this document, but not every required department has approved it yet. It is not valid until they do.',
      headerBg: 'bg-amber-50 ring-amber-200',
      icon: Clock,
      accentColor: 'text-amber-600',
    },
    CONFIRMATION_PENDING: {
      badgeStatus: 'CONFIRMATION_PENDING',
      title: 'Pending Confirmation',
      description: 'The certificate transaction has been submitted to the blockchain network and is awaiting final block confirmation.',
      headerBg: 'bg-sky-50 ring-sky-200',
      icon: Clock,
      accentColor: 'text-sky-600',
    },
  };

  const formatValidUntil = (seconds: number) =>
    new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-12 animate-fade-up">
      {/* Page Header */}
      <div className="text-center space-y-3 pt-2 sm:pt-6">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-linear-to-br from-brand-600 to-violet-600 text-white shadow-lg shadow-brand-600/25">
          <ScanSearch className="h-7 w-7" />
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900">Verify a document</h1>
        <p className="max-w-xl mx-auto text-sm sm:text-base text-slate-500">
          Check that a college document is genuine, unchanged and still valid. Scanning the QR code on the document opens this page automatically.
        </p>
      </div>

      <Card className="overflow-hidden">
        <form onSubmit={handleVerify}>
          <div className="p-6 sm:p-8 space-y-7">
            {/* Step 1: Certificate ID */}
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <StepNumber n={1} />
                <label htmlFor="certId" className="text-sm font-bold text-slate-900">
                  Certificate ID <span className="text-rose-500" aria-hidden="true">*</span>
                </label>
              </div>
              <p className="pl-8 text-xs text-slate-500">Printed at the bottom of the document, starting with 0x.</p>
              <div className="relative pl-8">
                <div className="absolute inset-y-0 left-8 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Search className="h-4 w-4" />
                </div>
                <input
                  type="text"
                  id="certId"
                  name="certId"
                  value={certId}
                  onChange={(e) => changeCertificateId(e.target.value)}
                  placeholder="0x8f2d…"
                  className="block w-full pl-10 pr-10 py-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-xl shadow-sm focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500 transition-colors placeholder:text-slate-400 font-mono"
                  aria-required="true"
                  autoComplete="off"
                  spellCheck="false"
                />
                {certId && (
                  <button
                    type="button"
                    onClick={() => changeCertificateId('')}
                    className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-slate-600"
                    aria-label="Clear certificate ID"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Step 2: optional PDF */}
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <StepNumber n={2} />
                <span className="text-sm font-bold text-slate-900">Add the PDF</span>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-700">Recommended</span>
              </div>
              <p className="pl-8 text-xs text-slate-500">Confirms that nobody has edited the file. The PDF is checked and not stored.</p>
              <div className="pl-8">
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => !file && fileInputRef.current?.click()}
                  className={cn(
                    "relative border-2 border-dashed rounded-2xl p-6 transition-all duration-150 text-center",
                    isDragging
                      ? "border-brand-500 bg-brand-50/60"
                      : file
                      ? "border-transparent bg-slate-50 p-3"
                      : "border-slate-200 hover:border-brand-300 hover:bg-brand-50/30 cursor-pointer"
                  )}
                >
                  <input
                    ref={fileInputRef}
                    id="file-upload"
                    name="file-upload"
                    type="file"
                    accept=".pdf,application/pdf"
                    className="sr-only"
                    onChange={handleFileChange}
                  />
                  {!file ? (
                    <div className="space-y-2">
                      <div className="mx-auto h-11 w-11 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 flex items-center justify-center text-brand-500">
                        <Upload className="h-5 w-5" />
                      </div>
                      <div className="text-sm text-slate-600">
                        <span className="font-bold text-brand-700">Click to upload</span> or drag the PDF here
                      </div>
                      <p className="text-xs text-slate-400">PDF up to 10 MiB</p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200">
                      <div className="flex items-center gap-3 overflow-hidden text-left">
                        <div className="h-10 w-10 shrink-0 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                          <FileText className="h-5 w-5" />
                        </div>
                        <div className="truncate">
                          <p className="text-sm font-semibold text-slate-800 truncate">{file.name}</p>
                          <p className="text-xs text-slate-400">{(file.size / 1024).toFixed(1)} KB</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          invalidateResult();
                          setFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        title="Remove attached PDF"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 ring-1 ring-inset ring-rose-200 p-4 flex items-start gap-3 text-rose-800" role="alert">
                <XCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <span className="font-semibold">Verification Error: </span>
                  {error}
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={isLoading || !certId.trim()}
              isLoading={isLoading}
              loadingText="Checking the blockchain…"
              size="lg"
              variant="primary"
              className="w-full"
              leftIcon={<ShieldCheck className="h-5 w-5" />}
            >
              Verify Certificate
            </Button>
          </div>
        </form>

        {isLoading && (
          <div className="border-t border-slate-100 p-6 sm:p-8 bg-slate-50/50 space-y-4">
            <div className="flex items-center gap-4">
              <Skeleton className="h-14 w-14 rounded-2xl" />
              <div className="space-y-2 flex-1">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-3 w-72" />
              </div>
            </div>
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        )}

        {result && !isLoading && (
          <div className="border-t border-slate-100" aria-live="polite">
            {(() => {
              const cfg = statusConfig[result.status] || statusConfig.UNAVAILABLE;
              const StatusIcon = cfg.icon;
              return (
                <div className="p-6 sm:p-8 space-y-6 animate-fade-up">
                  {/* Verdict */}
                  <div className={cn("rounded-2xl p-5 sm:p-6 ring-1 ring-inset", cfg.headerBg)}>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm", cfg.accentColor)}>
                        <StatusIcon className="h-8 w-8" />
                      </div>
                      <div className="flex-1 space-y-1">
                        <h3 className="text-xl font-extrabold text-slate-900">{cfg.title}</h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{cfg.description}</p>
                      </div>
                      <div className="shrink-0 self-start sm:self-center">
                        <Badge status={cfg.badgeStatus} size="lg" />
                      </div>
                    </div>
                    {result.mode === 'id' && result.status === 'VALID' && (
                      <p className="mt-4 rounded-xl bg-white/70 px-3 py-2 text-xs text-slate-600">
                        Tip: add the PDF in step 2 and verify again to confirm the file itself was not edited.
                      </p>
                    )}
                  </div>

                  {/* College document terms, read from the contract */}
                  {result.document && (
                    <div className="space-y-3" aria-label="Document details">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <InfoTile icon={FileBadge} label="Document">{result.document.documentTypeName}</InfoTile>
                        <InfoTile icon={Building2} label="Issued by">{result.document.departmentName}</InfoTile>
                        <InfoTile icon={CalendarClock} label="Validity" danger={result.document.expired}>
                          {result.document.validUntil
                            ? `${result.document.expired ? 'Expired' : 'Valid until'} ${formatValidUntil(result.document.validUntil)}`
                            : 'No expiry'}
                        </InfoTile>
                      </div>
                      {result.document.approvals.length > 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                          <div className="text-xs font-bold text-slate-700">
                            Department approvals ({result.document.approvalCount}/{result.document.requiredApprovals})
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100">
                            <div className="h-1.5 rounded-full bg-linear-to-r from-brand-500 to-violet-500 transition-all"
                              style={{ width: `${(result.document.approvalCount / Math.max(1, result.document.requiredApprovals)) * 100}%` }} />
                          </div>
                          {result.document.approvals.map((a: { department: string; departmentName: string; approved: boolean; approver: string | null; approvedAt: number | null }) => (
                            <div key={a.department} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                              <span className="flex items-center gap-2 font-medium text-slate-800">
                                {a.approved ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Clock className="h-4 w-4 text-amber-500" />}
                                {a.departmentName}
                              </span>
                              <span className={cn('text-xs', a.approved ? 'text-slate-500' : 'font-semibold text-amber-700')}>
                                {a.approved && a.approvedAt ? new Date(a.approvedAt * 1000).toLocaleString('en-GB') : 'Pending'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Technical record, collapsed by default */}
                  {result.record ? (
                    <details className="group rounded-2xl border border-slate-200 bg-white">
                      <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-slate-700">
                        <span className="flex items-center gap-2"><Layers className="h-4 w-4 text-slate-400" /> Technical details (blockchain record)</span>
                        <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
                      </summary>
                      <div className="divide-y divide-slate-100 border-t border-slate-100">
                        <TechRow icon={Shield} label="Certificate Identifier" value={result.certificateId} copied={copiedField === 'certId'} onCopy={() => handleCopy(result.certificateId, 'certId')} />
                        <TechRow icon={User} label="Signed by wallet" value={result.record.issuer} copied={copiedField === 'issuer'} onCopy={() => handleCopy(result.record.issuer, 'issuer')} />
                        <TechRow icon={Hash} label="SHA-256 fingerprint" value={result.record.documentHash} copied={copiedField === 'docHash'} onCopy={() => handleCopy(result.record.documentHash, 'docHash')} />
                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-500">Block #{result.record.issuedBlock ?? 'Unknown'}</span>
                          <span className="text-slate-700">
                            <span className="font-semibold text-slate-900">{result.confirmations ?? 0}</span> blocks{' '}
                            <span className="ml-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">Observed confirmations</span>
                          </span>
                        </div>
                      </div>
                    </details>
                  ) : (
                    <p className="rounded-2xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                      No blockchain record was found for this ID.
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row items-center justify-end gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const summary = `CertiVerify Report: Certificate ${result.certificateId} is ${result.status}. Mode: ${result.mode}. Issuer: ${result.record?.issuer || 'N/A'}`;
                        handleCopy(summary, 'summary');
                      }}
                      leftIcon={copiedField === 'summary' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    >
                      {copiedField === 'summary' ? 'Copied' : 'Copy result'}
                    </Button>
                    <Button
                      type="button"
                      variant="navy"
                      size="sm"
                      onClick={() => {
                        changeCertificateId('');
                        setFile(null);
                        setResult(null);
                      }}
                    >
                      Verify another
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </Card>

      {/* What the results mean */}
      <div>
        <h2 className="mb-3 text-center text-xs font-bold uppercase tracking-wider text-slate-400">What the results mean</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: CheckCircle2, tint: 'text-emerald-500 bg-emerald-50', title: 'Genuine', text: 'Signed by the department and unchanged.' },
            { icon: AlertTriangle, tint: 'text-amber-500 bg-amber-50', title: 'Modified', text: 'The PDF was edited after it was signed.' },
            { icon: XCircle, tint: 'text-rose-500 bg-rose-50', title: 'Revoked', text: 'The college has cancelled this document.' },
            { icon: Clock, tint: 'text-slate-500 bg-slate-100', title: 'Expired', text: 'Genuine, but past its validity date.' },
          ].map((m) => (
            <div key={m.title} className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/70 p-4">
              <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', m.tint)}><m.icon className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-bold text-slate-900">{m.title}</p>
                <p className="text-xs text-slate-500">{m.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StepNumber({ n }: { n: number }) {
  return <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">{n}</span>;
}

function InfoTile({ icon: Icon, label, danger, children }: { icon: React.ComponentType<{ className?: string }>; label: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400"><Icon className="h-3.5 w-3.5" /> {label}</div>
      <div className={cn('mt-1 text-sm font-bold', danger ? 'text-rose-700' : 'text-slate-900')}>{children}</div>
    </div>
  );
}

function TechRow({ icon: Icon, label, value, copied, onCopy }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: string; copied: boolean; onCopy: () => void;
}) {
  return (
    <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500"><Icon className="h-3.5 w-3.5 text-slate-400" /> {label}</div>
      <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-800 break-all">
        <span>{value}</span>
        <button type="button" onClick={onCopy} className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100" title={`Copy ${label}`}>
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
