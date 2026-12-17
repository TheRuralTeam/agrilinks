import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ShoppingBag, CreditCard, Clock3, CheckCircle2, AlertCircle, MapPin, RefreshCw, FileText } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../components/ui/dialog'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Textarea } from '../components/ui/textarea'
import { Badge } from '../components/ui/badge'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../integrations/supabase/client'
import { trackProductShareEvent } from '../lib/productShareAnalytics'
import { toast } from '../hooks/use-toast'
import { FONT, T } from '../lib/brand'
import BuyerFreightTracking from '../components/BuyerFreightTracking'
import PurchaseP2PDisputePanel from '../features/p2p/PurchaseP2PDisputePanel'
import PurchaseConversationLinks from '../features/p2p/PurchaseConversationLinks'
import PurchaseReviewPanel from '../features/marketplace/PurchaseReviewPanel'
import { fetchMyFreightProposals, selectFreightProposal, type FreightProposal } from '../features/freight/freightProposalService'
import {
  getMarketplaceCheckoutSummary,
  getMarketplacePaymentRecipients,
  createAuthorizedRecipientPaymentIntent,
  submitAuthorizedRecipientPaymentProofWithFile,
  replaceAuthorizedRecipientPaymentProof,
  fetchMyMarketplacePaymentProofs,
  createMarketplacePaymentProofLink,
  type MarketplacePaymentProofRecord,
  confirmFreightReceipt,
  type MarketplaceCheckoutSummary,
  type AuthorizedPaymentRecipient,
} from '../features/marketplace/marketplaceCheckoutService'
import {
  downloadConfirmedPaymentReceipt,
  fetchConfirmedPaymentReceiptIds,
} from '../features/orders/confirmedPaymentReceipt'

type Purchase = {
  id: string
  product_id: string
  cart_order_id: string | null
  requested_delivery_date: string | null
  quantity: number
  product_unit_snapshot: string | null
  location: string | null
  status: string
  payment_status: string | null
  total_price: number | null
  created_at: string
  product_name: string
}
type CheckoutState = {
  summary: MarketplaceCheckoutSummary | null
  recipients: AuthorizedPaymentRecipient[]
  loading: boolean
  error: string | null
}
type FreightReceiptState = {
  id: string
  status: string
  supplier_handover_confirmed_at: string | null
  driver_pickup_confirmed_at: string | null
  driver_delivery_confirmed_at: string | null
  buyer_receipt_confirmed_at: string | null
  driver_id: string | null
  origin_label: string | null
  destination_label: string | null
  origin_lat: number | null
  origin_lng: number | null
  destination_lat: number | null
  destination_lng: number | null
  evidence_submitted: boolean
  evidence: null | {
    recipient_name: string
    photo_url: string | null
    signature_url: string | null
    latitude: number
    longitude: number
    accuracy_m: number | null
    delivered_at: string
  }
}
type PaymentDraft = { intentId: string; recipientName: string; accountIdentifier: string; channel: string; accountHolder: string; instructions: string | null }

const money = (amount: number, currency = 'AOA') =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount)

const purchaseStatus = (status: string) => ({
  pending: 'A aguardar resposta do fornecedor',
  aguardando: 'A aguardar resposta do fornecedor',
  accepted: 'Aceite — pagamento pendente',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
  expired: 'Expirada',
  completed: 'Concluída',
  delivered: 'Entregue',
  processing: 'Em preparação',
  shipped: 'Em transporte',
}[status] || status)

type PurchaseGroup='pagamento_comunicado'|'aceites'|'a_aguardar_resposta'|'a_aguardar_proposta'|'recusadas'|'pagamento_confirmado'|'concluidas';
const purchaseGroup=(p:Pick<Purchase,'id'|'status'|'payment_status'>,proposals:FreightProposal[]):PurchaseGroup=>{
 const s=(p.status||'').toLowerCase(),pay=(p.payment_status||'').toLowerCase();
 if(pay==='processing')return'pagamento_comunicado';
 if(['rejected','cancelled','canceled','expired'].includes(s))return'recusadas';
 if(s==='completed'||s==='delivered')return'concluidas';
 if(pay==='paid')return'pagamento_confirmado';
 if(['pending','aguardando','awaiting','submitted'].includes(s))return'a_aguardar_resposta';
 if(s==='accepted')return proposals.some(x=>x.pre_order_id===p.id&&['selected','approved','legacy_assigned'].includes(x.status))?'aceites':'a_aguardar_proposta';
 return'a_aguardar_resposta';
};
const groupStyle:Record<PurchaseGroup,{label:string;card:string;badge:string}>={
 pagamento_comunicado:{label:'Pagamento comunicado',card:'border-[#D9CFBA] border-l-4 border-l-[#C28A2C] bg-[#FAF8F3]',badge:'border-[#E6D6B5] bg-[#F7F1E5] text-[#765018]'},
 aceites:{label:'Aceites',card:'border-[#08803C]/40 bg-[#E8F5EC]/50',badge:'border-[#08803C]/40 bg-[#E8F5EC] text-[#06582C]'},
 a_aguardar_resposta:{label:'A aguardar resposta',card:'border-[#D7E0D7] bg-background',badge:'border-[#D7E0D7] bg-background text-[#515A53]'},
 a_aguardar_proposta:{label:'A aguardar proposta',card:'border-[#D7E0D7] bg-background',badge:'border-[#D7E0D7] bg-background text-[#515A53]'},
 recusadas:{label:'Recusadas',card:'border-[#E5482F]/40 bg-[#FDE8E7]/50',badge:'border-[#E5482F]/40 bg-[#FDE8E7] text-[#A1241B]'},
 pagamento_confirmado:{label:'Pagamento confirmado',card:'border-[#08803C] bg-[#E8F5EC]/75',badge:'border-[#08803C] bg-[#E8F5EC] text-[#06582C]'},
 concluidas:{label:'Concluídas',card:'border-[#06582C] bg-[#E8F5EC]',badge:'border-[#06582C] bg-[#06582C] text-white'}
};

const logisticsStatusLabel = (receipt: FreightReceiptState | undefined) => {
  if (!receipt) return 'Transporte por definir';
  if (receipt.buyer_receipt_confirmed_at) return 'Recepção confirmada';
  if (receipt.driver_delivery_confirmed_at || receipt.status === 'delivered') return 'Entrega comunicada';
  if (receipt.driver_id && ['in_transit', 'in_progress'].includes(receipt.status)) return 'Em transporte';
  if (receipt.driver_id) return 'Motorista atribuído';
  return 'A aguardar recolha';
};

const paymentStatus = (status: string | null) => ({
  unpaid: 'Pagamento por iniciar',
  pending: 'Pagamento em validação',
  processing: 'Pagamento em validação',
  paid: 'Pago',
  failed: 'Pagamento não concluído',
  cancelled: 'Pagamento cancelado',
  expired: 'Tentativa expirada',
  refunded: 'Reembolsado',
}[status || 'unpaid'] || status || 'Não iniciado')

const checkoutReasonLabel = (reason: string | null | undefined) => ({
  WAITING_FREIGHT_QUOTE: 'A aguardar a proposta de transporte do motorista.',
  WAITING_FREIGHT_NEGOTIATION: 'O pagamento só será aberto depois de aprovares o preço do transporte proposto pelo motorista.',
  WAITING_PAYMENT_PROVIDER: 'A AgriLink ainda não configurou um meio de pagamento para esta compra.',
  WAITING_PAYMENT_RECIPIENT: 'A AgriLink ainda não configurou um beneficiário autorizado para transferência manual.',
  WAITING_FREIGHT: 'A aguardar confirmação do transporte.',
}[reason || ''] || reason || 'O checkout ainda não está pronto. Aguarda a confirmação das condições.')

export default function MyPurchases() {
  const { user, userProfile } = useAuth()
  const navigate = useNavigate()
  const { purchaseId } = useParams<{ purchaseId?: string }>()
  const purchaseHistoryPath = String(userProfile?.user_type ?? '').toLowerCase() === 'comprador' ? '/minhas-compras' : '/app'
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [checkout, setCheckout] = useState<Record<string, CheckoutState>>({})
  const [selectedRecipients, setSelectedRecipients] = useState<Record<string, string>>({})
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentDraft>>({})
  const [proofReferences, setProofReferences] = useState<Record<string, string>>({})
  const [proofNotes, setProofNotes] = useState<Record<string, string>>({})
  const [proofFiles,setProofFiles]=useState<Record<string,File|null>>({})
  const [proofRecords,setProofRecords]=useState<Record<string,MarketplacePaymentProofRecord>>({})
  const [editingProofId,setEditingProofId]=useState<string|null>(null)
  const [editReferences,setEditReferences]=useState<Record<string,string>>({})
  const [editNotes,setEditNotes]=useState<Record<string,string>>({})
  const [editFiles,setEditFiles]=useState<Record<string,File|null>>({})
  const [receiptStates, setReceiptStates] = useState<Record<string, FreightReceiptState>>({})
  const [freightProposals, setFreightProposals] = useState<FreightProposal[]>([])
  const [freightProposalError, setFreightProposalError] = useState<string | null>(null)
  const [confirmedPaymentReceiptIds, setConfirmedPaymentReceiptIds] = useState<string[]>([])
  const [paymentReceiptEligibilityError, setPaymentReceiptEligibilityError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [activeTab,setActiveTab]=useState<PurchaseGroup>('a_aguardar_resposta')
  const [openPurchaseId, setOpenPurchaseId] = useState<string | null>(purchaseId ?? null)

  const loadPurchases = useCallback(async (quiet = false) => {
    if (!user?.id) {
      setPurchases([])
      setConfirmedPaymentReceiptIds([])
      setLoading(false)
      return
    }
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setLoadError(null)
    try {
      let purchasesQuery = (supabase as any)
        .from('pre_orders')
        .select('id,product_id,cart_order_id,requested_delivery_date,quantity,product_unit_snapshot,location,status,payment_status,total_price,created_at')
        .eq('user_id', user.id)
        .is('deleted_at', null)
      if (purchaseId) purchasesQuery = purchasesQuery.eq('id', purchaseId)
      const { data, error } = await purchasesQuery.order('created_at', { ascending: false })
      if (error) throw error

      const rows = (data ?? []) as Purchase[]
      try{const proofRows=await fetchMyMarketplacePaymentProofs(rows.map(r=>r.id));setProofRecords(Object.fromEntries(proofRows.map(x=>[x.pre_order_id,x])))}catch(e){setProofRecords({});console.error('Falha ao carregar comprovativos',e)}
      try {
        const proposals = await fetchMyFreightProposals();
        setFreightProposals(proposals.filter((proposal) => rows.some((row) => row.id === proposal.pre_order_id)));
        setFreightProposalError(null);
      } catch (proposalError) {
        setFreightProposals([]);
        setFreightProposalError(proposalError instanceof Error ? proposalError.message : 'Não foi possível consultar as propostas de transporte.');
      }
      try {
        setConfirmedPaymentReceiptIds(await fetchConfirmedPaymentReceiptIds())
        setPaymentReceiptEligibilityError(null)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Não foi possível verificar a reconciliação bancária.'
        setConfirmedPaymentReceiptIds([])
        setPaymentReceiptEligibilityError(message)
        toast({
          title: 'Não foi possível verificar a disponibilidade dos comprovativos',
          description: message,
          variant: 'destructive',
        })
      }
      const purchaseIds = rows.map((row) => row.id)
      if (purchaseIds.length) {
        const { data: freightLoads, error: freightError } = await supabase
          .from('freight_loads')
          .select('id,pre_order_id,status,supplier_handover_confirmed_at,driver_pickup_confirmed_at,driver_delivery_confirmed_at,buyer_receipt_confirmed_at,driver_id,origin_label,destination_label,origin_lat,origin_lng,destination_lat,destination_lng')
          .in('pre_order_id', purchaseIds)
          .order('created_at', { ascending: false })
        if (freightError) throw freightError

        const loadRows = freightLoads ?? []
        const loadIds = loadRows.map((load) => load.id)
        let evidenceByLoad = new Map<string, FreightReceiptState['evidence']>()
        if (loadIds.length) {
          const { data: evidenceRows, error: evidenceError } = await supabase
            .from('freight_delivery_evidence')
            .select('freight_load_id,recipient_name,photo_path,signature_path,latitude,longitude,accuracy_m,delivered_at')
            .in('freight_load_id', loadIds)
          if (evidenceError) throw evidenceError

          const evidencePaths = (evidenceRows ?? []).flatMap((row) => [row.photo_path, row.signature_path])
          const signedUrlByPath = new Map<string, string>()
          if (evidencePaths.length) {
            const { data: signedFiles } = await supabase.storage
              .from('freight-delivery-evidence')
              .createSignedUrls(evidencePaths, 60 * 60)
            for (const file of signedFiles ?? []) {
              if (file.path && file.signedUrl) signedUrlByPath.set(file.path, file.signedUrl)
            }
          }

          evidenceByLoad = new Map((evidenceRows ?? []).map((row) => [row.freight_load_id, {
            recipient_name: row.recipient_name,
            photo_url: signedUrlByPath.get(row.photo_path) ?? null,
            signature_url: signedUrlByPath.get(row.signature_path) ?? null,
            latitude: Number(row.latitude),
            longitude: Number(row.longitude),
            accuracy_m: row.accuracy_m == null ? null : Number(row.accuracy_m),
            delivered_at: row.delivered_at,
          }]))
        }
        setReceiptStates(Object.fromEntries(loadRows.map((load) => [
          load.pre_order_id,
          {
            id: load.id,
            status: load.status,
            supplier_handover_confirmed_at: load.supplier_handover_confirmed_at,
            driver_pickup_confirmed_at: load.driver_pickup_confirmed_at,
            driver_delivery_confirmed_at: load.driver_delivery_confirmed_at,
            buyer_receipt_confirmed_at: load.buyer_receipt_confirmed_at,
            driver_id: load.driver_id,
            origin_label: load.origin_label,
            destination_label: load.destination_label,
            origin_lat: load.origin_lat == null ? null : Number(load.origin_lat),
            origin_lng: load.origin_lng == null ? null : Number(load.origin_lng),
            destination_lat: load.destination_lat == null ? null : Number(load.destination_lat),
            destination_lng: load.destination_lng == null ? null : Number(load.destination_lng),
            evidence_submitted: evidenceByLoad.has(load.id),
            evidence: evidenceByLoad.get(load.id) ?? null,
          },
        ])))
      } else {
        setReceiptStates({})
      }
      const productIds: string[] = [...new Set<string>(rows.map((row) => String(row.product_id)).filter(Boolean))]
      let productNames: Record<string, string> = {}
      if (productIds.length) {
        const { data: products, error: productsError } = await supabase
          .from('products')
          .select('id,product_type')
          .in('id', productIds)
        if (productsError) throw productsError
        productNames = Object.fromEntries((products ?? []).map((product) => [product.id, product.product_type || 'Produto']))
      }
      setPurchases(rows.map((row) => ({ ...row, product_name: productNames[row.product_id] || 'Produto' })) as Purchase[])
      // Conversion tracking is best-effort; the RPC requires a matching recent share visit/click.
      for (const row of rows) {
        if (row.payment_status === 'paid' && row.status === 'accepted') {
          void trackProductShareEvent(String(row.product_id), 'conversion', String(row.id))
        }
      }
    } catch (error: any) {
      const message = 'Não foi possível consultar o histórico de compras. Verifique a ligação e tente novamente.'
      setLoadError(message)
      toast({ title: 'Não foi possível carregar as compras', description: message, variant: 'destructive' })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [purchaseId, user?.id])

  useEffect(() => { void loadPurchases() }, [loadPurchases])

  useEffect(() => {
    setOpenPurchaseId(purchaseId ?? null);
    if (purchaseId) {
      const linkedPurchase = purchases.find((purchase) => purchase.id === purchaseId);
      if (linkedPurchase) setActiveTab(purchaseGroup(linkedPurchase,freightProposals));
    }
  }, [purchaseId, purchases, freightProposals])

  useEffect(() => {
    if (!user?.id) return
    const channel = supabase.channel(`buyer-freight-receipts-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads', filter: `buyer_id=eq.${user.id}` }, () => void loadPurchases(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_load_proposals', filter: `buyer_id=eq.${user.id}` }, () => void loadPurchases(true))
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [user?.id, loadPurchases])

  useEffect(() => {
    let refreshTimer: number | undefined
    const refreshOnReturn = () => {
      if (document.visibilityState === 'hidden') return
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => void loadPurchases(true), 250)
    }

    window.addEventListener('focus', refreshOnReturn)
    document.addEventListener('visibilitychange', refreshOnReturn)
    return () => {
      window.clearTimeout(refreshTimer)
      window.removeEventListener('focus', refreshOnReturn)
      document.removeEventListener('visibilitychange', refreshOnReturn)
    }
  }, [loadPurchases])

  const chooseFreightProposal = async (purchaseId: string, proposalId: string) => {
    if (busyId) return;
    setBusyId(purchaseId);
    try {
      await selectFreightProposal(proposalId);
      toast({ title: 'Proposta seleccionada', description: 'O fornecedor foi notificado. O motorista só será atribuído depois da aprovação do fornecedor.' });
      await loadPurchases(true);
    } catch (error) {
      toast({ title: 'Não foi possível seleccionar a proposta', description: error instanceof Error ? error.message : 'A selecção não foi confirmada pelo servidor.', variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const openPaymentOptions = async (purchase: Purchase) => {
    setCheckout((current) => ({ ...current, [purchase.id]: { summary: null, recipients: [], loading: true, error: null } }))
    try {
      const [summary, recipients] = await Promise.all([
        getMarketplaceCheckoutSummary(purchase.id),
        getMarketplacePaymentRecipients(purchase.id),
      ])
      setCheckout((current) => ({
        ...current,
        [purchase.id]: {
          summary,
          recipients: recipients ?? [],
          loading: false,
          error: null,
        },
      }))
      if (!summary?.payment_ready) {
        toast({
          title: 'Pagamento ainda não disponível',
          description: checkoutReasonLabel(summary?.reason),
        })
      }
    } catch (error: any) {
      setCheckout((current) => ({ ...current, [purchase.id]: { summary: null, recipients: [], loading: false, error: error?.message || 'Não foi possível consultar o pagamento.' } }))
      toast({ title: 'Pagamento indisponível', description: error?.message || 'Não foi possível consultar as opções de pagamento.', variant: 'destructive' })
    }
  }

  const createPayment = async (purchase: Purchase) => {
    const state = checkout[purchase.id]
    const recipientId = selectedRecipients[purchase.id]
    if (!recipientId || !state?.summary?.payment_ready) return
    setBusyId(purchase.id)
    try {
      const intent = await createAuthorizedRecipientPaymentIntent(purchase.id, recipientId)
      const recipient = state.recipients.find((item) => item.id === recipientId)
      setPaymentDrafts((current) => ({
        ...current,
        [purchase.id]: {
          intentId: intent.intent_id,
          recipientName: intent.recipient_name,
          accountIdentifier: intent.account_identifier,
          channel: recipient?.channel || 'Canal autorizado',
          accountHolder: recipient?.account_holder || intent.recipient_name,
          instructions: recipient?.instructions || null,
        },
      }))
      toast({ title: 'Instruções de pagamento preparadas', description: 'Usa os dados apresentados e comunica a transferência quando terminares.' })
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível preparar o pagamento', description: error?.message || 'Verifica se a compra continua elegível.', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const submitProof = async (purchaseId: string) => {
    const draft = paymentDrafts[purchaseId]
    const reference = proofReferences[purchaseId]?.trim()
    if (!draft || !reference) {
      toast({ title: 'Falta a referência', description: 'Introduz a referência real da transferência para comunicar o pagamento.', variant: 'destructive' })
      return
    }
    setBusyId(purchaseId)
    try {
      const file=proofFiles[purchaseId];if(!file)throw new Error('Anexa o comprovativo (PDF ou imagem até 3 MB).');
      await submitAuthorizedRecipientPaymentProofWithFile(draft.intentId,reference,proofNotes[purchaseId]?.trim()||undefined,file)
      toast({ title: 'Pagamento comunicado', description: 'A operação foi enviada para validação. O estado será actualizado após confirmação.' })
      setPaymentDrafts((current) => {
        const next = { ...current }
        delete next[purchaseId]
        return next
      })
      setProofFiles(c=>({...c,[purchaseId]:null}))
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível comunicar o pagamento', description: error?.message || 'Confirma a referência e tenta novamente.', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const editPaymentProof=async(id:string)=>{
    const proof=proofRecords[id],reference=editReferences[id]?.trim();if(!proof||!reference)return;
    setBusyId(id);try{await replaceAuthorizedRecipientPaymentProof({intentId:proof.payment_intent_id,reference,note:editNotes[id]?.trim()||undefined,file:editFiles[id]??null,previousPath:proof.proof_path});toast({title:'Comprovativo actualizado',description:'A alteração não reiniciou o prazo original de 10 minutos.'});setEditingProofId(null);await loadPurchases(true)}
    catch(e){toast({title:'Não foi possível editar',description:e instanceof Error?e.message:'A janela pode ter terminado ou a revisão já começou.',variant:'destructive'})}finally{setBusyId(null)}
  };

  const confirmReceipt = async (purchaseId: string, freightLoadId: string) => {
    setBusyId(purchaseId)
    try {
      await confirmFreightReceipt(freightLoadId)
      toast({ title: 'Recepção confirmada', description: 'A entrega ficou concluída e a libertação do pagamento pode seguir o seu fluxo.' })
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível confirmar a recepção', description: error?.message || 'Confirma que o produto foi entregue antes de tentar novamente.', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const downloadPaymentReceipt = async (purchaseId: string) => {
    setBusyId(purchaseId)
    try {
      await downloadConfirmedPaymentReceipt(purchaseId)
    } catch (error) {
      toast({
        title: 'Comprovativo ainda indisponível',
        description: error instanceof Error ? error.message : 'Só é emitido após confirmação e reconciliação bancária.',
        variant: 'destructive',
      })
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <main role="status" className="min-h-screen p-6 text-sm text-muted-foreground" style={{ background: T.canvas, fontFamily: FONT }}>A carregar as tuas compras…</main>

  return (
    <main className="min-h-screen space-y-6 p-4 md:p-6" style={{ background: T.canvas, fontFamily: FONT }}>
      <div className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/app')} className="mb-2 -ml-2 min-h-11">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar ao início
          </Button>
          <p className="text-sm font-semibold text-muted-foreground">AgriLink · Área do comprador</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{purchaseId ? 'Finalizar compra' : 'As minhas compras'}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{purchaseId ? 'Acompanha esta compra individual. O pagamento só fica disponível após a confirmação do fornecedor e das condições de entrega.' : 'Consulta cada pré-compra individual, acompanha a confirmação do fornecedor e vê as instruções de pagamento autorizadas.'}</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => void loadPurchases(true)} disabled={refreshing}>
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Actualizar
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="flex items-center gap-3 p-4"><ShoppingBag className="h-5 w-5 text-muted-foreground" /><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.length}</p><p className="text-sm text-muted-foreground">Compras no histórico</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><Clock3 className="h-5 w-5 text-muted-foreground" /><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.filter((p) => p.status === 'accepted' && p.payment_status !== 'paid').length}</p><p className="text-sm text-muted-foreground">A aguardar pagamento</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><CheckCircle2 className="h-5 w-5 text-muted-foreground" /><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.filter((p) => p.payment_status === 'paid' || p.status === 'completed').length}</p><p className="text-sm text-muted-foreground">Pagas ou concluídas</p></div></CardContent></Card>
      </div>

      {loadError ? (
        <Card role="alert"><CardContent className="flex flex-col items-center py-10 text-center">
          <AlertCircle className="mb-3 h-9 w-9 text-destructive" />
          <h2 className="font-semibold">Não foi possível carregar as compras</h2>
          <p className="mt-2 max-w-md break-words text-sm text-muted-foreground">{loadError}</p>
          <Button className="mt-4 min-h-11" variant="outline" onClick={() => void loadPurchases(true)} disabled={refreshing}>{refreshing ? 'A actualizar…' : 'Tentar novamente'}</Button>
        </CardContent></Card>
      ) : purchases.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center py-12 text-center"><ShoppingBag className="mb-3 h-10 w-10 text-muted-foreground" /><h2 className="font-semibold">{purchaseId ? 'Compra não encontrada' : 'Ainda não tens compras'}</h2><p className="mt-2 max-w-md text-sm text-muted-foreground">{purchaseId ? 'Esta compra não existe, não pertence à tua conta ou já não está disponível.' : 'Quando enviares um pedido individual no marketplace, ele aparecerá aqui para acompanhares a resposta do fornecedor e o pagamento.'}</p><Button className="mt-4 min-h-11" onClick={() => navigate(purchaseId ? purchaseHistoryPath : '/app')}>{purchaseId ? (purchaseHistoryPath === '/minhas-compras' ? 'Voltar às minhas compras' : 'Voltar ao marketplace') : 'Explorar marketplace'}</Button></CardContent></Card>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/30 p-1 sm:grid-cols-3 lg:grid-cols-4" role="tablist" aria-label="Filtrar compras">
            {([
              {id:'pagamento_comunicado',label:'Pagamento comunicado'},{id:'aceites',label:'Aceites'},
              {id:'a_aguardar_resposta',label:'A aguardar resposta'},{id:'a_aguardar_proposta',label:'A aguardar proposta'},
              {id:'recusadas',label:'Recusadas'},{id:'pagamento_confirmado',label:'Pagamento confirmado'},{id:'concluidas',label:'Concluídas'}
            ] as const).map((tab) => {
              const count=purchases.filter(p=>purchaseGroup(p,freightProposals)===tab.id).length;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-11 min-w-0 rounded-lg px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:bg-background/70'}`}
                >
                  <span className="block truncate">{tab.label}</span>
                  <span className="text-xs tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
          {purchases.filter((purchase) => purchaseGroup(purchase,freightProposals) === activeTab).length === 0 ? (
            <Card><CardContent className="py-10 text-center">
              <ShoppingBag className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="font-medium">Não existem compras nesta secção</p>
              <p className="mt-1 text-sm text-muted-foreground">As compras serão organizadas aqui automaticamente quando o estado comercial for actualizado.</p>
            </CardContent></Card>
          ) : (
          <div className="space-y-4">
          {purchases.filter((purchase) => purchaseGroup(purchase,freightProposals) === activeTab).map((purchase) => {
            const state = checkout[purchase.id]
            const draft = paymentDrafts[purchase.id]
            const receipt = receiptStates[purchase.id]
            const proof=proofRecords[purchase.id],group=purchaseGroup(purchase,freightProposals),style=groupStyle[group]
            const submittedAt=proof?.submitted_at?new Date(proof.submitted_at):null
            const editDeadline=submittedAt?submittedAt.getTime()+600000:0
            const canEditProof=Boolean(proof?.proof_path&&proof.status==='processing'&&!proof.review_started_at&&submittedAt&&Date.now()<editDeadline)
            const canStartPayment = purchase.status === 'accepted' && ['unpaid', 'failed', null].includes(purchase.payment_status)
            return (
              <Dialog key={purchase.id} open={openPurchaseId === purchase.id} onOpenChange={(open) => {
                setOpenPurchaseId(open ? purchase.id : null);
                if (!open && purchaseId) navigate(purchaseHistoryPath, { replace: true });
              }}>
              <Card className={`min-w-0 overflow-hidden border-l-4 ${style.card}`}>
                <CardHeader className="min-w-0 pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1"><CardTitle className="break-words text-base">{purchase.product_name}</CardTitle><p className="mt-1 text-sm text-muted-foreground">Compra #{purchase.id.slice(0, 8)} · {new Date(purchase.created_at).toLocaleDateString('pt-AO')}</p>{purchase.cart_order_id && <p className="mt-1 text-sm font-medium text-primary">Encomenda agrupada #{purchase.cart_order_id.slice(0, 8)}</p>}{purchase.requested_delivery_date && <p className="mt-1 text-sm text-muted-foreground">Entrega solicitada: {new Date(`${purchase.requested_delivery_date}T12:00:00`).toLocaleDateString('pt-AO')}</p>}</div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2"> <Badge className={`text-sm ${style.badge}`} variant="outline">{style.label}</Badge><Badge className="text-sm" variant={purchase.payment_status === 'paid' ? 'default' : 'secondary'}>{paymentStatus(purchase.payment_status)}</Badge><Badge variant="outline">{logisticsStatusLabel(receipt)}</Badge><DialogTrigger asChild><Button variant="outline" size="sm" className="min-h-11">Ver detalhes</Button></DialogTrigger></div>
                  </div>
                </CardHeader>
              </Card>
              <DialogContent className="max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-4xl overflow-y-auto overscroll-contain p-4 sm:p-6">
                <DialogHeader className="pr-8 text-left">
                  <DialogTitle className="break-words">{purchase.product_name}</DialogTitle>
                  <DialogDescription>Compra #{purchase.id.slice(0, 8)} · {new Date(purchase.created_at).toLocaleDateString('pt-AO')} · Acompanhamento comercial, financeiro e logístico.</DialogDescription>
                </DialogHeader>
                <div className="min-w-0 space-y-4">
                  <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
                    <div><p className="text-sm text-muted-foreground">Quantidade</p><p className="font-semibold">{Number(purchase.quantity).toLocaleString('pt-AO')} {purchase.product_unit_snapshot || 'unidade não registada'}</p></div>
                    <div><p className="text-sm text-muted-foreground">Total registado</p><p className="font-semibold">{money(Number(purchase.total_price || 0))}</p></div>
                    <div><p className="text-sm text-muted-foreground">Local de entrega</p><p className="flex items-center gap-1 font-medium"><MapPin className="h-4 w-4 shrink-0" />{purchase.location || 'A combinar'}</p></div>
                  </div>

                  {freightProposals.some((proposal) => proposal.pre_order_id === purchase.id) && (
                    <section className="space-y-3 rounded-lg border p-4" aria-label="Propostas de transporte">
                      <div>
                        <p className="font-semibold">Propostas de transporte</p>
                        <p className="text-sm text-muted-foreground">Compara os preços e selecciona uma proposta. A selecção não atribui automaticamente o motorista: o fornecedor ainda tem de aprovar.</p>
                      </div>
                      {freightProposals.filter((proposal) => proposal.pre_order_id === purchase.id).map((proposal) => (
                        <div key={proposal.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                          <div className="min-w-0">
                            <p className="break-words font-medium">{proposal.driver_display_name} · {proposal.vehicle_display_name}</p>
                            <p className="text-sm text-muted-foreground">{proposal.origin_label} → {proposal.destination_label}</p>
                            <p className="text-sm text-muted-foreground">{Number(proposal.route_distance_km).toLocaleString('pt-AO')} km · {Number(proposal.route_duration_minutes).toLocaleString('pt-AO')} min · Revisão {proposal.revision}</p>
                            <p className="font-semibold">{money(Number(proposal.price), proposal.currency === 'Kz' ? 'AOA' : proposal.currency)}</p>
                            <Badge variant={proposal.status === 'selected' ? 'default' : proposal.status === 'approved' ? 'default' : 'outline'}>{({ pending: 'Disponível', selected: 'A aguardar aprovação do fornecedor', approved: 'Aprovada e atribuída', rejected: 'Recusada pelo fornecedor', superseded: 'Substituída', withdrawn: 'Retirada', legacy_assigned: 'Atribuição anterior' } as Record<string, string>)[proposal.status] || proposal.status}</Badge>
                          </div>
                          {proposal.status === 'pending' && purchase.status === 'accepted' && purchase.payment_status !== 'paid' && (
                            <Button className="min-h-11" onClick={() => void chooseFreightProposal(purchase.id, proposal.id)} disabled={busyId === purchase.id}>
                              {busyId === purchase.id ? 'A seleccionar…' : 'Seleccionar proposta'}
                            </Button>
                          )}
                        </div>
                      ))}
                    </section>
                  )}
                  {freightProposalError && purchase.status === 'accepted' && (
                    <p role="status" className="rounded-md border border-amber-300 p-3 text-sm text-muted-foreground">A consulta de propostas de transporte está temporariamente indisponível. Não selecciones um motorista fora da plataforma. Actualiza a página ou tenta novamente mais tarde.</p>
                  )}

                  {canStartPayment && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/20">
                      <div className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">Próximo passo: confirmar o pagamento</p><p className="mt-1 text-sm text-muted-foreground">As instruções P2P são mostradas apenas quando existe um destinatário institucional AgriLink verificado e o checkout confirma que esta compra está pronta.</p></div></div>
                      <Button className="mt-3 min-h-11" onClick={() => void openPaymentOptions(purchase)} disabled={state?.loading || busyId === purchase.id}><CreditCard className="mr-2 h-4 w-4" />{state?.loading ? 'A consultar…' : 'Consultar opções de pagamento'}</Button>
                      {state?.error && <p className="mt-2 text-sm text-destructive">{state.error}</p>}
                      {state?.summary && (
                        <div className="mt-4 min-w-0 space-y-3">
                          <div className="grid gap-2 sm:grid-cols-3">
                            <div className="rounded-md border bg-background p-3"><p className="text-sm text-muted-foreground">Produtos</p><p className="font-semibold">{money(Number(state.summary.product_total || 0), state.summary.currency || 'AOA')}</p></div>
                            <div className="rounded-md border bg-background p-3"><p className="text-sm text-muted-foreground">Transporte</p><p className="font-semibold">{money(Number(state.summary.freight_total || 0), state.summary.currency || 'AOA')}</p></div>
                            <div className="rounded-md border bg-background p-3"><p className="text-sm text-muted-foreground">Total do checkout</p><p className="font-semibold">{money(Number(state.summary.total || 0), state.summary.currency || 'AOA')}</p></div>
                          </div>
                          {!state.summary.payment_ready && <p className="rounded-md border p-3 text-sm text-muted-foreground">{checkoutReasonLabel(state.summary.reason)}</p>}
                          {state.summary.payment_ready && (
                            <div className="space-y-2 rounded-md border bg-background p-3">
                              <div>
                                <p className="font-semibold">Pagamento único P2P AgriLink</p>
                                <p className="mt-1 text-sm text-muted-foreground">O comprador faz uma única transferência para o destinatário institucional AgriLink. A plataforma calcula as parcelas do fornecedor, do motorista e da comissão AgriLink. Não faças pagamentos separados.</p>
                              </div>
                            </div>
                          )}
                          {state.summary.payment_ready && state.recipients.length === 0 && <p className="rounded-md border p-3 text-sm text-muted-foreground">Não há beneficiário activo para transferência manual. Não transfiras dinheiro para dados recebidos fora da AgriLink.</p>}
                          {state.summary.payment_ready && state.recipients.length > 0 && (
                            <div className="min-w-0 space-y-3 rounded-md border bg-background p-3">
                              <Label>Escolhe o método e destinatário autorizado</Label>
                              <select className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={selectedRecipients[purchase.id] || ''} onChange={(event) => setSelectedRecipients((current) => ({ ...current, [purchase.id]: event.target.value }))}>
                                <option value="">Seleccionar opção</option>
                                {state.recipients.map((recipient) => <option key={recipient.id} value={recipient.id}>{recipient.display_name} · {recipient.channel.replace(/_/g, ' ')}</option>)}
                                {[
                                  { channel: 'bank_transfer', label: 'Transferência bancária' },
                                  { channel: 'multicaixa_express', label: 'Multicaixa Express' },
                                  { channel: 'unitel_money', label: 'Unitel Money' },
                                  { channel: 'afrimoney', label: 'Afrimoney' },
                                  { channel: 'paypay', label: 'PayPay' },
                                  { channel: 'p2p', label: 'Agente P2P' },
                                ].filter((method) => !state.recipients.some((recipient) => recipient.channel === method.channel))
                                  .map((method) => (
                                    <option key={`unavailable-${method.channel}`} value={`unavailable:${method.channel}`} disabled>
                                      {method.label} — indisponível (aguarda configuração e validação)
                                    </option>
                                  ))}
                              </select>
                              <Button className="min-h-11" onClick={() => void createPayment(purchase)} disabled={!selectedRecipients[purchase.id] || busyId === purchase.id || Boolean(paymentDrafts[purchase.id])}>{busyId === purchase.id ? 'A preparar…' : paymentDrafts[purchase.id] ? 'Instruções já geradas' : 'Gerar instruções seguras'}</Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {draft && (
                    <div className="min-w-0 space-y-3 rounded-lg border p-4">
                      <div><p className="font-semibold">Instruções de pagamento</p><p className="text-sm text-muted-foreground">Método: {draft.channel.replace(/_/g, ' ')}</p><p className="mt-1 text-sm">Destinatário: <strong>{draft.recipientName}</strong></p><p className="text-sm">Titular: <strong>{draft.accountHolder}</strong></p><p className="mt-1 break-all font-mono text-sm">{draft.accountIdentifier}</p>{draft.instructions && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{draft.instructions}</p>}</div>
                      <p className="text-sm text-muted-foreground">Confirma o nome e os dados no canal de pagamento escolhido. Depois da transferência, regista a referência abaixo. A compra só será marcada como paga após validação.</p>
                      <div><Label>Referência real da transferência</Label><Input className="min-h-11" value={proofReferences[purchase.id] || ''} onChange={(event) => setProofReferences((current) => ({ ...current, [purchase.id]: event.target.value }))} placeholder="Referência / comprovativo da operação" /></div>
                      <div><Label>Nota opcional</Label><Textarea value={proofNotes[purchase.id] || ''} onChange={(event) => setProofNotes((current) => ({ ...current, [purchase.id]: event.target.value }))} placeholder="Informação adicional para a validação" rows={2} /></div>
                      <div className="space-y-1"><Label htmlFor={`proof-${purchase.id}`}>Comprovativo (obrigatório)</Label><Input id={`proof-${purchase.id}`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="min-h-11" onChange={e=>setProofFiles(c=>({...c,[purchase.id]:e.target.files?.[0]??null}))}/><p className="text-xs text-muted-foreground">PDF, JPG, PNG ou WebP · máximo 3 MB.</p></div>
                      <Button className="min-h-11" onClick={() => void submitProof(purchase.id)} disabled={!proofReferences[purchase.id]?.trim()||!proofFiles[purchase.id]||busyId===purchase.id}>{busyId===purchase.id?'A enviar…':'Comunicar pagamento'}</Button>
                    </div>
                  )}

                  {purchase.status === 'accepted' && purchase.payment_status === 'pending' && !draft && <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" />Existe um pagamento pendente de confirmação. Não inicies outra transferência; consulta o estado novamente mais tarde ou contacta o suporte AgriLink.</p>}
                  {purchase.status==='accepted'&&purchase.payment_status==='processing'&&!draft&&<section aria-live="polite" className="space-y-3 rounded-xl border border-[#D9CFBA] border-l-4 border-l-[#C28A2C] bg-[#FAF8F3] p-4 sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1E8D6] text-[#765018]"><Clock3 className="h-4 w-4"/></span>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-[#493719]">Aguardando confirmação do crédito na conta AgriLink</p>
                        <p className="text-sm leading-6 text-[#625744]">A AgriLink está a aguardar que a transferência se reflicta na conta de destino. Assim que o crédito for confirmado no canal bancário oficial, daremos seguimento à sua transacção.</p>
                        <p className="text-xs leading-5 text-[#765018]">Não precisa de efectuar outro pagamento. O comprovativo enviado serve apenas para apoiar a verificação; não confirma, por si só, a entrada do dinheiro.</p>
                      </div>
                    </div>
                    {proof?.proof_path&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6D6B5] bg-white/70 p-3"><span className="text-sm text-[#625744]">Comprovativo recebido · {submittedAt?.toLocaleString('pt-AO')}</span><Button size="sm" variant="outline" onClick={async()=>{try{window.open(await createMarketplacePaymentProofLink(proof.proof_path!), '_blank','noopener,noreferrer')}catch(e){toast({title:'Comprovativo indisponível',description:e instanceof Error?e.message:'Falha ao abrir ficheiro.',variant:'destructive'})}}}>Ver comprovativo</Button></div>}
                    {canEditProof&&<div className="space-y-2"><p className="text-xs text-[#765018]">Podes corrigir os dados até {new Date(editDeadline).toLocaleTimeString('pt-AO')} (10 minutos após a comunicação).</p>
                      {editingProofId===purchase.id?<div className="space-y-2 rounded-lg border border-[#E6D6B5] bg-white p-3">
                        <div><Label>Referência</Label><Input value={editReferences[purchase.id]??proof.transfer_reference??''} onChange={e=>setEditReferences(c=>({...c,[purchase.id]:e.target.value}))} maxLength={255}/></div>
                        <div><Label>Nota</Label><Textarea rows={2} value={editNotes[purchase.id]??proof.note??''} onChange={e=>setEditNotes(c=>({...c,[purchase.id]:e.target.value}))} maxLength={500}/></div>
                        <div><Label>Substituir ficheiro (opcional)</Label><Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setEditFiles(c=>({...c,[purchase.id]:e.target.files?.[0]??null}))}/><p className="text-xs text-muted-foreground">PDF, JPG, PNG ou WebP até 3 MB.</p></div>
                        <div className="flex flex-wrap gap-2"><Button onClick={()=>void editPaymentProof(purchase.id)} disabled={!(editReferences[purchase.id]??proof.transfer_reference)?.trim()||busyId===purchase.id}>Guardar alterações</Button><Button variant="outline" onClick={()=>setEditingProofId(null)}>Cancelar</Button></div>
                      </div>:<Button variant="outline" onClick={()=>{setEditReferences(c=>({...c,[purchase.id]:proof.transfer_reference??''}));setEditNotes(c=>({...c,[purchase.id]:proof.note??''}));setEditingProofId(purchase.id)}}>Editar comprovativo e dados</Button>}
                    </div>}
                    {!canEditProof&&<p className="text-xs text-muted-foreground">O prazo de edição terminou ou a revisão financeira já começou. O comprovativo original permanece disponível.</p>}
                  </section>}
                  {purchase.status !== 'accepted' && purchase.payment_status !== 'paid' && (
                    <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" />{purchase.status === 'pending' || purchase.status === 'aguardando' ? 'O fornecedor ainda não aceitou a pré-compra. Não é necessário pagar nesta fase.' : 'Consulta o estado acima. Não efectues pagamentos adicionais sem instruções oficiais na plataforma.'}</p>
                  )}
                  {purchase.payment_status === 'paid' && (
                    <div className="space-y-2 rounded-md border border-emerald-200 p-3">
                      <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4" />Pagamento confirmado pela AgriLink.</p>
                      {confirmedPaymentReceiptIds.includes(purchase.id) ? (
                        <>
                          <p className="text-sm text-muted-foreground">Crédito bancário reconciliado. O comprovativo AgriLink está disponível; a conta de destino aparece mascarada.</p>
                          <Button variant="outline" size="sm" className="min-h-11" onClick={() => void downloadPaymentReceipt(purchase.id)} disabled={busyId === purchase.id}>
                            <FileText className="mr-2 h-4 w-4" />{busyId === purchase.id ? 'A gerar…' : 'Descarregar comprovativo confirmado'}
                          </Button>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          {paymentReceiptEligibilityError
                            ? 'A disponibilidade do comprovativo não pôde ser verificada. Não considere o pagamento reconciliado com base nesta mensagem.'
                            : 'O comprovativo de recepção AgriLink só é disponibilizado para pagamentos em destinatário autorizado após a reconciliação bancária.'}
                        </p>
                      )}
                    </div>
                  )}
                  {purchase.payment_status === 'paid' && receipt && receipt.driver_id && (
                    <BuyerFreightTracking load={receipt} />
                  )}
                  {purchase.payment_status === 'paid' && receipt && (
                    receipt.buyer_receipt_confirmed_at ? (
                      <p className="flex items-center gap-2 rounded-md border border-emerald-200 p-3 text-sm">
                        <CheckCircle2 className="h-4 w-4" />
                        Recepção confirmada. A entrega está concluída.
                      </p>
                    ) : receipt.status === 'delivered' && receipt.evidence_submitted && receipt.driver_delivery_confirmed_at ? (
                      <div className="rounded-lg border p-4">
                        <p className="font-semibold">Confirmar recepção do produto</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          O motorista informou a entrega. Revê a prova abaixo e confirma apenas depois de receberes os produtos.
                        </p>
                        {receipt.evidence && (
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-muted-foreground">Fotografia da entrega</p>
                              {receipt.evidence.photo_url ? <a href={receipt.evidence.photo_url} target="_blank" rel="noreferrer"><img src={receipt.evidence.photo_url} alt="Fotografia dos produtos entregues" className="h-36 w-full rounded-md border object-cover" /></a> : <p className="rounded-md border p-3 text-xs text-muted-foreground">Imagem temporariamente indisponível. Actualiza para gerar um novo acesso.</p>}
                            </div>
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-muted-foreground">Assinatura do destinatário</p>
                              {receipt.evidence.signature_url ? <a href={receipt.evidence.signature_url} target="_blank" rel="noreferrer"><img src={receipt.evidence.signature_url} alt="Assinatura do destinatário" className="h-36 w-full rounded-md border object-contain" /></a> : <p className="rounded-md border p-3 text-xs text-muted-foreground">Imagem temporariamente indisponível. Actualiza para gerar um novo acesso.</p>}
                            </div>
                            <div className="text-xs text-muted-foreground sm:col-span-2">
                              Destinatário: <strong>{receipt.evidence.recipient_name}</strong> · GPS: {receipt.evidence.latitude.toFixed(5)}, {receipt.evidence.longitude.toFixed(5)} · Registado: {new Date(receipt.evidence.delivered_at).toLocaleString('pt-AO')}
                            </div>
                          </div>
                        )}
                        <Button
                          className="mt-3 min-h-11"
                          onClick={() => void confirmReceipt(purchase.id, receipt.id)}
                          disabled={busyId === purchase.id}
                        >
                          {busyId === purchase.id ? 'A confirmar…' : 'Confirmar que recebi'}
                        </Button>
                      </div>
                    ) : (
                      <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground">
                        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
                        {receipt.status === 'in_transit'
                          ? 'A entrega está em transporte. A recepção será confirmada depois da prova do motorista.'
                          : 'A entrega ainda não foi comprovada pelo motorista.'}
                      </p>
                    )
                  )}
                  {purchase.payment_status === 'paid' && receipt?.buyer_receipt_confirmed_at && receipt.driver_id && <PurchaseReviewPanel preOrderId={purchase.id} driverId={receipt.driver_id} />}
                  {openPurchaseId === purchase.id && <PurchaseP2PDisputePanel preOrderId={purchase.id} />}
                  {openPurchaseId === purchase.id && <PurchaseConversationLinks preOrderId={purchase.id} />}
                </div>
              </DialogContent>
              </Dialog>
            )
          })}
          </div>
            )}
        </div>
      )}
      </div>
    </main>
  )
}
