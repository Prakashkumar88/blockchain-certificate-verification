import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2, CheckCircle2, ChevronDown, ClipboardList, FileCheck2, FileSignature, FileStack, Inbox, Layers, MousePointerClick,
  RefreshCw, ShieldCheck, Upload, Users, XCircle,
} from 'lucide-react';
import {
  api, type Catalog, type DepartmentMe, type DocumentRequestView, type RequestStatus, type ResultRow,
} from '../services/api';
import { apiErrorMessage } from '../services/apiErrors';
import { submitPreparedTransaction, type CertificateIntent } from '../services/preparedTransaction';
import { useWallet } from '../contexts/WalletContext';
import { useAuth } from '../contexts/AuthContext';
import { useCertificateTransaction } from '../hooks/useCertificateTransaction';
import { TransactionProgress } from '../components/TransactionProgress';
import { StaffSignIn } from '../components/StaffSignIn';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  Alert, Avatar, CoSignProgress, DocTypeIcon, EmptyState, Field, PdfPreview, RequestStatusBadge, RequestTimeline, Stepper,
} from '../components/college';
import { parseResultsCsv, formatDateTime, formatDay, inputClass, shortHash, timeAgo } from '../lib/college';
import { cn } from '../lib/utils';

const ERRORS: Record<string, string> = {
  DEPARTMENT_REQUIRED: 'This wallet is an issuer but has no department assigned. Ask the admin to assign one.',
  DEPARTMENT_MISMATCH: 'This request belongs to another department.',
  FIELD_REQUIRED: 'Fill in all required fields before generating the document.',
  DOCUMENT_ALREADY_EXPIRED: 'With this issue date the document would already be expired.',
  REQUEST_NOT_READY: 'Generate the document before signing.',
  BATCH_NOT_UNIFORM: 'A batch must contain documents of one type with the same validity and no co-signers.',
  EMAIL_DOMAIN_NOT_ALLOWED: 'Every row must use a college email address.',
  HISTORY_UNAVAILABLE: 'The event indexer is not running, so the issuer list is unavailable. You can still assign departments below.',
};
const message = (err: unknown, fallback: string) =>
  ERRORS[(err as { code?: string })?.code ?? ''] ?? apiErrorMessage(err, fallback);

type Tab = 'requests' | 'approvals' | 'results' | 'admin';

export default function DepartmentDesk() {
  const { isAuthenticated } = useAuth();
  const { isCorrectNetwork, address } = useWallet();
  const [me, setMe] = useState<DepartmentMe | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [tab, setTab] = useState<Tab>('requests');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.catalog().then(setCatalog).catch(() => {}); }, []);
  useEffect(() => {
    if (!isAuthenticated || !isCorrectNetwork) return;
    let active = true;
    api.department.me()
      .then((m) => {
        if (!active) return;
        setMe(m);
        setError(null);
        if (!m.department && m.admin) setTab('admin');
      })
      .catch((err) => { if (active) setError(message(err, 'Could not load your department.')); });
    return () => { active = false; };
  }, [isAuthenticated, isCorrectNetwork, address]);

  if (!isAuthenticated || !isCorrectNetwork) return <StaffSignIn />;

  const deptName = (code: string) => catalog?.departments.find((d) => d.code === code)?.name ?? code;
  const tabs: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; show: boolean }[] = [
    { id: 'requests', label: 'Requests', icon: ClipboardList, show: !!me?.department },
    { id: 'approvals', label: 'Co-sign', icon: FileCheck2, show: !!me?.department },
    { id: 'results', label: 'Publish results', icon: Upload, show: me?.department === 'EXAM_CELL' },
    { id: 'admin', label: 'Departments', icon: Users, show: !!me?.admin },
  ];

  return (
    <div className="space-y-6 pb-12 animate-fade-up">
      {/* Department header */}
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-br from-slate-900 via-brand-950 to-brand-800 p-6 text-white shadow-lift sm:p-8">
        <div aria-hidden="true" className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20"><Building2 className="h-7 w-7" /></span>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-brand-200">Staff desk</p>
              <h1 className="text-2xl font-extrabold sm:text-3xl">
                {me ? me.departmentName ?? (me.admin ? 'Administrator' : 'No department assigned') : 'Loading…'}
              </h1>
              {address && <p className="mt-0.5 font-mono text-xs text-white/60">{address.slice(0, 6)}…{address.slice(-4)}</p>}
            </div>
          </div>
          <Link to="/dashboard" className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold ring-1 ring-white/20 hover:bg-white/20">
            <FileStack className="h-4 w-4" /> General certificate tools
          </Link>
        </div>
        {me && tabs.some((t) => t.show) && (
          <div className="relative mt-6 flex flex-wrap gap-1.5" role="tablist">
            {tabs.filter((t) => t.show).map((t) => {
              const Icon = t.icon;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                  className={cn('inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer',
                    tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-white/75 hover:bg-white/10 hover:text-white')}>
                  <Icon className="h-4 w-4" /> {t.label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {error && <Alert>{error}</Alert>}
      {me && !me.department && !me.admin && (
        <Alert>{me.issuer ? ERRORS.DEPARTMENT_REQUIRED : 'This wallet is not an authorised issuer.'}</Alert>
      )}
      {me && (
        <>
          {tab === 'requests' && me.department && <RequestsTab catalog={catalog} deptName={deptName} />}
          {tab === 'approvals' && me.department && <ApprovalsTab deptName={deptName} />}
          {tab === 'results' && me.department === 'EXAM_CELL' && <ResultsImport onImported={() => setTab('requests')} />}
          {tab === 'admin' && me.admin && <DepartmentsAdmin catalog={catalog} />}
        </>
      )}
    </div>
  );
}

/** Runs one wallet transaction through the shared guard (local calldata == backend calldata). */
function useSigner() {
  const { signer, provider, getSnapshot } = useWallet();
  return (intent: CertificateIntent, prepare: () => Promise<{ transaction: import('../services/api').PreparedTransaction }>) => {
    if (!signer || !provider) throw new Error('Connect your wallet first.');
    return submitPreparedTransaction({
      provider, signer, getSnapshot, intent,
      prepare: () => prepare().catch((err) => { throw new Error(message(err, 'Failed to prepare the transaction.')); }),
    });
  };
}

function issueIntent(r: DocumentRequestView): CertificateIntent {
  return {
    kind: 'issueDocument',
    ids: [r.certificateId!],
    digests: [r.documentHash!],
    documentType: r.documentType,
    validUntil: r.validUntil ?? 0,
    coSigners: r.coSigners.map((c) => c.code),
  };
}

const FILTERS: { status: RequestStatus | 'ALL'; label: string }[] = [
  { status: 'SUBMITTED', label: 'New' },
  { status: 'READY_TO_SIGN', label: 'Ready to sign' },
  { status: 'AWAITING_APPROVALS', label: 'Awaiting co-signers' },
  { status: 'ISSUED', label: 'Issued' },
  { status: 'REJECTED', label: 'Rejected' },
  { status: 'ALL', label: 'All' },
];

function RequestsTab({ catalog, deptName }: { catalog: Catalog | null; deptName: (c: string) => string }) {
  const [all, setAll] = useState<DocumentRequestView[]>([]);
  const [filter, setFilter] = useState<RequestStatus | 'ALL'>('SUBMITTED');
  const [selected, setSelected] = useState<string | null>(null);
  const [batch, setBatch] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(() =>
    api.department.requests()
      .then((r) => { setAll(r.requests); setError(null); })
      .catch((err) => setError(message(err, 'Could not load requests.')))
      .finally(() => setLoading(false)), []);
  const load = useCallback(() => {
    setLoading(true);
    void fetchAll();
  }, [fetchAll]);
  useEffect(() => { void fetchAll(); }, [fetchAll]);

  const shown = filter === 'ALL' ? all : all.filter((r) => r.status === filter);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.status, f.status === 'ALL' ? all.length : all.filter((r) => r.status === f.status).length])), [all]);
  const current = all.find((r) => r.key === selected) ?? null;
  const batchable = (r: DocumentRequestView) => r.status === 'READY_TO_SIGN' && r.coSigners.length === 0;
  const batchRequests = all.filter((r) => batch.includes(r.key));
  const toggle = (r: DocumentRequestView) => {
    setBatch((b) => {
      if (b.includes(r.key)) return b.filter((k) => k !== r.key);
      const first = all.find((x) => x.key === b[0]);
      if (first && (first.documentType !== r.documentType || first.validUntil !== r.validUntil)) return [r.key];
      return [...b, r.key].slice(0, 50);
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900">Inbox</h2>
          <Button variant="ghost" size="sm" onClick={() => void load()} leftIcon={<RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />}>Refresh</Button>
        </div>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {FILTERS.map((f) => (
            <button key={f.status} type="button" onClick={() => { setFilter(f.status); setBatch([]); }}
              className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors',
                filter === f.status ? 'bg-slate-900 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:ring-slate-300')}>
              {f.label}
              <span className={cn('rounded-full px-1.5 text-[10px] tabular-nums', filter === f.status ? 'bg-white/20' : 'bg-slate-100 text-slate-500')}>{counts[f.status]}</span>
            </button>
          ))}
        </div>
        {error && <Alert>{error}</Alert>}
        {filter === 'READY_TO_SIGN' && shown.some(batchable) && (
          <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">Tip: tick several documents of the same type to sign them all at once.</p>
        )}
        {batchRequests.length > 1 && (
          <BatchSign key={batch.join()} requests={batchRequests} onDone={() => { setBatch([]); void load(); }} />
        )}
        <div className="space-y-2">
          {!loading && shown.length === 0 && (
            <EmptyState icon={Inbox} title="All caught up">No requests in this list right now.</EmptyState>
          )}
          {shown.map((r) => (
            <div key={r.key} className={cn('flex items-center gap-3 rounded-2xl border bg-white p-3 transition-all',
              selected === r.key ? 'border-brand-500 ring-4 ring-brand-500/10 shadow-soft' : 'border-slate-200/80 hover:border-slate-300 hover:shadow-soft')}>
              {batchable(r) && (
                <input type="checkbox" className="h-4 w-4 accent-brand-600" aria-label={`Select ${r.studentName}`}
                  checked={batch.includes(r.key)} onChange={() => toggle(r)} />
              )}
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer" onClick={() => setSelected(r.key)}>
                <Avatar name={r.studentName} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-sm font-bold text-slate-900">{r.studentName}</div>
                    <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(r.createdAt)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-xs text-slate-500">
                      {r.documentTypeName} · <span className="font-mono">{r.rollNumber}</span>{r.source === 'department' && ' · imported'}
                    </div>
                    {filter === 'ALL' && <RequestStatusBadge status={r.status} />}
                  </div>
                </div>
              </button>
            </div>
          ))}
        </div>
      </div>
      <div>
        {current ? (
          <RequestDetail key={current.key + current.status} request={current} catalog={catalog} deptName={deptName}
            onChanged={(r) => { setAll((list) => list.map((x) => (x.key === r.key ? r : x))); void load(); }} />
        ) : (
          <EmptyState icon={MousePointerClick} title="Select a request" className="h-full min-h-72">
            Pick a student's request from the inbox to check the details, generate the document and sign it.
          </EmptyState>
        )}
      </div>
    </div>
  );
}

function RequestDetail({ request: r, catalog, deptName, onChanged }: {
  request: DocumentRequestView; catalog: Catalog | null; deptName: (c: string) => string; onChanged: (r: DocumentRequestView) => void;
}) {
  const spec = catalog?.documentTypes.find((t) => t.code === r.documentType);
  const editable = r.status === 'SUBMITTED' || r.status === 'READY_TO_SIGN';
  const [issueDate, setIssueDate] = useState(() => r.issueDate ?? new Date().toISOString().slice(0, 10));
  const [fields, setFields] = useState<Record<string, string>>(r.fields ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [prepared, setPrepared] = useState(r);
  const transaction = useCertificateTransaction();
  const sign = useSigner();
  const dirty = editable && (issueDate !== prepared.issueDate || JSON.stringify(fields) !== JSON.stringify(prepared.fields ?? {}));

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.department.prepareDocument(r.key, issueDate, fields);
      setPrepared(updated);
      setFields(updated.fields ?? {});
    } catch (err) {
      setError(message(err, 'Could not generate the document.'));
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await api.department.reject(r.key, reason.trim()));
    } catch (err) {
      setError(message(err, 'Could not reject the request.'));
    } finally {
      setBusy(false);
    }
  };
  const issue = async () => {
    await transaction.run(
      () => sign(issueIntent(prepared), () => api.department.issuePrepare(r.key)),
      (hash) => api.department.issueTransaction(r.key, hash),
    );
  };
  useEffect(() => {
    if (transaction.confirmed) api.department.requests().then((res) => {
      const next = res.requests.find((x) => x.key === r.key);
      if (next) onChanged(next);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transaction.confirmed]);

  const ready = prepared.status === 'READY_TO_SIGN' && !dirty;
  const stage = prepared.status === 'REJECTED' ? 1
    : transaction.confirmed || prepared.status === 'ISSUED' || prepared.status === 'AWAITING_APPROVALS' ? 3
      : ready ? 2 : 1;

  return (
    <Card className="overflow-hidden animate-fade-up">
      <div className="border-b border-slate-100 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <DocTypeIcon type={r.documentType} size="lg" />
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{r.documentTypeName}</h2>
              <p className="text-xs text-slate-500">Requested {formatDateTime(r.createdAt)}</p>
            </div>
          </div>
          <RequestStatusBadge status={prepared.status} />
        </div>
        <Stepper className="mt-6" current={stage} failed={prepared.status === 'REJECTED'}
          steps={[{ label: 'Check request' }, { label: 'Generate PDF' }, { label: 'Sign' }]} />
      </div>

      <div className="space-y-6 p-5 sm:p-6">
        {/* Student details */}
        <div className="rounded-2xl bg-slate-50 p-4">
          <div className="mb-3 flex items-center gap-3">
            <Avatar name={r.studentName} className="h-10 w-10 bg-white text-brand-700 ring-1 ring-slate-200" />
            <div>
              <div className="text-sm font-bold text-slate-900">{r.studentName}</div>
              <div className="text-xs text-slate-500 break-all">{r.studentEmail}</div>
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs sm:grid-cols-[auto_1fr_auto_1fr]">
            <dt className="text-slate-500">Roll no.</dt><dd className="font-mono font-semibold text-slate-900">{r.rollNumber}</dd>
            <dt className="text-slate-500">Batch</dt><dd className="text-slate-900">{r.batch}</dd>
            <dt className="text-slate-500">Programme</dt><dd className="text-slate-900">{r.programme}</dd>
            {spec?.fields.filter((f) => f.by === 'student').map((f) => (
              <Fragment key={f.name}><dt className="text-slate-500">{f.label}</dt><dd className="text-slate-900">{r.fields?.[f.name] ?? '—'}</dd></Fragment>
            ))}
          </dl>
          <p className="mt-3 rounded-xl bg-white px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200"><span className="font-semibold">Purpose:</span> {r.purpose}</p>
        </div>
        <CoSignProgress request={prepared} />

        {error && <Alert>{error}</Alert>}

        {editable && spec && (
          <section className="space-y-3">
            <SectionTitle n={1} title="Fill in the department details" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Issue date" required hint={spec.validityDays ? `Valid for ${spec.validityDays} days from this date` : 'Does not expire'}>
                <input aria-label="Issue date" type="date" className={inputClass} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </Field>
              {spec.fields.filter((f) => f.by === 'department').map((f) => (
                <Field key={f.name} label={f.label} required={f.required}>
                  <input aria-label={f.label} className={inputClass} value={fields[f.name] ?? ''} maxLength={f.max} placeholder={f.placeholder}
                    onChange={(e) => setFields({ ...fields, [f.name]: e.target.value })} />
                </Field>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={generate} isLoading={busy} variant={ready ? 'outline' : 'primary'} leftIcon={<FileSignature className="h-4 w-4" />}>
                {prepared.status === 'READY_TO_SIGN' ? 'Regenerate document' : 'Generate document'}
              </Button>
              {!rejecting && <Button variant="ghost" onClick={() => setRejecting(true)} leftIcon={<XCircle className="h-4 w-4 text-rose-500" />}>Reject</Button>}
            </div>
            {rejecting && (
              <div className="space-y-3 rounded-2xl bg-rose-50/60 p-4 ring-1 ring-inset ring-rose-200">
                <Field label="Reason (sent to the student)" required>
                  <input aria-label="Rejection reason" className={inputClass} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Fee for semester 7 is still pending" />
                </Field>
                <div className="flex gap-2">
                  <Button variant="danger" size="sm" onClick={reject} disabled={reason.trim().length < 3} isLoading={busy}>Reject request</Button>
                  <Button variant="ghost" size="sm" onClick={() => setRejecting(false)}>Cancel</Button>
                </div>
              </div>
            )}
          </section>
        )}

        {prepared.documentHash && (
          <section className="space-y-3">
            {editable ? <SectionTitle n={2} title="Check the PDF and sign" /> : <h3 className="text-sm font-bold text-slate-900">Signed document</h3>}
            <PdfPreview title="Document preview" load={() => api.department.pdf(r.key)} refreshKey={prepared.documentHash} />
            {dirty && <Alert tone="warning">Details changed. Regenerate the document before signing.</Alert>}
            {ready && !transaction.confirmed && (
              <div className="space-y-3 rounded-2xl bg-brand-50/60 p-4 ring-1 ring-inset ring-brand-100">
                <TransactionProgress transaction={transaction} />
                <Button onClick={issue} size="lg" disabled={transaction.busy} isLoading={transaction.busy} loadingText="Confirm in MetaMask…" className="w-full"
                  leftIcon={<ShieldCheck className="h-5 w-5" />}>
                  Sign & issue on blockchain
                </Button>
                <p className="text-center text-[11px] text-slate-500">
                  MetaMask will ask you to confirm.
                  {prepared.coSigners.length > 0 && ` After you sign, ${prepared.coSigners.map((c) => c.name).join(', ')} must each approve it.`}
                </p>
              </div>
            )}
            {transaction.confirmed && (
              <Alert tone="success">Signed. The student has been notified and can download it now.</Alert>
            )}
            <details className="group rounded-2xl border border-slate-200">
              <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-500">
                Technical details <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
              </summary>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-slate-100 px-4 py-3 text-[11px] font-mono text-slate-600 break-all">
                <span className="text-slate-400">ID</span><span>{prepared.certificateId}</span>
                <span className="text-slate-400">SHA-256</span><span>{prepared.documentHash}</span>
                <span className="text-slate-400">Valid until</span><span className="font-sans">{prepared.validUntil ? formatDay(prepared.validUntil) : 'No expiry'}</span>
                {prepared.transactionHash && <><span className="text-slate-400">Tx</span><span>{prepared.transactionHash}</span></>}
              </div>
            </details>
            {prepared.certificateId && !editable && (
              <Link to={`/verify?id=${prepared.certificateId}`} className="inline-flex items-center gap-1 text-xs font-bold text-brand-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Open public verification
              </Link>
            )}
          </section>
        )}

        <details className="group border-t border-slate-100 pt-4">
          <summary className="flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /> History
          </summary>
          <div className="mt-3"><RequestTimeline request={prepared} departmentName={deptName} /></div>
        </details>
      </div>
    </Card>
  );
}

function SectionTitle({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-[11px] text-white">{n}</span>
      {title}
    </h3>
  );
}

function BatchSign({ requests, onDone }: { requests: DocumentRequestView[]; onDone: () => void }) {
  const transaction = useCertificateTransaction();
  const sign = useSigner();
  const first = requests[0]!;
  const keys = requests.map((r) => r.key);
  const run = () => transaction.run(
    () => sign({
      kind: 'batchDocument',
      ids: requests.map((r) => r.certificateId!),
      digests: requests.map((r) => r.documentHash!),
      documentType: first.documentType,
      validUntil: first.validUntil ?? 0,
    }, () => api.department.batchPrepare(keys)),
    (hash) => api.department.batchTransaction(keys, hash),
  );
  useEffect(() => { if (transaction.confirmed) onDone(); }, [transaction.confirmed, onDone]);
  return (
    <div className="space-y-2 rounded-2xl bg-linear-to-r from-brand-600 to-violet-600 p-3 text-white shadow-md animate-fade-up">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-semibold"><Layers className="h-4 w-4" /> {requests.length} × {first.documentTypeName} selected</span>
        <Button size="sm" variant="outline" onClick={run} isLoading={transaction.busy} loadingText="Confirm in MetaMask…">Sign all</Button>
      </div>
      <div className="text-slate-900"><TransactionProgress transaction={transaction} /></div>
    </div>
  );
}

function ApprovalsTab({ deptName }: { deptName: (c: string) => string }) {
  const [list, setList] = useState<DocumentRequestView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.department.approvals()
      .then((r) => { setList(r.requests); setError(null); })
      .catch((err) => setError(message(err, 'Could not load approvals.')));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <Alert>{error}</Alert>;
  if (!list) return <Card className="p-8 text-center text-sm text-slate-500">Loading…</Card>;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Waiting for your approval</h2>
        <p className="text-sm text-slate-500">Another department signed these and listed yours as a co-signer. Check your records (books returned, hostel dues, fees), then approve.</p>
      </div>
      {list.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Nothing to approve">No documents are waiting for your department right now.</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((r) => <ApprovalRow key={r.key} request={r} deptName={deptName} onDone={load} />)}
        </div>
      )}
    </div>
  );
}

function ApprovalRow({ request: r, deptName, onDone }: { request: DocumentRequestView; deptName: (c: string) => string; onDone: () => void }) {
  const [preview, setPreview] = useState(false);
  const transaction = useCertificateTransaction();
  const sign = useSigner();
  const approve = () => transaction.run(
    () => sign({ kind: 'approve', ids: [r.certificateId!] }, () => api.department.approvalPrepare(r.key)),
    (hash) => api.department.approvalTransaction(r.key, hash),
  );
  useEffect(() => { if (transaction.confirmed) onDone(); }, [transaction.confirmed, onDone]);
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start gap-3">
        <Avatar name={r.studentName} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="text-sm font-bold text-slate-900">{r.studentName} <span className="font-mono text-xs font-normal text-slate-500">{r.rollNumber}</span></div>
            <RequestStatusBadge status={r.status} />
          </div>
          <div className="text-xs text-slate-600">{r.documentTypeName} · signed by {r.departmentName}</div>
          <div className="text-[11px] text-slate-400">Purpose: {r.purpose}</div>
        </div>
      </div>
      <CoSignProgress request={r} />
      <div className="flex flex-wrap gap-2">
        {r.approvedByMe ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Your department has approved this.</span>
        ) : (
          <Button size="sm" onClick={approve} isLoading={transaction.busy} loadingText="Confirm in MetaMask…" leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}>
            Approve & sign
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setPreview((v) => !v)}>{preview ? 'Hide' : 'Preview'} document</Button>
      </div>
      <TransactionProgress transaction={transaction} />
      {preview && <PdfPreview title="Co-sign preview" load={() => api.department.pdf(r.key)} refreshKey={r.key} />}
      <details className="group text-xs">
        <summary className="flex cursor-pointer items-center gap-1 font-semibold text-slate-500"><ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /> History</summary>
        <div className="mt-3"><RequestTimeline request={r} departmentName={deptName} /></div>
      </details>
    </Card>
  );
}

const SAMPLE = `email,name,rollNumber,programme,batch,semester,sgpa,cgpa,result
lcs2023056@iiitl.ac.in,Prakash Kumar,LCS2023056,B.Tech CSE,2023-27,6,8.72,8.45,PASS
lci2023029@iiitl.ac.in,Aman Choudhary,LCI2023029,B.Tech IT,2023-27,6,8.10,8.02,PASS`;
function ResultsImport({ onImported }: { onImported: () => void }) {
  const [csv, setCsv] = useState(SAMPLE);
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  let rows: ResultRow[] = [];
  let parseError: string | null = null;
  try { rows = parseResultsCsv(csv); } catch (e) { parseError = (e as Error).message; }

  const onFile = async (file: File | undefined) => {
    if (file) setCsv(await file.text());
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.department.importResults(rows, issueDate);
      onImported();
    } catch (err) {
      setError(message(err, 'Import failed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="space-y-4 p-5 sm:p-6 self-start">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Publish semester results</h2>
          <p className="text-sm text-slate-500">Upload a CSV with up to 50 students. Each row becomes a result document, and you sign them all in one go from the Requests tab.</p>
        </div>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-5 text-center hover:border-brand-300 hover:bg-brand-50/30">
          <Upload className="h-6 w-6 text-brand-500" />
          <span className="text-sm font-semibold text-slate-700">Choose a CSV file</span>
          <span className="text-[11px] text-slate-400">or edit the sample below</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <textarea aria-label="Results CSV" className={cn(inputClass, 'font-mono text-[11px] min-h-[140px]')} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <Field label="Issue date">
          <input aria-label="Results issue date" type="date" className={inputClass} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
      </Card>
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Preview</h3>
          {!parseError && <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">{rows.length} student{rows.length === 1 ? '' : 's'}</span>}
        </div>
        {parseError && <Alert>{parseError}</Alert>}
        {error && <Alert>{error}</Alert>}
        {!parseError && rows.length > 0 && (
          <div className="overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500"><tr>{['Roll no.', 'Name', 'Sem', 'SGPA', 'CGPA', 'Result'].map((h) => <th key={h} className="px-3 py-2.5 text-left font-semibold">{h}</th>)}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.rollNumber + r.email} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-mono">{r.rollNumber}</td><td className="px-3 py-2 font-medium">{r.name}</td><td className="px-3 py-2">{r.semester}</td>
                  <td className="px-3 py-2 tabular-nums">{r.sgpa}</td><td className="px-3 py-2 tabular-nums">{r.cgpa}</td>
                  <td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', r.result.toUpperCase() === 'PASS' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>{r.result}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Button onClick={submit} size="lg" className="w-full" isLoading={busy} disabled={!!parseError || !rows.length || rows.length > 50} leftIcon={<Upload className="h-4 w-4" />}>
          Generate {rows.length} result document{rows.length === 1 ? '' : 's'}
        </Button>
      </Card>
    </div>
  );
}

function DepartmentsAdmin({ catalog }: { catalog: Catalog | null }) {
  const [issuers, setIssuers] = useState<{ wallet: string; active: boolean; department: string | null }[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [account, setAccount] = useState('');
  const [department, setDepartment] = useState('EXAM_CELL');
  const [attempt, setAttempt] = useState(0);
  const load = useCallback(() => {
    api.admin.getIssuers()
      .then((r) => { setIssuers(r.issuers); setListError(null); })
      .catch((err) => setListError(message(err, 'Could not load issuers.')));
  }, []);
  useEffect(() => { load(); }, [load]);
  const deptName = (code: string | null) => (code ? catalog?.departments.find((d) => d.code === code)?.name ?? code : 'None');
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-slate-900">Staff wallets</h2>
        {listError && <Alert tone="warning">{listError}</Alert>}
        {issuers && (
          <ul className="divide-y divide-slate-100">
            {issuers.map((i) => (
              <li key={i.wallet} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Building2 className="h-4 w-4" /></span>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{deptName(i.department)}</div>
                    <div className="font-mono text-[11px] text-slate-500">{shortHash(i.wallet, 6)}</div>
                  </div>
                </div>
                <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold', i.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                  {i.active ? 'Active' : 'Removed'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="space-y-4 p-5 sm:p-6 self-start">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Assign a department</h2>
          <p className="text-sm text-slate-500">Links a staff wallet to its department. The wallet must already have permission to issue documents.</p>
        </div>
        <Field label="Staff wallet address" required>
          <input aria-label="Issuer wallet address" className={cn(inputClass, 'font-mono text-xs')} value={account} onChange={(e) => setAccount(e.target.value.trim())} placeholder="0x…" />
        </Field>
        <Field label="Department" required>
          <select aria-label="Department" className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value)}>
            {catalog?.departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            <option value="">— Remove department —</option>
          </select>
        </Field>
        <AssignDepartment key={attempt} account={account} department={department} onDone={() => { setAttempt((a) => a + 1); load(); }} />
      </Card>
    </div>
  );
}

function AssignDepartment({ account, department, onDone }: { account: string; department: string; onDone: () => void }) {
  const transaction = useCertificateTransaction();
  const sign = useSigner();
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setError(null);
    if (!/^0x[0-9a-fA-F]{40}$/.test(account)) {
      setError('Enter a valid wallet address.');
      return;
    }
    await transaction.run(
      () => sign({ kind: 'setDepartment', account, department }, () => api.departmentsAdmin.prepare(account, department)),
      (hash) => api.departmentsAdmin.transaction(account, department, hash),
    );
  };
  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <TransactionProgress transaction={transaction} />
      {transaction.confirmed ? (
        <Alert tone="success">
          <div className="flex items-center justify-between gap-2">
            <span>Department saved.</span>
            <Button size="sm" variant="ghost" onClick={onDone}>Assign another</Button>
          </div>
        </Alert>
      ) : (
        <Button onClick={run} className="w-full" isLoading={transaction.busy} loadingText="Confirm in MetaMask…">Sign & assign</Button>
      )}
    </div>
  );
}
