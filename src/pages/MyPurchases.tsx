import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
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
  Check,
  Hourglass,
  X,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { toast } from '../hooks/use-toast';
import { FONT, R, T } from '../lib/brand';
import {
  getMarketplaceCheckoutSummary,
  getMarketplacePaymentRecipients,
  createAuthorizedRecipientPaymentIntent,
  submitAuthorizedRecipientPaymentProofWithFile,
  confirmFreightReceipt,
  type MarketplaceCheckoutSummary,
  type AuthorizedPaymentRecipient,
} from '../features/marketplace/marketplaceCheckoutService';
import {
  initiateUnitelBuyGoodsPayment,
  checkUnitelBuyGoodsPaymentStatus,
  type UnitelBuyGoodsInitiation,
  type UnitelBuyGoodsStatus,
} from '../features/marketplace/unitelBuyGoodsService';
import {
  downloadConfirmedPaymentReceipt,
  fetchConfirmedPaymentReceiptIds,
} from '../features/orders/confirmedPaymentReceipt';
import { downloadFreightEvidenceReceipt } from '../features/freight/freightEvidenceReceipt';
import PurchaseReviewPanel from '../features/marketplace/PurchaseReviewPanel';
import {
  fetchMyFreightProposals,
  selectFreightProposal,
  rejectFreightProposalByBuyer,
  type FreightProposal,
} from '../features/freight/freightProposalService';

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
  driver_id: string | null;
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
type PurchaseFilter = 'all' | 'awaiting' | 'done';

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

const freightProposalStatusLabel = (status: string) =>
  ({
    pending: 'Disponível para escolha',
    selected: 'Escolhida pelo comprador · a confirmar atribuição',
    approved: 'Motorista confirmado · pronto para pagamento',
    legacy_assigned: 'Motorista atribuído · pronto para pagamento',
    rejected: 'Proposta não aprovada',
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
      'O pagamento só será aberto depois de escolheres uma proposta de transporte.',
    WAITING_PAYMENT_PROVIDER:
      'A AgriLink ainda não configurou um meio de pagamento para esta compra.',
    WAITING_PAYMENT_RECIPIENT:
      'A AgriLink ainda não configurou um beneficiário autorizado para transferência manual.',
    WAITING_FREIGHT: 'A aguardar confirmação do transporte.',
  })[reason || ''] ||
  reason ||
  'O checkout ainda não está pronto. Aguarda a confirmação das condições.';

/* Último passo concluído da linha de progresso (-1 = compra encerrada sem sucesso) */
const TIMELINE_STEPS = ['Pedido', 'Aceite', 'Pago', 'Transporte', 'Entregue'];
const timelineProgress = (purchase: Purchase, receipt?: FreightReceiptState): number => {
  if (['rejected', 'cancelled', 'expired'].includes(purchase.status)) return -1;
  let done = 0;
  if (['accepted', 'processing', 'shipped', 'delivered', 'completed'].includes(purchase.status))
    done = 1;
  if (purchase.payment_status === 'paid') done = 2;
  if (
    purchase.payment_status === 'paid' &&
    (receipt?.status === 'in_transit' ||
      receipt?.status === 'delivered' ||
      purchase.status === 'shipped')
  )
    done = 3;
  if (receipt?.buyer_receipt_confirmed_at || purchase.status === 'completed') done = 4;
  return done;
};

/* ─────────── Estilos de marca (iguais às páginas de referência) ─────────── */

const fieldStyle: CSSProperties = {
  height: 48,
  borderRadius: R.button,
  border: '2px solid transparent',
  padding: '0 14px',
  fontFamily: 'inherit',
  fontSize: 15,
  outline: 'none',
  background: T.g50,
  color: T.ink,
  width: '100%',
  transition: 'border-color .2s ease, background .2s ease',
};
const focusOn = (e: FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = T.g600;
};
const focusOff = (e: FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = 'transparent';
};

const Block = ({
  children,
  gap = 16,
  index = 0,
}: {
  children: ReactNode;
  gap?: number;
  index?: number;
}) => (
  <section
    className="mp-card"
    style={{
      background: T.white,
      borderRadius: R.md,
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap,
      animation: `mpIn .45s ease-out ${Math.min(index, 8) * 70}ms both`,
    }}
  >
    {children}
  </section>
);

/* Conteúdo que aparece com deslize suave quando surge (opções de pagamento, instruções…) */
const Reveal = ({ children }: { children: ReactNode }) => (
  <div className="mp-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
    {children}
  </div>
);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <label style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>{label}</label>
    {children}
  </div>
);

const Btn = ({
  children,
  onClick,
  disabled,
  loading,
  icon,
  variant = 'primary',
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  variant?: 'primary' | 'soft';
  type?: 'button' | 'submit';
}) => (
  <button
    type={type}
    className="mp-press"
    onClick={onClick}
    disabled={disabled}
    aria-busy={loading || undefined}
    style={{
      minHeight: 48,
      padding: '0 18px',
      border: 0,
      borderRadius: R.button,
      fontFamily: 'inherit',
      fontSize: 14.5,
      fontWeight: variant === 'primary' ? 800 : 700,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      cursor: disabled ? (loading ? 'wait' : 'not-allowed') : 'pointer',
      opacity: disabled && !loading ? 0.55 : 1,
      background: variant === 'primary' ? T.g600 : T.g50,
      color: variant === 'primary' ? T.white : T.g900,
    }}
  >
    {loading ? (
      <span
        className="mp-spin"
        aria-hidden="true"
        style={{
          width: 16,
          height: 16,
          borderRadius: '50%',
          border: '2px solid currentColor',
          borderTopColor: 'transparent',
        }}
      />
    ) : (
      icon
    )}
    {children}
  </button>
);

const Pill = ({
  children,
  strong,
  attention,
}: {
  children: ReactNode;
  strong?: boolean;
  attention?: boolean;
}) => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 8,
      minHeight: 30,
      padding: '0 12px',
      borderRadius: 999,
      fontSize: 13,
      fontWeight: 700,
      background: strong ? T.g600 : T.g50,
      color: strong ? T.white : T.g900,
      transition: 'background .3s ease, color .3s ease',
    }}
  >
    {attention && (
      <span
        className="mp-dot"
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: '50%', background: '#E8A317', flexShrink: 0 }}
      />
    )}
    {children}
  </span>
);

const Notice = ({
  icon: Icon,
  tone = 'neutral',
  children,
}: {
  icon?: LucideIcon;
  tone?: 'neutral' | 'warn' | 'ok' | 'error';
  children: ReactNode;
}) => {
  const palette = {
    neutral: { bg: T.g50, fg: T.mid, icon: T.g600 },
    ok: { bg: T.g50, fg: T.g900, icon: T.g600 },
    warn: { bg: '#FFF6E0', fg: '#7A4A06', icon: '#7A4A06' },
    error: { bg: '#FDECE8', fg: '#B8341E', icon: '#B8341E' },
  }[tone];
  return (
    <div
      className="mp-reveal"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        padding: '12px 14px',
        borderRadius: R.md,
        background: palette.bg,
        color: palette.fg,
        fontSize: 13.5,
        lineHeight: 1.55,
        fontWeight: tone === 'neutral' ? 500 : 600,
      }}
    >
      {Icon && (
        <Icon
          size={17}
          color={palette.icon}
          className={tone === 'ok' ? 'mp-pop' : undefined}
          style={{ marginTop: 2, flexShrink: 0 }}
          aria-hidden="true"
        />
      )}
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  );
};

const Tile = ({ label, value, icon }: { label: string; value: ReactNode; icon?: ReactNode }) => (
  <div style={{ background: T.g50, borderRadius: R.md, padding: '12px 14px', minWidth: 0 }}>
    <p style={{ margin: 0, fontSize: 12.5, color: T.mid, fontWeight: 600 }}>{label}</p>
    <p
      style={{
        margin: '4px 0 0',
        fontSize: 14.5,
        fontWeight: 800,
        color: T.ink,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        wordBreak: 'break-word',
      }}
    >
      {icon}
      {value}
    </p>
  </div>
);

const SubTitle = ({ children, hint }: { children: ReactNode; hint?: ReactNode }) => (
  <div>
    <h3
      style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink, letterSpacing: '-0.01em' }}
    >
      {children}
    </h3>
    {hint && (
      <p style={{ margin: '4px 0 0', fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>{hint}</p>
    )}
  </div>
);

/* Número que sobe até ao valor final */
const CountUp = ({ value }: { value: number | string }) => {
  const [shown, setShown] = useState<number | string>(typeof value === 'number' ? 0 : value);
  const fromRef = useRef(0);
  useEffect(() => {
    if (typeof value !== 'number') {
      setShown(value);
      return;
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      fromRef.current = value;
      setShown(value);
      return;
    }
    const from = fromRef.current;
    const start = performance.now();
    const duration = 700;
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + (value - from) * eased);
      fromRef.current = current;
      setShown(current);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
};

/* Linha de progresso: Pedido → Aceite → Pago → Transporte → Entregue */
const Timeline = ({ done }: { done: number }) => {
  const last = TIMELINE_STEPS.length - 1;
  return (
    <ol
      className="mp-timeline"
      aria-label="Progresso da compra"
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: `repeat(${TIMELINE_STEPS.length}, minmax(0, 1fr))`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 13,
          left: '10%',
          right: '10%',
          height: 4,
          borderRadius: 2,
          background: 'rgba(8,128,60,0.14)',
        }}
      />
      <span
        aria-hidden="true"
        className="mp-fill"
        style={{
          position: 'absolute',
          top: 13,
          left: '10%',
          width: `${(Math.max(done, 0) / last) * 80}%`,
          height: 4,
          borderRadius: 2,
          background: T.g600,
        }}
      />
      {TIMELINE_STEPS.map((label, i) => {
        const completed = i <= done;
        const next = i === done + 1;
        return (
          <li
            key={label}
            className="mp-timeline-step"
            aria-current={next ? 'step' : undefined}
            style={{
              position: 'relative',
              zIndex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              className={completed ? 'mp-pop' : next ? 'mp-ring' : undefined}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: completed ? T.g600 : T.white,
                border: next ? `3px solid ${T.g600}` : 'none',
                boxShadow: completed || next ? 'none' : 'inset 0 0 0 2px rgba(8,128,60,0.14)',
                animationDelay: completed ? `${0.25 + i * 0.12}s` : undefined,
                color: T.white,
              }}
            >
              {completed ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : null}
            </span>
            <span
              style={{
                fontSize: 12,
                fontWeight: completed || next ? 700 : 500,
                color: completed || next ? T.ink : T.mid,
                textAlign: 'center',
              }}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

const Skeleton = ({ h, w = '100%' }: { h: number; w?: number | string }) => (
  <div className="mp-skel" style={{ height: h, width: w, borderRadius: R.md }} />
);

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
  const [unitelMsisdns, setUnitelMsisdns] = useState<Record<string, string>>({});
  const [unitelPaymentResults, setUnitelPaymentResults] = useState<Record<string, UnitelBuyGoodsInitiation | UnitelBuyGoodsStatus>>({});
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentDraft>>({});
  const [proofReferences, setProofReferences] = useState<Record<string, string>>({});
  const [proofNotes, setProofNotes] = useState<Record<string, string>>({});
  const [proofFiles, setProofFiles] = useState<Record<string, File | null>>({});
  const [receiptStates, setReceiptStates] = useState<Record<string, FreightReceiptState>>({});
  const [confirmedPaymentReceiptIds, setConfirmedPaymentReceiptIds] = useState<string[]>([]);
  const [paymentReceiptEligibilityError, setPaymentReceiptEligibilityError] = useState<
    string | null
  >(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [freightProposals, setFreightProposals] = useState<FreightProposal[]>([]);
  const [freightProposalError, setFreightProposalError] = useState<string | null>(null);
  const [freightProposalBusyId, setFreightProposalBusyId] = useState<string | null>(null);
  const [freightProposalAction, setFreightProposalAction] = useState<'accept' | 'reject' | null>(null);
  const [filter, setFilter] = useState<PurchaseFilter>('all');
  const loadPurchases = useCallback(
    async (quiet = false) => {
      if (!user?.id) {
        setPurchases([]);
        setFreightProposals([]);
        setFreightProposalError(null);
        setConfirmedPaymentReceiptIds([]);
        setLoading(false);
        return;
      }
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      setFreightProposalError(null);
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
        const purchaseIds = rows.map((row) => row.id);
        try {
          const proposals = purchaseIds.length ? await fetchMyFreightProposals() : [];
          const purchaseIdSet = new Set(purchaseIds);
          setFreightProposals(
            proposals.filter(
              (proposal) =>
                proposal.buyer_id === user.id && purchaseIdSet.has(proposal.pre_order_id)
            )
          );
        } catch (proposalError) {
          console.error('Não foi possível carregar as propostas de transporte:', proposalError);
          setFreightProposals([]);
          setFreightProposalError(
            'Não foi possível consultar as propostas de transporte. Tenta actualizar a página.'
          );
        }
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
        if (purchaseIds.length) {
          const { data: freightLoads, error: freightError } = await supabase
            .from('freight_loads')
            .select(
              'id,pre_order_id,driver_id,status,driver_delivery_confirmed_at,buyer_receipt_confirmed_at'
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
          // A consulta está ordenada do mais recente para o mais antigo.
          // Preservar o primeiro registo por encomenda evita que uma carga antiga
          // substitua o estado da operação actualmente activa.
          const nextReceiptStates: Record<string, FreightReceiptState> = {};
          for (const load of loadRows) {
            if (!load.pre_order_id || nextReceiptStates[load.pre_order_id]) continue;
            nextReceiptStates[load.pre_order_id] = {
              id: load.id,
              driver_id: load.driver_id,
              status: load.status,
              driver_delivery_confirmed_at: load.driver_delivery_confirmed_at,
              buyer_receipt_confirmed_at: load.buyer_receipt_confirmed_at,
              evidence_submitted: evidenceLoadIds.has(load.id),
            };
          }
          setReceiptStates(nextReceiptStates);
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

  const acceptFreightProposal = async (proposal: FreightProposal, purchase: Purchase) => {
    if (freightProposalBusyId) return;
    setFreightProposalBusyId(proposal.id);
    setFreightProposalAction('accept');
    try {
      await selectFreightProposal(proposal.id);
      toast({
        title: 'Transporte confirmado',
        description:
          'O motorista e o preço foram confirmados. Estamos a preparar as opções de pagamento.',
      });
      await loadPurchases(true);
      await openPaymentOptions(purchase);
    } catch (error) {
      console.error('Não foi possível seleccionar a proposta de transporte:', error);
      toast({
        title: 'Não foi possível aceitar a proposta',
        description:
          error instanceof Error ? error.message : 'Actualiza a página e tenta novamente.',
        variant: 'destructive',
      });
    } finally {
      setFreightProposalBusyId(null);
      setFreightProposalAction(null);
    }
  };

  const rejectFreightProposal = async (proposal: FreightProposal) => {
    if (freightProposalBusyId) return;
    setFreightProposalBusyId(proposal.id);
    setFreightProposalAction('reject');
    try {
      await rejectFreightProposalByBuyer(proposal.id);
      toast({
        title: 'Proposta recusada',
        description: 'A carga continua disponível para propostas de outros motoristas.',
      });
      await loadPurchases(true);
    } catch (error) {
      console.error('Não foi possível recusar a proposta de transporte:', error);
      toast({
        title: 'Não foi possível recusar a proposta',
        description:
          error instanceof Error ? error.message : 'Actualiza a página e tenta novamente.',
        variant: 'destructive',
      });
    } finally {
      setFreightProposalBusyId(null);
      setFreightProposalAction(null);
    }
  };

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

  // Mantém o percurso da compra sincronizado com os mesmos eventos usados no Mobile.
  // O debounce agrupa eventos próximos e evita recarregamentos repetidos do cartão.
  useEffect(() => {
    if (!user?.id) return;
    let refreshTimer: number | undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        void loadPurchases(true);
      }, 400);
    };
    const channel = supabase
      .channel(`web-buyer-purchases-${user.id}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pre_orders', filter: `user_id=eq.${user.id}` },
        refresh
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_delivery_evidence' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_load_proposals' }, refresh)
      .subscribe();

    return () => {
      window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadPurchases, user?.id]);

  async function openPaymentOptions(purchase: Purchase) {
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
  }

  const createPayment = async (purchase: Purchase) => {
    const state = checkout[purchase.id];
    const recipientId = selectedRecipients[purchase.id];
    const selectedRecipient = state?.recipients.find((item) => item.id === recipientId);
    if (!recipientId || !state?.summary?.payment_ready) return;
    if (selectedRecipient?.channel === 'unitel_money' && !unitelMsisdns[purchase.id]?.trim()) {
      toast({
        title: 'Número Unitel Money obrigatório',
        description: 'Indica o número Unitel Money que autoriza a cobrança.',
        variant: 'destructive',
      });
      return;
    }
    setBusyId(purchase.id);
    try {
      if (selectedRecipient?.channel === 'unitel_money') {
        const result = await initiateUnitelBuyGoodsPayment(
          purchase.id,
          recipientId,
          unitelMsisdns[purchase.id].trim(),
        );
        setUnitelPaymentResults((current) => ({ ...current, [purchase.id]: result }));
        toast({
          title: result.status === 'accepted_pending' ? 'Pedido enviado à Unitel' : 'Pagamento a reconciliar',
          description: result.message,
          variant: result.status === 'failed' ? 'destructive' : 'default',
        });
        await loadPurchases(true);
        return;
      }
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

  const submitProof = async (id: string) => {
    const draft = paymentDrafts[id];
    const reference = proofReferences[id]?.trim();
    const proofFile = proofFiles[id];
    if (!draft || !reference || !proofFile) {
      toast({
        title: 'Falta o comprovativo',
        description: 'Introduz a referência e anexa o ficheiro original do comprovativo da transferência (PDF, JPG ou PNG até 3 MB).',
        variant: 'destructive',
      });
      return;
    }
    setBusyId(id);
    try {
      await submitAuthorizedRecipientPaymentProofWithFile(
        draft.intentId,
        reference,
        proofNotes[id]?.trim() || undefined,
        proofFile
      );
      toast({
        title: 'Pagamento comunicado',
        description:
          'A operação foi enviada para validação. O estado será actualizado após confirmação.',
      });
      setProofFiles((current) => ({ ...current, [id]: null }));
      setPaymentDrafts((current) => {
        const next = { ...current };
        delete next[id];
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

  const confirmReceipt = async (id: string, freightLoadId: string) => {
    setBusyId(id);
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

  const downloadPaymentReceipt = async (id: string) => {
    setBusyId(id);
    try {
      await downloadConfirmedPaymentReceipt(id);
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

  const downloadDeliveryEvidence = async (freightLoadId: string, purchaseId: string) => {
    setBusyId(purchaseId);
    try {
      await downloadFreightEvidenceReceipt(freightLoadId, 'delivery');
    } catch (error) {
      toast({
        title: 'Prova de entrega indisponível',
        description: error instanceof Error ? error.message : 'Não foi possível gerar o PDF da entrega.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const pageStyle: CSSProperties = {
    minHeight: '100vh',
    background: T.canvas,
    color: T.ink,
    fontFamily: FONT,
    paddingBottom: 40,
  };

  const styles = (
    <style>{`
      * { box-sizing: border-box; }
      @keyframes mpSpin { to { transform: rotate(360deg) } }
      @keyframes mpIn { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes mpReveal { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes mpFill { from { transform: scaleX(0) } to { transform: scaleX(1) } }
      @keyframes mpPop { 0% { transform: scale(0) } 60% { transform: scale(1.25) } 100% { transform: scale(1) } }
      @keyframes mpRing { 0% { box-shadow: 0 0 0 0 rgba(8,128,60,0.45) } 70% { box-shadow: 0 0 0 10px rgba(8,128,60,0) } 100% { box-shadow: 0 0 0 0 rgba(8,128,60,0) } }
      @keyframes mpDot { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: 0.4; transform: scale(1.5) } }
      @keyframes mpShimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
      .mp-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
      .mp-spin { animation: mpSpin 0.9s linear infinite; }
      .mp-reveal { animation: mpReveal 0.3s ease-out both; }
      .mp-fill { transform-origin: left; animation: mpFill 0.9s cubic-bezier(.2,.7,.2,1) 0.2s both; }
      .mp-pop { animation: mpPop 0.45s ease-out both; }
      .mp-ring { animation: mpRing 1.8s ease-out infinite; }
      .mp-dot { animation: mpDot 1.4s ease-in-out infinite; }
      .mp-skel { background: linear-gradient(90deg, #fff 25%, rgba(8,128,60,0.08) 50%, #fff 75%); background-size: 200% 100%; animation: mpShimmer 1.4s linear infinite; }
      .mp-press { transition: transform 0.15s ease, filter 0.15s ease, background 0.25s ease, color 0.25s ease, opacity 0.2s ease; }
      .mp-press:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(0.96); }
      .mp-press:active:not(:disabled) { transform: scale(0.97); }
      input:focus-visible, textarea:focus-visible, select:focus-visible, button:focus-visible { outline: 2px solid ${T.g600}; outline-offset: 2px; box-shadow: none; }
      @media (max-width: 560px) { .mp-grid3 { grid-template-columns: minmax(0, 1fr); } }

      /* Refinamento visual HIG-inspired, mantendo os tokens e a identidade AgriLink. */
      .mp-page { padding-bottom: max(40px, env(safe-area-inset-bottom)) !important; }
      .mp-page > header {
        background: rgba(250,248,243,.84) !important;
        border-bottom: 1px solid rgba(30,42,36,.08);
        -webkit-backdrop-filter: saturate(180%) blur(18px);
        backdrop-filter: saturate(180%) blur(18px);
      }
      .mp-page > header > div, .mp-page > div { max-width: 880px !important; }
      .mp-page .mp-card {
        border: 1px solid rgba(30,42,36,.08) !important;
        border-radius: 20px !important;
        padding: 22px !important;
        box-shadow: 0 8px 28px rgba(30,42,36,.045);
      }
      .mp-page .mp-grid3 > div {
        background: #F2F6F1 !important;
        border: 1px solid rgba(8,128,60,.07);
        border-radius: 14px !important;
        padding: 14px !important;
      }
      .mp-page button[aria-pressed] {
        border: 1px solid rgba(8,128,60,.10) !important;
        border-radius: 16px !important;
        box-shadow: 0 3px 12px rgba(30,42,36,.035);
      }
      .mp-page button[aria-pressed="true"] {
        border-color: ${T.g600} !important;
        box-shadow: 0 6px 18px rgba(8,128,60,.16);
      }
      .mp-page .mp-card section[aria-label="Propostas de transporte"] {
        border: 1px solid rgba(8,128,60,.09);
        background: #F3F7F2 !important;
        border-radius: 16px !important;
        padding: 16px !important;
      }
      .mp-page .mp-card section[aria-label="Propostas de transporte"] > div {
        border: 1px solid rgba(30,42,36,.06);
        border-radius: 14px !important;
      }
      .mp-page button:focus-visible, .mp-page input:focus-visible,
      .mp-page select:focus-visible, .mp-page textarea:focus-visible {
        outline: 3px solid rgba(8,128,60,.28) !important;
        outline-offset: 3px !important;
      }
      @media (max-width: 560px) {
        .mp-page .mp-card { padding: 16px !important; border-radius: 18px !important; }
        .mp-page > header > div, .mp-page > div { padding-left: 14px !important; padding-right: 14px !important; }
        .mp-page button[aria-pressed] { padding: 13px !important; }
      }


      /* Segunda passagem: hierarquia da compra, timeline e propostas. */
      .mp-page .mp-stats-grid { gap: 12px !important; }
      .mp-page .mp-stat-card {
        min-height: 86px;
        border-radius: 18px !important;
        border: 1px solid rgba(30,42,36,.07) !important;
        box-shadow: 0 4px 16px rgba(30,42,36,.035);
        text-align: left;
      }
      .mp-page .mp-stat-card[aria-pressed="true"] {
        background: #086B37 !important;
        border-color: #086B37 !important;
      }
      .mp-page .mp-card { gap: 18px !important; }
      .mp-page .mp-purchase-header {
        padding-bottom: 16px;
        border-bottom: 1px solid rgba(30,42,36,.07);
      }
      .mp-page .mp-purchase-title {
        font-size: clamp(17px, 2.4vw, 20px) !important;
        line-height: 1.25;
        letter-spacing: -.035em !important;
      }
      .mp-page .mp-purchase-pills { margin-top: 14px !important; }
      .mp-page .mp-timeline {
        padding: 4px 0 8px;
        min-width: 0;
      }
      .mp-page .mp-timeline-step > span:last-child {
        line-height: 1.25;
        white-space: nowrap;
      }
      .mp-page .mp-proposals {
        border: 1px solid rgba(8,128,60,.10);
        background: linear-gradient(145deg, #F4F8F3 0%, #EFF5EE 100%) !important;
        border-radius: 18px !important;
        padding: 18px !important;
      }
      .mp-page .mp-proposal-card {
        border: 1px solid rgba(30,42,36,.07);
        border-radius: 16px !important;
        padding: 16px !important;
        box-shadow: 0 3px 12px rgba(30,42,36,.025);
      }
      .mp-page .mp-proposal-timeline { position: relative; }
      .mp-page .mp-proposal-event article { transition: border-color .2s ease, box-shadow .2s ease; }
      .mp-page .mp-proposal-event article:hover { box-shadow: 0 7px 22px rgba(30,42,36,.07); }
      @media (max-width: 560px) {
        .mp-page .mp-proposal-event article { padding: 12px !important; }
        .mp-page .mp-proposal-event article > div:first-child { align-items: flex-start; }
        .mp-page .mp-proposal-event article > div:first-child > div:last-child p:first-child { font-size: 15px !important; }
      }
      .mp-page .mp-payment-instructions {
        border: 1px solid rgba(8,128,60,.10);
        border-radius: 16px !important;
        padding: 18px !important;
      }
      .mp-page .mp-card input, .mp-page .mp-card select, .mp-page .mp-card textarea {
        border-radius: 14px !important;
      }
      @media (max-width: 560px) {
        .mp-page .mp-stats-grid { grid-template-columns: repeat(3, minmax(0,1fr)) !important; gap: 7px !important; }
        .mp-page .mp-stat-card { min-height: 78px; padding: 10px !important; gap: 7px !important; flex-direction: column; align-items: flex-start !important; }
        .mp-page .mp-stat-card > span:first-child { width: 30px !important; height: 30px !important; }
        .mp-page .mp-stat-card > span:first-child svg { width: 15px; height: 15px; }
        .mp-page .mp-stat-card > span:last-child > span:first-child { font-size: 19px !important; }
        .mp-page .mp-stat-card > span:last-child > span:last-child { font-size: 10px !important; line-height: 1.2; }
        .mp-page .mp-card { gap: 16px !important; }
        .mp-page .mp-timeline-step > span:last-child { font-size: 10px !important; white-space: normal; min-height: 24px; }
        .mp-page .mp-proposals { padding: 13px !important; }
        .mp-page .mp-proposal-card { padding: 13px !important; }
      }

      @media (prefers-reduced-motion: reduce) {
        * { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
        .mp-press:hover:not(:disabled) { transform: none; }
      }
    `}</style>
  );

  if (loading)
    return (
      <main className="mp-page" role="status" aria-label="A carregar as tuas compras" style={pageStyle}>
        <div
          style={{
            maxWidth: 720,
            margin: '0 auto',
            padding: '18px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <Skeleton h={48} w="60%" />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            <Skeleton h={72} />
            <Skeleton h={72} />
            <Skeleton h={72} />
          </div>
          <Skeleton h={230} />
          <Skeleton h={230} />
        </div>
        {styles}
      </main>
    );

  const awaitingPayment = purchases.filter(
    (p) => p.status === 'accepted' && p.payment_status !== 'paid'
  );
  const paidOrDone = purchases.filter(
    (p) => p.payment_status === 'paid' || p.status === 'completed'
  );
  const visiblePurchases =
    purchaseId || filter === 'all'
      ? purchases
      : filter === 'awaiting'
        ? awaitingPayment
        : paidOrDone;

  const stats: {
    key: PurchaseFilter;
    icon: typeof ShoppingBag;
    value: number | string;
    label: string;
  }[] = [
    {
      key: 'all',
      icon: ShoppingBag,
      value: loadError ? '—' : purchases.length,
      label: 'Compras no histórico',
    },
    {
      key: 'awaiting',
      icon: Clock3,
      value: loadError ? '—' : awaitingPayment.length,
      label: 'A aguardar pagamento',
    },
    {
      key: 'done',
      icon: CheckCircle2,
      value: loadError ? '—' : paidOrDone.length,
      label: 'Pagas ou concluídas',
    },
  ];

  return (
    <main className="mp-page" style={pageStyle}>
      {/* ═══ CABEÇALHO ═══ */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: T.canvas,
          boxShadow: 'none',
        }}
      >
        <div style={{ maxWidth: 720, margin: '0 auto', padding: '10px 16px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48 }}>
            <button
              type="button"
              className="mp-press"
              aria-label="Voltar ao início"
              onClick={() => navigate('/app')}
              style={{
                width: 44,
                height: 44,
                borderRadius: R.button,
                border: 0,
                background: T.g50,
                color: T.g900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: 18,
                  fontWeight: 800,
                  color: T.ink,
                  letterSpacing: '-0.02em',
                }}
              >
                {purchaseId ? 'Finalizar compra' : 'As minhas compras'}
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: T.mid, fontWeight: 500 }}>
                AgriLink · Área do comprador
              </p>
            </div>
            <button
              type="button"
              className="mp-press"
              onClick={() => void loadPurchases(true)}
              disabled={refreshing}
              aria-label="Actualizar compras"
              style={{
                minHeight: 44,
                padding: '0 14px',
                border: 0,
                borderRadius: R.button,
                background: T.g50,
                color: T.g900,
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: refreshing ? 'wait' : 'pointer',
                flexShrink: 0,
              }}
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={refreshing ? 'mp-spin' : undefined}
              />
              Actualizar
            </button>
          </div>
        </div>
      </header>

      <div
        style={{
          maxWidth: 720,
          margin: '0 auto',
          padding: '4px 16px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <p style={{ margin: '0 2px', fontSize: 14, color: T.mid, lineHeight: 1.55 }}>
          {purchaseId
            ? 'Acompanha esta compra individual. O pagamento só fica disponível após a confirmação do fornecedor e das condições de entrega.'
            : 'Consulta cada pré-compra individual, acompanha a confirmação do fornecedor e vê as instruções de pagamento autorizadas. Toca num indicador para filtrar a lista.'}
        </p>
        {freightProposalError && <Notice tone="error">{freightProposalError}</Notice>}

        {/* ═══ RESUMO (também funciona como filtro) ═══ */}
        <div
          className="mp-stats-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 10,
          }}
        >
          {stats.map(({ key, icon: Icon, value, label }, index) => {
            const active = !purchaseId && filter === key;
            const content = (
              <>
                <span
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    background: active ? 'rgba(255,255,255,0.22)' : T.g50,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'background .25s ease',
                  }}
                >
                  <Icon size={19} color={active ? T.white : T.g600} aria-hidden="true" />
                </span>
                <span style={{ minWidth: 0, textAlign: 'left' }}>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 22,
                      fontWeight: 800,
                      letterSpacing: '-0.02em',
                      color: active ? T.white : T.ink,
                    }}
                  >
                    <CountUp value={value} />
                  </span>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: active ? 'rgba(255,255,255,0.85)' : T.mid,
                    }}
                  >
                    {label}
                  </span>
                </span>
              </>
            );
            const baseStyle: CSSProperties = {
              border: 0,
              borderRadius: R.button,
              padding: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              fontFamily: 'inherit',
              background: active ? T.g600 : T.white,
              animation: `mpIn .45s ease-out ${index * 70}ms both`,
              transition: 'background .25s ease',
            };
            return purchaseId ? (
              <div key={key} className="mp-stat-card" style={baseStyle}>
                {content}
              </div>
            ) : (
              <button
                key={key}
                type="button"
                className="mp-press mp-stat-card"
                aria-pressed={active}
                onClick={() => setFilter(key)}
                style={{ ...baseStyle, cursor: 'pointer' }}
              >
                {content}
              </button>
            );
          })}
        </div>

        {/* ═══ ESTADOS: ERRO / VAZIO / LISTA ═══ */}
        {loadError ? (
          <section
            role="alert"
            className="mp-reveal"
            style={{
              background: T.white,
              borderRadius: R.md,
              padding: '32px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 8,
            }}
          >
            <AlertCircle size={36} color="#B8341E" aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Não foi possível carregar as compras
            </h2>
            <p style={{ margin: 0, maxWidth: 420, fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>
              {loadError}
            </p>
            <div style={{ marginTop: 8 }}>
              <Btn
                variant="soft"
                onClick={() => void loadPurchases(true)}
                disabled={refreshing}
                loading={refreshing}
              >
                {refreshing ? 'A actualizar…' : 'Tentar novamente'}
              </Btn>
            </div>
          </section>
        ) : purchases.length === 0 ? (
          <section
            className="mp-reveal"
            style={{
              background: T.white,
              borderRadius: R.md,
              padding: '36px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 8,
            }}
          >
            <span
              className="mp-ring"
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ShoppingBag size={26} color={T.g600} aria-hidden="true" />
            </span>
            <h2 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 800 }}>
              {purchaseId ? 'Compra não encontrada' : 'Ainda não tens compras'}
            </h2>
            <p style={{ margin: 0, maxWidth: 420, fontSize: 13.5, color: T.mid, lineHeight: 1.55 }}>
              {purchaseId
                ? 'Esta compra não existe, não pertence à tua conta ou já não está disponível.'
                : 'Quando enviares um pedido individual no marketplace, ele aparecerá aqui para acompanhares a resposta do fornecedor e o pagamento.'}
            </p>
            <div style={{ marginTop: 8 }}>
              <Btn onClick={() => navigate(purchaseId ? purchaseHistoryPath : '/app')}>
                {purchaseId
                  ? purchaseHistoryPath === '/minhas-compras'
                    ? 'Voltar às minhas compras'
                    : 'Voltar ao marketplace'
                  : 'Explorar marketplace'}
              </Btn>
            </div>
          </section>
        ) : visiblePurchases.length === 0 ? (
          <section
            className="mp-reveal"
            style={{
              background: T.white,
              borderRadius: R.md,
              padding: '28px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 8,
            }}
          >
            <Hourglass size={28} color={T.g600} aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Nenhuma compra neste filtro
            </h2>
            <div style={{ marginTop: 6 }}>
              <Btn variant="soft" onClick={() => setFilter('all')}>
                Ver todas as compras
              </Btn>
            </div>
          </section>
        ) : (
          visiblePurchases.map((purchase, index) => {
            const state = checkout[purchase.id];
            const draft = paymentDrafts[purchase.id];
            const selectedRecipient = state?.recipients.find((item) => item.id === selectedRecipients[purchase.id]);
            const unitelResult = unitelPaymentResults[purchase.id];
            const receipt = receiptStates[purchase.id];
            const confirmedFreightProposal = freightProposals
              .filter((proposal) => proposal.pre_order_id === purchase.id)
              .find((proposal) => ['approved', 'legacy_assigned'].includes(proposal.status));
            const canStartPayment =
              purchase.status === 'accepted' &&
              ['unpaid', 'failed', null].includes(purchase.payment_status) &&
              !!confirmedFreightProposal;
            const busy = busyId === purchase.id;
            const purchaseFreightProposals = freightProposals
              .filter(
                (proposal) =>
                  proposal.pre_order_id === purchase.id &&
                  ['pending', 'selected', 'approved', 'rejected', 'superseded', 'withdrawn', 'legacy_assigned'].includes(proposal.status)
              )
              .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
            const canChooseFreightProposal =
              purchase.status === 'accepted' &&
              (purchase.payment_status === 'unpaid' || purchase.payment_status === null);
            const progress = timelineProgress(purchase, receipt);
            const receiptReady =
              purchase.payment_status === 'paid' &&
              !!receipt &&
              !receipt.buyer_receipt_confirmed_at &&
              receipt.status === 'delivered' &&
              receipt.evidence_submitted &&
              !!receipt.driver_delivery_confirmed_at;
            return (
              <Block key={purchase.id} index={index}>
                {/* Cabeçalho da compra */}
                <div className="mp-purchase-header">
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                      <h2
                        className="mp-purchase-title"
                        style={{
                          margin: 0,
                          fontSize: 16,
                          fontWeight: 800,
                          letterSpacing: '-0.01em',
                        }}
                      >
                        {purchase.product_name}
                      </h2>
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: T.mid }}>
                        Compra #{purchase.id.slice(0, 8)} ·{' '}
                        {new Date(purchase.created_at).toLocaleDateString('pt-AO')}
                      </p>
                      {purchase.cart_order_id && (
                        <p
                          style={{
                            margin: '4px 0 0',
                            fontSize: 13,
                            color: T.g600,
                            fontWeight: 700,
                          }}
                        >
                          Encomenda agrupada #{purchase.cart_order_id.slice(0, 8)}
                        </p>
                      )}
                      {purchase.requested_delivery_date && (
                        <p style={{ margin: '4px 0 0', fontSize: 13, color: T.mid }}>
                          Entrega solicitada:{' '}
                          {new Date(
                            `${purchase.requested_delivery_date}T12:00:00`
                          ).toLocaleDateString('pt-AO')}
                        </p>
                      )}
                    </div>
                    {!purchaseId && (
                      <Btn variant="soft" onClick={() => navigate(`/pagamento/${purchase.id}`)}>
                        Abrir compra
                      </Btn>
                    )}
                  </div>
                  <div className="mp-purchase-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                    <Pill strong={purchase.status === 'accepted'} attention={receiptReady}>
                      {purchaseStatus(purchase.status)}
                    </Pill>
                    <Pill strong={purchase.payment_status === 'paid'} attention={canStartPayment}>
                      {paymentStatus(purchase.payment_status)}
                    </Pill>
                  </div>
                </div>

                {/* Progresso */}
                {progress >= 0 && <Timeline done={progress} />}

                {/* Dados da compra */}
                <div className="mp-grid3">
                  <Tile
                    label="Quantidade"
                    value={`${Number(purchase.quantity).toLocaleString('pt-AO')} unidades de venda`}
                  />
                  <Tile label="Total registado" value={money(Number(purchase.total_price || 0))} />
                  <Tile
                    label="Local de entrega"
                    icon={
                      <MapPin
                        size={15}
                        color={T.g600}
                        style={{ flexShrink: 0 }}
                        aria-hidden="true"
                      />
                    }
                    value={purchase.location || 'A combinar'}
                  />
                </div>

                {purchaseFreightProposals.length > 0 && (
                  <section
                    className="mp-proposals"
                    aria-label="Timeline de propostas de transporte"
                    style={{
                      display: 'grid',
                      gap: 14,
                      padding: 16,
                      borderRadius: R.md,
                      background: T.g50,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <SubTitle hint="Compara as ofertas recebidas e escolhe o motorista para esta entrega.">
                        Ofertas de transporte
                      </SubTitle>
                      <Pill attention={purchaseFreightProposals.some((item) => item.status === 'pending')}>
                        {purchaseFreightProposals.filter((item) => item.status === 'pending').length} pendentes
                      </Pill>
                    </div>
                    <ol className="mp-proposal-timeline" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
                      {purchaseFreightProposals.map((proposal, proposalIndex) => {
                        const canAccept = proposal.status === 'pending' && canChooseFreightProposal;
                        const isProposalBusy = freightProposalBusyId === proposal.id;
                        const isAccepting = isProposalBusy && freightProposalAction === 'accept';
                        const isRejecting = isProposalBusy && freightProposalAction === 'reject';
                        const pickupDate = proposal.pickup_window_start ? new Date(proposal.pickup_window_start) : null;
                        const pickupLabel = pickupDate && !Number.isNaN(pickupDate.getTime())
                          ? new Intl.DateTimeFormat('pt-AO', { timeZone: 'Africa/Luanda', dateStyle: 'medium', timeStyle: 'short' }).format(pickupDate)
                          : 'A combinar';
                        const createdDate = new Date(proposal.created_at);
                        const createdLabel = !Number.isNaN(createdDate.getTime())
                          ? new Intl.DateTimeFormat('pt-AO', { timeZone: 'Africa/Luanda', dateStyle: 'medium', timeStyle: 'short' }).format(createdDate)
                          : 'Data não disponível';
                        const initials = proposal.driver_display_name.split(/\\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
                        const selected = ['selected', 'approved', 'legacy_assigned'].includes(proposal.status);
                        return (
                          <li key={proposal.id} className="mp-proposal-event" style={{ position: 'relative', display: 'grid', gridTemplateColumns: '24px minmax(0,1fr)', gap: 10 }}>
                            <span aria-hidden="true" style={{ position: 'absolute', left: 11, top: 24, bottom: proposalIndex === purchaseFreightProposals.length - 1 ? 'calc(100% - 24px)' : -16, width: 2, background: 'rgba(8,128,60,.18)' }} />
                            <span aria-hidden="true" style={{ position: 'relative', zIndex: 1, width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', background: selected ? T.g600 : T.white, border: selected ? 'none' : '2px solid rgba(8,128,60,.28)', color: T.white }}>
                              {selected ? <Check size={13} strokeWidth={3} /> : <span style={{ width: 6, height: 6, borderRadius: '50%', background: T.g600 }} />}
                            </span>
                            <article className="mp-proposal-card" style={{ minWidth: 0, display: 'grid', gap: 12, padding: 14, borderRadius: R.md, background: T.white, border: selected ? '1px solid rgba(8,128,60,.35)' : undefined }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                                  <span aria-hidden="true" style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', background: T.g50, color: T.g700, fontSize: 13, fontWeight: 900 }}>{initials || 'M'}</span>
                                  <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, color: T.ink, fontSize: 14, fontWeight: 800 }}>{proposal.driver_display_name}</p>
                                    <p style={{ margin: '3px 0 0', color: T.mid, fontSize: 12.5 }}>{proposal.vehicle_display_name}</p>
                                  </div>
                                </div>
                                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                  <p style={{ margin: 0, color: T.g700, fontSize: 17, fontWeight: 900 }}>{Number(proposal.price).toLocaleString('pt-AO')} {proposal.currency}</p>
                                  <p style={{ margin: '4px 0 0', color: proposal.status === 'rejected' ? T.danger : selected ? T.g700 : T.mid, fontSize: 11.5, fontWeight: 800 }}>{freightProposalStatusLabel(proposal.status)}</p>
                                </div>
                              </div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px 14px', color: T.mid, fontSize: 12.5 }}>
                                <span><Clock3 size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> Enviada: {createdLabel}</span>
                                <span><MapPin size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> {proposal.route_distance_km == null ? 'Distância por confirmar' : `${Number(proposal.route_distance_km).toLocaleString('pt-AO')} km`}</span>
                                <span>Recolha: {pickupLabel}</span>
                                {proposal.route_duration_minutes > 0 && <span>Viagem estimada: {Math.round(proposal.route_duration_minutes)} min</span>}
                              </div>
                              {canAccept && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                  <Btn variant="soft" onClick={() => void rejectFreightProposal(proposal)} disabled={freightProposalBusyId !== null} loading={isRejecting} icon={<X size={17} aria-hidden="true" />}>
                                    {isRejecting ? 'A recusar…' : 'Recusar proposta'}
                                  </Btn>
                                  <Btn onClick={() => void acceptFreightProposal(proposal, purchase)} disabled={freightProposalBusyId !== null} loading={isAccepting} icon={<CheckCircle2 size={17} aria-hidden="true" />}>
                                    {isAccepting ? 'A confirmar…' : 'Aceitar e continuar'}
                                  </Btn>
                                </div>
                              )}
                              {proposal.status === 'selected' && (
                                <Notice icon={Clock3}>Proposta aceite pelo comprador. Motorista e preço confirmados.</Notice>
                              )}
                              {['approved', 'legacy_assigned'].includes(proposal.status) && (
                                <div style={{ display: 'grid', gap: 10 }}>
                                  <Notice icon={CheckCircle2} tone="ok">
                                    Motorista e veículo confirmados. O valor do transporte será incluído no total da compra. Podes continuar para o pagamento à AgriLink.
                                  </Notice>
                                  {canStartPayment && (
                                    <div>
                                      <Btn
                                        onClick={() => void openPaymentOptions(purchase)}
                                        disabled={state?.loading || busy}
                                        loading={state?.loading}
                                        icon={<CreditCard size={17} aria-hidden="true" />}
                                      >
                                        {state?.loading ? 'A preparar pagamento…' : 'Continuar para pagamento'}
                                      </Btn>
                                    </div>
                                  )}
                                </div>
                              )}
                            </article>
                          </li>
                        );
                      })}
                    </ol>
                    {!canChooseFreightProposal && purchaseFreightProposals.some((item) => item.status === 'pending') && (
                      <Notice icon={Clock3}>As propostas ficam apenas para consulta nesta fase. A escolha do motorista estará disponível quando a compra reunir as condições necessárias.</Notice>
                    )}
                  </section>
                )}

                {purchase.status === 'accepted' && !confirmedFreightProposal &&
                  purchase.payment_status !== 'paid' && (
                    <Notice icon={Clock3}>
                      {purchaseFreightProposals.some((proposal) => proposal.status === 'pending')
                        ? 'Recebeste propostas de transporte. Compara os valores e aceita a opção pretendida para desbloquear o pagamento.'
                        : 'Pedido aceite. Aguardamos uma proposta de transporte; assim que um motorista a enviar, poderás analisá-la e aceitá-la directamente neste pedido.'}
                    </Notice>
                  )}

                {/* Iniciar pagamento após confirmação do transporte */}
                {canStartPayment && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Notice icon={AlertCircle} tone="warn">
                      <p style={{ margin: 0, fontWeight: 800 }}>
                        Próximo passo: concluir o pagamento à AgriLink
                      </p>
                      <p style={{ margin: '4px 0 0', fontWeight: 500 }}>
                        O motorista já está confirmado. Escolhe um canal autorizado e segue as instruções para concluir a compra.
                      </p>
                    </Notice>
                    {state?.error && (
                      <Notice icon={AlertCircle} tone="error">
                        {state.error}
                      </Notice>
                    )}

                    {state?.summary && (
                      <Reveal>
                        <div className="mp-grid3">
                          <Tile
                            label="Produtos"
                            value={money(
                              Number(state.summary.product_total || 0),
                              state.summary.currency || 'AOA'
                            )}
                          />
                          <Tile
                            label="Transporte"
                            value={money(
                              Number(state.summary.freight_total || 0),
                              state.summary.currency || 'AOA'
                            )}
                          />
                          <Tile
                            label="Total do checkout"
                            value={money(
                              Number(state.summary.total || 0),
                              state.summary.currency || 'AOA'
                            )}
                          />
                        </div>

                        {!state.summary.payment_ready && (
                          <Notice icon={Clock3}>{checkoutReasonLabel(state.summary.reason)}</Notice>
                        )}

                        {state.summary.payment_ready && (
                          <SubTitle hint="Escolhe um canal autorizado. A Unitel Money inicia a cobrança no telemóvel e a AgriLink acompanha a confirmação e a reconciliação.">
                            Pagamento à AgriLink
                          </SubTitle>
                        )}

                        {state.summary.payment_ready && state.recipients.length === 0 && (
                          <Notice icon={AlertCircle} tone="warn">
                            Não há beneficiário activo para transferência manual. Não transfiras
                            dinheiro para dados recebidos fora da AgriLink.
                          </Notice>
                        )}

                        {state.summary.payment_ready && state.recipients.length > 0 && (
                          <>
                            <Field label="Escolhe o método e destinatário autorizado">
                              <select
                                style={fieldStyle}
                                onFocus={focusOn}
                                onBlur={focusOff}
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
                            </Field>
                            {selectedRecipient?.channel === 'unitel_money' && (
                              <Field label="Número Unitel Money do comprador">
                                <input
                                  style={fieldStyle}
                                  inputMode="tel"
                                  autoComplete="tel"
                                  onFocus={focusOn}
                                  onBlur={focusOff}
                                  value={unitelMsisdns[purchase.id] || ''}
                                  onChange={(event) =>
                                    setUnitelMsisdns((current) => ({
                                      ...current,
                                      [purchase.id]: event.target.value,
                                    }))
                                  }
                                  placeholder="+244 9XX XXX XXX"
                                />
                              </Field>
                            )}
                            <div>
                              <Btn
                                onClick={() => void createPayment(purchase)}
                                disabled={
                                  !selectedRecipients[purchase.id] ||
                                  busy ||
                                  Boolean(paymentDrafts[purchase.id]) ||
                                  (selectedRecipient?.channel === 'unitel_money' &&
                                    (!unitelMsisdns[purchase.id]?.trim() || Boolean(unitelResult)))
                                }
                                loading={busy}
                              >
                                {busy
                                  ? 'A preparar…'
                                  : paymentDrafts[purchase.id]
                                    ? 'Instruções já geradas'
                                    : selectedRecipient?.channel === 'unitel_money'
                                      ? 'Solicitar cobrança Unitel Money'
                                      : 'Gerar instruções seguras'}
                              </Btn>
                            </div>
                          </>
                        )}
                      </Reveal>
                    )}
                  </div>
                )}

                {unitelResult && (
                  <Reveal>
                    <SubTitle>Estado da cobrança Unitel Money</SubTitle>
                    <Notice
                      icon={unitelResult.status === 'awaiting_agrilink_reconciliation' ? CheckCircle2 : Clock3}
                      tone={unitelResult.status === 'reconciliation_required' ? 'warn' : 'ok'}
                    >
                      {unitelResult.message}
                      {unitelResult.status === 'accepted_pending' && ' A aceitação do pedido não significa que o dinheiro já foi recebido.'}
                    </Notice>
                    <p style={{ margin: '6px 0', color: T.mid, fontSize: 12 }}>
                      Referência AgriLink: <strong>{unitelResult.originator_conversation_id || 'A aguardar referência'}</strong>
                    </p>
                    {'conversation_id' in unitelResult && unitelResult.conversation_id && (
                      <p style={{ margin: '6px 0', color: T.mid, fontSize: 12 }}>
                        Referência Unitel: <strong>{unitelResult.conversation_id}</strong>
                      </p>
                    )}
                    {'receipt_number' in unitelResult && unitelResult.receipt_number && (
                      <p style={{ margin: '6px 0', color: T.mid, fontSize: 12 }}>
                        Recibo Unitel: <strong>{unitelResult.receipt_number}</strong>
                      </p>
                    )}
                    <Btn
                      variant="soft"
                      disabled={busy}
                      loading={busy}
                      onClick={async () => {
                        setBusyId(purchase.id);
                        try {
                          const result = await checkUnitelBuyGoodsPaymentStatus(unitelResult.payment_intent_id);
                          setUnitelPaymentResults((current) => ({ ...current, [purchase.id]: result }));
                          toast({ title: 'Estado Unitel actualizado', description: result.message });
                        } catch (error: any) {
                          toast({
                            title: 'Não foi possível consultar a Unitel',
                            description: error?.message || 'Tenta novamente a consulta de estado.',
                            variant: 'destructive',
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      Consultar estado na Unitel
                    </Btn>
                  </Reveal>
                )}

                {/* Instruções + referência */}
                {draft && (
                  <Reveal>
                    <SubTitle>Instruções de pagamento</SubTitle>
                    <div
                      className="mp-payment-instructions"
                      style={{
                        background: T.g50,
                        borderRadius: R.md,
                        padding: 16,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        fontSize: 14,
                      }}
                    >
                      <p style={{ margin: 0, color: T.mid, fontWeight: 600 }}>
                        Método: {draft.channel.replace(/_/g, ' ')}
                      </p>
                      <p style={{ margin: 0 }}>
                        Destinatário: <strong>{draft.recipientName}</strong>
                      </p>
                      <p style={{ margin: 0 }}>
                        Titular: <strong>{draft.accountHolder}</strong>
                      </p>
                      <p
                        style={{
                          margin: '4px 0 0',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          fontSize: 15,
                          fontWeight: 700,
                          wordBreak: 'break-all',
                          color: T.g900,
                        }}
                      >
                        {draft.accountIdentifier}
                      </p>
                      {draft.instructions && (
                        <p
                          style={{
                            margin: '6px 0 0',
                            whiteSpace: 'pre-wrap',
                            color: T.mid,
                            fontSize: 13.5,
                          }}
                        >
                          {draft.instructions}
                        </p>
                      )}
                    </div>
                    <Notice icon={AlertCircle}>
                      Confirma o nome e os dados no canal de pagamento escolhido. Depois da
                      transferência, regista a referência abaixo. A compra só será marcada como paga
                      após validação.
                    </Notice>
                    <Field label="Referência real da transferência">
                      <input
                        style={fieldStyle}
                        onFocus={focusOn}
                        onBlur={focusOff}
                        value={proofReferences[purchase.id] || ''}
                        onChange={(event) =>
                          setProofReferences((current) => ({
                            ...current,
                            [purchase.id]: event.target.value,
                          }))
                        }
                        placeholder="Referência / comprovativo da operação"
                      />
                    </Field>
                    <Field label="Comprovativo original da transferência (obrigatório)">
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        onChange={(event) =>
                          setProofFiles((current) => ({
                            ...current,
                            [purchase.id]: event.target.files?.[0] || null,
                          }))
                        }
                        style={{ ...fieldStyle, height: 'auto', minHeight: 48, padding: 12 }}
                      />
                      <span style={{ color: T.mid, fontSize: 12 }}>
                        PDF, JPG, PNG ou WebP · máximo 3 MB. O ficheiro será guardado como evidência real para validação.
                      </span>
                    </Field>
                    <Field label="Nota opcional">
                      <textarea
                        rows={2}
                        style={{
                          ...fieldStyle,
                          height: 'auto',
                          minHeight: 90,
                          padding: 14,
                          resize: 'vertical',
                        }}
                        onFocus={focusOn}
                        onBlur={focusOff}
                        value={proofNotes[purchase.id] || ''}
                        onChange={(event) =>
                          setProofNotes((current) => ({
                            ...current,
                            [purchase.id]: event.target.value,
                          }))
                        }
                        placeholder="Informação adicional para a validação"
                      />
                    </Field>
                    <div>
                      <Btn
                        onClick={() => void submitProof(purchase.id)}
                        disabled={!proofReferences[purchase.id]?.trim() || !proofFiles[purchase.id] || busy}
                        loading={busy}
                      >
                        {busy ? 'A enviar…' : 'Comunicar pagamento'}
                      </Btn>
                    </div>
                  </Reveal>
                )}

                {/* Estados informativos */}
                {purchase.status === 'accepted' &&
                  purchase.payment_status === 'pending' &&
                  !draft && (
                    <Notice icon={Clock3}>
                      Existe um pagamento pendente de confirmação. Não inicies outra transferência;
                      consulta o estado novamente mais tarde ou contacta o suporte AgriLink.
                    </Notice>
                  )}
                {purchase.status === 'accepted' &&
                  purchase.payment_status === 'processing' &&
                  !draft && (
                    <Notice icon={Clock3}>
                      O pagamento foi comunicado e está em validação pela AgriLink.
                    </Notice>
                  )}
                {purchase.status !== 'accepted' && purchase.payment_status !== 'paid' && (
                  <Notice icon={Clock3}>
                    {purchase.status === 'pending' || purchase.status === 'aguardando'
                      ? 'O fornecedor ainda não aceitou a pré-compra. Não é necessário pagar nesta fase.'
                      : 'Consulta o estado acima. Não efectues pagamentos adicionais sem instruções oficiais na plataforma.'}
                  </Notice>
                )}

                {/* Pago + comprovativo */}
                {purchase.payment_status === 'paid' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <Notice icon={CheckCircle2} tone="ok">
                      Pagamento confirmado pela AgriLink.
                    </Notice>
                    {confirmedPaymentReceiptIds.includes(purchase.id) ? (
                      <>
                        <p style={{ margin: 0, fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>
                          Crédito bancário reconciliado. O comprovativo AgriLink está disponível; a
                          conta de destino aparece mascarada.
                        </p>
                        <div>
                          <Btn
                            variant="soft"
                            onClick={() => void downloadPaymentReceipt(purchase.id)}
                            disabled={busy}
                            loading={busy}
                            icon={<FileText size={17} aria-hidden="true" />}
                          >
                            {busy ? 'A gerar…' : 'Descarregar comprovativo confirmado'}
                          </Btn>
                        </div>
                      </>
                    ) : (
                      <p style={{ margin: 0, fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>
                        {paymentReceiptEligibilityError
                          ? 'A disponibilidade do comprovativo não pôde ser verificada. Não considere o pagamento reconciliado com base nesta mensagem.'
                          : 'O comprovativo de recepção AgriLink só é disponibilizado para pagamentos em destinatário autorizado após a reconciliação bancária.'}
                      </p>
                    )}
                  </div>
                )}

                {/* Recepção da entrega */}
                {purchase.payment_status === 'paid' &&
                  receipt &&
                  (receipt.buyer_receipt_confirmed_at ? (
                    <div style={{ display: 'grid', gap: 10 }}>
                      <Notice icon={CheckCircle2} tone="ok">
                        Recepção confirmada. A entrega está concluída.
                      </Notice>
                      {receipt.evidence_submitted && (
                        <Btn
                          variant="soft"
                          onClick={() => void downloadDeliveryEvidence(receipt.id, purchase.id)}
                          disabled={busyId === purchase.id}
                          loading={busyId === purchase.id}
                          icon={<FileText size={17} aria-hidden="true" />}
                        >
                          {busyId === purchase.id ? 'A gerar PDF…' : 'Descarregar prova de entrega em PDF'}
                        </Btn>
                      )}
                      <PurchaseReviewPanel preOrderId={purchase.id} driverId={receipt.driver_id} />
                    </div>
                  ) : receiptReady ? (
                    <Reveal>
                      <div style={{ display: 'grid', gap: 10 }}>
                        <SubTitle hint="O motorista informou a entrega e apresentou a prova. Confirma apenas depois de receberes os produtos.">
                        Confirmar recepção do produto
                      </SubTitle>
                      {receipt.evidence_submitted && (
                        <Btn
                          variant="soft"
                          onClick={() => void downloadDeliveryEvidence(receipt.id, purchase.id)}
                          disabled={busyId === purchase.id}
                          loading={busyId === purchase.id}
                          icon={<FileText size={17} aria-hidden="true" />}
                        >
                          {busyId === purchase.id ? 'A gerar PDF…' : 'Descarregar prova de entrega em PDF'}
                        </Btn>
                      )}
                      <div>
                        <Btn
                          onClick={() => void confirmReceipt(purchase.id, receipt.id)}
                          disabled={busy}
                          loading={busy}
                          icon={<CheckCircle2 size={17} aria-hidden="true" />}
                        >
                          {busy ? 'A confirmar…' : 'Confirmar que recebi'}
                        </Btn>
                      </div>
                      </div>
                    </Reveal>
                  ) : (
                    <Notice icon={Clock3}>
                      {receipt.status === 'in_transit'
                        ? 'A entrega está em transporte. A recepção será confirmada depois da prova do motorista.'
                        : 'A entrega ainda não foi comprovada pelo motorista.'}
                    </Notice>
                  ))}
              </Block>
            );
          })
        )}
      </div>
      {styles}
    </main>
  );
}
