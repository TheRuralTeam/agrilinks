import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ShoppingBag,
  CreditCard,
  Clock3,
  CheckCircle2,
  AlertCircle,
  MapPin,
  RefreshCw,
  FileText,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { toast } from '../hooks/use-toast';
import { FONT, T } from '../lib/brand';
import {
  getMarketplaceCheckoutSummary,
  getMarketplacePaymentRecipients,
  createAuthorizedRecipientPaymentIntent,
  submitAuthorizedRecipientPaymentProof,
  confirmFreightReceipt,
  type MarketplaceCheckoutSummary,
  type AuthorizedPaymentRecipient,
} from '../features/marketplace/marketplaceCheckoutService';
import {
  downloadConfirmedPaymentReceipt,
  fetchConfirmedPaymentReceiptIds,
} from '../features/orders/confirmedPaymentReceipt';

type Purchase = {
  id: string;
  product_id: string;
  cart_order_id: string | null;
  requested_delivery_date: string | null;
  quantity: number;
  location: string | null;
  status: string;
  payment_status: string | null;
  total_price: number | null;
  created_at: string;
  product_name: string;
};
type CheckoutState = {
  summary: MarketplaceCheckoutSummary | null;
  recipients: AuthorizedPaymentRecipient[];
  loading: boolean;
  error: string | null;
};
type FreightReceiptState = {
  id: string;
  status: string;
  driver_delivery_confirmed_at: string | null;
  buyer_receipt_confirmed_at: string | null;
  evidence_submitted: boolean;
};
type PaymentDraft = {
  intentId: string;
  recipientName: string;
  accountIdentifier: string;
  channel: string;
  accountHolder: string;
  instructions: string | null;
};

const money = (amount: number, currency = 'AOA') =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(
    amount
  );

const purchaseStatus = (status: string) =>
  ({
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
  })[status] || status;

const paymentStatus = (status: string | null) =>
  ({
    unpaid: 'Pagamento por iniciar',
    pending: 'Pagamento em validação',
    processing: 'Pagamento em validação',
    paid: 'Pago',
    failed: 'Pagamento não concluído',
    cancelled: 'Pagamento cancelado',
    expired: 'Tentativa expirada',
    refunded: 'Reembolsado',
  })[status || 'unpaid'] ||
  status ||
  'Não iniciado';

const checkoutReasonLabel = (reason: string | null | undefined) =>
  ({
    WAITING_FREIGHT_QUOTE: 'A aguardar a proposta de transporte do motorista.',
    WAITING_FREIGHT_NEGOTIATION:
      'O pagamento só será aberto depois de aprovares o preço do transporte proposto pelo motorista.',
    WAITING_PAYMENT_PROVIDER:
      'A AgriLink ainda não configurou um meio de pagamento para esta compra.',
    WAITING_PAYMENT_RECIPIENT:
      'A AgriLink ainda não configurou um beneficiário autorizado para transferência manual.',
    WAITING_FREIGHT: 'A aguardar confirmação do transporte.',
  })[reason || ''] ||
  reason ||
  'O checkout ainda não está pronto. Aguarda a confirmação das condições.';

export default function MyPurchases() {
  const { user, userProfile } = useAuth();
  const navigate = useNavigate();
  const { purchaseId } = useParams<{ purchaseId?: string }>();
  const purchaseHistoryPath =
    String(userProfile?.user_type ?? '').toLowerCase() === 'comprador' ? '/minhas-compras' : '/app';
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<Record<string, CheckoutState>>({});
  const [selectedRecipients, setSelectedRecipients] = useState<Record<string, string>>({});
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentDraft>>({});
  const [proofReferences, setProofReferences] = useState<Record<string, string>>({});
  const [proofNotes, setProofNotes] = useState<Record<string, string>>({});
  const [receiptStates, setReceiptStates] = useState<Record<string, FreightReceiptState>>({});
  const [confirmedPaymentReceiptIds, setConfirmedPaymentReceiptIds] = useState<string[]>([]);
  const [paymentReceiptEligibilityError, setPaymentReceiptEligibilityError] = useState<
    string | null
  >(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadPurchases = useCallback(
    async (quiet = false) => {
      if (!user?.id) {
        setPurchases([]);
        setConfirmedPaymentReceiptIds([]);
        setLoading(false);
        return;
      }
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        let purchasesQuery = (supabase as any)
          .from('pre_orders')
          .select(
            'id,product_id,cart_order_id,requested_delivery_date,quantity,location,status,payment_status,total_price,created_at'
          )
          .eq('user_id', user.id)
          .is('deleted_at', null);
        if (purchaseId) purchasesQuery = purchasesQuery.eq('id', purchaseId);
        const { data, error } = await purchasesQuery.order('created_at', { ascending: false });
        if (error) throw error;

        const rows = (data ?? []) as Purchase[];
        try {
          setConfirmedPaymentReceiptIds(await fetchConfirmedPaymentReceiptIds());
          setPaymentReceiptEligibilityError(null);
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : 'Não foi possível verificar a reconciliação bancária.';
          setConfirmedPaymentReceiptIds([]);
          setPaymentReceiptEligibilityError(message);
          toast({
            title: 'Não foi possível verificar a disponibilidade dos comprovativos',
            description: message,
            variant: 'destructive',
          });
        }
        const purchaseIds = rows.map((row) => row.id);
        if (purchaseIds.length) {
          const { data: freightLoads, error: freightError } = await supabase
            .from('freight_loads')
            .select(
              'id,pre_order_id,status,driver_delivery_confirmed_at,buyer_receipt_confirmed_at'
            )
            .in('pre_order_id', purchaseIds)
            .order('created_at', { ascending: false });
          if (freightError) throw freightError;

          const loadRows = freightLoads ?? [];
          const loadIds = loadRows.map((load) => load.id);
          let evidenceLoadIds = new Set<string>();
          if (loadIds.length) {
            const { data: evidenceRows, error: evidenceError } = await supabase
              .from('freight_delivery_evidence')
              .select('freight_load_id')
              .in('freight_load_id', loadIds);
            if (evidenceError) throw evidenceError;
            evidenceLoadIds = new Set((evidenceRows ?? []).map((row) => row.freight_load_id));
          }
          setReceiptStates(
            Object.fromEntries(
              loadRows.map((load) => [
                load.pre_order_id,
                {
                  id: load.id,
                  status: load.status,
                  driver_delivery_confirmed_at: load.driver_delivery_confirmed_at,
                  buyer_receipt_confirmed_at: load.buyer_receipt_confirmed_at,
                  evidence_submitted: evidenceLoadIds.has(load.id),
                },
              ])
            )
          );
        } else {
          setReceiptStates({});
        }
        const productIds: string[] = [
          ...new Set<string>(rows.map((row) => String(row.product_id)).filter(Boolean)),
        ];
        let productNames: Record<string, string> = {};
        if (productIds.length) {
          const { data: products, error: productsError } = await supabase
            .from('products')
            .select('id,product_type')
            .in('id', productIds);
          if (productsError) throw productsError;
          productNames = Object.fromEntries(
            (products ?? []).map((product) => [product.id, product.product_type || 'Produto'])
          );
        }
        setPurchases(
          rows.map((row) => ({
            ...row,
            product_name: productNames[row.product_id] || 'Produto',
          })) as Purchase[]
        );
      } catch (error: any) {
        const message =
          'Não foi possível consultar o histórico de compras. Verifique a ligação e tente novamente.';
        setLoadError(message);
        toast({
          title: 'Não foi possível carregar as compras',
          description: message,
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [purchaseId, user?.id]
  );

  useEffect(() => {
    void loadPurchases();
  }, [loadPurchases]);

  useEffect(() => {
    let refreshTimer: number | undefined;
    const refreshOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadPurchases(true), 250);
    };

    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.clearTimeout(refreshTimer);
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [loadPurchases]);

  const openPaymentOptions = async (purchase: Purchase) => {
    setCheckout((current) => ({
      ...current,
      [purchase.id]: { summary: null, recipients: [], loading: true, error: null },
    }));
    try {
      const [summary, recipients] = await Promise.all([
        getMarketplaceCheckoutSummary(purchase.id),
        getMarketplacePaymentRecipients(purchase.id),
      ]);
      setCheckout((current) => ({
        ...current,
        [purchase.id]: {
          summary,
          recipients: recipients ?? [],
          loading: false,
          error: null,
        },
      }));
      if (!summary?.payment_ready) {
        toast({
          title: 'Pagamento ainda não disponível',
          description: checkoutReasonLabel(summary?.reason),
        });
      }
    } catch (error: any) {
      setCheckout((current) => ({
        ...current,
        [purchase.id]: {
          summary: null,
          recipients: [],
          loading: false,
          error: error?.message || 'Não foi possível consultar o pagamento.',
        },
      }));
      toast({
        title: 'Pagamento indisponível',
        description: error?.message || 'Não foi possível consultar as opções de pagamento.',
        variant: 'destructive',
      });
    }
  };

  const createPayment = async (purchase: Purchase) => {
    const state = checkout[purchase.id];
    const recipientId = selectedRecipients[purchase.id];
    if (!recipientId || !state?.summary?.payment_ready) return;
    setBusyId(purchase.id);
    try {
      const intent = await createAuthorizedRecipientPaymentIntent(purchase.id, recipientId);
      const recipient = state.recipients.find((item) => item.id === recipientId);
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
      }));
      toast({
        title: 'Instruções de pagamento preparadas',
        description: 'Usa os dados apresentados e comunica a transferência quando terminares.',
      });
      await loadPurchases(true);
    } catch (error: any) {
      toast({
        title: 'Não foi possível preparar o pagamento',
        description: error?.message || 'Verifica se a compra continua elegível.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const submitProof = async (purchaseId: string) => {
    const draft = paymentDrafts[purchaseId];
    const reference = proofReferences[purchaseId]?.trim();
    if (!draft || !reference) {
      toast({
        title: 'Falta a referência',
        description: 'Introduz a referência real da transferência para comunicar o pagamento.',
        variant: 'destructive',
      });
      return;
    }
    setBusyId(purchaseId);
    try {
      await submitAuthorizedRecipientPaymentProof(
        draft.intentId,
        reference,
        proofNotes[purchaseId]?.trim() || undefined
      );
      toast({
        title: 'Pagamento comunicado',
        description:
          'A operação foi enviada para validação. O estado será actualizado após confirmação.',
      });
      setPaymentDrafts((current) => {
        const next = { ...current };
        delete next[purchaseId];
        return next;
      });
      await loadPurchases(true);
    } catch (error: any) {
      toast({
        title: 'Não foi possível comunicar o pagamento',
        description: error?.message || 'Confirma a referência e tenta novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const confirmReceipt = async (purchaseId: string, freightLoadId: string) => {
    setBusyId(purchaseId);
    try {
      await confirmFreightReceipt(freightLoadId);
      toast({
        title: 'Recepção confirmada',
        description:
          'A entrega ficou concluída e a libertação do pagamento pode seguir o seu fluxo.',
      });
      await loadPurchases(true);
    } catch (error: any) {
      toast({
        title: 'Não foi possível confirmar a recepção',
        description:
          error?.message || 'Confirma que o produto foi entregue antes de tentar novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const downloadPaymentReceipt = async (purchaseId: string) => {
    setBusyId(purchaseId);
    try {
      await downloadConfirmedPaymentReceipt(purchaseId);
    } catch (error) {
      toast({
        title: 'Comprovativo ainda indisponível',
        description:
          error instanceof Error
            ? error.message
            : 'Só é emitido após confirmação e reconciliação bancária.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (loading)
    return (
      <main
        role="status"
        className="min-h-screen p-6 text-sm text-muted-foreground"
        style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}
      >
        A carregar as tuas compras…
      </main>
    );

  return (
    <main
      className="min-h-screen space-y-6 p-4 md:p-6"
      style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}
    >
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4 pb-2">
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/app')}
              className="mb-2 -ml-2 min-h-11"
            >
              <ArrowLeft className="mr-2 h-4 w-4" /> Voltar ao início
            </Button>
            <p className="text-sm font-semibold text-muted-foreground">
              AgriLink · Área do comprador
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">
              {purchaseId ? 'Finalizar compra' : 'As minhas compras'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {purchaseId
                ? 'Acompanha esta compra individual. O pagamento só fica disponível após a confirmação do fornecedor e das condições de entrega.'
                : 'Consulta cada pré-compra individual, acompanha a confirmação do fornecedor e vê as instruções de pagamento autorizadas.'}
            </p>
          </div>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => void loadPurchases(true)}
            disabled={refreshing}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Actualizar
          </Button>
        </header>

        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="rounded-xl border-0 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <ShoppingBag className="h-5 w-5 text-primary" />
              <div>
                <p className="text-2xl font-extrabold">{loadError ? '—' : purchases.length}</p>
                <p className="text-sm text-muted-foreground">Compras no histórico</p>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-xl border-0 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <Clock3 className="h-5 w-5 text-primary" />
              <div>
                <p className="text-2xl font-extrabold">
                  {loadError
                    ? '—'
                    : purchases.filter(
                        (p) => p.status === 'accepted' && p.payment_status !== 'paid'
                      ).length}
                </p>
                <p className="text-sm text-muted-foreground">A aguardar pagamento</p>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-xl border-0 shadow-none">
            <CardContent className="flex items-center gap-3 p-4">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              <div>
                <p className="text-2xl font-extrabold">
                  {loadError
                    ? '—'
                    : purchases.filter(
                        (p) => p.payment_status === 'paid' || p.status === 'completed'
                      ).length}
                </p>
                <p className="text-sm text-muted-foreground">Pagas ou concluídas</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {loadError ? (
          <Card role="alert" className="rounded-xl border-0 shadow-none">
            <CardContent className="flex flex-col items-center py-10 text-center">
              <AlertCircle className="mb-3 h-9 w-9 text-destructive" />
              <h2 className="font-semibold">Não foi possível carregar as compras</h2>
              <p className="mt-2 max-w-md break-words text-sm text-muted-foreground">{loadError}</p>
              <Button
                className="mt-4 min-h-11"
                variant="outline"
                onClick={() => void loadPurchases(true)}
                disabled={refreshing}
              >
                {refreshing ? 'A actualizar…' : 'Tentar novamente'}
              </Button>
            </CardContent>
          </Card>
        ) : purchases.length === 0 ? (
          <Card className="rounded-xl border-0 shadow-none">
            <CardContent className="flex flex-col items-center py-12 text-center">
              <ShoppingBag className="mb-3 h-10 w-10 text-primary" />
              <h2 className="font-extrabold">
                {purchaseId ? 'Compra não encontrada' : 'Ainda não tens compras'}
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                {purchaseId
                  ? 'Esta compra não existe, não pertence à tua conta ou já não está disponível.'
                  : 'Quando enviares um pedido individual no marketplace, ele aparecerá aqui para acompanhares a resposta do fornecedor e o pagamento.'}
              </p>
              <Button
                className="mt-4 min-h-11"
                onClick={() => navigate(purchaseId ? purchaseHistoryPath : '/app')}
              >
                {purchaseId
                  ? purchaseHistoryPath === '/minhas-compras'
                    ? 'Voltar às minhas compras'
                    : 'Voltar ao marketplace'
                  : 'Explorar marketplace'}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {purchases.map((purchase) => {
              const state = checkout[purchase.id];
              const draft = paymentDrafts[purchase.id];
              const receipt = receiptStates[purchase.id];
              const canStartPayment =
                purchase.status === 'accepted' &&
                ['unpaid', 'failed', null].includes(purchase.payment_status);
              return (
                <Card key={purchase.id} className="rounded-xl border-0 shadow-none">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-base">{purchase.product_name}</CardTitle>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Compra #{purchase.id.slice(0, 8)} ·{' '}
                          {new Date(purchase.created_at).toLocaleDateString('pt-AO')}
                        </p>
                        {purchase.cart_order_id && (
                          <p className="mt-1 text-sm font-medium text-primary">
                            Encomenda agrupada #{purchase.cart_order_id.slice(0, 8)}
                          </p>
                        )}
                        {purchase.requested_delivery_date && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            Entrega solicitada:{' '}
                            {new Date(
                              `${purchase.requested_delivery_date}T12:00:00`
                            ).toLocaleDateString('pt-AO')}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          className="text-sm"
                          variant={purchase.status === 'accepted' ? 'default' : 'outline'}
                        >
                          {purchaseStatus(purchase.status)}
                        </Badge>
                        <Badge
                          className="text-sm"
                          variant={purchase.payment_status === 'paid' ? 'default' : 'secondary'}
                        >
                          {paymentStatus(purchase.payment_status)}
                        </Badge>
                        {!purchaseId && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-h-11"
                            onClick={() => navigate(`/pagamento/${purchase.id}`)}
                          >
                            Abrir compra
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
                      <div>
                        <p className="text-sm text-muted-foreground">Quantidade</p>
                        <p className="font-semibold">
                          {Number(purchase.quantity).toLocaleString('pt-AO')} unidades de venda
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">Total registado</p>
                        <p className="font-semibold">{money(Number(purchase.total_price || 0))}</p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">Local de entrega</p>
                        <p className="flex items-center gap-1 font-medium">
                          <MapPin className="h-4 w-4 shrink-0" />
                          {purchase.location || 'A combinar'}
                        </p>
                      </div>
                    </div>

                    {canStartPayment && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/20">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <p className="font-semibold">Próximo passo: confirmar o pagamento</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                              As instruções são mostradas apenas quando existe um destinatário de
                              pagamento autorizado e o checkout confirma que esta compra está
                              pronta.
                            </p>
                          </div>
                        </div>
                        <Button
                          className="mt-3 min-h-11"
                          onClick={() => void openPaymentOptions(purchase)}
                          disabled={state?.loading || busyId === purchase.id}
                        >
                          <CreditCard className="mr-2 h-4 w-4" />
                          {state?.loading ? 'A consultar…' : 'Consultar opções de pagamento'}
                        </Button>
                        {state?.error && (
                          <p className="mt-2 text-sm text-destructive">{state.error}</p>
                        )}
                        {state?.summary && (
                          <div className="mt-4 space-y-3">
                            <div className="grid gap-2 sm:grid-cols-3">
                              <div className="rounded-md border bg-background p-3">
                                <p className="text-sm text-muted-foreground">Produtos</p>
                                <p className="font-semibold">
                                  {money(
                                    Number(state.summary.product_total || 0),
                                    state.summary.currency || 'AOA'
                                  )}
                                </p>
                              </div>
                              <div className="rounded-md border bg-background p-3">
                                <p className="text-sm text-muted-foreground">Transporte</p>
                                <p className="font-semibold">
                                  {money(
                                    Number(state.summary.freight_total || 0),
                                    state.summary.currency || 'AOA'
                                  )}
                                </p>
                              </div>
                              <div className="rounded-md border bg-background p-3">
                                <p className="text-sm text-muted-foreground">Total do checkout</p>
                                <p className="font-semibold">
                                  {money(
                                    Number(state.summary.total || 0),
                                    state.summary.currency || 'AOA'
                                  )}
                                </p>
                              </div>
                            </div>
                            {!state.summary.payment_ready && (
                              <p className="rounded-md border p-3 text-sm text-muted-foreground">
                                {checkoutReasonLabel(state.summary.reason)}
                              </p>
                            )}
                            {state.summary.payment_ready && (
                              <div className="space-y-2 rounded-md border bg-background p-3">
                                <div>
                                  <p className="font-semibold">
                                    Pagamento por transferência manual
                                  </p>
                                  <p className="mt-1 text-sm text-muted-foreground">
                                    Nesta primeira fase, os pagamentos são confirmados por
                                    reconciliação bancária independente. Não será iniciada uma
                                    cobrança automática por gateway.
                                  </p>
                                </div>
                              </div>
                            )}
                            {state.summary.payment_ready && state.recipients.length === 0 && (
                              <p className="rounded-md border p-3 text-sm text-muted-foreground">
                                Não há beneficiário activo para transferência manual. Não transfiras
                                dinheiro para dados recebidos fora da AgriLink.
                              </p>
                            )}
                            {state.summary.payment_ready && state.recipients.length > 0 && (
                              <div className="space-y-3 rounded-md border bg-background p-3">
                                <Label>Escolhe o método e destinatário autorizado</Label>
                                <select
                                  className="min-h-11 w-full rounded-md border bg-background px-3 text-sm"
                                  value={selectedRecipients[purchase.id] || ''}
                                  onChange={(event) =>
                                    setSelectedRecipients((current) => ({
                                      ...current,
                                      [purchase.id]: event.target.value,
                                    }))
                                  }
                                >
                                  <option value="">Seleccionar opção</option>
                                  {state.recipients.map((recipient) => (
                                    <option key={recipient.id} value={recipient.id}>
                                      {recipient.display_name} ·{' '}
                                      {recipient.channel.replace(/_/g, ' ')}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  className="min-h-11"
                                  onClick={() => void createPayment(purchase)}
                                  disabled={
                                    !selectedRecipients[purchase.id] ||
                                    busyId === purchase.id ||
                                    Boolean(paymentDrafts[purchase.id])
                                  }
                                >
                                  {busyId === purchase.id
                                    ? 'A preparar…'
                                    : paymentDrafts[purchase.id]
                                      ? 'Instruções já geradas'
                                      : 'Gerar instruções seguras'}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {draft && (
                      <div className="space-y-3 rounded-lg border p-4">
                        <div>
                          <p className="font-semibold">Instruções de pagamento</p>
                          <p className="text-sm text-muted-foreground">
                            Método: {draft.channel.replace(/_/g, ' ')}
                          </p>
                          <p className="mt-1 text-sm">
                            Destinatário: <strong>{draft.recipientName}</strong>
                          </p>
                          <p className="text-sm">
                            Titular: <strong>{draft.accountHolder}</strong>
                          </p>
                          <p className="mt-1 break-all font-mono text-sm">
                            {draft.accountIdentifier}
                          </p>
                          {draft.instructions && (
                            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                              {draft.instructions}
                            </p>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Confirma o nome e os dados no canal de pagamento escolhido. Depois da
                          transferência, regista a referência abaixo. A compra só será marcada como
                          paga após validação.
                        </p>
                        <div>
                          <Label>Referência real da transferência</Label>
                          <Input
                            className="min-h-11"
                            value={proofReferences[purchase.id] || ''}
                            onChange={(event) =>
                              setProofReferences((current) => ({
                                ...current,
                                [purchase.id]: event.target.value,
                              }))
                            }
                            placeholder="Referência / comprovativo da operação"
                          />
                        </div>
                        <div>
                          <Label>Nota opcional</Label>
                          <Textarea
                            value={proofNotes[purchase.id] || ''}
                            onChange={(event) =>
                              setProofNotes((current) => ({
                                ...current,
                                [purchase.id]: event.target.value,
                              }))
                            }
                            placeholder="Informação adicional para a validação"
                            rows={2}
                          />
                        </div>
                        <Button
                          className="min-h-11"
                          onClick={() => void submitProof(purchase.id)}
                          disabled={!proofReferences[purchase.id]?.trim() || busyId === purchase.id}
                        >
                          {busyId === purchase.id ? 'A enviar…' : 'Comunicar pagamento'}
                        </Button>
                      </div>
                    )}

                    {purchase.status === 'accepted' &&
                      purchase.payment_status === 'pending' &&
                      !draft && (
                        <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground">
                          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
                          Existe um pagamento pendente de confirmação. Não inicies outra
                          transferência; consulta o estado novamente mais tarde ou contacta o
                          suporte AgriLink.
                        </p>
                      )}
                    {purchase.status === 'accepted' &&
                      purchase.payment_status === 'processing' &&
                      !draft && (
                        <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground">
                          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />O pagamento foi comunicado e
                          está em validação pela AgriLink.
                        </p>
                      )}
                    {purchase.status !== 'accepted' && purchase.payment_status !== 'paid' && (
                      <p className="flex items-start gap-2 rounded-md border p-3 text-sm text-muted-foreground">
                        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
                        {purchase.status === 'pending' || purchase.status === 'aguardando'
                          ? 'O fornecedor ainda não aceitou a pré-compra. Não é necessário pagar nesta fase.'
                          : 'Consulta o estado acima. Não efectues pagamentos adicionais sem instruções oficiais na plataforma.'}
                      </p>
                    )}
                    {purchase.payment_status === 'paid' && (
                      <div className="space-y-2 rounded-md border border-emerald-200 p-3">
                        <p className="flex items-center gap-2 text-sm">
                          <CheckCircle2 className="h-4 w-4" />
                          Pagamento confirmado pela AgriLink.
                        </p>
                        {confirmedPaymentReceiptIds.includes(purchase.id) ? (
                          <>
                            <p className="text-sm text-muted-foreground">
                              Crédito bancário reconciliado. O comprovativo AgriLink está
                              disponível; a conta de destino aparece mascarada.
                            </p>
                            <Button
                              variant="outline"
                              size="sm"
                              className="min-h-11"
                              onClick={() => void downloadPaymentReceipt(purchase.id)}
                              disabled={busyId === purchase.id}
                            >
                              <FileText className="mr-2 h-4 w-4" />
                              {busyId === purchase.id
                                ? 'A gerar…'
                                : 'Descarregar comprovativo confirmado'}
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
                    {purchase.payment_status === 'paid' &&
                      receipt &&
                      (receipt.buyer_receipt_confirmed_at ? (
                        <p className="flex items-center gap-2 rounded-md border border-emerald-200 p-3 text-sm">
                          <CheckCircle2 className="h-4 w-4" />
                          Recepção confirmada. A entrega está concluída.
                        </p>
                      ) : receipt.status === 'delivered' &&
                        receipt.evidence_submitted &&
                        receipt.driver_delivery_confirmed_at ? (
                        <div className="rounded-lg border p-4">
                          <p className="font-semibold">Confirmar recepção do produto</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            O motorista informou a entrega e apresentou a prova. Confirma apenas
                            depois de receberes os produtos.
                          </p>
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
                      ))}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
