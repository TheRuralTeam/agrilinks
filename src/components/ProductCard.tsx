import React, { useState, useRef, useEffect, useCallback, memo } from 'react';
import { toast } from 'sonner';
import {
  Apple,
  BadgeCheck,
  CalendarDays,
  Carrot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Egg,
  Fish,
  Flame,
  Heart,
  Images,
  Leaf,
  MapPin,
  MessageCircle,
  Package,
  Reply,
  Send,
  ShoppingCart,
  ThumbsUp,
  Wheat,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from '../contexts/AuthContext';
import { useCanAct } from '../hooks/useCanAct';
import { useNavigate } from 'react-router-dom';
import { fetchProductComments } from '../features/products/productsService';
import { isAvailableForImmediatePurchase } from '../features/products/purchaseTiming';
import { getProvincesForCountry } from '../data/country-locations';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';
import SimpleLeafletMap from './SimpleLeafletMap';
import { FONT, R, T } from '../lib/brand';

/* Âmbar da marca fixo: os tokens T.gold* não têm o valor esperado (ficavam escuros). */
const AMBER = '#F2A030';
const AMBER_SOFT = '#FDF0DC';
const AMBER_TEXT = '#7A4A06';

/* Regra de marca: sem bordas e sem sombras em cards e botões.
   A separação faz-se por fundo (branco sobre linho, linho sobre branco).
   Estado seleccionado = fundo + cor, nunca só contorno. */

const styles: Record<string, React.CSSProperties> = {
  card: {
    background: T.white,
    borderRadius: R.md,
    overflow: 'hidden',
    position: 'relative',
    cursor: 'pointer',
    fontFamily: FONT,
  },
  imageWrap: {
    position: 'relative',
    background: T.g50,
    width: '100%',
    aspectRatio: '4 / 3',
    overflow: 'hidden',
  },
  content: { padding: '14px 16px 12px', background: T.white },
  title: {
    margin: 0,
    fontWeight: 700,
    fontSize: 16,
    color: T.ink,
    letterSpacing: '-0.02em',
    lineHeight: 1.3,
    minHeight: 40,
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
  },
  price: {
    fontSize: 18,
    fontWeight: 800,
    color: T.ink,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  buyBtn: {
    width: '100%',
    border: 0,
    borderRadius: R.button,
    minHeight: 46,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  textBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    background: 'transparent',
    border: 0,
    cursor: 'pointer',
    borderRadius: R.button,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    padding: '8px 10px',
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 600,
  },
  commentInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: R.button,
    border: '2px solid transparent',
    padding: '0 14px',
    fontFamily: 'inherit',
    fontSize: 14,
    outline: 'none',
    background: T.canvas,
    color: T.ink,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: '50%',
    background: T.g600,
    border: 0,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  noPhoto: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: T.g50,
    color: T.g600,
  },
  roundBtn: {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    width: 44,
    height: 44,
    borderRadius: '50%',
    border: 0,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(255,255,255,0.92)',
    color: T.ink,
  },
  counter: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '4px 10px',
    borderRadius: 999,
    background: 'rgba(30,42,36,0.72)',
    color: '#fff',
    fontSize: 12,
    fontWeight: 700,
    pointerEvents: 'none',
  },
};

/* ─── Types ─────────────────────────────────────────────────────────────── */
interface CommentReply {
  id: string;
  user_id: string;
  reply_text: string;
  created_at: string;
  user_name?: string;
  user_type?: string;
}
interface Comment {
  id: string;
  user_id: string;
  comment_text: string;
  created_at: string;
  user_name: string;
  user_type: string;
  user_avatar?: string | null;
  likes_count?: number;
  is_liked?: boolean;
  replies?: CommentReply[];
}
export interface Product {
  sale_unit?: string | null;
  min_order_quantity?: number | null;
  package_weight_kg?: number | null;
  product_variety?: string | null;
  product_condition?: string | null;
  packaging_type?: string | null;
  id: string;
  product_type: string;
  description?: string | null;
  quantity: number;
  harvest_date: string;
  price: number;
  province_id: string;
  municipality_id: string;
  farmer_name: string;
  contact?: string;
  photos: string[] | null;
  status: string;
  created_at: string | null;
  user_id: string;
  location_lat?: number | null;
  location_lng?: number | null;
  category?: string | null;
  likes_count?: number;
  is_liked?: boolean;
  comments?: Comment[];
  comments_count?: number;
  user_verified?: boolean;
}

/* ─── Helpers ───────────────────────────────────────────────────────────── */
const angolaProvinces = getProvincesForCountry('AO');
const normalizeLabel = (value: string) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLocaleLowerCase('pt-AO');

const resolveProductLocation = (product: Product) => {
  const province = angolaProvinces.find(
    (item) =>
      normalizeLabel(item.id) === normalizeLabel(product.province_id) ||
      normalizeLabel(item.name) === normalizeLabel(product.province_id)
  );
  const municipality = province?.municipalities.find(
    (item) =>
      normalizeLabel(item.id) === normalizeLabel(product.municipality_id) ||
      normalizeLabel(item.name) === normalizeLabel(product.municipality_id)
  );
  return [
    ...new Set(
      [municipality?.name ?? product.municipality_id, province?.name ?? product.province_id]
        .map((name) => (name ?? '').trim())
        .filter(Boolean)
    ),
  ].join(', ');
};

const getProductCategoryIcon = (product: Product): LucideIcon => {
  const label = normalizeLabel(`${product.category ?? ''} ${product.product_type}`);
  if (/frut|manga|banana|laranja|limao|citr/.test(label)) return Apple;
  if (/cereal|milho|arroz|trigo|feijao/.test(label)) return Wheat;
  if (/legume|verdura|couve|cenoura|hort/.test(label)) return Carrot;
  if (/pesc|peixe|marisco/.test(label)) return Fish;
  if (/ovo/.test(label)) return Egg;
  if (/tempero|pimenta|gengibre/.test(label)) return Flame;
  if (/folha|agri|salada/.test(label)) return Leaf;
  return Package;
};

const ROLE_LABEL: Record<string, string> = {
  agricultor: 'Produtor',
  produtor: 'Produtor',
  comprador: 'Comprador',
  motorista: 'Motorista',
  agente: 'Agente',
};
const roleLabel = (type?: string | null) => ROLE_LABEL[(type ?? '').toLowerCase()] ?? 'Utilizador';

const initialsOf = (name?: string | null) =>
  (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toLocaleUpperCase('pt-AO') || 'A';

const formatPrice = (p: number) =>
  `${Number(p).toLocaleString('pt-AO', { maximumFractionDigits: 2 })} Kz`;
const formatQty = (q: number) => Number(q).toLocaleString('pt-AO');
const formatDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('pt-AO', { day: '2-digit', month: 'short' }) : '';
const formatHarvestDate = (d: string | null | undefined) => {
  const match = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : 'Data por confirmar';
};

/* ─── Galeria partilhada (card e modal) ─────────────────────────────────── */
interface ProductGalleryProps {
  photos: string[];
  title: string;
  Icon: LucideIcon;
  onOpen: (index: number) => void;
  overlay?: React.ReactNode;
  showThumbs?: boolean;
}

const ProductGallery: React.FC<ProductGalleryProps> = ({
  photos,
  title,
  Icon,
  onOpen,
  overlay,
  showThumbs = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const last = photos.length - 1;

  const scrollToIndex = (i: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ left: Math.min(Math.max(i, 0), last) * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <>
      <div style={styles.imageWrap}>
        {photos.length > 0 ? (
          <>
            <div
              ref={ref}
              aria-label="Fotografias do produto"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
              }}
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                overflowX: 'auto',
                overflowY: 'hidden',
                scrollSnapType: 'x mandatory',
                overscrollBehaviorX: 'contain',
                scrollbarWidth: 'none',
              }}
            >
              {photos.map((photo, i) => (
                <button
                  key={photo + i}
                  type="button"
                  aria-label={`Ampliar fotografia ${i + 1} de ${photos.length} de ${title}`}
                  onClick={() => onOpen(i)}
                  style={{
                    flex: '0 0 100%',
                    minWidth: 0,
                    scrollSnapAlign: 'start',
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    cursor: 'zoom-in',
                    display: 'block',
                  }}
                >
                  <img
                    src={photo}
                    alt={`${title} ${i + 1}`}
                    loading="lazy"
                    decoding="async"
                    style={{
                      display: 'block',
                      width: '100%',
                      height: '100%',
                      aspectRatio: '4/3',
                      objectFit: 'cover',
                    }}
                  />
                </button>
              ))}
            </div>
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Fotografia anterior"
                  onClick={() => scrollToIndex(index - 1)}
                  style={{
                    ...styles.roundBtn,
                    left: 8,
                    opacity: index === 0 ? 0 : 1,
                    pointerEvents: index === 0 ? 'none' : 'auto',
                  }}
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Fotografia seguinte"
                  onClick={() => scrollToIndex(index + 1)}
                  style={{
                    ...styles.roundBtn,
                    right: 8,
                    opacity: index >= last ? 0 : 1,
                    pointerEvents: index >= last ? 'none' : 'auto',
                  }}
                >
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
                <span style={styles.counter} aria-hidden="true">
                  <Images size={13} /> {Math.min(index + 1, photos.length)}/{photos.length}
                </span>
              </>
            )}
          </>
        ) : (
          <div style={styles.noPhoto} role="img" aria-label="Produto sem fotografia">
            <Icon size={36} aria-hidden="true" />
          </div>
        )}
        {overlay}
      </div>

      {showThumbs && photos.length > 1 && (
        <div
          style={{
            display: 'flex',
            gap: 8,
            padding: '10px 16px 0',
            overflowX: 'auto',
            scrollbarWidth: 'none',
            background: T.white,
          }}
        >
          {photos.slice(0, 10).map((photo, i) => (
            <button
              key={photo + i}
              type="button"
              aria-label={`Ver fotografia ${i + 1}`}
              aria-current={i === index}
              onClick={() => scrollToIndex(i)}
              style={{
                width: 56,
                height: 56,
                padding: 0,
                border: 0,
                borderRadius: R.button,
                overflow: 'hidden',
                flexShrink: 0,
                cursor: 'pointer',
                background: T.g50,
                opacity: i === index ? 1 : 0.5,
                transform: i === index ? 'scale(1.04)' : 'none',
                transition: 'opacity .2s ease, transform .2s ease',
              }}
            >
              <img
                src={photo}
                alt=""
                loading="lazy"
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </button>
          ))}
        </div>
      )}
    </>
  );
};

/* ─── Selos sobre a fotografia (card e modal) ───────────────────────────── */
const ProductBadges: React.FC<{ availableNow: boolean; harvestDate: string; isNew: boolean }> = ({
  availableNow,
  harvestDate,
  isNew,
}) => (
  <div
    style={{
      position: 'absolute',
      top: 10,
      left: 10,
      display: 'flex',
      flexWrap: 'wrap',
      gap: 6,
      pointerEvents: 'none',
    }}
  >
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 700,
        background: availableNow ? T.g50 : AMBER_SOFT,
        color: availableNow ? T.g900 : AMBER_TEXT,
      }}
    >
      {availableNow ? (
        <CheckCircle2 size={13} aria-hidden="true" />
      ) : (
        <CalendarDays size={13} aria-hidden="true" />
      )}
      {availableNow ? 'Disponível agora' : `Colheita ${formatHarvestDate(harvestDate).slice(0, 5)}`}
    </span>
    {isNew && (
      <span
        style={{
          padding: '4px 10px',
          borderRadius: 999,
          fontSize: 12,
          fontWeight: 700,
          background: T.g900,
          color: T.white,
        }}
      >
        Novo
      </span>
    )}
  </div>
);

/* ─── Bloco de informação (modal) ───────────────────────────────────────── */
const InfoTile: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div style={{ padding: '10px 12px', borderRadius: R.md, background: T.g50, minWidth: 0 }}>
    <div style={{ color: T.mid, fontSize: 12, fontWeight: 600 }}>{label}</div>
    <div
      style={{
        marginTop: 3,
        color: T.ink,
        fontSize: 14,
        fontWeight: 800,
        overflowWrap: 'anywhere',
      }}
    >
      {value}
    </div>
  </div>
);

/* ─── Visualizador de fotografias ───────────────────────────────────────── */
interface PhotoViewerProps {
  open: boolean;
  photos: string[];
  index: number;
  title: string;
  onIndexChange: (index: number) => void;
  onOpenChange: (open: boolean) => void;
}

const PhotoViewer: React.FC<PhotoViewerProps> = ({
  open,
  photos,
  index,
  title,
  onIndexChange,
  onOpenChange,
}) => {
  const count = photos.length;
  const touchStartX = useRef<number | null>(null);
  const go = useCallback(
    (delta: number) => {
      if (count < 2) return;
      onIndexChange((index + delta + count) % count);
    },
    [index, count, onIndexChange]
  );

  if (!count) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="[&>button]:text-white [&>button]:opacity-100"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') go(-1);
          if (e.key === 'ArrowRight') go(1);
        }}
        style={{
          width: 'min(960px, calc(100vw - 16px))',
          maxWidth: 960,
          height: 'min(720px, calc(100dvh - 16px))',
          padding: 0,
          gap: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: R.md,
          border: 0,
          boxShadow: 'none',
          background: '#1E2A24',
          fontFamily: FONT,
        }}
      >
        <DialogTitle className="sr-only">{`Fotografias de ${title}`}</DialogTitle>
        <DialogDescription className="sr-only">
          {`Fotografia ${index + 1} de ${count}. Usa as setas para mudar de fotografia.`}
        </DialogDescription>

        <div
          style={{
            position: 'relative',
            flex: 1,
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0].clientX;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current == null) return;
            const dx = e.changedTouches[0].clientX - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <img
            src={photos[index]}
            alt={`${title}, fotografia ${index + 1} de ${count}`}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }}
          />
          {count > 1 && (
            <>
              <button
                type="button"
                aria-label="Fotografia anterior"
                onClick={() => go(-1)}
                style={{ ...styles.roundBtn, left: 12 }}
              >
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Fotografia seguinte"
                onClick={() => go(1)}
                style={{ ...styles.roundBtn, right: 12 }}
              >
                <ChevronRight size={22} aria-hidden="true" />
              </button>
            </>
          )}
          <span style={{ ...styles.counter, left: 14, right: 'auto', top: 14, bottom: 'auto' }}>
            {index + 1} / {count}
          </span>
        </div>

        {count > 1 && (
          <div
            style={{
              display: 'flex',
              gap: 8,
              padding: 12,
              overflowX: 'auto',
              justifyContent: 'center',
              background: '#16201A',
            }}
          >
            {photos.map((photo, i) => (
              <button
                key={photo + i}
                type="button"
                aria-label={`Ver fotografia ${i + 1}`}
                aria-current={i === index}
                onClick={() => onIndexChange(i)}
                style={{
                  width: 56,
                  height: 56,
                  padding: 0,
                  border: 0,
                  borderRadius: 8,
                  overflow: 'hidden',
                  flexShrink: 0,
                  cursor: 'pointer',
                  background: 'transparent',
                  opacity: i === index ? 1 : 0.5,
                  transform: i === index ? 'scale(1.06)' : 'none',
                }}
              >
                <img
                  src={photo}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

/* ─── Cartão ────────────────────────────────────────────────────────────── */
interface ProductCardProps {
  product: Product;
  onProductUpdate?: (product: Product) => void;
  onOpenMap?: (product: Product) => void;
  onOpenPreOrder?: (product: Product) => void;
  openCommentsOnMount?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = memo(
  ({ product, onProductUpdate, onOpenMap, onOpenPreOrder, openCommentsOnMount = false }) => {
    const { user } = useAuth();
    const { requireAct } = useCanAct();
    const navigate = useNavigate();
    const commentsRef = useRef<HTMLDivElement>(null);
    const commentsRequested = useRef(false);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerIndex, setViewerIndex] = useState(0);
    const [commentVisible, setCommentVisible] = useState(openCommentsOnMount);
    const [comment, setComment] = useState('');
    const [replyingTo, setReplyingTo] = useState<string | null>(null);
    const [replyText, setReplyText] = useState('');
    const [mapModalOpen, setMapModalOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [commentsLoading, setCommentsLoading] = useState(false);
    const [commentsLoaded, setCommentsLoaded] = useState(false);

    const photos = (product.photos ?? []).filter(Boolean);
    const commentsCount = commentsLoaded
      ? (product.comments?.length ?? 0)
      : (product.comments_count ?? product.comments?.length ?? 0);

    const createdAt = product.created_at ? new Date(product.created_at).getTime() : Number.NaN;
    const productAge = Date.now() - createdAt;
    const isNew = Number.isFinite(createdAt) && productAge >= 0 && productAge < 48 * 60 * 60 * 1000;
    const availableNow = isAvailableForImmediatePurchase(product.harvest_date);
    const ProductIcon = getProductCategoryIcon(product);
    const productLocation = resolveProductLocation(product);
    const unit = product.sale_unit || 'kg';

    const openViewer = (i: number) => {
      setViewerIndex(i);
      setViewerOpen(true);
    };

    const loadComments = useCallback(async () => {
      if (commentsRequested.current) return;
      commentsRequested.current = true;
      setCommentsLoading(true);
      try {
        const comments = await fetchProductComments(product.id, user?.id);
        onProductUpdate?.({ ...product, comments });
        setCommentsLoaded(true);
      } catch {
        commentsRequested.current = false;
        toast.error('Não foi possível carregar os comentários.');
      } finally {
        setCommentsLoading(false);
      }
    }, [product, user?.id, onProductUpdate]);

    const toggleComments = () => {
      const next = !commentVisible;
      setCommentVisible(next);
      if (next) void loadComments();
    };

    /* Do modal: fecha os detalhes e abre os comentários do card */
    const openCommentsFromDetails = () => {
      setDetailsOpen(false);
      setCommentVisible(true);
      void loadComments();
      window.setTimeout(
        () => commentsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        300
      );
    };

    useEffect(() => {
      if (openCommentsOnMount) void loadComments();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openCommentsOnMount]);

    useEffect(() => {
      if (openCommentsOnMount && commentsLoaded) {
        commentsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, [openCommentsOnMount, commentsLoaded]);

    const toggleLike = async () => {
      if (!requireAct('dar like')) return;
      if (!user || !onProductUpdate) return;
      onProductUpdate({
        ...product,
        is_liked: !product.is_liked,
        likes_count: product.is_liked
          ? Math.max((product.likes_count || 1) - 1, 0)
          : (product.likes_count || 0) + 1,
      });
      try {
        if (product.is_liked) {
          const { error } = await supabase
            .from('product_likes')
            .delete()
            .eq('product_id', product.id)
            .eq('user_id', user.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('product_likes')
            .insert({ product_id: product.id, user_id: user.id });
          if (error) throw error;
        }
      } catch {
        onProductUpdate(product);
        toast.error('Não foi possível guardar o teu gosto.');
      }
    };

    const addComment = async () => {
      if (!comment.trim()) return toast.error('Escreve um comentário.');
      if (!requireAct('comentar')) return;
      if (!user || !onProductUpdate) return;
      try {
        const { data: newComment, error: commentError } = await supabase
          .from('product_comments')
          .insert({ product_id: product.id, user_id: user.id, comment_text: comment.trim() })
          .select()
          .single();
        if (commentError) throw commentError;
        if (!newComment) throw new Error('O comentário não foi criado.');
        const { data: userData, error: userError } = await supabase
          .from('public_user_profiles')
          .select('full_name, user_type, avatar_url')
          .eq('id', user.id)
          .maybeSingle();
        if (userError) console.error('[AgriLink] Perfil público do autor indisponível:', userError);
        const commentWithUserInfo: Comment = {
          ...newComment,
          user_name: userData?.full_name?.trim() || 'Utilizador AgriLink',
          user_type: userData?.user_type || 'utilizador',
          user_avatar: userData?.avatar_url || null,
          likes_count: 0,
          is_liked: false,
          replies: [],
        };
        onProductUpdate({
          ...product,
          comments: [commentWithUserInfo, ...(product.comments || [])],
        });
        setComment('');
        toast.success('Comentário adicionado.');
      } catch {
        toast.error('Não foi possível adicionar o comentário.');
      }
    };

    const toggleCommentLike = async (commentId: string, isLiked: boolean) => {
      if (!requireAct('reagir')) return;
      if (!user || !onProductUpdate) return;
      try {
        if (isLiked) {
          const { error } = await supabase
            .from('comment_likes')
            .delete()
            .eq('comment_id', commentId)
            .eq('user_id', user.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('comment_likes')
            .insert({ comment_id: commentId, user_id: user.id });
          if (error) throw error;
        }
        onProductUpdate({
          ...product,
          comments: product.comments?.map((c) =>
            c.id === commentId
              ? {
                  ...c,
                  is_liked: !isLiked,
                  likes_count: isLiked
                    ? Math.max((c.likes_count || 1) - 1, 0)
                    : (c.likes_count || 0) + 1,
                }
              : c
          ),
        });
      } catch {
        toast.error('Não foi possível guardar a reacção.');
      }
    };

    const addReply = async (commentId: string) => {
      if (!replyText.trim()) return toast.error('Escreve uma resposta.');
      if (!requireAct('responder')) return;
      if (!user || !onProductUpdate) return;
      try {
        const { data: newReply, error: replyError } = await supabase
          .from('comment_replies')
          .insert({ comment_id: commentId, user_id: user.id, reply_text: replyText.trim() })
          .select()
          .single();
        if (replyError) throw replyError;
        if (!newReply) throw new Error('A resposta não foi criada.');
        const { data: userData, error: userError } = await supabase
          .from('public_user_profiles')
          .select('full_name, user_type')
          .eq('id', user.id)
          .maybeSingle();
        if (userError) console.error('[AgriLink] Perfil público do autor indisponível:', userError);
        const replyWithUser: CommentReply = {
          ...newReply,
          user_name: userData?.full_name?.trim() || 'Utilizador AgriLink',
          user_type: userData?.user_type || 'utilizador',
        };
        onProductUpdate({
          ...product,
          comments: product.comments?.map((c) =>
            c.id === commentId ? { ...c, replies: [...(c.replies || []), replyWithUser] } : c
          ),
        });
        setReplyText('');
        setReplyingTo(null);
        toast.success('Resposta adicionada.');
      } catch {
        toast.error('Não foi possível adicionar a resposta.');
      }
    };

    const openMap = () => {
      setDetailsOpen(false);
      if (onOpenMap) onOpenMap(product);
      else setMapModalOpen(true);
    };

    const ctaStyle: React.CSSProperties = {
      ...styles.buyBtn,
      background: availableNow ? T.g600 : AMBER,
      color: availableNow ? T.white : T.ink,
    };
    const ctaLabel = availableNow ? 'Comprar agora' : 'Reservar colheita';
    const CtaIcon = availableNow ? ShoppingCart : CalendarDays;

    const focusOn = (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = T.g600;
    };
    const focusOff = (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = 'transparent';
    };

    const likeButtonStyle: React.CSSProperties = {
      ...styles.textBtn,
      color: product.is_liked ? T.g600 : T.mid,
      background: product.is_liked ? T.g50 : 'transparent',
    };

    const specs: { label: string; value: string }[] = [
      product.min_order_quantity != null
        ? { label: 'Pedido mínimo', value: `${product.min_order_quantity} ${unit}` }
        : null,
      product.package_weight_kg != null
        ? { label: 'Peso por embalagem', value: `${product.package_weight_kg} kg` }
        : null,
      product.product_variety ? { label: 'Variedade', value: product.product_variety } : null,
      product.product_condition ? { label: 'Estado', value: product.product_condition } : null,
      product.packaging_type ? { label: 'Acondicionamento', value: product.packaging_type } : null,
    ].filter((item): item is { label: string; value: string } => item !== null);

    return (
      <>
        <article
          style={styles.card}
          role="group"
          tabIndex={0}
          className="agrilink-product-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label={`${product.product_type}, ${formatPrice(product.price)} por ${unit}. Prima Enter para ver os detalhes.`}
          onClick={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              target.closest('button, a, input, textarea, select, [data-comments]')
            )
              return;
            setDetailsOpen(true);
          }}
          onKeyDown={(event) => {
            if (
              event.target !== event.currentTarget ||
              (event.key !== 'Enter' && event.key !== ' ')
            )
              return;
            event.preventDefault();
            setDetailsOpen(true);
          }}
        >
          {/* Fotografias: deslizar para ver mais, tocar para ampliar */}
          <ProductGallery
            photos={photos}
            title={product.product_type}
            Icon={ProductIcon}
            onOpen={openViewer}
            overlay={
              <ProductBadges
                availableNow={availableNow}
                harvestDate={product.harvest_date}
                isNew={isNew}
              />
            }
          />

          {/* Conteúdo */}
          <div style={styles.content}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) max-content',
                alignItems: 'start',
                gap: 8,
              }}
            >
              <h3 style={styles.title}>{product.product_type}</h3>
              <div>
                <span style={styles.price}>{formatPrice(product.price)}</span>
                <span style={{ fontSize: 13, color: T.mid }}> / {unit}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(`/perfil/${product.user_id}`)}
              aria-label={`Ver perfil de ${product.farmer_name}`}
              style={{
                ...styles.textBtn,
                justifyContent: 'flex-start',
                padding: '0',
                marginTop: 2,
                color: T.mid,
                fontWeight: 600,
                textAlign: 'left',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {product.farmer_name}
              </span>
              {product.user_verified && (
                <BadgeCheck
                  size={16}
                  color={T.g600}
                  aria-label="Perfil verificado"
                  style={{ flexShrink: 0 }}
                />
              )}
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, margin: '2px 0 12px', minWidth: 0 }}>
              <p style={{ display: 'flex', alignItems: 'center', gap: 5, margin: 0, minWidth: 0, fontSize: 12, color: T.mid }}>
                <MapPin size={14} color={T.g600} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {productLocation}
                </span>
              </p>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 7 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 8px', borderRadius: 8, background: T.g50, color: T.g900, fontSize: 12, fontWeight: 700 }}>
                  <Package size={13} aria-hidden="true" />
                  {formatQty(product.quantity)} {unit} disponíveis
                </span>
                {product.min_order_quantity != null && (
                  <span style={{ color: T.mid, fontSize: 11, fontWeight: 600 }}>
                    Mín. {formatQty(product.min_order_quantity)} {unit}
                  </span>
                )}
              </div>
            </div>

            {onOpenPreOrder && (
              <button type="button" className="agrilink-product-cta" style={ctaStyle} onClick={() => onOpenPreOrder(product)}>
                <CtaIcon size={18} aria-hidden="true" /> {ctaLabel}
              </button>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8 }}>
              <button
                type="button"
                aria-label={
                  product.is_liked
                    ? `Remover gosto de ${product.product_type}`
                    : `Gostar de ${product.product_type}`
                }
                aria-pressed={Boolean(product.is_liked)}
                style={likeButtonStyle}
                onClick={toggleLike}
              >
                <Heart size={18} aria-hidden="true" fill={product.is_liked ? T.g600 : 'none'} />
                {product.likes_count ? <span>{product.likes_count}</span> : null}
              </button>
              <button
                type="button"
                aria-label={`Comentários de ${product.product_type}`}
                aria-expanded={commentVisible}
                style={{
                  ...styles.textBtn,
                  color: commentVisible ? T.g600 : T.mid,
                  background: commentVisible ? T.g50 : 'transparent',
                }}
                onClick={toggleComments}
              >
                <MessageCircle size={18} aria-hidden="true" />
                {commentsCount > 0 ? <span>{commentsCount}</span> : null}
              </button>
            </div>

            {commentVisible && (
              <div ref={commentsRef} data-comments style={{ marginTop: 10, paddingTop: 12 }}>
                {commentsLoading ? (
                  <p
                    role="status"
                    style={{ color: T.faint, textAlign: 'center', fontSize: 14, margin: '12px 0' }}
                  >
                    A carregar comentários…
                  </p>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                      <input
                        style={styles.commentInput}
                        aria-label="Escrever comentário"
                        placeholder="Escreve um comentário…"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void addComment();
                          }
                        }}
                        onFocus={focusOn}
                        onBlur={focusOff}
                      />
                      <button
                        type="button"
                        aria-label="Enviar comentário"
                        style={{ ...styles.sendBtn, opacity: comment.trim() ? 1 : 0.5 }}
                        onClick={() => void addComment()}
                        disabled={!comment.trim()}
                      >
                        <Send size={16} color={T.white} aria-hidden="true" />
                      </button>
                    </div>

                    {product.comments?.length ? (
                      <div
                        style={{
                          maxHeight: 360,
                          overflowY: 'auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        {product.comments.map((c) => (
                          <div
                            key={c.id}
                            style={{
                              background: T.canvas,
                              borderRadius: R.md,
                              padding: '12px 14px',
                            }}
                          >
                            <div style={{ display: 'flex', gap: 10 }}>
                              <div
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: '50%',
                                  flexShrink: 0,
                                  overflow: 'hidden',
                                  background: T.g900,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: T.white,
                                  fontWeight: 700,
                                  fontSize: 13,
                                }}
                              >
                                {c.user_avatar ? (
                                  <img
                                    src={c.user_avatar}
                                    alt=""
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                ) : (
                                  initialsOf(c.user_name).charAt(0)
                                )}
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    flexWrap: 'wrap',
                                    marginBottom: 2,
                                  }}
                                >
                                  <span style={{ fontWeight: 700, fontSize: 14, color: T.ink }}>
                                    {c.user_name}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: 12,
                                      color: T.g900,
                                      background: T.g50,
                                      borderRadius: 999,
                                      padding: '2px 8px',
                                      fontWeight: 600,
                                    }}
                                  >
                                    {roleLabel(c.user_type)}
                                  </span>
                                  <span style={{ fontSize: 12, color: T.faint }}>
                                    {formatDate(c.created_at)}
                                  </span>
                                </div>
                                <p
                                  style={{
                                    fontSize: 14,
                                    color: T.ink,
                                    lineHeight: 1.55,
                                    margin: 0,
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  {c.comment_text}
                                </p>

                                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                                  <button
                                    type="button"
                                    aria-pressed={Boolean(c.is_liked)}
                                    onClick={() =>
                                      void toggleCommentLike(c.id, c.is_liked || false)
                                    }
                                    style={{
                                      ...styles.textBtn,
                                      padding: '8px 6px',
                                      color: c.is_liked ? T.g600 : T.mid,
                                    }}
                                  >
                                    <ThumbsUp
                                      size={16}
                                      aria-hidden="true"
                                      fill={c.is_liked ? T.g600 : 'none'}
                                    />
                                    {c.likes_count || 'Gostar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setReplyingTo(replyingTo === c.id ? null : c.id)}
                                    style={{ ...styles.textBtn, padding: '8px 6px', color: T.g600 }}
                                  >
                                    <Reply size={16} aria-hidden="true" /> Responder
                                  </button>
                                </div>

                                {replyingTo === c.id && (
                                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                                    <input
                                      style={{ ...styles.commentInput, background: T.white }}
                                      aria-label="Escrever resposta"
                                      placeholder="A tua resposta…"
                                      value={replyText}
                                      onChange={(e) => setReplyText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (
                                          e.key === 'Enter' &&
                                          !e.shiftKey &&
                                          !e.nativeEvent.isComposing
                                        ) {
                                          e.preventDefault();
                                          void addReply(c.id);
                                        }
                                      }}
                                      onFocus={focusOn}
                                      onBlur={focusOff}
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      aria-label="Enviar resposta"
                                      style={styles.sendBtn}
                                      onClick={() => void addReply(c.id)}
                                    >
                                      <Send size={15} color={T.white} aria-hidden="true" />
                                    </button>
                                  </div>
                                )}

                                {c.replies && c.replies.length > 0 && (
                                  <div
                                    style={{
                                      marginTop: 8,
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 6,
                                    }}
                                  >
                                    {c.replies.map((reply) => (
                                      <div
                                        key={reply.id}
                                        style={{
                                          background: T.white,
                                          borderRadius: R.md,
                                          padding: '8px 12px',
                                          fontSize: 14,
                                        }}
                                      >
                                        <span style={{ fontWeight: 700, color: T.ink }}>
                                          {reply.user_name}
                                        </span>
                                        <span
                                          style={{ color: T.faint, margin: '0 6px' }}
                                          aria-hidden="true"
                                        >
                                          ·
                                        </span>
                                        <span style={{ color: T.muted }}>{reply.reply_text}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div
                        style={{
                          textAlign: 'center',
                          padding: '20px 0',
                          color: T.faint,
                          fontSize: 14,
                        }}
                      >
                        <Leaf
                          size={28}
                          color={T.g500}
                          aria-hidden="true"
                          style={{ margin: '0 auto 6px', display: 'block' }}
                        />
                        Ainda sem comentários. Sê o primeiro.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </article>

        {/* Ampliar fotografias */}
        <PhotoViewer
          open={viewerOpen}
          photos={photos}
          index={Math.min(viewerIndex, Math.max(photos.length - 1, 0))}
          title={product.product_type}
          onIndexChange={setViewerIndex}
          onOpenChange={setViewerOpen}
        />

        {/* Detalhes: mesma galeria, selos, título/preço e acções do card */}
        <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
          <DialogContent
            className="[&>button]:top-3 [&>button]:right-3 [&>button]:z-10 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:bg-white/90 [&>button]:text-[inherit] [&>button]:opacity-100"
            style={{
              width: 'min(560px, calc(100vw - 24px))',
              maxWidth: 560,
              height: 'min(780px, calc(100dvh - 24px))',
              padding: 0,
              gap: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: R.md,
              border: 0,
              boxShadow: 'none',
              background: T.white,
              fontFamily: FONT,
            }}
          >
            <DialogDescription className="sr-only">
              {`Detalhes de ${product.product_type}: preço, quantidade, origem e especificações.`}
            </DialogDescription>

            <div
              style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}
            >
              <ProductGallery
                photos={photos}
                title={product.product_type}
                Icon={ProductIcon}
                onOpen={openViewer}
                showThumbs
                overlay={
                  <ProductBadges
                    availableNow={availableNow}
                    harvestDate={product.harvest_date}
                    isNew={isNew}
                  />
                }
              />

              <div
                style={{ ...styles.content, padding: '16px 20px 22px', display: 'grid', gap: 16 }}
              >
                <div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) max-content',
                      alignItems: 'baseline',
                      gap: 10,
                    }}
                  >
                    <DialogTitle
                      style={{
                        ...styles.title,
                        fontSize: 20,
                        whiteSpace: 'normal',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {product.product_type}
                    </DialogTitle>
                    <div>
                      <span style={styles.price}>{formatPrice(product.price)}</span>
                      <span style={{ fontSize: 13, color: T.mid }}> / {unit}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDetailsOpen(false);
                      navigate(`/perfil/${product.user_id}`);
                    }}
                    aria-label={`Ver perfil de ${product.farmer_name}`}
                    style={{
                      ...styles.textBtn,
                      justifyContent: 'flex-start',
                      padding: 0,
                      marginTop: 2,
                      color: T.mid,
                      fontWeight: 600,
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {product.farmer_name}
                    </span>
                    {product.user_verified && (
                      <BadgeCheck
                        size={16}
                        color={T.g600}
                        aria-label="Perfil verificado"
                        style={{ flexShrink: 0 }}
                      />
                    )}
                  </button>

                  <p
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      margin: 0,
                      fontSize: 13,
                      color: T.mid,
                    }}
                  >
                    <MapPin size={14} color={T.g600} aria-hidden="true" style={{ flexShrink: 0 }} />
                    <span>{productLocation}</span>
                  </p>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: 8,
                  }}
                >
                  <InfoTile label="Disponível" value={`${formatQty(product.quantity)} ${unit}`} />
                  <InfoTile
                    label="Colheita"
                    value={
                      availableNow ? 'Disponível agora' : formatHarvestDate(product.harvest_date)
                    }
                  />
                </div>

                {product.description && (
                  <section>
                    <h3 style={{ margin: '0 0 6px', color: T.ink, fontSize: 14, fontWeight: 800 }}>
                      Sobre o produto
                    </h3>
                    <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.6 }}>
                      {product.description}
                    </p>
                  </section>
                )}

                {specs.length > 0 && (
                  <section>
                    <h3 style={{ margin: '0 0 8px', color: T.ink, fontSize: 14, fontWeight: 800 }}>
                      Especificações
                    </h3>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                        gap: 8,
                      }}
                    >
                      {specs.map((item) => (
                        <InfoTile key={item.label} label={item.label} value={item.value} />
                      ))}
                    </div>
                  </section>
                )}

                {product.location_lat != null && product.location_lng != null && (
                  <button
                    type="button"
                    onClick={openMap}
                    style={{ ...styles.buyBtn, background: T.g50, color: T.g900 }}
                  >
                    <MapPin size={17} aria-hidden="true" /> Ver zona de origem
                  </button>
                )}
              </div>
            </div>

            {/* Rodapé fixo: as mesmas acções do card */}
            <div
              style={{
                flex: '0 0 auto',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '10px 14px calc(10px + env(safe-area-inset-bottom, 0px))',
                background: T.canvas,
              }}
            >
              <button
                type="button"
                aria-label={
                  product.is_liked
                    ? `Remover gosto de ${product.product_type}`
                    : `Gostar de ${product.product_type}`
                }
                aria-pressed={Boolean(product.is_liked)}
                style={likeButtonStyle}
                onClick={toggleLike}
              >
                <Heart size={18} aria-hidden="true" fill={product.is_liked ? T.g600 : 'none'} />
                {product.likes_count ? <span>{product.likes_count}</span> : null}
              </button>
              <button
                type="button"
                aria-label={`Ver comentários de ${product.product_type}`}
                style={{ ...styles.textBtn, color: T.mid }}
                onClick={openCommentsFromDetails}
              >
                <MessageCircle size={18} aria-hidden="true" />
                {commentsCount > 0 ? <span>{commentsCount}</span> : null}
              </button>
              {onOpenPreOrder && (
                <button
                  type="button"
                  style={{ ...ctaStyle, flex: 1, marginLeft: 6 }}
                  onClick={() => {
                    setDetailsOpen(false);
                    onOpenPreOrder(product);
                  }}
                >
                  <CtaIcon size={18} aria-hidden="true" /> {ctaLabel}
                </button>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Mapa (só se o ecrã pai não tratar do mapa) */}
        {!onOpenMap && (
          <Dialog open={mapModalOpen} onOpenChange={setMapModalOpen}>
            <DialogContent
              style={{
                maxWidth: 760,
                padding: 0,
                overflow: 'hidden',
                borderRadius: R.md,
                border: 0,
                boxShadow: 'none',
                fontFamily: FONT,
              }}
            >
              <div style={{ padding: '16px 22px', background: T.white }}>
                <DialogTitle style={{ fontSize: 16, fontWeight: 700, color: T.ink, margin: 0 }}>
                  Zona de origem
                </DialogTitle>
                <DialogDescription style={{ fontSize: 14, color: T.faint, margin: '2px 0 0' }}>
                  {productLocation}
                </DialogDescription>
              </div>
              <div style={{ width: '100%', height: 420 }}>
                {mapModalOpen && product.location_lat != null && product.location_lng != null && (
                  <SimpleLeafletMap
                    center={{
                      lat: Number(product.location_lat.toFixed(2)),
                      lng: Number(product.location_lng.toFixed(2)),
                    }}
                    zoom={9}
                    height={420}
                    markers={[
                      {
                        lat: Number(product.location_lat.toFixed(2)),
                        lng: Number(product.location_lng.toFixed(2)),
                        color: T.g600 as unknown as string,
                        popupHtml: '<strong>Zona de origem</strong><br/>Localização aproximada',
                      },
                    ]}
                  />
                )}
              </div>
              <div
                style={{
                  padding: '14px 22px',
                  background: T.canvas,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <p style={{ fontWeight: 700, color: T.ink, fontSize: 15, margin: 0 }}>
                    {product.product_type}
                  </p>
                  <p style={{ fontSize: 13, color: T.faint, margin: '2px 0 0' }}>
                    {formatQty(product.quantity)} {unit} disponíveis
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMapModalOpen(false)}
                  style={{
                    ...styles.buyBtn,
                    width: 'auto',
                    padding: '0 20px',
                    background: T.g50,
                    color: T.g900,
                  }}
                >
                  Fechar
                </button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </>
    );
  }
);

ProductCard.displayName = 'ProductCard';
