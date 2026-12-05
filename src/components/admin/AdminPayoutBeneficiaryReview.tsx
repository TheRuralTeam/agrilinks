import { useCallback, useEffect, useState } from "react";
import { Landmark, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { supabase } from "../../integrations/supabase/client";

type PayoutBeneficiaryReview = {
  beneficiary_id: string;
  user_id: string;
  full_name: string;
  user_type: string;
  profile_verified: boolean;
  account_holder: string;
  bank_name: string;
  account_identifier_type: string;
  account_identifier: string;
  bic_swift: string | null;
  bank_branch: string | null;
  masked_account_label: string;
  status: string;
  rejection_reason: string | null;
  created_at: string;
};

export default function AdminPayoutBeneficiaryReview() {
  const [rows, setRows] = useState<PayoutBeneficiaryReview[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"pending" | "verified">("pending");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("admin_list_marketplace_payout_beneficiaries", { p_status: statusFilter });
      if (error) throw error;
      setRows((data ?? []) as PayoutBeneficiaryReview[]);
    } catch (error) {
      console.error("[AgriLink] Falha ao carregar destinos bancários pendentes:", error);
      toast.error("Não foi possível carregar os destinos bancários para verificação.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { void load(); }, [load]);

  const review = async (item: PayoutBeneficiaryReview, decision: "verified" | "rejected" | "disabled") => {
    const reason = reasons[item.beneficiary_id]?.trim() ?? "";
    if (decision !== "verified" && reason.length < 4) {
      toast.error("Indique o motivo da acção (mínimo 4 caracteres).");
      return;
    }
    setBusyId(item.beneficiary_id);
    try {
      const { error } = await supabase.rpc("admin_review_marketplace_payout_beneficiary", {
        p_beneficiary_id: item.beneficiary_id,
        p_decision: decision,
        p_reason: decision === "rejected" ? reason : null,
      });
      if (error) throw error;
      toast.success(decision === "verified" ? "Destino bancário verificado." : decision === "rejected" ? "Destino bancário devolvido para correcção." : "Destino bancário desactivado.");
      await load();
    } catch (error) {
      console.error("[AgriLink] Falha na revisão do destino bancário:", error);
      toast.error("Não foi possível concluir a revisão. Verifique a autorização e tente novamente.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Landmark className="h-5 w-5 text-[#397348]" />
          <h2 className="text-lg font-semibold">IBANs e contas de fornecedores/motoristas</h2>
          <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">{rows.length} {statusFilter === "pending" ? "pendente(s)" : "verificado(s)"}</span>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" /> Actualizar
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={statusFilter === "pending" ? "default" : "outline"} onClick={() => setStatusFilter("pending")}>Pendentes</Button>
        <Button size="sm" variant={statusFilter === "verified" ? "default" : "outline"} onClick={() => setStatusFilter("verified")}>Verificados</Button>
      </div>
      <p className="text-sm leading-6 text-gray-600">
        Os dados completos só são apresentados nesta área financeira a utilizadores com a permissão de gestão de pagamentos.
        Confirme a titularidade por evidência independente antes de aprovar.
      </p>
      {loading ? <p className="py-5 text-center text-sm text-gray-500">A carregar destinos pendentes…</p> : rows.length === 0 ? (
        <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">Não existem destinos bancários pendentes de verificação.</p>
      ) : rows.map((item) => (
        <article key={item.beneficiary_id} className="space-y-3 rounded-xl border border-[#E5ECE5] p-4">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p><strong>Perfil:</strong> {item.full_name} · {item.user_type} · {item.profile_verified ? "verificado" : "por verificar"}</p>
            <p><strong>Titular bancário:</strong> {item.account_holder}</p>
            <p><strong>Banco:</strong> {item.bank_name}</p>
            <p><strong>Tipo:</strong> {item.account_identifier_type.toUpperCase()}</p>
            <p className="break-all sm:col-span-2"><strong>Coordenada bancária:</strong> <span className="font-mono">{item.account_identifier}</span></p>
            {item.bic_swift && <p><strong>BIC/SWIFT:</strong> {item.bic_swift}</p>}
            {item.bank_branch && <p><strong>Agência:</strong> {item.bank_branch}</p>}
            <p className="text-xs text-gray-500">Submetido em {new Date(item.created_at).toLocaleString("pt-AO")}</p>
          </div>
          <label className="block space-y-1 text-xs font-medium">
            Motivo (obrigatório para rejeitar/desactivar)
            <Input value={reasons[item.beneficiary_id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [item.beneficiary_id]: event.target.value }))} maxLength={500} placeholder="Ex.: titular não corresponde ao documento verificado" />
          </label>
          <div className="flex flex-wrap gap-2">
            {statusFilter === "pending" ? (
              <>
                <Button onClick={() => void review(item, "verified")} disabled={busyId === item.beneficiary_id}>
                  <ShieldCheck className="mr-2 h-4 w-4" /> {busyId === item.beneficiary_id ? "A guardar…" : "Verificar conta"}
                </Button>
                <Button variant="outline" onClick={() => void review(item, "rejected")} disabled={busyId === item.beneficiary_id || (reasons[item.beneficiary_id] ?? "").trim().length < 4}>
                  <XCircle className="mr-2 h-4 w-4" /> Rejeitar / pedir correcção
                </Button>
              </>
            ) : (
              <Button variant="destructive" onClick={() => void review(item, "disabled")} disabled={busyId === item.beneficiary_id || (reasons[item.beneficiary_id] ?? "").trim().length < 4}>
                <XCircle className="mr-2 h-4 w-4" /> Desactivar destino
              </Button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
