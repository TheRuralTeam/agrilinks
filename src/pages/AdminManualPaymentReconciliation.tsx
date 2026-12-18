import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { supabase } from "../integrations/supabase/client";
import { toast } from "sonner";
import { downloadPaymentReconciliationReceipt } from "../features/finance/financialTransactionReceipts";

type PendingPayment = {
  payment_intent_id: string;
  pre_order_id: string;
  buyer_id: string;
  amount: number;
  currency: string;
  buyer_transfer_reference: string;
  financial_snapshot: Record<string, any> | null;
  submitted_at: string;
};
type PaymentProofAdminRecord = { payment_intent_id:string; proof_path:string|null; note:string|null; submitted_at:string|null; review_started_at:string|null };

type ReconciliationForm = {
  bankCreditReference: string;
  creditedAmount: string;
  currency: string;
  creditedAt: string;
  evidenceReference: string;
  reviewerNote: string;
};

const localDateTime = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

const emptyForm = (payment: PendingPayment): ReconciliationForm => ({
  bankCreditReference: "",
  creditedAmount: String(Number(payment.amount).toFixed(2)),
  currency: payment.currency,
  creditedAt: localDateTime(),
  evidenceReference: "",
  reviewerNote: "",
});

export default function AdminManualPaymentReconciliation() {
  const [payments, setPayments] = useState<PendingPayment[]>([]);
  const [forms, setForms] = useState<Record<string, ReconciliationForm>>({});
  const [proofs,setProofs]=useState<Record<string,PaymentProofAdminRecord & { signedUrl:string|null }>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_list_pending_manual_payment_reconciliations");
      if (error) throw error;
      const rows = (data ?? []) as PendingPayment[];
      setPayments(rows);
      try {
        const { data: proofRows, error: proofError } = await (supabase as any).rpc("admin_get_marketplace_payment_proofs", { p_intent_ids: rows.map(row=>row.payment_intent_id) });
        if (proofError) throw proofError;
        const proofRecords=(proofRows??[]) as PaymentProofAdminRecord[];
        // Acesso aos comprovativos é emitido sob pedido, não em lote no carregamento.
        // Assim o URL temporário não expira enquanto o administrador analisa a fila.
        setProofs(Object.fromEntries(proofRecords.map(item=>[item.payment_intent_id,{...item,signedUrl:null}])));
      } catch(proofError) {
        console.error("Falha ao carregar comprovativos anexados:",proofError);
        setProofs({});
      }
      setForms((current) => {
        const next = { ...current };
        for (const payment of rows) {
          if (!next[payment.payment_intent_id]) next[payment.payment_intent_id] = emptyForm(payment);
        }
        return next;
      });
    } catch (error) {
      console.error("Falha ao carregar reconciliações:", error);
      toast.error("Não foi possível carregar os pagamentos pendentes. Confirme a permissão manage_payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openPaymentProof = async (payment: PendingPayment) => {
    const current = proofs[payment.payment_intent_id];
    if (!current?.proof_path) {
      toast.error("Esta intenção ainda não tem comprovativo anexado.");
      return;
    }
    try {
      const { data, error } = await supabase.storage
        .from("marketplace-payment-proofs")
        .createSignedUrl(current.proof_path, 300);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error("SIGNED_PROOF_URL_NOT_CREATED");
      setProofs((previous) => ({
        ...previous,
        [payment.payment_intent_id]: { ...current, signedUrl: data.signedUrl },
      }));
      toast.success("Acesso temporário ao comprovativo preparado. Abra o ficheiro para o analisar.");
    } catch (error) {
      console.error("Falha ao gerar acesso ao comprovativo:", error);
      toast.error("Não foi possível abrir o comprovativo. Actualize a fila e tente novamente.");
    }
  };

  const startReview = async (payment: PendingPayment) => {
    const proof = proofs[payment.payment_intent_id];
    if (!proof?.proof_path || !proof.signedUrl) {
      toast.error("A revisão só pode começar depois de receber e consultar o comprovativo do comprador.");
      return;
    }
    try {
      const { data, error } = await (supabase as any).rpc("admin_start_marketplace_payment_proof_review", { p_intent_id: payment.payment_intent_id });
      if(error)throw error;
      if(data!==true)throw new Error("PAYMENT_PROOF_REVIEW_LOCK_FAILED");
      setExpandedId(payment.payment_intent_id);
      setProofs((previous) => ({
        ...previous,
        [payment.payment_intent_id]: {
          ...proof,
          review_started_at: new Date().toISOString(),
        },
      }));
    } catch(error) {
      console.error("Falha ao iniciar revisão do comprovativo:",error);
      toast.error("Não foi possível iniciar a revisão. Confirme a permissão financeira e tente novamente.");
    }
  };

  const updateForm = (id: string, patch: Partial<ReconciliationForm>) => {
    setForms((current) => ({
      ...current,
      [id]: { ...(current[id] ?? emptyForm(payments.find((item) => item.payment_intent_id === id)!)), ...patch },
    }));
  };

  const reconcile = async (event: FormEvent<HTMLFormElement>, payment: PendingPayment) => {
    event.preventDefault();
    const form = forms[payment.payment_intent_id] ?? emptyForm(payment);
    const proof = proofs[payment.payment_intent_id];
    if (!proof?.proof_path || !proof.signedUrl) {
      toast.error("A reconciliação exige um comprovativo do comprador disponível para consulta.");
      return;
    }
    const recipientId = payment.financial_snapshot?.recipient_id
      ?? payment.financial_snapshot?.recipient_snapshot?.recipient_id;
    if (!recipientId) {
      toast.error("A intenção não contém o destinatário bancário original. Não é possível reconciliar com segurança.");
      return;
    }
    if (!form.bankCreditReference.trim() || !form.evidenceReference.trim() || !form.creditedAt) {
      toast.error("Indique a referência do crédito, a data e a referência da evidência bancária.");
      return;
    }
    setSavingId(payment.payment_intent_id);
    try {
      const { data, error } = await (supabase as any).rpc("admin_confirm_authorized_recipient_payment", {
        p_intent_id: payment.payment_intent_id,
        p_bank_credit_reference: form.bankCreditReference.trim(),
        p_credited_amount: Number(form.creditedAmount),
        p_currency: form.currency.trim().toUpperCase(),
        p_recipient_id: recipientId,
        p_credited_at: new Date(form.creditedAt).toISOString(),
        p_evidence_reference: form.evidenceReference.trim(),
        p_reviewer_note: form.reviewerNote.trim() || null,
      });
      if (error) throw error;
      if (data !== true) {
        toast.error("O crédito bancário ficou registado, mas o pagamento não foi concluído: a reserva de stock está bloqueada por indisponibilidade ou divergência. Não altere a referência bancária. Resolva o stock e volte a submeter exactamente os mesmos dados para retomar a reconciliação.");
        await load();
        return;
      }
      toast.success("Crédito bancário reconciliado, stock reservado e pré-compra marcada como paga.");
      try {
        await downloadPaymentReconciliationReceipt(payment.payment_intent_id);
        toast.success("Comprovativo de reconciliação gerado e arquivado.");
      } catch (receiptError) {
        console.error("Falha ao arquivar comprovativo de reconciliação:", receiptError);
        toast.error("O crédito foi reconciliado, mas o PDF não foi arquivado. Gere o comprovativo novamente a partir do histórico.");
      }
      setExpandedId(null);
      await load();
    } catch (error: any) {
      console.error("Falha na reconciliação bancária:", error);
      const message = String(error?.message ?? "");
      toast.error(message.includes("BANK_CREDIT_DOES_NOT_MATCH_PAYMENT_SNAPSHOT")
        ? "O montante, moeda ou destinatário não corresponde à intenção original."
        : message.includes("PAYMENT_ALREADY_RECONCILED")
          ? "Esta intenção já foi reconciliada."
          : message.includes("PAYER_CANNOT_RECONCILE_OWN_PAYMENT")
            ? "O comprador não pode reconciliar o próprio pagamento."
            : "Reconciliação recusada. Confirme o extracto bancário e os dados introduzidos.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <main className="min-h-screen bg-[#F6F8F5] px-4 py-6 text-[#17251B] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#56805D]">Controlo financeiro · P0</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Reconciliação de pagamentos</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600">Confirme o crédito directamente no extracto da conta AgriLink antes de aprovar uma intenção. O comprovativo do comprador não constitui confirmação bancária.</p>
          </div>
          <Button variant="outline" onClick={() => void load()} disabled={loading} className="gap-2"><RefreshCw className="h-4 w-4" /> Actualizar</Button>
        </div>

        <div role="alert" className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div><strong>Confirmação independente obrigatória.</strong> Consulte o extracto ou canal bancário oficial. Não utilize a referência indicada pelo comprador como referência de crédito do banco. A RPC valida montante, moeda, conta de destino, estado da intenção e permissão financeira.</div>
        </div>

        {loading ? <p className="py-12 text-center text-sm text-gray-500">A carregar intenções pendentes…</p> : payments.length === 0 ? (
          <div className="rounded-2xl border border-[#E1E9E1] bg-white p-10 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#397348]" />
            <h2 className="mt-3 font-semibold">Sem pagamentos pendentes de reconciliação</h2>
            <p className="mt-1 text-sm text-gray-500">As intenções comunicadas pelos compradores aparecerão aqui quando aguardarem confirmação financeira.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {payments.map((payment) => {
              const snapshot = payment.financial_snapshot?.recipient_snapshot ?? {};
              const form = forms[payment.payment_intent_id] ?? emptyForm(payment);
              const expanded = expandedId === payment.payment_intent_id;
              return (
                <article key={payment.payment_intent_id} className="rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <p className="text-lg font-bold tabular-nums">{new Intl.NumberFormat("pt-AO", { style: "currency", currency: payment.currency }).format(Number(payment.amount))}</p>
                      <p className="text-sm text-gray-600">Pré-compra #{payment.pre_order_id.slice(0, 8)} · Comprador #{payment.buyer_id.slice(0, 8)}</p>
                      <p className="break-all font-mono text-xs text-gray-500">Intenção: {payment.payment_intent_id}</p>
                      <p className="text-xs text-gray-500">Referência comunicada pelo comprador: {payment.buyer_transfer_reference}</p>
                      {proofs[payment.payment_intent_id]?.proof_path ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => void openPaymentProof(payment)}>
                            {proofs[payment.payment_intent_id]?.signedUrl ? "Renovar acesso ao comprovativo" : "Consultar comprovativo"}
                          </Button>
                          {proofs[payment.payment_intent_id]?.signedUrl && (
                            <a className="inline-flex min-h-9 items-center rounded-md border border-[#08803C]/40 px-3 text-sm font-semibold text-[#06582C] underline-offset-4 hover:underline" href={proofs[payment.payment_intent_id]?.signedUrl??undefined} target="_blank" rel="noreferrer">Abrir ficheiro</a>
                          )}
                          {proofs[payment.payment_intent_id]?.note&&<p className="w-full text-xs text-gray-600">Nota do comprador: {proofs[payment.payment_intent_id]?.note}</p>}
                        </div>
                      ) : <p className="text-xs text-amber-700">Sem ficheiro de comprovativo anexado a esta intenção.</p>}
                    </div>
                    <div className="shrink-0 text-sm sm:text-right">
                      <p className="font-semibold">{snapshot.display_name ?? "Conta AgriLink"}</p>
                      <p className="text-gray-500">{snapshot.bank_name ?? "Instituição não identificada"} · {snapshot.account_holder ?? "Titular não indicado"}</p>
                      <p className="font-mono text-xs text-gray-500">{snapshot.account_identifier ?? "Conta não disponível"}</p>
                      <p className="mt-1 text-xs text-gray-400">Submetido: {new Date(payment.submitted_at).toLocaleString("pt-AO")}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <Button variant={expanded ? "outline" : "default"} onClick={() => expanded ? setExpandedId(null) : void startReview(payment)} disabled={!expanded && (!proofs[payment.payment_intent_id]?.proof_path || !proofs[payment.payment_intent_id]?.signedUrl)}>
                      {expanded ? "Fechar formulário" : proofs[payment.payment_intent_id]?.review_started_at ? "Continuar revisão" : "Iniciar revisão bancária"}
                    </Button>
                  </div>
                  {expanded && (
                    <form onSubmit={(event) => void reconcile(event, payment)} className="mt-5 grid gap-3 border-t border-[#E7EDE7] pt-5 sm:grid-cols-2">
                      <div className="sm:col-span-2 flex items-center gap-2 text-sm font-semibold text-[#246B3A]"><ShieldCheck className="h-4 w-4" /> Dados confirmados no banco</div>
                      <Input aria-label="Referência do crédito bancário" placeholder="Referência da transacção no banco" value={form.bankCreditReference} onChange={(event) => updateForm(payment.payment_intent_id, { bankCreditReference: event.target.value })} required />
                      <Input aria-label="Montante creditado" type="number" min="0.01" step="0.01" placeholder="Montante creditado" value={form.creditedAmount} onChange={(event) => updateForm(payment.payment_intent_id, { creditedAmount: event.target.value })} required />
                      <Input aria-label="Moeda" value={form.currency} onChange={(event) => updateForm(payment.payment_intent_id, { currency: event.target.value })} required />
                      <Input aria-label="Data e hora do crédito" type="datetime-local" value={form.creditedAt} onChange={(event) => updateForm(payment.payment_intent_id, { creditedAt: event.target.value })} required />
                      <Input aria-label="Referência da evidência bancária" placeholder="Referência do extracto / documento interno" value={form.evidenceReference} onChange={(event) => updateForm(payment.payment_intent_id, { evidenceReference: event.target.value })} required />
                      <Textarea aria-label="Nota do revisor" placeholder="Nota interna (opcional)" value={form.reviewerNote} onChange={(event) => updateForm(payment.payment_intent_id, { reviewerNote: event.target.value })} />
                      <div className="sm:col-span-2 flex flex-wrap justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setExpandedId(null)}>Cancelar</Button>
                        <Button type="submit" disabled={savingId === payment.payment_intent_id}>{savingId === payment.payment_intent_id ? "A reconciliar…" : "Confirmar crédito recebido"}</Button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
