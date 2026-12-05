import React, { useState, useRef, useEffect, memo } from 'react';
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
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import SimpleLeafletMap from './SimpleLeafletMap';

/* ─── Design tokens ───────────────────────────────────────────────────────── */
import { R, T } from '../lib/brand';

/* ─── Inline styles ──────────────────────────────────────────────────────────
   Shared marketplace card styling uses the AgriLink token manifest.
────────────────────────────────────────────────────────────────────────────── */
const styles: Record<string, React.CSSProperties> = {
  card: {
    background: T.white,
    border: `1px solid ${T.rule}`,
    borderRadius: R.md,
    overflow: 'hidden',
    transition: 'border-color 0.2s ease',
    position: 'relative',
    cursor: 'pointer',
    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
  },
  imageBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    zIndex: 20,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  badgeNew: {
    background: T.g900,
    color: T.white,
    fontSize: 14,
    fontWeight: 700,
    padding: '4px 10px',
    borderRadius: 999,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
  },
  imageWrap: {
    position: 'relative',
    background: T.g50,
    width: '100%',
    aspectRatio: '4 / 3',
    overflow: 'hidden',
  },
  content: {
    padding: '12px 16px 14px',
    background: T.white,
  },
  farmerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  avatarWrap: {
    width: 44,
    height: 44,
    borderRadius: '50%',
    overflow: 'hidden',
    cursor: 'pointer',
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: T.g900,
    color: T.white,
    border: 0,
    padding: 0,
    fontFamily: 'inherit',
    fontWeight: 700,
    fontSize: 14,
    transition: 'transform 0.2s',
  },
  farmerName: {
    minHeight: 44,
    fontWeight: 700,
    fontSize: 14,
    color: T.ink,
    cursor: 'pointer',
    transition: 'color 0.2s',
    display: 'flex',
    alignItems: 'center',
    gap: 4,
  },
  location: {
    fontSize: 14,
    color: T.mid,
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  productTitle: {
    fontWeight: 700,
    fontSize: 15,
    color: T.ink,
    letterSpacing: '-0.02em',
    lineHeight: 1.2,
    marginBottom: 0,
  },
  priceRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: 6,
  },
  price: {
    fontSize: 18,
    fontWeight: 800,
    color: T.ink,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
  },
  buyBtn: {
    width: '100%',
    background: T.g600,
    color: T.white,
    border: 'none',
    borderRadius: R.md,
    minHeight: 44,
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    transition: 'background-color 0.2s ease',
  },
  description: {
    fontSize: 14,
    color: T.muted,
    lineHeight: 1.6,
    marginTop: 12,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical' as const,
    overflow: 'hidden',
  },
  metaRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    flexWrap: 'wrap' as const,
    paddingTop: 14,
    borderTop: `1px solid ${T.rule}`,
    fontSize: 14,
    color: T.faint,
    fontWeight: 500,
    marginTop: 14,
  },
  locationBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    color: T.g600,
    fontWeight: 600,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    minHeight: 44,
    fontSize: 14,
    padding: '8px 0',
    transition: 'opacity 0.2s',
  },
  actionsRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    borderTop: `1px solid ${T.rule}`,
    marginTop: 14,
  },
  actionBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    borderRadius: R.md,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    padding: '8px 10px',
    fontSize: 14,
    fontWeight: 600,
    transition: 'all 0.2s',
  },
  commentBox: {
    paddingTop: 16,
    borderTop: `1px solid ${T.rule}`,
    marginTop: 14,
  },
  commentInputRow: {
    display: 'flex',
    gap: 8,
    marginBottom: 14,
  },
  commentInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: R.md,
    border: `1px solid ${T.rule}`,
    padding: '0 16px',
    fontSize: 14,
    outline: 'none',
    transition: 'border-color 0.2s, box-shadow 0.2s',
    background: T.white,
    color: T.ink,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: '50%',
    background: T.g600,
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'background 0.2s',
  },
  commentItem: {
    background: T.canvas,
    borderRadius: R.md,
    padding: '12px 14px',
    border: `1px solid ${T.rule}`,
    marginBottom: 10,
  },
  replyItem: {
    background: T.g50,
    borderRadius: R.md,
    padding: '8px 12px',
    fontSize: 14,
    marginBottom: 6,
  },
  emptyComments: {
    textAlign: 'center' as const,
    padding: '28px 0',
    color: T.faint,
    fontSize: 14,
  },
  noPhoto: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: T.g50,
    color: T.g900,
  },
};

/* ─── Types ────────────────────────────────────────────────────────────────── */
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

const angolaProvinces = getProvincesForCountry('AO');
const normalizeLabel = (value: string) =>
  value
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
        .map((name) => name.trim())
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

interface ProductCardProps {
  product: Product;
  onProductUpdate?: (product: Product) => void;
  onOpenMap?: (product: Product) => void;
  onOpenPreOrder?: (product: Product) => void;
  openCommentsOnMount?: boolean;
}

/* ─── Main component ───────────────────────────────────────────────────────── */
export const ProductCard: React.FC<ProductCardProps> = memo(
  ({ product, onProductUpdate, onOpenMap, onOpenPreOrder, openCommentsOnMount = false }) => {
    const { user } = useAuth();
    const { requireAct } = useCanAct();
    const navigate = useNavigate();
    const photoGalleryRef = useRef<HTMLDivElement>(null);
    const [commentVisible, setCommentVisible] = useState(openCommentsOnMount);
    const [comment, setComment] = useState('');
    const [replyingTo, setReplyingTo] = useState<string | null>(null);
    const [replyText, setReplyText] = useState('');
    const [mapModalOpen, setMapModalOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [commentsLoading, setCommentsLoading] = useState(false);
    const [commentsLoaded, setCommentsLoaded] = useState(false);
    const commentsCount = commentsLoaded
      ? (product.comments?.length ?? 0)
      : (product.comments_count ?? product.comments?.length ?? 0);

    const formatDate = (d: string | null | undefined) =>
      d
        ? new Date(d).toLocaleDateString('pt-AO', { day: '2-digit', month: 'short' })
        : 'Data indisponível';
    const formatHarvestDate = (d: string | null | undefined) => {
      const match = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
      return match ? `${match[3]}/${match[2]}/${match[1]}` : 'Data indisponível';
    };
    const formatPrice = (p: number) =>
      p.toLocaleString('pt-AO', { style: 'currency', currency: 'AOA' }).replace('AOA', 'Kz');

    const createdAt = product.created_at ? new Date(product.created_at).getTime() : Number.NaN;
    const productAge = Date.now() - createdAt;
    const isNew = Number.isFinite(createdAt) && productAge >= 0 && productAge < 48 * 60 * 60 * 1000;
    const availableNow = isAvailableForImmediatePurchase(product.harvest_date);
    const ProductIcon = getProductCategoryIcon(product);
    const productLocation = resolveProductLocation(product);

    const toggleComments = async () => {
      const nextVisible = !commentVisible;
      setCommentVisible(nextVisible);
      if (!nextVisible || commentsLoaded) return;
      setCommentsLoading(true);
      try {
        const comments = await fetchProductComments(product.id, user?.id);
        onProductUpdate?.({ ...product, comments });
        setCommentsLoaded(true);
      } catch {
        toast.error('Não foi possível carregar os comentários.');
      } finally {
        setCommentsLoading(false);
      }
    };

    useEffect(() => {
      if (!openCommentsOnMount || commentsLoaded) return;
      let cancelled = false;
      setCommentsLoading(true);
      void fetchProductComments(product.id, user?.id)
        .then((comments) => {
          if (cancelled) return;
          onProductUpdate?.({ ...product, comments });
          setCommentsLoaded(true);
        })
        .catch(() => {
          if (!cancelled) toast.error('Não foi possível carregar os comentários.');
        })
        .finally(() => {
          if (!cancelled) setCommentsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [openCommentsOnMount, commentsLoaded, onProductUpdate, product, user?.id]);

    useEffect(() => {
      if (openCommentsOnMount && commentsLoaded) {
        document
          .getElementById('comments')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, [openCommentsOnMount, commentsLoaded]);

    const toggleLike = async () => {
      if (!requireAct('dar like')) return;
      if (!user) return;
      if (!onProductUpdate) return;
      const optimisticUpdate = {
        ...product,
        is_liked: !product.is_liked,
        likes_count: product.is_liked
          ? (product.likes_count || 1) - 1
          : (product.likes_count || 0) + 1,
      };
      onProductUpdate(optimisticUpdate);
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
        toast.error('Erro ao processar like');
      }
    };

    const addComment = async () => {
      if (!comment.trim()) return toast.error('Escreva um comentário');
      if (!requireAct('comentar')) return;
      if (!user) return;
      if (!onProductUpdate) return;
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
        if (userError)
          console.error(
            'Comentário criado; não foi possível carregar o perfil público do autor:',
            userError
          );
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
        toast.success('Comentário adicionado!');
      } catch {
        toast.error('Erro ao adicionar comentário');
      }
    };

    const toggleCommentLike = async (commentId: string, isLiked: boolean) => {
      if (!requireAct('reagir')) return;
      if (!user) return;
      if (!onProductUpdate) return;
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
        const updatedComments = product.comments?.map((c) =>
          c.id === commentId
            ? {
                ...c,
                is_liked: !isLiked,
                likes_count: isLiked ? (c.likes_count || 1) - 1 : (c.likes_count || 0) + 1,
              }
            : c
        );
        onProductUpdate({ ...product, comments: updatedComments });
      } catch {
        toast.error('Erro ao processar reação');
      }
    };

    const addReply = async (commentId: string) => {
      if (!replyText.trim()) return toast.error('Escreva uma resposta');
      if (!requireAct('responder')) return;
      if (!user) return;
      if (!onProductUpdate) return;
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
        if (userError)
          console.error(
            'Resposta criada; não foi possível carregar o perfil público do autor:',
            userError
          );
        const replyWithUser: CommentReply = {
          ...newReply,
          user_name: userData?.full_name?.trim() || 'Utilizador AgriLink',
          user_type: userData?.user_type || 'utilizador',
        };
        const updatedComments = product.comments?.map((c) =>
          c.id === commentId ? { ...c, replies: [...(c.replies || []), replyWithUser] } : c
        );
        onProductUpdate({ ...product, comments: updatedComments });
        setReplyText('');
        setReplyingTo(null);
        toast.success('Resposta adicionada!');
      } catch {
        toast.error('Erro ao adicionar resposta');
      }
    };

    return (
      <>
        <article
          style={styles.card}
          role="group"
          tabIndex={0}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-keyshortcuts="Enter Space"
          aria-label={`${product.product_type}. Prima Enter para ver os detalhes.`}
          onClick={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              target.closest('button, a, input, textarea, select, #comments')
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
          {/* Product photo and details open from the card surface. */}
          <div style={styles.imageWrap}>
            {product.photos && product.photos.length > 0 ? (
              <div
                ref={photoGalleryRef}
                aria-label="Fotografias do produto"
                style={{
                  display: 'flex',
                  width: '100%',
                  height: '100%',
                  overflowX: 'auto',
                  overflowY: 'hidden',
                  scrollSnapType: 'x mandatory',
                  overscrollBehaviorX: 'contain',
                  scrollbarWidth: 'thin',
                }}
              >
                {product.photos.map((photo, i) => (
                  <div key={i} style={{ flex: '0 0 100%', minWidth: 0, scrollSnapAlign: 'start' }}>
                    <img
                      src={photo}
                      style={{
                        display: 'block',
                        width: '100%',
                        height: '100%',
                        aspectRatio: '4/3',
                        objectFit: 'cover',
                        transition: 'transform 0.7s ease',
                      }}
                      alt={`${product.product_type} ${i + 1}`}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="auto"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div style={styles.noPhoto}>
                <ProductIcon size={34} aria-hidden="true" />
              </div>
            )}
            {isNew && (
              <div style={styles.imageBadge}>
                <span style={styles.badgeNew}>
                  <Leaf size={14} aria-hidden="true" />
                  Novo
                </span>
              </div>
            )}
          </div>

          {/* ── Content ── */}
          <div style={styles.content}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) max-content',
                alignItems: 'baseline',
                gap: 8,
                marginBottom: 10,
              }}
            >
              <h3 style={styles.productTitle}>{product.product_type}</h3>
              <div style={{ ...styles.priceRow, marginBottom: 0 }}>
                <span style={styles.price}>{formatPrice(product.price)}</span>
                <span style={{ fontSize: 14, color: T.mid }}>/ {product.sale_unit || 'kg'}</span>
              </div>
            </div>

            <div style={styles.farmerRow}>
              <button
                type="button"
                aria-label={`Ver perfil de ${product.farmer_name}`}
                style={styles.avatarWrap}
                onClick={() => navigate(`/perfil/${product.user_id}`)}
              >
                {product.farmer_name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part.charAt(0))
                  .join('')
                  .toLocaleUpperCase('pt-AO')}
              </button>

              <div style={{ flex: 1, minWidth: 0 }}>
                <button
                  type="button"
                  style={{
                    ...styles.farmerName,
                    border: 0,
                    padding: 0,
                    background: 'transparent',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                  }}
                  onClick={() => navigate(`/perfil/${product.user_id}`)}
                >
                  {product.farmer_name}
                  {product.user_verified && (
                    <BadgeCheck size={16} color={T.g600} aria-label="Perfil verificado" />
                  )}
                </button>
                <div style={styles.location}>
                  <MapPin size={16} color={T.g600} aria-hidden="true" />
                  <span
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {productLocation}
                  </span>
                </div>
              </div>
            </div>

            <div
              aria-label="Disponibilidade do produto"
              style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0' }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 32,
                  padding: '6px 10px',
                  borderRadius: R.pill,
                  background: availableNow ? T.g50 : T.goldBg,
                  color: availableNow ? T.g900 : T.goldDark,
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {availableNow ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <CalendarDays size={16} aria-hidden="true" />
                )}
                {availableNow
                  ? 'Disponível agora'
                  : `Colheita ${formatHarvestDate(product.harvest_date)}`}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 32,
                  padding: '6px 10px',
                  borderRadius: R.pill,
                  background: T.canvas,
                  color: T.ink,
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                <Package size={16} aria-hidden="true" />
                {product.quantity.toLocaleString('pt-AO')} {product.sale_unit || 'kg'}
              </span>
            </div>

            {onOpenPreOrder && (
              <button
                type="button"
                style={{
                  ...styles.buyBtn,
                  background: availableNow ? T.g600 : T.gold,
                  color: availableNow ? T.white : T.ink,
                }}
                onClick={() => onOpenPreOrder(product)}
              >
                {availableNow ? (
                  <ShoppingCart size={18} aria-hidden="true" />
                ) : (
                  <CalendarDays size={18} aria-hidden="true" />
                )}
                {availableNow ? 'Comprar agora' : 'Reservar colheita'}
              </button>
            )}

            <div style={styles.actionsRow}>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  aria-label={`Gostar de ${product.product_type}`}
                  style={{
                    ...styles.actionBtn,
                    color: product.is_liked ? T.g600 : T.mid,
                    background: product.is_liked ? T.g50 : 'transparent',
                  }}
                  onClick={toggleLike}
                >
                  <Heart size={17} fill={product.is_liked ? T.g600 : 'none'} />
                  {product.likes_count ? <span>{product.likes_count}</span> : null}
                </button>

                <button
                  type="button"
                  aria-label={`Ver comentários de ${product.product_type}`}
                  style={{
                    ...styles.actionBtn,
                    color: commentVisible ? T.g600 : T.mid,
                    background: commentVisible ? T.g50 : 'transparent',
                  }}
                  onClick={toggleComments}
                >
                  <MessageCircle size={17} />
                  {commentsCount > 0 ? <span>{commentsCount}</span> : null}
                </button>
              </div>
            </div>

            {commentVisible &&
              (commentsLoading ? (
                <div
                  id="comments"
                  style={{ ...styles.commentBox, color: T.faint, textAlign: 'center' }}
                >
                  A carregar comentários...
                </div>
              ) : (
                <div
                  id="comments"
                  style={{ ...styles.commentBox, animation: 'pcSlideDown 0.25s ease' }}
                >
                  <style>{`
                @keyframes pcSlideDown { from { opacity:0; transform:translateY(-8px) } to { opacity:1; transform:translateY(0) } }
              `}</style>

                  {/* Input */}
                  <div style={styles.commentInputRow}>
                    <input
                      style={styles.commentInput}
                      placeholder="Adicione um comentário..."
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      onKeyPress={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          addComment();
                        }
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
                    <button
                      style={{ ...styles.sendBtn, opacity: comment.trim() ? 1 : 0.5 }}
                      onClick={addComment}
                      disabled={!comment.trim()}
                    >
                      <Send size={16} color={T.white} />
                    </button>
                  </div>

                  {/* Comment list */}
                  {product.comments?.length ? (
                    <div style={{ maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
                      {product.comments.map((c) => (
                        <div key={c.id} style={styles.commentItem}>
                          <div style={{ display: 'flex', gap: 10 }}>
                            {/* Avatar */}
                            <div
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: '50%',
                                flexShrink: 0,
                                background: T.g900,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: T.white,
                                fontWeight: 700,
                                fontSize: 14,
                              }}
                            >
                              {c.user_avatar ? (
                                <img
                                  src={c.user_avatar}
                                  alt={c.user_name}
                                  style={{
                                    width: '100%',
                                    height: '100%',
                                    borderRadius: '50%',
                                    objectFit: 'cover',
                                  }}
                                />
                              ) : (
                                c.user_name.charAt(0)
                              )}
                            </div>

                            <div style={{ flex: 1 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  flexWrap: 'wrap',
                                  marginBottom: 4,
                                }}
                              >
                                <span style={{ fontWeight: 700, fontSize: 14, color: T.ink }}>
                                  {c.user_name}
                                </span>
                                <span
                                  style={{
                                    fontSize: 14,
                                    color: T.faint,
                                    background: T.white,
                                    border: `1px solid ${T.rule}`,
                                    borderRadius: 999,
                                    padding: '2px 8px',
                                  }}
                                >
                                  {c.user_type}
                                </span>
                                <span style={{ fontSize: 14, color: T.faint }}>
                                  {formatDate(c.created_at)}
                                </span>
                              </div>
                              <p
                                style={{ fontSize: 14, color: T.ink, lineHeight: 1.55, margin: 0 }}
                              >
                                {c.comment_text}
                              </p>

                              {/* Like + reply actions */}
                              <div style={{ display: 'flex', gap: 16, marginTop: 10 }}>
                                <button
                                  onClick={() => toggleCommentLike(c.id, c.is_liked || false)}
                                  style={{
                                    ...styles.actionBtn,
                                    padding: '3px 0',
                                    fontSize: 14,
                                    color: c.is_liked ? T.g600 : T.faint,
                                  }}
                                >
                                  <ThumbsUp size={16} fill={c.is_liked ? T.g600 : 'none'} />
                                  {c.likes_count || 'Gostar'}
                                </button>
                                <button
                                  onClick={() => setReplyingTo(replyingTo === c.id ? null : c.id)}
                                  style={{
                                    ...styles.actionBtn,
                                    padding: '3px 0',
                                    fontSize: 14,
                                    color: T.g600,
                                  }}
                                >
                                  <Reply size={16} />
                                  Responder
                                </button>
                              </div>

                              {/* Reply input */}
                              {replyingTo === c.id && (
                                <div style={{ ...styles.commentInputRow, marginTop: 10 }}>
                                  <input
                                    style={{ ...styles.commentInput, fontSize: 14 }}
                                    placeholder="A tua resposta..."
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    onKeyPress={(e) => {
                                      if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        addReply(c.id);
                                      }
                                    }}
                                    autoFocus
                                  />
                                  <button
                                    style={{
                                      ...styles.sendBtn,
                                      width: 44,
                                      height: 44,
                                      background: T.g600,
                                    }}
                                    onClick={() => addReply(c.id)}
                                  >
                                    <Send size={14} color={T.white} />
                                  </button>
                                </div>
                              )}

                              {/* Replies */}
                              {c.replies && c.replies.length > 0 && (
                                <div
                                  style={{
                                    marginTop: 10,
                                    paddingLeft: 12,
                                    borderLeft: `2px solid ${T.rule}`,
                                  }}
                                >
                                  {c.replies.map((reply) => (
                                    <div key={reply.id} style={styles.replyItem}>
                                      <span style={{ fontWeight: 700, color: T.ink }}>
                                        {reply.user_name}
                                      </span>
                                      <span style={{ color: T.faint, margin: '0 6px' }}>·</span>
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
                    <div style={styles.emptyComments}>
                      <Leaf
                        size={32}
                        color={T.rule as unknown as string}
                        style={{ margin: '0 auto 8px', display: 'block' }}
                      />
                      <p>Deixa o primeiro comentário.</p>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </article>

        <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
          <DialogContent
            style={{
              width: 'min(720px, calc(100vw - 32px))',
              maxWidth: 720,
              height: 'min(760px, calc(100dvh - 32px))',
              padding: 0,
              gap: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: R.md,
              border: `1px solid ${T.rule}`,
              fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
            }}
          >
            <div style={{ flex: '0 0 220px', background: T.canvas, overflow: 'hidden' }}>
              {product.photos?.[0] ? (
                <img
                  src={product.photos[0]}
                  alt={product.product_type}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <div style={styles.noPhoto}>
                  <ProductIcon size={34} aria-hidden="true" />
                </div>
              )}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '22px 24px 24px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 16,
                  paddingRight: 28,
                }}
              >
                <div>
                  <DialogTitle style={{ margin: 0, color: T.ink, fontSize: 22, fontWeight: 800 }}>
                    {product.product_type}
                  </DialogTitle>
                  <button
                    type="button"
                    style={{
                      ...styles.farmerName,
                      border: 0,
                      background: 'none',
                      padding: 0,
                      marginTop: 6,
                    }}
                    onClick={() => navigate(`/perfil/${product.user_id}`)}
                  >
                    {product.farmer_name}
                    {product.user_verified && <BadgeCheck size={14} color={T.g500} />}
                  </button>
                </div>
                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <div style={{ ...styles.price, color: T.g600, fontSize: 20 }}>
                    {formatPrice(product.price)}
                  </div>
                  <div style={{ color: T.faint, fontSize: 14 }}>
                    por {product.sale_unit || 'kg'}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: 10,
                  margin: '20px 0',
                }}
              >
                <div style={{ padding: 12, borderRadius: R.md, background: T.canvas }}>
                  <div style={{ color: T.faint, fontSize: 14 }}>Disponibilidade</div>
                  <div style={{ marginTop: 4, color: T.ink, fontSize: 14, fontWeight: 700 }}>
                    {product.quantity.toLocaleString()} {product.sale_unit || 'kg'}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: R.md, background: T.canvas }}>
                  <div style={{ color: T.faint, fontSize: 14 }}>Colheita</div>
                  <div style={{ marginTop: 4, color: T.ink, fontSize: 14, fontWeight: 700 }}>
                    {formatHarvestDate(product.harvest_date)}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: R.md, background: T.canvas }}>
                  <div style={{ color: T.faint, fontSize: 14 }}>Origem</div>
                  <div style={{ marginTop: 4, color: T.ink, fontSize: 14, fontWeight: 700 }}>
                    {productLocation}
                  </div>
                </div>
              </div>

              {product.description && (
                <section style={{ marginBottom: 18 }}>
                  <h3 style={{ margin: '0 0 6px', color: T.ink, fontSize: 14 }}>Sobre o produto</h3>
                  <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.6 }}>
                    {product.description}
                  </p>
                </section>
              )}

              {(product.min_order_quantity != null ||
                product.package_weight_kg != null ||
                product.product_variety ||
                product.product_condition ||
                product.packaging_type) && (
                <section style={{ marginBottom: 18 }}>
                  <h3 style={{ margin: '0 0 8px', color: T.ink, fontSize: 14 }}>Especificações</h3>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: 8,
                      color: T.muted,
                      fontSize: 14,
                    }}
                  >
                    {product.min_order_quantity != null && (
                      <span>
                        Mínimo: {product.min_order_quantity} {product.sale_unit || 'kg'}
                      </span>
                    )}
                    {product.package_weight_kg != null && (
                      <span>Peso por embalagem: {product.package_weight_kg} kg</span>
                    )}
                    {product.product_variety && <span>Variedade: {product.product_variety}</span>}
                    {product.product_condition && <span>Estado: {product.product_condition}</span>}
                    {product.packaging_type && (
                      <span>Acondicionamento: {product.packaging_type}</span>
                    )}
                  </div>
                </section>
              )}

              {product.location_lat != null && product.location_lng != null && (
                <button
                  type="button"
                  style={{ ...styles.locationBtn, marginBottom: 18 }}
                  onClick={() => {
                    setDetailsOpen(false);
                    setMapModalOpen(true);
                  }}
                >
                  <MapPin size={14} />
                  Ver zona de origem
                </button>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {onOpenPreOrder && (
                  <button
                    type="button"
                    style={{
                      ...styles.buyBtn,
                      flex: 1,
                      minWidth: 180,
                      background: availableNow ? T.g600 : T.gold,
                      color: availableNow ? T.white : T.ink,
                    }}
                    onClick={() => {
                      setDetailsOpen(false);
                      onOpenPreOrder(product);
                    }}
                  >
                    {availableNow ? (
                      <ShoppingCart size={18} aria-hidden="true" />
                    ) : (
                      <CalendarDays size={18} aria-hidden="true" />
                    )}
                    {availableNow ? 'Comprar agora' : 'Reservar colheita'}
                  </button>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* ── Map modal ── */}
        <Dialog open={mapModalOpen} onOpenChange={setMapModalOpen}>
          <DialogContent
            style={{
              maxWidth: 760,
              padding: 0,
              overflow: 'hidden',
              borderRadius: R.md,
              border: `1px solid ${T.rule}`,
              boxShadow: `0 24px 80px rgba(0,0,0,0.18)`,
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
                  borderRadius: R.md,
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
                  Zona de origem
                </DialogTitle>
                <p style={{ fontSize: 14, color: T.faint, marginTop: 2, margin: 0 }}>
                  {product.province_id}, {product.municipality_id}
                </p>
              </div>
            </div>

            <div style={{ width: '100%', height: 420 }}>
              {mapModalOpen && product.location_lat && product.location_lng && (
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
                borderTop: `1px solid ${T.rule}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <p style={{ fontWeight: 700, color: T.ink, fontSize: 15, margin: 0 }}>
                  {product.product_type}
                </p>
                <p style={{ fontSize: 14, color: T.faint, marginTop: 3 }}>
                  {product.quantity.toLocaleString()} {product.sale_unit || 'kg'} disponíveis
                </p>
              </div>
              <button
                onClick={() => setMapModalOpen(false)}
                style={{
                  border: `1px solid ${T.rule}`,
                  borderRadius: 999,
                  background: T.white,
                  padding: '8px 18px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  color: T.ink,
                  fontSize: 14,
                  minHeight: 44,
                  transition: 'all 0.2s',
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.background = T.g50;
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.background = T.white;
                }}
              >
                Fechar
              </button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }
);

ProductCard.displayName = 'ProductCard';
