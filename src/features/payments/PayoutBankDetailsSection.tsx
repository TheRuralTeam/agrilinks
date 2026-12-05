import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Landmark, ShieldCheck, Clock3, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { supabase } from "../../integrations/supabase/client";

type BeneficiaryStatus = {
  id: string;
  account_holder: string;
  masked_account_label: string;
  status: "pending" | "verified" | "rejected" | "disabled";
  rejection_reason: string | null;
  verified_at: string | null;
  created_at: string;
};

type Props = { userId: string; accountHolder: string };

const statusLabel: Record<BeneficiaryStatus["status"], string> = {
  pending: "Em verificação",
  verified: "Verificado",
  rejected: "Requer correcção",
  disabled: "Desactivado",
};

export default function PayoutBankDetailsSection({ userId, accountHolder }: Props) {
  const [record, setRecord] = useState<BeneficiaryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    bankName: "",
    accountHolder: accountHolder || "",
    identifierType: "iban",
    identifier: "",
    bicSwift: "",
    branch: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("marketplace_payout_beneficiaries")
        .select("id,account_holder,masked_account_label,status,rejection_reason,verified_at,created_at")
        .eq("user_id", userId)
        .eq("channel", "bank_transfer")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      setRecord(data as BeneficiaryStatus | null);
      if (data?.account_holder) {
        setForm((current) => ({ ...current, accountHolder: data.account_holder }));
      }
    } catch (error) {
      console.error("[AgriLink] Não foi possível consultar o destino de payout:", error);
      toast.error("Não foi possível consultar o estado dos dados bancários.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const update = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.bankName.trim() || !form.accountHolder.trim() || !form.identifier.trim()) {
      toast.error("Preencha o banco, titular e IBAN/NIB/número de conta.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("submit_my_marketplace_payout_bank_details", {
        p_bank_name: form.bankName.trim(),
        p_account_holder: form.accountHolder.trim(),
        p_account_identifier_type: form.identifierType,
        p_account_identifier: form.identifier.trim(),
        p_bic_swift: form.bicSwift.trim() || null,
        p_bank_branch: form.branch.trim() || null,
      });
      if (error) throw error;
      toast.success("Destino bancário submetido para verificação.");
      setForm((current) => ({ ...current, identifier: "", bicSwift: "", branch: "" }));
      await load();
    } catch (error) {
      console.error("[AgriLink] Falha ao submeter destino de payout:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar os dados bancários.");
    } finally {
      setSaving(false);
    }
  };

  const locked = record?.status === "verified" || record?.status === "disabled";

  return (
    <section className="space-y-5 rounded-2xl border border-[#E2E9E2] bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[#EFF6EF] p-3 text-[#397348]"><Landmark className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-[#17251B]">Destino bancário para receber pagamentos</h2>
          <p className="mt-1 text-sm leading-6 text-gray-600">
            Registe a conta em nome do titular do perfil para receber os valores devidos por vendas ou entregas.
            A conta será verificada pela equipa financeira antes de qualquer payout.
          </p>
        </div>
      </div>

      {loading ? <p className="text-sm text-gray-500">A consultar o estado do destino bancário…</p> : record && (
        <div className="rounded-xl border border-[#E5ECE5] bg-[#FAFCFA] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#17251B]">
              {record.status === "verified" ? <ShieldCheck className="h-4 w-4 text-emerald-700" /> :
                record.status === "rejected" ? <AlertCircle className="h-4 w-4 text-amber-700" /> :
                  <Clock3 className="h-4 w-4 text-gray-500" />}
              {statusLabel[record.status]}
            </div>
            <span className="rounded-full border border-[#DDE7DD] px-2.5 py-1 text-xs font-medium text-gray-600">
              {record.masked_account_label}
            </span>
          </div>
          <p className="mt-2 text-sm text-gray-600">Titular: {record.account_holder}</p>
          {record.rejection_reason && <p className="mt-2 text-sm text-amber-800">Motivo: {record.rejection_reason}</p>}
          {record.verified_at && <p className="mt-2 text-xs text-emerald-700">Verificado em {new Date(record.verified_at).toLocaleDateString("pt-AO")}</p>}
        </div>
      )}

      {locked ? (
        <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
          Este destino está {record?.status === "verified" ? "verificado" : "desactivado"}. Para o alterar, solicite a revisão da equipa financeira. Não crie uma segunda conta em substituição.
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            Banco
            <Input value={form.bankName} onChange={(event) => update("bankName", event.target.value)} placeholder="Nome do banco" maxLength={100} required />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            Titular da conta
            <Input value={form.accountHolder} onChange={(event) => update("accountHolder", event.target.value)} maxLength={160} required />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            Tipo de coordenada
            <select value={form.identifierType} onChange={(event) => update("identifierType", event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="iban">IBAN</option>
              <option value="nib">NIB (21 dígitos)</option>
              <option value="account_number">Número de conta</option>
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            {form.identifierType === "iban" ? "IBAN" : form.identifierType === "nib" ? "NIB" : "Número de conta"}
            <Input value={form.identifier} onChange={(event) => update("identifier", event.target.value)} autoComplete="off" maxLength={40} required />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            BIC / SWIFT (opcional)
            <Input value={form.bicSwift} onChange={(event) => update("bicSwift", event.target.value.toUpperCase())} maxLength={11} placeholder="Código do banco" />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-[#25352A]">
            Agência / balcão (opcional)
            <Input value={form.branch} onChange={(event) => update("branch", event.target.value)} maxLength={100} />
          </label>
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-xs leading-5 text-gray-500">
              O IBAN/NIB completo é guardado numa área privada e não aparece no perfil público. Só a equipa financeira autorizada o consulta para validar o destino.
            </p>
            <Button type="submit" disabled={saving || loading}>
              {saving ? "A submeter…" : record?.status === "rejected" ? "Corrigir e reenviar" : "Submeter para verificação"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
