import { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Clock, Hourglass, Inbox, RefreshCw } from 'lucide-react';
import { api, type Stats, type TurnaroundSummary } from '../services/api';
import { apiErrorMessage } from '../services/apiErrors';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { formatDateTime, formatHours } from '../lib/college';
import { Alert, PageHeader } from '../components/college';

/** Turnaround per department: request → fully issued. No personal data is shown. */
export default function Insights() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fetchStats = () => api.stats()
    .then((s) => { setStats(s); setError(null); })
    .catch((err) => setError(apiErrorMessage(err, 'Could not load statistics.')))
    .finally(() => setLoading(false));
  const load = () => {
    setLoading(true);
    void fetchStats();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void fetchStats(); }, []);

  const o = stats?.overall;
  return (
    <div className="space-y-6 pb-12 animate-fade-up">
      <PageHeader icon={BarChart3} eyebrow="Insights" title="How fast are documents issued?"
        description="Time from a student's request to a fully signed document, for each department. No personal data is shown."
        actions={<Button variant="outline" size="sm" onClick={() => void load()} leftIcon={<RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />}>Refresh</Button>} />
      {error && <Alert>{error}</Alert>}
      {o && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Tile icon={Inbox} tint="from-brand-500 to-violet-500" label="Requests" value={String(o.total)} />
            <Tile icon={CheckCircle2} tint="from-emerald-500 to-teal-500" label="Issued" value={String(o.issued)} sub={`${o.rejected} rejected`} />
            <Tile icon={Clock} tint="from-sky-500 to-cyan-500" label="Median turnaround" value={formatHours(o.medianHours)} sub={`average ${formatHours(o.averageHours)}`} />
            <Tile icon={Hourglass} tint="from-amber-500 to-orange-500" label="Open now" value={String(o.open)} sub={o.oldestOpenHours !== null ? `oldest ${formatHours(o.oldestOpenHours)}` : 'none waiting'} />
          </div>
          <Breakdown title="By department" rows={stats.byDepartment} />
          <Breakdown title="By document type" rows={stats.byType} />
          <p className="text-[11px] text-slate-400">Generated {formatDateTime(stats.generatedAt)}. Turnaround counts only fully issued documents (all co-signatures included).</p>
        </>
      )}
    </div>
  );
}

function Tile({ icon: Icon, tint, label, value, sub }: { icon: React.ComponentType<{ className?: string }>; tint: string; label: string; value: string; sub?: string }) {
  return (
    <Card className="p-5">
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-linear-to-br ${tint} text-white shadow-sm`}><Icon className="h-5 w-5" /></span>
      <div className="mt-3 text-3xl font-extrabold text-slate-900 tabular-nums">{value}</div>
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-400">{sub}</div>}
    </Card>
  );
}

function Breakdown({ title, rows }: { title: string; rows: (TurnaroundSummary & { name: string })[] }) {
  const max = Math.max(1 / 60, ...rows.map((r) => r.medianHours ?? 0));
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 text-base font-extrabold text-slate-900">{title}</h2>
      {rows.length === 0 ? <p className="text-xs text-slate-500">No requests yet.</p> : (
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1.5 text-left font-semibold">Name</th>
                <th className="text-right font-semibold">Requests</th>
                <th className="text-right font-semibold">Issued</th>
                <th className="text-right font-semibold">Open</th>
                <th className="pl-4 text-left font-semibold w-1/3">Median turnaround</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className="border-t border-slate-100">
                  <td className="py-2 font-medium text-slate-800">{r.name}</td>
                  <td className="text-right tabular-nums">{r.total}</td>
                  <td className="text-right tabular-nums">{r.issued}</td>
                  <td className="text-right tabular-nums">{r.open}{r.awaitingApprovals ? <span className="text-amber-700"> ({r.awaitingApprovals} co-sign)</span> : null}</td>
                  <td className="pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 flex-1 rounded-full bg-slate-100">
                        <div className="h-2.5 rounded-full bg-linear-to-r from-brand-500 to-violet-500" style={{ width: `${((r.medianHours ?? 0) / max) * 100}%` }} />
                      </div>
                      <span className="w-16 text-right tabular-nums text-slate-600">{formatHours(r.medianHours)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
