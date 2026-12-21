import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Home, Map, Bell, MessageSquare, User, Plus, Truck, ShoppingBag,
  ClipboardList, FileText, Route, Search,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { useGuestGate } from '../contexts/GuestGateContext';

type NavItem = {
  id: string;
  icon: React.ElementType;
  label: string;
  path: string;
  action?: boolean;
  badge?: number | null;
};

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
          supabase.from('notifications').select('*', { count: 'exact', head: true })
            .eq('user_id', user.id).eq('read', false),
          supabase.from('messages').select('*', { count: 'exact', head: true })
            .eq('receiver_id', user.id).eq('read', false),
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
    const notifChannel = supabase.channel(`notifications-count-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, fetchCounts)
      .subscribe();
    const msgChannel = supabase.channel(`messages-count-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` }, fetchCounts)
      .subscribe();

    return () => {
      active = false;
      requestSequence += 1;
      void supabase.removeChannel(notifChannel);
      void supabase.removeChannel(msgChannel);
    };
  }, [user?.id]);

  const isDriver = ['motorista', 'driver', 'transportador', 'transportadora'].includes(userType);
  const isBuyer = ['comprador', 'buyer', 'cliente'].includes(userType);
  const isSupplier = ['agricultor', 'fornecedor', 'produtor', 'farmer', 'supplier', 'agente', 'agent', 'field_agent'].includes(userType);
  const canSeeAdmin = isAdmin || isRootAdmin || isSuperRoot;
  const isAdminArea = location.pathname.startsWith('/admindashboard');

  const isActive = (path: string) => {
    if (location.pathname === path) return true;
    if (path === '/listamensagens') return location.pathname.startsWith('/messages/');
    if (path === '/perfil') return location.pathname.startsWith('/perfil/') || location.pathname.startsWith('/empresa/');
    if (path === '/mapa-app') return location.pathname === '/mapa-app';
    return location.pathname.startsWith(`${path}/`);
  };

  const roleItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [{
      id: 'home',
      icon: isDriver ? Truck : Home,
      label: isDriver ? 'Entregas' : t('navigation.home', { defaultValue: 'Início' }),
      path: isDriver ? '/entregas' : '/app',
    }, {
      id: 'messages',
      icon: MessageSquare,
      label: t('navigation.messages', { defaultValue: 'Mensagens' }),
      path: '/listamensagens',
      badge: unreadMessages,
    }];

    if (!isDriver) {
      items.push({
        id: 'primary-action',
        icon: isBuyer ? FileText : Plus,
        label: isBuyer ? 'Fichas' : isSupplier ? 'Publicar' : 'Acção',
        path: isBuyer ? '/fichas-recebimento' : '/publicar-produto',
        action: true,
      });
    }

    if (isBuyer) items.push({ id: 'account', icon: ShoppingBag, label: 'Compras', path: '/minhas-compras' });
    else if (isSupplier) items.push({ id: 'account', icon: ClipboardList, label: 'Pedidos', path: '/pedidos-fornecedor' });

    items.push(
      { id: 'map', icon: Map, label: t('navigation.map', { defaultValue: 'Mapa' }), path: '/mapa-app' },
      { id: 'profile', icon: User, label: t('navigation.profile', { defaultValue: 'Perfil' }), path: '/perfil' },
    );
    return items;
  }, [isDriver, isBuyer, isSupplier, t, unreadMessages]);

  // A navegação de utilizadores normais replica a estrutura e os papéis do Mobile.
  // A área administrativa mantém o acesso próprio já existente.
  if (!isGuest && !canSeeAdmin) {
    return (
      <>
        <div className="h-[calc(4.75rem+env(safe-area-inset-bottom))]" aria-hidden="true" />
        <nav
          className="fixed bottom-0 left-0 right-0 z-50 mx-auto w-full max-w-[760px] rounded-t-[22px] bg-card/95 px-2 pt-2 pb-[max(6px,env(safe-area-inset-bottom))] shadow-[0_-4px_18px_rgba(30,42,36,0.06)] backdrop-blur-xl sm:left-1/2 sm:right-auto sm:w-[min(760px,calc(100%-2rem))] sm:-translate-x-1/2 sm:rounded-[22px]"
          aria-label="Navegação principal"
          role="tablist"
          translate="no"
        >
          <div className="flex w-full items-center justify-around gap-1">
            {roleItems.map((item) => {
              const active = isActive(item.path);
              const Icon = item.icon;
              const badgeValue = item.badge ?? 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-label={item.badge === null ? `${item.label}; contagem indisponível` : item.label}
                  title={item.label}
                  aria-current={active ? 'page' : undefined}
                  aria-selected={active}
                  className="group flex min-h-[3.25rem] min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-xl px-1 py-1 text-muted-foreground transition-colors duration-200 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={`relative flex h-[30px] w-14 max-w-full items-center justify-center rounded-full transition-[background-color,transform] duration-220 ${item.action ? 'bg-primary text-primary-foreground' : active ? 'bg-primary/10 text-primary' : 'bg-transparent group-hover:bg-muted'} ${active && !item.action ? 'scale-[1.02]' : ''}`}>
                    <Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
                    {badgeValue > 0 && (
                      <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-card bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
                        {badgeValue > 99 ? '99+' : badgeValue}
                      </span>
                    )}
                  </span>
                  <span className={`max-w-full truncate whitespace-nowrap text-[11px] leading-none ${active || item.action ? 'font-extrabold text-primary' : 'font-semibold'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </>
    );
  }

  // Mantém navegação de convidado e administração sem alterações funcionais.
  const publishItem = isGuest
    ? { id: 'publish', icon: User, label: 'Entrar', path: '/login', action: true }
    : isAdminArea
      ? { id: 'publish', icon: Route, label: 'Rotas', path: '/admindashboard?tab=routes', action: true }
      : { id: 'publish', icon: Truck, label: 'Cargas', path: '/cargas', action: true };
  const fallbackItems: NavItem[] = isGuest
    ? [
        { id: 'nav-home', icon: Home, label: 'Início', path: '/app' },
        { id: 'nav-search', icon: Search, label: 'Pesquisar', path: '/search' },
        publishItem,
      ]
    : [
        { id: 'nav-home', icon: Home, label: 'Início', path: '/app' },
        { id: 'nav-map', icon: Map, label: 'Mapa', path: '/mapa-app' },
        { id: 'nav-messages', icon: MessageSquare, label: 'Mensagens', path: '/listamensagens', badge: unreadMessages },
        publishItem,
        { id: 'nav-notifications', icon: Bell, label: t('navigation.notifications'), path: '/notificacoes', badge: unreadNotifications },
        { id: 'nav-profile', icon: User, label: t('navigation.profile'), path: '/perfil' },
      ];

  return (
    <>
      <div className="h-[calc(5rem+env(safe-area-inset-bottom))]" aria-hidden="true" />
      <nav className="fixed bottom-[max(0.55rem,env(safe-area-inset-bottom))] left-1/2 z-50 w-[min(620px,calc(100%-1.5rem))] -translate-x-1/2 rounded-[22px] border border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.88),rgba(250,248,243,0.96))] px-1.5 pb-1.5 pt-1.5 shadow-[0_12px_38px_rgba(18,55,34,0.16),0_2px_8px_rgba(18,55,34,0.06)] backdrop-blur-2xl supports-[backdrop-filter]:bg-[rgba(250,248,243,0.82)] sm:px-3" aria-label="Navegação principal">
        <div className="mx-auto flex w-full max-w-xl items-stretch justify-center gap-1">
          {fallbackItems.map((item) => {
            const active = isActive(item.path);
            const Icon = item.icon;
            const badgeValue = item.badge ?? 0;
            return (
              <button key={item.id} type="button" onClick={() => navigate(item.path)}
                aria-label={item.label} title={item.label}
                className={`relative flex min-h-[2.85rem] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-foreground transition-[background-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-primary/10 text-primary' : 'hover:bg-muted active:bg-muted/80'}`}
                aria-current={active ? 'page' : undefined}>
                {active && <span aria-hidden="true" className="absolute top-0.5 h-0.5 w-4 rounded-full bg-primary" />}
                <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                  <Icon size={18} strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
                  {badgeValue > 0 && <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-card bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">{badgeValue > 99 ? '99+' : badgeValue}</span>}
                </span>
                <span className="flex w-full min-w-0 items-center justify-center truncate whitespace-nowrap px-0.5 text-center text-[9px] font-semibold leading-none tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};

export default BottomNavigation;
