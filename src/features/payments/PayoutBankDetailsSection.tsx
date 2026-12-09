import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Landmark, ShieldCheck, Clock3, AlertCircle } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { supabase } from "../../integrations/supabase/client";

type Status = { id:string; account_holder:string; masked_account_label:string; status:"pending"|"verified"|"rejected"|"disabled"; rejection_reason:string|null; verified_at:string|null };
export default function PayoutBankDetailsSection({ accountHolder }: { userId:string; accountHolder:string }) {
  const [record,setRecord]=useState<Status|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [form,setForm]=useState({bank:"",holder:accountHolder,type:"iban",identifier:"",bic:"",branch:""});
  const load=useCallback(async()=>{
    setLoading(true);
    try { const {data,error}=await supabase.rpc("get_my_marketplace_payout_beneficiary_status"); if(error) throw error; const row=data?.[0]??null; setRecord(row as Status|null); if(row?.account_holder) setForm(v=>({...v,holder:row.account_holder})); }
    catch(e){ console.error("Payout beneficiary status:",e); toast.error("Não foi possível consultar o estado dos dados bancários."); }
    finally { setLoading(false); }
  },[]);
  useEffect(()=>{void load()},[load]);
  const set=(key:keyof typeof form,value:string)=>setForm(v=>({...v,[key]:value}));
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault(); if(!form.bank.trim()||!form.holder.trim()||!form.identifier.trim()){toast.error("Preencha banco, titular e IBAN/NIB/número de conta.");return;}
    setSaving(true);
    try {
      const {error}=await supabase.rpc("submit_my_marketplace_payout_bank_details",{p_bank_name:form.bank.trim(),p_account_holder:form.holder.trim(),p_account_identifier_type:form.type,p_account_identifier:form.identifier.trim(),p_bic_swift:form.bic.trim()||null,p_bank_branch:form.branch.trim()||null});
      if(error) throw error; toast.success("Dados bancários enviados para verificação."); setForm(v=>({...v,identifier:"",bic:"",branch:""})); await load();
    } catch(e){console.error("Payout beneficiary submit:",e);toast.error(e instanceof Error?e.message:"Não foi possível submeter os dados bancários.");}
    finally{setSaving(false);}
  };
  const locked=record?.status==="verified"||record?.status==="disabled";
  const labels={pending:"Em verificação",verified:"Verificado",rejected:"Requer correcção",disabled:"Desactivado"};
  return <section className="space-y-4 rounded-2xl border bg-white p-5">
    <header className="flex items-center gap-3"><Landmark className="h-5 w-5"/><div><h2 className="font-semibold">Destino bancário para recebimentos</h2><p className="text-sm text-muted-foreground">A equipa financeira verifica a titularidade antes de qualquer pagamento. A aprovação final exige também o perfil AgriLink verificado.</p></div></header>
    {loading?<p className="text-sm text-muted-foreground">A consultar estado…</p>:record&&<div className="rounded-lg border p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">{record.status==="verified"?<ShieldCheck className="h-4 w-4"/>:record.status==="rejected"?<AlertCircle className="h-4 w-4"/>:<Clock3 className="h-4 w-4"/>}{labels[record.status]}</p>
      <p>{record.masked_account_label} · Titular: {record.account_holder}</p>
      {record.rejection_reason&&<p className="mt-1 text-amber-700">Motivo: {record.rejection_reason}</p>}
      {record.verified_at&&<p className="text-xs text-muted-foreground">Verificado em {new Date(record.verified_at).toLocaleDateString("pt-AO")}</p>}
    </div>}
    {locked?<p className="text-sm text-muted-foreground">Para alterar um destino verificado ou desactivado, solicite revisão à equipa financeira.</p>:<form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Banco<Input value={form.bank} maxLength={100} required onChange={e=>set("bank",e.target.value)}/></label>
      <label className="text-sm">Titular<Input value={form.holder} maxLength={160} required onChange={e=>set("holder",e.target.value)}/></label>
      <label className="text-sm">Tipo<select className="h-10 w-full rounded-md border bg-background px-3" value={form.type} onChange={e=>set("type",e.target.value)}><option value="iban">IBAN</option><option value="nib">NIB</option><option value="account_number">Número de conta</option></select></label>
      <label className="text-sm">{form.type==="iban"?"IBAN":form.type==="nib"?"NIB":"Número de conta"}<Input value={form.identifier} autoComplete="off" required maxLength={40} onChange={e=>set("identifier",e.target.value)}/></label>
      <label className="text-sm">BIC/SWIFT (opcional)<Input value={form.bic} maxLength={11} onChange={e=>set("bic",e.target.value.toUpperCase())}/></label>
      <label className="text-sm">Agência (opcional)<Input value={form.branch} maxLength={100} onChange={e=>set("branch",e.target.value)}/></label>
      <p className="text-xs text-muted-foreground sm:col-span-2">Os dados completos ficam numa área privada e não são publicados no perfil.</p>
      <div className="sm:col-span-2"><Button type="submit" disabled={saving||loading}>{saving?"A submeter…":record?.status==="rejected"?"Corrigir e reenviar":"Submeter para verificação"}</Button></div>
    </form>}
  </section>;
}
