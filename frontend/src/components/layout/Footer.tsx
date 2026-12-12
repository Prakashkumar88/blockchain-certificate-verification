import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200/70 bg-white/60 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-linear-to-br from-brand-600 to-violet-600 text-white">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <span><span className="font-bold text-slate-800">CertiVerify</span> · College documents, signed by departments and checkable by anyone.</span>
        </div>
        <nav className="flex flex-wrap items-center gap-4 font-medium">
          <Link to="/verify" className="hover:text-slate-800">Verify a document</Link>
          <Link to="/student" className="hover:text-slate-800">Students</Link>
          <Link to="/department" className="hover:text-slate-800">Staff</Link>
          <Link to="/insights" className="hover:text-slate-800">Insights</Link>
        </nav>
      </div>
    </footer>
  );
}
