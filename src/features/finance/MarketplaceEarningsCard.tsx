import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Clock3, Wallet } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { supabase } from '../../integrations/supabase/client';
import { toast } from 'sonner';

type Earnings = {
  blocked_balance: number;
  available_to_request: number;
  payout_in_progress: number;
  paid_total: number;
  currency: string;
};
type PayoutRow = {
  id: string;
  amount: number;
  payout_type: 'seller' | 'driver';
  status: string;
  created_at: string;
  payout_reference: string | null;
};

const money = (value: number, currency = 'AOA') =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value || 0);

const statusLabel: Record<string, string> = {
  awaiting_beneficiary_verification: 'A aguardar verificação bancária',
  awaiting_manual_payout: 'Pedido enviado à equipa financeira',
  processing: 'Em processamento',
  paid: 'Pago',
  failed: 'Falhou — pode voltar a solicitar',
  blocked: 'Retido',
  cancelled: 'Cancelado',
};

export default function MarketplaceEarningsCard({ userId }: { userId: string }) {
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [beneficiaryVerified, setBeneficiaryVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      // O saldo é a fonte principal. Falhas secundárias no histórico ou no
      // estado bancário nunca devem esconder os montantes já atribuídos.
      const [earningsResult, payoutResult, beneficiaryResult] = await Promise.all([
        (supabase as any).rpc('get_my_marketplace_earnings'),
        (supabase as any).from('marketplace_payouts')
          .select('id,amount,payout_type,status,created_at,payout_reference')
          .eq('recipient_user_id', userId)
          .order('created_at', { ascending: false })
          .limit(20),
        (supabase as any).rpc('get_my_marketplace_payout_beneficiary_status_v2'),
      ]);
      if (earningsResult.error) throw earningsResult.error;
      setEarnings((earningsResult.data?.[0] ?? null) as Earnings | null);
      setPayouts(payoutResult.error ? [] : ((payoutResult.data ?? []) as PayoutRow[]));
      setBeneficiaryVerified(
        !beneficiaryResult.error && (beneficiaryResult.data?.[0]?.status ?? null) === 'verified',
      );
    } catch (error) {
      console.error('[AgriLink] Marketplace earnings:', error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const requestWithdrawal = async () => {
    setRequesting(true);
    try {
      const { data, error } = await (supabase as any).rpc('request_my_marketplace_payout');
      if (error) throw error;
      toast.success(`${Number(data ?? 0)} repasse(s) enviado(s) para a equipa financeira.`);
      await load();
    } catch (error) {
      const message = (error as { message?: string })?.message ?? '';
      const friendly = message.includes('VERIFIED_PAYOUT_BENEFICIARY_REQUIRED')
        ? 'A sua conta bancária ainda não foi verificada pela equipa financeira.'
        : message.includes('NO_AVAILABLE_MARKETPLACE_BALANCE_TO_WITHDRAW')
          ? 'Não existe saldo disponível para levantamento neste momento.'
          : message || 'Não foi possível solicitar o levantamento.';
      toast.error(friendly);
    } finally {
      setRequesting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5" aria-label="Saldo das vendas AgriLink">
      <header className="flex items-center gap-3">
        <Wallet className="h-5 w-5 text-primary" />
        <div>
          <h2 className="font-semibold">Saldo das transacções AgriLink</h2>
          <p className="text-sm text-muted-foreground">Valores atribuídos pelas vendas e entregas concluídas.</p>
        </div>
      </header>
      {loading ? <p className="text-sm text-muted-foreground">A consultar saldo do Marketplace…</p> :
        loadError || !earnings ? <div className="space-y-2 text-sm"><p>Não foi possível carregar o saldo do Marketplace.</p><Button variant="outline" size="sm" onClick={() => void load()}>Tentar novamente</Button></div> :
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="text-xs text-emerald-900">Disponível para solicitar</p>
              <p className="mt-1 text-xl font-bold text-emerald-950">{money(Number(earnings.available_to_request), earnings.currency)}</p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="text-xs text-amber-900">Retido até conclusão/reconciliação</p>
              <p className="mt-1 text-xl font-bold text-amber-950">{money(Number(earnings.blocked_balance), earnings.currency)}</p>
            </div>
            <div className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">Levantamentos em curso</p>
              <p className="mt-1 text-lg font-semibold">{money(Number(earnings.payout_in_progress), earnings.currency)}</p>
            </div>
            <div className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">Total já pago</p>
              <p className="mt-1 text-lg font-semibold">{money(Number(earnings.paid_total), earnings.currency)}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">O pedido é encaminhado à equipa financeira. A transferência só é considerada paga após confirmação e registo do comprovativo.</p>
            <Button onClick={() => void requestWithdrawal()} disabled={requesting || loading || !beneficiaryVerified || Number(earnings.available_to_request) <= 0}>
              <ArrowDownToLine className="mr-2 h-4 w-4" />
              {requesting ? 'A solicitar…' : 'Solicitar levantamento'}
            </Button>
          </div>
          {!beneficiaryVerified && <p className="text-xs text-amber-800">Para levantar, submeta os dados bancários e aguarde a verificação da equipa financeira.</p>}
        </>
      }
      {payouts.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">Histórico de repasses</h3>
          {payouts.map((payout) => (
            <div key={payout.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <div>
                <p className="font-medium">{payout.payout_type === 'seller' ? 'Repasse de fornecedor' : 'Repasse de motorista'}</p>
                <p className="text-xs text-muted-foreground">{new Date(payout.created_at).toLocaleString('pt-AO')} · {statusLabel[payout.status] ?? payout.status}</p>
              </div>
              <span className="font-semibold tabular-nums">{money(Number(payout.amount))}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
