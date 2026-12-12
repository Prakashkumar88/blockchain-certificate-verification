import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Building2, CheckCircle2, Clock, FileSignature, GraduationCap, QrCode, ScanSearch, Send, ShieldCheck, Sparkles,
} from 'lucide-react';
import { api, type Catalog } from '../services/api';
import { DocTypeIcon } from '../components/college';
import Verify from './Verify';

export default function Home() {
  // QR codes printed on documents open "/?id=…": go straight to the verification result.
  const linked = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('id');
  if (linked) return <Verify />;
  return <Landing />;
}

function Landing() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => { api.catalog().then(setCatalog).catch(() => {}); }, []);
  const deptName = (code: string) => catalog?.departments.find((d) => d.code === code)?.name ?? code;

  return (
    <div className="space-y-16 pb-12 animate-fade-up">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] bg-linear-to-br from-brand-700 via-violet-700 to-fuchsia-700 px-6 py-14 text-white shadow-lift sm:px-12 sm:py-20">
        <div aria-hidden="true" className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-32 left-1/3 h-80 w-80 rounded-full bg-sky-400/20 blur-3xl" />
        <div className="relative grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-white/25">
              <Sparkles className="h-3.5 w-3.5" /> No more paper files and queues
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] sm:text-5xl">
              College documents,<br />signed in minutes.
            </h1>
            <p className="mt-4 max-w-xl text-base text-white/80 sm:text-lg">
              Request a bonafide certificate, fee receipt, result or No Dues online. The department signs it digitally,
              and anyone can check that it is genuine by scanning its QR code.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/student" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-brand-700 shadow-lg transition hover:bg-brand-50">
                <GraduationCap className="h-4 w-4" /> I'm a student <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/verify" className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/30 transition hover:bg-white/20">
                <ScanSearch className="h-4 w-4" /> Verify a document
              </Link>
            </div>
          </div>
          <HeroDocument />
        </div>
      </section>

      {/* Roles */}
      <section className="grid gap-5 md:grid-cols-3">
        <RoleCard to="/student" icon={GraduationCap} tint="from-brand-500 to-violet-500" title="Students"
          text="Sign in with your college email. Request a document, follow its progress and download the signed PDF." cta="Open student portal" />
        <RoleCard to="/department" icon={Building2} tint="from-emerald-500 to-teal-500" title="Department staff"
          text="See every request in one queue, generate the document from a template and sign it with your department wallet." cta="Open staff desk" />
        <RoleCard to="/verify" icon={ShieldCheck} tint="from-sky-500 to-cyan-500" title="Anyone checking a document"
          text="Banks, employers and scholarship offices can scan the QR code or upload the PDF to confirm it is genuine." cta="Verify a document" />
      </section>

      {/* How it works */}
      <section>
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-600">How it works</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">From request to signed document</h2>
        </div>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Send, title: 'Request online', text: 'The student picks a document and says what it is for.' },
            { icon: FileSignature, title: 'Department signs', text: 'Staff check their records, generate the PDF and sign it.' },
            { icon: CheckCircle2, title: 'Co-sign if needed', text: 'For No Dues, the library, hostel and accounts each approve.' },
            { icon: QrCode, title: 'Download & share', text: 'The student downloads the PDF. Its QR code proves it is genuine.' },
          ].map((s, i) => (
            <li key={s.title} className="relative rounded-2xl border border-slate-200/70 bg-white p-5 shadow-soft">
              <span className="absolute right-4 top-4 text-3xl font-extrabold text-slate-100">{i + 1}</span>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><s.icon className="h-5 w-5" /></span>
              <h3 className="mt-3 text-sm font-bold text-slate-900">{s.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Document types */}
      {catalog && catalog.documentTypes.length > 0 && (
        <section className="rounded-[2rem] border border-slate-200/70 bg-white/70 p-6 shadow-soft sm:p-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-brand-600">Available documents</p>
              <h2 className="mt-1 text-2xl font-extrabold text-slate-900">What you can request</h2>
            </div>
            <Link to="/student" className="inline-flex items-center gap-1 text-sm font-bold text-brand-700 hover:text-brand-800">
              Request one now <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {catalog.documentTypes.map((t) => (
              <div key={t.code} className="rounded-2xl border border-slate-100 bg-white p-5">
                <DocTypeIcon type={t.code} />
                <h3 className="mt-3 text-sm font-bold text-slate-900">{t.name}</h3>
                <p className="mt-1 text-xs text-slate-500">Signed by {deptName(t.department)}</p>
                <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  <Clock className="h-3 w-3" /> {t.validityDays ? `Valid ${t.validityDays} days` : 'Does not expire'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function RoleCard({ to, icon: Icon, tint, title, text, cta }: {
  to: string; icon: React.ComponentType<{ className?: string }>; tint: string; title: string; text: string; cta: string;
}) {
  return (
    <Link to={to} className="group flex flex-col rounded-2xl border border-slate-200/70 bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
      <span className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-linear-to-br ${tint} text-white shadow-md`}><Icon className="h-6 w-6" /></span>
      <h3 className="mt-4 text-lg font-bold text-slate-900">{title}</h3>
      <p className="mt-1 flex-1 text-sm leading-relaxed text-slate-500">{text}</p>
      <span className="mt-5 inline-flex items-center gap-1 text-sm font-bold text-brand-700">
        {cta} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/** Decorative mock of a signed document. */
function HeroDocument() {
  return (
    <div aria-hidden="true" className="relative mx-auto hidden w-full max-w-sm lg:block">
      <div className="absolute inset-0 translate-x-4 translate-y-4 rotate-3 rounded-2xl bg-white/20" />
      <div className="relative rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600">Examination Cell</p>
            <p className="text-sm font-extrabold">Bonafide Certificate</p>
          </div>
          <DocTypeIcon type="BONAFIDE" size="sm" />
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-2 w-full rounded bg-slate-100" />
          <div className="h-2 w-11/12 rounded bg-slate-100" />
          <div className="h-2 w-4/5 rounded bg-slate-100" />
          <div className="h-2 w-2/3 rounded bg-slate-100" />
        </div>
        <div className="mt-6 flex items-end justify-between">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-600/20">
              <CheckCircle2 className="h-3.5 w-3.5" /> Digitally signed
            </span>
            <p className="mt-2 text-[10px] text-slate-400">Valid until 9 June 2027</p>
          </div>
          <div className="grid h-16 w-16 grid-cols-4 gap-0.5 rounded-lg border border-slate-200 p-1.5">
            {[1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1].map((on, i) => (
              <span key={i} className={on ? 'rounded-[2px] bg-slate-800' : ''} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
