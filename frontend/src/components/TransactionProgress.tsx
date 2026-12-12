import type { useCertificateTransaction } from '../hooks/useCertificateTransaction';
import { Loader2, AlertCircle } from 'lucide-react';
import { Button } from './ui/Button';

export function TransactionProgress({ transaction }: { transaction: ReturnType<typeof useCertificateTransaction> }) {
  if (transaction.phase === 'idle' || transaction.confirmed) return null;
  return (
    <div className={transaction.phase === 'failed' ? 'rounded-xl bg-rose-50 ring-1 ring-inset ring-rose-200 p-4 space-y-3 text-sm text-rose-900' : 'rounded-xl bg-white ring-1 ring-inset ring-slate-200 p-4 space-y-3 text-sm text-slate-700'} aria-live="polite">
      <p role={transaction.phase === 'failed' ? 'alert' : 'status'} className="flex items-start gap-2">
        {transaction.phase === 'failed' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" /> : <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-brand-500" />}
        <span>
        {transaction.message || (transaction.phase === 'signature'
          ? 'Confirm the transaction in MetaMask.'
          : transaction.phase === 'receipt'
            ? 'Transaction submitted. Waiting for receipt confirmation.'
            : 'Checking receipt and reconciling with the registry.')}
        </span>
      </p>
      {transaction.hash && <>
        <p className="break-all font-mono text-xs">Transaction hash: {transaction.hash}</p>
        <p>The transaction may already exist on-chain. Do not submit it again. This check reuses the existing transaction hash.</p>
        <Button type="button" variant="outline" size="sm" disabled={transaction.busy} onClick={transaction.retry}>
          Check transaction status
        </Button>
      </>}
    </div>
  );
}
