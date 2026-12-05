import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  Search,
  ShoppingCart,
  Bell,
  CalendarClock,
  LayoutDashboard,
  Map,
  MessageSquare,
  ShoppingBag,
  UserRound,
  Apple,
  Carrot,
  CheckCircle2,
  Coffee,
  Egg,
  Fish,
  Flame,
  Leaf,
  Package,
  MapPin,
  Wheat,
  WifiOff,
  AlertCircle,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from '../contexts/AuthContext';
import { useCanAct } from '../hooks/useCanAct';
import { useNavigate } from 'react-router-dom';
import { ProductCard, Product } from '../components/ProductCard';
import { ProductLocationMap } from '../components/ProductLocationMap';
import IdentityActionDialog from '../components/IdentityActionDialog';
import LocationAutocomplete from '../components/LocationAutocomplete';
import { savePreferredDeliveryLocation } from '../features/products/deliveryLocationPreference';
import agrilinkLogo from '../assets/agrilink-logo.png';
import { fetchActiveProducts } from '../features/products/productsService';
import { isAvailableForImmediatePurchase } from '../features/products/purchaseTiming';
import DailyProductPriceTicker from '../components/DailyProductPriceTicker';
import { isNeutralPublicView, sanitizePublicProduct } from '../lib/publicData';
import { isKnownTestProduct } from '../features/products/productPresentation';
import Loader from '../components/ui/Loader';

const CATEGORIES = [
  { id: 'all', label: 'Tudo', Icon: Package },
  { id: 'frutas', label: 'Frutas', Icon: Apple },
  { id: 'citrus', label: 'Cítricos', Icon: Apple },
  { id: 'legumes', label: 'Legumes', Icon: Carrot },
  { id: 'verduras', label: 'Verduras', Icon: Leaf },
  { id: 'cereais', label: 'Cereais', Icon: Wheat },
  { id: 'tempero', label: 'Temperos', Icon: Flame },
  { id: 'pescado', label: 'Pescado', Icon: Fish },
  { id: 'carnes', label: 'Carnes', Icon: Package },
  { id: 'ovos', label: 'Ovos', Icon: Egg },
  { id: 'paes', label: 'Pães', Icon: Wheat },
  { id: 'lacteos', label: 'Lácteos', Icon: Package },
  { id: 'bebidas', label: 'Bebidas', Icon: Coffee },
];

/* ─── Design tokens ─────────────────────────────────────────────────────────── */
import { R, T } from '../lib/brand';

/* ─── Skeleton ──────────────────────────────────────────────────────────────── */
const ProductSkeleton = () => (
  <div
    className="overflow-hidden rounded-[12px] border"
    style={{ borderColor: 'rgba(0,0,0,0.05)', background: T.white }}
  >
    <div
      style={{
        aspectRatio: '4/3',
        background: `linear-gradient(135deg, ${T.g50}, ${T.g100})`,
        animation: 'shimmer 1.8s ease-in-out infinite',
      }}
    />
    <div className="p-4 flex flex-col gap-2.5">
      <div
        style={{
          height: 13,
          background: T.g50,
          borderRadius: 12,
          width: '65%',
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
      <div
        style={{
          height: 10,
          background: T.g50,
          borderRadius: 12,
          width: '40%',
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
      <div
        style={{
          height: 40,
          background: T.g50,
          borderRadius: 12,
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
    </div>
  </div>
);

/* ════════════════════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ════════════════════════════════════════════════════════════════════════════ */
const AppHome = () => {
  const navigate = useNavigate();
  const { user, userProfile, refreshProfile, isAdmin, isRootAdmin, isSuperRoot } = useAuth();
  const { requireAct } = useCanAct();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [orderData, setOrderData] = useState({ quantity: 1, location: '' });
  const [deliveryCoordinates, setDeliveryCoordinates] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const preOrderIdempotencyKey = useRef<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [purchaseTab, setPurchaseTab] = useState<'future' | 'now'>('now');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [feedPage, setFeedPage] = useState(0);
  const [hasMoreProducts, setHasMoreProducts] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const canSeeAdmin = isAdmin || isRootAdmin || isSuperRoot;
  const userType = String((userProfile as any)?.user_type ?? '').toLowerCase();
  const activityShortcut =
    userType === 'comprador'
      ? { label: 'Compras', path: '/minhas-compras' }
      : userType === 'motorista'
        ? { label: 'Cargas', path: '/cargas' }
        : userType === 'agricultor' || userType === 'agente'
          ? { label: 'Pedidos', path: '/pedidos-fornecedor' }
          : { label: 'Compras', path: '/minhas-compras' };

  const filteredProducts = useMemo(() => {
    const purchaseProducts = products
      .filter((product) => !isKnownTestProduct(product))
      .filter((product) =>
        purchaseTab === 'now'
          ? isAvailableForImmediatePurchase(product.harvest_date)
          : !isAvailableForImmediatePurchase(product.harvest_date)
      );
    if (activeCategory === 'all') return purchaseProducts;
    return purchaseProducts.filter((p) => {
      if ((p as any).category) return (p as any).category === activeCategory;
      const t = (p.product_type || '').toLowerCase();
      const map: Record<string, string[]> = {
        frutas: [
          'fruta',
          'manga',
          'banana',
          'abacate',
          'maçã',
          'maca',
          'ananás',
          'ananas',
          'papaia',
          'mamão',
          'mamao',
          'pera',
          'uva',
          'melancia',
          'melao',
          'melão',
        ],
        citrus: ['laranja', 'limão', 'limao', 'tangerina', 'lima', 'citrino'],
        legumes: [
          'cenoura',
          'batata',
          'beterraba',
          'mandioca',
          'inhame',
          'abóbora',
          'abobora',
          'tomate',
          'cebola',
          'alho',
        ],
        verduras: [
          'alface',
          'couve',
          'espinafre',
          'folha',
          'rúcula',
          'rucula',
          'agrião',
          'agriao',
          'verdura',
        ],
        cereais: ['milho', 'arroz', 'trigo', 'feijão', 'feijao', 'soja', 'aveia', 'cereal'],
        tempero: [
          'pimenta',
          'jindungo',
          'gengibre',
          'tempero',
          'salsa',
          'coentro',
          'manjericão',
          'manjericao',
        ],
        pescado: ['peixe', 'pescado', 'camarão', 'camarao', 'marisco', 'bacalhau'],
        carnes: ['carne', 'frango', 'vaca', 'porco', 'cabrito'],
        ovos: ['ovo'],
        paes: ['pão', 'pao', 'padaria', 'biscoito'],
        lacteos: ['leite', 'queijo', 'iogurte', 'manteiga', 'lácteo', 'lacteo'],
        bebidas: ['suco', 'sumo', 'bebida', 'café', 'cafe', 'chá', 'cha'],
      };
      return (map[activeCategory] || []).some((k) => t.includes(k));
    });
  }, [products, activeCategory, purchaseTab]);

  /* Network status */
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  /* Fetch products — corre sempre, mesmo sem sessão (modo convidado),
     para o spinner nunca ficar preso à espera de um `user` que pode nunca existir. */
  const applyPublicSafety = useCallback(
    (items: Product[]) =>
      isNeutralPublicView(user)
        ? items.map((product) => sanitizePublicProduct(product) as Product)
        : items,
    [user]
  );

  const fetchProducts = useCallback(
    async (page = 0, append = false) => {
      if (page === 0) {
        setFeedError(false);
        let hasCachedFeed = false;
        try {
          hasCachedFeed = Boolean(
            JSON.parse(sessionStorage.getItem('agrilink:marketplace:feed') || 'null')?.products
              ?.length
          );
        } catch {}
        if (!hasCachedFeed) setLoading(true);
      } else setLoadingMore(true);

      try {
        const requestController = new AbortController();
        const requestTimeout = window.setTimeout(() => requestController.abort(), 12_000);
        let fetchedProducts;
        try {
          fetchedProducts = await fetchActiveProducts(user?.id, page, 20, requestController.signal);
        } finally {
          window.clearTimeout(requestTimeout);
        }
        const safeFeed = applyPublicSafety((fetchedProducts || []) as Product[]);
        setProducts((prev) => (append ? [...prev, ...safeFeed] : safeFeed));
        setFeedPage(page);
        setHasMoreProducts(safeFeed.length === 20);

        if (page === 0) {
          try {
            sessionStorage.setItem(
              'agrilink:marketplace:feed',
              JSON.stringify({
                expiresAt: Date.now() + 5 * 60_000,
                products: safeFeed,
              })
            );
          } catch {}
        }
      } catch (err) {
        console.error('[AgriLink] Erro ao carregar Marketplace:', err);
        if (page === 0) {
          setFeedError(true);
          try {
            const cached = JSON.parse(
              sessionStorage.getItem('agrilink:marketplace:feed') || 'null'
            );
            if (Array.isArray(cached.products)) {
              setProducts(cached.products);
              setHasMoreProducts(false);
            } else {
              setProducts([]);
            }
          } catch {
            setProducts([]);
          }
        } else {
          toast.error('Não foi possível carregar mais produtos. Tente novamente.');
        }
      } finally {
        if (page === 0) setLoading(false);
        else setLoadingMore(false);
      }
    },
    [user, applyPublicSafety]
  );

  useEffect(() => {
    let cancelled = false;
    setFeedPage(0);
    setHasMoreProducts(true);
    try {
      const cached = JSON.parse(sessionStorage.getItem('agrilink:marketplace:feed') || 'null');
      if (!cancelled && cached?.expiresAt > Date.now() && Array.isArray(cached.products)) {
        setProducts(cached.products);
        setLoading(false);
      }
    } catch {}
    void fetchProducts(0, false);
    return () => {
      cancelled = true;
    };
  }, [activeCategory, fetchProducts]);

  const handleProductUpdate = (p: Product) =>
    setProducts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
  const handleLoadMore = () => {
    if (!loadingMore && hasMoreProducts) fetchProducts(feedPage + 1, true);
  };
  const handleOpenMap = (p: Product) => {
    setSelectedProduct(p);
    setMapModalOpen(true);
  };
  const handleOpenPreOrder = (p: Product) => {
    if (!requireAct('fazer uma pré-compra')) return;
    preOrderIdempotencyKey.current = crypto.randomUUID();
    setSelectedProduct(p);
    setOrderData({ quantity: 1, location: '' });
    setDeliveryCoordinates(null);
    setModalOpen(true);
  };

  const handlePreOrderSubmit = async () => {
    if (isSubmitting) return;
    if (!selectedProduct || !user) return toast.error('Inicie sessão para continuar');
    if (!userProfile?.identity_document?.trim()) {
      setIdentityDialogOpen(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const quantity = Number(orderData.quantity || 0);
      if (!Number.isFinite(quantity) || quantity <= 0)
        throw new Error('Informe uma quantidade válida.');

      const idempotencyKey = preOrderIdempotencyKey.current ?? crypto.randomUUID();
      preOrderIdempotencyKey.current = idempotencyKey;
      const { data, error } = await supabase.rpc('create_marketplace_pre_order', {
        p_product_id: selectedProduct.id,
        p_quantity: quantity,
        p_location: orderData.location,
        p_delivery_lat: deliveryCoordinates?.latitude ?? undefined,
        p_delivery_lng: deliveryCoordinates?.longitude ?? undefined,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        const raw = [error.message, (error as any).details, (error as any).hint]
          .filter(Boolean)
          .join(' ');
        console.error('[AgriLink] create_marketplace_pre_order failed', {
          code: (error as any).code,
          message: error.message,
          details: (error as any).details,
          hint: (error as any).hint,
        });
        if (raw.includes('AUTH_REQUIRED') || (error as any).code === '42501')
          throw new Error('A sua sessão expirou. Inicie sessão novamente.');
        if (raw.includes('INVALID_QUANTITY')) throw new Error('A quantidade indicada é inválida.');
        if (raw.includes('DELIVERY_LOCATION_REQUIRED'))
          throw new Error('Informe o local de entrega.');
        if (
          raw.includes('DELIVERY_COORDINATES_PAIR_REQUIRED') ||
          raw.includes('DELIVERY_COORDINATES_INVALID')
        )
          throw new Error('O local de entrega foi informado de forma inválida. Tente novamente.');
        const stockMatch = raw.match(/INSUFFICIENT_STOCK:([0-9]+(?:\\.[0-9]+)?)/);
        if (stockMatch) {
          const available = Number(stockMatch[1]);
          setProducts((prev) =>
            prev
              .map((p) =>
                p.id === selectedProduct.id
                  ? { ...p, quantity: available, status: available > 0 ? p.status : 'removed' }
                  : p
              )
              .filter((p) => Number(p.quantity) > 0 && p.status === 'active')
          );
          throw new Error(
            available > 0
              ? `A quantidade solicitada não está disponível. Neste momento existem apenas ${available.toLocaleString('pt-AO')} ${selectedProduct.sale_unit || 'kg'} disponíveis.`
              : 'Este produto já não tem stock disponível e foi removido do Marketplace.'
          );
        }
        if (raw.includes('STOCK_UNAVAILABLE:0')) {
          setProducts((prev) => prev.filter((p) => p.id !== selectedProduct.id));
          throw new Error(
            'Este produto já não tem stock disponível e foi removido do Marketplace.'
          );
        }
        if (raw.includes('MIN_ORDER_QUANTITY'))
          throw new Error(
            `A quantidade está abaixo do mínimo desta publicação (${selectedProduct.min_order_quantity ?? 1} ${selectedProduct.sale_unit || 'kg'}).`
          );
        if (raw.includes('PRODUCT_NOT_AVAILABLE'))
          throw new Error('Este produto já não está disponível.');
        if (raw.includes('PRODUCT_NOT_FOUND')) throw new Error('Este produto já não existe.');
        if (raw.includes('SELLER_CANNOT_BUY_OWN_PRODUCT'))
          throw new Error('Não pode comprar o seu próprio produto.');
        if (raw.includes('duplicate key') || raw.includes('23505'))
          throw new Error('Esta pré-compra já foi registada. Verifique os seus pedidos.');
        throw new Error(
          error.message || 'O sistema não conseguiu criar a pré-compra. Tente novamente.'
        );
      }

      const reservation = Array.isArray(data) ? data[0] : data;
      if (!reservation) throw new Error('Não foi possível criar a reserva.');

      await savePreferredDeliveryLocation(user.id, orderData.location);
      toast.success(
        'Pedido individual enviado. Acompanhe a confirmação do fornecedor e finalize o pagamento na próxima etapa.'
      );
      // O preço final, frete e pagamento são calculados pelo servidor após a aceitação do fornecedor.
      setModalOpen(false);
      setSelectedProduct(null);
      preOrderIdempotencyKey.current = null;
      navigate(`/pagamento/${reservation.id}`);
    } catch (error: any) {
      console.error('[AgriLink] Erro ao criar pré-compra:', error);
      toast.error(error?.message || 'Não foi possível concluir a reserva.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const productSubtotal = useMemo(
    () => (selectedProduct ? orderData.quantity * selectedProduct.price : 0),
    [selectedProduct, orderData.quantity]
  );
  const fmt = (p: number) => `${p.toLocaleString('pt-AO')} Kz`;

  /* ── Loading ── */
  if (loading) return <Loader />;

  /* ── Main render ── */
  return (
    <div
      className="min-h-screen"
      style={{ background: T.canvas, fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}
    >
      {(!isOnline || feedError) && (
        <div
          role="status"
          style={{
            padding: '8px 16px',
            textAlign: 'center',
            fontSize: 14,
            fontWeight: 600,
            background: T.g50,
            color: T.g700,
          }}
        >
          {isOnline
            ? 'Não foi possível atualizar o catálogo. A mostrar os últimos produtos guardados, quando disponíveis.'
            : 'Sem ligação à internet. A mostrar os últimos produtos guardados, quando disponíveis.'}
        </div>
      )}

      {/* ═══ HEADER ════════════════════════════════════════════════════════ */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: T.canvas,
          borderBottom: `1px solid ${T.rule}`,
        }}
      >
        <div
          className="market-header-inner"
          style={{
            maxWidth: 1320,
            margin: '0 auto',
            padding: '0 16px',
            minHeight: 56,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div className="market-brand-actions">
            <button
              type="button"
              aria-label="Ir para o início da AgriLink"
              onClick={() => navigate('/')}
              style={{
                display: 'flex',
                alignItems: 'center',
                cursor: 'pointer',
                flexShrink: 0,
                border: 0,
                padding: 0,
                background: 'transparent',
              }}
            >
              <img
                src={agrilinkLogo}
                alt="AgriLink"
                style={{ height: 26, width: 'auto', objectFit: 'contain', display: 'block' }}
              />
            </button>
            {canSeeAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admindashboard')}
                aria-label="Abrir painel administrativo"
                title="Administração"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LayoutDashboard size={19} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="market-search-ticket">
            {/* Pesquisa — pílula leve, sempre visível, encolhe em mobile sem sair da navbar */}
            <button
              className="market-search"
              type="button"
              aria-label="Pesquisar produtos"
              onClick={() => navigate('/search')}
              style={{
                flex: '1 1 auto',
                minWidth: 0,
                maxWidth: 480,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                minHeight: 44,
                padding: '8px 14px',
                borderRadius: R.md,
                background: T.g50,
                border: `1px solid ${T.rule}`,
                textAlign: 'left',
                fontFamily: 'inherit',
                cursor: 'pointer',
                transition: 'background 0.15s',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.background = T.canvas;
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.background = T.g50;
              }}
            >
              <Search size={14} color={T.faint} style={{ flexShrink: 0 }} />
              <span
                style={{
                  fontSize: 14,
                  color: T.faint,
                  fontWeight: 500,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Pesquisar produtos
              </span>
            </button>

            <DailyProductPriceTicker />
          </div>
        </div>
      </header>

      {/* ═══ CATEGORY FILTERS ════════════════════════════════════════════════ */}
      <section
        style={{
          background: T.white,
          borderBottom: `1px solid ${T.rule}`,
          padding: '12px 0',
        }}
      >
        <div
          role="tablist"
          aria-label="Tipo de compra"
          style={{
            maxWidth: 1320,
            margin: '0 auto 12px',
            padding: '0 20px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 10,
          }}
        >
          {(
            [
              {
                id: 'now',
                title: 'Comprar agora',
                description: 'Pronto ou em menos de 5 dias',
                Icon: ShoppingCart,
              },
              {
                id: 'future',
                title: 'Compras de futuro',
                description: 'Colheitas previstas',
                Icon: CalendarClock,
              },
            ] as const
          ).map((tab) => {
            const selected = purchaseTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setPurchaseTab(tab.id)}
                style={{
                  minHeight: 68,
                  padding: '10px 14px',
                  textAlign: 'left',
                  borderRadius: R.md,
                  border: `1px solid ${selected ? (tab.id === 'future' ? T.gold : T.g600) : T.rule}`,
                  background: selected ? (tab.id === 'future' ? T.gold : T.g600) : T.white,
                  color: selected ? (tab.id === 'future' ? T.ink : T.white) : T.ink,
                  boxShadow: 'none',
                  transition: 'background .15s, color .15s, border-color .15s',
                }}
              >
                <span className="market-tab-copy">
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 14,
                      fontWeight: 800,
                    }}
                  >
                    <tab.Icon
                      size={17}
                      aria-hidden="true"
                      color={
                        selected && tab.id === 'now'
                          ? T.white
                          : tab.id === 'future'
                            ? T.gold
                            : T.g600
                      }
                    />
                    {tab.title}
                  </span>
                  <span
                    style={{
                      display: 'block',
                      marginTop: 4,
                      fontSize: 14,
                      opacity: selected ? 0.88 : 0.68,
                    }}
                  >
                    {tab.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div
          style={{
            maxWidth: 1320,
            margin: '0 auto',
            padding: '0 20px',
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
          className="hide-scrollbar"
        >
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                title={cat.label}
                style={{
                  flexShrink: 0,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '8px 14px 8px 10px',
                  borderRadius: R.md,
                  border: `1px solid ${active ? T.g900 : T.rule}`,
                  background: active ? T.g900 : T.g50,
                  cursor: 'pointer',
                  transition: 'background 0.15s',
                  color: active ? T.white : T.g900,
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: active ? 'rgba(255,255,255,0.18)' : T.g100,
                    transition: 'all 0.18s',
                    flexShrink: 0,
                  }}
                >
                  <cat.Icon size={14} aria-hidden="true" color={active ? T.white : T.g600} />
                </div>
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: active ? T.white : T.mid,
                    letterSpacing: '0.01em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ═══ PRODUCT GRID ═══════════════════════════════════════════════════ */}
      <main
        id="products-grid"
        style={{
          maxWidth: 1320,
          margin: '0 auto',
          padding: 'clamp(24px, 4vw, 48px) 20px clamp(80px, 12vw, 140px)',
        }}
      >
        {/* Section header */}
        <div style={{ marginBottom: 24 }}>
          <h2
            style={{
              fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
              fontSize: 'clamp(20px, 2.5vw, 26px)',
              fontWeight: 700,
              color: T.ink,
              margin: 0,
              letterSpacing: '-0.02em',
            }}
          >
            Produtos disponíveis
          </h2>
          <p style={{ fontSize: 14, color: T.faint, marginTop: 4, fontWeight: 500 }}>
            {filteredProducts.length} produtos apresentados · mais recentes primeiro
          </p>
        </div>

        {/* Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 288px), 1fr))',
            gap: 'clamp(14px, 2vw, 22px)',
          }}
        >
          {loading
            ? Array.from({ length: 8 }).map((_, i) => <ProductSkeleton key={i} />)
            : filteredProducts.map((product, i) => (
                <div key={product.id}>
                  <ProductCard
                    product={product}
                    onProductUpdate={handleProductUpdate}
                    onOpenMap={handleOpenMap}
                    onOpenPreOrder={handleOpenPreOrder}
                  />
                </div>
              ))}
        </div>

        {!loading && !feedError && hasMoreProducts && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 28 }}>
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              style={{
                minWidth: 180,
                height: 44,
                padding: '0 20px',
                borderRadius: 999,
                border: `1px solid ${T.rule}`,
                background: T.white,
                color: T.ink,
                fontSize: 14,
                fontWeight: 700,
                cursor: loadingMore ? 'wait' : 'pointer',
                boxShadow: '0 4px 18px rgba(0,0,0,0.05)',
              }}
            >
              {loadingMore ? 'A carregar…' : 'Carregar mais produtos'}
            </button>
          </div>
        )}

        {/* Falha de consulta: não confundir com catálogo vazio */}
        {!loading && feedError && filteredProducts.length === 0 && (
          <div
            role="alert"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '72px 20px',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                border: `1px solid ${T.rule}`,
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <AlertCircle size={19} color={T.g600} />
            </div>
            <h3 style={{ fontSize: 20, color: T.ink, margin: '0 0 8px', fontWeight: 700 }}>
              Não foi possível carregar os produtos
            </h3>
            <p
              style={{
                fontSize: 14,
                color: T.faint,
                maxWidth: 340,
                lineHeight: 1.65,
                marginBottom: 16,
              }}
            >
              O catálogo não respondeu. Verifique a ligação e tente novamente.
            </p>
            <button
              type="button"
              onClick={() => void fetchProducts(0, false)}
              style={{
                minHeight: 44,
                padding: '0 18px',
                borderRadius: 12,
                border: 0,
                background: T.g600,
                color: T.white,
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Empty / offline state */}
        {!loading && !feedError && filteredProducts.length === 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '100px 20px',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                border: `1px solid ${T.rule}`,
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <Package size={18} color={T.g500} />
            </div>
            <h3
              style={{
                fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                fontSize: 22,
                color: T.ink,
                margin: '0 0 10px',
                fontWeight: 700,
              }}
            >
              {isOnline ? 'Sem produtos disponíveis' : 'Sem ligação à internet'}
            </h3>
            <p style={{ fontSize: 14, color: T.faint, maxWidth: 320, lineHeight: 1.65 }}>
              {isOnline
                ? hasMoreProducts
                  ? 'Ainda estamos a procurar nesta categoria. Carregue mais produtos para continuar.'
                  : 'Não existem produtos disponíveis nesta categoria.'
                : 'Verifique a sua ligação e tente novamente. Os últimos produtos guardados serão apresentados quando disponíveis.'}
            </p>
            {!isOnline && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 14,
                  padding: '6px 12px',
                  borderRadius: 999,
                  background: T.g50,
                  color: T.g600,
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                <WifiOff size={16} /> Sem ligação
              </div>
            )}
          </div>
        )}
      </main>

      <section
        aria-label="Atalhos da aplicação"
        className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 pb-8 sm:grid-cols-3 lg:px-8"
      >
        {[
          { label: 'Mercado', path: '/mercado', Icon: Search },
          { label: 'Mapa', path: '/mapa-app', Icon: Map },
          { label: 'Mensagens', path: '/listamensagens', Icon: MessageSquare },
          { ...activityShortcut, Icon: ShoppingBag },
          { label: 'Notificações', path: '/notificacoes', Icon: Bell },
          { label: 'Perfil', path: '/perfil', Icon: UserRound },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => navigate(item.path)}
            className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-white px-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success-surface text-[var(--agri-brand-field)]">
              <item.Icon size={20} aria-hidden="true" />
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </section>

      {/* ═══ PRE-ORDER MODAL ═════════════════════════════════════════════════ */}
      <IdentityActionDialog
        open={identityDialogOpen}
        actionLabel="a pré-compra"
        onOpenChange={setIdentityDialogOpen}
        onCompleted={async () => {
          await refreshProfile();
        }}
      />

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          style={{
            maxWidth: 500,
            padding: 0,
            overflow: 'hidden',
            borderRadius: 12,
            border: `1px solid ${T.rule}`,
            boxShadow: `0 24px 80px rgba(30,42,36,0.16)`,
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '20px 24px 16px',
              background: T.white,
              borderBottom: `1px solid ${T.rule}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  background: T.g50,
                  border: `1px solid ${T.gBorder}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShoppingCart size={17} color={T.g600} />
              </div>
              <div>
                <DialogTitle
                  style={{
                    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                    fontSize: 18,
                    fontWeight: 700,
                    color: T.ink,
                    margin: 0,
                  }}
                >
                  Confirmar pedido individual
                </DialogTitle>
                <p style={{ fontSize: 14, color: T.faint, margin: 0, marginTop: 1 }}>
                  {selectedProduct?.product_type} · {selectedProduct?.farmer_name}
                </p>
              </div>
            </div>
          </div>

          {/* Body */}
          <div
            style={{
              padding: '20px 24px',
              background: T.canvas,
              maxHeight: '60vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Info notice */}
            <div
              style={{
                display: 'flex',
                gap: 11,
                padding: '11px 14px',
                borderRadius: 12,
                background: T.white,
                border: `1px solid ${T.rule}`,
              }}
            >
              <Bell size={15} color={T.g500} style={{ flexShrink: 0, marginTop: 1 }} />
              <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.6, margin: 0 }}>
                Esta compra inclui apenas este produto. O stock é reservado por 15 minutos; após a
                confirmação do fornecedor, o sistema calcula o frete e apresenta os meios de
                pagamento disponíveis.
              </p>
            </div>
            {/* Quantity */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: T.ink,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                Quantidade ({selectedProduct?.sale_unit || 'kg'})
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    padding: '4px 8px',
                    borderRadius: 12,
                    background: T.g50,
                    color: T.g600,
                    border: `1px solid ${T.gBorder}`,
                  }}
                >
                  Obrigatório
                </span>
              </label>
              <input
                type="number"
                value={orderData.quantity || ''}
                onChange={(e) => setOrderData({ ...orderData, quantity: Number(e.target.value) })}
                min={selectedProduct?.min_order_quantity ?? 1}
                max={selectedProduct?.quantity}
                step={1}
                placeholder="Ex: 500"
                style={{
                  height: 44,
                  borderRadius: 12,
                  border: `1px solid ${T.rule}`,
                  padding: '0 14px',
                  fontSize: 14,
                  outline: 'none',
                  background: T.white,
                  color: T.ink,
                  transition: 'border-color 0.18s, box-shadow 0.18s',
                  width: '100%',
                  boxSizing: 'border-box',
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = T.g600;
                  e.currentTarget.style.boxShadow = `0 0 0 3px ${T.g600}`;
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = T.rule;
                  e.currentTarget.style.boxShadow = 'none';
                }}
              />
              <p
                style={{
                  fontSize: 14,
                  color: T.faint,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <CheckCircle2 size={16} color={T.g400} />
                Disponível:{' '}
                <strong style={{ color: T.g600 }}>
                  {selectedProduct?.quantity.toLocaleString()} {selectedProduct?.sale_unit || 'kg'}
                </strong>
                {selectedProduct?.min_order_quantity != null && (
                  <span style={{ marginLeft: 6 }}>
                    · Mínimo: {selectedProduct.min_order_quantity}{' '}
                    {selectedProduct.sale_unit || 'kg'}
                  </span>
                )}
              </p>
            </div>

            {/* Location */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: T.ink,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                Local de entrega
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    padding: '4px 8px',
                    borderRadius: 12,
                    background: T.g50,
                    color: T.g600,
                    border: `1px solid ${T.gBorder}`,
                  }}
                >
                  Obrigatório
                </span>
              </label>
              <LocationAutocomplete
                value={orderData.location}
                onChange={(location) => setOrderData({ ...orderData, location })}
                onSelectLocation={(location) =>
                  setDeliveryCoordinates(
                    location ? { latitude: location.latitude, longitude: location.longitude } : null
                  )
                }
                placeholder="Ex.: Viana, Luanda ou Bairro/Zona"
                inputStyle={{
                  height: 44,
                  borderRadius: 12,
                  border: `1px solid ${T.rule}`,
                  padding: '0 12px 0 38px',
                  fontSize: 14,
                  outline: 'none',
                  background: T.white,
                  color: T.ink,
                  transition: 'border-color 0.18s, box-shadow 0.18s',
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Summary */}
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 12,
                background: T.white,
                border: `1px solid ${T.rule}`,
              }}
            >
              <p style={{ fontSize: 14, fontWeight: 800, color: T.g600, marginBottom: 12 }}>
                Resumo
              </p>
              {[
                { label: 'Subtotal', val: fmt(productSubtotal) },
                { label: 'Frete', val: 'Calculado após confirmação' },
              ].map((row) => (
                <div
                  key={row.label}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 14,
                    color: T.muted,
                    marginBottom: 8,
                  }}
                >
                  <span>{row.label}</span>
                  <span style={{ fontWeight: 600, color: T.ink }}>{row.val}</span>
                </div>
              ))}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: 10,
                  borderTop: `1px solid ${T.rule}`,
                  alignItems: 'center',
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>Total</span>
                <span
                  style={{ fontSize: 18, fontWeight: 900, color: T.g600, letterSpacing: '-0.02em' }}
                >
                  A confirmar
                </span>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div
            style={{
              padding: '14px 24px',
              display: 'flex',
              gap: 10,
              background: T.white,
              borderTop: `1px solid ${T.rule}`,
            }}
          >
            <button
              onClick={() => setModalOpen(false)}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 12,
                border: `1px solid ${T.rule}`,
                background: 'transparent',
                cursor: 'pointer',
                fontSize: 14,
                fontWeight: 700,
                color: T.mid,
                transition: 'all 0.18s',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.background = T.canvas;
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
              }}
            >
              Cancelar
            </button>
            <button
              onClick={handlePreOrderSubmit}
              disabled={isSubmitting || !orderData.location.trim() || orderData.quantity < 1}
              style={{
                flex: 2,
                minHeight: 44,
                borderRadius: 12,
                border: 'none',
                background: T.g600,
                cursor: 'pointer',
                fontSize: 14,
                fontWeight: 800,
                color: T.white,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                boxShadow: `0 2px 8px rgba(30,42,36,0.12)`,
                opacity:
                  isSubmitting || !orderData.location.trim() || orderData.quantity < 1 ? 0.5 : 1,
                transition: 'all 0.2s',
              }}
              onMouseEnter={(e) => {
                if (!(isSubmitting || !orderData.location.trim() || orderData.quantity < 1)) {
                  (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)';
                }
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
              }}
            >
              {isSubmitting ? (
                <>
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      border: '2px solid rgba(255,255,255,0.3)',
                      borderTopColor: '#fff',
                      animation: 'spin 0.8s linear infinite',
                    }}
                  />
                  A registar pré-compra...
                </>
              ) : (
                <>
                  <ShoppingCart size={15} /> Enviar pedido
                </>
              )}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Processing overlay */}
      {isSubmitting && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(30,42,36,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              background: T.white,
              padding: '36px 44px',
              borderRadius: 12,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
              border: `1px solid ${T.rule}`,
              boxShadow: `0 24px 80px rgba(0,0,0,0.2)`,
            }}
          >
            <Loader compact />
          </div>
        </div>
      )}

      {/* Map modal */}
      <Dialog open={mapModalOpen} onOpenChange={setMapModalOpen}>
        <DialogContent
          style={{
            maxWidth: 780,
            padding: 0,
            overflow: 'hidden',
            borderRadius: 12,
            border: `1px solid ${T.rule}`,
            boxShadow: `0 24px 80px rgba(30,42,36,0.16)`,
          }}
        >
          <div
            style={{
              padding: '16px 22px',
              background: T.white,
              borderBottom: `1px solid ${T.rule}`,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background: T.g50,
                border: `1px solid ${T.gBorder}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MapPin size={15} color={T.g600} />
            </div>
            <div>
              <DialogTitle
                style={{
                  fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                  fontSize: 16,
                  fontWeight: 700,
                  color: T.ink,
                  margin: 0,
                }}
              >
                Localização do fornecedor
              </DialogTitle>
              <DialogDescription style={{ fontSize: 14, color: T.faint, marginTop: 2 }}>
                {selectedProduct?.product_type} · {selectedProduct?.farmer_name}
              </DialogDescription>
            </div>
          </div>
          <ProductLocationMap
            latitude={selectedProduct?.location_lat}
            longitude={selectedProduct?.location_lng}
            className="h-[440px] rounded-none border-0"
          />
        </DialogContent>
      </Dialog>

      {/* ── Global keyframes & utility styles ── */}
      <style>{`
        

        @keyframes shimmer     { 0%,100% { opacity:1 } 50% { opacity:0.4 } }
        @keyframes breathe     { 0%,100% { opacity:1; transform:scale(1) } 50% { opacity:0.4; transform:scale(0.7) } }
        * { box-sizing: border-box; }

        .market-search-ticket { display:flex; flex:1 1 auto; min-width:0; align-items:center; gap:12px; }
        .market-brand-actions { display:flex; flex-shrink:0; align-items:center; gap:10px; }
        .market-search { flex:1 1 auto; min-width:0; max-width:480px; }
        @media (max-width: 640px) {
          #products-grid { padding-left: 14px !important; padding-right: 14px !important; }
          .market-header-inner { display:grid !important; grid-template-columns:1fr; gap:8px !important; padding-top:8px !important; padding-bottom:10px !important; }
          .market-brand-actions { width:100%; justify-content:space-between; }
          .market-search-ticket { display:flex; width:100%; min-width:0; flex-direction:column-reverse; align-items:stretch; gap:8px; }
          .market-search { width:100%; max-width:none; }
        }
      `}</style>
    </div>
  );
};

export default AppHome;
