import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ShieldCheck, AlertTriangle, LogOut, Menu, X, Home, ScanSearch, GraduationCap, Building2, BarChart3, Copy, Check,
  ChevronDown, KeyRound, FileStack,
} from 'lucide-react';
import { useWallet } from '../../contexts/WalletContext';
import { useAuth } from '../../contexts/AuthContext';
import { cn } from '../../lib/utils';

const LINKS = [
  { name: 'Home', path: '/', icon: Home },
  { name: 'Verify', path: '/verify', icon: ScanSearch },
  { name: 'Students', path: '/student', icon: GraduationCap },
  { name: 'Staff desk', path: '/department', icon: Building2 },
  { name: 'Insights', path: '/insights', icon: BarChart3 },
];

// A scanned QR link ("/?id=…") shows the verification page, so highlight Verify for it.
const isActive = (pathname: string, path: string, search = '') => {
  const current = pathname === '/' && new URLSearchParams(search).has('id') ? '/verify' : pathname;
  return path === '/' ? current === '/' : current.startsWith(path);
};

export function Navbar() {
  const location = useLocation();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2.5 rounded-lg" aria-label="CertiVerify home">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br from-brand-600 to-violet-600 text-white shadow-md shadow-brand-600/25">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span className="leading-tight">
            <span className="block text-[17px] font-extrabold tracking-tight text-slate-900">CertiVerify</span>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">College Document Desk</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 rounded-full border border-slate-200/80 bg-white/70 p-1 shadow-sm lg:flex" aria-label="Main navigation">
          {LINKS.map((l) => {
            const active = isActive(location.pathname, l.path, location.search);
            return (
              <Link key={l.path} to={l.path}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                  active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                <l.icon className={cn('h-4 w-4', active ? 'text-brand-300' : 'text-slate-400')} />
                {l.name}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <AccountMenu />
          <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Toggle navigation menu"
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="space-y-1 border-t border-slate-200 bg-white px-4 py-3 lg:hidden" aria-label="Mobile navigation">
          {LINKS.map((l) => {
            const active = isActive(location.pathname, l.path, location.search);
            return (
              <Link key={l.path} to={l.path} onClick={() => setOpen(false)}
                className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold',
                  active ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-50')}>
                <l.icon className={cn('h-4 w-4', active ? 'text-brand-600' : 'text-slate-400')} />
                {l.name}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}

/** Wallet status for staff. Hidden entirely until a wallet is connected, so students never see it. */
function AccountMenu() {
  const { address, isCorrectNetwork, switchNetwork } = useWallet();
  const { isAuthenticated, login, logout, isLoading } = useAuth();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!address) return null;
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  const copy = () => {
    void navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!isCorrectNetwork) {
    return (
      <button type="button" onClick={() => void switchNetwork()}
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100">
        <AlertTriangle className="h-3.5 w-3.5" /> Wrong network · Switch
      </button>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-slate-300">
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-full text-white', isAuthenticated ? 'bg-linear-to-br from-emerald-500 to-teal-500' : 'bg-slate-400')}>
          <Building2 className="h-3.5 w-3.5" />
        </span>
        <span className="hidden sm:inline font-mono">{short}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-lift animate-fade-up">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Staff wallet</p>
            <button type="button" onClick={copy} className="mt-0.5 flex items-center gap-1.5 font-mono text-sm text-slate-800" title="Copy address">
              {short} {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
            </button>
            <p className={cn('mt-1 text-xs font-semibold', isAuthenticated ? 'text-emerald-700' : 'text-amber-700')}>
              {isAuthenticated ? '● Signed in' : '● Connected, not signed in'}
            </p>
          </div>
          <Link to="/department" onClick={() => setOpen(false)} className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Building2 className="h-4 w-4 text-slate-400" /> Staff desk
          </Link>
          <Link to="/dashboard" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <FileStack className="h-4 w-4 text-slate-400" /> General certificate tools
          </Link>
          {isAuthenticated ? (
            <button type="button" disabled={isLoading} onClick={() => { setOpen(false); void logout(); }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          ) : (
            <button type="button" disabled={isLoading} onClick={() => { setOpen(false); void login(); }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">
              <KeyRound className="h-4 w-4" /> Sign in
            </button>
          )}
        </div>
      )}
    </div>
  );
}
