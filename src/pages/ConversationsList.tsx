import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarImage, AvatarFallback } from '../components/ui/avatar';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Search, Plus, MessageSquare, X, Lock, UserPlus, ArrowLeft } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { useToast } from '../hooks/use-toast';
import { FONT, R, T } from '../lib/brand';

/* Regra de marca: sem bordas e sem sombras. Separação por fundo (branco / linho / verde suave).
   Foco = contorno de 2px (outline), nunca sombra. */
const TOMATO_SOFT = '#FBE9E5';
const TOMATO_TEXT = '#B8341E';

interface Conversation {
  id: string;
  user_id: string;
  title: string;
  last_message: string | null;
  last_timestamp: string;
  unread_count: number;
  avatar: string | null;
  participant_id: string | null;
  peer_user_id?: string | null;
  peerId?: string | null;
  peerType?: string | null;
}

interface UserProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  user_type?: string | null;
}

interface ConversationsListProps {
  /** Quando está dentro do ecrã dividido (lista + conversa). */
  embedded?: boolean;
  /** Conversa aberta na coluna da direita. */
  selectedId?: string;
}

const ROLE_LABEL: Record<string, string> = {
  agricultor: 'Produtor',
  produtor: 'Produtor',
  comprador: 'Comprador',
  motorista: 'Motorista',
  agente: 'Agente',
};
const roleLabel = (type?: string | null) => ROLE_LABEL[(type ?? '').toLowerCase()] ?? null;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Termo seguro para ilike: tira carateres que funcionam como curingas ou separadores. */
const likeTerm = (value: string) => value.trim().replace(/[%_\\(),*]/g, ' ');

const highlightText = (text: string, term: string) => {
  const query = term.trim();
  if (!query) return text;
  // split com grupo de captura: os índices ímpares são sempre as correspondências
  return text.split(new RegExp(`(${escapeRegExp(query)})`, 'gi')).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} style={{ background: 'transparent', color: T.g600, fontWeight: 800 }}>
        {part}
      </mark>
    ) : (
      part
    )
  );
};

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const peerIdOf = (conversation: Conversation, myId: string) =>
  conversation.user_id === myId
    ? conversation.participant_id || conversation.peer_user_id || null
    : conversation.user_id;

const ConversationsList = ({ embedded = false, selectedId }: ConversationsListProps) => {
  const { t } = useTranslation();
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userResults, setUserResults] = useState<UserProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [userSearchError, setUserSearchError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [dialogTerm, setDialogTerm] = useState('');
  const [dialogUsers, setDialogUsers] = useState<UserProfile[]>([]);
  const [dialogLoading, setDialogLoading] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [dialogReloadKey, setDialogReloadKey] = useState(0);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .or(`user_id.eq.${user.id},participant_id.eq.${user.id},peer_user_id.eq.${user.id}`)
        .order('last_timestamp', { ascending: false });
      if (error) throw error;

      const rows = ((data as Conversation[]) || []).map((c) => ({
        ...c,
        peerId: peerIdOf(c, user.id),
      }));
      const peerIds = [
        ...new Set(
          rows.map((c) => c.peerId).filter((id): id is string => Boolean(id && id !== user.id))
        ),
      ];

      const profileById = new Map<string, UserProfile>();
      if (peerIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from('public_user_profiles')
          .select('id, full_name, avatar_url, user_type')
          .in('id', peerIds);
        if (profilesError) throw profilesError;
        for (const p of (profiles || []) as UserProfile[]) profileById.set(p.id, p);
      }

      setConversations(
        rows.map((c) => {
          const profile = c.peerId ? profileById.get(c.peerId) : undefined;
          return {
            ...c,
            title: profile?.full_name?.trim() || c.title || 'Conversa AgriLink',
            avatar: profile?.avatar_url || c.avatar,
            peerType: profile?.user_type ?? null,
          };
        })
      );
      setLoadError(null);
    } catch (error) {
      console.error('Erro ao carregar conversas:', error);
      setLoadError(
        'Não foi possível consultar as conversas. Verifica a ligação e tenta novamente.'
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  /* Tempo real: um listener por coluna (o filtro não aceita "ou") + atraso para juntar eventos. */
  useEffect(() => {
    if (!user) return;
    void loadConversations();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void loadConversations(), 300);
    };
    const channel = supabase.channel(`conversations-${user.id}`);
    for (const column of ['user_id', 'participant_id', 'peer_user_id']) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations', filter: `${column}=eq.${user.id}` },
        refresh
      );
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [user, loadConversations]);

  /* Pesquisa de pessoas (só a partir de 2 letras) */
  useEffect(() => {
    let active = true;
    const term = likeTerm(searchTerm);
    if (!user || term.length < 2) {
      setUserResults([]);
      setUserSearchError(null);
      setSearchingUsers(false);
      return () => {
        active = false;
      };
    }
    setSearchingUsers(true);
    const timeout = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('public_user_profiles')
          .select('id, full_name, avatar_url, user_type')
          .ilike('full_name', `%${term}%`)
          .neq('id', user.id)
          .order('full_name', { ascending: true })
          .limit(8);
        if (error) throw error;
        if (active) {
          setUserResults((data as UserProfile[]) || []);
          setUserSearchError(null);
        }
      } catch (error) {
        console.error('Erro ao pesquisar pessoas:', error);
        if (active) setUserSearchError('Não foi possível pesquisar pessoas. Tenta novamente.');
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [user, searchTerm]);

  /* Pesquisa na janela "Nova conversa": sem lista aberta de utilizadores, só por nome. */
  useEffect(() => {
    if (!newOpen || !user?.id) return;
    const term = likeTerm(dialogTerm);
    if (term.length < 2) {
      setDialogUsers([]);
      setDialogError(null);
      setDialogLoading(false);
      return;
    }
    let active = true;
    setDialogLoading(true);
    const timeout = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('public_user_profiles')
          .select('id, full_name, avatar_url, user_type')
          .ilike('full_name', `%${term}%`)
          .neq('id', user.id)
          .order('full_name', { ascending: true })
          .limit(20);
        if (error) throw error;
        if (active) {
          setDialogUsers((data as UserProfile[]) || []);
          setDialogError(null);
        }
      } catch (error) {
        console.error('Erro ao pesquisar contactos:', error);
        if (active) setDialogError('Não foi possível pesquisar. Tenta novamente.');
      } finally {
        if (active) setDialogLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [newOpen, dialogTerm, user?.id, dialogReloadKey]);

  const startConversation = useCallback(
    async (participantId: string) => {
      if (!user) {
        toast({ title: 'Inicia sessão para começar uma conversa.', variant: 'destructive' });
        navigate('/login');
        return;
      }
      try {
        // Conversas criadas por versões antigas podem ter só peer_user_id ou só participant_id.
        const a = user.id;
        const b = participantId;
        const { data: existing, error: existingError } = await supabase
          .from('conversations')
          .select('id')
          .or(
            `and(user_id.eq.${a},participant_id.eq.${b}),and(user_id.eq.${b},participant_id.eq.${a}),and(user_id.eq.${a},peer_user_id.eq.${b}),and(user_id.eq.${b},peer_user_id.eq.${a})`
          )
          .limit(1);
        if (existingError) throw existingError;
        if (existing?.[0]?.id) {
          navigate(`/messages/${existing[0].id}`);
          return;
        }
        const { data: conversationId, error: createError } = await supabase.rpc(
          'get_or_create_conversation',
          {
            p_user_id: user.id,
            p_other_user_id: participantId,
          }
        );
        if (createError) throw createError;
        if (!conversationId) throw new Error('O servidor não confirmou a criação da conversa.');
        navigate(`/messages/${conversationId}`);
      } catch (error) {
        console.error('Erro ao iniciar conversa:', error);
        toast({
          title: 'Não foi possível iniciar a conversa',
          description: 'Verifica a ligação e tenta novamente.',
          variant: 'destructive',
        });
      }
    },
    [user, navigate, toast]
  );

  const formatTime = (timestamp: string) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
    if (diffDays <= 0)
      return date.toLocaleTimeString('pt-AO', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    if (diffDays === 1) return t('messages.yesterday');
    if (diffDays < 7)
      return date.toLocaleDateString('pt-AO', { weekday: 'short' }).replace('.', '');
    return date.toLocaleDateString('pt-AO', { day: '2-digit', month: '2-digit' });
  };

  const unreadTotal = useMemo(
    () => conversations.filter((c) => c.unread_count > 0).length,
    [conversations]
  );
  const term = searchTerm.trim().toLowerCase();

  const visibleConversations = useMemo(
    () =>
      conversations.filter(
        (c) =>
          (filter === 'all' || c.unread_count > 0) &&
          (!term || c.title.toLowerCase().includes(term))
      ),
    [conversations, filter, term]
  );

  const existingPeerIds = useMemo(
    () => new Set(conversations.map((c) => c.peerId).filter(Boolean) as string[]),
    [conversations]
  );
  const newPeople = useMemo(
    () => userResults.filter((u) => !existingPeerIds.has(u.id)),
    [userResults, existingPeerIds]
  );

  if (!user) {
    return (
      <div
        className={`flex items-center justify-center ${embedded ? 'h-full min-h-0' : 'min-h-screen'}`}
        style={{ background: T.canvas }}
      >
        <p style={{ color: T.muted }}>{t('common.loading')}</p>
      </div>
    );
  }

  const renderPerson = (person: UserProfile, onPick: () => void, term: string) => {
    const name = person.full_name?.trim() || 'Utilizador AgriLink';
    const role = roleLabel(person.user_type);
    return (
      <button
        key={person.id}
        type="button"
        className="cl-row"
        aria-label={`Iniciar conversa com ${name}`}
        onClick={onPick}
      >
        <Avatar className="h-12 w-12 shrink-0">
          <AvatarImage src={person.avatar_url || undefined} alt="" />
          <AvatarFallback style={{ background: T.g50, color: T.g900, fontWeight: 700 }}>
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate" style={{ fontWeight: 700, fontSize: 15, color: T.ink }}>
            {highlightText(name, term)}
          </span>
          <span className="block truncate" style={{ fontSize: 13, color: T.muted }}>
            {role ? `${role} · ` : ''}
            Iniciar conversa
          </span>
        </span>
        <UserPlus size={18} aria-hidden="true" style={{ color: T.g600, flexShrink: 0 }} />
      </button>
    );
  };

  const content = (
    <div
      className={`flex flex-col ${embedded ? 'h-full min-h-0' : 'mx-auto min-h-screen w-full max-w-2xl'}`}
      style={{ background: T.white, color: T.ink, fontFamily: FONT }}
    >
      {/* Cabeçalho */}
      <header className="shrink-0 px-4 pb-3 pt-5 md:px-5" style={{ background: T.white }}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              className="cl-back lg:hidden"
              aria-label="Voltar à aplicação"
              title="Voltar"
              onClick={() =>
                navigate(
                  String(userProfile?.user_type ?? '')
                    .trim()
                    .toLowerCase() === 'motorista'
                    ? '/cargas'
                    : '/app'
                )
              }
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>
                {t('messages.title')}
              </h1>
              <p style={{ fontSize: 13, color: T.muted, margin: '2px 0 0' }}>
                {conversations.length} {conversations.length === 1 ? 'conversa' : 'conversas'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="cl-primary"
            onClick={() => {
              setNewOpen(true);
              setDialogTerm('');
              setDialogUsers([]);
              setDialogError(null);
            }}
            aria-label="Nova conversa"
            title="Nova conversa"
          >
            <Plus size={22} aria-hidden="true" />
          </button>
        </div>

        <div className="relative">
          <Search
            size={18}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 14,
              top: '50%',
              transform: 'translateY(-50%)',
              color: T.g600,
            }}
          />
          <input
            className="cl-field"
            type="search"
            placeholder={t('messages.searchConversations')}
            aria-label={t('messages.searchConversations')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ paddingLeft: 42, paddingRight: searchTerm ? 44 : 14 }}
          />
          {searchTerm && (
            <button
              type="button"
              aria-label="Limpar pesquisa"
              onClick={() => setSearchTerm('')}
              className="cl-clear"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="cl-seg" role="group" aria-label="Filtrar conversas">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Tudo
          </button>
          <button
            type="button"
            aria-pressed={filter === 'unread'}
            onClick={() => setFilter('unread')}
          >
            Por ler{unreadTotal > 0 ? ` (${unreadTotal})` : ''}
          </button>
        </div>
      </header>

      {/* Lista */}
      <div
        className="cl-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-6 md:px-3"
        aria-busy={loading}
      >
        {loadError && (
          <div
            role="alert"
            className="mx-2 mb-3 flex flex-col gap-3 p-4"
            style={{
              background: TOMATO_SOFT,
              color: TOMATO_TEXT,
              borderRadius: R.md,
              fontSize: 14,
            }}
          >
            <p style={{ margin: 0 }}>{loadError}</p>
            <button
              type="button"
              className="cl-soft self-start"
              onClick={() => void loadConversations()}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {searchingUsers && term.length >= 2 && (
          <p
            role="status"
            className="px-3 py-2"
            style={{ fontSize: 13, color: T.g600, fontWeight: 600 }}
          >
            {t('messages.searching')}…
          </p>
        )}
        {userSearchError && term.length >= 2 && (
          <p role="alert" className="px-3 py-2" style={{ fontSize: 13, color: TOMATO_TEXT }}>
            {userSearchError}
          </p>
        )}

        {loading && conversations.length === 0 && !loadError && (
          <div aria-hidden="true" className="flex flex-col gap-2 px-1 pt-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 p-3">
                <div className="cl-skel h-12 w-12 rounded-full" />
                <div className="flex-1">
                  <div className="cl-skel mb-2 h-3.5 w-1/2 rounded" />
                  <div className="cl-skel h-3 w-3/4 rounded" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loadError && visibleConversations.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {visibleConversations.map((conv) => {
              const unread = conv.unread_count > 0;
              const selected = selectedId === conv.id;
              const role = roleLabel(conv.peerType);
              return (
                <li key={conv.id}>
                  <button
                    type="button"
                    className="cl-row"
                    data-selected={selected}
                    aria-current={selected ? 'true' : undefined}
                    aria-label={`Abrir conversa com ${conv.title}${unread ? `, ${conv.unread_count} por ler` : ''}`}
                    onClick={() => navigate(`/messages/${conv.id}`)}
                  >
                    <Avatar className="h-12 w-12 shrink-0">
                      <AvatarImage src={conv.avatar || undefined} alt="" />
                      <AvatarFallback style={{ background: T.g50, color: T.g900, fontWeight: 700 }}>
                        {conv.title.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="truncate"
                            style={{ fontWeight: unread ? 800 : 700, fontSize: 15, color: T.ink }}
                          >
                            {highlightText(conv.title, searchTerm)}
                          </span>
                          {role && (
                            <span className="cl-pill" data-on={selected}>
                              {role}
                            </span>
                          )}
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            color: unread ? T.g600 : T.faint,
                            fontWeight: unread ? 700 : 500,
                            flexShrink: 0,
                          }}
                        >
                          {formatTime(conv.last_timestamp)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span
                          className="truncate"
                          style={{
                            fontSize: 14,
                            color: unread ? T.ink : T.muted,
                            fontWeight: unread ? 600 : 400,
                          }}
                        >
                          {conv.last_message ? (
                            conv.last_message.startsWith('🔒') ? (
                              <span className="inline-flex items-center gap-1">
                                <Lock size={12} aria-hidden="true" /> Mensagem protegida
                              </span>
                            ) : (
                              conv.last_message
                            )
                          ) : (
                            t('messages.noMessageYet')
                          )}
                        </span>
                        {unread && (
                          <span className="cl-badge" aria-hidden="true">
                            {conv.unread_count > 99 ? '99+' : conv.unread_count}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* Pessoas novas encontradas na pesquisa */}
        {newPeople.length > 0 && term.length >= 2 && (
          <section className="mt-4" aria-label="Iniciar conversa com">
            <h2
              className="px-3 pb-1"
              style={{ fontSize: 13, fontWeight: 700, color: T.muted, margin: 0 }}
            >
              Iniciar conversa com
            </h2>
            <div className="flex flex-col gap-1">
              {newPeople.map((person) =>
                renderPerson(person, () => void startConversation(person.id), searchTerm)
              )}
            </div>
          </section>
        )}

        {/* Estados vazios */}
        {!loading && !loadError && conversations.length === 0 && !term && (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="cl-icon-circle">
              <MessageSquare size={28} aria-hidden="true" />
            </span>
            <p style={{ fontSize: 18, fontWeight: 800, margin: '16px 0 6px' }}>
              {t('messages.noConversations')}
            </p>
            <p style={{ fontSize: 14, color: T.muted, maxWidth: 260, margin: 0 }}>
              {t('messages.startWithButton')}
            </p>
            <button
              type="button"
              className="cl-primary mt-6"
              style={{ width: 'auto', padding: '0 22px', fontSize: 14, fontWeight: 700 }}
              onClick={() => setNewOpen(true)}
            >
              {t('messages.newConversation')}
            </button>
          </div>
        )}

        {!loading &&
          !loadError &&
          filter === 'unread' &&
          visibleConversations.length === 0 &&
          !term &&
          conversations.length > 0 && (
            <p className="px-6 py-14 text-center" style={{ fontSize: 14, color: T.muted }}>
              Não tens conversas por ler.
            </p>
          )}

        {!loading &&
          !loadError &&
          !searchingUsers &&
          !userSearchError &&
          term.length >= 2 &&
          visibleConversations.length === 0 &&
          newPeople.length === 0 && (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <span className="cl-icon-circle">
                <Search size={26} aria-hidden="true" />
              </span>
              <p style={{ fontSize: 17, fontWeight: 800, margin: '16px 0 6px' }}>
                {t('messages.noResults')}
              </p>
              <p style={{ fontSize: 14, color: T.muted, maxWidth: 240, margin: 0 }}>
                {t('messages.tryAnotherName')}
              </p>
            </div>
          )}
      </div>

      {/* Nova conversa */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent
          className="cl-dialog p-0 sm:max-w-md"
          style={{
            background: T.white,
            borderRadius: R.md,
            border: 0,
            boxShadow: 'none',
            fontFamily: FONT,
          }}
        >
          <div className="p-5 md:p-6">
            <DialogTitle style={{ fontSize: 20, fontWeight: 800, color: T.ink, margin: 0 }}>
              {t('messages.newConversation')}
            </DialogTitle>
            <DialogDescription style={{ fontSize: 14, color: T.muted, margin: '4px 0 16px' }}>
              Escreve o nome de quem queres contactar.
            </DialogDescription>

            <div className="relative mb-3">
              <Search
                size={18}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: T.g600,
                }}
              />
              <input
                className="cl-field"
                type="search"
                autoFocus
                placeholder={t('messages.searchUser')}
                aria-label={t('messages.searchUser')}
                value={dialogTerm}
                onChange={(e) => setDialogTerm(e.target.value)}
                style={{ paddingLeft: 42 }}
              />
            </div>

            <div className="cl-scroll flex max-h-[340px] flex-col gap-1 overflow-y-auto">
              {likeTerm(dialogTerm).length < 2 ? (
                <p className="px-2 py-8 text-center" style={{ fontSize: 14, color: T.muted }}>
                  Escreve pelo menos 2 letras para pesquisar.
                </p>
              ) : dialogLoading ? (
                <p
                  role="status"
                  className="px-2 py-8 text-center"
                  style={{ fontSize: 14, color: T.muted }}
                >
                  A pesquisar…
                </p>
              ) : dialogError ? (
                <div role="alert" className="py-6 text-center">
                  <p style={{ fontSize: 14, color: TOMATO_TEXT, margin: 0 }}>{dialogError}</p>
                  <button
                    type="button"
                    className="cl-soft mt-3"
                    onClick={() => setDialogReloadKey((v) => v + 1)}
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : dialogUsers.length === 0 ? (
                <p className="px-2 py-8 text-center" style={{ fontSize: 14, color: T.muted }}>
                  {t('messages.noUserFound')}
                </p>
              ) : (
                dialogUsers.map((person) =>
                  renderPerson(
                    person,
                    () => {
                      setNewOpen(false);
                      void startConversation(person.id);
                    },
                    dialogTerm
                  )
                )
              )}
            </div>
          </div>
          <div
            className="flex justify-end px-5 py-3 md:px-6"
            style={{ background: T.canvas, borderRadius: `0 0 ${R.md}px ${R.md}px` }}
          >
            <button type="button" className="cl-soft" onClick={() => setNewOpen(false)}>
              Cancelar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <style>{`
        .cl-primary { display:inline-flex; align-items:center; justify-content:center; width:46px; height:46px; flex-shrink:0; border:0; border-radius:${R.button}px; background:${T.g600}; color:#fff; cursor:pointer; font-family:inherit; }
        .cl-primary:hover { background:${T.g900}; }
        .cl-back { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; flex-shrink:0; border:0; border-radius:${R.button}px; background:transparent; color:${T.muted}; cursor:pointer; }
        .cl-back:hover { background:${T.canvas}; }
        .cl-soft { min-height:44px; padding:0 18px; border:0; border-radius:${R.button}px; background:${T.g50}; color:${T.g900}; font-family:inherit; font-size:14px; font-weight:700; cursor:pointer; }
        .cl-soft:hover { background:#DCEFE1; }
        .cl-field { width:100%; height:48px; padding:0 14px; border:0; border-radius:${R.button}px; background:${T.canvas}; color:${T.ink}; font-family:inherit; font-size:15px; }
        .cl-field:focus { box-shadow:none; }
        .cl-field::placeholder { color:${T.muted}; }
        .cl-clear { position:absolute; right:2px; top:50%; transform:translateY(-50%); display:flex; align-items:center; justify-content:center; width:44px; height:44px; border:0; border-radius:${R.button}px; background:transparent; color:${T.muted}; cursor:pointer; }
        .cl-seg { display:flex; gap:4px; margin-top:12px; padding:4px; border-radius:${R.md}px; background:${T.canvas}; }
        .cl-seg button { flex:1; min-height:44px; border:0; border-radius:${R.button}px; background:transparent; color:${T.mid}; font-family:inherit; font-size:14px; font-weight:700; cursor:pointer; }
        .cl-seg button[aria-pressed="true"] { background:${T.g600}; color:#fff; }
        .cl-dialog > button { border:0; border-radius:${R.button}px; box-shadow:none; }
        .cl-dialog > button:focus-visible { outline:2px solid ${T.g600}; outline-offset:2px; box-shadow:none; }
        .cl-row { display:flex; align-items:center; gap:12px; width:100%; min-height:72px; padding:10px 12px; border:0; border-radius:${R.md}px; background:transparent; font-family:inherit; cursor:pointer; text-align:left; }
        .cl-row:hover { background:${T.canvas}; }
        .cl-row[data-selected="true"] { background:${T.g50}; }
        .cl-pill { flex-shrink:0; padding:2px 8px; border-radius:999px; background:${T.g50}; color:${T.g900}; font-size:12px; font-weight:700; }
        .cl-pill[data-on="true"] { background:#fff; }
        .cl-badge { display:inline-flex; align-items:center; justify-content:center; min-width:22px; height:22px; padding:0 6px; border-radius:999px; background:${T.g600}; color:#fff; font-size:12px; font-weight:800; flex-shrink:0; }
        .cl-icon-circle { display:inline-flex; align-items:center; justify-content:center; width:64px; height:64px; border-radius:50%; background:${T.g50}; color:${T.g600}; }
        .cl-skel { background:${T.g50}; animation:cl-pulse 1.6s ease-in-out infinite; }
        @keyframes cl-pulse { 0%,100% { opacity:1 } 50% { opacity:.45 } }
        .cl-primary:focus-visible, .cl-back:focus-visible, .cl-soft:focus-visible, .cl-field:focus-visible, .cl-seg button:focus-visible, .cl-row:focus-visible, .cl-clear:focus-visible { outline:2px solid ${T.g600}; outline-offset:2px; box-shadow:none; }
        .cl-scroll::-webkit-scrollbar { width:4px; }
        .cl-scroll::-webkit-scrollbar-thumb { background:${T.faint}; border-radius:12px; }
        @media (prefers-reduced-motion: reduce) { .cl-skel { animation:none; } }
      `}</style>
    </div>
  );

  return embedded ? content : <div style={{ background: T.canvas }}>{content}</div>;
};

export default ConversationsList;
