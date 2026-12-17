import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Building2, CheckCircle2, Landmark, Plus, Search, ShieldAlert, WalletCards, Pencil, Archive, RefreshCw, DollarSign } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { supabase } from "../integrations/supabase/client";
import { toast } from "sonner";

type Institution = { id: string; code: string; name: string; institution_type: "bank" | "mobile_money" | "payment_provider"; active: boolean; sort_order: number; archived_at: string | null };
type Recipient = { id: string; display_name: string; channel: string; bank_name: string | null; account_identifier: string; account_holder: string; instructions: string | null; currency: string; active: boolean; verified_at: string | null; verified_by: string | null; verification_reference?: string | null; max_amount: number | null; sort_order: number; archived_at: string | null; created_at: string; updated_at: string };
type WorkflowSettings = { verification_method: "manual_review"; require_verification_reference: boolean; auto_check_duplicate_identifiers: boolean; auto_normalize_identifiers: boolean; require_independent_creator_verifier_activator: true; required_distinct_actors: 3 };
type CustodyRecord = { recipient_id: string; custody_model: "unverified" | "agrilink_account" | "licensed_partner" | "authorized_representative"; custody_owner_legal_name: string | null; custody_partner_name: string | null; custody_principal_legal_name: string | null; custody_authorization_reference: string | null; custody_created_by: string | null; custody_verified_by: string | null; custody_verified_at: string | null; custody_review_status: "not_configured" | "pending_review" | "awaiting_second_review" | "approved" | "rejected" | "needs_information" | "suspended"; custody_first_review_status: string | null; custody_first_reviewed_by: string | null; custody_first_reviewed_at: string | null; custody_first_review_reference: string | null; custody_first_review_note: string | null; custody_second_review_status: string | null; custody_second_reviewed_by: string | null; custody_second_reviewed_at: string | null; custody_second_review_reference: string | null; custody_second_review_note: string | null; custody_review_reference: string | null; custody_review_note: string | null; custody_reviewed_by: string | null; custody_reviewed_at: string | null };
type CustodyEvent = { event_id: string; actor_user_id: string | null; event_type: string; previous_status: string | null; new_status: string; evidence_reference: string | null; decision_note: string | null; evidence_storage_path: string | null; evidence_url?: string | null; created_at: string };
type CustodyDraft = { model: "agrilink_account" | "licensed_partner" | "authorized_representative"; owner: string; partner: string; reference: string; reviewReference: string; reviewNote: string };

const CHANNELS = [
  { value: "bank_transfer", label: "Transferência bancária" },
  { value: "multicaixa_express", label: "Multicaixa Express" },
  { value: "unitel_money", label: "Unitel Money" },
  { value: "afrimoney", label: "Afrimoney" },
  { value: "paypay", label: "PayPay" },
];

const emptyAccount = { id: "", display_name: "", channel: "bank_transfer", bank_name: "BFA", account_identifier: "", account_holder: "", instructions: "", max_amount: "" };
const AGRILINK_LEGAL_NAME = "AgriLink - Comércio e Prestação de Serviços";
const normalizeLegalName = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-AO");
const SUPABASE_PUBLISHABLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9xY3JmcXRsZnF3cnh4bXNqcGFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTgzNTU4OTcsImV4cCI6MjA3MzkzMTg5N30.VxJJBJSITRHOh5CaHSUnmjlhQN54Wf-aphDx85DVGw0";

const encodeTusMetadata = (value: string) => btoa(unescape(encodeURIComponent(value)));

async function uploadCustodyEvidenceResumable(file: File, objectPath: string): Promise<void> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.access_token) throw new Error("AUTH_REQUIRED_FOR_CUSTODY_EVIDENCE");

  const endpoint = "https://oqcrfqtlfqwrxxmsjpaf.storage.supabase.co/storage/v1/upload/resumable";
  const metadata = [
    ["bucketName", "payment-custody-evidence"],
    ["objectName", objectPath],
    ["contentType", file.type],
    ["cacheControl", "3600"],
  ].map(([key, value]) => `${key} ${encodeTusMetadata(value)}`).join(",");

  const createResponse = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${session.access_token}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(file.size),
      "Upload-Metadata": metadata,
    },
  });

  if (createResponse.status !== 201) {
    const detail = await createResponse.text().catch(() => "");
    throw new Error(`CUSTODY_EVIDENCE_UPLOAD_INIT_FAILED (${createResponse.status}): ${detail || createResponse.statusText}`);
  }

  const location = createResponse.headers.get("Location");
  if (!location) throw new Error("CUSTODY_EVIDENCE_UPLOAD_LOCATION_MISSING");
  const uploadUrl = new URL(location, endpoint).toString();
  const chunkSize = 6 * 1024 * 1024;
  const retryDelays = [0, 1000, 3000, 5000, 10000];

  const readRemoteOffset = async () => {
    const response = await fetch(uploadUrl, {
      method: "HEAD",
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY,
        "Tus-Resumable": "1.0.0",
      },
    });
    if (!response.ok) throw new Error(`CUSTODY_EVIDENCE_RESUME_CHECK_FAILED (${response.status})`);
    const remoteOffset = Number(response.headers.get("Upload-Offset"));
    if (!Number.isFinite(remoteOffset) || remoteOffset < 0 || remoteOffset > file.size) {
      throw new Error("CUSTODY_EVIDENCE_RESUME_OFFSET_INVALID");
    }
    return remoteOffset;
  };

  let offset = 0;
  while (offset < file.size) {
    const chunkStart = offset;
    const chunkEnd = Math.min(chunkStart + chunkSize, file.size);
    let chunkCompleted = false;
    let lastError: unknown;

    for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
      if (retryDelays[attempt] > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, retryDelays[attempt]));
      }

      try {
        const response = await fetch(uploadUrl, {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${session.access_token}`,
            apikey: SUPABASE_PUBLISHABLE_KEY,
            "Tus-Resumable": "1.0.0",
            "Upload-Offset": String(offset),
            "Content-Type": "application/offset+octet-stream",
          },
          body: file.slice(offset, chunkEnd),
        });

        if (response.status === 204) {
          offset = Number(response.headers.get("Upload-Offset") ?? chunkEnd);
          if (offset < chunkEnd || offset > file.size) {
            throw new Error("CUSTODY_EVIDENCE_UPLOAD_OFFSET_MISMATCH");
          }
          chunkCompleted = true;
          break;
        }

        if (response.status === 409) {
          const remoteOffset = await readRemoteOffset();
          if (remoteOffset > chunkStart) {
            offset = remoteOffset;
            chunkCompleted = true;
            break;
          }
          throw new Error("CUSTODY_EVIDENCE_UPLOAD_OFFSET_CONFLICT");
        }

        const detail = await response.text().catch(() => "");
        if (response.status < 500) {
          throw new Error(`CUSTODY_EVIDENCE_UPLOAD_REJECTED (${response.status}): ${detail || response.statusText}`);
        }
        throw new Error(`CUSTODY_EVIDENCE_UPLOAD_TEMPORARY_FAILURE (${response.status})`);
      } catch (error) {
        lastError = error;
        if (error instanceof Error && error.message.startsWith("CUSTODY_EVIDENCE_UPLOAD_REJECTED")) {
          throw error;
        }

        try {
          const remoteOffset = await readRemoteOffset();
          if (remoteOffset > chunkStart) {
            offset = remoteOffset;
            chunkCompleted = true;
            break;
          }
          if (remoteOffset !== chunkStart) {
            throw new Error("CUSTODY_EVIDENCE_UPLOAD_OFFSET_MISMATCH");
          }
        } catch (resumeError) {
          lastError = resumeError;
        }
      }
    }

    if (!chunkCompleted) {
      throw lastError instanceof Error ? lastError : new Error("CUSTODY_EVIDENCE_UPLOAD_FAILED");
    }
  }

  if (offset !== file.size) throw new Error("CUSTODY_EVIDENCE_UPLOAD_INCOMPLETE");
}

const institutionTypeForChannel = (channel: string): Institution["institution_type"] => {
  if (channel === "bank_transfer") return "bank";
  if (channel === "unitel_money" || channel === "afrimoney") return "mobile_money";
  return "payment_provider";
};

const defaultInstitutionForChannel = (channel: string) => ({
  bank_transfer: "BFA",
  unitel_money: "UNITEL_MONEY",
  afrimoney: "AFRIMONEY",
  multicaixa_express: "MULTICAIXA_EXPRESS",
  paypay: "PAYPAY",
}[channel] ?? "BFA");

export default function AdminBankAccounts() {
  const navigate = useNavigate();
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [custodyRecords, setCustodyRecords] = useState<CustodyRecord[]>([]);
  const [custodyDrafts, setCustodyDrafts] = useState<Record<string, CustodyDraft>>({});
  const [custodyEvents, setCustodyEvents] = useState<Record<string, CustodyEvent[]>>({});
  const [custodyEvidenceFiles, setCustodyEvidenceFiles] = useState<Record<string, File | null>>({});
  const [expandedCustodyHistory, setExpandedCustodyHistory] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [recipientQuery, setRecipientQuery] = useState("");
  const [custodyStatusFilter, setCustodyStatusFilter] = useState<"all" | CustodyRecord["custody_review_status"]>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showInstitutionForm, setShowInstitutionForm] = useState(false);
  const [institutionEdit, setInstitutionEdit] = useState<Institution | null>(null);
  const [institutionName, setInstitutionName] = useState("");
  const [institutionCode, setInstitutionCode] = useState("");
  const [institutionKind, setInstitutionKind] = useState<Institution["institution_type"]>("bank");
  const [accountForm, setAccountForm] = useState(emptyAccount);
  const [workflowSettings, setWorkflowSettings] = useState<WorkflowSettings | null>(null);
  const [savingWorkflow, setSavingWorkflow] = useState(false);
  const [currentAdminId, setCurrentAdminId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [institutionResult, recipientResult, workflowResult, custodyResult] = await Promise.all([
        supabase.rpc("admin_list_payment_institutions"),
        supabase.rpc("admin_list_payment_recipients"),
        supabase.rpc("admin_get_payment_recipient_workflow_settings"),
        supabase.rpc("admin_list_payment_recipient_custody"),
      ]);
      if (institutionResult.error) throw institutionResult.error;
      if (recipientResult.error) throw recipientResult.error;
      if (workflowResult.error) throw workflowResult.error;
      if (custodyResult.error) throw custodyResult.error;
      setInstitutions((institutionResult.data || []) as Institution[]);
      setRecipients((recipientResult.data || []) as Recipient[]);
      setCustodyRecords((custodyResult.data || []) as unknown as CustodyRecord[]);
      setWorkflowSettings(((workflowResult.data || [])[0] || null) as WorkflowSettings | null);
    } catch (error) {
      console.error("Falha ao carregar catálogo financeiro:", error);
      const message = error instanceof Error ? error.message : "Não foi possível consultar o catálogo financeiro.";
      setLoadError(message);
      toast.error("Não foi possível carregar as contas. Confirme a permissão de gestão financeira.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setCurrentAdminId(data.user?.id ?? null);
    });
    return () => { active = false; };
  }, []);

  const visibleInstitutions = useMemo(() => institutions.filter((item) =>
    !item.archived_at && `${item.name} ${item.code}`.toLowerCase().includes(query.toLowerCase())
  ), [institutions, query]);
  const compatibleInstitutions = useMemo(() => institutions.filter((item) =>
    item.active && !item.archived_at && item.institution_type === institutionTypeForChannel(accountForm.channel)
  ), [institutions, accountForm.channel]);

  const visibleRecipients = useMemo(() => recipients.filter((item) => {
    const custody = custodyRecords.find((entry) => entry.recipient_id === item.id);
    const matchesQuery = `${item.display_name} ${item.account_holder} ${item.bank_name || ""} ${item.channel}`
      .toLowerCase().includes(recipientQuery.trim().toLowerCase());
    const matchesStatus = custodyStatusFilter === "all"
      || (custody?.custody_review_status ?? "not_configured") === custodyStatusFilter;
    return matchesQuery && matchesStatus;
  }), [recipients, custodyRecords, recipientQuery, custodyStatusFilter]);

  const custodyCounts = useMemo(() => ({
    pending: custodyRecords.filter((item) => item.custody_review_status === "pending_review").length,
    awaitingSecond: custodyRecords.filter((item) => item.custody_review_status === "awaiting_second_review").length,
    approved: custodyRecords.filter((item) => item.custody_review_status === "approved").length,
    needsInformation: custodyRecords.filter((item) => item.custody_review_status === "needs_information").length,
    rejected: custodyRecords.filter((item) => item.custody_review_status === "rejected").length,
    suspended: custodyRecords.filter((item) => item.custody_review_status === "suspended").length,
  }), [custodyRecords]);

  const saveInstitution = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    try {
      const args = {
        p_code: institutionCode,
        p_name: institutionName,
        p_institution_type: institutionKind,
        p_sort_order: institutionEdit?.sort_order ?? 100,
      };
      const result = institutionEdit
        ? await supabase.rpc("admin_update_payment_institution", { p_institution_id: institutionEdit.id, ...args })
        : await supabase.rpc("admin_create_payment_institution", args);
      if (result.error) throw result.error;
      toast.success(institutionEdit ? "Instituição actualizada." : "Instituição adicionada.");
      setInstitutionEdit(null);
      setShowInstitutionForm(false);
      setInstitutionName("");
      setInstitutionCode("");
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Não foi possível guardar a instituição. Verifique se o código já existe.");
    } finally { setSaving(false); }
  };

  const startInstitutionEdit = (item: Institution) => {
    setInstitutionEdit(item);
    setInstitutionName(item.name);
    setInstitutionCode(item.code);
    setInstitutionKind(item.institution_type);
    setShowInstitutionForm(true);
  };

  const archiveInstitution = async (item: Institution) => {
    if (saving || !window.confirm(`Arquivar ${item.name}? Instituições associadas a contas não podem ser arquivadas.`)) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("admin_archive_payment_institution", { p_institution_id: item.id });
      if (error) throw error;
      toast.success("Instituição arquivada.");
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível arquivar a instituição.";
      toast.error(message.includes("INSTITUTION_HAS_LIVE_RECIPIENTS") ? "Arquive primeiro as contas associadas." : message);
    } finally {
      setSaving(false);
    }
  };

  const saveRecipient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    try {
      const selectedInstitution = institutions.find((i) =>
        i.code === accountForm.bank_name && i.active && !i.archived_at
        && i.institution_type === institutionTypeForChannel(accountForm.channel)
      );
      if (!selectedInstitution) {
        toast.error("Seleccione uma instituição activa compatível com o canal de pagamento.");
        return;
      }
      const args = {
        p_display_name: accountForm.display_name,
        p_channel: accountForm.channel,
        p_account_identifier: accountForm.account_identifier,
        p_account_holder: accountForm.account_holder,
        p_bank_name: selectedInstitution.code,
        p_instructions: accountForm.instructions || undefined,
        p_max_amount: accountForm.max_amount ? Number(accountForm.max_amount) : undefined,
        p_sort_order: 100,
      };
      const result = accountForm.id
        ? await supabase.rpc("admin_update_payment_recipient", { p_recipient_id: accountForm.id, ...args })
        : await supabase.rpc("admin_create_payment_recipient", args);
      if (result.error) throw result.error;
      toast.success(accountForm.id ? "Conta actualizada. A verificação anterior pode ter sido invalidada." : "Conta criada, pendente de verificação independente.");
      setAccountForm(emptyAccount);
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Não foi possível guardar a conta beneficiária.");
    } finally { setSaving(false); }
  };

  const editRecipient = (item: Recipient) => setAccountForm({
    id: item.id, display_name: item.display_name, channel: item.channel,
    bank_name: item.bank_name || defaultInstitutionForChannel(item.channel), account_identifier: item.account_identifier,
    account_holder: item.account_holder, instructions: item.instructions || "",
    max_amount: item.max_amount == null ? "" : String(item.max_amount),
  });

  const recipientAction = async (item: Recipient, action: "verify" | "activate" | "deactivate" | "archive") => {
    const labels = { verify: "verificar", activate: "activar", deactivate: "desactivar", archive: "arquivar" };
    if (saving || !window.confirm(`Confirmar ${labels[action]} a conta “${item.display_name}”?`)) return;
    const verificationReference = action === "verify" && workflowSettings?.require_verification_reference
      ? window.prompt("Referência da evidência de verificação (ticket, documento ou confirmação bancária):")
      : null;
    if (action === "verify" && workflowSettings?.require_verification_reference && !verificationReference?.trim()) {
      toast.error("A verificação exige uma referência de evidência.");
      return;
    }
    setSaving(true);
    try {
      const result = action === "verify"
        ? await supabase.rpc("admin_verify_payment_recipient", { p_recipient_id: item.id, p_verification_reference: verificationReference?.trim() || null })
        : action === "archive"
          ? await supabase.rpc("admin_archive_payment_recipient", { p_recipient_id: item.id })
          : await supabase.rpc("admin_set_payment_recipient_active", { p_recipient_id: item.id, p_active: action === "activate" });
      if (result.error) throw result.error;
      toast.success(action === "verify" ? "Conta verificada." : action === "activate" ? "Conta activada." : action === "deactivate" ? "Conta desactivada." : "Conta arquivada.");
      await load();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Operação não autorizada ou não concluída.";
      toast.error(msg.includes("SEPARATION_OF_DUTIES_REQUIRED") ? "Esta operação exige outro administrador, diferente do criador e do verificador." :
        msg.includes("CREATOR_NOT_RECORDED") ? "Conta antiga sem registo de criador: recrie-a para activar a separação de funções." :
        msg.includes("VERIFICATION_REFERENCE_REQUIRED") ? "A política exige uma referência de evidência para verificar a conta." :
        msg.includes("RECIPIENT_MUST_BE_VERIFIED") ? "A conta precisa de verificação antes da activação." :
        msg.includes("RECIPIENT_CUSTODY_MUST_BE_APPROVED") ? "A custódia institucional tem de estar aprovada por outro administrador antes de activar o destino." : msg);
    } finally {
      setSaving(false);
    }
  };


  const custodyDraft = (recipientId: string, recipient?: Recipient): CustodyDraft => {
    const record = custodyRecords.find((item) => item.recipient_id === recipientId);
    const holder = recipient?.account_holder ?? "";
    const holderIsAgriLink = normalizeLegalName(holder) === normalizeLegalName(AGRILINK_LEGAL_NAME);
    const model = record?.custody_model === "agrilink_account" && !holderIsAgriLink
      ? "authorized_representative"
      : record?.custody_model === "licensed_partner" || record?.custody_model === "authorized_representative"
        ? record.custody_model
        : "agrilink_account";
    return custodyDrafts[recipientId] ?? {
      model,
      owner: record?.custody_owner_legal_name && normalizeLegalName(record.custody_owner_legal_name) === normalizeLegalName(holder)
        ? record.custody_owner_legal_name
        : holder || record?.custody_owner_legal_name || "",
      partner: model === "authorized_representative"
        ? record?.custody_principal_legal_name ?? AGRILINK_LEGAL_NAME
        : record?.custody_partner_name ?? "",
      reference: record?.custody_authorization_reference ?? "",
      reviewReference: "",
      reviewNote: "",
    };
  };

  const configureCustody = async (item: Recipient) => {
    const draft = custodyDraft(item.id, item);
    if (!draft.owner.trim() || !draft.reference.trim() || (draft.model !== "agrilink_account" && !draft.partner.trim())) {
      toast.error("Indique o titular legal, a referência de autorização e o parceiro quando aplicável.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("admin_configure_payment_recipient_custody", {
        p_recipient_id: item.id,
        p_custody_model: draft.model,
        p_owner_legal_name: draft.owner.trim(),
        p_partner_name: draft.model !== "agrilink_account" ? draft.partner.trim() : "",
        p_authorization_reference: draft.reference.trim(),
      });
      if (error) throw error;
      toast.success("Enquadramento de custódia registado. Aguarda verificação independente por outro administrador.");
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível registar a custódia.";
      toast.error(message.includes("CUSTODY_OWNER_MUST_MATCH_BANK_ACCOUNT_HOLDER")
        ? "O titular legal indicado tem de corresponder ao titular bancário registado; diferenças de maiúsculas e espaços são normalizadas."
        : message);
    } finally { setSaving(false); }
  };

  const reviewCustody = async (item: Recipient, decision: "approve" | "reject" | "needs_information" | "suspend") => {
    const custody = custodyRecords.find((record) => record.recipient_id === item.id);
    const draft = custodyDraft(item.id, item);
    const custodyMatchesBankHolder = Boolean(custody
      && custody.custody_model === draft.model
      && normalizeLegalName(custody.custody_owner_legal_name) === normalizeLegalName(item.account_holder)
      && (draft.model === "agrilink_account"
        || (draft.model === "licensed_partner" && normalizeLegalName(custody.custody_partner_name) === normalizeLegalName(draft.partner))
        || (draft.model === "authorized_representative" && normalizeLegalName(custody.custody_principal_legal_name) === normalizeLegalName(draft.partner))));
    if (!custodyMatchesBankHolder) {
      toast.error("O enquadramento apresentado ainda não está guardado ou não corresponde ao titular bancário. Registe o enquadramento antes de rever.");
      return;
    }
    if (custody?.custody_created_by && custody.custody_created_by === currentAdminId) {
      toast.error("Este administrador registou a custódia e não pode revê-la. Solicite a revisão a outro administrador financeiro.");
      return;
    }
    if (!draft.reviewReference.trim() || !draft.reviewNote.trim()) {
      toast.error("Indique a referência da evidência consultada e a fundamentação da decisão.");
      return;
    }
    const labels = { approve: "aprovar", reject: "rejeitar", needs_information: "solicitar informação adicional", suspend: "suspender" };
    const evidenceFile = custodyEvidenceFiles[item.id] ?? null;
    if (decision === "approve" && !evidenceFile) {
      toast.error("Anexe o comprovativo bancário, contrato ou documento que sustenta a aprovação.");
      return;
    }
    if (evidenceFile && (evidenceFile.size > 10 * 1024 * 1024 || !["application/pdf","image/jpeg","image/png","image/webp"].includes(evidenceFile.type))) {
      toast.error("A evidência deve ser PDF, JPG, PNG ou WEBP e não pode exceder 10 MB.");
      return;
    }
    if (saving || !window.confirm(`Confirma ${labels[decision]} a custódia de “${item.display_name}”? A decisão ficará registada no histórico.`)) return;
    setSaving(true);
    let uploadedEvidencePath: string | null = null;
    try {
      if (evidenceFile) {
        const safeName = evidenceFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        uploadedEvidencePath = `${item.id}/${crypto.randomUUID()}-${safeName}`;
        await uploadCustodyEvidenceResumable(evidenceFile, uploadedEvidencePath);
      }
      const { data, error } = await supabase.rpc("admin_review_payment_recipient_custody", {
        p_recipient_id: item.id,
        p_decision: decision,
        p_evidence_reference: draft.reviewReference.trim(),
        p_decision_note: draft.reviewNote.trim(),
        p_evidence_storage_path: uploadedEvidencePath || undefined,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      const expected = decision === "approve" ? (custody?.custody_review_status === "awaiting_second_review" ? "approved" : "awaiting_second_review") : decision === "reject" ? "rejected" : decision === "suspend" ? "suspended" : decision;
      if (!result || result.review_status !== expected) throw new Error("CUSTODY_REVIEW_RESULT_NOT_CONFIRMED");
      toast.success(decision === "approve" ? (result.review_status === "awaiting_second_review" ? "Primeira aprovação registada. Aguarda um segundo administrador." : "Segunda aprovação confirmada. Custódia aprovada.") : decision === "reject" ? (result.review_status === "rejected" && custody?.custody_review_status === "awaiting_second_review" ? "Segunda aprovação reprovada. A primeira decisão foi preservada e o destino continua bloqueado." : "Custódia rejeitada na primeira revisão e destino desactivado.") : decision === "suspend" ? "Custódia suspensa e destino desactivado." : "Informação adicional solicitada; destino permanece indisponível.");
      setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, reviewReference: "", reviewNote: "" } }));
      setCustodyEvidenceFiles((v) => ({ ...v, [item.id]: null }));
      await load();
      await loadCustodyHistory(item.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível concluir a revisão.";
      toast.error(message.includes("INDEPENDENT_CUSTODY_REVIEW_REQUIRED") || message.includes("SECOND_REVIEW_REQUIRES_DIFFERENT_ADMIN")
        ? "A revisão exige um administrador diferente do criador e do primeiro revisor, com dados completos de titularidade e autorização."
        : message.includes("CUSTODY_OWNER_MUST_MATCH_BANK_ACCOUNT_HOLDER")
          ? "O titular legal declarado não corresponde ao titular bancário da conta."
          : message.includes("CUSTODY_REVIEW_DECISION_EVIDENCE_AND_REASON_REQUIRED")
          ? "A decisão exige referência de evidência e fundamentação."
          : message.includes("CUSTODY_EVIDENCE_FILE_NOT_FOUND_OR_OUT_OF_SCOPE")
            ? "O documento anexado não foi encontrado no arquivo privado da AgriLink."
            : message);
    } finally { setSaving(false); }
  };

  const loadCustodyHistory = async (recipientId: string) => {
    const { data, error } = await supabase.rpc("admin_list_payment_recipient_custody_events", { p_recipient_id: recipientId });
    if (error) { toast.error("Não foi possível carregar o histórico de custódia."); return; }
    const events = (data || []) as CustodyEvent[];
    const withSignedUrls = await Promise.all(events.map(async (event) => {
      if (!event.evidence_storage_path) return event;
      const { data: signed, error: signedError } = await supabase.storage.from("payment-custody-evidence").createSignedUrl(event.evidence_storage_path, 600);
      return { ...event, evidence_url: signedError ? null : signed?.signedUrl ?? null };
    }));
    setCustodyEvents((v) => ({ ...v, [recipientId]: withSignedUrls }));
  };

  const saveWorkflowSettings = async () => {
    if (!workflowSettings) return;
    setSavingWorkflow(true);
    try {
      const { error } = await supabase.rpc("admin_update_payment_recipient_workflow_settings", {
        p_require_verification_reference: workflowSettings.require_verification_reference,
        p_auto_check_duplicate_identifiers: workflowSettings.auto_check_duplicate_identifiers,
        p_auto_normalize_identifiers: workflowSettings.auto_normalize_identifiers,
      });
      if (error) throw error;
      toast.success("Política de verificação actualizada e registada no histórico.");
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Não foi possível actualizar a política financeira.");
    } finally { setSavingWorkflow(false); }
  };

  const institutionNameFor = (code: string | null) => institutions.find((i) => i.code === code)?.name || code || "Método digital";

  return (
    <main className="min-h-screen bg-[#F6F8F5] px-4 py-6 text-[#17251B] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" onClick={() => navigate("/admindashboard")} className="gap-2"><ArrowLeft className="h-4 w-4" /> Voltar ao painel</Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => navigate("/admindashboard/pagamentos")} className="gap-2"><DollarSign className="h-4 w-4" /> Comissões e reconciliação</Button>
            <Button variant="outline" onClick={() => void load()} disabled={loading} className="gap-2"><RefreshCw className="h-4 w-4" /> Actualizar</Button>
          </div>
        </div>
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#56805D]">Administração financeira</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Bancos e contas beneficiárias</h1>
          <p className="max-w-3xl text-sm leading-6 text-gray-600">Catálogo institucional e destinos oficiais de recebimento AgriLink. As operações são executadas por RPCs com autorização no servidor.</p>
        </header>
        {loadError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><span>Não foi possível carregar as configurações bancárias: {loadError}</span><Button variant="outline" onClick={() => void load()} disabled={loading || saving}>Tentar novamente</Button></div>}
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div><strong>Controlo financeiro.</strong> A criação, verificação e activação são etapas distintas. O criador não pode verificar a própria conta; criador, verificador e activador têm de ser três utilizadores diferentes. Contas antigas sem autoria auditável não podem ser activadas.</div>
        </div>

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><div className="flex items-center gap-2"><Landmark className="h-5 w-5 text-[#397348]" /><h2 className="text-lg font-semibold">Catálogo de instituições</h2></div><p className="mt-1 text-sm text-gray-500">BIC, BFA, BAI e Unitel Money são carregados do backend e podem ser geridos.</p></div>
            <Button onClick={() => { setInstitutionEdit(null); setInstitutionName(""); setInstitutionCode(""); setInstitutionKind("bank"); setShowInstitutionForm((v) => !v); }} className="gap-2 bg-[#246B3A] hover:bg-[#1C5630]"><Plus className="h-4 w-4" /> Adicionar instituição</Button>
          </div>
          {showInstitutionForm && <form onSubmit={saveInstitution} className="grid gap-3 rounded-xl border border-[#DCE8DE] bg-[#F8FBF8] p-4 sm:grid-cols-4">
            <Input aria-label="Nome da instituição" placeholder="Nome da instituição" value={institutionName} onChange={(e) => setInstitutionName(e.target.value)} required />
            <Input aria-label="Código" placeholder="Código (ex.: BIC)" value={institutionCode} onChange={(e) => setInstitutionCode(e.target.value)} required />
            <select aria-label="Tipo de instituição" value={institutionKind} onChange={(e) => setInstitutionKind(e.target.value as Institution["institution_type"])} className="h-10 rounded-md border border-input bg-background px-3 text-sm"><option value="bank">Banco</option><option value="mobile_money">Carteira móvel</option><option value="payment_provider">Prestador de pagamento</option></select>
            <Button type="submit" disabled={saving}>{saving ? "A guardar…" : institutionEdit ? "Guardar alterações" : "Adicionar"}</Button>
          </form>}
          <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><Input className="pl-9" placeholder="Pesquisar instituição…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          {loading ? <p className="py-8 text-center text-sm text-gray-500">A carregar catálogo…</p> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {visibleInstitutions.map((item) => <article key={item.id} className="rounded-xl border border-[#E5ECE5] p-4">
              <div className="flex items-start justify-between"><div className="rounded-lg bg-[#EEF5EF] p-2 text-[#397348]">{item.institution_type === "bank" ? <Building2 className="h-5 w-5" /> : <WalletCards className="h-5 w-5" />}</div><span className={item.active ? "rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800" : "rounded-full bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600"}>{item.active ? "Activa" : "Inactiva"}</span></div>
              <h3 className="mt-3 font-semibold">{item.name}</h3><p className="mt-1 text-xs text-gray-500">{item.code} · {item.institution_type === "bank" ? "Banco" : item.institution_type === "mobile_money" ? "Carteira móvel" : "Prestador"}</p>
              <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" disabled={saving} onClick={() => startInstitutionEdit(item)}><Pencil className="mr-1 h-3.5 w-3.5" /> Editar</Button><Button size="sm" variant="outline" disabled={saving} onClick={() => void archiveInstitution(item)}><Archive className="mr-1 h-3.5 w-3.5" /> Arquivar</Button></div>
            </article>)}
            {visibleInstitutions.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Nenhuma instituição encontrada.</p>}
          </div>}
        </section>

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-2"><WalletCards className="h-5 w-5 text-[#397348]" /><h2 className="text-lg font-semibold">Contas beneficiárias AgriLink</h2></div>
          <p className="text-sm text-gray-500">Os dados inseridos são enviados directamente às funções administrativas protegidas. Nunca partilhe PIN, palavra-passe ou credenciais bancárias.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <div className="rounded-lg border bg-amber-50 p-3"><p className="text-xs text-amber-900">Aguardam revisão</p><p className="text-xl font-bold text-amber-950">{custodyCounts.pending}</p></div>
            <div className="rounded-lg border bg-indigo-50 p-3"><p className="text-xs text-indigo-900">Aguardam 2.ª aprovação</p><p className="text-xl font-bold text-indigo-950">{custodyCounts.awaitingSecond}</p></div>
            <div className="rounded-lg border bg-emerald-50 p-3"><p className="text-xs text-emerald-900">Aprovadas</p><p className="text-xl font-bold text-emerald-950">{custodyCounts.approved}</p></div>
            <div className="rounded-lg border bg-blue-50 p-3"><p className="text-xs text-blue-900">Informação solicitada</p><p className="text-xl font-bold text-blue-950">{custodyCounts.needsInformation}</p></div>
            <div className="rounded-lg border bg-rose-50 p-3"><p className="text-xs text-rose-900">Rejeitadas</p><p className="text-xl font-bold text-rose-950">{custodyCounts.rejected}</p></div>
            <div className="rounded-lg border bg-gray-50 p-3"><p className="text-xs text-gray-700">Suspensas</p><p className="text-xl font-bold text-gray-900">{custodyCounts.suspended}</p></div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Pesquisar contas beneficiárias" placeholder="Pesquisar destino, titular, banco ou canal…" value={recipientQuery} onChange={(e) => setRecipientQuery(e.target.value)} />
            <select aria-label="Filtrar por estado de custódia" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={custodyStatusFilter} onChange={(e) => setCustodyStatusFilter(e.target.value as typeof custodyStatusFilter)}>
              <option value="all">Todos os estados de custódia</option>
              <option value="not_configured">Não configuradas</option>
              <option value="pending_review">Aguardam 1.ª revisão</option>
              <option value="awaiting_second_review">Aguardam 2.ª aprovação</option>
              <option value="approved">Aprovadas</option>
              <option value="needs_information">Informação solicitada</option>
              <option value="rejected">Rejeitadas</option>
              <option value="suspended">Suspensas</option>
            </select>
          </div>
          <form onSubmit={saveRecipient} className="grid gap-3 rounded-xl border border-[#DCE8DE] bg-[#F8FBF8] p-4 md:grid-cols-2">
            <Input placeholder="Designação (ex.: Conta AgriLink BFA)" value={accountForm.display_name} onChange={(e) => setAccountForm((v) => ({ ...v, display_name: e.target.value }))} required />
            <select value={accountForm.channel} onChange={(e) => { const channel = e.target.value; const type = institutionTypeForChannel(channel); const nextInstitution = institutions.find((item) => item.active && !item.archived_at && item.institution_type === type); setAccountForm((v) => ({ ...v, channel, bank_name: nextInstitution?.code ?? defaultInstitutionForChannel(channel) })); }} className="h-10 rounded-md border border-input bg-background px-3 text-sm">{CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
            <select aria-label="Instituição ou operador do canal" value={accountForm.bank_name} onChange={(e) => setAccountForm((v) => ({ ...v, bank_name: e.target.value }))} className="h-10 rounded-md border border-input bg-background px-3 text-sm">{compatibleInstitutions.map((i) => <option key={i.id} value={i.code}>{i.name} ({i.code})</option>)}</select>
            <Input placeholder="Identificador da conta / carteira" value={accountForm.account_identifier} onChange={(e) => setAccountForm((v) => ({ ...v, account_identifier: e.target.value }))} required />
            <Input placeholder="Titular oficial" value={accountForm.account_holder} onChange={(e) => setAccountForm((v) => ({ ...v, account_holder: e.target.value }))} required />
            <Input placeholder="Limite máximo (AOA, opcional)" type="number" min="1" value={accountForm.max_amount} onChange={(e) => setAccountForm((v) => ({ ...v, max_amount: e.target.value }))} />
            <Input placeholder="Instruções de pagamento (opcional)" value={accountForm.instructions} onChange={(e) => setAccountForm((v) => ({ ...v, instructions: e.target.value }))} />
            <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving ? "A guardar…" : accountForm.id ? "Actualizar conta" : "Criar conta"}</Button>{accountForm.id && <Button type="button" variant="outline" onClick={() => setAccountForm(emptyAccount)}>Cancelar edição</Button>}</div>
          </form>
          {loading ? <p className="py-8 text-center text-sm text-gray-500">A carregar contas…</p> : <div className="space-y-3">
            {visibleRecipients.map((item) => {
              const custody = custodyRecords.find((entry) => entry.recipient_id === item.id);
              const draft = custodyDraft(item.id, item);
              const isCustodyCreator = Boolean(custody?.custody_created_by && custody.custody_created_by === currentAdminId);
              const custodyMatchesBankHolder = Boolean(custody
                && custody.custody_model === draft.model
                && normalizeLegalName(custody.custody_owner_legal_name) === normalizeLegalName(item.account_holder)
                && (draft.model === "agrilink_account"
                  || (draft.model === "licensed_partner" && normalizeLegalName(custody.custody_partner_name) === normalizeLegalName(draft.partner))
                  || (draft.model === "authorized_representative" && normalizeLegalName(custody.custody_principal_legal_name) === normalizeLegalName(draft.partner))));
              return <article key={item.id} className="space-y-4 rounded-xl border border-[#E5ECE5] p-4">
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                  <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{item.display_name}</h3>{item.active && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Activa</span>}{item.archived_at && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px]">Arquivada</span>}{item.verified_at && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] text-blue-800">Conta verificada</span>}{custody?.custody_review_status === "approved" ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Custódia aprovada</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{custody?.custody_review_status === "pending_review" ? "A aguardar 1.ª revisão" : custody?.custody_review_status === "awaiting_second_review" ? "A aguardar 2.ª aprovação" : custody?.custody_review_status === "needs_information" ? "Informação adicional solicitada" : custody?.custody_review_status === "rejected" ? "Custódia rejeitada" : custody?.custody_review_status === "suspended" ? "Custódia suspensa" : "Custódia não configurada"}</span>}</div><p className="mt-1 break-all text-sm text-gray-600">{institutionNameFor(item.bank_name)} · {item.account_holder} · {item.currency}</p><p className="mt-1 break-all font-mono text-xs text-gray-500">{item.account_identifier}</p><p className="mt-1 text-xs text-gray-500">{CHANNELS.find((c) => c.value === item.channel)?.label || item.channel}</p></div>
                  {!item.archived_at && <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => editRecipient(item)}><Pencil className="mr-1 h-3.5 w-3.5" /> Editar</Button>
                    {!item.verified_at && <Button size="sm" variant="outline" disabled={saving} onClick={() => void recipientAction(item,"verify")}>Verificar conta</Button>}
                    {item.verified_at && !item.active && <Button size="sm" disabled={saving} onClick={() => void recipientAction(item,"activate")}>Activar</Button>}
                    {item.active && <Button size="sm" variant="outline" disabled={saving} onClick={() => void recipientAction(item,"deactivate")}>Desactivar</Button>}
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => void recipientAction(item,"archive")}><Archive className="mr-1 h-3.5 w-3.5" /> Arquivar</Button>
                  </div>}
                </div>
                <div className="grid gap-2 rounded-lg bg-[#F8FBF8] p-3 md:grid-cols-2">
                  <p className="text-sm font-semibold md:col-span-2">Enquadramento de custódia institucional</p>
                  {draft.model === "authorized_representative" && <p className="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-900 md:col-span-2">O titular bancário é um representante de cobrança. Confirme a autorização documental para receber em nome da AgriLink; não classifique esta conta como conta própria da entidade.</p>}
                  <select aria-label="Modelo de custódia" className="h-10 rounded-md border bg-white px-3 text-sm" value={draft.model} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, model: e.target.value as CustodyDraft["model"] } }))}>
                    <option value="agrilink_account">Conta em nome da entidade AgriLink</option>
                    <option value="licensed_partner">Conta de salvaguarda de parceiro autorizado</option>
                    <option value="authorized_representative">Conta de representante de cobrança autorizado da AgriLink</option>
                  </select>
                  <Input placeholder="Titular bancário exacto (ex.: Feliciano Cassoma)" value={draft.owner} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, owner: e.target.value } }))} />
                  {draft.model !== "agrilink_account" && <Input placeholder={draft.model === "authorized_representative" ? "Entidade representada (AgriLink - Comércio e Prestação de Serviços)" : "Nome legal do parceiro financeiro"} value={draft.partner} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, partner: e.target.value } }))} />}
                  <Input placeholder="Referência documental da autorização de cobrança / licença / contrato" value={draft.reference} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, reference: e.target.value } }))} />
                  <div className="flex flex-wrap gap-2 md:col-span-2">
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => void configureCustody(item)}>Registar enquadramento</Button>
                    {custody?.custody_review_status !== "not_configured" && <>
                      <div className="grid gap-2 md:col-span-2">
                        <Input aria-label="Referência da evidência de custódia" placeholder="Referência da evidência consultada (documento, contrato, confirmação bancária)" value={draft.reviewReference} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, reviewReference: e.target.value } }))} />
                        <Input aria-label="Fundamentação da decisão de custódia" placeholder="Fundamentação da decisão e verificações realizadas" value={draft.reviewNote} onChange={(e) => setCustodyDrafts((v) => ({ ...v, [item.id]: { ...draft, reviewNote: e.target.value } }))} />
                        <div className="space-y-1">
                          <Input type="file" aria-label="Anexar evidência documental de custódia" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setCustodyEvidenceFiles((v) => ({ ...v, [item.id]: e.target.files?.[0] ?? null }))} />
                          <p className="text-xs text-gray-500">Arquivo privado, acessível apenas a administradores com permissão financeira. PDF/JPG/PNG/WEBP, máximo 10 MB. Obrigatório para aprovar.</p>
                          {custodyEvidenceFiles[item.id] && <p className="text-xs text-gray-700">Seleccionado: {custodyEvidenceFiles[item.id]?.name}</p>}
                        </div>
                      </div>
                      {isCustodyCreator && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 md:col-span-2">Este administrador é o autor do registo. Para manter a segregação de funções, a revisão deve ser concluída por outro administrador.</p>}
                      {isCustodyCreator && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 md:col-span-2">Este administrador é o autor do registo. Para manter a segregação de funções, a revisão deve ser concluída por outro administrador.</p>}
                      {!custodyMatchesBankHolder && <p className="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-900 md:col-span-2">O enquadramento precisa de ser guardado com o modelo e titular bancário correctos antes de iniciar a revisão.</p>}
                      <div className="flex flex-wrap gap-2 md:col-span-2">
                        {custody?.custody_review_status === "awaiting_second_review" ? <>
                          <span className="w-full text-xs font-semibold text-indigo-800">Primeira aprovação registada por {custody.custody_first_reviewed_by || "administrador"} em {custody.custody_first_reviewed_at ? new Date(custody.custody_first_reviewed_at).toLocaleString("pt-AO") : "data indisponível"}. Um segundo administrador independente deve confirmar ou reprovar.</span>
                          <Button size="sm" disabled={saving || !draft.reviewReference.trim() || !draft.reviewNote.trim() || !custodyEvidenceFiles[item.id]} onClick={() => void reviewCustody(item,"approve")}>Confirmar 2.ª aprovação</Button>
                          <Button size="sm" variant="destructive" disabled={saving || !draft.reviewReference.trim() || !draft.reviewNote.trim()} onClick={() => void reviewCustody(item,"reject")}>Reprovar 2.ª aprovação</Button>
                        </> : <>
                          <Button size="sm" disabled={saving || isCustodyCreator || !custodyMatchesBankHolder || !custody?.custody_created_by || !draft.reviewReference.trim() || !draft.reviewNote.trim() || !custodyEvidenceFiles[item.id]} onClick={() => void reviewCustody(item,"approve")}>Registar 1.ª aprovação</Button>
                          <Button size="sm" variant="outline" disabled={saving || isCustodyCreator || !custodyMatchesBankHolder || !custody?.custody_created_by || !draft.reviewReference.trim() || !draft.reviewNote.trim()} onClick={() => void reviewCustody(item,"needs_information")}>Solicitar informação</Button>
                          <Button size="sm" variant="outline" disabled={saving || isCustodyCreator || !custodyMatchesBankHolder || !draft.reviewReference.trim() || !draft.reviewNote.trim()} onClick={() => void reviewCustody(item,"reject")}>Rejeitar na 1.ª revisão</Button>
                        </>}
                        {custody?.custody_review_status === "approved" && <Button size="sm" variant="destructive" disabled={saving || !draft.reviewReference.trim() || !draft.reviewNote.trim()} onClick={() => void reviewCustody(item,"suspend")}>Suspender custódia</Button>}
                        <Button size="sm" variant="ghost" disabled={saving} onClick={() => { const next = !expandedCustodyHistory[item.id]; setExpandedCustodyHistory((v) => ({ ...v, [item.id]: next })); if (next && !custodyEvents[item.id]) void loadCustodyHistory(item.id); }}>Histórico de revisão</Button>
                      </div>
                      {custody?.custody_first_reviewed_at && <div className="rounded-md border bg-white p-3 text-xs md:col-span-2"><p className="font-semibold">1.ª decisão · {custody.custody_first_review_status}</p><p className="text-gray-500">{new Date(custody.custody_first_reviewed_at).toLocaleString("pt-AO")} · Administrador {custody.custody_first_reviewed_by || "—"}</p><p>Referência: {custody.custody_first_review_reference || "—"}</p><p>{custody.custody_first_review_note || ""}</p></div>}
                      {custody?.custody_second_reviewed_at && <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-xs md:col-span-2"><p className="font-semibold">2.ª decisão · {custody.custody_second_review_status}</p><p className="text-gray-500">{new Date(custody.custody_second_reviewed_at).toLocaleString("pt-AO")} · Administrador {custody.custody_second_reviewed_by || "—"}</p><p>Referência: {custody.custody_second_review_reference || "—"}</p><p>{custody.custody_second_review_note || ""}</p></div>}
                      {expandedCustodyHistory[item.id] && <div className="space-y-2 rounded-lg border bg-white p-3 md:col-span-2"><div className="flex items-center justify-between"><strong className="text-sm">Histórico imutável</strong><Button size="sm" variant="ghost" onClick={() => void loadCustodyHistory(item.id)}>Actualizar histórico</Button></div>{(custodyEvents[item.id] || []).map((event) => <div key={event.event_id} className="border-t py-2 text-xs"><p className="font-semibold">{event.event_type} · {event.previous_status || "—"} → {event.new_status}</p><p className="text-gray-500">{new Date(event.created_at).toLocaleString("pt-AO")} · Admin {event.actor_user_id || "não disponível"}</p><p>Referência: {event.evidence_reference || "—"}</p><p>{event.decision_note || ""}</p>{event.evidence_url && <a className="font-semibold text-emerald-800 underline" href={event.evidence_url} target="_blank" rel="noreferrer">Abrir evidência documental</a>}</div>)}{custodyEvents[item.id]?.length === 0 && <p className="text-xs text-gray-500">Sem eventos detalhados nesta versão. Verifica também a última decisão histórica apresentada acima.</p>}</div>}
                    </>}
                  </div>
                  <p className="text-xs text-gray-500 md:col-span-2">Apenas destinos com conta verificada e custódia aprovada por administrador independente podem aparecer no checkout. A decisão exige referência de evidência e fundamentação; os eventos ficam num histórico append-only. A revisão administrativa não substitui confirmação bancária, validação jurídica ou prova de titularidade.</p>
                </div>
              </article>;
            })}
            {visibleRecipients.length === 0 && <p className="py-6 text-center text-sm text-gray-500">{recipients.length === 0 ? "Ainda não existem contas beneficiárias configuradas." : "Nenhuma conta corresponde aos filtros seleccionados."}</p>}
          </div>}
        </section>


        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div>
            <h2 className="font-semibold">Automação e política de verificação</h2>
            <p className="mt-1 text-sm leading-6 text-gray-600">Configure as validações automáticas aplicadas ao registo e à verificação das contas. As alterações ficam auditadas no servidor.</p>
          </div>
          {!workflowSettings ? <p className="text-sm text-gray-500">A carregar política financeira…</p> : <>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex items-start gap-3 rounded-xl border border-[#E5ECE5] p-3 text-sm">
                <input type="checkbox" className="mt-1" checked={workflowSettings.auto_check_duplicate_identifiers} onChange={(e) => setWorkflowSettings((v) => v ? ({ ...v, auto_check_duplicate_identifiers: e.target.checked }) : v)} />
                <span><strong>Verificar duplicados automaticamente</strong><span className="mt-1 block text-gray-500">Impedir que a mesma conta/carteira seja registada repetidamente na instituição e canal.</span></span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-[#E5ECE5] p-3 text-sm">
                <input type="checkbox" className="mt-1" checked={workflowSettings.auto_normalize_identifiers} onChange={(e) => setWorkflowSettings((v) => v ? ({ ...v, auto_normalize_identifiers: e.target.checked }) : v)} />
                <span><strong>Normalizar identificadores</strong><span className="mt-1 block text-gray-500">Remover espaços exteriores e uniformizar o formato antes de comparar identificadores.</span></span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-[#E5ECE5] p-3 text-sm md:col-span-2">
                <input type="checkbox" className="mt-1" checked={workflowSettings.require_verification_reference} onChange={(e) => setWorkflowSettings((v) => v ? ({ ...v, require_verification_reference: e.target.checked }) : v)} />
                <span><strong>Exigir referência de evidência na verificação</strong><span className="mt-1 block text-gray-500">O administrador verificador terá de indicar o ticket, documento ou referência da confirmação bancária. Não aceitar apenas uma declaração verbal sem registo.</span></span>
              </label>
            </div>
            <div className="rounded-xl bg-[#F4F7F4] p-3 text-sm text-gray-700">
              <strong>Controlos obrigatórios do sistema:</strong> criação, verificação e activação por três utilizadores distintos. Esta regra não pode ser desactivada no painel. Método actualmente disponível: revisão administrativa documentada; integração API bancária ainda não configurada.
            </div>
            <div className="flex justify-end"><Button onClick={() => void saveWorkflowSettings()} disabled={savingWorkflow}>{savingWorkflow ? "A guardar…" : "Guardar política financeira"}</Button></div>
          </>}
        </section>

        <section className="rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <h2 className="font-semibold">Regras de activação</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-gray-600">
            <li>Uma conta só recebe pagamentos depois da verificação independente e activação por três utilizadores distintos.</li>
            <li>Alterações a canal, identificador, titular ou instituição invalidam a verificação e a activação anteriores.</li>
            <li>O comprovativo do comprador não confirma crédito bancário; a conciliação efectiva continua a ser uma operação financeira separada.</li>
            <li>Unitel Money é classificado como carteira móvel, não como banco.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
