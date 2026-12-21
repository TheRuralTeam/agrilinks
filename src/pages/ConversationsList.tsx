import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "../components/ui/avatar";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { Search, Plus, MessageSquare, UserPlus, ArrowLeft } from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { useToast } from "../hooks/use-toast";

// --- Branding Tokens ---
import { FONT, R, T } from '../lib/brand';

// --- Tipos ---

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
}

interface UserProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
}

// --- Funções Auxiliares ---

const highlightText = (text: string, term: string) => {
  if (!term) return text;
  const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escapedTerm})`, "gi");
  const parts = text.split(regex);
  
  return parts.map((part, i) =>
    regex.test(part) ? <strong key={i} style={{ color: T.g600 }}>{part}</strong> : part
  );
};

const debounce = <T extends (...args: unknown[]) => void>(func: T, delay = 300) => {
  let timer: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timer);
    timer = setTimeout(() => func(...args), delay);
  };
};

const getConversationPeerId = (
  conversation: Conversation,
  currentUserId: string,
  fallbackPeerId?: string | null,
): string | null => {
  const candidates = conversation.user_id === currentUserId
    ? [conversation.participant_id, conversation.peer_user_id]
    : [conversation.user_id, conversation.peer_user_id, conversation.participant_id];
  return candidates.find((candidate): candidate is string => Boolean(candidate && candidate !== currentUserId))
    || fallbackPeerId
    || null;
};

// --- Componente Principal ---

interface ConversationsListProps { embedded?: boolean; selectedId?: string; }

const ConversationsList = ({ embedded = false, selectedId }: ConversationsListProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [searchTerm, setSearchTerm] = useState("");
  const [userResults, setUserResults] = useState<UserProfile[]>([]);
  const [allConversations, setAllConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [conversationLoadError, setConversationLoadError] = useState<string | null>(null);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [userSearchError, setUserSearchError] = useState<string | null>(null);
  const [newConversationOpen, setNewConversationOpen] = useState(false);
  const [newConvSearchTerm, setNewConvSearchTerm] = useState("");
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [dialogUsersLoading, setDialogUsersLoading] = useState(false);
  const [dialogUsersError, setDialogUsersError] = useState<string | null>(null);
  const [dialogReloadKey, setDialogReloadKey] = useState(0);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setConversationLoadError(null);
    try {
      const { data, error } = await supabase
        .from("conversations")
        .select("*")
        .or(`user_id.eq.${user.id},participant_id.eq.${user.id},peer_user_id.eq.${user.id}`)
        .order("last_timestamp", { ascending: false });

      if (error) throw error;
      const rows = (data as Conversation[]) || [];
      const unresolvedConversationIds = rows
        .filter((conversation) => !getConversationPeerId(conversation, user.id))
        .map((conversation) => conversation.id);
      const peerByConversationId = new Map<string, string>();

      // Alguns registos antigos guardaram o próprio owner em peer_user_id.
      // Recupera o interlocutor apenas pelos IDs de remetente/destinatário, sem ler conteúdo.
      if (unresolvedConversationIds.length > 0) {
        const { data: peerMessages, error: peerMessagesError } = await supabase
          .from("messages")
          .select("conversation_id, sender_id, receiver_id, created_at")
          .in("conversation_id", unresolvedConversationIds)
          .order("created_at", { ascending: false });
        if (peerMessagesError) throw peerMessagesError;
        for (const message of peerMessages || []) {
          // Supabase tipa conversation_id como string | null; guardar e validar
          // a propriedade numa variável local garante narrowing no modo strict.
          const conversationId = message.conversation_id;
          if (typeof conversationId !== "string" || conversationId.length === 0) continue;
          if (peerByConversationId.has(conversationId)) continue;

          const peerId = message.sender_id === user.id
            ? message.receiver_id
            : message.receiver_id === user.id
              ? message.sender_id
              : null;
          if (peerId && peerId !== user.id) {
            peerByConversationId.set(conversationId, peerId);
          }
        }
      }

      const getPeerId = (conversation: Conversation) =>
        getConversationPeerId(conversation, user.id, peerByConversationId.get(conversation.id));

      const peerIds = [...new Set(rows.map(getPeerId)
        .filter((peerId): peerId is string => Boolean(peerId)))];

      let profileById = new Map<string, UserProfile>();
      if (peerIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from("public_user_profiles")
          .select("id, full_name, avatar_url")
          .in("id", peerIds);
        if (profilesError) throw profilesError;
        profileById = new Map(((profiles || []) as UserProfile[]).map((profile) => [profile.id, profile]));
      }

      const { data: unreadCounts, error: unreadCountsError } = await supabase.rpc("get_my_unread_message_counts");
      if (unreadCountsError) throw unreadCountsError;
      const unreadCountByConversation = new Map(
        (unreadCounts ?? []).map(({ conversation_id, unread_count }) => [conversation_id, unread_count]),
      );

      const hydratedConversations = rows.map((conversation) => {
        const peerId = getPeerId(conversation);
        const peerProfile = peerId ? profileById.get(peerId) : undefined;
        return {
          ...conversation,
          title: peerProfile?.full_name?.trim() || conversation.title || "Conversa AgriLink",
          avatar: peerProfile?.avatar_url || conversation.avatar,
          unread_count: unreadCountByConversation.get(conversation.id) ?? 0,
        };
      });

      // Uma entrada visual por contacto, mesmo que existam registos legados com
      // participant_id ou peer_user_id. Mantém a conversa com atividade mais recente.
      const latestConversationByPeer = new Map<string, Conversation>();
      for (const conversation of hydratedConversations) {
        const peerId = getPeerId(conversation);
        if (!peerId) continue;
        const current = latestConversationByPeer.get(peerId);
        if (!current || new Date(conversation.last_timestamp).getTime() >
          new Date(current.last_timestamp).getTime()) {
          latestConversationByPeer.set(peerId, conversation);
        }
      }
      setAllConversations([...latestConversationByPeer.values()].sort(
        (a, b) => new Date(b.last_timestamp).getTime() - new Date(a.last_timestamp).getTime()
      ));
      setConversationLoadError(null);
    } catch (error) {
      console.error("Erro ao carregar conversas:", error);
      setConversationLoadError("Não foi possível consultar as conversas. Verifique a ligação e tente novamente.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadConversations();
    if (!user) return;

    const channel = supabase
      .channel(`conversations-updates:${user.id}`)
      // RLS already limits conversation rows to this user. An OR-like comma filter
      // is not a valid Postgres Changes filter and missed participant-side updates.
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "conversations" },
        () => { void loadConversations(); }
      )
      // Recalculate this user's unread badge after an incoming message or read receipt.
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages", filter: `receiver_id=eq.${user.id}` },
        () => { void loadConversations(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, loadConversations]);

  useEffect(() => {
    let active = true;
    if (!user || searchTerm.trim() === "") {
      setUserResults([]);
      setUserSearchError(null);
      setSearchingUsers(false);
      return () => { active = false; };
    }

    const timeout = setTimeout(async () => {
      if (!active) return;
      setSearchingUsers(true);
      setUserSearchError(null);
      setUserResults([]);
      try {
        const { data: users, error: usersError } = await supabase
          .from("public_user_profiles")
          .select("id, full_name, avatar_url")
          .ilike("full_name", `%${searchTerm.trim().replace(/[%_(),]/g, " ")}%`)
          .neq("id", user.id)
          .order("full_name", { ascending: true })
          .limit(10);

        if (usersError) throw usersError;
        if (active) setUserResults((users as UserProfile[]) || []);
      } catch (error) {
        console.error("Erro ao buscar perfis públicos:", error);
        if (active) setUserSearchError("Não foi possível pesquisar utilizadores. Tente novamente.");
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [user, searchTerm]);

  const conversationResults = useMemo(() => {
    if (searchTerm.trim() === "") return allConversations;
    return allConversations.filter(conv =>
      conv.title.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [allConversations, searchTerm]);

  const startConversation = useCallback(async (participantId: string) => {
    if (!user) {
      toast({ title: "Inicie sessão para iniciar uma conversa.", variant: "destructive" });
      navigate("/login");
      return;
    }

    try {
      // Todos os pontos de entrada usam a mesma operação transacional no servidor.
      // A RPC reconhece os formatos antigos participant_id e peer_user_id.
      const { data: conversationId, error: createError } = await supabase.rpc("get_or_create_conversation", {
        p_user_id: user.id,
        p_other_user_id: participantId,
      });
      if (createError) throw createError;
      if (!conversationId) throw new Error("O servidor não confirmou a criação da conversa.");
      navigate(`/messages/${conversationId}`);
    } catch (error) {
      console.error("Erro ao iniciar conversa:", error);
      toast({ title: "Não foi possível iniciar a conversa", description: "Verifique a ligação e tente novamente.", variant: "destructive" });
    }
  }, [user, navigate, toast]);

  const formatTime = (timestamp: string) => {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (days === 0) {
      return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    } else if (days === 1) {
      return t('messages.yesterday');
    } else if (days < 7) {
      return `${days}${t('messages.daysAgo')}`;
    } else {
      return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    }
  };

  const openNewConversationDialog = () => {
    if (!user) return;
    setNewConversationOpen(true);
    setNewConvSearchTerm("");
    setAllUsers([]);
    setDialogUsersError(null);
  };

  useEffect(() => {
    if (!newConversationOpen || !user?.id) return;
    let active = true;
    const timeout = setTimeout(async () => {
      setDialogUsersLoading(true);
      setDialogUsersError(null);
      try {
        const baseQuery = supabase
          .from("public_user_profiles")
          .select("id, full_name, avatar_url")
          .neq("id", user.id)
          .order("full_name", { ascending: true });
        const result = newConvSearchTerm.trim()
          ? await baseQuery.ilike("full_name", `%${newConvSearchTerm.trim().replace(/[%_(),]/g, " ")}%`).limit(20)
          : await baseQuery.limit(50);
        if (result.error) throw result.error;
        if (active) setAllUsers((result.data as UserProfile[]) || []);
      } catch (error) {
        console.error("Erro ao pesquisar contactos públicos:", error);
        if (active) setDialogUsersError("Não foi possível carregar os contactos. Tente novamente.");
      } finally {
        if (active) setDialogUsersLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [newConversationOpen, newConvSearchTerm, user?.id, dialogReloadKey]);

  const filteredUsers = useMemo(() => {
    return allUsers.filter((usr) =>
      (usr.full_name || '').toLowerCase().includes(newConvSearchTerm.trim().toLowerCase())
    );
  }, [allUsers, newConvSearchTerm]);

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: T.canvas }}>
        <p style={{ color: T.muted }}>{t('common.loading')}</p>
      </div>
    );
  }

  return (
    <div className={`agrilink-conversations flex flex-col ${embedded ? "h-full min-h-0" : "min-h-screen"}`} style={{ backgroundColor: T.canvas, color: T.ink, fontFamily: FONT }}>
      {/* Cabeçalho */}
      <header 
        className="sticky top-0 z-10 shrink-0 px-4 py-4 sm:px-6 sm:py-5 border-b shadow-sm backdrop-blur-md"
        style={{ 
          backgroundColor: 'rgba(247, 249, 247, 0.8)', 
          borderColor: T.rule 
        }}
      >
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex min-w-0 items-center gap-2">
            {!embedded && <Button variant="ghost" size="icon" aria-label="Voltar ao início" onClick={() => navigate("/app")} className="h-11 w-11 shrink-0 rounded-full"><ArrowLeft className="h-5 w-5" /></Button>}
            <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: T.ink }}>
              {t('messages.title')}
            </h1>
            <p className="text-xs font-medium uppercase tracking-widest mt-1" style={{ color: T.muted }}>
              {allConversations.length} {t('messages.conversations').toLowerCase()}
            </p>
            </div>
          </div>
          <Button
            aria-label="Iniciar nova conversa"
            title="Iniciar nova conversa"
            onClick={openNewConversationDialog}
            className="rounded-full h-12 w-12 shadow-lg transition-transform hover:scale-105 active:scale-95"
            style={{ backgroundColor: T.g600, color: T.white }}
          >
            <Plus className="h-6 w-6" />
          </Button>
        </div>
        <div className="relative group">
          <Search 
            className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 transition-colors group-focus-within:text-g600" 
            style={{ color: T.faint }} 
          />
          <Input
            placeholder={t('messages.searchConversations')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-11 h-12 bg-white border-none shadow-sm focus-visible:ring-2"
            style={{ 
              '--tw-ring-color': T.gBorder,
              color: T.ink,
              borderRadius: R.sm
            } as React.CSSProperties}
          />
        </div>
      </header>

      {/* Lista de Conversas */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4 sm:py-6 space-y-6">
        {searchingUsers && searchTerm.trim() !== "" && (
          <div className="flex justify-center py-4">
            <div className="animate-pulse text-sm font-medium" style={{ color: T.g600 }}>
              {t('messages.searching')}...
            </div>
          </div>
        )}

        {userSearchError && searchTerm.trim() !== "" && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {userSearchError}
          </div>
        )}

        {/* Resultados de Usuários */}
        {userResults.length > 0 && searchTerm.trim() !== "" && (
          <section className="animate-in fade-in slide-in-from-bottom-2 duration-300">
            <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] mb-3 px-2" style={{ color: T.muted }}>
              {t('messages.users')}
            </h2>
            <div className="space-y-2">
              {userResults.map((usr) => (
                <button type="button" key={usr.id} aria-label={`Iniciar conversa com ${usr.full_name?.trim() || 'Utilizador AgriLink'}`} onClick={() => startConversation(usr.id)} className="w-full text-left focus-visible:outline-none focus-visible:ring-2" style={{ '--tw-ring-color': T.gBorder } as React.CSSProperties}>
                  <Card className="border-none shadow-sm transition-all hover:shadow-md overflow-hidden group" style={{ backgroundColor: T.white }}>
                  <CardContent className="flex items-center gap-4 p-4">
                    <div className="relative">
                      <Avatar className="h-12 w-12 border-2 transition-transform group-hover:scale-105" style={{ borderColor: T.g50 }}>
                        <AvatarImage src={usr.avatar_url || "/default-avatar.png"} />
                        <AvatarFallback style={{ backgroundColor: T.g100, color: T.g700 }}>
                          {(usr.full_name?.trim() || 'U').charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="absolute -bottom-1 -right-1 bg-white p-1 rounded-full shadow-sm">
                        <UserPlus className="h-3 w-3" style={{ color: T.g600 }} />
                      </div>
                    </div>
                    <div className="flex-1">
                      <p className="font-semibold text-sm" style={{ color: T.ink }}>
                        {highlightText(usr.full_name?.trim() || 'Utilizador AgriLink', searchTerm)}
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: T.muted }}>
                        {t('messages.clickToStart')}
                      </p>
                    </div>
                  </CardContent>
                  </Card>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Lista de Conversas */}
        {!conversationLoadError && conversationResults.length > 0 && (
          <section className="animate-in fade-in duration-500">
            {userResults.length > 0 && searchTerm.trim() !== "" && (
              <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] mb-3 mt-6 px-2" style={{ color: T.muted }}>
                {t('messages.conversations')}
              </h2>
            )}
            <div className="space-y-3">
              {conversationResults.map((conv) => (
                <button type="button" key={conv.id} aria-label={`Abrir conversa com ${conv.title || 'Utilizador AgriLink'}`} onClick={() => navigate(`/messages/${conv.id}`)} className="w-full text-left focus-visible:outline-none focus-visible:ring-2" style={{ '--tw-ring-color': T.gBorder } as React.CSSProperties}>
                <Card className="border shadow-sm transition-all hover:shadow-md group relative overflow-hidden" style={{ backgroundColor: selectedId === conv.id ? T.g50 : T.white, borderColor: selectedId === conv.id ? T.g500 : T.rule }}>
                  {conv.unread_count > 0 && (
                    <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: T.g500 }} />
                  )}
                  <CardContent className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      <Avatar className="h-14 w-14 border-2 transition-transform group-hover:scale-105" style={{ borderColor: T.g50 }}>
                        <AvatarImage src={conv.avatar || "/default-avatar.png"} />
                        <AvatarFallback style={{ backgroundColor: T.ePale, color: T.e700 }}>
                          {conv.title.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-[15px] truncate" style={{ color: T.ink }}>
                            {highlightText(conv.title, searchTerm)}
                          </span>
                          <span className="text-[10px] font-medium" style={{ color: T.faint }}>
                            {formatTime(conv.last_timestamp)}
                          </span>
                        </div>
                        <p className={`text-sm truncate ${conv.unread_count > 0 ? 'font-semibold' : 'font-normal'}`} 
                           style={{ color: conv.unread_count > 0 ? T.mid : T.muted }}>
                          {conv.last_message || t('messages.noMessageYet')}
                        </p>
                      </div>
                    </div>
                    {conv.unread_count > 0 && (
                      <div className="ml-4 flex-shrink-0">
                        <span 
                          className="flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full text-[10px] font-black shadow-sm"
                          style={{ backgroundColor: T.g600, color: T.white }}
                        >
                          {conv.unread_count}
                        </span>
                      </div>
                    )}
                  </CardContent>
                </Card>
                </button>
              ))}
            </div>
          </section>
        )}

        {conversationLoadError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{conversationLoadError}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadConversations()}>Tentar novamente</Button>
          </div>
        )}

        {/* Estados Vazios */}
        {!loading && !userSearchError && !conversationLoadError && searchTerm.trim() !== "" && userResults.length === 0 && conversationResults.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in zoom-in-95">
            <div className="bg-white p-6 rounded-full shadow-sm mb-6">
              <Search className="h-10 w-10" style={{ color: T.faint }} />
            </div>
            <p className="font-bold text-lg" style={{ color: T.ink }}>{t('messages.noResults')}</p>
            <p className="text-sm mt-2 max-w-[200px]" style={{ color: T.muted }}>
              {t('messages.tryAnotherName')}
            </p>
          </div>
        )}

        {!loading && !conversationLoadError && searchTerm.trim() === "" && conversationResults.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in zoom-in-95">
            <div className="bg-white p-8 rounded-full shadow-sm mb-6">
              <MessageSquare className="h-12 w-12" style={{ color: T.g100 }} />
            </div>
            <p className="font-bold text-lg" style={{ color: T.ink }}>{t('messages.noConversations')}</p>
            <p className="text-sm mt-2 max-w-[240px]" style={{ color: T.muted }}>
              {t('messages.startWithButton')}
            </p>
            <Button 
              onClick={openNewConversationDialog}
              className="mt-8 rounded-xl px-8 font-bold shadow-md"
              style={{ backgroundColor: T.g600, color: T.white }}
            >
              {t('messages.newConversation')}
            </Button>
          </div>
        )}
      </div>

      {/* Modal Nova Conversa (Modal Mail) */}
      <Dialog open={newConversationOpen} onOpenChange={setNewConversationOpen}>
        <DialogContent 
          className="sm:max-w-md border-none p-0 overflow-hidden shadow-2xl"
          style={{ backgroundColor: T.canvas, borderRadius: R.md }}
        >
          <div className="p-8">
            <DialogHeader className="mb-6">
              <DialogTitle className="text-2xl font-black tracking-tight" style={{ color: T.ink }}>
                {t('messages.newConversation')}
              </DialogTitle>
              <p className="text-sm font-medium" style={{ color: T.muted }}>
                Selecione um contacto para iniciar a conversa
              </p>
            </DialogHeader>
            
            <div className="relative mb-6">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4" style={{ color: T.faint }} />
              <Input
                placeholder={t('messages.searchUser')}
                aria-label={t('messages.searchUser')}
                value={newConvSearchTerm}
                onChange={(e) => setNewConvSearchTerm(e.target.value)}
                className="pl-11 h-12 bg-white border-none shadow-sm focus-visible:ring-2"
                style={{ '--tw-ring-color': T.gBorder, borderRadius: R.sm } as React.CSSProperties}
              />
            </div>

            <div className="max-h-[350px] overflow-y-auto pr-2 space-y-2 custom-scrollbar">
              {dialogUsersLoading ? (
                <div className="py-10 text-center text-sm" style={{ color: T.muted }}>A pesquisar contactos…</div>
              ) : dialogUsersError ? (
                <div role="alert" className="py-8 text-center">
                  <p className="text-sm" style={{ color: T.muted }}>{dialogUsersError}</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => setDialogReloadKey((value) => value + 1)}>Tentar novamente</Button>
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-medium" style={{ color: T.muted }}>
                    {newConvSearchTerm ? t('messages.noUserFound') : 'Nenhum contacto disponível'}
                  </p>
                </div>
              ) : (
                filteredUsers.map((usr) => (
                  <button
                    type="button"
                    key={usr.id}
                    aria-label={`Iniciar conversa com ${usr.full_name?.trim() || 'Utilizador AgriLink'}`}
                    onClick={() => {
                      startConversation(usr.id);
                      setNewConversationOpen(false);
                    }}
                    className="flex w-full items-center gap-4 p-3 text-left transition-all hover:bg-white hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 group"
                    style={{ '--tw-ring-color': T.gBorder, borderRadius: R.sm } as React.CSSProperties}
                  >
                    <Avatar className="h-12 w-12 border-2 border-transparent group-hover:border-g100 transition-all">
                      <AvatarImage src={usr.avatar_url || "/default-avatar.png"} />
                      <AvatarFallback style={{ backgroundColor: T.g100, color: T.g700 }}>
                        {(usr.full_name?.trim() || 'U').charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1">
                      <p className="font-bold text-sm" style={{ color: T.ink }}>{usr.full_name || 'Utilizador AgriLink'}</p>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.g600 }}>
                        Disponível
                      </p>
                    </div>
                    <div 
                      className="h-8 w-8 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                      style={{ backgroundColor: T.g50 }}
                    >
                      <Plus className="h-4 w-4" style={{ color: T.g600 }} />
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
          
          <div className="px-8 py-4 border-t flex justify-end" style={{ borderColor: T.rule, backgroundColor: T.white }}>
            <Button 
              variant="ghost" 
              onClick={() => setNewConversationOpen(false)}
              className="rounded-xl font-bold"
              style={{ color: T.muted }}
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: ${T.rule};
          border-radius: 12px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: ${T.faint}; }
        .agrilink-conversations > header { background: rgba(255,255,255,.94) !important; border-color: ${T.rule}; box-shadow: 0 1px 0 rgba(24,39,28,.025); }
        .agrilink-conversations > header input { border: 1px solid ${T.rule} !important; box-shadow: none !important; background: #fff !important; }
        .agrilink-conversations > header input:focus-visible { border-color: ${T.g500} !important; box-shadow: 0 0 0 3px rgba(8,128,60,.09) !important; }
        .agrilink-conversations section > div > button > div { transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease; }
        .agrilink-conversations section > div > button:active > div { transform: scale(.995); }
        .agrilink-conversations section > div > button:focus-visible { outline: 2px solid ${T.g500}; outline-offset: 3px; border-radius: ${R.md}; }
        @media (max-width: 640px) { .agrilink-conversations > header { padding-top: .85rem; padding-bottom: .85rem; } .agrilink-conversations > div { padding-left: .75rem; padding-right: .75rem; } }
        @media (prefers-reduced-motion: reduce) { .agrilink-conversations section > div > button > div { transition: none !important; } }
      `}} />
    </div>
  );
};

export default ConversationsList;
