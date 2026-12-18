import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import usePushNotifications from '../components/usePushNotifications';
import {
  Bell,
  BellOff,
  Heart,
  MessageCircle,
  Package,
  CheckCircle,
  CheckCheck,
  X,
  AlertCircle,
  Zap,
  ArrowLeft,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import {
  getNotificationDisplayTitle,
  getNotificationTargetPath,
} from '../lib/notificationNavigation';
import Loader from '../components/ui/Loader';
import { FONT, R, T } from '../lib/brand';

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
  metadata?: Record<string, unknown> | null;
  user_id: string;
}

type Filter = 'all' | 'unread';

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** Agrupa por dia para a lista ficar legível: Hoje, Ontem, Esta semana, Anteriores. */
function getGroupLabel(dateStr: string) {
  const date = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(date) === dayKey(today)) return 'Hoje';
  if (dayKey(date) === dayKey(yesterday)) return 'Ontem';
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return (startOfToday - startOfDate) / 86400000 < 7 ? 'Esta semana' : 'Anteriores';
}

const Btn = ({
  children,
  onClick,
  disabled,
  variant = 'white',
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'white' | 'glass' | 'soft' | 'primary';
  ariaLabel?: string;
}) => {
  const palette: Record<string, CSSProperties> = {
    white: { background: T.white, color: T.g700 },
    glass: { background: 'rgba(255,255,255,0.16)', color: T.white },
    soft: { background: T.g50, color: T.g900 },
    primary: { background: T.g600, color: T.white },
  };
  return (
    <button
      type="button"
      className="nt-press"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      style={{
        minHeight: 44,
        padding: '0 16px',
        border: 0,
        borderRadius: R.md,
        fontFamily: 'inherit',
        fontSize: 14,
        fontWeight: 800,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        cursor: disabled ? 'wait' : 'pointer',
        opacity: disabled ? 0.7 : 1,
        flexShrink: 0,
        ...palette[variant],
      }}
    >
      {children}
    </button>
  );
};

const Notice = ({
  tone,
  icon,
  title,
  children,
  role,
}: {
  tone: 'warn' | 'error' | 'ok';
  icon: ReactNode;
  title?: string;
  children?: ReactNode;
  role?: 'status' | 'alert';
}) => {
  const palette = {
    warn: { bg: '#FFF6E0', fg: '#7A4A06' },
    error: { bg: '#FDECE8', fg: '#B8341E' },
    ok: { bg: T.g50, fg: T.g900 },
  }[tone];
  return (
    <div
      role={role}
      className="nt-reveal"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        padding: '14px 16px',
        borderRadius: R.md,
        background: palette.bg,
        color: palette.fg,
      }}
    >
      <span style={{ marginTop: 1, flexShrink: 0, display: 'flex' }}>{icon}</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        {title && <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>{title}</h3>}
        {children && (
          <div
            style={{
              margin: title ? '4px 0 0' : 0,
              fontSize: 13.5,
              lineHeight: 1.55,
              fontWeight: 500,
            }}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
};

const Notifications = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const pushNotifications = usePushNotifications();
  const userId = user?.id;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const requestSequence = useRef(0);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const fetchNotifications = useCallback(
    async (showLoader = true) => {
      const requestId = ++requestSequence.current;
      if (!userId) {
        setNotifications([]);
        setLoadError(null);
        setLoading(false);
        return;
      }
      if (showLoader) setLoading(true);
      setLoadError(null);
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(300);
        if (error) throw error;
        if (requestId !== requestSequence.current) return;
        setNotifications((data ?? []) as Notification[]);
      } catch (error) {
        console.error('Erro ao buscar notificações:', error);
        if (requestId === requestSequence.current) {
          setLoadError(
            'Não foi possível consultar as notificações. Verifique a ligação e tente novamente.'
          );
        }
      } finally {
        if (requestId === requestSequence.current) setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    void fetchNotifications();
    if (!userId) return;

    let refreshTimeout: number | undefined;
    const refreshInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchNotifications(false);
    }, 45_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void fetchNotifications(false);
    };
    const refreshWhenOnline = () => void fetchNotifications(false);
    const channel = supabase
      .channel(`notifications-page-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => {
          window.clearTimeout(refreshTimeout);
          refreshTimeout = window.setTimeout(() => void fetchNotifications(false), 150);
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error(`Canal de notificações indisponível: ${status}`);
        }
      });

    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('online', refreshWhenOnline);

    return () => {
      requestSequence.current += 1;
      window.clearTimeout(refreshTimeout);
      window.clearInterval(refreshInterval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('online', refreshWhenOnline);
      void supabase.removeChannel(channel);
    };
  }, [fetchNotifications, userId]);

  const markAsRead = useCallback(
    async (id: string) => {
      if (!userId) return false;
      try {
        const { data, error } = await supabase
          .from('notifications')
          .update({ read: true })
          .eq('id', id)
          .eq('user_id', userId)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('O servidor não confirmou a leitura da notificação.');
        setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
        return true;
      } catch (error) {
        console.error('Erro ao marcar como lida:', error);
        toast.error('Não foi possível sincronizar a leitura desta notificação.');
        return false;
      }
    },
    [userId]
  );

  const openNotification = useCallback(
    (notification: Notification) => {
      const targetPath = getNotificationTargetPath(notification);
      if (targetPath === '/notificacoes') {
        toast.info('Esta notificação não tem uma página de destino associada.');
        return;
      }
      if (!notification.read) void markAsRead(notification.id);
      navigate(targetPath);
    },
    [markAsRead, navigate]
  );

  const markAllAsRead = useCallback(async () => {
    if (!userId) return;
    try {
      const { data, error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', userId)
        .eq('read', false)
        .select('id');
      if (error) throw error;
      const updatedIds = new Set((data ?? []).map((row) => row.id));
      setNotifications((prev) =>
        prev.map((n) => (updatedIds.has(n.id) ? { ...n, read: true } : n))
      );
      if (updatedIds.size > 0) toast.success('Todas as notificações foram marcadas como lidas.');
      else toast.info('Não havia notificações por actualizar.');
    } catch (error) {
      console.error('Erro ao marcar todas como lidas:', error);
      toast.error('Não foi possível marcar todas as notificações como lidas.');
    }
  }, [userId]);

  const deleteNotification = useCallback(
    async (id: string) => {
      if (!userId) return;
      try {
        const { data, error } = await supabase
          .from('notifications')
          .delete()
          .eq('id', id)
          .eq('user_id', userId)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('O servidor não confirmou a remoção da notificação.');
        /* A linha sai com animação depois de o servidor confirmar */
        setRemovingId(id);
        window.setTimeout(() => {
          setNotifications((prev) => prev.filter((n) => n.id !== id));
          setRemovingId((current) => (current === id ? null : current));
        }, 260);
        toast.success('Notificação eliminada.');
      } catch (error) {
        console.error('Erro ao eliminar notificação:', error);
        toast.error('Não foi possível eliminar a notificação.');
      }
    },
    [userId]
  );

  const getNotificationIcon = (type: string, size = 20) => {
    if (type.includes('message')) return <MessageCircle size={size} style={{ color: T.g900 }} />;
    if (type.includes('product') || type.startsWith('pre_order'))
      return <Package size={size} style={{ color: T.g600 }} />;
    switch (type) {
      case 'interest':
      case 'reaction':
        return <Heart size={size} style={{ color: T.e700 }} />;
      case 'system':
      case 'referral':
        return <Zap size={size} style={{ color: T.gold }} />;
      default:
        return <Bell size={size} style={{ color: T.muted }} />;
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const diff = Date.now() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (minutes < 1) return 'Agora';
    if (minutes < 60) return `${minutes}m`;
    if (hours < 24) return `${hours}h`;
    if (days < 7) return `${days}d`;
    return date.toLocaleDateString('pt-AO');
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const visible = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filter]
  );

  const groups = useMemo(() => {
    const map = new Map<string, Notification[]>();
    for (const notification of visible) {
      const label = getGroupLabel(notification.created_at);
      const bucket = map.get(label);
      if (bucket) bucket.push(notification);
      else map.set(label, [notification]);
    }
    return Array.from(map.entries());
  }, [visible]);

  const styles = (
    <style>{`
      * { box-sizing: border-box; }
      @keyframes ntIn { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes ntReveal { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes ntOut { to { opacity: 0; transform: translateX(36px); max-height: 0; padding-top: 0; padding-bottom: 0 } }
      @keyframes ntFloat { 0%, 100% { transform: translate(0, 0) scale(1) } 50% { transform: translate(14px, -16px) scale(1.08) } }
      @keyframes ntFloatSoft { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-7px) } }
      @keyframes ntRing { 0% { transform: scale(0.96); opacity: 0.5 } 100% { transform: scale(1.5); opacity: 0 } }
      @keyframes ntSwing { 0%, 60%, 100% { transform: rotate(0) } 10% { transform: rotate(16deg) } 20% { transform: rotate(-14deg) } 30% { transform: rotate(10deg) } 40% { transform: rotate(-8deg) } 50% { transform: rotate(4deg) } }
      @keyframes ntDot { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: 0.45; transform: scale(1.5) } }
      @keyframes ntPop { 0% { transform: scale(0) } 60% { transform: scale(1.2) } 100% { transform: scale(1) } }
      .nt-reveal { animation: ntReveal .3s ease-out both; }
      .nt-swing { transform-origin: 50% 10%; animation: ntSwing 3.6s ease-in-out infinite; }
      .nt-pop { animation: ntPop .45s ease-out both; }
      .nt-float-soft { animation: ntFloatSoft 3.2s ease-in-out infinite; }
      .nt-ring { animation: ntRing 2.4s ease-out infinite; }
      .nt-dot { animation: ntDot 1.5s ease-in-out infinite; }
      .nt-blob { position: absolute; border-radius: 50%; background: rgba(255,255,255,0.12); animation: ntFloat 8s ease-in-out infinite; pointer-events: none; }
      .nt-blob-1 { width: 140px; height: 140px; top: -46px; right: -30px; }
      .nt-blob-2 { width: 84px; height: 84px; bottom: -30px; left: 28%; background: rgba(255,255,255,0.08); animation-duration: 11s; animation-delay: -3s; }
      .nt-blob-3 { width: 54px; height: 54px; top: 30%; left: -12px; background: rgba(242,160,48,0.38); animation-duration: 9s; animation-delay: -5s; }
      .nt-press { transition: transform .15s ease, filter .15s ease, background .25s ease, color .25s ease, opacity .2s ease; }
      .nt-press:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(0.96); }
      .nt-press:active:not(:disabled) { transform: scale(0.97); }
      .nt-item { position: relative; display: flex; align-items: center; gap: 8px; padding: 12px; transition: background .25s ease, transform .25s ease; animation: ntIn .45s ease-out both; overflow: hidden; }
      .nt-item:hover { background: ${T.g50}; }
      .nt-item--out { animation: ntOut .26s ease-in forwards; }
      .nt-open:hover .nt-icon { transform: scale(1.08) rotate(-6deg); }
      .nt-icon { transition: transform .3s ease, background .3s ease; }
      .nt-del { transition: background .2s ease, transform .2s ease, opacity .2s ease; }
      .nt-del:hover { background: #FDECE8; transform: scale(1.08); }
      .nt-skel { background: linear-gradient(90deg, #fff 25%, rgba(8,128,60,0.08) 50%, #fff 75%); background-size: 200% 100%; animation: ntShimmer 1.4s linear infinite; }
      @keyframes ntShimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
      button:focus-visible { outline: 3px solid ${T.g600}; outline-offset: 2px; }
      header button:focus-visible { outline-color: ${T.g600}; }
      @media (hover: none) { .nt-del { opacity: 1 !important; } }
      @media (min-width: 1024px) { .nt-item .nt-del { opacity: 0; } .nt-item:hover .nt-del, .nt-item:focus-within .nt-del { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) {
        * { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
        .nt-press:hover:not(:disabled) { transform: none; }
      }
    `}</style>
  );

  if (loading) {
    return (
      <div
        role="status"
        className="min-h-screen flex items-center justify-center"
        style={{ background: T.canvas, fontFamily: FONT }}
      >
        <Loader compact />
        {styles}
      </div>
    );
  }

  const pushDenied =
    pushNotifications.isSupported &&
    !pushNotifications.isSubscribed &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'denied';
  const pushCanSubscribe =
    pushNotifications.isSupported &&
    !pushNotifications.isSubscribed &&
    typeof Notification !== 'undefined' &&
    Notification.permission !== 'denied';

  let itemIndex = 0;

  return (
    <main style={{ minHeight: '100vh', background: T.canvas, fontFamily: FONT, paddingBottom: 40 }}>
      {/* ═══ BARRA DE NAVEGAÇÃO ═══ */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: T.white,
          boxShadow: scrolled ? '0 6px 18px rgba(8,40,22,0.25)' : '0 0 0 rgba(8,40,22,0)',
          transition: 'box-shadow .25s ease',
        }}
      >
        <div
          style={{
            maxWidth: 760,
            margin: '0 auto',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            minHeight: 64,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              type="button"
              className="nt-press"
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
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.g600 }}>AgriLink</p>
              <h1
                style={{
                  margin: '1px 0 0',
                  fontSize: 20,
                  fontWeight: 800,
                  color: T.ink,
                  letterSpacing: '-0.02em',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                Notificações
              </h1>
            </div>
          </div>
          {unreadCount > 0 && (
            <Btn variant="primary" onClick={markAllAsRead}>
              <CheckCheck size={16} aria-hidden="true" />
              <span className="hidden sm:inline" style={{ display: 'inline' }}>
                Marcar todas como lidas
              </span>
            </Btn>
          )}
        </div>
      </header>

      <div
        style={{
          maxWidth: 760,
          margin: '0 auto',
          padding: '16px 16px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {!pushNotifications.isSupported && pushNotifications.supportMessage && (
          <Notice
            tone="warn"
            icon={<AlertCircle size={20} />}
            title="Configurar notificações neste dispositivo"
          >
            {pushNotifications.supportMessage}
          </Notice>
        )}

        {pushDenied && (
          <Notice
            tone="warn"
            role="status"
            icon={<BellOff size={20} />}
            title="Notificações bloqueadas neste navegador"
          >
            Nas definições do navegador, permite notificações para este site e recarrega a página.
            Enquanto isso, as notificações continuam disponíveis aqui.
          </Notice>
        )}

        {pushCanSubscribe && (
          <div
            className="nt-reveal"
            style={{
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 14,
              padding: '16px 18px',
              borderRadius: R.md,
              background: `linear-gradient(135deg, ${T.g900}, ${T.g600})`,
            }}
          >
            <span
              className="nt-blob nt-blob-1"
              aria-hidden="true"
              style={{ width: 90, height: 90, top: -30, right: -20 }}
            />
            <span
              style={{
                position: 'relative',
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Bell size={21} color="#fff" className="nt-swing" aria-hidden="true" />
            </span>
            <div style={{ position: 'relative', minWidth: 0, flex: '1 1 180px' }}>
              <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: '#fff' }}>
                Activar notificações push
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 13.5, color: 'rgba(255,255,255,0.85)' }}>
                Recebe alertas mesmo quando a aplicação não estiver aberta.
              </p>
            </div>
            <div style={{ position: 'relative' }}>
              <Btn
                variant="white"
                onClick={() => void pushNotifications.subscribe()}
                disabled={pushNotifications.isLoading}
              >
                {pushNotifications.isLoading ? 'A activar…' : 'Activar'}
              </Btn>
            </div>
          </div>
        )}

        {pushNotifications.isSupported && pushNotifications.isSubscribed && (
          <div
            className="nt-reveal"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              background: T.g50,
              borderRadius: R.md,
            }}
          >
            <CheckCircle size={18} className="nt-pop" style={{ color: T.g600 }} />
            <span style={{ fontSize: 14, fontWeight: 700, color: T.g900 }}>
              Notificações push activas
            </span>
            <button
              type="button"
              onClick={() => void pushNotifications.unsubscribe()}
              style={{
                marginLeft: 'auto',
                minHeight: 44,
                padding: '0 6px',
                border: 0,
                background: 'transparent',
                fontFamily: 'inherit',
                fontSize: 13.5,
                textDecoration: 'underline',
                color: T.muted,
                cursor: 'pointer',
              }}
            >
              Desactivar
            </button>
          </div>
        )}

        {pushNotifications.error && (
          <Notice tone="error" role="alert" icon={<AlertCircle size={18} />}>
            {pushNotifications.error}
          </Notice>
        )}

        {/* ═══ FILTRO ═══ */}
        {notifications.length > 0 && (
          <div
            role="tablist"
            aria-label="Filtrar notificações"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}
          >
            {[
              { id: 'all' as Filter, label: 'Todas', count: notifications.length },
              { id: 'unread' as Filter, label: 'Não lidas', count: unreadCount },
            ].map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="nt-press"
                  onClick={() => setFilter(tab.id)}
                  style={{
                    minHeight: 52,
                    border: 0,
                    borderRadius: R.md,
                    padding: '8px 14px',
                    fontFamily: 'inherit',
                    fontSize: 14.5,
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    background: active ? T.g600 : T.white,
                    color: active ? '#fff' : T.ink,
                  }}
                >
                  {tab.label}
                  <span
                    style={{
                      minWidth: 24,
                      height: 24,
                      padding: '0 7px',
                      borderRadius: 999,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 12.5,
                      fontWeight: 800,
                      background: active ? 'rgba(255,255,255,0.22)' : T.g50,
                      color: active ? '#fff' : T.g900,
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* ═══ LISTA ═══ */}
        <section
          aria-label="Lista de notificações"
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {loadError && (
            <div
              role="alert"
              className="nt-reveal"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                padding: '28px 20px',
                textAlign: 'center',
                background: T.white,
                borderRadius: R.md,
              }}
            >
              <AlertCircle size={34} style={{ color: '#B8341E' }} />
              <div>
                <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
                  Não foi possível carregar as notificações
                </p>
                <p
                  style={{
                    margin: '6px 0 0',
                    fontSize: 13.5,
                    color: T.mid,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {loadError}
                </p>
              </div>
              <Btn variant="soft" onClick={() => void fetchNotifications()}>
                Tentar novamente
              </Btn>
            </div>
          )}

          {groups.map(([label, items]) => (
            <div key={label}>
              <h2
                style={{
                  margin: '0 0 8px',
                  padding: '0 2px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: T.g900,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ width: 5, height: 16, borderRadius: 3, background: T.g600 }}
                />
                {label}
                <span
                  style={{
                    minWidth: 22,
                    height: 22,
                    padding: '0 7px',
                    borderRadius: 999,
                    background: T.g50,
                    color: T.g900,
                    fontSize: 12,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {items.length}
                </span>
              </h2>
              <div style={{ background: T.white, borderRadius: R.md, overflow: 'hidden' }}>
                {items.map((notification, index) => {
                  const title = getNotificationDisplayTitle(notification.title, notification.type);
                  const delay = Math.min(itemIndex++, 10) * 45;
                  return (
                    <div
                      key={notification.id}
                      className={`nt-item${removingId === notification.id ? ' nt-item--out' : ''}`}
                      style={{
                        animationDelay: removingId === notification.id ? '0ms' : `${delay}ms`,
                        background: notification.read ? T.white : 'rgba(8,128,60,0.06)',
                        borderTop: index === 0 ? 'none' : `1px solid ${T.rule}`,
                      }}
                    >
                      {!notification.read && (
                        <span
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: 0,
                            width: 4,
                            background: T.g600,
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className="nt-open"
                        onClick={() => void openNotification(notification)}
                        aria-label={`${title}. ${notification.message}`}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 12,
                          minHeight: 44,
                          minWidth: 0,
                          flex: 1,
                          border: 0,
                          background: 'transparent',
                          padding: '4px 4px 4px 6px',
                          textAlign: 'left',
                          fontFamily: 'inherit',
                          cursor: 'pointer',
                          borderRadius: R.md,
                        }}
                      >
                        <span
                          className="nt-icon"
                          style={{
                            position: 'relative',
                            width: 46,
                            height: 46,
                            borderRadius: '50%',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: notification.read ? T.canvas : T.g50,
                          }}
                        >
                          {getNotificationIcon(notification.type)}
                          {!notification.read && (
                            <span
                              className="nt-dot"
                              aria-hidden="true"
                              style={{
                                position: 'absolute',
                                top: 2,
                                right: 2,
                                width: 10,
                                height: 10,
                                borderRadius: '50%',
                                background: T.g600,
                                border: '2px solid #fff',
                              }}
                            />
                          )}
                        </span>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: 8,
                            }}
                          >
                            <span
                              style={{
                                minWidth: 0,
                                fontSize: 15,
                                fontWeight: notification.read ? 700 : 800,
                                lineHeight: 1.35,
                                color: notification.read ? T.mid : T.ink,
                              }}
                            >
                              {title}
                              {!notification.read && (
                                <span
                                  style={{
                                    position: 'absolute',
                                    width: 1,
                                    height: 1,
                                    overflow: 'hidden',
                                    clip: 'rect(0 0 0 0)',
                                  }}
                                >
                                  {' '}
                                  (nova)
                                </span>
                              )}
                            </span>
                            <time
                              dateTime={notification.created_at}
                              style={{
                                flexShrink: 0,
                                paddingTop: 2,
                                fontSize: 13,
                                fontWeight: 600,
                                color: notification.read ? T.faint : T.g600,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatDate(notification.created_at)}
                            </time>
                          </span>
                          <span
                            style={
                              {
                                display: 'block',
                                marginTop: 4,
                                fontSize: 13.5,
                                lineHeight: 1.55,
                                color: T.muted,
                                overflow: 'hidden',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                              } as CSSProperties
                            }
                          >
                            {notification.message}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="nt-del"
                        onClick={() => void deleteNotification(notification.id)}
                        aria-label="Eliminar notificação"
                        style={{
                          width: 44,
                          height: 44,
                          flexShrink: 0,
                          border: 0,
                          borderRadius: '50%',
                          background: 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={16} style={{ color: T.faint }} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {!loadError && notifications.length === 0 && (
            <div
              className="nt-reveal"
              style={{
                padding: '56px 20px',
                textAlign: 'center',
                background: T.white,
                borderRadius: R.md,
              }}
            >
              <div style={{ position: 'relative', width: 84, height: 84, margin: '0 auto 18px' }}>
                <span
                  className="nt-ring"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    border: `3px solid ${T.g600}`,
                  }}
                />
                <div
                  className="nt-float-soft"
                  style={{
                    position: 'relative',
                    width: 84,
                    height: 84,
                    borderRadius: '50%',
                    background: T.g50,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Bell size={38} style={{ color: T.g600 }} aria-hidden="true" />
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 19, fontWeight: 800, color: T.ink }}>Tudo em dia!</p>
              <p
                style={{
                  margin: '8px auto 0',
                  maxWidth: 300,
                  fontSize: 14,
                  lineHeight: 1.55,
                  color: T.muted,
                }}
              >
                Não tens notificações novas. Avisaremos-te assim que houver novidades sobre os teus
                produtos ou mensagens.
              </p>
            </div>
          )}

          {!loadError && notifications.length > 0 && visible.length === 0 && (
            <div
              className="nt-reveal"
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                background: T.white,
                borderRadius: R.md,
              }}
            >
              <div
                className="nt-float-soft"
                style={{
                  width: 60,
                  height: 60,
                  margin: '0 auto 12px',
                  borderRadius: '50%',
                  background: T.g50,
                  color: T.g600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CheckCheck size={30} aria-hidden="true" />
              </div>
              <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
                Sem notificações por ler
              </p>
              <div style={{ marginTop: 10 }}>
                <Btn variant="soft" onClick={() => setFilter('all')}>
                  Ver todas
                </Btn>
              </div>
            </div>
          )}
        </section>
      </div>
      {styles}
    </main>
  );
};

export default Notifications;
