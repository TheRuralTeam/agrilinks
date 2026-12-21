import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  Search,
  ShoppingCart,
  CalendarClock,
  LayoutDashboard,
  Apple,
  Carrot,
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
import PreOrderModal from '../components/PreOrderModal';
import IdentityActionDialog from '../components/IdentityActionDialog';
import { savePreferredDeliveryLocation } from '../features/products/deliveryLocationPreference';
import agrilinkLogo from '../assets/LogoAgriLinkOfficiallNoBackground.png';
import { fetchActiveProducts } from '../features/products/productsService';
import { isAvailableForImmediatePurchase } from '../features/products/purchaseTiming';
import DailyProductPriceTicker from '../components/DailyProductPriceTicker';
import { isNeutralPublicView, sanitizePublicProduct } from '../lib/publicData';
import { isKnownTestProduct } from '../features/products/productPresentation';
import Loader from '../components/ui/Loader';
import { FONT, R, T } from '../lib/brand';

/* Âmbar da marca fixo: os tokens T.gold* não têm o valor esperado (ficavam escuros). */
const AMBER = '#F2A030';
const AMBER_SOFT = '#FDF0DC';
const AMBER_TEXT = '#7A4A06';

/* Regra de marca: sem bordas e sem sombras em cards e botões.
   Separação por fundo (branco sobre linho). Foco = anel de 2px. */

const PAGE_SIZE = 20;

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

const CATEGORY_KEYWORDS: Record<string, string[]> = {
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

const readFeedCache = (key: string): { expiresAt: number; products: Product[] } | null => {
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
    return Array.isArray(cached?.products) ? cached : null;
  } catch {
    return null;
  }
};

/* ─── Skeleton ──────────────────────────────────────────────────────────── */
const ProductSkeleton = () => (
  <div aria-hidden="true" style={{ overflow: 'hidden', borderRadius: R.md, background: T.white }}>
    <div
      style={{
        aspectRatio: '4/3',
        background: T.g50,
        animation: 'shimmer 1.8s ease-in-out infinite',
      }}
    />
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          height: 14,
          background: T.g50,
          borderRadius: 8,
          width: '65%',
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
      <div
        style={{
          height: 12,
          background: T.g50,
          borderRadius: 8,
          width: '40%',
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
      <div
        style={{
          height: 46,
          background: T.g50,
          borderRadius: R.button,
          animation: 'shimmer 1.8s ease-in-out infinite',
        }}
      />
    </div>
  </div>
);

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
  const feedRequestId = useRef(0);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [purchaseTab, setPurchaseTab] = useState<'future' | 'now'>('now');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [feedPage, setFeedPage] = useState(0);
  const [hasMoreProducts, setHasMoreProducts] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const canSeeAdmin = isAdmin || isRootAdmin || isSuperRoot;
  const feedCacheKey = `agrilink:marketplace:feed:${user?.id ?? 'guest'}`;

  const filteredProducts = useMemo(() => {
    const byTab = products
      .filter((product) => !isKnownTestProduct(product))
      .filter((product) =>
        purchaseTab === 'now'
          ? isAvailableForImmediatePurchase(product.harvest_date)
          : !isAvailableForImmediatePurchase(product.harvest_date)
      );
    if (activeCategory === 'all') return byTab;
    const keywords = CATEGORY_KEYWORDS[activeCategory] ?? [];
    return byTab.filter((p) => {
      if (p.category) return p.category === activeCategory;
      const t = (p.product_type || '').toLowerCase();
      return keywords.some((k) => t.includes(k));
    });
  }, [products, activeCategory, purchaseTab]);

  /* Estado da ligação */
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

  /* Catálogo — corre sempre, mesmo sem sessão (modo convidado). */
  const applyPublicSafety = useCallback(
    (items: Product[]) =>
      isNeutralPublicView(user)
        ? items.map((product) => sanitizePublicProduct(product) as Product)
        : items,
    [user]
  );

  const fetchProducts = useCallback(
    async (page = 0, append = false) => {
      const requestId = ++feedRequestId.current;
      if (page === 0) {
        setFeedError(false);
        if (!readFeedCache(feedCacheKey)?.products.length) setLoading(true);
      } else setLoadingMore(true);

      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12_000);
        let fetched;
        try {
          fetched = await fetchActiveProducts(user?.id, page, PAGE_SIZE, controller.signal);
        } finally {
          window.clearTimeout(timeout);
        }
        if (requestId !== feedRequestId.current) return;
        const safeFeed = applyPublicSafety((fetched || []) as Product[]);
        setProducts((prev) =>
          append ? [...prev, ...safeFeed.filter((n) => !prev.some((p) => p.id === n.id))] : safeFeed
        );
        setFeedPage(page);
        setHasMoreProducts(safeFeed.length === PAGE_SIZE);
        if (page === 0) {
          try {
            sessionStorage.setItem(
              feedCacheKey,
              JSON.stringify({ expiresAt: Date.now() + 5 * 60_000, products: safeFeed })
            );
          } catch {
            /* cache é opcional */
          }
        }
      } catch (err) {
        if (requestId !== feedRequestId.current) return;
        console.error('[AgriLink] Erro ao carregar o Marketplace:', err);
        if (page === 0) {
          setFeedError(true);
          const cached = readFeedCache(feedCacheKey);
          setProducts((prev) => (cached ? cached.products : prev));
          setHasMoreProducts(false);
        } else {
          toast.error('Não foi possível carregar mais produtos. Tenta novamente.');
        }
      } finally {
        if (requestId === feedRequestId.current) {
          if (page === 0) setLoading(false);
          else setLoadingMore(false);
        }
      }
    },
    [user, applyPublicSafety, feedCacheKey]
  );

  /* O catálogo não depende da categoria (filtra-se no cliente): não voltar a pedir ao mudar de categoria. */
  useEffect(() => {
    setFeedPage(0);
    setHasMoreProducts(true);
    const cached = readFeedCache(feedCacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      setProducts(cached.products);
      setLoading(false);
    }
    void fetchProducts(0, false);
  }, [fetchProducts, feedCacheKey]);

  const handleProductUpdate = (p: Product) =>
    setProducts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
  const handleLoadMore = () => {
    if (!loadingMore && hasMoreProducts) void fetchProducts(feedPage + 1, true);
  };
  const handleOpenMap = (p: Product) => {
    setSelectedProduct(p);
    setMapModalOpen(true);
  };
  const handleOpenPreOrder = (p: Product) => {
    if (!requireAct('fazer uma pré-compra')) return;
    preOrderIdempotencyKey.current = crypto.randomUUID();
    setSelectedProduct(p);
    setOrderData({ quantity: p.min_order_quantity ?? 1, location: '' });
    setDeliveryCoordinates(null);
    setModalOpen(true);
  };

  const minQty = selectedProduct?.min_order_quantity ?? 1;
  const maxQty = selectedProduct?.quantity ?? Number.POSITIVE_INFINITY;
  const qtyError =
    orderData.quantity > 0 && orderData.quantity < minQty
      ? `O mínimo desta publicação é ${minQty} ${selectedProduct?.sale_unit || 'kg'}.`
      : orderData.quantity > maxQty
        ? `Só há ${Number(maxQty).toLocaleString('pt-AO')} ${selectedProduct?.sale_unit || 'kg'} disponíveis.`
        : null;
  const canSubmit =
    !isSubmitting &&
    Boolean(orderData.location.trim()) &&
    orderData.quantity >= minQty &&
    orderData.quantity <= maxQty;

  const handlePreOrderSubmit = async () => {
    if (isSubmitting || !canSubmit) return;
    if (!selectedProduct || !user) return void toast.error('Inicia sessão para continuar.');
    if (!userProfile?.identity_document?.trim()) {
      setIdentityDialogOpen(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const quantity = Number(orderData.quantity || 0);
      if (!Number.isFinite(quantity) || quantity <= 0)
        throw new Error('Indica uma quantidade válida.');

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
        console.error('[AgriLink] create_marketplace_pre_order falhou', {
          code: (error as any).code,
          message: error.message,
          details: (error as any).details,
          hint: (error as any).hint,
        });
        if (raw.includes('AUTH_REQUIRED') || (error as any).code === '42501')
          throw new Error('A tua sessão expirou. Inicia sessão novamente.');
        if (raw.includes('INVALID_QUANTITY')) throw new Error('A quantidade indicada é inválida.');
        if (raw.includes('DELIVERY_LOCATION_REQUIRED'))
          throw new Error('Indica o local de entrega.');
        if (
          raw.includes('DELIVERY_COORDINATES_PAIR_REQUIRED') ||
          raw.includes('DELIVERY_COORDINATES_INVALID')
        )
          throw new Error('O local de entrega é inválido. Tenta novamente.');
        const stockMatch = raw.match(/INSUFFICIENT_STOCK:([0-9]+(?:\.[0-9]+)?)/);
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
              ? `A quantidade pedida não está disponível. Neste momento há apenas ${available.toLocaleString('pt-AO')} ${selectedProduct.sale_unit || 'kg'}.`
              : 'Este produto já não tem stock e foi retirado do Marketplace.'
          );
        }
        if (raw.includes('STOCK_UNAVAILABLE:0')) {
          setProducts((prev) => prev.filter((p) => p.id !== selectedProduct.id));
          throw new Error('Este produto já não tem stock e foi retirado do Marketplace.');
        }
        if (raw.includes('MIN_ORDER_QUANTITY'))
          throw new Error(
            `A quantidade está abaixo do mínimo desta publicação (${selectedProduct.min_order_quantity ?? 1} ${selectedProduct.sale_unit || 'kg'}).`
          );
        if (raw.includes('PRODUCT_NOT_AVAILABLE'))
          throw new Error('Este produto já não está disponível.');
        if (raw.includes('PRODUCT_NOT_FOUND')) throw new Error('Este produto já não existe.');
        if (raw.includes('SELLER_CANNOT_BUY_OWN_PRODUCT'))
          throw new Error('Não podes comprar o teu próprio produto.');
        if (raw.includes('duplicate key') || raw.includes('23505'))
          throw new Error('Este pedido já foi registado. Vê os teus pedidos.');
        throw new Error('Não foi possível criar o pedido. Tenta novamente.');
      }

      const reservation = Array.isArray(data) ? data[0] : data;
      if (!reservation) throw new Error('Não foi possível criar a reserva.');

      await savePreferredDeliveryLocation(user.id, orderData.location);
      toast.success(
        'Pedido enviado. Acompanha a confirmação do fornecedor e paga na etapa seguinte.'
      );
      // Preço final, frete e pagamento são calculados pelo servidor após a aceitação do fornecedor.
      setModalOpen(false);
      setSelectedProduct(null);
      preOrderIdempotencyKey.current = null;
      navigate(`/pagamento/${reservation.id}`);
    } catch (error: any) {
      console.error('[AgriLink] Erro ao criar pré-compra:', error);
      toast.error(error?.message || 'Não foi possível concluir o pedido.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const tabs = [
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
  ] as const;

  return (
    <div className="min-h-screen agrilink-marketplace" style={{ background: T.canvas, fontFamily: FONT }}>
      {(!isOnline || feedError) && (
        <div
          role="status"
          style={{
            padding: '10px 16px',
            textAlign: 'center',
            fontSize: 14,
            fontWeight: 600,
            background: AMBER_SOFT,
            color: AMBER_TEXT,
          }}
        >
          {isOnline
            ? 'Não foi possível atualizar o catálogo. A mostrar os últimos produtos guardados, se existirem.'
            : 'Sem ligação à internet. A mostrar os últimos produtos guardados, se existirem.'}
        </div>
      )}

      {/* ═══ MERCADO AO VIVO ═══ */}
      <div className="home-ticker" aria-label="Mercado ao vivo">
        <div className="home-ticker-inner">
          <DailyProductPriceTicker />
        </div>
      </div>

      {/* ═══ CABEÇALHO ═══ */}
      <header className="market-header" style={{ position: 'sticky', top: 0, zIndex: 30, background: T.canvas }}>
        <div
          className="market-header-inner"
          style={{
            maxWidth: 1320,
            margin: '0 auto',
            padding: '8px 16px',
            minHeight: 60,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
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
                minHeight: 44,
              }}
            >
              <img
                src={agrilinkLogo}
                alt="AgriLink"
                style={{ height: 34, width: 'auto', maxWidth: 176, objectFit: 'contain', display: 'block' }}
              />
            </button>
            {canSeeAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admindashboard')}
                aria-label="Abrir painel administrativo"
                title="Administração"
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
                <LayoutDashboard size={19} aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            className="market-search"
            type="button"
            aria-label="Pesquisar produtos"
            onClick={() => navigate('/search')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              minHeight: 46,
              padding: '8px 16px',
              borderRadius: R.button,
              background: T.white,
              border: 0,
              textAlign: 'left',
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            <Search size={16} color={T.g600} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span
              style={{
                fontSize: 14,
                color: T.mid,
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Pesquisar produtos
            </span>
          </button>
        </div>
      </header>

      <section className="market-intro" aria-labelledby="market-page-title">
        <div style={{ maxWidth: 1320, margin: '0 auto', padding: '24px 20px 4px' }}>
        <div className="market-products-heading" style={{ marginBottom: 20, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: '0 0 6px', color: T.g600, fontSize: 11, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase' }}>Mercado AgriLink</p>
            <h1 id="market-page-title" style={{ fontSize: 'clamp(22px, 2.8vw, 30px)', fontWeight: 800, color: T.ink, margin: 0, letterSpacing: '-0.04em', lineHeight: 1.12 }}>
              Produtos do campo
            </h1>
            <p style={{ fontSize: 14, color: T.mid, margin: '7px 0 0', fontWeight: 500, lineHeight: 1.5 }}>
              Encontra produtos, compara preços e compra directamente aos produtores.
            </p>
          </div>
          {!loading && (
            <div className="market-result-count" aria-live="polite" style={{ flexShrink: 0, padding: '8px 12px', borderRadius: 999, background: T.g50, color: T.g900, fontSize: 13, fontWeight: 800 }}>
              {filteredProducts.length} {filteredProducts.length === 1 ? 'produto' : 'produtos'}
            </div>
          )}
        </div>
        </div>
      </section>

      {/* ═══ FILTROS ═══ */}
      <section className="market-filters" aria-label="Filtros do catálogo" style={{ background: T.white, padding: '14px 0' }}>
        <div
          className="market-tabs"
          style={{
            maxWidth: 1320,
            margin: '0 auto 12px',
            padding: '0 20px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 10,
          }}
        >
          {tabs.map((tab) => {
            const selected = purchaseTab === tab.id;
            const future = tab.id === 'future';
            return (
              <button
                key={tab.id}
                type="button"
                className="market-tab"
                data-future={future ? 'true' : undefined}
                aria-pressed={selected}
                onClick={() => setPurchaseTab(tab.id)}
                style={{
                  minHeight: 68,
                  padding: '10px 14px',
                  textAlign: 'left',
                  border: 0,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  borderRadius: R.button,
                  background: selected ? (future ? AMBER : T.g600) : T.g50,
                  color: selected ? (future ? T.ink : T.white) : T.ink,
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 14,
                    fontWeight: 800,
                  }}
                >
                  <tab.Icon size={17} aria-hidden="true" />
                  {tab.title}
                </span>
                <span
                  style={{
                    display: 'block',
                    marginTop: 4,
                    fontSize: 13,
                    opacity: selected ? 0.9 : 0.7,
                  }}
                >
                  {tab.description}
                </span>
              </button>
            );
          })}
        </div>

        <div className="market-category-heading" style={{ maxWidth: 1320, margin: '0 auto 8px', padding: '0 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ color: T.ink, fontSize: 13, fontWeight: 800 }}>Explorar por categoria</span>
          <span style={{ color: T.mid, fontSize: 12 }}>Escolhe o que procuras</span>
        </div>
        <div
          className="hide-scrollbar"
          style={{
            maxWidth: 1320,
            margin: '0 auto',
            padding: '0 20px',
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                className="market-category"
                aria-pressed={active}
                onClick={() => setActiveCategory(cat.id)}
                style={{
                  flexShrink: 0,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '8px 14px',
                  borderRadius: R.button,
                  border: 0,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  background: active ? T.g900 : T.g50,
                  color: active ? T.white : T.g900,
                  fontSize: 14,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                <cat.Icon size={16} aria-hidden="true" />
                {cat.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* ═══ PRODUTOS ═══ */}
      <main
        id="products-grid"
        className="market-products"
        style={{
          maxWidth: 1320,
          margin: '0 auto',
          padding: '18px 20px clamp(40px, 6vw, 72px)',
        }}
      >
        <div
          className="market-product-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 288px), 1fr))',
            gap: 'clamp(14px, 2vw, 22px)',
          }}
        >
          {loading
            ? Array.from({ length: 8 }).map((_, i) => <ProductSkeleton key={i} />)
            : filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onProductUpdate={handleProductUpdate}
                  onOpenMap={handleOpenMap}
                  onOpenPreOrder={handleOpenPreOrder}
                />
              ))}
        </div>

        {!loading && !feedError && hasMoreProducts && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 28 }}>
            <button
              type="button"
              className="market-load-more"
              onClick={handleLoadMore}
              disabled={loadingMore}
              style={{
                minWidth: 200,
                minHeight: 46,
                padding: '0 22px',
                borderRadius: R.button,
                border: 0,
                background: T.g50,
                color: T.g900,
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: 700,
                cursor: loadingMore ? 'wait' : 'pointer',
              }}
            >
              {loadingMore ? 'A carregar…' : 'Ver mais produtos'}
            </button>
          </div>
        )}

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
                width: 48,
                height: 48,
                borderRadius: 12,
                background: AMBER_SOFT,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <AlertCircle size={22} color={AMBER_TEXT} aria-hidden="true" />
            </div>
            <h2 style={{ fontSize: 20, color: T.ink, margin: '0 0 8px', fontWeight: 700 }}>
              Não foi possível carregar os produtos
            </h2>
            <p
              style={{
                fontSize: 14,
                color: T.mid,
                maxWidth: 340,
                lineHeight: 1.65,
                margin: '0 0 16px',
              }}
            >
              O catálogo não respondeu. Verifica a ligação e tenta novamente.
            </p>
            <button
              type="button"
              onClick={() => void fetchProducts(0, false)}
              style={{
                minHeight: 46,
                padding: '0 20px',
                borderRadius: R.button,
                border: 0,
                background: T.g600,
                color: T.white,
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {!loading && !feedError && filteredProducts.length === 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '80px 20px',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <Package size={22} color={T.g600} aria-hidden="true" />
            </div>
            <h2 style={{ fontSize: 22, color: T.ink, margin: '0 0 10px', fontWeight: 700 }}>
              {isOnline
                ? purchaseTab === 'future'
                  ? 'Ainda não há colheitas previstas'
                  : 'Sem produtos disponíveis'
                : 'Sem ligação à internet'}
            </h2>
            <p style={{ fontSize: 14, color: T.mid, maxWidth: 340, lineHeight: 1.65, margin: 0 }}>
              {isOnline
                ? hasMoreProducts
                  ? 'Ainda estamos a procurar nesta categoria. Vê mais produtos para continuar.'
                  : 'Não há produtos nesta categoria neste momento. Experimenta outra categoria.'
                : 'Verifica a ligação e tenta novamente. Mostramos os últimos produtos guardados quando existirem.'}
            </p>
            {activeCategory !== 'all' && (
              <button type="button" onClick={() => setActiveCategory('all')} style={{ marginTop: 16, minHeight: 44, padding: '0 18px', border: 0, borderRadius: R.button, background: T.g600, color: T.white, fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                Ver todas as categorias
              </button>
            )}
            {!isOnline && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 14,
                  padding: '6px 12px',
                  borderRadius: 999,
                  background: AMBER_SOFT,
                  color: AMBER_TEXT,
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                <WifiOff size={16} aria-hidden="true" /> Sem ligação
              </div>
            )}
          </div>
        )}
      </main>

      {/* ═══ PEDIDO ═══ */}
      <IdentityActionDialog
        open={identityDialogOpen}
        actionLabel="a pré-compra"
        onOpenChange={setIdentityDialogOpen}
        onCompleted={async () => {
          await refreshProfile();
        }}
      />

      <PreOrderModal
        variant="home"
        open={modalOpen}
        onOpenChange={setModalOpen}
        product={selectedProduct}
        quantity={orderData.quantity}
        onQuantityChange={(quantity) => setOrderData((current) => ({ ...current, quantity }))}
        location={orderData.location}
        onLocationChange={(location) => setOrderData((current) => ({ ...current, location }))}
        onDeliveryCoordinatesChange={setDeliveryCoordinates}
        quantityError={qtyError}
        canSubmit={canSubmit}
        isSubmitting={isSubmitting}
        onSubmit={handlePreOrderSubmit}
      />

      {isSubmitting && (
        <div
          role="status"
          aria-label="A registar o pedido"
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
              borderRadius: R.md,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
            }}
          >
            <Loader compact />
          </div>
        </div>
      )}

      {/* Mapa do fornecedor */}
      <Dialog open={mapModalOpen} onOpenChange={setMapModalOpen}>
        <DialogContent
          style={{
            maxWidth: 780,
            padding: 0,
            overflow: 'hidden',
            borderRadius: R.md,
            border: 0,
            boxShadow: 'none',
            fontFamily: FONT,
          }}
        >
          <div
            style={{
              padding: '16px 22px',
              background: T.white,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MapPin size={16} color={T.g600} aria-hidden="true" />
            </div>
            <div>
              <DialogTitle style={{ fontSize: 16, fontWeight: 700, color: T.ink, margin: 0 }}>
                Localização do fornecedor
              </DialogTitle>
              <DialogDescription style={{ fontSize: 14, color: T.mid, margin: '2px 0 0' }}>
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

      <style>{`
        @keyframes shimmer { 0%,100% { opacity:1 } 50% { opacity:0.45 } }
        * { box-sizing: border-box; }
        .hide-scrollbar::-webkit-scrollbar { display:none; }

        .home-ticker { background:#06582C; color:#fff; }
        .home-ticker-inner { max-width:1320px; margin:0 auto; padding:0 16px; min-height:44px; display:flex; align-items:center; gap: 0; }
        .home-ticker .daily-price-ticker,
        .home-ticker .daily-price-heading,
        .home-ticker .daily-price-heading > svg,
        .home-ticker .daily-price-item,
        .home-ticker .daily-price-item strong,
        .home-ticker .daily-price-item b,
        .home-ticker .daily-price-message,
        .home-ticker .daily-price-refresh { color:#fff; }
        .home-ticker .daily-price-heading > svg { color:#6CC24A; }
        .home-ticker .daily-price-live { color:#fff; background:rgba(255,255,255,.14); }

        .market-brand-actions { display:flex; flex-shrink:0; align-items:center; gap:10px; }
        .market-search { flex:1 1 auto; min-width:0; max-width:520px; }
        button:focus-visible { outline:3px solid #08803C; outline-offset:2px; }
        @media (max-width: 640px) {
          #products-grid { padding-left:14px !important; padding-right:14px !important; }
          .market-header-inner { display:grid !important; grid-template-columns:1fr; gap:8px !important; }
          .market-brand-actions { width:100%; justify-content:space-between; }
          .market-search { width:100%; max-width:none; }
        }

        /* Marketplace: camadas claras, navegação discreta e filtros legíveis. */
        .agrilink-marketplace .market-header {
          background: rgba(250,248,243,.88) !important;
          border-bottom: 1px solid rgba(30,42,36,.07);
          -webkit-backdrop-filter: saturate(180%) blur(18px);
          backdrop-filter: saturate(180%) blur(18px);
        }
        .agrilink-marketplace .market-header-inner { min-height: 68px !important; }
        .agrilink-marketplace .market-search {
          background: rgba(255,255,255,.9) !important;
          border: 1px solid rgba(30,42,36,.08) !important;
          border-radius: 16px !important;
          transition: border-color .18s ease, background .18s ease;
        }
        .agrilink-marketplace .market-search:hover {
          background: #fff !important;
          border-color: rgba(8,128,60,.22) !important;
        }
        .agrilink-marketplace .market-filters {
          border-top: 1px solid rgba(30,42,36,.035);
          border-bottom: 1px solid rgba(30,42,36,.07);
        }
        .agrilink-marketplace .market-tabs { gap: 12px !important; }
        .agrilink-marketplace .market-tab {
          border: 1px solid rgba(30,42,36,.07) !important;
          border-radius: 18px !important;
          min-height: 76px !important;
          transition: background .18s ease, border-color .18s ease, transform .18s ease;
        }
        .agrilink-marketplace .market-tab[aria-pressed="true"] {
          border-color: rgba(8,128,60,.16) !important;
        }
        .agrilink-marketplace .market-tab[data-future="true"][aria-pressed="true"] {
          background: #FDF0DC !important;
          border-color: rgba(242,160,48,.28) !important;
          color: #65430E !important;
        }
        .agrilink-marketplace .market-category {
          border: 1px solid rgba(30,42,36,.055) !important;
          transition: background .18s ease, border-color .18s ease;
        }
        .agrilink-marketplace .market-category[aria-pressed="true"] {
          background: #06582C !important;
          border-color: #06582C !important;
        }
        .agrilink-marketplace .market-products-heading h1 {
          letter-spacing: -.035em !important;
          font-weight: 800 !important;
        }
        .agrilink-marketplace .market-product-grid { align-items: stretch; }
        .agrilink-marketplace .market-load-more {
          border: 1px solid rgba(8,128,60,.12) !important;
          border-radius: 16px !important;
          transition: background .18s ease, transform .18s ease;
        }
        .agrilink-marketplace .market-load-more:hover:not(:disabled) {
          background: #EAF3E9 !important;
          transform: translateY(-1px);
        }
        .agrilink-marketplace button:focus-visible {
          outline: 3px solid rgba(8,128,60,.3) !important;
          outline-offset: 3px !important;
        }
        @media (max-width: 640px) {
          .agrilink-marketplace .market-header-inner { padding: 10px 14px !important; }
          .agrilink-marketplace .market-tabs { gap: 8px !important; padding-left: 14px !important; padding-right: 14px !important; }
          .agrilink-marketplace .market-tab { min-height: 74px !important; padding: 10px 11px !important; }
          .agrilink-marketplace .market-tab > span:first-child { font-size: 13px !important; }
          .agrilink-marketplace .market-tab > span:last-child { font-size: 11.5px !important; line-height: 1.3; }
          .agrilink-marketplace .market-product-grid { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 10px !important; }
        }
        @media (max-width: 420px) {
          .agrilink-marketplace .market-product-grid { grid-template-columns: minmax(0,1fr) !important; gap: 14px !important; }
          .agrilink-marketplace .market-result-count { padding: 7px 10px !important; font-size: 12px !important; }
        }
        @media (min-width: 421px) and (max-width: 640px) {
          .agrilink-marketplace .market-product-grid { grid-template-columns: repeat(2, minmax(0,1fr)) !important; }
        }


        /* Cartões do catálogo: produto primeiro, acções claras e discretas. */
        .agrilink-marketplace .agrilink-product-card {
          border: 1px solid rgba(30,42,36,.075) !important;
          border-radius: 22px !important;
          box-shadow: 0 5px 20px rgba(30,42,36,.045);
          transition: transform .2s ease, box-shadow .2s ease, border-color .2s ease;
        }
        .agrilink-marketplace .agrilink-product-card:hover {
          transform: translateY(-3px);
          border-color: rgba(8,128,60,.18) !important;
          box-shadow: 0 12px 28px rgba(30,42,36,.085);
        }
        .agrilink-marketplace .agrilink-product-card > div:first-child {
          border-radius: 21px 21px 0 0;
        }
        .agrilink-marketplace .agrilink-product-card > div:nth-child(2) {
          padding: 16px 17px 15px !important;
        }
        .agrilink-marketplace .agrilink-product-card h3 {
          font-size: 16px !important;
          font-weight: 800 !important;
          letter-spacing: -.03em !important;
        }
        .agrilink-marketplace .agrilink-product-cta {
          border-radius: 14px !important;
          min-height: 48px !important;
          font-weight: 800 !important;
          transition: transform .16s ease, filter .16s ease;
        }
        .agrilink-marketplace .agrilink-product-cta:hover {
          filter: brightness(.96);
          transform: translateY(-1px);
        }
        .agrilink-marketplace .agrilink-product-card button:focus-visible {
          outline: 3px solid rgba(8,128,60,.3) !important;
          outline-offset: 3px !important;
        }
        @media (max-width: 640px) {
          .agrilink-marketplace .agrilink-product-card { border-radius: 18px !important; }
          .agrilink-marketplace .agrilink-product-card > div:first-child { border-radius: 17px 17px 0 0; }
          .agrilink-marketplace .agrilink-product-card > div:nth-child(2) { padding: 12px !important; }
          .agrilink-marketplace .agrilink-product-card h3 { font-size: 14px !important; }
          .agrilink-marketplace .agrilink-product-cta { min-height: 44px !important; font-size: 12px !important; }
        }

        @media (prefers-reduced-motion: reduce) {
          * { animation-duration:.01ms !important; animation-iteration-count:1 !important; transition-duration:.01ms !important; scroll-behavior:auto !important; }
        }
      `}</style>
    </div>
  );
};

export default AppHome;
