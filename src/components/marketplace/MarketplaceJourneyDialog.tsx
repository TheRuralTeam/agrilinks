import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { CheckCircle2, Circle, Truck, Package, Wallet, ShieldCheck, MapPin, ClipboardCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';

export type MarketplaceJourneyRole = 'buyer' | 'supplier' | 'driver';
export interface MarketplaceJourneyState {
  orderAccepted: boolean;
  paymentConfirmed: boolean;
  pickupReady: boolean;
  driverArrived: boolean;
  supplierHandover: boolean;
  driverPickup: boolean;
  inTransit: boolean;
  deliveryEvidence: boolean;
  buyerReceipt: boolean;
}
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: MarketplaceJourneyRole;
  freightLoadId: string;
  preOrderId?: string | null;
  onRefresh: () => void | Promise<void>;
  title: string;
  reference: string;
  status: string;
  state: MarketplaceJourneyState;
  paymentStatus?: string | null;
  children?: ReactNode;
}
const steps = [
  { key: 'orderAccepted', title: 'Pedido e condições', detail: 'O pedido e as condições comerciais são registados.', icon: Package },
  { key: 'paymentConfirmed', title: 'Confirmação financeira', detail: 'A AgriLink confirma o crédito de forma independente. O comprovativo do comprador, por si só, não confirma o recebimento.', icon: Wallet },
  { key: 'pickupReady', title: 'Condições para recolha', detail: 'O pagamento, a proposta de transporte e o veículo têm de estar validados antes da recolha.', icon: ClipboardCheck },
  { key: 'driverArrived', title: 'Motorista no ponto de recolha', detail: 'O motorista regista a chegada ao local. Só depois desta confirmação o fornecedor pode emitir a nota de entrega.', icon: MapPin },
  { key: 'supplierHandover', title: 'Fornecedor entrega a carga', detail: 'O fornecedor regista a quantidade, o estado, a fotografia e a sua assinatura na nota de entrega.', icon: Package },
  { key: 'driverPickup', title: 'Motorista confirma recepção', detail: 'O motorista confirma na própria conta que recebeu a carga e a respectiva nota. Esta confirmação inicia o transporte.', icon: Truck },
  { key: 'inTransit', title: 'Transporte iniciado', detail: 'A carga está sob custódia do motorista e o transporte decorre com actualizações de localização quando disponíveis.', icon: MapPin },
  { key: 'deliveryEvidence', title: 'Prova de entrega', detail: 'O motorista submete evidência de entrega com identificação e registos exigidos.', icon: ShieldCheck },
  { key: 'buyerReceipt', title: 'Recepção do comprador', detail: 'Só o comprador confirma a recepção final. Esta confirmação não é substituída pelo fornecedor ou motorista.', icon: CheckCircle2 },
] as const;
export default function MarketplaceJourneyDialog({ open, onOpenChange, role, freightLoadId, preOrderId, onRefresh, title, reference, status, state, paymentStatus, children }: Props) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!open || !freightLoadId) return;
    let active = true;
    const refresh = () => { if (active && document.visibilityState === 'visible') void onRefresh(); };
    void onRefresh();
    let channel = supabase.channel(`marketplace-journey-${freightLoadId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads', filter: `id=eq.${freightLoadId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_handover_evidence', filter: `freight_load_id=eq.${freightLoadId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_delivery_evidence', filter: `freight_load_id=eq.${freightLoadId}` }, refresh);
    if (preOrderId) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'pre_orders', filter: `id=eq.${preOrderId}` }, refresh);
    }
    channel.subscribe();
    const interval = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('focus', refresh); void supabase.removeChannel(channel); };
  }, [open, freightLoadId, preOrderId, onRefresh]);
  const completed = useMemo(() => steps.filter(step => state[step.key]).length, [state]);
  const roleTitle = role === 'buyer' ? 'Visão do comprador' : role === 'supplier' ? 'Visão do fornecedor' : 'Visão do motorista';
  const current = steps[active];
  const Icon = current.icon;
  const buyerLiveTracking = role === 'buyer' && state.inTransit && !state.deliveryEvidence && !state.buyerReceipt;
  const financialStatus = paymentStatus === 'paid'
    ? 'Pagamento confirmado pela AgriLink.'
    : ['processing', 'pending'].includes(String(paymentStatus || ''))
      ? 'O comprador comunicou o pagamento. A equipa AgriLink está a validar o recebimento.'
      : 'Pagamento ainda não confirmado. Aguarda a validação independente da AgriLink.';
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={`max-h-[94vh] w-[calc(100%-1rem)] ${buyerLiveTracking ? 'max-w-5xl' : 'max-w-2xl'} overflow-y-auto rounded-2xl p-0`}>
      <div className="bg-gradient-to-br from-[#075B35] to-[#0B7A45] px-5 py-5 text-white sm:px-7">
        <div className="mb-4 flex items-center justify-between gap-3 text-xs font-semibold text-white/80">
          <span>{buyerLiveTracking ? 'Acompanhamento em directo' : roleTitle}</span>{!buyerLiveTracking && <span>{completed} de {steps.length} etapas registadas</span>}
        </div>
        {!buyerLiveTracking && <div className="mb-5 flex gap-1.5" aria-label="Progresso da operação">
          {steps.map(step => <span key={step.key} className={`h-1.5 flex-1 rounded-full ${state[step.key] ? 'bg-[#E9C46A]' : 'bg-white/25'}`} />)}
        </div>}
        <DialogHeader>
          <DialogTitle className="text-left text-xl font-extrabold text-white">{title}</DialogTitle>
          <DialogDescription className="text-left text-white/75">{reference} · {status}</DialogDescription>
        </DialogHeader>
      </div>
      <div role="status" aria-live="polite" className={`mx-5 mt-5 rounded-xl border p-3 sm:mx-7 ${paymentStatus === 'paid' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
        <p className="text-xs font-extrabold uppercase tracking-wide">Estado do pagamento</p>
        <p className="mt-1 text-sm font-semibold">{financialStatus}</p>
        <p className="mt-1 text-xs opacity-80">A prova enviada pelo comprador não substitui a confirmação do crédito bancário pela AgriLink.</p>
      </div>
      {buyerLiveTracking ? <div className="space-y-4 p-4 sm:p-6">{children}</div> : <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:p-7">
        <nav aria-label="Etapas da operação" className="space-y-2">
          {steps.map((step, index) => {
            const done = state[step.key];
            const selected = active === index;
            const StepIcon = step.icon;
            return <button key={step.key} type="button" onClick={() => setActive(index)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${selected ? 'border-[#0B7A45] bg-[#EAF5EE]' : 'border-border bg-background hover:bg-muted/50'}`}>
              {done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-[#087A3E]" /> : <Circle className="h-5 w-5 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{step.title}</span><span className="text-xs text-muted-foreground">{done ? 'Registada no sistema' : step.key === 'supplierHandover' && role === 'supplier' && state.driverArrived ? 'Disponível · confirmar entrega da carga' : index > 0 && !state[steps[index - 1].key] ? `Bloqueada · aguarda ${steps[index - 1].title.toLocaleLowerCase('pt-AO')}` : 'A aguardar acção responsável'}</span></span>
              <StepIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>;
          })}
        </nav>
        <section className="flex min-h-[260px] flex-col rounded-2xl bg-[#F7F8F5] p-4 sm:p-5">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#E4F1E8] text-[#087A3E]"><Icon className="h-5 w-5" /></div>
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-[#087A3E]">Etapa {active + 1} / {steps.length}</p>
          <h3 className="text-lg font-extrabold text-[#193326]">{current.title}</h3>
          <p className="mt-2 text-sm leading-6 text-[#53645A]">{current.detail}</p>
          <p className="mt-3 text-sm font-semibold text-[#193326]">{state[current.key] ? 'Esta etapa está registada no sistema.' : current.key === 'supplierHandover' && role === 'supplier' && state.driverArrived ? 'Acção disponível: confirme a entrega da carga no formulário abaixo. A nota só será registada após o envio da quantidade, fotografia e assinatura.' : active > 0 && !state[steps[active - 1].key] ? `Esta etapa permanece bloqueada até ${steps[active - 1].title.toLocaleLowerCase('pt-AO')} estar registada.` : 'Esta etapa aguarda a acção da parte responsável. O estado só muda após confirmação no backend.'}</p>
          <div className="mt-auto flex justify-between gap-2 pt-6">
            <Button type="button" variant="outline" disabled={active === 0} onClick={() => setActive(value => Math.max(0, value - 1))}>Anterior</Button>
            <Button type="button" disabled={active === steps.length - 1} onClick={() => setActive(value => Math.min(steps.length - 1, value + 1))}>Seguinte</Button>
          </div>
        </section>
      </div>}
      {!buyerLiveTracking && children && <div className="border-t px-5 py-4 sm:px-7">{children}</div>}
    </DialogContent>
  </Dialog>;
}
