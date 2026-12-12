import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Bell, CheckCircle2, ChevronDown, Clock, Download, FileStack, FileText, GraduationCap, Inbox, LogOut,
  Mail, Pencil, QrCode, ShieldCheck, Sparkles, Zap,
} from 'lucide-react';
import { notifySessionChanged } from '../services/sessionEvents';
import {
  api, setCsrfToken,
  type Catalog, type DocumentRequestView, type NotificationView, type StudentProfile,
} from '../services/api';
import { apiErrorMessage } from '../services/apiErrors';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  Alert, CoSignProgress, DocTypeIcon, EmptyState, Field, RequestStatusBadge, RequestTimeline, Stepper, type Step,
} from '../components/college';
import { downloadBlob, formatDateTime, formatDay, inputClass, timeAgo } from '../lib/college';
import { cn } from '../lib/utils';

const ERRORS: Record<string, string> = {
  EMAIL_DOMAIN_NOT_ALLOWED: 'Use your college email address.',
  CODE_INVALID_OR_EXPIRED: 'That code is wrong or has expired. Request a new one.',
  TOO_MANY_ATTEMPTS: 'Too many wrong codes. Request a new code.',
  CODE_RATE_LIMITED: 'Too many codes requested. Wait a few minutes and try again.',
  FIELD_REQUIRED: 'Fill in all required fields.',
  TOO_MANY_OPEN_REQUESTS: 'You already have 5 open requests. Wait for them to be processed.',
  PROFILE_REQUIRED: 'Complete your profile first.',
  VALIDATION_ERROR: 'Some fields are missing or invalid.',
};
const message = (err: unknown, fallback: string) =>
  ERRORS[(err as { code?: string })?.code ?? ''] ?? apiErrorMessage(err, fallback);

export default function StudentPortal() {
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.auth.getSession()
      .then((s) => {
        setCsrfToken(s.csrfToken);
        setEmail(s.studentEmail ?? null);
      })
      .catch(() => setError('Could not reach the server. Make sure the backend is running.'))
      .finally(() => setChecking(false));
    api.catalog().then(setCatalog).catch(() => {});
  }, []);

  const signOut = async () => {
    try {
      const s = await api.student.logout();
      setCsrfToken(s.csrfToken);
      notifySessionChanged();
      setEmail(null);
    } catch (err) {
      setError(message(err, 'Sign-out failed.'));
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-fade-up">
      {error && <Alert>{error}</Alert>}
      {checking ? (
        <Card className="p-10 text-center text-sm text-slate-500">Loading…</Card>
      ) : !email ? (
        <SignIn domain={catalog?.studentEmailDomain ?? 'iiitl.ac.in'} onSignedIn={(e) => { setEmail(e); setError(null); }} />
      ) : (
        <Portal email={email} catalog={catalog} onSignOut={signOut} />
      )}
    </div>
  );
}

function SignIn({ domain, onSignedIn }: { domain: string; onSignedIn: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api.auth.getSession();
      setCsrfToken(s.csrfToken);
      const res = await api.student.requestCode(email.trim());
      setSent(true);
      setDevCode(res.devCode ?? null);
    } catch (err) {
      setError(message(err, 'Could not send the code.'));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api.student.verifyCode(email.trim(), code.trim());
      setCsrfToken(s.csrfToken);
      notifySessionChanged();
      onSignedIn(s.studentEmail ?? email.trim().toLowerCase());
    } catch (err) {
      setError(message(err, 'Sign-in failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto grid max-w-4xl overflow-hidden lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-linear-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-10 text-white lg:block">
        <div aria-hidden="true" className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><GraduationCap className="h-6 w-6" /></span>
        <h2 className="relative mt-6 text-3xl font-extrabold leading-tight">Your college documents, without the queue.</h2>
        <ul className="relative mt-8 space-y-4 text-sm">
          {[
            { icon: Zap, text: 'Request bonafide, fee receipts, results and No Dues online' },
            { icon: Clock, text: 'Follow every step and get notified when it is signed' },
            { icon: QrCode, text: 'Download a signed PDF that anyone can verify by QR code' },
          ].map((b) => (
            <li key={b.text} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15"><b.icon className="h-4 w-4" /></span>
              <span className="pt-1.5 text-white/90">{b.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="p-6 sm:p-10">
        <div className="space-y-1">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 lg:hidden"><GraduationCap className="h-5 w-5" /></span>
          <p className="text-xs font-bold uppercase tracking-wider text-brand-600">Student portal</p>
          <h1 className="text-2xl font-extrabold text-slate-900">{sent ? 'Check your email' : 'Sign in with your college email'}</h1>
          <p className="text-sm text-slate-500">
            {sent ? <>We sent a 6-digit code to <span className="font-semibold text-slate-700">{email}</span>.</> : <>No password or wallet needed. We'll email you a one-time code.</>}
          </p>
        </div>

        <div className="mt-6 space-y-4">
          {error && <Alert>{error}</Alert>}
          {!sent ? (
            <form onSubmit={requestCode} className="space-y-4">
              <Field label="College email" required>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 mt-[3px] h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input aria-label="College email" type="email" className={cn(inputClass, 'pl-10')} value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder={`roll.number@${domain}`} autoComplete="email" autoFocus />
                </div>
              </Field>
              <Button type="submit" size="lg" className="w-full" isLoading={busy} disabled={!email.trim()}>Send code</Button>
            </form>
          ) : (
            <form onSubmit={verify} className="space-y-4">
              {devCode && (
                <Alert tone="info">
                  <span className="text-xs">Local demo, so no email is sent. Your code is</span>{' '}
                  <strong className="font-mono text-base tracking-widest">{devCode}</strong>
                </Alert>
              )}
              <Field label="6-digit code" required>
                <input aria-label="6-digit code" inputMode="numeric" maxLength={6} placeholder="••••••"
                  className={cn(inputClass, 'py-3.5 text-center font-mono text-2xl tracking-[0.6em]')}
                  value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
              </Field>
              <Button type="submit" size="lg" className="w-full" isLoading={busy} disabled={code.length !== 6}>Verify & sign in</Button>
              <button type="button" className="flex w-full items-center justify-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
                onClick={() => { setSent(false); setCode(''); setDevCode(null); }}>
                <ArrowLeft className="h-3.5 w-3.5" /> Use a different email
              </button>
            </form>
          )}
        </div>
      </div>
    </Card>
  );
}

function Portal({ email, catalog, onSignOut }: { email: string; catalog: Catalog | null; onSignOut: () => void }) {
  const [profile, setProfile] = useState<StudentProfile | null | undefined>(undefined);
  const [requests, setRequests] = useState<DocumentRequestView[]>([]);
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const [editingProfile, setEditingProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() =>
    Promise.all([api.student.profile(), api.student.requests(), api.student.notifications()])
      .then(([p, r, n]) => {
        setProfile(p.profile);
        setRequests(r.requests);
        setNotifications(n.notifications);
        setUnread(n.unread);
      })
      .catch((err) => setError(message(err, 'Could not load your requests.'))), []);
  useEffect(() => { void load(); }, [load, email]);

  const markRead = async () => {
    if (!unread) return;
    await api.student.markRead().catch(() => {});
    setUnread(0);
  };

  if (profile === undefined) return <Card className="p-10 text-center text-sm text-slate-500">Loading your account…</Card>;
  if (!profile || editingProfile)
    return <ProfileForm initial={profile} email={email} onSaved={(p) => { setProfile(p); setEditingProfile(false); }} onCancel={profile ? () => setEditingProfile(false) : undefined} />;

  const deptName = (code: string) => catalog?.departments.find((d) => d.code === code)?.name ?? code;
  const inProgress = requests.filter((r) => r.status === 'SUBMITTED' || r.status === 'READY_TO_SIGN' || r.status === 'AWAITING_APPROVALS').length;
  const ready = requests.filter((r) => r.status === 'ISSUED').length;

  return (
    <div className="space-y-8">
      {error && <Alert>{error}</Alert>}

      {/* Welcome banner */}
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-6 text-white shadow-lift sm:p-8">
        <div aria-hidden="true" className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white/70">Welcome back</p>
            <h1 className="text-2xl font-extrabold sm:text-3xl">Hi, {profile.name.split(' ')[0]}</h1>
            <p className="mt-1 text-sm text-white/80">{profile.rollNumber} · {profile.programme} · Batch {profile.batch}</p>
          </div>
          <div className="flex items-center gap-2">
            <Notifications notifications={notifications} unread={unread} onOpen={markRead} />
            <button type="button" onClick={() => setEditingProfile(true)} title="Edit profile"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25">
              <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Edit profile</span>
            </button>
            <button type="button" onClick={onSignOut} title={`Signed in as ${email}`}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25">
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
        <div className="relative mt-6 flex flex-wrap gap-3">
          <Stat icon={Clock} value={inProgress} label="In progress" />
          <Stat icon={CheckCircle2} value={ready} label="Ready to download" />
          <Stat icon={FileStack} value={requests.length} label="All requests" />
        </div>
      </section>

      <NewRequest catalog={catalog} deptName={deptName} onCreated={() => void load()} />

      <section className="space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900">My requests</h2>
        {requests.length === 0 ? (
          <EmptyState icon={Inbox} title="No requests yet">Pick a document above and your request will show up here.</EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {requests.map((r) => <RequestCard key={r.key} request={r} deptName={deptName} />)}
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ icon: Icon, value, label }: { icon: React.ComponentType<{ className?: string }>; value: number; label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/15 px-4 py-2.5 ring-1 ring-white/20 backdrop-blur">
      <Icon className="h-5 w-5 text-white/80" />
      <div>
        <div className="text-xl font-extrabold leading-none tabular-nums">{value}</div>
        <div className="text-[11px] font-medium text-white/70">{label}</div>
      </div>
    </div>
  );
}

function Notifications({ notifications, unread, onOpen }: { notifications: NotificationView[]; unread: number; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-label="Notifications" onClick={() => { setOpen((v) => !v); onOpen(); }}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 hover:bg-white/25">
        <Bell className="h-4 w-4" />
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold ring-2 ring-violet-600">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-h-96 overflow-auto rounded-2xl border border-slate-200 bg-white p-2 text-slate-900 shadow-lift animate-fade-up">
          <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-slate-400">Notifications</p>
          {notifications.length === 0 ? (
            <p className="p-3 text-xs text-slate-500">Nothing yet. We'll let you know when a document is signed.</p>
          ) : notifications.map((n) => (
            <div key={n.key} className="rounded-xl p-3 hover:bg-slate-50">
              <div className="text-xs font-bold text-slate-900">{n.subject}</div>
              <div className="mt-0.5 text-[11px] text-slate-600 whitespace-pre-line">{n.body}</div>
              <div className="mt-1 text-[10px] text-slate-400">{timeAgo(n.createdAt)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileForm({ initial, email, onSaved, onCancel }: {
  initial: StudentProfile | null; email: string; onSaved: (p: StudentProfile) => void; onCancel?: () => void;
}) {
  const [p, setP] = useState<StudentProfile>(initial ?? { name: '', rollNumber: '', programme: 'B.Tech', batch: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved((await api.student.saveProfile(p)).profile);
    } catch (err) {
      setError(message(err, 'Could not save your profile.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mx-auto max-w-xl p-6 sm:p-10">
      <form onSubmit={save} className="space-y-5">
        <div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><Sparkles className="h-5 w-5" /></span>
          <h2 className="mt-3 text-2xl font-extrabold text-slate-900">{initial ? 'Edit your profile' : 'One last step'}</h2>
          <p className="text-sm text-slate-500">
            {initial ? 'These details are printed on your documents.' : 'Tell us who you are. Departments check these details before signing, and they are printed on your documents.'}
          </p>
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"><Mail className="h-3.5 w-3.5" /> {email}</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required className="sm:col-span-2">
            <input aria-label="Full name" className={inputClass} value={p.name} maxLength={100} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="As on your college ID" />
          </Field>
          <Field label="Roll number" required>
            <input aria-label="Roll number" className={inputClass} value={p.rollNumber} maxLength={30} onChange={(e) => setP({ ...p, rollNumber: e.target.value })} placeholder="LCS2023056" />
          </Field>
          <Field label="Batch" required>
            <input aria-label="Batch" className={inputClass} value={p.batch} maxLength={20} onChange={(e) => setP({ ...p, batch: e.target.value })} placeholder="2023-27" />
          </Field>
          <Field label="Programme" required className="sm:col-span-2">
            <input aria-label="Programme" className={inputClass} value={p.programme} maxLength={80} onChange={(e) => setP({ ...p, programme: e.target.value })} placeholder="B.Tech Computer Science" />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="lg" className="flex-1" isLoading={busy} disabled={!p.name.trim() || !p.rollNumber.trim() || !p.programme.trim() || !p.batch.trim()}>
            Save profile
          </Button>
          {onCancel && <Button type="button" size="lg" variant="outline" onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
    </Card>
  );
}

function NewRequest({ catalog, deptName, onCreated }: { catalog: Catalog | null; deptName: (c: string) => string; onCreated: () => void }) {
  const [type, setType] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const spec = catalog?.documentTypes.find((t) => t.code === type);
  const studentFields = spec?.fields.filter((f) => f.by === 'student') ?? [];

  const choose = (code: string) => {
    setType((t) => (t === code ? null : code));
    setFields({});
    setError(null);
    setDone(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!type) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const values = Object.fromEntries(studentFields.map((f) => [f.name, (fields[f.name] ?? '').trim()]).filter(([, v]) => v));
      const r = await api.student.createRequest(type, purpose.trim(), values);
      setDone(`Request sent to the ${r.departmentName}. You will be notified when it is signed.`);
      setPurpose('');
      setFields({});
      setType(null);
      onCreated();
    } catch (err) {
      setError(message(err, 'Could not submit the request.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Request a document</h2>
        <p className="text-sm text-slate-500">Choose what you need. The responsible department prepares and signs it.</p>
      </div>
      {done && <Alert tone="success">{done}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Document type">
        {(catalog?.documentTypes ?? []).map((t) => {
          const selected = type === t.code;
          return (
            <button key={t.code} type="button" role="radio" aria-checked={selected} onClick={() => choose(t.code)}
              className={cn('group relative flex flex-col items-start rounded-2xl border bg-white p-4 text-left transition-all cursor-pointer',
                selected ? 'border-brand-500 ring-4 ring-brand-500/15 shadow-soft' : 'border-slate-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-soft')}>
              {selected && <CheckCircle2 className="absolute right-3 top-3 h-5 w-5 text-brand-600" />}
              <DocTypeIcon type={t.code} />
              <span className="mt-3 block text-sm font-bold text-slate-900">{t.name}</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">
                Signed by {deptName(t.department)}
                {t.coSigners.length > 0 && ` + ${t.coSigners.length} more`}
              </span>
              <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                <Clock className="h-3 w-3" /> {t.validityDays > 0 ? `Valid ${t.validityDays} days` : 'No expiry'}
              </span>
            </button>
          );
        })}
      </div>

      {spec && (
        <Card className="p-5 sm:p-6 animate-fade-up">
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start gap-3">
              <DocTypeIcon type={spec.code} size="sm" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">{spec.name}</h3>
                <p className="text-xs text-slate-500">{spec.description}</p>
              </div>
            </div>
            {spec.coSigners.length > 0 && (
              <Alert tone="info"><span className="text-xs">After {deptName(spec.department)} signs, it also needs approval from {spec.coSigners.map(deptName).join(', ')}.</span></Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {studentFields.map((f) => (
                <Field key={f.name} label={f.label} required={f.required}>
                  <input aria-label={f.label} className={inputClass} value={fields[f.name] ?? ''} maxLength={f.max} placeholder={f.placeholder}
                    type={f.name.toLowerCase().includes('date') ? 'date' : 'text'}
                    onChange={(e) => setFields({ ...fields, [f.name]: e.target.value })} />
                </Field>
              ))}
              <Field label="Purpose" required hint="Printed on the document." className={studentFields.length % 2 === 0 ? 'sm:col-span-2' : ''}>
                <input aria-label="Purpose" className={inputClass} value={purpose} maxLength={300} onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Education loan application" />
              </Field>
            </div>
            {error && <Alert>{error}</Alert>}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" size="lg" isLoading={busy} disabled={!purpose.trim() || studentFields.some((f) => f.required && !(fields[f.name] ?? '').trim())}>
                Submit request
              </Button>
              <button type="button" onClick={() => setType(null)} className="text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
            </div>
          </form>
        </Card>
      )}
    </section>
  );
}

/** Student-facing progress: where the request is, in plain words. */
function progress(r: DocumentRequestView): { steps: Step[]; current: number } {
  const steps: Step[] = [{ label: 'Requested' }, { label: 'Preparing' }, { label: 'Signed' }];
  if (r.coSigners.length) steps.push({ label: 'Approvals' });
  steps.push({ label: 'Ready' });
  const last = steps.length - 1;
  const current = r.status === 'SUBMITTED' ? 1
    : r.status === 'READY_TO_SIGN' ? 2
      : r.status === 'AWAITING_APPROVALS' ? 3
        : r.status === 'ISSUED' ? last + 1
          : Math.max(1, r.history.filter((h) => h.status !== 'REJECTED').length);
  return { steps, current };
}

function RequestCard({ request: r, deptName }: { request: DocumentRequestView; deptName: (c: string) => string }) {
  const [error, setError] = useState<string | null>(null);
  const available = r.status === 'ISSUED' || r.status === 'AWAITING_APPROVALS';
  const { steps, current } = progress(r);
  const download = async () => {
    setError(null);
    try {
      await downloadBlob(() => api.student.pdf(r.key), `${r.documentType.toLowerCase()}-${r.rollNumber}.pdf`);
    } catch (err) {
      setError(message(err, 'Download failed.'));
    }
  };
  return (
    <Card className={cn('flex flex-col p-5', r.status === 'ISSUED' && 'ring-1 ring-emerald-200')}>
      <div className="flex items-start gap-3">
        <DocTypeIcon type={r.documentType} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="text-sm font-bold text-slate-900">{r.documentTypeName}</div>
            <RequestStatusBadge status={r.status} audience="student" />
          </div>
          <div className="text-xs text-slate-500">{r.departmentName} · {timeAgo(r.createdAt)}</div>
          <div className="mt-0.5 truncate text-xs text-slate-600" title={r.purpose}>For: {r.purpose}</div>
        </div>
      </div>

      <Stepper className="mt-5" steps={steps} current={current} failed={r.status === 'REJECTED'} />

      <div className="mt-4 space-y-3">
        <CoSignProgress request={r} />
        {r.status === 'REJECTED' && r.rejectionReason && (
          <Alert><span className="text-xs"><strong>Not approved:</strong> {r.rejectionReason}</span></Alert>
        )}
        {r.status === 'AWAITING_APPROVALS' && (
          <p className="text-xs text-amber-700">Signed by {r.departmentName}. It becomes valid once every department above approves.</p>
        )}
        {available && r.validUntil ? <p className="text-xs text-slate-500">Valid until <span className="font-semibold text-slate-700">{formatDay(r.validUntil)}</span></p> : null}
        {error && <Alert>{error}</Alert>}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {available && (
          <Button size="sm" onClick={download} leftIcon={<Download className="h-3.5 w-3.5" />}>Download PDF</Button>
        )}
        {available && r.certificateId && (
          <Link to={`/verify?id=${r.certificateId}`}>
            <Button size="sm" variant="outline" leftIcon={<ShieldCheck className="h-3.5 w-3.5 text-brand-600" />}>Verify</Button>
          </Link>
        )}
        {!available && r.status !== 'REJECTED' && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><FileText className="h-3.5 w-3.5" /> We'll notify you when it's signed.</span>
        )}
      </div>

      <details className="group mt-3 border-t border-slate-100 pt-3">
        <summary className="flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
          <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /> History
        </summary>
        <div className="mt-3"><RequestTimeline request={r} departmentName={deptName} /></div>
        <p className="mt-2 text-[10px] text-slate-400">Requested {formatDateTime(r.createdAt)}</p>
      </details>
    </Card>
  );
}

