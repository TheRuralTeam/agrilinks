import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Landmark, ShieldCheck, Clock3, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { supabase } from "../../integrations/supabase/client";

type Status = {
  id: string;
  account_holder: string;
  masked_account_label: string;
  status: "pending" | "verified" | "rejected" | "disabled";
  rejection_reason: string | null;
  verified_at: string | null;
  bank_name: string | null;
  account_identifier_type: "nib" | "iban" | "account_number" | null;
};

type FormState = {
  bank: string;
  holder: string;
  type: "nib" | "iban" | "account_number";
  identifier: string;
  bic: string;
  branch: string;
};

function getSubmissionError(error: unknown): string {
  const value = error as { code?: string; message?: string; details?: string; hint?: string } | null;
  const code = value?.message ?? "";
  const known: Record<string, string> = {
    AUTH_REQUIRED: "A sessão expirou. Entre novamente na sua conta e tente outra vez.",
    PROFILE_NOT_FOUND: "Não foi possível localizar o seu perfil. Actualize o perfil e tente novamente.",
    PAYOUT_BANK_DETAILS_ONLY_FOR_SUPPLIERS_AND_DRIVERS: "Esta funcionalidade está disponível para perfis de fornecedor/agricultor e motorista.",
    INVALID_PAYOUT_BANK_DETAILS: "Verifique o banco, titular, tipo de conta, número e BIC/SWIFT. O BIC/SWIFT deve ter 8 ou 11 caracteres alfanuméricos.",
    INVALID_IBAN_CHECKSUM_OR_FORMAT: "O IBAN não passou na validação. Confirme o país, os dígitos e o número completo.",
    INVALID_ANGOLA_NIB_FORMAT: "O NIB angolano deve conter exactamente 21 algarismos, sem espaços ou separadores.",
    INVALID_BANK_ACCOUNT_NUMBER_FORMAT: "O número de conta deve conter entre 5 e 34 caracteres alfanuméricos.",
    EXISTING_VERIFIED_OR_DISABLED_PAYOUT_DESTINATION_REQUIRES_ADMIN_REVIEW: "Esta conta já está verificada ou desactivada. Solicite à equipa financeira a alteração do destino.",
  };
  if (known[code]) return known[code];
  if (value?.message) return value.message;
  if (value?.details) return value.details;
  if (value?.hint) return value.hint;
  return "Não foi possível guardar os dados bancários. Verifique os campos e tente novamente.";
}

export default function PayoutBankDetailsSection({
  userId,
  accountHolder,
}: {
  userId: string;
  accountHolder: string;
}) {
  const [record, setRecord] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<FormState>({
    bank: "",
    holder: accountHolder,
    type: "nib",
    identifier: "",
    bic: "",
    branch: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const { data, error } = await (supabase as any).rpc("get_my_marketplace_payout_beneficiary_status_v2");
      if (error) throw error;
      const row = data?.[0] ?? null;
      setRecord(row as Status | null);
      if (row?.account_holder || row?.bank_name || row?.account_identifier_type) {
        setForm((current) => ({
          ...current,
          holder: row.account_holder ?? current.holder,
          bank: row.bank_name ?? current.bank,
          type: row.account_identifier_type ?? current.type,
        }));
      }
    } catch (error) {
      console.error("Payout beneficiary status:", error);
      setLoadError(true);
      toast.error("Não foi possível consultar o estado dos dados bancários. Tente actualizar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, userId]);

  const update = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const changeType = (type: FormState["type"]) => {
    setForm((current) => ({ ...current, type, identifier: "" }));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const bank = form.bank.trim();
    const holder = form.holder.trim();
    const identifier = form.type === "nib"
      ? form.identifier.replace(/\D/g, "")
      : form.identifier.trim().replace(/[\s-]/g, "");
    const bic = form.bic.trim().replace(/\s/g, "").toUpperCase();

    if (!bank || !holder || !identifier) {
      toast.error("Preencha o banco, o titular e o identificador da conta.");
      return;
    }
    if (form.type === "nib" && !/^\d{21}$/.test(identifier)) {
      toast.error("O NIB angolano deve conter exactamente 21 algarismos.");
      return;
    }
    if (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) {
      toast.error("O BIC/SWIFT deve ter 8 ou 11 caracteres alfanuméricos.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc("submit_my_marketplace_payout_bank_details", {
        p_bank_name: bank,
        p_account_holder: holder,
        p_account_identifier_type: form.type,
        p_account_identifier: identifier,
        p_bic_swift: bic || undefined,
        p_bank_branch: form.branch.trim() || undefined,
      });
      if (error) throw error;

      toast.success("Dados bancários guardados e enviados para verificação.");
      setForm((current) => ({ ...current, identifier: "", bic: "", branch: "" }));
      await load();
    } catch (error) {
      console.error("Payout beneficiary submit:", error);
      toast.error(getSubmissionError(error));
    } finally {
      setSaving(false);
    }
  };

  const locked = record?.status === "verified" || record?.status === "disabled";
  const labels: Record<Status["status"], string> = {
    pending: "Em verificação",
    verified: "Verificado",
    rejected: "Requer correcção",
    disabled: "Desactivado",
  };

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <header className="flex items-center gap-3">
        <Landmark className="h-5 w-5" />
        <div>
          <h2 className="font-semibold">Destino bancário para recebimentos</h2>
          <p className="text-sm text-muted-foreground">
            Indique uma conta de que seja titular. A equipa financeira verifica os dados antes de qualquer pagamento.
          </p>
        </div>
      </header>

      {loading ? (
        <p className="text-sm text-muted-foreground">A consultar estado…</p>
      ) : loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>Não foi possível carregar o estado da sua conta bancária.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
          </Button>
        </div>
      ) : record ? (
        <div className="rounded-lg border p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            {record.status === "verified" ? (
              <ShieldCheck className="h-4 w-4" />
            ) : record.status === "rejected" ? (
              <AlertCircle className="h-4 w-4" />
            ) : (
              <Clock3 className="h-4 w-4" />
            )}
            {labels[record.status]}
          </p>
          <p>{record.bank_name ? `${record.bank_name} · ` : ""}{record.account_identifier_type?.toUpperCase() ?? "Conta bancária"} · {record.masked_account_label} · Titular: {record.account_holder}</p>
          {record.rejection_reason && (
            <p className="mt-1 text-amber-700">Motivo: {record.rejection_reason}</p>
          )}
          {record.verified_at && (
            <p className="text-xs text-muted-foreground">
              Verificado em {new Date(record.verified_at).toLocaleDateString("pt-AO")}
            </p>
          )}
        </div>
      ) : null}

      {locked ? (
        <p className="text-sm text-muted-foreground">
          Para alterar um destino verificado ou desactivado, solicite revisão à equipa financeira.
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Banco
            <Input value={form.bank} maxLength={100} required onChange={(event) => update("bank", event.target.value)} />
          </label>
          <label className="text-sm">
            Titular da conta
            <Input value={form.holder} maxLength={160} required onChange={(event) => update("holder", event.target.value)} />
          </label>
          <label className="text-sm">
            Tipo de identificador
            <select
              className="h-10 w-full rounded-md border bg-background px-3"
              value={form.type}
              onChange={(event) => changeType(event.target.value as FormState["type"])}
            >
              <option value="nib">NIB (Angola)</option>
              <option value="account_number">Número de conta</option>
              <option value="iban">IBAN</option>
            </select>
          </label>
          <label className="text-sm">
            {form.type === "nib" ? "NIB (21 algarismos)" : form.type === "iban" ? "IBAN" : "Número de conta"}
            <Input
              value={form.identifier}
              autoComplete="off"
              inputMode={form.type === "nib" ? "numeric" : "text"}
              required
              maxLength={form.type === "nib" ? 25 : 40}
              placeholder={form.type === "nib" ? "Introduza os 21 algarismos" : undefined}
              onChange={(event) => update("identifier", event.target.value)}
            />
          </label>
          <label className="text-sm">
            BIC/SWIFT (opcional)
            <Input
              value={form.bic}
              maxLength={11}
              autoComplete="off"
              onChange={(event) => update("bic", event.target.value.replace(/\s/g, "").toUpperCase())}
            />
          </label>
          <label className="text-sm">
            Agência (opcional)
            <Input value={form.branch} maxLength={100} onChange={(event) => update("branch", event.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Os dados completos ficam numa área privada e não são publicados no perfil. A submissão não activa automaticamente pagamentos.
          </p>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={saving || loading || loadError}>
              {saving ? "A guardar…" : record?.status === "rejected" ? "Corrigir e reenviar" : record?.status === "pending" ? "Actualizar dados enviados" : "Guardar e submeter para verificação"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
