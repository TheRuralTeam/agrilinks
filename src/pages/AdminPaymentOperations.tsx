import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Landmark, RefreshCw, ShieldCheck, FileCheck2, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { supabase } from "../integrations/supabase/client";
import type { Json } from "../integrations/supabase/types";
import {
  createP2PPaymentProofLink,
  fetchP2PManualBankEnabled,
  reconcileAndCompleteP2POrder,
} from "../features/p2p/p2pService";

type CommissionCandidate = {
  pre_order_id: string;
  product_total: number;
  freight_total: number;
  driver_id: string;
  freight_commission_rate: number | null;
  configured_at: string | null;
};

type ReconciliationCandidate = {
  payment_intent_id: string;
  pre_order_id: string;
  buyer_id: string;
  amount: number;
  currency: string;
  buyer_transfer_reference: string;
  financial_snapshot: Json;
  submitted_at: string;
};

type RecipientSnapshot = {
  display_name?: string;
  account_identifier?: string;
  account_holder?: string;
  bank_name?: string;
  channel?: string;
};

type RecipientReceiptReview = {
  decision: "not_received";
  reviewer_note: string;
  reviewer_id: string;
  reviewed_at: string;
};

type AdminPaymentProof = {
  proof_path: string | null;
  submitted_at: string | null;
  review_started_at: string | null;
  signed_url: string | null;
};

type FinancialSnapshot = {
  recipient_id?: string;
  product_gross?: number;
  freight_gross?: number;
  supplier_commission_amount?: number;
  freight_commission_amount?: number;
  supplier_net_amount?: number;
  driver_net_amount?: number;
  freight_commission_rate?: number;
  recipient_snapshot?: RecipientSnapshot;
  recipient_receipt_review?: RecipientReceiptReview | null;
};

type ReconciliationDraft = {
  bankReference: string;
  amount: string;
  recipientId: string;
  creditedAt: string;
  evidenceReference: string;
  note: string;
};

type P2PReconciliationCandidate = {
  p2p_order_id: string;
  pre_order_id: string;
  buyer_id: string;
  beneficiary_id: string;
  amount: number;
  currency: string;
  transfer_reference: string | null;
  proof_path: string;
  proof_uploaded_at: string;
  beneficiary_confirmed_at: string;
  beneficiary_note: string | null;
  account_holder: string;
  account_identifier: string;
  source_bank_name: string | null;
  source_account_last4: string | null;
  source_holder_declared: string | null;
  source_transfer_at: string | null;
  submitted_at: string | null;
};

type P2PReconciliationDraft = {
  bankReference: string;
  amount: string;
  creditedAt: string;
  evidenceReference: string;
  note: string;
};

const localDateTimeValue = () => {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
};

const readSnapshot = (value: Json): FinancialSnapshot | null => {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const recipient = value.recipient_snapshot;
  if (recipient && !Array.isArray(recipient) && typeof recipient === "object") {
    return { ...value, recipient_snapshot: recipient } as FinancialSnapshot;
  }
  return value as FinancialSnapshot;
};

const formatMoney = (value: number, currency = "AOA") =>
  new Intl.NumberFormat("pt-AO", { style: "currency", currency }).format(value);

export default function AdminPaymentOperations({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [commissionCandidates, setCommissionCandidates] = useState<CommissionCandidate[]>([]);
  const [reconciliations, setReconciliations] = useState<ReconciliationCandidate[]>([]);
  const [p2pReconciliations, setP2PReconciliations] = useState<P2PReconciliationCandidate[]>([]);
  const [p2pEnabled, setP2pEnabled] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, ReconciliationDraft>>({});
  const [p2pDrafts, setP2PDrafts] = useState<Record<string, P2PReconciliationDraft>>({});
  const [p2pProofLinks, setP2PProofLinks] = useState<Record<string, string>>({});
  const [paymentProofs, setPaymentProofs] = useState<Record<string, AdminPaymentProof>>({});
  const [notReceivedNotes, setNotReceivedNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [freightLoadId, setFreightLoadId] = useState("");
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p2pGateEnabled = await fetchP2PManualBankEnabled().catch(() => false);
      setP2pEnabled(p2pGateEnabled);
      const [commissionResult, reconciliationResult] = await Promise.all([
        supabase.rpc("admin_list_marketplace_commission_candidates"),
        supabase.rpc("admin_list_pending_manual_payment_reconciliations"),
      ]);
      if (commissionResult.error) throw commissionResult.error;
      if (reconciliationResult.error) throw reconciliationResult.error;

      const nextReconciliations = (reconciliationResult.data ?? []) as ReconciliationCandidate[];
      const proofResult = await (supabase as any).rpc("admin_get_marketplace_payment_proofs", {
        p_intent_ids: nextReconciliations.map((item) => item.payment_intent_id),
      });
      if (proofResult.error) throw proofResult.error;
      const proofRows = (proofResult.data ?? []) as Array<{
        payment_intent_id: string;
        proof_path: string | null;
        submitted_at: string | null;
        review_started_at: string | null;
      }>;
      const proofPaths = proofRows.flatMap((item) => item.proof_path ? [item.proof_path] : []);
      const signedProofs = proofPaths.length
        ? await supabase.storage.from("marketplace-payment-proofs").createSignedUrls(proofPaths, 60)
        : { data: [], error: null };
      const signedUrls = new Map((signedProofs.error ? [] : signedProofs.data ?? [])
        .filter((item) => item.path && item.signedUrl)
        .map((item) => [item.path!, item.signedUrl!]));
      setPaymentProofs(Object.fromEntries(proofRows.map((item) => [item.payment_intent_id, {
        ...item,
        signed_url: item.proof_path ? signedUrls.get(item.proof_path) ?? null : null,
      }])));
      let nextP2PReconciliations: P2PReconciliationCandidate[] = [];
      if (p2pGateEnabled) {
        const p2pResult = await supabase.rpc("admin_list_p2p_orders_ready_for_reconciliation");
        if (p2pResult.error) throw p2pResult.error;
        nextP2PReconciliations = (p2pResult.data ?? []) as P2PReconciliationCandidate[];
      }
      setCommissionCandidates((commissionResult.data ?? []) as CommissionCandidate[]);
      setReconciliations(nextReconciliations);
      setP2PReconciliations(nextP2PReconciliations);
      setDrafts((previous) => {
        const next = { ...previous };
        for (const item of nextReconciliations) {
          if (next[item.payment_intent_id]) continue;
          const snapshot = readSnapshot(item.financial_snapshot);
          next[item.payment_intent_id] = {
            bankReference: "",
            amount: String(item.amount),
            recipientId: snapshot?.recipient_id ?? "",
            creditedAt: localDateTimeValue(),
            evidenceReference: "",
            note: "",
          };
        }
        return next;
      });
      setP2PDrafts((previous) => {
        const next = { ...previous };
        for (const item of nextP2PReconciliations) {
          if (next[item.p2p_order_id]) continue;
          next[item.p2p_order_id] = {
            bankReference: "",
            amount: String(item.amount),
            creditedAt: localDateTimeValue(),
            evidenceReference: "",
            note: "",
          };
        }
        return next;
      });
    } catch (error) {
      console.error("Falha ao carregar operações financeiras:", error);
      toast.error("Não foi possível carregar as operações financeiras.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setCommissionRate = async (item: CommissionCandidate, rate: string) => {
    const parsedRate = Number(rate);
    if (!Number.isFinite(parsedRate) || parsedRate < 8 || parsedRate > 10) {
      toast.error("A comissão de frete deve estar entre 8% e 10%.");
      return;
    }
    setSavingKey(item.pre_order_id);
    try {
      const { error } = await supabase.rpc("admin_set_marketplace_freight_commission_rate", {
        p_pre_order_id: item.pre_order_id,
        p_rate: parsedRate,
      });
      if (error) throw error;
      toast.success("Taxa de frete registada. Ela será congelada na intenção de pagamento.");
      await load();
    } catch (error) {
      console.error("Falha ao definir a comissão de frete:", error);
      toast.error("Não foi possível definir a comissão para esta operação.");
    } finally {
      setSavingKey("");
    }
  };

  const updateDraft = (intentId: string, patch: Partial<ReconciliationDraft>) => {
    setDrafts((current) => ({
      ...current,
      [intentId]: { ...current[intentId], ...patch },
    }));
  };

  const startRecipientReview = async (intentId: string) => {
    const { data, error } = await (supabase as any).rpc("admin_start_marketplace_payment_proof_review", {
      p_intent_id: intentId,
    });
    if (error) throw error;
    if (data !== true) throw new Error("PAYMENT_PROOF_REVIEW_LOCK_FAILED");
  };

  const markExpressNotReceived = async (item: ReconciliationCandidate) => {
    const proof = paymentProofs[item.payment_intent_id];
    if (!proof?.proof_path || !proof.submitted_at || !proof.signed_url) {
      toast.error("Abra e consulte o comprovativo antes de registar a confirmação do receptor.");
      return;
    }
    const note = (notReceivedNotes[item.payment_intent_id] ?? "").trim();
    if (note.length < 5 || note.length > 500) {
      toast.error("Registe uma nota com pelo menos 5 caracteres e no máximo 500.");
      return;
    }
    setSavingKey(`not-received:${item.payment_intent_id}`);
    try {
      await startRecipientReview(item.payment_intent_id);
      const { data, error } = await (supabase as any).rpc("admin_record_authorized_recipient_payment_not_received", {
        p_intent_id: item.payment_intent_id,
        p_reviewer_note: note,
      });
      if (error) throw error;
      if (data !== true) throw new Error("RECIPIENT_RECEIPT_REVIEW_NOT_RECORDED");
      toast.success("Registado: o crédito ainda não foi identificado. A compra continua pendente.");
      await load();
    } catch (error) {
      console.error("Falha ao registar ausência de crédito Express:", error);
      toast.error("Não foi possível registar a verificação. Confirme se o comprovativo e a transacção continuam pendentes.");
    } finally {
      setSavingKey("");
    }
  };

  const reconcile = async (item: ReconciliationCandidate) => {
    const proof = paymentProofs[item.payment_intent_id];
    if (!proof?.proof_path || !proof.submitted_at || !proof.signed_url) {
      toast.error("A confirmação do crédito exige um comprovativo submetido e disponível para consulta.");
      return;
    }
    const draft = drafts[item.payment_intent_id];
    if (!draft || !draft.bankReference.trim() || !draft.evidenceReference.trim()
      || !draft.recipientId || !Number.isFinite(Date.parse(draft.creditedAt))) {
      toast.error("Preencha a referência bancária, o destinatário, a data e a evidência independente.");
      return;
    }
    setSavingKey(item.payment_intent_id);
    try {
      await startRecipientReview(item.payment_intent_id);
      const { data, error } = await supabase.rpc("admin_confirm_authorized_recipient_payment", {
        p_intent_id: item.payment_intent_id,
        p_bank_credit_reference: draft.bankReference.trim(),
        p_credited_amount: Number(draft.amount),
        p_currency: item.currency,
        p_recipient_id: draft.recipientId,
        p_credited_at: new Date(draft.creditedAt).toISOString(),
        p_evidence_reference: draft.evidenceReference.trim(),
        p_reviewer_note: draft.note.trim() || undefined,
      });
      if (error) throw error;
      if (data !== true) {
        toast.error("A intenção expirou; o estado foi actualizado e o pagamento não foi confirmado.");
        await load();
        return;
      }
      toast.success("Crédito conciliado e pagamento confirmado.");
      await load();
    } catch (error) {
      console.error("Falha na reconciliação bancária:", error);
      toast.error("Não foi possível confirmar. Verifique o crédito no banco e os dados informados.");
    } finally {
      setSavingKey("");
    }
  };

  const updateP2PDraft = (orderId: string, patch: Partial<P2PReconciliationDraft>) => {
    setP2PDrafts((current) => ({
      ...current,
      [orderId]: { ...current[orderId], ...patch },
    }));
  };

  const openP2PPaymentProof = async (item: P2PReconciliationCandidate) => {
    setSavingKey(`p2p-proof:${item.p2p_order_id}`);
    try {
      const signedUrl = await createP2PPaymentProofLink(item.proof_path);
      setP2PProofLinks((current) => ({ ...current, [item.p2p_order_id]: signedUrl }));
    } catch (error) {
      console.error("Falha ao abrir comprovativo P2P:", error);
      toast.error("Não foi possível abrir o comprovativo privado.");
    } finally {
      setSavingKey("");
    }
  };

  const reconcileP2P = async (item: P2PReconciliationCandidate) => {
    const draft = p2pDrafts[item.p2p_order_id];
    if (!draft || !draft.bankReference.trim() || !draft.evidenceReference.trim()
      || !Number.isFinite(Number(draft.amount)) || Number(draft.amount) !== item.amount
      || !Number.isFinite(Date.parse(draft.creditedAt))) {
      toast.error("Preencha referência, data e evidência independente, e confirme o montante exacto.");
      return;
    }
    setSavingKey(`p2p:${item.p2p_order_id}`);
    try {
      await reconcileAndCompleteP2POrder({
        orderId: item.p2p_order_id,
        bankCreditReference: draft.bankReference,
        creditedAmount: Number(draft.amount),
        creditedAt: new Date(draft.creditedAt).toISOString(),
        evidenceReference: draft.evidenceReference,
        reviewerNote: draft.note,
      });
      toast.success("Crédito P2P reconciliado; pré-compra marcada como paga.");
      await load();
    } catch (error) {
      console.error("Falha na reconciliação bancária P2P:", error);
      toast.error("Não foi possível reconciliar o crédito P2P. Confirme-o no banco e verifique os dados.");
    } finally {
      setSavingKey("");
    }
  };

  const releaseAfterDelivery = async () => {
    const id = freightLoadId.trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      toast.error("Introduza um ID válido de carga.");
      return;
    }
    setReleasing(true);
    try {
      const { data, error } = await supabase.rpc("admin_release_marketplace_allocations_after_delivery", { p_freight_load_id: id });
      if (error) throw error;
      toast.success(data === 0 ? "As três alocações já estavam libertadas." : `${data} alocações libertadas para a fila manual de pagamentos.`);
      setFreightLoadId("");
      await load();
    } catch (error) {
      console.error("Libertação financeira bloqueada:", error);
      toast.error(error instanceof Error ? error.message : "A libertação foi bloqueada pelas validações financeiras ou de entrega.");
    } finally {
      setReleasing(false);
    }
  };

  return (
    <section className={embedded ? "space-y-6" : "min-h-screen bg-[#F6F8F5] px-4 py-6 text-[#17251B] sm:px-6 lg:px-8"}>
      <div className={embedded ? "space-y-6" : "mx-auto max-w-6xl space-y-6"}>
        {!embedded && (
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="outline" onClick={() => navigate("/admindashboard")} className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Voltar ao painel
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => navigate("/admindashboard/contas-agrilink")} className="gap-2">
                <Landmark className="h-4 w-4" /> Bancos e beneficiários
              </Button>
              <Button variant="outline" onClick={() => void load()} disabled={loading} className="gap-2">
                <RefreshCw className="h-4 w-4" /> Actualizar
              </Button>
            </div>
          </div>
        )}
        {embedded && <div className="flex justify-end">
          <Button variant="outline" onClick={() => navigate("/admindashboard/contas-agrilink")} className="gap-2">
            <Landmark className="h-4 w-4" /> Bancos e beneficiários
          </Button>
        </div>}
        {!embedded && <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#56805D]">Controlo financeiro</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Comissões e reconciliação</h1>
          <p className="max-w-3xl text-sm leading-6 text-gray-600">
            A taxa do fornecedor é fixa em 10%. A taxa do motorista é definida por operação entre 8% e 10%,
            antes do checkout, e ambas ficam congeladas no snapshot financeiro.
          </p>
        </header>}

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-lg font-semibold">Definir comissão de frete por operação</h2>
          <p className="text-sm text-gray-600">Só aparecem pré-compras aceites com frete aprovado pelas partes e sem intenção de pagamento.</p>
          {loading ? <p className="py-6 text-center text-sm text-gray-500">A carregar…</p> : commissionCandidates.length === 0 ? (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">Não há operações elegíveis para configurar.</p>
          ) : commissionCandidates.map((item) => {
            const rate = item.freight_commission_rate == null ? "8.00" : String(item.freight_commission_rate);
            return (
              <article key={item.pre_order_id} className="flex flex-col gap-3 rounded-xl border border-[#E5ECE5] p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1 text-sm">
                  <p className="font-semibold">Pré-compra {item.pre_order_id}</p>
                  <p>Produto: {formatMoney(item.product_total)} · Frete: {formatMoney(item.freight_total)}</p>
                  <p className="text-xs text-gray-500">Comissão AgriLink sobre produto: 10% · motorista: {item.freight_commission_rate == null ? "por definir" : `${item.freight_commission_rate}%`}</p>
                </div>
                <form
                  key={`${item.pre_order_id}:${rate}`}
                  className="flex items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    void setCommissionRate(item, String(formData.get("rate") ?? ""));
                  }}
                >
                  <label className="space-y-1 text-xs font-medium">
                    Taxa do frete (%)
                    <Input name="rate" type="number" min="8" max="10" step="0.01" defaultValue={rate} required />
                  </label>
                  <Button type="submit" disabled={savingKey === item.pre_order_id}>
                    {savingKey === item.pre_order_id ? "A guardar…" : "Registar taxa"}
                  </Button>
                </form>
              </article>
            );
          })}
        </section>

        {!p2pEnabled && (
          <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            A reconciliação P2P permanece desactivada. O painel só consulta essa fila quando o backend confirmar o gate e as respectivas protecções de custódia.
          </div>
        )}
        {p2pEnabled && (
        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-2">
            <WalletCards className="h-5 w-5 text-[#397348]" />
            <h2 className="text-lg font-semibold">P2P — recebimento confirmado pelo beneficiário</h2>
          </div>
          <p className="text-sm text-gray-600">
            Estas operações só aparecem depois de o beneficiário confirmar que encontrou o valor na conta e o comprador anexar o comprovativo. Consulte o comprovativo e confirme o crédito no banco antes de reconciliar. A confirmação do beneficiário, por si só, não paga nem liberta a compra.
          </p>
          {loading ? <p className="py-6 text-center text-sm text-gray-500">A carregar…</p> : p2pReconciliations.length === 0 ? (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">Não há operações P2P elegíveis para reconciliação.</p>
          ) : p2pReconciliations.map((item) => {
            const draft = p2pDrafts[item.p2p_order_id];
            const proofUrl = p2pProofLinks[item.p2p_order_id];
            return (
              <article key={item.p2p_order_id} className="space-y-4 rounded-xl border border-[#E5ECE5] p-4">
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <p><strong>Operação P2P:</strong> {item.p2p_order_id}</p>
                  <p><strong>Pré-compra:</strong> {item.pre_order_id}</p>
                  <p><strong>Montante esperado:</strong> {formatMoney(item.amount, item.currency)}</p>
                  <p><strong>Referência indicada:</strong> {item.transfer_reference ?? "—"}</p>
                  <p><strong>Beneficiário:</strong> {item.account_holder}</p>
                  <p className="break-all"><strong>Destino verificado:</strong> {item.account_identifier}</p>
                  <p><strong>Beneficiário confirmou:</strong> {new Date(item.beneficiary_confirmed_at).toLocaleString("pt-AO")}</p>
                  <p><strong>Comprovativo enviado:</strong> {new Date(item.proof_uploaded_at).toLocaleString("pt-AO")}</p>
                  <p><strong>Origem declarada:</strong> {[item.source_holder_declared, item.source_bank_name, item.source_account_last4 ? `terminada em ${item.source_account_last4}` : null].filter(Boolean).join(" · ") || "—"}</p>
                  {item.beneficiary_note && <p><strong>Nota do beneficiário:</strong> {item.beneficiary_note}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" onClick={() => void openP2PPaymentProof(item)} disabled={savingKey === `p2p-proof:${item.p2p_order_id}`}>
                    <FileCheck2 className="mr-2 h-4 w-4" />
                    {savingKey === `p2p-proof:${item.p2p_order_id}` ? "A preparar…" : "Consultar comprovativo"}
                  </Button>
                  {proofUrl && <a className="text-sm text-primary underline" href={proofUrl} target="_blank" rel="noopener noreferrer">Abrir PDF/imagem</a>}
                </div>
                {!draft ? (
                  <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Não foi possível preparar os campos de reconciliação; actualize o painel.</p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-xs font-medium">Referência do crédito bancário
                      <Input value={draft.bankReference} onChange={(event) => updateP2PDraft(item.p2p_order_id, { bankReference: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">Valor creditado
                      <Input type="number" min="0.01" step="0.01" value={draft.amount} onChange={(event) => updateP2PDraft(item.p2p_order_id, { amount: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">Data/hora do crédito confirmado
                      <Input type="datetime-local" value={draft.creditedAt} onChange={(event) => updateP2PDraft(item.p2p_order_id, { creditedAt: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">Referência da evidência independente
                      <Input value={draft.evidenceReference} onChange={(event) => updateP2PDraft(item.p2p_order_id, { evidenceReference: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium md:col-span-2">Nota da reconciliação (opcional)
                      <Input value={draft.note} onChange={(event) => updateP2PDraft(item.p2p_order_id, { note: event.target.value })} />
                    </label>
                    <div className="md:col-span-2">
                      <Button onClick={() => void reconcileP2P(item)} disabled={savingKey === `p2p:${item.p2p_order_id}`}>
                        {savingKey === `p2p:${item.p2p_order_id}` ? "A reconciliar…" : "Confirmar crédito P2P e concluir compra"}
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </section>
        )}

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#397348]" />
            <h2 className="text-lg font-semibold">Créditos bancários por reconciliar</h2>
          </div>
          <p className="text-sm text-gray-600">
            A referência ou o comprovativo do comprador não confirma crédito. Confirme no extracto/portal bancário
            e registe a referência da transacção efectivamente creditada.
          </p>
          {loading ? <p className="py-6 text-center text-sm text-gray-500">A carregar…</p> : reconciliations.length === 0 ? (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">Não há pagamentos submetidos para revisão.</p>
          ) : reconciliations.map((item) => {
            const snapshot = readSnapshot(item.financial_snapshot);
            const recipient = snapshot?.recipient_snapshot;
            const draft = drafts[item.payment_intent_id];
            return (
              <article key={item.payment_intent_id} className="space-y-4 rounded-xl border border-[#E5ECE5] p-4">
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <p><strong>Pré-compra:</strong> {item.pre_order_id}</p>
                  <p><strong>Total esperado:</strong> {formatMoney(item.amount, item.currency)}</p>
                  <p><strong>Referência indicada pelo comprador:</strong> {item.buyer_transfer_reference}</p>
                  <p><strong>Meio de pagamento:</strong> {recipient?.channel === "multicaixa_express" ? "Multicaixa Express · Conta AgriLink" : recipient?.channel === "bank_transfer" ? "Transferência bancária · Conta AgriLink" : recipient?.channel ?? "Não identificado"}</p>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <span className="rounded-full border border-[#E6D6B5] bg-[#F7F1E5] px-3 py-1 text-xs font-semibold text-[#765018]">
                      {paymentProofs[item.payment_intent_id]?.proof_path && paymentProofs[item.payment_intent_id]?.submitted_at
                        ? "Aguardando confirmação do receptor"
                        : "Aguardando comprovativo do comprador"}
                    </span>
                    <span className="text-xs text-gray-500">
                      {paymentProofs[item.payment_intent_id]?.proof_path
                        ? "O comprador comunicou o envio; confirme a entrada na conta AgriLink."
                        : "O comprador comunicou o envio, mas ainda falta o comprovativo obrigatório."}
                    </span>
                  </div>
                  <p><strong>Comunicação:</strong> {new Date(item.submitted_at).toLocaleString("pt-AO")}</p>
                  <p><strong>Beneficiário:</strong> {recipient?.display_name ?? "Snapshot indisponível"}</p>
                  <p><strong>Conta:</strong> {recipient?.account_identifier ?? "—"}</p>
                  <p><strong>Titular:</strong> {recipient?.account_holder ?? "—"}</p>
                </div>
                {paymentProofs[item.payment_intent_id]?.proof_path ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E1E9E1] bg-[#F6F8F5] p-3 text-sm">
                    <FileCheck2 className="h-4 w-4 text-[#397348]" />
                    <span className="font-medium">Comprovativo do comprador recebido</span>
                    {paymentProofs[item.payment_intent_id]?.signed_url
                      ? <a className="font-semibold text-[#176B3A] underline underline-offset-4" href={paymentProofs[item.payment_intent_id].signed_url!} target="_blank" rel="noopener noreferrer">Abrir comprovativo</a>
                      : <span className="text-xs text-amber-700">Acesso temporário indisponível; actualize o painel.</span>}
                  </div>
                ) : (
                  <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Aguardando comprovativo do comprador. Não é permitido confirmar o recebimento sem o ficheiro de prova.</p>
                )}
                {snapshot?.recipient_receipt_review?.decision === "not_received" && (
                  <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    <p className="font-semibold">Última verificação: crédito ainda não identificado</p>
                    <p className="mt-1">{snapshot.recipient_receipt_review.reviewer_note}</p>
                    <p className="mt-1 text-xs">Registado em {new Date(snapshot.recipient_receipt_review.reviewed_at).toLocaleString("pt-AO")} · Administrador #{snapshot.recipient_receipt_review.reviewer_id.slice(0, 8)}</p>
                    <p className="mt-1 text-xs">A transacção permanece pendente; esta decisão não marca o pagamento como falhado nem pago.</p>
                  </div>
                )}
                {recipient?.channel === "multicaixa_express" && paymentProofs[item.payment_intent_id]?.proof_path && (
                  <div className="space-y-2 rounded-lg border border-[#E1E9E1] p-3">
                    <p className="text-sm font-semibold">Confirmação do receptor · Conta AgriLink Express</p>
                    <label className="block space-y-1 text-xs font-medium">
                      Nota da verificação (obrigatória se o valor ainda não entrou)
                      <Input
                        value={notReceivedNotes[item.payment_intent_id] ?? ""}
                        onChange={(event) => setNotReceivedNotes((current) => ({ ...current, [item.payment_intent_id]: event.target.value }))}
                        placeholder="Ex.: crédito ainda não aparece no histórico da conta"
                        maxLength={500}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void markExpressNotReceived(item)}
                      disabled={(notReceivedNotes[item.payment_intent_id] ?? "").trim().length < 5 || savingKey === `not-received:${item.payment_intent_id}`}
                    >
                      {savingKey === `not-received:${item.payment_intent_id}` ? "A registar…" : "Registar que ainda não foi recebido"}
                    </Button>
                  </div>
                )}
                {!paymentProofs[item.payment_intent_id]?.proof_path || !paymentProofs[item.payment_intent_id]?.submitted_at || !paymentProofs[item.payment_intent_id]?.signed_url ? (
                  <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    {paymentProofs[item.payment_intent_id]?.proof_path
                      ? "A consulta do comprovativo ainda não está disponível. Não confirme o recebimento até conseguir analisar o ficheiro."
                      : "Aguarda o comprovativo do comprador. A confirmação do receptor e a reconciliação estão bloqueadas até existir prova consultável."}
                  </p>
                ) : !snapshot || !draft ? (
                  <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    Falta um snapshot financeiro válido. Não confirme este pagamento; requer revisão técnica.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-xs font-medium">Referência do crédito bancário
                      <Input value={draft.bankReference} onChange={(event) => updateDraft(item.payment_intent_id, { bankReference: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">Valor creditado
                      <Input type="number" min="0.01" step="0.01" value={draft.amount} onChange={(event) => updateDraft(item.payment_intent_id, { amount: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">ID do beneficiário validado
                      <Input value={draft.recipientId} onChange={(event) => updateDraft(item.payment_intent_id, { recipientId: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium">Data/hora do crédito
                      <Input type="datetime-local" value={draft.creditedAt} onChange={(event) => updateDraft(item.payment_intent_id, { creditedAt: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium md:col-span-2">Referência da evidência independente (extracto/portal)
                      <Input value={draft.evidenceReference} onChange={(event) => updateDraft(item.payment_intent_id, { evidenceReference: event.target.value })} required />
                    </label>
                    <label className="space-y-1 text-xs font-medium md:col-span-2">Nota da reconciliação (opcional)
                      <Input value={draft.note} onChange={(event) => updateDraft(item.payment_intent_id, { note: event.target.value })} />
                    </label>
                    <div className="md:col-span-2">
                      <Button onClick={() => void reconcile(item)} disabled={savingKey === item.payment_intent_id}>
                        {savingKey === item.payment_intent_id ? "A reconciliar…" : recipient?.channel === "multicaixa_express" ? "Confirmar recebimento e reconciliar" : "Confirmar crédito bancário"}
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </section>

        <section className="space-y-3 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#397348]" />
            <h2 className="text-lg font-semibold">Libertação financeira após entrega</h2>
          </div>
          <p className="text-sm text-gray-600">
            Introduza o ID da carga apenas depois de confirmar o crédito bancário por evidência independente.
            O servidor volta a validar pagamento, reconciliação por outro revisor, snapshot imutável,
            três alocações e todas as evidências de recolha, entrega e recepção. A operação não executa
            transferências bancárias; encaminha os repasses para a fila manual.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input value={freightLoadId} onChange={(event) => setFreightLoadId(event.target.value)} placeholder="UUID da carga entregue" autoComplete="off" />
            <Button onClick={() => void releaseAfterDelivery()} disabled={releasing || !freightLoadId.trim()}>
              {releasing ? "A validar…" : "Validar e libertar alocações"}
            </Button>
          </div>
        </section>
      </div>
    </section>
  );
}
