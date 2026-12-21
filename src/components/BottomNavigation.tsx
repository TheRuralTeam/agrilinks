import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Home,
  Map,
  Bell,
  MessageSquare,
  User,
  Plus,
  LayoutDashboard,
  Truck,
  ShoppingBag,
  Route,
  Search,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { useGuestGate } from '../contexts/GuestGateContext';

const BottomNavigation = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin, isRootAdmin, isSuperRoot, user, userProfile } = useAuth();
  const { isGuest } = useGuestGate();
  const [unreadNotifications, setUnreadNotifications] = useState<number | null>(null);
  const [unreadMessages, setUnreadMessages] = useState<number | null>(null);
  const userType = String((userProfile as any)?.user_type ?? '').toLowerCase();

  useEffect(() => {
    if (!user?.id) {
      setUnreadNotifications(null);
      setUnreadMessages(null);
      return;
    }

    let active = true;
    let requestSequence = 0;

    const fetchCounts = async () => {
      const currentSequence = ++requestSequence;
      try {
        const [notificationResult, messageResult] = await Promise.all([
          supabase
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('read', false),
          supabase
            .from('messages')
            .select('*', { count: 'exact', head: true })
            .eq('receiver_id', user.id)
            .eq('read', false),
        ]);

        if (!active || currentSequence !== requestSequence) return;
        setUnreadNotifications(notificationResult.error ? null : (notificationResult.count ?? 0));
        setUnreadMessages(messageResult.error ? null : (messageResult.count ?? 0));
      } catch {
        if (!active || currentSequence !== requestSequence) return;
        setUnreadNotifications(null);
        setUnreadMessages(null);
      }
    };

    void fetchCounts();

    const notifChannel = supabase
      .channel(`notifications-count-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        fetchCounts
      )
      .subscribe();
    const msgChannel = supabase
      .channel(`messages-count-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
        fetchCounts
      )
      .subscribe();

    return () => {
      active = false;
      requestSequence += 1;
      void supabase.removeChannel(notifChannel);
      void supabase.removeChannel(msgChannel);
    };
  }, [user?.id]);

  const isDriver = userType === 'motorista';
  const isBuyer = userType === 'comprador';
  const isSupplier = userType === 'agricultor' || userType === 'agente';
  const canSeeAdmin = isAdmin || isRootAdmin || isSuperRoot;

  // A acção principal varia conforme o papel real do utilizador.
  const publishItem = isGuest
    ? { id: 'publish', icon: User, label: 'Entrar', path: '/login', isAction: true }
    : isDriver
      ? { id: 'publish', icon: Truck, label: 'Cargas', path: '/cargas', isAction: true }
      : isBuyer
        ? {
            id: 'publish',
            icon: ShoppingBag,
            label: 'Compras',
            path: '/minhas-compras',
            isAction: true,
          }
        : canSeeAdmin
          ? {
              id: 'publish',
              icon: Route,
              label: 'Rotas',
              path: '/admindashboard?tab=routes',
              isAction: true,
            }
          : {
              id: 'publish',
              icon: Plus,
              label: t('navigation.publish'),
              path: '/publicar-produto',
              isAction: true,
            };

  // Itens de navegação (7 itens no total)
  const navItems = isGuest
    ? [
        { id: 'nav-home', icon: Home, label: 'Início', path: '/app' },
        { id: 'nav-search', icon: Search, label: 'Pesquisar', path: '/search' },
        { id: 'nav-login', icon: User, label: 'Entrar', path: '/login', isAction: true },
      ]
    : [
        ...(!isDriver
          ? [
              {
                id: 'nav-home',
                icon: Home,
                label: t('navigation.home', { defaultValue: 'Início' }),
                path: '/app',
              },
            ]
          : []),
        {
          id: 'nav-map',
          icon: Map,
          label: t('navigation.map'),
          path: isGuest ? '/mapa' : '/mapa-app',
        },
        {
          id: 'nav-messages',
          icon: MessageSquare,
          label: t('navigation.messages'),
          path: '/listamensagens',
          badge: unreadMessages,
        },
        publishItem,
        ...(isSupplier
          ? [
              {
                id: 'nav-supplier-orders',
                icon: ShoppingBag,
                label: 'Pedidos',
                path: '/pedidos-fornecedor',
                isAction: true,
              },
            ]
          : []),
        {
          id: 'nav-notifications',
          icon: Bell,
          label: t('navigation.notifications'),
          path: '/notificacoes',
          badge: unreadNotifications,
        },
        { id: 'nav-profile', icon: User, label: t('navigation.profile'), path: '/perfil' },
      ];

  const isActive = (item: (typeof navItems)[number]) => {
    const [path, query] = item.path.split('?');
    if (location.pathname === path) {
      return !query || location.search === `?${query}`;
    }

    if (item.id === 'nav-messages') return location.pathname.startsWith('/messages/');
    if (item.id === 'nav-profile')
      return location.pathname.startsWith('/perfil/') || location.pathname.startsWith('/empresa/');
    if (item.id === 'nav-map') return location.pathname === '/mapa-app';
    return path !== '/app' && location.pathname.startsWith(`${path}/`);
  };

  return (
    <>
      <div className="h-[calc(6.25rem+env(safe-area-inset-bottom))]" aria-hidden="true" />

      <nav
        className="fixed bottom-[max(0.7rem,env(safe-area-inset-bottom))] left-1/2 z-50 w-[min(760px,calc(100%-1.25rem))] -translate-x-1/2 rounded-[26px] border border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.88),rgba(250,248,243,0.96))] px-2 pb-2 pt-2 shadow-[0_12px_38px_rgba(18,55,34,0.16),0_2px_8px_rgba(18,55,34,0.06)] backdrop-blur-2xl supports-[backdrop-filter]:bg-[rgba(250,248,243,0.82)] sm:px-3"
        aria-label="Navegação principal"
        translate="no"
      >
        <div className="mx-auto flex w-full max-w-2xl items-stretch justify-center gap-1.5">
          {navItems
            .filter((item) => item.id !== 'nav-profile')
            .map((item) => {
              const active = isActive(item);
              const isAction = (item as any).isAction;
              const itemLabel = String(item.label ?? '');
              const badgeValue =
                Number((item as any).cartCount ?? 0) || Number((item as any).badge ?? 0);
              const accessibleLabel =
                item.id === 'nav-notifications' && unreadNotifications === null
                  ? 'Notificações; contagem indisponível'
                  : item.id === 'nav-messages' && unreadMessages === null
                    ? 'Mensagens; contagem indisponível'
                    : itemLabel;

              return (
                <button
                  key={`${item.id}-${item.path}`}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-label={accessibleLabel}
                  title={accessibleLabel}
                  className={`relative flex min-h-[3.75rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-1.5 text-foreground transition-[background-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? 'bg-primary/10 text-primary'
                      : isAction
                        ? 'hover:bg-muted active:bg-muted/80 active:scale-[0.97]'
                        : 'hover:bg-muted active:bg-muted/80'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  {active && (
                    <span aria-hidden="true" className="absolute top-1 h-1 w-5 rounded-full bg-primary" />
                  )}
                  <div className={`relative flex h-5 w-5 shrink-0 items-center justify-center transition-transform duration-200 ${active ? '-translate-y-0.5' : ''}`}>
                    <item.icon
                      size={isAction ? 19 : 20}
                      strokeWidth={active ? 2.5 : 2}
                      aria-hidden="true"
                    />
                    {badgeValue > 0 && (
                      <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-card bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
                        {badgeValue > 99 ? '99+' : badgeValue}
                      </span>
                    )}
                  </div>

                  <span className="line-clamp-2 flex min-h-[1.5rem] w-full items-center justify-center whitespace-normal px-0.5 text-center text-[9px] font-semibold leading-[1.05] tracking-tight sm:text-[10px]">
                    {itemLabel}
                  </span>
                </button>
              );
            })}
          {navItems
            .filter((item) => item.id === 'nav-profile')
            .map((item) => {
              const active = isActive(item);
              return (
                <button
                  key={`${item.id}-${item.path}`}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-label={String(item.label)}
                  title={String(item.label)}
                  className={`relative flex min-h-[3.75rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-1.5 text-foreground transition-[background-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active ? 'bg-primary/10 text-primary' : 'hover:bg-muted active:bg-muted/80'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  {active && (
                    <span aria-hidden="true" className="absolute top-1 h-1 w-5 rounded-full bg-primary" />
                  )}
                  <span className={`relative flex h-5 w-5 shrink-0 items-center justify-center transition-transform duration-200 ${active ? '-translate-y-0.5' : ''}`}>
                    <User size={20} strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
                  </span>
                  <span className="line-clamp-2 flex min-h-[1.5rem] w-full items-center justify-center whitespace-normal px-0.5 text-center text-[9px] font-semibold leading-[1.05] tracking-tight sm:text-[10px]">
                    {String(item.label)}
                  </span>
                </button>
              );
            })}
        </div>
      </nav>
    </>
  );
};

export default BottomNavigation;
