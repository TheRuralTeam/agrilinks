import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ShoppingBag, Clock3, CheckCircle2, AlertCircle, RefreshCw, FileText, Truck, MapPin, XCircle } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog'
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
import MarketplaceJourneyDialog, { type MarketplaceJourneyState } from '../components/marketplace/MarketplaceJourneyDialog'
import PurchaseP2PDisputePanel from '../features/p2p/PurchaseP2PDisputePanel'
import PurchaseConversationLinks from '../features/p2p/PurchaseConversationLinks'
import PurchaseReviewPanel from '../features/marketplace/PurchaseReviewPanel'
import { fetchMyFreightProposals, selectFreightProposal, rejectFreightProposalByBuyer, type FreightProposal } from '../features/freight/freightProposalService'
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
  product_description: string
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
  pickup_window_start?: string | null
  pickup_window_end?: string | null
  expected_arrival_at?: string | null
  route_duration_minutes?: number | null
  evidence_submitted: boolean
  journeyState?: MarketplaceJourneyState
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

type PersistedBuyerCheckoutState = {
  activeTab?: PurchaseGroup
  openPurchaseId?: string | null
  checkoutStep?: Record<string, number>
  selectedRecipients?: Record<string, string>
  proofReferences?: Record<string, string>
  proofNotes?: Record<string, string>
}

const readBuyerCheckoutState = (userId?: string): PersistedBuyerCheckoutState => {
  if (!userId || typeof window === 'undefined') return {}
  try {
    const raw = window.sessionStorage.getItem(`agrilink:buyer-checkout:${userId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as PersistedBuyerCheckoutState
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const money = (amount: number, currency = 'AOA') =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount)

type PurchaseGroup='pagamento_comunicado'|'propostas_recebidas'|'a_aguardar_fornecedor'|'aceites'|'a_aguardar_resposta'|'a_aguardar_proposta'|'recusadas'|'pagamento_confirmado'|'concluidas';
const purchaseGroup=(p:Pick<Purchase,'id'|'status'|'payment_status'>,proposals:FreightProposal[]):PurchaseGroup=>{
 const s=(p.status||'').toLowerCase(),pay=(p.payment_status||'').toLowerCase();
 const own=proposals.filter(x=>x.pre_order_id===p.id);
 if(pay==='processing')return'pagamento_comunicado';
 if(['rejected','cancelled','canceled','expired'].includes(s))return'recusadas';
 if(s==='completed'||s==='delivered')return'concluidas';
 if(pay==='paid')return'pagamento_confirmado';
 if(['pending','aguardando','awaiting','submitted'].includes(s))return'a_aguardar_resposta';
 if(s==='accepted'){
  if(own.some(x=>x.status==='approved'||x.status==='legacy_assigned'))return'aceites';
  if(own.some(x=>x.status==='pending'))return'propostas_recebidas';
  if(own.some(x=>x.status==='selected'))return'a_aguardar_fornecedor';
  return'a_aguardar_proposta';
 }
 return'a_aguardar_resposta';
};
const groupStyle:Record<PurchaseGroup,{label:string;card:string;badge:string}>={
 pagamento_comunicado:{label:'Pagamento comunicado',card:'border-[#D9CFBA] border-l-4 border-l-[#C28A2C] bg-[#FAF8F3]',badge:'border-[#E6D6B5] bg-[#F7F1E5] text-[#765018]'},
 propostas_recebidas:{label:'Propostas recebidas',card:'border-[#C28A2C]/50 bg-[#FFF8E9]',badge:'border-[#E6D6B5] bg-[#F7F1E5] text-[#765018]'},
 a_aguardar_fornecedor:{label:'A aguardar fornecedor',card:'border-[#C28A2C]/40 bg-[#FAF8F3]',badge:'border-[#E6D6B5] bg-[#F7F1E5] text-[#765018]'},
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
  WAITING_FREIGHT_NEGOTIATION: 'Aceita uma proposta de transporte para abrir o pagamento único à AgriLink.',
  WAITING_PAYMENT_PROVIDER: 'A AgriLink ainda não configurou um meio de pagamento para esta compra.',
  WAITING_PAYMENT_RECIPIENT: 'A AgriLink ainda não configurou um beneficiário autorizado para transferência manual.',
  FINANCIAL_TERMS_REQUIRED: 'A comissão desta operação ainda não foi configurada pela equipa financeira. O pagamento ficará disponível assim que a taxa de transporte for registada no painel de comissões.',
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
  const [persistedCheckoutState] = useState(() => readBuyerCheckoutState(user?.id))
  const [checkoutStateRestoredForUser, setCheckoutStateRestoredForUser] = useState<string | null>(user?.id ?? null)
  const [selectedRecipients, setSelectedRecipients] = useState<Record<string, string>>(persistedCheckoutState.selectedRecipients ?? {})
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentDraft>>({})
  const [proofReferences, setProofReferences] = useState<Record<string, string>>(persistedCheckoutState.proofReferences ?? {})
  const [proofNotes, setProofNotes] = useState<Record<string, string>>(persistedCheckoutState.proofNotes ?? {})
  const [proofFiles,setProofFiles]=useState<Record<string,File|null>>({})
  const [proofRecords,setProofRecords]=useState<Record<string,MarketplacePaymentProofRecord>>({})
  const [editingProofId,setEditingProofId]=useState<string|null>(null)
  const [editReferences,setEditReferences]=useState<Record<string,string>>({})
  const [editNotes,setEditNotes]=useState<Record<string,string>>({})
  const [editFiles,setEditFiles]=useState<Record<string,File|null>>({})
  const [receiptStates, setReceiptStates] = useState<Record<string, FreightReceiptState>>({})
  const [journeyLoadId, setJourneyLoadId] = useState<string | null>(null)
  const [freightProposals, setFreightProposals] = useState<FreightProposal[]>([])
  const [freightProposalError, setFreightProposalError] = useState<string | null>(null)
  const [confirmedPaymentReceiptIds, setConfirmedPaymentReceiptIds] = useState<string[]>([])
  const [paymentReceiptEligibilityError, setPaymentReceiptEligibilityError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [activeTab,setActiveTab]=useState<PurchaseGroup>(
    persistedCheckoutState.activeTab && Object.prototype.hasOwnProperty.call(groupStyle, persistedCheckoutState.activeTab)
      ? persistedCheckoutState.activeTab
      : 'a_aguardar_resposta'
  )
  const [openPurchaseId, setOpenPurchaseId] = useState<string | null>(purchaseId ?? persistedCheckoutState.openPurchaseId ?? null)
  // Step 4 contains payment destination details and is intentionally not restored
  // from browser storage. Resume at method selection and let the idempotent RPC
  // recover the same authorised intent from the backend.
  const [checkoutStep, setCheckoutStep] = useState<Record<string, number>>(
    Object.fromEntries(Object.entries(persistedCheckoutState.checkoutStep ?? {}).map(([id, step]) => [id, step >= 4 ? 3 : step]))
  )
  const freightProposalStatuses = useRef<Map<string, string>>(new Map())
  const proposalFeedInitialized = useRef(false)
  const seenAcceptedOrderIds = useRef<Set<string>>(new Set())
  const acceptedOrderFeedInitialized = useRef(false)
  const checkoutFreightRefreshStarted = useRef<Set<string>>(new Set())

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
          .select('id,pre_order_id,status,supplier_handover_confirmed_at,driver_pickup_confirmed_at,driver_delivery_confirmed_at,buyer_receipt_confirmed_at,driver_id,origin_label,destination_label,origin_lat,origin_lng,destination_lat,destination_lng,pickup_window_start,pickup_window_end,expected_arrival_at,route_duration_minutes')
          .in('pre_order_id', purchaseIds)
          .order('created_at', { ascending: false })
        if (freightError) throw freightError

        const loadRows = freightLoads ?? []
        const loadIds = loadRows.map((load) => load.id)
        const journeyResult = loadIds.length
          ? await (supabase as any).rpc('get_freight_journey_states', { p_freight_load_ids: loadIds })
          : { data: [], error: null }
        if (journeyResult.error) throw journeyResult.error
        const journeyByLoadId = new Map<string, MarketplaceJourneyState>(
          (journeyResult.data ?? []).map((row: any) => [row.freight_load_id, {
            orderAccepted: row.order_accepted === true,
            paymentConfirmed: row.payment_confirmed === true,
            pickupReady: row.pickup_ready === true,
            driverArrived: row.driver_arrived === true,
            supplierHandover: row.supplier_handover === true,
            driverPickup: row.driver_pickup === true,
            inTransit: row.in_transit === true,
            deliveryEvidence: row.delivery_evidence === true,
            buyerReceipt: row.buyer_receipt === true,
          }])
        )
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
            pickup_window_start: load.pickup_window_start,
            pickup_window_end: load.pickup_window_end,
            expected_arrival_at: load.expected_arrival_at,
            route_duration_minutes: load.route_duration_minutes,
            evidence_submitted: evidenceByLoad.has(load.id),
            evidence: evidenceByLoad.get(load.id) ?? null,
            journeyState: journeyByLoadId.get(load.id),
          },
        ])))
      } else {
        setReceiptStates({})
      }
      const productIds: string[] = [...new Set<string>(rows.map((row) => String(row.product_id)).filter(Boolean))]
      let productNames: Record<string, string> = {}
      let productDescriptions: Record<string, string> = {}
      if (productIds.length) {
        const { data: products, error: productsError } = await supabase
          .from('products')
          .select('id,product_type,description')
          .in('id', productIds)
        if (productsError) throw productsError
        productNames = Object.fromEntries((products ?? []).map((product) => [product.id, product.product_type || 'Produto']))
        productDescriptions = Object.fromEntries((products ?? []).map((product) => [product.id, product.description || 'Descrição não disponível.']))
      }
      setPurchases(rows.map((row) => ({ ...row, product_name: productNames[row.product_id] || 'Produto', product_description: productDescriptions[row.product_id] || 'Descrição não disponível.' })) as Purchase[])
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

  const refreshJourney = useCallback(() => loadPurchases(true), [loadPurchases])

  useEffect(() => {
    if (!user?.id || checkoutStateRestoredForUser === user.id) return
    const saved = readBuyerCheckoutState(user.id)
    if (saved.activeTab && Object.prototype.hasOwnProperty.call(groupStyle, saved.activeTab)) setActiveTab(saved.activeTab)
    if (!purchaseId && saved.openPurchaseId) setOpenPurchaseId(saved.openPurchaseId)
    if (saved.checkoutStep) {
      setCheckoutStep(Object.fromEntries(Object.entries(saved.checkoutStep).map(([id, step]) => [id, step >= 4 ? 3 : step])))
    }
    if (saved.selectedRecipients) setSelectedRecipients(saved.selectedRecipients)
    if (saved.proofReferences) setProofReferences(saved.proofReferences)
    if (saved.proofNotes) setProofNotes(saved.proofNotes)
    setCheckoutStateRestoredForUser(user.id)
  }, [user?.id, purchaseId, checkoutStateRestoredForUser])

  useEffect(() => {
    if (!user?.id || checkoutStateRestoredForUser !== user.id) return
    try {
      window.sessionStorage.setItem(`agrilink:buyer-checkout:${user.id}`, JSON.stringify({
        activeTab,
        openPurchaseId,
        checkoutStep,
        selectedRecipients,
        proofReferences,
        proofNotes,
      } satisfies PersistedBuyerCheckoutState))
    } catch (error) {
      // Storage can be unavailable in private browsing; in-memory checkout remains usable.
      console.warn('Não foi possível guardar o estado local do checkout.', error)
    }
  }, [user?.id, checkoutStateRestoredForUser, activeTab, openPurchaseId, checkoutStep, selectedRecipients, proofReferences, proofNotes])


  useEffect(() => { void loadPurchases() }, [loadPurchases])

  // Only the route parameter controls modal visibility. Refreshing purchases or
  // freight proposals must never close an in-progress checkout dialog.
  useEffect(() => {
    // A route-specific purchase takes precedence, but the absence of a route
    // parameter must not erase a restored in-session checkout.
    if (purchaseId) setOpenPurchaseId(purchaseId);
  }, [purchaseId]);

  useEffect(() => {
    if (!purchaseId) return;
    const linkedPurchase = purchases.find((purchase) => purchase.id === purchaseId);
    if (linkedPurchase) setActiveTab(purchaseGroup(linkedPurchase, freightProposals));
  }, [purchaseId, purchases, freightProposals])

  useEffect(() => {
    if (loading) return
    const pending = freightProposals.filter((proposal) => proposal.status === 'pending')
    if (!proposalFeedInitialized.current) {
      freightProposals.forEach((proposal) => freightProposalStatuses.current.set(proposal.id, proposal.status))
      proposalFeedInitialized.current = true
      if (['a_aguardar_resposta', 'a_aguardar_proposta'].includes(activeTab)) {
        if (pending.length > 0) setActiveTab('propostas_recebidas')
        else if (freightProposals.some((proposal) => proposal.status === 'selected')) setActiveTab('a_aguardar_fornecedor')
        else if (freightProposals.some((proposal) => ['approved', 'legacy_assigned'].includes(proposal.status))) setActiveTab('aceites')
      }
      return
    }

    const incoming = pending.filter((proposal) => !freightProposalStatuses.current.has(proposal.id))
    const newlySelected = freightProposals.filter((proposal) =>
      proposal.status === 'selected' && freightProposalStatuses.current.get(proposal.id) !== 'selected'
    )
    const newlyApproved = freightProposals.filter((proposal) =>
      ['approved', 'legacy_assigned'].includes(proposal.status) &&
      !['approved', 'legacy_assigned'].includes(freightProposalStatuses.current.get(proposal.id) || '')
    )
    const newlyRejected = freightProposals.filter((proposal) =>
      proposal.status === 'rejected' && freightProposalStatuses.current.get(proposal.id) !== 'rejected'
    )
    freightProposals.forEach((proposal) => freightProposalStatuses.current.set(proposal.id, proposal.status))

    if (incoming.length > 0) {
      setActiveTab('propostas_recebidas')
      toast({
        title: incoming.length === 1 ? 'Recebeste uma proposta de transporte' : 'Recebeste novas propostas de transporte',
        description: 'Revê o preço e a janela de recolha nas tuas compras para aceitar ou recusar.',
      })
    } else if (newlyApproved.length > 0) {
      const confirmedPurchaseId = newlyApproved[newlyApproved.length - 1].pre_order_id
      setActiveTab('aceites')
      setOpenPurchaseId(confirmedPurchaseId)
      setCheckoutStep((current) => ({ ...current, [confirmedPurchaseId]: 2 }))
      checkoutFreightRefreshStarted.current.delete(confirmedPurchaseId)
      toast({
        title: 'Transporte confirmado · pagamento disponível',
        description: 'O comprador seleccionou a proposta; o motorista e o veículo foram atribuídos automaticamente. A confirmação financeira continua independente.',
      })
    } else if (newlySelected.length > 0) {
      setActiveTab(pending.length > 0 ? 'propostas_recebidas' : 'a_aguardar_fornecedor')
      toast({
        title: 'Proposta aceite por ti',
        description: 'A tua decisão foi enviada ao fornecedor. A atribuição aguarda confirmação.',
      })
    } else if (newlyRejected.length > 0) {
      setActiveTab(pending.length > 0 ? 'propostas_recebidas' : 'a_aguardar_proposta')
      toast({
        title: 'Proposta de transporte recusada',
        description: 'A carga continua disponível para novas propostas.',
      })
    }
  }, [freightProposals, loading, activeTab])

  useEffect(() => {
    if (loading || freightProposalError) return
    const waitingForQuote = purchases.filter((purchase) =>
      purchase.status === 'accepted' && purchaseGroup(purchase, freightProposals) === 'a_aguardar_proposta'
    )
    if (!acceptedOrderFeedInitialized.current) {
      purchases.filter((purchase) => purchase.status === 'accepted')
        .forEach((purchase) => seenAcceptedOrderIds.current.add(purchase.id))
      acceptedOrderFeedInitialized.current = true
      if (waitingForQuote.length > 0 && activeTab === 'a_aguardar_resposta') {
        setActiveTab('a_aguardar_proposta')
      }
      return
    }
    const newlyAccepted = waitingForQuote.filter((purchase) => !seenAcceptedOrderIds.current.has(purchase.id))
    purchases.filter((purchase) => purchase.status === 'accepted')
      .forEach((purchase) => seenAcceptedOrderIds.current.add(purchase.id))
    if (newlyAccepted.length > 0) {
      setActiveTab('a_aguardar_proposta')
      toast({
        title: newlyAccepted.length === 1 ? 'O fornecedor aceitou a tua compra' : 'Os fornecedores aceitaram as tuas compras',
        description: 'Agora aguardamos a proposta de preço e disponibilidade do motorista.',
      })
    }
  }, [purchases, freightProposals, loading, freightProposalError, activeTab])

  useEffect(() => {
    if (!user?.id) return
    let refreshTimer: number | undefined
    const refreshQuietly = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => { void loadPurchases(true) }, 300)
    }
    const channel = supabase.channel(`buyer-freight-receipts-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pre_orders', filter: `user_id=eq.${user.id}` }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads', filter: `buyer_id=eq.${user.id}` }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_load_proposals', filter: `buyer_id=eq.${user.id}` }, refreshQuietly)
      .subscribe()
    // Recuperação discreta caso o canal Realtime fique temporariamente offline.
    const fallbackInterval = window.setInterval(refreshQuietly, 60000)
    window.addEventListener('focus', refreshQuietly)
    document.addEventListener('visibilitychange', refreshQuietly)
    return () => {
      window.clearTimeout(refreshTimer)
      window.clearInterval(fallbackInterval)
      window.removeEventListener('focus', refreshQuietly)
      document.removeEventListener('visibilitychange', refreshQuietly)
      void supabase.removeChannel(channel)
    }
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

  const openPaymentOptions = useCallback(async (purchase: Purchase) => {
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
  }, [])

  useEffect(() => {
    if (!openPurchaseId) return
    const purchase = purchases.find((item) => item.id === openPurchaseId)
    if (!purchase || purchase.status !== 'accepted' || !['unpaid', 'failed', null].includes(purchase.payment_status)) return

    const proposalApproved = freightProposals.some((proposal) =>
      proposal.pre_order_id === purchase.id && ['approved', 'legacy_assigned'].includes(proposal.status)
    )
    const receipt = receiptStates[purchase.id]
    const freightReady = proposalApproved || Boolean(
      receipt?.driver_id && ['accepted', 'at_pickup', 'in_transit', 'delivered'].includes(receipt.status)
    )
    if (!freightReady) return

    const current = checkout[purchase.id]
    if (current?.loading || current?.summary?.payment_ready || current?.error) return
    const freightWaitReasons = ['WAITING_FREIGHT_QUOTE', 'WAITING_FREIGHT_NEGOTIATION', 'WAITING_FREIGHT']
    const needsRefresh = !current || freightWaitReasons.includes(current.summary?.reason || '')
    if (needsRefresh && !checkoutFreightRefreshStarted.current.has(purchase.id)) {
      checkoutFreightRefreshStarted.current.add(purchase.id)
      void openPaymentOptions(purchase)
    }
  }, [openPurchaseId, purchases, freightProposals, receiptStates, checkout, openPaymentOptions])

  const createPayment = async (purchase: Purchase) => {
    const state = checkout[purchase.id]
    const recipientId = selectedRecipients[purchase.id]
    if (!recipientId || !state?.summary?.payment_ready) return
    setBusyId(purchase.id)
    try {
      const intent = await createAuthorizedRecipientPaymentIntent(purchase.id, recipientId)
      const recipient = state.recipients.find((item) => item.id === recipientId)
      setCheckoutStep((current) => ({ ...current, [purchase.id]: 4 }))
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
    const existingProof = proofRecords[purchaseId]
    const intentId = draft?.intentId ?? existingProof?.payment_intent_id
    const reference = proofReferences[purchaseId]?.trim() || existingProof?.transfer_reference?.trim()
    if (!intentId || !reference) {
      toast({ title: 'Falta a referência', description: 'Introduz a referência real da transferência para comunicar o pagamento.', variant: 'destructive' })
      return
    }
    setBusyId(purchaseId)
    try {
      const file=proofFiles[purchaseId];if(!file)throw new Error('Anexa o comprovativo (PDF ou imagem até 3 MB).');
      await submitAuthorizedRecipientPaymentProofWithFile(intentId,reference,proofNotes[purchaseId]?.trim()||existingProof?.note||undefined,file)
      toast({ title: 'Pagamento comunicado', description: 'A operação foi enviada para validação. O estado será actualizado após confirmação.' })
      setPaymentDrafts((current) => {
        const next = { ...current }
        delete next[purchaseId]
        return next
      })
      setProofFiles(c=>({...c,[purchaseId]:null}))
      setCheckoutStep((current) => ({ ...current, [purchaseId]: 5 }))
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível comunicar o pagamento', description: error?.message || 'Confirma a referência e tenta novamente.', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const editPaymentProof=async(id:string)=>{
    const proof=proofRecords[id],reference=editReferences[id]?.trim();if(!proof||!reference)return;
    setBusyId(id);try{await replaceAuthorizedRecipientPaymentProof({intentId:proof.payment_intent_id,reference,note:editNotes[id]?.trim()||undefined,file:editFiles[id]??null,previousPath:proof.proof_path});toast({title:'Comprovativo actualizado',description:'Podes corrigir os dados enquanto a revisão administrativa não tiver começado.'});setEditingProofId(null);await loadPurchases(true)}
    catch(e){const message=e instanceof Error?e.message:'';toast({title:'Não foi possível editar',description:message.includes('PAYMENT_PROOF_EDIT_LOCKED_AFTER_REVIEW')?'A equipa AgriLink já iniciou a revisão. O comprovativo ficou bloqueado.':message||'Não foi possível actualizar o comprovativo.',variant:'destructive'})}finally{setBusyId(null)}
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

  const acceptFreightProposal = async (purchaseId: string, proposalId: string) => {
    setBusyId(purchaseId)
    try {
      await selectFreightProposal(proposalId)
      freightProposalStatuses.current.set(proposalId, 'approved')
      setActiveTab('aceites')
      setOpenPurchaseId(purchaseId)
      setCheckoutStep((current) => ({ ...current, [purchaseId]: 2 }))
      checkoutFreightRefreshStarted.current.delete(purchaseId)
      toast({ title: 'Motorista atribuído · pagamento disponível', description: 'A tua selecção foi confirmada e o motorista foi atribuído. Revê o total da compra e do transporte para prosseguir com um meio de pagamento AgriLink.' })
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível aceitar a proposta', description: error?.message || 'A proposta pode ter sido actualizada. Actualiza a compra e tenta novamente.', variant: 'destructive' })
      await loadPurchases(true)
    } finally {
      setBusyId(null)
    }
  }

  const rejectFreightProposal = async (purchaseId: string, proposalId: string) => {
    setBusyId(purchaseId)
    try {
      await rejectFreightProposalByBuyer(proposalId)
      toast({ title: 'Proposta recusada', description: 'O motorista foi notificado e a carga continua disponível para novas propostas.' })
      await loadPurchases(true)
    } catch (error: any) {
      toast({ title: 'Não foi possível recusar a proposta', description: error?.message || 'A proposta pode ter sido actualizada. Actualiza a compra e tenta novamente.', variant: 'destructive' })
      await loadPurchases(true)
    } finally {
      setBusyId(null)
    }
  }

  const openPurchase = (purchase: Purchase) => {
    setOpenPurchaseId(purchase.id)
    checkoutFreightRefreshStarted.current.delete(purchase.id)
    setCheckout((current) => current[purchase.id]?.error
      ? { ...current, [purchase.id]: { summary: null, recipients: [], loading: false, error: null } }
      : current)
    const step = purchase.payment_status === 'paid' ? 6 : purchase.payment_status === 'processing' ? 5 : purchase.payment_status === 'pending' ? 7 : 1
    setCheckoutStep((current) => current[purchase.id] !== undefined
      ? current
      : ({ ...current, [purchase.id]: step }))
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

  const visiblePurchases = purchases.filter((purchase) =>
    purchaseGroup(purchase, freightProposals) === activeTab || purchase.id === openPurchaseId
  )

  if (loading) return <main role="status" className="min-h-screen p-6 text-sm text-muted-foreground" style={{ background: T.canvas, fontFamily: FONT }}>A carregar as tuas compras…</main>

  return (
    <main className="agrilink-purchases min-h-screen space-y-6 px-3 py-5 sm:px-5 sm:py-7 lg:px-8 lg:py-8" style={{ background: T.canvas, fontFamily: FONT }}>
      <style>{`
        .agrilink-purchases { background: #f6f8f5 !important; color: #1e2a24; }
        .agrilink-purchases > div { max-width: 1200px; }
        .agrilink-purchases > div > header {
          border: 1px solid #e6ece5 !important; border-radius: 24px !important;
          background: rgba(255,255,255,.94) !important;
          box-shadow: 0 12px 36px rgba(30,42,36,.045) !important;
          padding: clamp(18px, 3vw, 30px) !important;
        }
        .agrilink-purchases h1 { letter-spacing: -.035em; color: #18251d !important; }
        .agrilink-purchases [class*="sm:grid-cols-3"] > div {
          border: 1px solid #e7ece6 !important; border-radius: 20px !important;
          background: #fff !important; box-shadow: 0 5px 18px rgba(30,42,36,.035) !important;
        }
        .agrilink-purchases [role="tablist"] {
          gap: 6px; padding: 6px; border: 1px solid #e5ebe4;
          border-radius: 18px; background: #eef2ed;
        }
        .agrilink-purchases [role="tab"] { min-height: 50px; border-radius: 13px; }
        .agrilink-purchases [role="tab"][aria-selected="true"] {
          color: #fff !important; background: #08803c !important;
          box-shadow: 0 4px 12px rgba(8,128,60,.16) !important;
        }
        .agrilink-purchases [role="tab"][aria-selected="true"] span { color: inherit !important; }
        .agrilink-purchases [class*="border-l-4"] {
          border-radius: 20px !important; box-shadow: 0 6px 22px rgba(30,42,36,.045);
          transition: box-shadow 180ms ease, transform 180ms ease;
        }
        .agrilink-purchases [class*="border-l-4"]:hover {
          box-shadow: 0 12px 28px rgba(30,42,36,.075); transform: translateY(-1px);
        }
        .agrilink-purchases [aria-label="Progresso da compra"] {
          border-color: #e6ece5 !important; border-radius: 20px !important;
          background: #f8faf7 !important;
        }
        .agrilink-purchases [aria-label="Progresso da compra"] [aria-live="polite"] {
          border-color: #e8ede7 !important; background: #fff !important; color: #515a53 !important;
        }
        .agrilink-purchases button { -webkit-tap-highlight-color: transparent; }
        .agrilink-purchases-dialog {
          border: 1px solid #e6ece5 !important; border-radius: 24px !important;
          box-shadow: 0 24px 80px rgba(22,38,27,.18) !important;
        }
        @media (max-width: 639px) {
          .agrilink-purchases { padding-left: 12px !important; padding-right: 12px !important; }
          .agrilink-purchases > div { gap: 18px; }
          .agrilink-purchases > div > header { border-radius: 20px !important; }
          .agrilink-purchases [role="tablist"] { grid-template-columns: repeat(2,minmax(0,1fr)); }
          .agrilink-purchases [role="tab"] { min-height: 48px; padding: 7px 8px; font-size: 12px; }
          .agrilink-purchases [class*="border-l-4"] { border-radius: 17px !important; }
          .agrilink-purchases-dialog { width: calc(100vw - 16px) !important; max-height: 94dvh !important; border-radius: 20px !important; padding: 18px !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-purchases [class*="border-l-4"] { transition: none; }
          .agrilink-purchases [class*="border-l-4"]:hover { transform: none; }
        }
      `}</style>
      <div className="mx-auto w-full max-w-6xl space-y-6 lg:space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#E1E9E1] bg-white p-4 shadow-[0_2px_12px_rgba(30,42,36,0.04)] sm:p-6">
        <div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/app')} className="mb-2 -ml-2 min-h-11">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar ao início
          </Button>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#397348]">AgriLink · Área do comprador</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#1E2A24] sm:text-3xl">{purchaseId ? 'Finalizar compra' : 'As minhas compras'}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{purchaseId ? 'Acompanha esta compra individual. Depois de aceitares a proposta de transporte, deves efectuar um único pagamento à AgriLink pelo produto e transporte.' : 'Consulta cada pré-compra individual, acompanha a confirmação do fornecedor e vê as instruções de pagamento autorizadas.'}</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => void loadPurchases(true)} disabled={refreshing}>
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Actualizar
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border-[#E1E9E1] shadow-[0_2px_12px_rgba(30,42,36,0.04)] transition-shadow hover:shadow-[0_8px_24px_rgba(30,42,36,0.07)]"><CardContent className="flex items-center gap-3 p-4 sm:p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F5EC] text-[#176B3A]"><ShoppingBag className="h-5 w-5" /></span><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.length}</p><p className="text-sm text-muted-foreground">Compras no histórico</p></div></CardContent></Card>
        <Card className="overflow-hidden rounded-2xl border-[#E1E9E1] shadow-[0_2px_12px_rgba(30,42,36,0.04)] transition-shadow hover:shadow-[0_8px_24px_rgba(30,42,36,0.07)]"><CardContent className="flex items-center gap-3 p-4 sm:p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF5E5] text-[#9A641B]"><Clock3 className="h-5 w-5" /></span><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.filter((p) => p.status === 'accepted' && p.payment_status !== 'paid').length}</p><p className="text-sm text-muted-foreground">A aguardar pagamento</p></div></CardContent></Card>
        <Card className="overflow-hidden rounded-2xl border-[#E1E9E1] shadow-[0_2px_12px_rgba(30,42,36,0.04)] transition-shadow hover:shadow-[0_8px_24px_rgba(30,42,36,0.07)]"><CardContent className="flex items-center gap-3 p-4 sm:p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F5EC] text-[#176B3A]"><CheckCircle2 className="h-5 w-5" /></span><div><p className="text-2xl font-semibold">{loadError ? '—' : purchases.filter((p) => p.payment_status === 'paid' || p.status === 'completed').length}</p><p className="text-sm text-muted-foreground">Pagas ou concluídas</p></div></CardContent></Card>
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
              {id:'pagamento_comunicado',label:'Pagamento comunicado'},
              {id:'propostas_recebidas',label:'Propostas recebidas'},
              {id:'a_aguardar_fornecedor',label:'A aguardar fornecedor'},
              {id:'aceites',label:'Aceites'},
              {id:'a_aguardar_resposta',label:'A aguardar resposta'},
              {id:'a_aguardar_proposta',label:'A aguardar proposta'},
              {id:'recusadas',label:'Recusadas'},
              {id:'pagamento_confirmado',label:'Pagamento confirmado'},
              {id:'concluidas',label:'Concluídas'}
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
          {visiblePurchases.length === 0 ? (
            <Card><CardContent className="py-10 text-center">
              <ShoppingBag className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="font-medium">Não existem compras nesta secção</p>
              <p className="mt-1 text-sm text-muted-foreground">As compras serão organizadas aqui automaticamente quando o estado comercial for actualizado.</p>
            </CardContent></Card>
          ) : (
          <div className="space-y-4">
          {visiblePurchases.map((purchase) => {
            const state = checkout[purchase.id]
            const draft = paymentDrafts[purchase.id]
            const receipt = receiptStates[purchase.id]
            const proof=proofRecords[purchase.id],group=purchaseGroup(purchase,freightProposals),style=groupStyle[group]
            const submittedAt=proof?.submitted_at?new Date(proof.submitted_at):null
            const canEditProof=Boolean(proof?.proof_path&&proof.status==='processing'&&!proof.review_started_at)
            const purchaseProposals = freightProposals.filter((proposal) => proposal.pre_order_id === purchase.id)
            const pendingProposals = purchaseProposals.filter((proposal) => proposal.status === 'pending')
            const selectedProposal = purchaseProposals.find((proposal) => proposal.status === 'selected')
            const approvedProposal = purchaseProposals.find((proposal) => proposal.status === 'approved' || proposal.status === 'legacy_assigned')
            const freightAgreementConfirmed = Boolean(approvedProposal || (receipt?.driver_id && ['accepted', 'at_pickup', 'in_transit', 'delivered'].includes(receipt.status)))
            return (
              <Dialog key={purchase.id} open={openPurchaseId === purchase.id} onOpenChange={(open) => {
                setOpenPurchaseId(open ? purchase.id : null);
                if (!open && purchaseId) navigate(purchaseHistoryPath, { replace: true });
              }}>
              <Card className={`min-w-0 cursor-pointer overflow-hidden border-l-4 ${style.card}`} onClick={()=>openPurchase(purchase)}>
                <CardHeader className="min-w-0 pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1"><CardTitle className="break-words text-base">{purchase.product_name}</CardTitle><p className="mt-1 text-sm text-muted-foreground">Compra #{purchase.id.slice(0, 8)} · {new Date(purchase.created_at).toLocaleDateString('pt-AO')}</p>{purchase.cart_order_id && <p className="mt-1 text-sm font-medium text-primary">Encomenda agrupada #{purchase.cart_order_id.slice(0, 8)}</p>}{purchase.requested_delivery_date && <p className="mt-1 text-sm text-muted-foreground">Entrega solicitada: {new Date(`${purchase.requested_delivery_date}T12:00:00`).toLocaleDateString('pt-AO')}</p>}{group === 'propostas_recebidas' && <p className="mt-2 text-sm font-semibold text-[#765018]">{pendingProposals.length} proposta(s) de transporte para rever e decidir.</p>}{group === 'a_aguardar_fornecedor' && <p className="mt-2 text-sm font-semibold text-[#765018]">Aceitaste a proposta. Falta a confirmação do fornecedor.</p>}{group === 'a_aguardar_proposta' && <p className="mt-2 text-sm text-muted-foreground">Compra aceite pelo fornecedor. Aguardamos o preço do motorista.</p>}{group === 'aceites' && <p className="mt-2 text-sm font-semibold text-emerald-700">Transporte confirmado. Consulta as condições para avançar.</p>}</div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2"> <Badge className={`text-sm ${style.badge}`} variant="outline">{style.label}</Badge><Badge className="text-sm" variant={purchase.payment_status === 'paid' ? 'default' : 'secondary'}>{paymentStatus(purchase.payment_status)}</Badge><Badge variant="outline">{logisticsStatusLabel(receipt)}</Badge><Button variant="outline" size="sm" className="min-h-11" onClick={(event)=>{event.stopPropagation();openPurchase(purchase)}}>Ver detalhes</Button></div>
                  </div>
                </CardHeader>
              </Card>
              <DialogContent className="agrilink-purchases-dialog max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto overscroll-contain p-4 sm:p-6">
                <DialogHeader className="pr-8 text-left">
                  <DialogTitle className="break-words">{purchase.product_name}</DialogTitle>
                  <DialogDescription>AgriLink · Finalização da compra</DialogDescription>
                </DialogHeader>

                {(() => {
                  const accepted = ['accepted', 'completed', 'delivered'].includes(purchase.status);
                  const conditionsReady = Boolean(state?.summary?.payment_ready)
                    || ['pending', 'processing', 'paid'].includes(purchase.payment_status || '');
                  const paymentCommunicated = ['processing', 'paid'].includes(purchase.payment_status || '');
                  const creditConfirmed = purchase.payment_status === 'paid';
                  const freightAgreementReady = freightAgreementConfirmed;
                  const driverArrived = Boolean(receipt?.journeyState?.driverArrived);
                  const supplierHandover = Boolean(receipt?.journeyState?.supplierHandover || receipt?.supplier_handover_confirmed_at);
                  const pickupConfirmed = Boolean(receipt?.driver_pickup_confirmed_at || receipt?.journeyState?.driverPickup);
                  const deliveryEvidenceConfirmed = Boolean(receipt?.driver_delivery_confirmed_at && receipt?.evidence_submitted);
                  const buyerReceived = Boolean(receipt?.buyer_receipt_confirmed_at || receipt?.journeyState?.buyerReceipt);
                  // Cinco etapas de alto nível para o comprador. Os estados operacionais
                  // intermédios continuam intactos e são agrupados na etapa Entrega.
                  const stages = [
                    { label: 'Pedido', done: accepted },
                    { label: 'Transporte', done: freightAgreementReady },
                    { label: 'Pagamento', done: creditConfirmed },
                    { label: 'Entrega', done: deliveryEvidenceConfirmed },
                    { label: 'Recepção', done: buyerReceived },
                  ];
                  const activeIndex = stages.findIndex((stage) => !stage.done);
                  const currentIndex = activeIndex === -1 ? stages.length - 1 : activeIndex;
                  const journeyMessage = !accepted
                    ? 'O pedido foi enviado e aguarda a resposta do fornecedor. Ainda não deves efectuar qualquer pagamento.'
                    : !freightAgreementReady
                      ? pendingProposals.length
                        ? 'Recebeste uma ou mais propostas de transporte. Compara o preço, o motorista e a janela de recolha; aceita ou rejeita cada proposta.'
                        : 'A compra foi aceite pelo fornecedor. Aguardamos que um motorista apresente o preço e a disponibilidade para o transporte.'
                      : !conditionsReady
                        ? 'A proposta de transporte está aprovada. Estamos a preparar as condições finais da compra.'
                        : !paymentCommunicated
                          ? 'As condições estão disponíveis. Revê o total e escolhe um método de pagamento autorizado pela AgriLink.'
                          : !creditConfirmed
                            ? 'O comprovativo foi comunicado. A AgriLink aguarda a confirmação independente da entrada do dinheiro na conta.'
                            : !driverArrived
                              ? 'Pagamento confirmado. O motorista atribuído ainda tem de registar a chegada ao ponto de recolha.'
                              : !supplierHandover
                                ? 'O motorista já confirmou a chegada ao ponto de recolha. Agora o fornecedor tem de confirmar a entrega da mercadoria ao motorista.'
                                : !pickupConfirmed
                                  ? 'O fornecedor registou a entrega. Falta o motorista confirmar a recepção da carga para iniciar o transporte.'
                                  : !deliveryEvidenceConfirmed
                                    ? 'A recolha foi confirmada pelo fornecedor e pelo motorista. O transporte está em curso; aguarda a evidência de entrega.'
                                    : !buyerReceived
                                      ? 'A entrega foi comunicada com evidência. Confirma a recepção apenas depois de verificares o produto.'
                                      : 'A recepção foi confirmada. O percurso desta compra está concluído.';
                                    return (
                    <section className="space-y-3 rounded-2xl border border-[#E1E9E1] bg-gradient-to-br from-[#F8FBF7] to-white p-4 sm:p-5" aria-label="Progresso da compra">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#397348]">Percurso da compra</p>
                          <p className="mt-1 text-sm font-semibold text-[#244D30]">{stages[currentIndex].label}</p>
                        </div>
                        <Badge variant={buyerReceived ? 'default' : 'outline'} className={buyerReceived ? 'bg-[#176B3A]' : 'border-[#D9CFBA] bg-[#FAF8F3] text-[#765018]'}>
                          {buyerReceived ? 'Concluída' : `Etapa ${currentIndex + 1} de ${stages.length}`}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-2" role="list" aria-label="Etapas do percurso">
                        {stages.map((stage, index) => {
                          const done = stage.done;
                          const active = index === currentIndex;
                          return (
                            <div key={stage.label} role="listitem" aria-current={active ? 'step' : undefined} className="min-w-0 text-center">
                              <div className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-bold transition-all duration-300 sm:h-8 sm:w-8 ${done ? 'border-[#176B3A] bg-[#176B3A] text-white' : active ? 'border-[#C28A2C] bg-[#FFF7E8] text-[#765018] ring-2 ring-[#EEDCB8]' : 'border-[#D7E0D7] bg-white text-[#89938A]'}`}>
                                {done ? <CheckCircle2 className="h-4 w-4"/> : index + 1}
                              </div>
                              <p className={`mt-1.5 truncate text-[9px] leading-tight sm:text-[10px] ${done || active ? 'font-semibold text-[#315B3B]' : 'text-muted-foreground'}`}>{stage.label}</p>
                            </div>
                          );
                        })}
                      </div>
                      <p aria-live="polite" className="rounded-xl border border-[#E5EBE3] bg-white/90 px-3 py-2.5 text-xs leading-5 text-[#526052] sm:text-sm">{journeyMessage}</p>
                    </section>
                  );
                })()}

                <div className="space-y-4">
                  {purchase.status === 'accepted' && (
                    <section className="space-y-3 rounded-xl border border-[#E1E9E1] bg-white p-4" aria-live="polite">
                      <div className="flex items-start gap-3">
                        <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[#397348]" />
                        <div className="min-w-0">
                          <h3 className="font-semibold">Propostas de transporte</h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {approvedProposal || freightAgreementConfirmed
                              ? 'A proposta está aprovada e o motorista está atribuído. O pagamento e as etapas de recolha são apresentados conforme as confirmações reais da operação.'
                              : selectedProposal
                                ? 'A tua aceitação foi registada. A proposta aguarda a confirmação do fornecedor; não efectues o pagamento antes dessa confirmação.'
                                : 'O motorista apresenta o preço e a disponibilidade. Tu decides se aceitas ou recusas cada proposta.'}
                          </p>
                        </div>
                      </div>
                      {freightProposalError ? (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                          <span>Não foi possível consultar as propostas de transporte: {freightProposalError}</span>
                          <Button type="button" variant="outline" size="sm" onClick={() => void loadPurchases(true)}>Tentar novamente</Button>
                        </div>
                      ) : purchaseProposals.length === 0 ? (
                        <div className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                          Ainda não recebeste uma proposta. O fornecedor aceitou a compra e a carga está disponível para motoristas verificados. Assim que um motorista enviar o preço e a janela de recolha, a proposta aparecerá aqui.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {purchaseProposals
                            .filter((proposal) => proposal.status !== 'withdrawn')
                            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                            .map((proposal) => {
                              const pending = proposal.status === 'pending'
                              const selected = proposal.status === 'selected'
                              const approved = proposal.status === 'approved' || proposal.status === 'legacy_assigned'
                              const statusLabel = pending ? 'A aguardar a tua decisão'
                                : selected ? 'Aceite por ti · A aguardar fornecedor'
                                : approved ? 'Transporte confirmado'
                                : proposal.status === 'rejected' ? (proposal.supplier_responded_at ? 'Recusada pelo fornecedor' : 'Recusada por ti')
                                : proposal.status === 'superseded' ? 'Substituída por outra proposta'
                                : proposal.status === 'withdrawn' ? 'Retirada pelo motorista'
                                : proposal.status
                              return (
                                <article key={proposal.id} className="space-y-3 rounded-xl border p-3 sm:p-4">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="font-semibold">{proposal.driver_display_name || 'Motorista AgriLink'}</p>
                                      <p className="mt-1 text-xs text-muted-foreground">{proposal.vehicle_display_name || 'Veículo não indicado'}</p>
                                    </div>
                                    <Badge variant="outline" className={pending || selected ? 'border-[#E6D6B5] bg-[#FFF8E9] text-[#765018]' : approved ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ''}>
                                      {statusLabel}
                                    </Badge>
                                  </div>
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                                    <span className="text-2xl font-semibold tabular-nums">{Number(proposal.price).toLocaleString('pt-AO', { maximumFractionDigits: 2 })}</span>
                                    <span className="text-sm font-medium text-muted-foreground">{proposal.currency || 'Kz'}</span>
                                    <span className="text-xs text-muted-foreground">Preço {proposal.price_method === 'suggested' ? 'sugerido' : 'proposto pelo motorista'}</span>
                                  </div>
                                  <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                                    <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{proposal.origin_label} → {proposal.destination_label}</p>
                                    <p className="flex items-start gap-2"><Truck className="mt-0.5 h-4 w-4 shrink-0" />{Number(proposal.weight_kg).toLocaleString('pt-AO')} kg · {proposal.route_distance_km ? Number(proposal.route_distance_km).toLocaleString('pt-AO') + ' km' : 'Distância não indicada'}</p>
                                    <p className="flex items-start gap-2"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" />{proposal.route_duration_minutes ? (Math.round(Number(proposal.route_duration_minutes) / 60 * 10) / 10) + ' h de viagem estimadas' : 'Duração não indicada'}</p>
                                    <p className="flex items-start gap-2"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" />Recolha: {proposal.pickup_window_start ? new Date(proposal.pickup_window_start).toLocaleString('pt-AO') : 'A combinar'}{proposal.pickup_window_end ? ' – ' + new Date(proposal.pickup_window_end).toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' }) : ''}</p>
                                  </div>
                                  {pending && (
                                    <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-end">
                                      <Button type="button" variant="outline" className="min-h-11" onClick={() => void rejectFreightProposal(purchase.id, proposal.id)} disabled={busyId === purchase.id}>
                                        <XCircle className="mr-2 h-4 w-4" />Recusar proposta
                                      </Button>
                                      <Button type="button" className="min-h-11" onClick={() => void acceptFreightProposal(purchase.id, proposal.id)} disabled={busyId === purchase.id}>
                                        <CheckCircle2 className="mr-2 h-4 w-4" />{busyId === purchase.id ? 'A registar…' : 'Aceitar proposta'}
                                      </Button>
                                    </div>
                                  )}
                                  {selected && !approvedProposal && <p className="rounded-lg bg-[#FFF8E9] p-3 text-sm text-[#765018]">A tua aceitação foi registada. O fornecedor ainda tem de confirmar a atribuição; não efectues o pagamento nesta fase.</p>}
                                  {approved && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{purchase.payment_status === 'paid' ? 'A proposta está aprovada, o motorista está atribuído e o pagamento foi confirmado. A operação prossegue com a chegada do motorista, a confirmação de entrega pelo fornecedor e a recepção pelo motorista.' : 'Aceitaste a proposta. O motorista e o veículo estão atribuídos; o pagamento único à AgriLink (mercadoria + transporte) é o próximo passo obrigatório.'}</p>}
                                  {proposal.status === 'rejected' && <p className="text-sm text-muted-foreground">{proposal.supplier_responded_at ? 'O fornecedor recusou a proposta seleccionada. Podes aguardar novas propostas ou escolher outra oferta pendente.' : 'Recusaste esta proposta. A carga permanece disponível para novas propostas.'}</p>}
                                </article>
                              )
                            })}
                        </div>
                      )}
                    </section>
                  )}
                  {purchase.status === 'accepted' && (checkoutStep[purchase.id] ?? (purchase.payment_status === 'paid' ? 6 : purchase.payment_status === 'processing' ? 5 : 1)) === 1 && (
                    <section className="space-y-3">
                      <div className="rounded-xl border border-[#E1E9E1] bg-[#F6F8F5] p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#397348]">Descrição do produto</p>
                        <h3 className="mt-2 text-lg font-semibold">{purchase.product_name}</h3>
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">{purchase.product_description}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Quantidade</p><p className="mt-1 font-semibold">{Number(purchase.quantity).toLocaleString('pt-AO')} {purchase.product_unit_snapshot || 'un.'}</p></div>
                        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Entrega</p><p className="mt-1 text-sm font-semibold">{purchase.location || 'A combinar'}</p></div>
                      </div>
                      <div className="flex justify-end"><Button onClick={()=>setCheckoutStep(current=>({...current,[purchase.id]:2}))} disabled={!freightAgreementConfirmed && purchase.payment_status !== 'paid'}>Seguinte</Button></div>
                    </section>
                  )}

                  {purchase.status === 'accepted' && (checkoutStep[purchase.id] ?? 1) === 2 && (
                    <section className="space-y-3">
                      <h3 className="font-semibold">Proposta de pagamento</h3>
                      {state?.loading ? <p className="py-6 text-center text-sm text-muted-foreground">A calcular os valores…</p>
                      : state?.summary ? (
                        <>
                          <div className="space-y-2 rounded-xl border p-4">
                            <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">Produto</span><strong>{money(Number(state.summary.product_total || 0),state.summary.currency || 'AOA')}</strong></div>
                            <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">Transporte</span><strong>{money(Number(state.summary.freight_total || 0),state.summary.currency || 'AOA')}</strong></div>
                            <div className="border-t pt-3"><div className="flex justify-between gap-3"><span className="font-semibold">Total</span><strong className="text-lg text-[#176B3A]">{money(Number(state.summary.total || 0),state.summary.currency || 'AOA')}</strong></div></div>
                          </div>
                          {!state.summary.payment_ready && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{checkoutReasonLabel(state.summary.reason)}</p>}
                        </>
                      ) : (
                        <div className="space-y-2"><p className="text-sm text-muted-foreground">{state?.error || 'Não foi possível calcular a proposta.'}</p><Button variant="outline" onClick={()=>void openPaymentOptions(purchase)}>Tentar novamente</Button></div>
                      )}
                      <div className="flex justify-between gap-2"><Button variant="outline" onClick={()=>setCheckoutStep(current=>({...current,[purchase.id]:1}))}>Anterior</Button><Button onClick={()=>setCheckoutStep(current=>({...current,[purchase.id]:3}))} disabled={!state?.summary?.payment_ready}>Confirmar proposta</Button></div>
                    </section>
                  )}

                  {purchase.status === 'accepted' && (checkoutStep[purchase.id] ?? 1) === 3 && (
                    <section className="space-y-3">
                      <h3 className="font-semibold">Escolhe como pagar</h3>
                      <p className="text-sm text-muted-foreground">Faz um único pagamento para a conta autorizada indicada pela AgriLink. Não pagues separadamente ao fornecedor ou motorista.</p>
                      {state?.recipients?.length ? (
                        <>
                          <Label htmlFor={`recipient-${purchase.id}`}>Método de pagamento</Label>
                          <select id={`recipient-${purchase.id}`} className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={selectedRecipients[purchase.id] || ''} onChange={(event)=>setSelectedRecipients(current=>({...current,[purchase.id]:event.target.value}))}>
                            <option value="">Seleccionar método</option>
                            {state.recipients.map(recipient=><option key={recipient.id} value={recipient.id}>{recipient.channel.replace(/_/g,' ').toLocaleUpperCase('pt-AO')} · {recipient.display_name}</option>)}
                          </select>
                          <div className="flex justify-between gap-2"><Button variant="outline" onClick={()=>setCheckoutStep(current=>({...current,[purchase.id]:2}))}>Anterior</Button><Button onClick={()=>void createPayment(purchase)} disabled={!selectedRecipients[purchase.id] || busyId===purchase.id}>{busyId===purchase.id?'A preparar…':'Continuar'}</Button></div>
                        </>
                      ) : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{state?.error || 'Não existe um método de pagamento autorizado disponível para esta compra. Não transfiras dinheiro para contas externas à AgriLink.'}</p>}
                    </section>
                  )}

                  {purchase.status === 'accepted' && (checkoutStep[purchase.id] ?? 1) === 4 && draft && (
                    <section className="space-y-3">
                      <h3 className="font-semibold">Faz o pagamento</h3>
                      <div className="space-y-2 rounded-xl border border-[#E1E9E1] bg-[#F6F8F5] p-4 text-sm">
                        <p><span className="text-muted-foreground">Método:</span> <strong>{draft.channel.replace(/_/g,' ')}</strong></p>
                        <p><span className="text-muted-foreground">Destinatário:</span> <strong>{draft.recipientName}</strong></p>
                        <p><span className="text-muted-foreground">Titular:</span> <strong>{draft.accountHolder}</strong></p>
                        <p className="break-all font-mono font-semibold">{draft.accountIdentifier}</p>
                        {draft.instructions && <p className="whitespace-pre-wrap text-muted-foreground">{draft.instructions}</p>}
                      </div>
                      <p className="text-sm text-muted-foreground">Depois de transferires, confirma a operação e envia o comprovativo.</p>
                      <div><Label>Referência da transferência</Label><Input className="mt-1 min-h-11" value={proofReferences[purchase.id] || ''} onChange={event=>setProofReferences(current=>({...current,[purchase.id]:event.target.value}))} placeholder="Referência da operação"/></div>
                      <div><Label>Comprovativo obrigatório</Label><Input className="mt-1 min-h-11" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event=>setProofFiles(current=>({...current,[purchase.id]:event.target.files?.[0] ?? null}))}/><p className="mt-1 text-xs text-muted-foreground">PDF, JPG, PNG ou WebP · máximo 3 MB.</p></div>
                      {proofNotes[purchase.id] !== undefined && <div><Label>Nota (opcional)</Label><Textarea rows={2} value={proofNotes[purchase.id] || ''} onChange={event=>setProofNotes(current=>({...current,[purchase.id]:event.target.value}))}/></div>}
                      <div className="flex justify-end"><Button onClick={()=>void submitProof(purchase.id)} disabled={!proofReferences[purchase.id]?.trim() || !proofFiles[purchase.id] || busyId===purchase.id}>{busyId===purchase.id?'A enviar…':'Confirmar pagamento e submeter prova'}</Button></div>
                    </section>
                  )}

                  {purchase.status === 'accepted' && ((checkoutStep[purchase.id] ?? 1) === 5 || purchase.payment_status === 'processing') && purchase.payment_status !== 'paid' && (
                    <section aria-live="polite" className="space-y-3 rounded-xl border border-[#D9CFBA] border-l-4 border-l-[#C28A2C] bg-[#FAF8F3] p-4">
                      <div className="flex items-start gap-3">
                        <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-[#765018]"/>
                        <div><h3 className="font-semibold text-[#493719]">Aguardando confirmação do crédito</h3><p className="mt-1 text-sm leading-6 text-[#625744]">A AgriLink vai confirmar a entrada do valor na conta de destino. O comprovativo enviado serve para verificação, não confirma sozinho o recebimento.</p></div>
                      </div>
                      {proof?.proof_path && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6D6B5] bg-white/70 p-3"><span className="text-sm text-[#625744]">Comprovativo recebido · {submittedAt?.toLocaleString('pt-AO')}</span><Button size="sm" variant="outline" onClick={async()=>{try{window.open(await createMarketplacePaymentProofLink(proof.proof_path!), '_blank','noopener,noreferrer')}catch(e){toast({title:'Comprovativo indisponível',description:e instanceof Error?e.message:'Falha ao abrir ficheiro.',variant:'destructive'})}}}>Ver comprovativo</Button></div>}
                      {canEditProof && (
                        <div className="space-y-2">
                          <p className="text-xs text-[#765018]">Podes corrigir a referência ou substituir o comprovativo enquanto a revisão administrativa não começar.</p>
                          {editingProofId===purchase.id ? (
                            <div className="space-y-2 rounded-lg border border-[#E6D6B5] bg-white p-3">
                              <div><Label>Referência</Label><Input value={editReferences[purchase.id]??proof.transfer_reference??''} onChange={event=>setEditReferences(current=>({...current,[purchase.id]:event.target.value}))}/></div>
                              <div><Label>Nota</Label><Textarea rows={2} value={editNotes[purchase.id]??proof.note??''} onChange={event=>setEditNotes(current=>({...current,[purchase.id]:event.target.value}))}/></div>
                              <div><Label>Substituir ficheiro (opcional)</Label><Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event=>setEditFiles(current=>({...current,[purchase.id]:event.target.files?.[0]??null}))}/></div>
                              <div className="flex flex-wrap gap-2"><Button onClick={()=>void editPaymentProof(purchase.id)} disabled={!(editReferences[purchase.id]??proof.transfer_reference)?.trim() || busyId===purchase.id}>Guardar</Button><Button variant="outline" onClick={()=>setEditingProofId(null)}>Cancelar</Button></div>
                            </div>
                          ) : <Button size="sm" variant="outline" onClick={()=>{setEditReferences(current=>({...current,[purchase.id]:proof.transfer_reference??''}));setEditNotes(current=>({...current,[purchase.id]:proof.note??''}));setEditingProofId(purchase.id)}}>Corrigir comprovativo</Button>}
                        </div>
                      )}
                      {!proof?.proof_path && (
                        <div className="space-y-2 rounded-lg border border-[#E6D6B5] bg-white p-3">
                          <p className="text-sm text-[#765018]">Falta anexar o comprovativo desta transferência.</p>
                          <div><Label>Referência da transferência</Label><Input className="mt-1" value={proofReferences[purchase.id] ?? proof?.transfer_reference ?? ''} onChange={event=>setProofReferences(current=>({...current,[purchase.id]:event.target.value}))}/></div>
                          <div><Label>Comprovativo obrigatório</Label><Input className="mt-1" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event=>setProofFiles(current=>({...current,[purchase.id]:event.target.files?.[0] ?? null}))}/><p className="mt-1 text-xs text-muted-foreground">PDF, JPG, PNG ou WebP · máximo 3 MB.</p></div>
                          <Button onClick={()=>void submitProof(purchase.id)} disabled={!(proofReferences[purchase.id] ?? proof?.transfer_reference)?.trim() || !proofFiles[purchase.id] || busyId===purchase.id}>{busyId===purchase.id?'A enviar…':'Submeter comprovativo'}</Button>
                        </div>
                      )}
                    </section>
                  )}

                  {purchase.payment_status === 'pending' && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      Já existe um pagamento pendente para esta compra. Não faças outra transferência; aguarda a actualização da AgriLink.
                    </p>
                  )}

                  {purchase.payment_status === 'paid' && (
                    <section className="space-y-3 rounded-xl border border-emerald-200 p-4">
                      <p className="flex items-center gap-2 font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4"/>Pagamento confirmado</p>
                      {confirmedPaymentReceiptIds.includes(purchase.id) && <Button variant="outline" size="sm" onClick={()=>void downloadPaymentReceipt(purchase.id)} disabled={busyId===purchase.id}><FileText className="mr-2 h-4 w-4"/>Descarregar recibo AgriLink</Button>}
                      {receipt && <Button variant="outline" size="sm" onClick={() => setJourneyLoadId(receipt.id)}>Acompanhar operação completa</Button>}
                      {receipt && (receipt.buyer_receipt_confirmed_at ? (
                        <p className="text-sm text-emerald-800">Recepção confirmada. Entrega concluída.</p>
                      ) : receipt.status === 'delivered' && receipt.evidence_submitted && receipt.driver_delivery_confirmed_at ? (
                        <div className="space-y-3">
                          <p className="text-sm font-semibold">Confirma que recebeste o produto</p>
                          {receipt.evidence?.photo_url && <a href={receipt.evidence.photo_url} target="_blank" rel="noreferrer"><img src={receipt.evidence.photo_url} alt="Prova de entrega" className="max-h-48 w-full rounded-lg border object-cover"/></a>}
                          <p className="text-xs text-muted-foreground">Recebido por {receipt.evidence?.recipient_name} · {receipt.evidence?.delivered_at ? new Date(receipt.evidence.delivered_at).toLocaleString('pt-AO') : ''}</p>
                          <Button onClick={()=>void confirmReceipt(purchase.id,receipt.id)} disabled={busyId===purchase.id}>{busyId===purchase.id?'A confirmar…':'Confirmar recepção'}</Button>
                        </div>
                      ) : <p className="text-sm text-muted-foreground">Aguardando a confirmação de entrega do motorista.</p>)}
                      {receipt?.buyer_receipt_confirmed_at && receipt.driver_id && <PurchaseReviewPanel preOrderId={purchase.id} driverId={receipt.driver_id}/>}
                    </section>
                  )}

                  {purchase.payment_status !== 'paid' && purchase.status !== 'accepted' && <p className="rounded-lg border p-3 text-sm text-muted-foreground">{purchase.status === 'pending' || purchase.status === 'aguardando' ? 'O fornecedor ainda não aceitou a compra. Não precisas de pagar nesta fase.' : 'Consulta o estado da compra. Não efectues pagamentos fora das instruções oficiais da AgriLink.'}</p>}
                  {openPurchaseId === purchase.id && <PurchaseP2PDisputePanel preOrderId={purchase.id}/>}
                  {openPurchaseId === purchase.id && <PurchaseConversationLinks preOrderId={purchase.id}/>}
                  {journeyLoadId && receipt?.id === journeyLoadId && receipt.journeyState && <MarketplaceJourneyDialog
                    open
                    onOpenChange={open => { if (!open) setJourneyLoadId(null); }}
                    role="buyer"
                    freightLoadId={receipt.id}
                    preOrderId={purchase.id}
                    onRefresh={refreshJourney}
                    title={purchase.product_name}
                    reference={`Compra ${purchase.id.slice(0, 8)} · ${Number(purchase.quantity).toLocaleString('pt-AO')} ${purchase.product_unit_snapshot || 'unidades'}`}
                    status={logisticsStatusLabel(receipt)}
                    state={receipt.journeyState}
                    paymentStatus={purchase.payment_status}
                  >
                    <div className="space-y-3">
                      {receipt.status === 'in_transit' && receipt.journeyState?.inTransit && !receipt.journeyState.deliveryEvidence ? <BuyerFreightTracking load={receipt}/> : <p className="text-sm text-muted-foreground">Acompanha as acções do fornecedor e do motorista. Só confirma a recepção depois de verificares o produto entregue.</p>}
                      {receipt.status === 'delivered' && receipt.evidence_submitted && receipt.driver_delivery_confirmed_at && !receipt.buyer_receipt_confirmed_at && <Button onClick={() => void confirmReceipt(purchase.id, receipt.id)} disabled={busyId === purchase.id}>{busyId === purchase.id ? 'A confirmar…' : 'Confirmar recepção do produto'}</Button>}
                      {receipt.buyer_receipt_confirmed_at && <p className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Recepção confirmada. A operação está concluída.</p>}
                    </div>
                  </MarketplaceJourneyDialog>}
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
