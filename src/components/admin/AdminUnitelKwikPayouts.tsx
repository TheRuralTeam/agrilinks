import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Send, AlertTriangle, CheckCircle2, Clock3 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { supabase } from "../../integrations/supabase/client";

type PayoutRow = {
  id: string;
  payout_type: "seller" | "driver";
  amount: number;
  currency: string;
  status: string;
  recipient_user_id: string;
  recipient_name: string;
  created_at: string;
  failure_reason: string | null;
  payout_reference: string | null;
};

const money = (amount: number, currency: string) =>
  `${new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 2 }).format(amount)} ${currency}`;

export default function AdminUnitelKwikPayouts() {
  const [rows, setRows] = useState<PayoutRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tracePayoutId, setTracePayoutId] = useState<string | null>(null);
  const [traceData, setTraceData] = useState<Record<string, any> | null>(null);
  const [traceLoading, setTraceLoading] = useState(false);

  const showTrace = async (payoutId: string) => {
    setTracePayoutId(payoutId);
    setTraceLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_get_unitel_kwik_payout_trace", { p_payout_id: payoutId });
      if (error) throw error;
      setTraceData(data as Record<string, any>);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível consultar o rastreio Unitel.");
      setTraceData(null);
    } finally {
      setTraceLoading(false);
    }
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("marketplace_payouts")
        .select("id,payout_type,amount,currency,status,recipient_user_id,beneficiary_id,created_at,failure_reason,payout_reference")
        .in("status", ["awaiting_manual_payout", "processing", "failed", "paid"])
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      const ids: string[] = [...new Set<string>((data ?? []).map((row: any) => String(row.recipient_user_id ?? "")).filter((id: string) => id.length > 0))];
      const beneficiaryIds: string[] = [...new Set<string>((data ?? []).map((row: any) => String(row.beneficiary_id ?? "")).filter((id: string) => id.length > 0))];
      let names = new Map<string, string>();
      let bankBeneficiaryIds = new Set<string>();
      if (ids.length) {
        const { data: users, error: usersError } = await supabase.from("users").select("id,full_name").in("id", ids);
        if (usersError) throw usersError;
        names = new Map((users ?? []).map((user) => [user.id, user.full_name || "Beneficiário"]));
      }
      if (beneficiaryIds.length) {
        const { data: beneficiaries, error: beneficiaryError } = await (supabase as any)
          .from("marketplace_payout_beneficiaries").select("id,channel,status").in("id", beneficiaryIds);
        if (beneficiaryError) throw beneficiaryError;
        bankBeneficiaryIds = new Set((beneficiaries ?? [])
          .filter((beneficiary: any) => beneficiary.channel === "bank_transfer" && beneficiary.status === "verified")
          .map((beneficiary: any) => beneficiary.id));
      }
      setRows((data ?? []).filter((row: any) => bankBeneficiaryIds.has(row.beneficiary_id)).map((row: any) => ({
        ...row,
        recipient_name: names.get(row.recipient_user_id) || (row.payout_type === "seller" ? "Fornecedor" : "Motorista"),
      })) as PayoutRow[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh().catch((error) => toast.error(error instanceof Error ? error.message : "Não foi possível carregar os repasses."));
  }, [refresh]);

  const send = async (row: PayoutRow) => {
    setBusyId(row.id);
    try {
      if (row.status === "failed") {
        const { error } = await (supabase as any).rpc("admin_transition_marketplace_payout", {
          p_payout_id: row.id,
          p_action: "retry",
          p_payout_reference: null,
          p_proof_url: null,
          p_failure_reason: null,
        });
        if (error) throw error;
      }
      const { data, error } = await supabase.functions.invoke("admin-unitel-kwik-b2c-payout", {
        body: { payout_id: row.id },
      });
      if (error) throw error;
      if (data?.status === "paid") toast.success("Transferência Unitel confirmada e repasse liquidado.");
      else if (data?.status === "reconciliation_required") toast.warning("Resultado inconclusivo. Não reenviar; requer reconciliação.");
      else if (data?.status === "failed") toast.error(data.result_description || "A Unitel recusou a transferência.");
      else toast.message(data?.message || "Pedido de transferência processado.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível iniciar a transferência.");
      await refresh().catch(() => undefined);
    } finally {
      setBusyId(null);
    }
  };

  const label = (status: string) => status === "paid" ? "Pago" :
    status === "failed" ? "Recusado" :
    status === "processing" ? "A processar / reconciliar" : "A aguardar transferência";

  return (
    <section className="mt-6 rounded-2xl border border-[#DCE8DE] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Send className="h-5 w-5 text-[#287A3B]" />
            <h2 className="text-lg font-semibold text-[#12301F]">Repasses bancários · Unitel KWIK B2C</h2>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-gray-500">
            Transferências para IBANs verificados. A liquidação depende de ResultCode = 0 e TransactionID.
            Timeouts e respostas ambíguas ficam bloqueados para reconciliação.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
        </Button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-[#E5EDE6] text-left text-xs text-gray-500">
            <th className="py-2 pr-3 font-medium">Beneficiário</th>
            <th className="py-2 pr-3 font-medium">Tipo</th>
            <th className="py-2 pr-3 font-medium">Estado</th>
            <th className="py-2 pr-3 text-right font-medium">Montante</th>
            <th className="py-2 pl-3 text-right font-medium">Operação</th>
          </tr></thead>
          <tbody className="divide-y divide-[#EEF3EF]">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="py-3 pr-3">
                  <p className="font-semibold text-gray-900">{row.recipient_name}</p>
                  <p className="text-xs text-gray-400">{row.id.slice(0, 8)} · {new Date(row.created_at).toLocaleDateString("pt-AO")}</p>
                  {row.failure_reason && <p className="mt-1 max-w-sm text-xs text-red-700">{row.failure_reason}</p>}
                  {row.payout_reference && <p className="mt-1 text-xs text-gray-500">Referência Unitel: {row.payout_reference}</p>}
                </td>
                <td className="py-3 pr-3 text-gray-600">{row.payout_type === "seller" ? "Fornecedor" : "Motorista"}</td>
                <td className="py-3 pr-3">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${row.status === "paid" ? "bg-emerald-50 text-emerald-800" : row.status === "failed" ? "bg-red-50 text-red-700" : row.status === "processing" ? "bg-amber-50 text-amber-800" : "bg-gray-100 text-gray-700"}`}>
                    {row.status === "paid" ? <CheckCircle2 className="h-3.5 w-3.5" /> : row.status === "processing" ? <Clock3 className="h-3.5 w-3.5" /> : row.status === "failed" ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
                    {label(row.status)}
                  </span>
                </td>
                <td className="py-3 pr-3 text-right font-semibold tabular-nums">{money(Number(row.amount), row.currency)}</td>
                <td className="py-3 pl-3 text-right">
                  {row.status === "awaiting_manual_payout" ? (
                    <Button size="sm" onClick={() => void send(row)} disabled={busyId === row.id}>
                      {busyId === row.id ? "A processar…" : "Transferir"}
                    </Button>
                  ) : row.status === "failed" ? (
                    <div className="flex flex-col items-end gap-1">
                      <Button size="sm" onClick={() => void send(row)} disabled={busyId === row.id}>
                        {busyId === row.id ? "A processar…" : "Nova tentativa"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void showTrace(row.id)}>Ver rastreio</Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-end gap-1">
                      {row.status === "processing" && <span className="text-xs font-medium text-amber-700">Não reenviar</span>}
                      {row.status === "paid" && <span className="text-xs font-medium text-emerald-700">Concluído</span>}
                      <Button size="sm" variant="ghost" onClick={() => void showTrace(row.id)}>Ver rastreio</Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && <tr><td colSpan={5} className="py-9 text-center text-gray-500">Não existem repasses na fila.</td></tr>}
            {loading && rows.length === 0 && <tr><td colSpan={5} className="py-9 text-center text-gray-500">A carregar repasses…</td></tr>}
          </tbody>
        </table>
      </div>
      {tracePayoutId && (
        <div className="mt-4 rounded-xl border border-[#DCE8DE] bg-[#F8FBF8] p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold text-[#12301F]">Rastreio Unitel · {tracePayoutId.slice(0, 8)}</h3>
            <Button size="sm" variant="ghost" onClick={() => { setTracePayoutId(null); setTraceData(null); }}>Fechar</Button>
          </div>
          {traceLoading ? <p className="mt-3 text-sm text-gray-500">A consultar rastreio…</p> : traceData ? (
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              {[
                ["OriginatorConversationID", traceData.originator_conversation_id],
                ["ConversationID", traceData.conversation_id],
                ["TransactionID", traceData.transaction_id],
                ["ResultCode", traceData.result_code],
                ["Resultado", traceData.outcome],
                ["HTTP", traceData.http_status],
                ["Beneficiário confirmado", traceData.receiver_name],
                ["IBAN destino", traceData.receiver_iban_last4 ? `••••${traceData.receiver_iban_last4}` : null],
                ["Descrição", traceData.result_description],
              ].filter((item) => item[1] !== null && item[1] !== undefined && item[1] !== "").map(([label, value]) => (
                <div key={String(label)} className="min-w-0">
                  <dt className="text-xs text-gray-500">{label}</dt>
                  <dd className="mt-0.5 break-all font-medium text-gray-900">{String(value)}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="mt-3 text-sm text-gray-500">Sem dados de rastreio disponíveis.</p>}
        </div>
      )}
      <p className="mt-3 text-xs text-gray-500">
        O envio só será autorizado quando a URL QAS e o Short Code oficial da AgriLink estiverem configurados nos secrets do Supabase.
      </p>
    </section>
  );
}
