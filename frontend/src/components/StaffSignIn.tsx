import { Link } from 'react-router-dom';
import { Building2, Check, KeyRound, Network, Wallet, ExternalLink } from 'lucide-react';
import { useWallet } from '../contexts/WalletContext';
import { useAuth } from '../contexts/AuthContext';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Alert } from './college';
import { cn } from '../lib/utils';

/**
 * Guided wallet sign-in for department staff: connect → correct network → sign the login message.
 * Each step explains itself, so staff never meet terms like "SIWE" or "chain ID".
 */
export function StaffSignIn({ title = 'Department sign-in required', subtitle }: { title?: string; subtitle?: React.ReactNode }) {
  const { address, isCorrectNetwork, connect, switchNetwork, error: walletError } = useWallet();
  const { isAuthenticated, login, isLoading, error: authError } = useAuth();
  const hasWallet = typeof window !== 'undefined' && !!window.ethereum;
  const raw = authError ?? walletError;
  // MetaMask withdrew this site's access to the account (often after switching or importing accounts).
  const notAuthorized = !!raw && (raw.includes('"code": 4100') || raw.includes('has not been authorized'));
  const friendly = (e: string | null) =>
    e === 'RATE_LIMITED' || e?.includes('RATE_LIMITED') ? 'Too many sign-in attempts. Wait a minute and try again.'
      : notAuthorized ? 'MetaMask has not given this site access to the selected account. Click "Reconnect", tick your department account in MetaMask, then sign in.'
      : e?.includes('ACTION_REJECTED') || e?.includes('"code": 4001') ? 'The sign-in message was rejected in MetaMask.'
      : e;
  const step = !address ? 0 : !isCorrectNetwork ? 1 : !isAuthenticated ? 2 : 3;

  const steps = [
    { icon: Wallet, title: 'Connect your department wallet', text: 'Open MetaMask and choose the account that belongs to your department.',
      action: hasWallet
        ? <Button onClick={() => void connect()} leftIcon={<Wallet className="h-4 w-4" />}>Connect MetaMask</Button>
        : <a href="https://metamask.io/download/" target="_blank" rel="noreferrer"><Button variant="outline" rightIcon={<ExternalLink className="h-3.5 w-3.5" />}>Install MetaMask</Button></a> },
    { icon: Network, title: 'Switch to the college network', text: 'MetaMask will ask to switch. It only changes which network the wallet uses.',
      action: <Button onClick={() => void switchNetwork()} leftIcon={<Network className="h-4 w-4" />}>Switch network</Button> },
    { icon: KeyRound, title: 'Sign in', text: 'Approve one sign-in message in MetaMask. It is free and does not send a transaction.',
      action: notAuthorized
        ? <Button onClick={() => void connect()} leftIcon={<Wallet className="h-4 w-4" />}>Reconnect</Button>
        : <Button onClick={() => void login()} isLoading={isLoading} loadingText="Check MetaMask…" leftIcon={<KeyRound className="h-4 w-4" />}>Sign in</Button> },
  ];

  return (
    <div className="mx-auto max-w-2xl py-6 sm:py-10 animate-fade-up">
      <Card className="overflow-hidden">
        <div className="bg-linear-to-br from-brand-600 via-violet-600 to-fuchsia-600 px-6 py-8 text-white sm:px-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><Building2 className="h-6 w-6" /></span>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-white/70">Staff sign-in</p>
          <h2 className="text-2xl font-extrabold">{title}</h2>
          <p className="mt-1 text-sm text-white/80">
            {subtitle ?? <>Department staff sign in with their MetaMask wallet. Students should use the <Link to="/student" className="font-semibold underline underline-offset-2">student portal</Link>, which only needs a college email.</>}
          </p>
        </div>
        <ol className="divide-y divide-slate-100">
          {steps.map((s, i) => {
            const done = i < step;
            const active = i === step;
            const StepIcon = s.icon;
            return (
              <li key={s.title} className={cn('flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:px-8', active ? 'bg-brand-50/40' : '')}>
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                  done ? 'bg-emerald-500 text-white' : active ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'bg-slate-100 text-slate-400')}>
                  {done ? <Check className="h-5 w-5" /> : <StepIcon className="h-5 w-5" />}
                </span>
                <div className="flex-1">
                  <p className={cn('text-sm font-bold', done || active ? 'text-slate-900' : 'text-slate-400')}>
                    <span className="mr-1.5 text-slate-400">{i + 1}.</span>{s.title}
                  </p>
                  <p className={cn('text-xs', active ? 'text-slate-600' : 'text-slate-400')}>
                    {done ? (i === 0 && address ? `Connected: ${address.slice(0, 6)}…${address.slice(-4)}` : 'Done') : s.text}
                  </p>
                </div>
                {active && <div className="shrink-0">{s.action}</div>}
              </li>
            );
          })}
        </ol>
        {(walletError || authError) && (
          <div className="px-6 pb-6 sm:px-8"><Alert>{friendly(raw)}</Alert></div>
        )}
      </Card>
    </div>
  );
}
