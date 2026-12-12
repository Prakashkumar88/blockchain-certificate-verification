import type { ResultRow } from '../services/api';
// Formatting and download helpers shared by the college document pages.

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDay(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return '—';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value + (value.length === 10 ? 'T00:00:00Z' : ''));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatHours(hours: number | null | undefined) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

export function timeAgo(value: string | null | undefined) {
  if (!value) return '';
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days} day${days === 1 ? '' : 's'} ago` : formatDateTime(value);
}

export function initials(name: string | null | undefined) {
  return (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}

export function shortHash(value: string | null | undefined, size = 8) {
  if (!value) return '—';
  return `${value.slice(0, size + 2)}…${value.slice(-6)}`;
}

export async function downloadBlob(load: () => Promise<Blob>, filename: string) {
  const blob = await load();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const inputClass =
  'mt-1.5 block w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-xl shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500 transition-colors disabled:bg-slate-50 disabled:text-slate-500';


const COLUMNS = ['email', 'name', 'rollNumber', 'programme', 'batch', 'semester', 'sgpa', 'cgpa', 'result'] as const;

export function parseResultsCsv(text: string): ResultRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const header = lines[0]!.split(',').map((h) => h.trim());
  if (COLUMNS.some((c, i) => header[i] !== c)) throw new Error(`The first line must be: ${COLUMNS.join(',')}`);
  return lines.slice(1).map((line, n) => {
    const cells = line.split(',').map((c) => c.trim());
    if (cells.length !== COLUMNS.length) throw new Error(`Line ${n + 2} has ${cells.length} values; expected ${COLUMNS.length}.`);
    return Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i]!])) as unknown as ResultRow;
  });
}

