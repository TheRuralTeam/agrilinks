import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, MapPin, Package, Phone, RefreshCw, ShoppingCart, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { respondToPreOrder } from '../features/orders/adminPreOrderService';
import { R, T } from '../lib/brand';
import SupplierHandoverEvidenceForm from '../components/SupplierHandoverEvidenceForm';
import MarketplaceJourneyDialog, { type MarketplaceJourneyState } from '../components/marketplace/MarketplaceJourneyDialog';
import { fetchMyFreightProposals, type FreightProposal } from '../features/freight/freightProposalService';

interface SupplierHandoverLoad {
  id: string;
  pre_order_id: string;
  status: string;
  driver_id: string | null;
  driver_name: string | null;
  supplier_handover_confirmed_at: string | null;
  driver_pickup_confirmed_at: string | null;
  driver_delivery_confirmed_at: string | null;
  buyer_receipt_confirmed_at: string | null;
  weight_kg: number | null;
  journeyState?: MarketplaceJourneyState;
}

interface SupplierOrder {
  id: string;
  product_id: string;
  user_id: string;
  quantity: number;
  location: string;
  status: string;
  payment_status: string | null;
  total_price: number | null;
  created_at: string;
  product_name: string;
  product_unit_snapshot: string | null;
  buyer_name: string;
  buyer_phone: string;
}

const statusLabel: Record<string, string> = {
  pending: 'A aguardar resposta',
  aguardando: 'A aguardar resposta',
  accepted: 'Aceite',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
  completed: 'Concluída',
};

export default function SupplierOrders() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [orders, setOrders] = useState<SupplierOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<'pending' | 'closed'>('pending');
  const [freightProposals, setFreightProposals] = useState<FreightProposal[]>([]);
  const [freightProposalError, setFreightProposalError] = useState<string | null>(null);
  const [handoverLoads, setHandoverLoads] = useState<Record<string, SupplierHandoverLoad>>({});
  const [journeyOrderId, setJourneyOrderId] = useState<string | null>(null);

  const loadOrders = useCallback(async (quiet = false) => {
    if (!user?.id) {
      setOrders([]);
      setFreightProposals([]);
      setHandoverLoads({});
      setLoading(false);
      return;
    }

    if (!quiet) setLoading(true);
    try {
      const { data: products, error: productsError } = await supabase
        .from('products')
        .select('id,product_type')
        .eq('user_id', user.id);
      if (productsError) throw productsError;

      const productIds = (products || []).map((product) => product.id);
      if (productIds.length === 0) {
        setOrders([]);
        setFreightProposals([]);
        setHandoverLoads({});
        return;
      }

      const { data, error } = await supabase
        .from('pre_orders')
        .select(
          'id,product_id,user_id,quantity,location,status,payment_status,total_price,created_at,product_unit_snapshot'
        )
        .in('product_id', productIds)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;

      const buyerIds = [...new Set((data || []).map((order) => order.user_id).filter(Boolean))];
      const productDetails = new Map(
        (products || []).map((product) => [
          product.id,
          { name: product.product_type },
        ])
      );
      let buyerNames = new Map<string, { full_name: string; phone: string }>();

      if (buyerIds.length > 0) {
        const { data: buyers, error: buyerError } = await supabase
          .from('users')
          .select('id,full_name,phone')
          .in('id', buyerIds);
        if (buyerError) throw buyerError;
        buyerNames = new Map(
          (buyers || []).map((buyer) => [
            buyer.id,
            { full_name: buyer.full_name, phone: buyer.phone || '' },
          ])
        );
      }

      setOrders(
        (data || []).map((order) => {
          const buyer = buyerNames.get(order.user_id);
          return {
            ...order,
            product_name: productDetails.get(order.product_id)?.name || 'Produto',
            product_unit_snapshot: order.product_unit_snapshot || null,
            buyer_name: buyer?.full_name || 'Comprador',
            buyer_phone: buyer?.phone || '',
          } as SupplierOrder;
        })
      );
      const orderIds = (data || []).map((order) => order.id);
      if (orderIds.length > 0) {
        const { data: loads, error: loadsError } = await supabase
          .from('freight_loads')
          .select('id,pre_order_id,status,driver_id,supplier_handover_confirmed_at,driver_pickup_confirmed_at,driver_delivery_confirmed_at,buyer_receipt_confirmed_at,weight_kg,created_at')
          .eq('supplier_id', user.id)
          .in('pre_order_id', orderIds)
          .order('created_at', { ascending: false });
        if (loadsError) {
          console.error('Não foi possível consultar as notas de entrega do fornecedor:', loadsError);
          setHandoverLoads({});
        } else {
          const loadRows = (loads || []) as Omit<SupplierHandoverLoad, 'driver_name'>[];
          const assignedDriverIds = [...new Set(loadRows.map((load) => load.driver_id).filter((id): id is string => Boolean(id)))];
          const driverNames = new Map<string, string>();
          if (assignedDriverIds.length) {
            const { data: drivers, error: driversError } = await supabase
              .from('users')
              .select('id,full_name')
              .in('id', assignedDriverIds);
            if (driversError) throw driversError;
            for (const driver of drivers || []) {
              if (driver.full_name?.trim()) driverNames.set(driver.id, driver.full_name.trim());
            }
          }
          const journeyResult = loadRows.length
            ? await (supabase as any).rpc('get_freight_journey_states', { p_freight_load_ids: loadRows.map(load => load.id) })
            : { data: [], error: null };
          if (journeyResult.error) throw journeyResult.error;
          const journeyById = new Map<string, MarketplaceJourneyState>(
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
          );
          const byOrder: Record<string, SupplierHandoverLoad> = {};
          for (const load of loadRows) {
            if (load.pre_order_id && !byOrder[load.pre_order_id]) {
              byOrder[load.pre_order_id] = { ...load, driver_name: load.driver_id ? driverNames.get(load.driver_id) || null : null, journeyState: journeyById.get(load.id) };
            }
          }
          setHandoverLoads(byOrder);
        }
      } else {
        setHandoverLoads({});
      }
      try {
        const proposals = await fetchMyFreightProposals();
        setFreightProposals(proposals.filter((proposal) => proposal.supplier_id === user.id));
        setFreightProposalError(null);
      } catch (proposalError) {
        setFreightProposals([]);
        setFreightProposalError(proposalError instanceof Error ? proposalError.message : 'Não foi possível consultar propostas de transporte.');
      }
    } catch (error) {
      console.error('Erro ao carregar pedidos do fornecedor:', error);
      toast.error(error instanceof Error ? error.message : 'Não foi possível carregar os pedidos.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [user?.id]);

  const refreshJourney = useCallback(() => loadOrders(true), [loadOrders]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!user?.id) return;

    let refreshTimer: number | undefined;
    const refreshQuietly = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void loadOrders(true); }, 300);
    };

    const channel = supabase
      .channel(`supplier-preorders-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_load_proposals', filter: `supplier_id=eq.${user.id}` }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pre_orders' }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads', filter: `supplier_id=eq.${user.id}` }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_handover_evidence' }, refreshQuietly)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_delivery_evidence' }, refreshQuietly)
      .subscribe();

    // Realtime é imediato; este intervalo apenas recupera sessões que
    // tenham perdido temporariamente o canal, sem voltar a mostrar o loader.
    const fallbackInterval = window.setInterval(refreshQuietly, 60000);
    window.addEventListener('focus', refreshQuietly);
    document.addEventListener('visibilitychange', refreshQuietly);

    return () => {
      window.clearTimeout(refreshTimer);
      window.clearInterval(fallbackInterval);
      window.removeEventListener('focus', refreshQuietly);
      document.removeEventListener('visibilitychange', refreshQuietly);
      void supabase.removeChannel(channel);
    };
  }, [user?.id, loadOrders]);

  const respond = async (order: SupplierOrder, status: 'accepted' | 'rejected') => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      await respondToPreOrder(order.id, status);
      toast.success(status === 'accepted' ? 'Pedido aceite.' : 'Pedido recusado.');
      await loadOrders();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível actualizar o pedido.');
    } finally {
      setBusyId(null);
    }
  };

  const isPending = (order: SupplierOrder) => ['pending', 'aguardando'].includes(order.status);
  const pending = useMemo(() => orders.filter(isPending), [orders]);
  const closed = useMemo(() => orders.filter((order) => !isPending(order)), [orders]);
  const acceptedCount = orders.filter(
    (order) => order.status === 'accepted' || order.status === 'completed'
  ).length;
  const pendingValue = pending.reduce((sum, order) => sum + Number(order.total_price || 0), 0);
  const visible = tab === 'pending' ? pending : closed;

  const tone = (status: string) =>
    status === 'accepted' || status === 'completed'
      ? { bg: T.g50, fg: T.g600 }
      : status === 'rejected' || status === 'cancelled'
        ? { bg: T.dangerBg, fg: T.danger }
        : { bg: T.goldBg, fg: T.gold };

  const stats = [
    { label: 'Pendentes', value: String(pending.length) },
    { label: 'Aceites', value: String(acceptedCount) },
    { label: 'Em espera', value: `${pendingValue.toLocaleString('pt-AO')} Kz` },
  ];

  const tabs = [
    {
      id: 'pending' as const,
      title: 'Pendentes',
      hint: 'A aguardar a sua resposta',
      count: pending.length,
      icon: ShoppingCart,
    },
    {
      id: 'closed' as const,
      title: 'Histórico',
      hint: 'Pedidos já respondidos',
      count: closed.length,
      icon: Package,
    },
  ];

  const orderCard = (order: SupplierOrder) => {
    const t = tone(order.status);
    const busy = busyId === order.id;
    const handover = handoverLoads[order.id];
    const canConfirmHandover = Boolean(
      handover &&
      handover.status === 'at_pickup' &&
      handover.journeyState?.driverArrived &&
      !handover.journeyState?.supplierHandover &&
      handover.driver_id &&
      order.payment_status === 'paid'
    );
    const selectedFreightProposals = freightProposals.filter((proposal) => proposal.pre_order_id === order.id && ['selected', 'approved', 'legacy_assigned'].includes(proposal.status));
    return (
      <article
        key={order.id}
        style={{
          background: T.white,
          borderRadius: R.md,
          padding: 'clamp(12px, 2.5vw, 16px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div
            aria-hidden="true"
            style={{
              width: 44,
              height: 44,
              borderRadius: R.md,
              background: T.g50,
              color: T.g600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 17,
              flexShrink: 0,
            }}
          >
            {order.product_name.trim().charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 800,
                color: T.ink,
                letterSpacing: '-0.01em',
              }}
            >
              {order.product_name}
            </h3>
            <p
              style={{
                margin: '3px 0 0',
                fontSize: 13.5,
                color: T.mid,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {order.buyer_name} ·{' '}
              {new Date(order.created_at).toLocaleDateString('pt-AO', {
                day: '2-digit',
                month: 'short',
              })}
            </p>
          </div>
          <span
            style={{
              flexShrink: 0,
              padding: '6px 12px',
              borderRadius: 999,
              background: t.bg,
              color: t.fg,
              fontSize: 12.5,
              fontWeight: 700,
              maxWidth: '100%',
              whiteSpace: 'normal',
              overflowWrap: 'anywhere',
              textAlign: 'center',
            }}
          >
            {statusLabel[order.status] || order.status}
          </span>
        </div>

        <button type="button" onClick={() => setJourneyOrderId(order.id)} style={{ alignSelf: 'flex-start', minHeight: 40, padding: '0 14px', border: `1px solid ${canConfirmHandover ? '#087A3E' : T.g600}`, borderRadius: R.md, background: canConfirmHandover ? '#087A3E' : T.g50, color: canConfirmHandover ? '#FFFFFF' : T.g900, fontWeight: 800, cursor: 'pointer' }}>{canConfirmHandover ? 'Fornecedor entrega a carga' : 'Acompanhar operação'}</button>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 8 }}>
          <div style={{ background: T.g50, borderRadius: R.md, padding: '10px 12px' }}>
            <p style={{ margin: 0, fontSize: 12.5, color: T.mid, fontWeight: 600 }}>Quantidade</p>
            <p style={{ margin: '3px 0 0', fontSize: 16, fontWeight: 800, color: T.ink }}>
              {Number(order.quantity).toLocaleString('pt-AO')} {order.product_unit_snapshot || 'Unidade não registada'}
            </p>
          </div>
          <div style={{ background: T.g50, borderRadius: R.md, padding: '10px 12px' }}>
            <p style={{ margin: 0, fontSize: 12.5, color: T.mid, fontWeight: 600 }}>
              Total estimado
            </p>
            <p style={{ margin: '3px 0 0', fontSize: 16, fontWeight: 800, color: T.g900 }}>
              {Number(order.total_price || 0).toLocaleString('pt-AO')} Kz
            </p>
          </div>
        </div>

        {(() => {
          const handover = handoverLoads[order.id];
          if (!handover) return null;
          if (handover.status === 'at_pickup' && handover.journeyState?.driverArrived && !handover.journeyState?.supplierHandover && handover.driver_id && order.payment_status === 'paid') {
            return <p role="status" style={{ margin: 0, padding: 12, borderRadius: R.md, background: T.g50, color: T.g900, fontSize: 13 }}>O motorista já registou a chegada ao ponto de recolha. Confirme agora a entrega da mercadoria, registe a quantidade, o estado, a fotografia e a assinatura. O motorista terá depois de confirmar a recepção na própria conta.</p>;
          }
          if (handover.supplier_handover_confirmed_at && handover.status === 'at_pickup') {
            return <p role="status" style={{ margin: 0, padding: 12, borderRadius: R.md, background: T.g50, color: T.g900, fontSize: 13 }}>Nota de entrega enviada. Aguarda a confirmação de recepção do motorista.</p>;
          }
          if (handover.status === 'in_transit') {
            return <p role="status" style={{ margin: 0, padding: 12, borderRadius: R.md, background: T.g50, color: T.g900, fontSize: 13 }}>O motorista confirmou a recepção da carga. Transporte em curso.</p>;
          }
          if (handover.status === 'delivered') {
            return <p role="status" style={{ margin: 0, padding: 12, borderRadius: R.md, background: T.g50, color: T.g900, fontSize: 13 }}>Transporte concluído. A recepção pelo comprador continua a ser uma confirmação independente.</p>;
          }
          return null;
        })()}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <p
            style={{
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13.5,
              color: T.mid,
              minWidth: 0,
              flex: '1 1 160px',
            }}
          >
            <MapPin size={15} color={T.g600} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Entrega: {order.location || 'A combinar'}
            </span>
          </p>
          {order.buyer_phone && (
            <a
              href={`tel:${order.buyer_phone}`}
              style={{
                minHeight: 40,
                padding: '0 14px',
                borderRadius: R.md,
                background: T.g50,
                color: T.g900,
                fontSize: 13.5,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                textDecoration: 'none',
              }}
            >
              <Phone size={15} aria-hidden="true" /> {order.buyer_phone}
            </a>
          )}
        </div>

        {selectedFreightProposals.length > 0 && (
          <section aria-label="Motorista seleccionado pelo comprador" style={{ display: 'grid', gap: 10, padding: 12, border: `1px solid ${T.rule}`, borderRadius: R.md }}>
            <div>
              <strong style={{ color: T.ink, fontSize: 14 }}>Transporte seleccionado pelo comprador</strong>
              <p style={{ margin: '4px 0 0', color: T.mid, fontSize: 12.5, lineHeight: 1.5 }}>A escolha do motorista e a aceitação do preço são decisões do comprador. A atribuição é automática; prepara a carga e aguarda a confirmação do pagamento antes da recolha.</p>
            </div>
            {selectedFreightProposals.map((proposal) => (
              <div key={proposal.id} style={{ display: 'grid', gap: 4, padding: 10, background: T.g50, borderRadius: R.md }}>
                <p style={{ margin: 0, color: T.ink, fontWeight: 800 }}>{proposal.driver_display_name} · {proposal.vehicle_display_name}</p>
                <p style={{ margin: '3px 0 0', color: T.mid, fontSize: 12 }}>{proposal.origin_label} → {proposal.destination_label}</p>
                <p style={{ margin: '3px 0 0', color: T.mid, fontSize: 12 }}>{Number(proposal.weight_kg).toLocaleString('pt-AO')} kg · {Number(proposal.route_distance_km).toLocaleString('pt-AO')} km · {Number(proposal.route_duration_minutes).toLocaleString('pt-AO')} min</p>
                <p style={{ margin: '5px 0 0', color: T.g900, fontWeight: 900 }}>{Number(proposal.price).toLocaleString('pt-AO')} {proposal.currency}</p>
              </div>
            ))}
          </section>
        )}
        {freightProposalError && order.status === 'accepted' && (
          <p role="status" style={{ margin: 0, padding: 10, border: `1px solid ${T.gold}`, borderRadius: R.md, color: T.mid, fontSize: 12.5 }}>A consulta de propostas de transporte está indisponível. Não confirmes um motorista por fora da plataforma; actualiza para tentar novamente.</p>
        )}
        {isPending(order) && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void respond(order, 'rejected')}
              style={{
                flex: '1 1 140px',
                minWidth: 0,
                minHeight: 48,
                border: 0,
                borderRadius: R.md,
                background: T.dangerBg,
                color: T.danger,
                fontFamily: 'inherit',
                fontSize: 14.5,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                cursor: busy ? 'wait' : 'pointer',
                opacity: busy ? 0.6 : 1,
              }}
            >
              <X size={16} aria-hidden="true" /> Recusar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void respond(order, 'accepted')}
              style={{
                flex: '1 1 180px',
                minWidth: 0,
                minHeight: 48,
                border: 0,
                borderRadius: R.md,
                background: T.g600,
                color: T.white,
                fontFamily: 'inherit',
                fontSize: 14.5,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                cursor: busy ? 'wait' : 'pointer',
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Check size={16} aria-hidden="true" /> {busy ? 'A enviar…' : 'Aceitar pedido'}
            </button>
          </div>
        )}
      </article>
    );
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        background: T.canvas,
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
        paddingBottom: 32,
      }}
    >
      <header style={{ position: 'sticky', top: 0, zIndex: 30, background: T.canvas }}>
        <div
          style={{
            maxWidth: 760,
            margin: '0 auto',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            minHeight: 64,
          }}
        >
          <button
            type="button"
            aria-label="Voltar"
            onClick={() => navigate('/app')}
            style={{
              width: 44,
              height: 44,
              borderRadius: R.md,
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
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.g600 }}>
              AgriLink fornecedor
            </p>
            <h1
              style={{
                margin: '1px 0 0',
                fontSize: 20,
                fontWeight: 800,
                color: T.ink,
                letterSpacing: '-0.02em',
              }}
            >
              Pedidos de compra
            </h1>
          </div>
          <button
            type="button"
            aria-label="Actualizar pedidos"
            onClick={() => void loadOrders()}
            disabled={loading}
            style={{
              width: 44,
              height: 44,
              borderRadius: R.md,
              border: 0,
              background: T.white,
              color: T.g900,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <RefreshCw size={18} aria-hidden="true" className={loading ? 'so-spin' : undefined} />
          </button>
        </div>
      </header>

      <div
        style={{
          maxWidth: 760,
          margin: '0 auto',
          padding: '4px 16px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {/* Resumo */}
        <section
          aria-label="Resumo"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}
        >
          {stats.map((item) => (
            <div
              key={item.label}
              style={{ background: T.white, borderRadius: R.md, padding: '12px 14px' }}
            >
              <p style={{ margin: 0, fontSize: 12.5, color: T.mid, fontWeight: 600 }}>
                {item.label}
              </p>
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: 17,
                  fontWeight: 800,
                  color: T.ink,
                  letterSpacing: '-0.01em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {loading ? '—' : item.value}
              </p>
            </div>
          ))}
        </section>

        {/* Abas, como na home */}
        <div
          role="tablist"
          aria-label="Estado dos pedidos"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                style={{
                  minHeight: 60,
                  border: 0,
                  borderRadius: R.md,
                  padding: '10px 14px',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  background: active ? T.g600 : T.white,
                  color: active ? T.white : T.ink,
                }}
              >
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: active ? 'rgba(255,255,255,0.2)' : T.g50,
                    color: active ? T.white : T.g600,
                  }}
                >
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14.5, fontWeight: 800 }}>
                    {item.title} ({item.count})
                  </span>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 12,
                      opacity: 0.8,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Lista */}
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-busy="true">
            {[0, 1].map((n) => (
              <div
                key={n}
                className="so-skeleton"
                style={{ height: 210, borderRadius: R.md, background: T.white }}
              />
            ))}
          </div>
        ) : visible.length ? (
          <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {visible.map(orderCard)}
          </div>
        ) : (
          <div
            role="tabpanel"
            style={{
              background: T.white,
              borderRadius: R.md,
              padding: '36px 20px',
              textAlign: 'center',
              color: T.mid,
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                margin: '0 auto 12px',
                borderRadius: '50%',
                background: T.g50,
                color: T.g600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Package size={24} aria-hidden="true" />
            </div>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
              {tab === 'pending' ? 'Nenhum pedido pendente' : 'Ainda sem histórico'}
            </p>
            <p style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5 }}>
              {tab === 'pending'
                ? 'Quando um comprador fizer um pedido aos seus produtos, aparece aqui em tempo real.'
                : 'Os pedidos aceites ou recusados ficam guardados aqui.'}
            </p>
          </div>
        )}
      </div>

      <style>{`
        @keyframes soSpin { to { transform: rotate(360deg) } }
        @keyframes soPulse { 0%,100% { opacity: 1 } 50% { opacity: .55 } }
        .so-spin { animation: soSpin 0.9s linear infinite; }
        .so-skeleton { animation: soPulse 1.4s ease-in-out infinite; }
        button:focus-visible, a:focus-visible { outline: 3px solid #08803C; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { .so-spin, .so-skeleton { animation: none; } }
      `}</style>
      {journeyOrderId && (() => {
        const order = orders.find(item => item.id === journeyOrderId);
        if (!order) return null;
        const load = handoverLoads[order.id];
        const paid = order.payment_status === 'paid';
        const journeyState = load?.journeyState ?? {
          orderAccepted: ['accepted', 'completed'].includes(order.status),
          paymentConfirmed: paid,
          pickupReady: false,
          driverArrived: false,
          supplierHandover: false,
          driverPickup: false,
          inTransit: false,
          deliveryEvidence: false,
          buyerReceipt: false,
        };
        return <MarketplaceJourneyDialog
          open
          onOpenChange={open => { if (!open) setJourneyOrderId(null); }}
          role="supplier"
          freightLoadId={load?.id ?? ''}
          preOrderId={order.id}
          onRefresh={refreshJourney}
          title={order.product_name}
          reference={`Pedido ${order.id.slice(0, 8)} · ${Number(order.quantity).toLocaleString('pt-AO')} ${order.product_unit_snapshot || 'unidades'}`}
          status={statusLabel[order.status] || order.status}
          state={journeyState}
          paymentStatus={order.payment_status}
        >
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">As acções do fornecedor limitam-se à aceitação do pedido e à preparação/entrega documentada da carga. A confirmação de recolha pertence ao motorista e a recepção final pertence ao comprador.</p>
            {isPending(order) && <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busyId === order.id} onClick={() => void respond(order, 'rejected')} className="rounded-lg border border-red-200 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-50">Recusar pedido</button>
              <button type="button" disabled={busyId === order.id} onClick={() => void respond(order, 'accepted')} className="rounded-lg bg-[#087A3E] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Aceitar pedido</button>
            </div>}
            {load && load.status === 'at_pickup' && load.journeyState?.driverArrived && !load.journeyState?.supplierHandover && load.driver_id && user?.id && <SupplierHandoverEvidenceForm freightLoadId={load.id} supplierId={user.id} expectedQuantityKg={Number(load.weight_kg || order.quantity)} driverName={load.driver_name} onSubmitted={() => void loadOrders()} />}
          </div>
        </MarketplaceJourneyDialog>;
      })()}
    </main>
  );
}
