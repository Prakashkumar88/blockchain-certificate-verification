import { useEffect, useState } from 'react';
import {
  AlertCircle, BadgeCheck, CheckCircle2, Circle, ClipboardCheck, Clock, ExternalLink, FileSignature, FileText,
  GraduationCap, Hourglass, Info, Loader2, Receipt, XCircle, Check,
} from 'lucide-react';
import type { DocumentRequestView, RequestStatus } from '../services/api';
import { cn } from '../lib/utils';
import { formatDateTime, initials } from '../lib/college';

type Icon = React.ComponentType<{ className?: string }>;

const STATUS_META: Record<RequestStatus, { staff: string; student: string; style: string; icon: Icon }> = {
  SUBMITTED: { staff: 'New', student: 'Received', style: 'bg-sky-50 text-sky-700 ring-sky-600/15', icon: Clock },
  READY_TO_SIGN: { staff: 'Ready to sign', student: 'Being prepared', style: 'bg-violet-50 text-violet-700 ring-violet-600/15', icon: FileSignature },
  AWAITING_APPROVALS: { staff: 'Awaiting co-signers', student: 'Waiting for other departments', style: 'bg-amber-50 text-amber-700 ring-amber-600/20', icon: Hourglass },
  ISSUED: { staff: 'Issued', student: 'Ready', style: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', icon: CheckCircle2 },
  REJECTED: { staff: 'Rejected', student: 'Rejected', style: 'bg-rose-50 text-rose-700 ring-rose-600/15', icon: XCircle },
};

export function RequestStatusBadge({ status, audience = 'staff' }: { status: RequestStatus; audience?: 'staff' | 'student' }) {
  const meta = STATUS_META[status];
  const StatusIcon = meta.icon;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset', meta.style)}>
      <StatusIcon className="h-3.5 w-3.5" />
      {meta[audience]}
    </span>
  );
}

const TYPE_ICON: Record<string, { icon: Icon; tint: string }> = {
  BONAFIDE: { icon: BadgeCheck, tint: 'from-brand-500 to-violet-500' },
  FEE_RECEIPT: { icon: Receipt, tint: 'from-emerald-500 to-teal-500' },
  SEMESTER_RESULT: { icon: GraduationCap, tint: 'from-sky-500 to-cyan-500' },
  NO_DUES: { icon: ClipboardCheck, tint: 'from-amber-500 to-orange-500' },
};

/** Coloured tile with an icon for a document type. */
export function DocTypeIcon({ type, size = 'md' }: { type: string; size?: 'sm' | 'md' | 'lg' }) {
  const meta = TYPE_ICON[type] ?? { icon: FileText, tint: 'from-slate-500 to-slate-600' };
  const TypeIcon = meta.icon;
  const box = { sm: 'h-8 w-8 rounded-lg', md: 'h-10 w-10 rounded-xl', lg: 'h-12 w-12 rounded-2xl' }[size];
  const glyph = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-6 w-6' }[size];
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center bg-linear-to-br text-white shadow-sm', box, meta.tint)}>
      <TypeIcon className={glyph} />
    </span>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700', className)}>
      {initials(name)}
    </span>
  );
}

/** Which co-signing departments have approved, from the request history (the chain is authoritative). */
export function CoSignProgress({ request }: { request: DocumentRequestView }) {
  if (!request.coSigners.length) return null;
  const approved = new Set(request.history.filter((h) => h.status === 'APPROVED').map((h) => h.by));
  const issuedOnChain = request.status === 'AWAITING_APPROVALS' || request.status === 'ISSUED';
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Co-signing departments">
      {request.coSigners.map((c) => {
        const done = approved.has(c.code);
        return (
          <span key={c.code} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset',
            done ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-white text-slate-500 ring-slate-200')}>
            {done ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Circle className="h-3.5 w-3.5" />}
            {c.name}
            {!done && issuedOnChain && <span className="text-slate-400">· pending</span>}
          </span>
        );
      })}
    </div>
  );
}

export interface Step { label: string; hint?: string }

/** Horizontal progress steps. `current` is the active step; past the last step means everything is done. */
export function Stepper({ steps, current, failed = false, className }: { steps: Step[]; current: number; failed?: boolean; className?: string }) {
  return (
    <ol className={cn('flex items-start', className)}>
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s.label} className="relative flex flex-1 flex-col items-center text-center">
            {i > 0 && (
              <span className={cn('absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2', i <= current ? 'bg-brand-500' : 'bg-slate-200')} />
            )}
            <span className={cn('relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ring-4 ring-white transition-colors',
              done ? 'bg-brand-600 text-white'
                : active && failed ? 'bg-rose-500 text-white'
                  : active ? 'bg-white text-brand-700 border-2 border-brand-500'
                    : 'bg-slate-100 text-slate-400')}>
              {done ? <Check className="h-3.5 w-3.5" /> : active && failed ? <XCircle className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={cn('mt-1.5 px-1 text-[11px] font-semibold leading-tight', done || active ? 'text-slate-800' : 'text-slate-400')}>{s.label}</span>
            {s.hint && <span className="px-1 text-[10px] text-slate-400 leading-tight">{s.hint}</span>}
          </li>
        );
      })}
    </ol>
  );
}

const EVENT_LABEL: Record<string, string> = {
  SUBMITTED: 'Request submitted',
  READY_TO_SIGN: 'Document prepared',
  AWAITING_APPROVALS: 'Signed, waiting for other departments',
  ISSUED: 'Signed and issued',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function RequestTimeline({ request, departmentName }: { request: DocumentRequestView; departmentName?: (code: string) => string }) {
  const name = (by: string) => (by.includes('@') ? 'You' : by === 'chain' ? 'Blockchain' : departmentName?.(by) ?? by);
  return (
    <ol className="relative space-y-3 pl-6 before:absolute before:left-[7px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-slate-200">
      {request.history.map((h, i) => (
        <li key={i} className="relative text-xs">
          <span className={cn('absolute -left-6 top-0.5 h-3.5 w-3.5 rounded-full border-[3px] border-white shadow-sm',
            h.status === 'REJECTED' ? 'bg-rose-500' : h.status === 'ISSUED' || h.status === 'APPROVED' ? 'bg-emerald-500' : 'bg-brand-500')} />
          <div className="font-semibold text-slate-800">{EVENT_LABEL[h.status] ?? h.status} <span className="font-normal text-slate-500">· {name(h.by)}</span></div>
          <div className="text-slate-400">{formatDateTime(h.at)}</div>
          {h.note && h.status === 'REJECTED' && <div className="mt-0.5 text-rose-700">{h.note}</div>}
        </li>
      ))}
    </ol>
  );
}

/** Loads a PDF blob and shows it inline; the blob URL is released on unmount. */
export function PdfPreview({ load, title, refreshKey }: { load: () => Promise<Blob>; title: string; refreshKey?: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let created: string | null = null;
    load()
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
        setError(null);
      })
      .catch(() => { if (active) setError('Could not load the document preview.'); });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  if (error) return <p className="text-xs text-rose-700">{error}</p>;
  if (!url) return <div className="flex h-40 items-center justify-center gap-2 rounded-xl bg-slate-50 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading preview…</div>;
  return (
    <div className="space-y-2">
      <iframe title={title} src={`${url}#navpanes=0&view=FitH`} className="w-full aspect-[595/842] max-h-[680px] rounded-xl border border-slate-200 bg-slate-100 shadow-inner" />
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800">
        Open full size <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

export function Field({ label, required, hint, className, children }: {
  label: string; required?: boolean; hint?: string; className?: string; children: React.ReactNode;
}) {
  return (
    <label className={cn('block', className)}>
      <span className="block text-[13px] font-semibold text-slate-700">
        {label} {required && <span className="text-rose-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

const ALERT_STYLE = {
  error: { box: 'bg-rose-50 text-rose-800 ring-rose-200', icon: AlertCircle, tint: 'text-rose-500' },
  success: { box: 'bg-emerald-50 text-emerald-800 ring-emerald-200', icon: CheckCircle2, tint: 'text-emerald-500' },
  info: { box: 'bg-brand-50 text-brand-900 ring-brand-200', icon: Info, tint: 'text-brand-500' },
  warning: { box: 'bg-amber-50 text-amber-900 ring-amber-200', icon: AlertCircle, tint: 'text-amber-500' },
} as const;

export function Alert({ tone = 'error', children, className }: { tone?: keyof typeof ALERT_STYLE; children: React.ReactNode; className?: string }) {
  const s = ALERT_STYLE[tone];
  const AlertIcon = s.icon;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex items-start gap-2.5 rounded-xl p-3.5 text-sm ring-1 ring-inset animate-fade-up', s.box, className)}>
      <AlertIcon className={cn('mt-0.5 h-4 w-4 shrink-0', s.tint)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function EmptyState({ icon: EmptyIcon, title, children, className }: { icon: Icon; title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/60 px-6 py-12 text-center', className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500"><EmptyIcon className="h-6 w-6" /></span>
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      {children && <div className="mt-1 max-w-sm text-xs text-slate-500">{children}</div>}
    </div>
  );
}

/** Title block used at the top of each page. */
export function PageHeader({ eyebrow, title, description, icon: HeaderIcon, actions }: {
  eyebrow?: string; title: React.ReactNode; description?: React.ReactNode; icon?: Icon; actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-start gap-4">
        {HeaderIcon && (
          <span className="hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand-600 to-violet-600 text-white shadow-lg shadow-brand-600/25">
            <HeaderIcon className="h-6 w-6" />
          </span>
        )}
        <div>
          {eyebrow && <p className="text-xs font-bold uppercase tracking-wider text-brand-600">{eyebrow}</p>}
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
