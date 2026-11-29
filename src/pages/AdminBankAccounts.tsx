import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Building2, CheckCircle2, CircleDashed, Landmark, LockKeyhole, Plus, Search, ShieldAlert, WalletCards } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";

type Institution = { id: string; name: string; code: string; kind: "bank" | "wallet"; status: "active" | "planned" };
type BeneficiaryAccount = { id: string; institution: string; label: string; holder: string; currency: string; role: "principal" | "alternative"; status: "pending" | "unverified" };

const INITIAL_INSTITUTIONS: Institution[] = [
  { id: "bic", name: "Banco BIC", code: "BIC", kind: "bank", status: "active" },
  { id: "bfa", name: "Banco de Fomento Angola", code: "BFA", kind: "bank", status: "active" },
  { id: "bai", name: "Banco Angolano de Investimentos", code: "BAI", kind: "bank", status: "active" },
  { id: "unitel-money", name: "Unitel Money", code: "UNITEL_MONEY", kind: "wallet", status: "planned" },
];

const INITIAL_ACCOUNTS: BeneficiaryAccount[] = [
  { id: "bic-main", institution: "BIC", label: "Conta principal AgriLink", holder: "AgriLink", currency: "AOA", role: "principal", status: "pending" },
  { id: "bfa-alt", institution: "BFA", label: "Conta alternativa", holder: "AgriLink", currency: "AOA", role: "alternative", status: "unverified" },
  { id: "bai-alt", institution: "BAI", label: "Conta alternativa", holder: "AgriLink", currency: "AOA", role: "alternative", status: "unverified" },
];

const statusLabel = (status: BeneficiaryAccount["status"]) => status === "pending" ? "Pendente de configuração" : "Aguarda verificação";

export default function AdminBankAccounts() {
  const navigate = useNavigate();
  const [institutions, setInstitutions] = useState(INITIAL_INSTITUTIONS);
  const [accounts] = useState(INITIAL_ACCOUNTS);
  const [query, setQuery] = useState("");
  const [showInstitutionForm, setShowInstitutionForm] = useState(false);
  const [institutionName, setInstitutionName] = useState("");
  const [institutionCode, setInstitutionCode] = useState("");
  const [institutionKind, setInstitutionKind] = useState<"bank" | "wallet">("bank");
  const [notice, setNotice] = useState("");

  const filteredInstitutions = useMemo(() => institutions.filter((item) =>
    `${item.name} ${item.code}`.toLowerCase().includes(query.toLowerCase())), [institutions, query]);

  const addInstitution = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = institutionName.trim();
    const code = institutionCode.trim().toUpperCase().replace(/\s+/g, "_");
    if (!name || !code) return;
    if (institutions.some((item) => item.code === code)) {
      setNotice("Já existe uma instituição com esse código.");
      return;
    }
    setInstitutions((current) => [...current, { id: code.toLowerCase(), name, code, kind: institutionKind, status: "planned" }]);
    setInstitutionName("");
    setInstitutionCode("");
    setShowInstitutionForm(false);
    setNotice("Instituição adicionada apenas nesta pré-visualização. Ainda não foi guardada no servidor.");
  };

  return (
    <main className="min-h-screen bg-[#F6F8F5] px-4 py-6 text-[#17251B] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" onClick={() => navigate("/admindashboard")} className="gap-2"><ArrowLeft className="h-4 w-4" /> Voltar ao painel</Button>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"><CircleDashed className="h-3.5 w-3.5" /> Pré-visualização · sem ligação ao backend</span>
        </div>

        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#56805D]">Administração financeira</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Bancos e contas beneficiárias</h1>
          <p className="max-w-3xl text-sm leading-6 text-gray-600">Gerir as instituições financeiras e as contas pertencentes à AgriLink que poderão receber pagamentos dos compradores.</p>
        </header>

        <div role="alert" className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div><strong>Modo de interface.</strong> Os dados abaixo são referências de configuração, não comprovam titularidade nem activam recebimentos. Alterações feitas nesta página existem apenas na memória do navegador e desaparecem ao actualizar. Não introduza números de conta, IBAN, PIN ou credenciais nesta versão.</div>
        </div>

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><div className="flex items-center gap-2"><Landmark className="h-5 w-5 text-[#397348]" /><h2 className="text-lg font-semibold">Catálogo de instituições</h2></div><p className="mt-1 text-sm text-gray-500">Bancos e carteiras móveis disponíveis para configuração.</p></div>
            <Button onClick={() => setShowInstitutionForm((value) => !value)} className="gap-2 bg-[#246B3A] hover:bg-[#1C5630]"><Plus className="h-4 w-4" /> Adicionar instituição</Button>
          </div>
          {showInstitutionForm && <form onSubmit={addInstitution} className="grid gap-3 rounded-xl border border-[#DCE8DE] bg-[#F8FBF8] p-4 sm:grid-cols-4">
            <Input aria-label="Nome da instituição" placeholder="Nome da instituição" value={institutionName} onChange={(event) => setInstitutionName(event.target.value)} required />
            <Input aria-label="Código" placeholder="Código (ex.: BIC)" value={institutionCode} onChange={(event) => setInstitutionCode(event.target.value)} required />
            <select aria-label="Tipo de instituição" value={institutionKind} onChange={(event) => setInstitutionKind(event.target.value as "bank" | "wallet")} className="h-10 rounded-md border border-input bg-background px-3 text-sm"><option value="bank">Banco</option><option value="wallet">Carteira móvel</option></select>
            <Button type="submit">Adicionar à pré-visualização</Button>
          </form>}
          <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><Input className="pl-9" placeholder="Pesquisar instituição…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {filteredInstitutions.map((item) => <article key={item.id} className="rounded-xl border border-[#E5ECE5] p-4">
              <div className="flex items-start justify-between"><div className="rounded-lg bg-[#EEF5EF] p-2 text-[#397348]">{item.kind === "bank" ? <Building2 className="h-5 w-5" /> : <WalletCards className="h-5 w-5" />}</div><span className={item.status === "active" ? "rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800" : "rounded-full bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600"}>{item.status === "active" ? "Instituição prevista" : "A configurar"}</span></div>
              <h3 className="mt-3 font-semibold">{item.name}</h3><p className="mt-1 text-xs text-gray-500">{item.code} · {item.kind === "bank" ? "Instituição bancária" : "Carteira móvel"}</p>
            </article>)}
          </div>
          {filteredInstitutions.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Nenhuma instituição encontrada.</p>}
          {notice && <p role="status" className="text-sm text-[#397348]">{notice}</p>}
        </section>

        <section className="space-y-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-2"><WalletCards className="h-5 w-5 text-[#397348]" /><h2 className="text-lg font-semibold">Contas beneficiárias AgriLink</h2></div>
          <p className="text-sm text-gray-500">Estrutura prevista para contas de titularidade da AgriLink. Os dados bancários completos serão introduzidos apenas depois da ligação segura ao backend.</p>
          <div className="space-y-3">
            {accounts.map((account) => <article key={account.id} className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5ECE5] p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3"><div className="rounded-lg bg-[#EEF5EF] p-2 text-[#397348]"><Landmark className="h-5 w-5" /></div><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{account.label}</h3>{account.role === "principal" && <span className="rounded-full bg-[#EAF3EC] px-2 py-0.5 text-[11px] font-semibold text-[#246B3A]">Principal</span>}</div><p className="mt-1 text-sm text-gray-600">{account.institution} · {account.holder} · {account.currency}</p><p className="mt-1 text-xs text-amber-700">{statusLabel(account.status)}</p></div></div>
              <Button variant="outline" disabled className="gap-2"><LockKeyhole className="h-4 w-4" /> Configuração segura pendente</Button>
            </article>)}
          </div>
          <div className="flex items-start gap-2 rounded-lg bg-[#F6F8F5] p-3 text-xs leading-5 text-gray-600"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#397348]" /> A conta BIC está identificada como principal. BFA e BAI aparecem como alternativas. Todas permanecem pendentes de introdução segura dos dados e verificação independente.</div>
        </section>

        <section className="rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-sm sm:p-6">
          <h2 className="font-semibold">Regras de activação</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-gray-600">
            <li>Uma conta só poderá receber pagamentos depois de confirmada a titularidade e a autorização da AgriLink.</li>
            <li>Alterações a dados bancários invalidam a verificação anterior.</li>
            <li>Activação e suspensão exigirão autorização administrativa no servidor e registo de auditoria.</li>
            <li>Unitel Money é tratado como carteira/método de pagamento, não como banco.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
