import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Send, ArrowLeft, MessageSquare, Check, CheckCheck, Smile, Lock } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { useToast } from '../hooks/use-toast';
import {
  decryptChatMessage,
  encryptChatMessage,
  ensureChatEncryptionKey,
} from '../lib/chatEncryption';
import { FONT, R, T } from '../lib/brand';

/* Regra de marca: sem bordas, sem sombras. Separação por fundo; foco por contorno de 2px. */
const TOMATO_SOFT = '#FBE9E5';
const TOMATO_TEXT = '#B8341E';

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  read: boolean;
}

interface Conversation {
  id: string;
  title: string;
  avatar: string | null;
  user_id?: string;
  participant_id?: string | null;
  peer_user_id?: string | null;
  peerId: string | null;
  peerType: string | null;
}

interface MessagesProps {
  /** Dentro do ecrã dividido (lista 4 col + conversa 6 col). */
  embedded?: boolean;
}

const MAX_MESSAGE_LENGTH = 5000;
const COUNTER_FROM = 4500;

const AGRO_EMOJIS = [
  '🌾',
  '🌽',
  '🍅',
  '🥕',
  '🥬',
  '🥦',
  '🍆',
  '🥒',
  '🌱',
  '🌿',
  '🍃',
  '🌻',
  '🌳',
  '🍎',
  '🍊',
  '🍋',
  '🍇',
  '🍉',
  '🍌',
  '🥭',
  '🍍',
  '🥥',
  '🥑',
  '🧅',
  '🥔',
  '🌶️',
  '🧄',
  '🥜',
  '🌰',
  '🍞',
  '🥚',
  '🧈',
  '🐄',
  '🐖',
  '🐔',
  '🐑',
  '🐐',
  '🚜',
  '🌦️',
  '💧',
  '☀️',
  '🌈',
  '👨‍🌾',
  '👩‍🌾',
  '🏡',
  '🛒',
  '📦',
  '✅',
];

const ROLE_LABEL: Record<string, string> = {
  agricultor: 'Produtor',
  produtor: 'Produtor',
  comprador: 'Comprador',
  motorista: 'Motorista',
  agente: 'Agente',
};

const peerIdOf = (
  c: { user_id?: string | null; participant_id?: string | null; peer_user_id?: string | null },
  me: string
) =>
  c.user_id === me
    ? c.participant_id || c.peer_user_id || null
    : c.user_id || c.peer_user_id || c.participant_id || null;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

const formatClock = (timestamp: string) => {
  const d = new Date(timestamp);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit', hour12: false });
};

const formatDay = (timestamp: string) => {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (diff <= 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  return d.toLocaleDateString('pt-AO', {
    day: 'numeric',
    month: 'long',
    year: diff > 300 ? 'numeric' : undefined,
  });
};

type Item =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'msg'; key: string; message: Message; showAvatar: boolean; firstInGroup: boolean };

const Messages = ({ embedded = false }: MessagesProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [convLoading, setConvLoading] = useState(true);
  const [msgsLoading, setMsgsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const composing = useRef(false);

  const userId = user?.id;

  /* Reinicia o estado quando muda a conversa */
  useEffect(() => {
    setMessages([]);
    setConversation(null);
    setNewMessage('');
    setShowEmojiPicker(false);
    setConvLoading(true);
    setMsgsLoading(true);
    setLoadError(null);
    stickToBottom.current = true;
  }, [id]);

  /* Conversa + perfil do outro participante */
  useEffect(() => {
    if (!id || !userId) return;
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('conversations')
          .select('*')
          .eq('id', id)
          .maybeSingle();
        if (error) throw error;
        if (!active) return;
        if (!data) {
          setLoadError('Esta conversa não existe ou já não está disponível para a tua conta.');
          return;
        }
        const peerId = peerIdOf(data, userId);
        let title: string = data.title || 'Conversa AgriLink';
        let avatar: string | null = data.avatar || null;
        let peerType: string | null = null;
        if (peerId && peerId !== userId) {
          const { data: profile, error: profileError } = await supabase
            .from('public_user_profiles')
            .select('full_name, avatar_url, user_type')
            .eq('id', peerId)
            .maybeSingle();
          if (profileError) console.error('Não foi possível obter o perfil público:', profileError);
          else if (profile) {
            title = profile.full_name?.trim() || title;
            avatar = profile.avatar_url || avatar;
            peerType = profile.user_type ?? null;
          }
        }
        if (active) setConversation({ ...data, title, avatar, peerId, peerType } as Conversation);
      } catch (err) {
        console.error('Erro ao carregar conversa:', err);
        if (active)
          setLoadError(
            'Não foi possível carregar esta conversa. Verifica a ligação e tenta novamente.'
          );
      } finally {
        if (active) setConvLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, userId, reloadToken]);

  /* Presença: só online quem está ligado ao canal desta conversa */
  const peerId = conversation?.peerId ?? null;
  useEffect(() => {
    if (!userId || !id || !peerId || peerId === userId) {
      setIsOnline(peerId === userId ? false : null);
      return;
    }
    let active = true;
    const channel = supabase.channel(`chat-presence:${id}`, {
      config: { presence: { key: userId }, private: true },
    });
    const refresh = () => {
      if (active)
        setIsOnline(Object.prototype.hasOwnProperty.call(channel.presenceState(), peerId));
    };
    channel
      .on('presence', { event: 'sync' }, refresh)
      .on('presence', { event: 'join' }, refresh)
      .on('presence', { event: 'leave' }, refresh)
      .subscribe(async (status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          try {
            await channel.track({ user_id: userId, online_at: new Date().toISOString() });
            refresh();
          } catch (error) {
            console.error('Não foi possível publicar a presença do chat:', error);
            if (active) setIsOnline(null);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setIsOnline(null);
        }
      });
    return () => {
      active = false;
      void supabase.removeChannel(channel);
      setIsOnline(null);
    };
  }, [userId, id, peerId]);

  /* Mensagens + tempo real */
  useEffect(() => {
    if (!userId || !id) return;
    let active = true;

    const decryptRow = async (row: Message): Promise<Message> => ({
      ...row,
      content: await decryptChatMessage(row.content, id, userId),
    });

    (async () => {
      try {
        await ensureChatEncryptionKey(userId);
        const { data, error } = await supabase
          .from('messages')
          .select('*')
          .eq('conversation_id', id)
          .order('created_at', { ascending: true });
        if (error) throw error;
        const decrypted = await Promise.all(((data as Message[]) || []).map(decryptRow));
        if (!active) return;
        setMessages(decrypted);
        const unread = decrypted.filter((m) => m.receiver_id === userId && !m.read);
        if (unread.length > 0) {
          const { error: readError } = await supabase
            .from('messages')
            .update({ read: true })
            .in(
              'id',
              unread.map((m) => m.id)
            );
          if (readError) console.error('Não foi possível marcar como lidas:', readError);
        }
      } catch (err) {
        console.error('Erro ao carregar mensagens:', err);
        if (active)
          setLoadError(
            'Não foi possível consultar as mensagens. Verifica a ligação e tenta novamente.'
          );
      } finally {
        if (active) setMsgsLoading(false);
      }
    })();

    const channel = supabase
      .channel(`conversation-${id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${id}`,
        },
        (payload) => {
          void (async () => {
            const msg = await decryptRow(payload.new as Message);
            if (!active) return;
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            if (msg.receiver_id === userId && !msg.read) {
              await supabase.from('messages').update({ read: true }).eq('id', msg.id);
            }
          })().catch((error) =>
            console.error('Não foi possível processar a mensagem recebida:', error)
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${id}`,
        },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, read: row.read } : m)));
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId, id, reloadToken]);

  /* Scroll para o fim (só se o utilizador já estava em baixo) */
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, msgsLoading]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  /* Caixa de texto cresce com o conteúdo */
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, [newMessage]);

  /* Fechar emojis: clique fora ou Escape */
  useEffect(() => {
    if (!showEmojiPicker) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node))
        setShowEmojiPicker(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShowEmojiPicker(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showEmojiPicker]);

  const sendMessage = useCallback(async () => {
    if (!userId || !conversation || !id || isSending) return;
    const plain = newMessage.trim();
    if (!plain) return;
    if (!conversation.peerId) {
      toast({
        title: 'Destinatário indisponível',
        description: 'Não foi possível identificar o outro participante desta conversa.',
        variant: 'destructive',
      });
      return;
    }
    setIsSending(true);
    try {
      const encrypted = await encryptChatMessage(plain, id, userId, conversation.peerId);
      const { data, error } = await supabase
        .from('messages')
        .insert([
          {
            conversation_id: id,
            sender_id: userId,
            receiver_id: conversation.peerId,
            content: encrypted,
            read: false,
          },
        ])
        .select()
        .single();
      if (error) throw error;
      stickToBottom.current = true;
      setMessages((prev) =>
        prev.some((m) => m.id === data.id)
          ? prev
          : [...prev, { ...(data as Message), content: plain }]
      );
      setNewMessage('');
      const { error: updateError } = await supabase
        .from('conversations')
        .update({
          last_message: '🔒 Mensagem encriptada',
          last_timestamp: new Date().toISOString(),
        })
        .eq('id', id);
      if (updateError)
        console.error(
          'Mensagem enviada, mas a lista de conversas não foi actualizada:',
          updateError
        );
      textareaRef.current?.focus();
    } catch (err) {
      console.error('Erro ao enviar mensagem segura:', err);
      toast({
        title: 'Não foi possível enviar a mensagem',
        description: err instanceof Error ? err.message : 'Verifica a ligação e tenta novamente.',
        variant: 'destructive',
      });
    } finally {
      setIsSending(false);
    }
  }, [userId, conversation, id, newMessage, isSending, toast]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    let lastDay = '';
    messages.forEach((m, i) => {
      const dayKey = new Date(m.created_at).toDateString();
      if (dayKey !== lastDay) {
        out.push({ kind: 'day', key: `d-${dayKey}`, label: formatDay(m.created_at) });
        lastDay = dayKey;
      }
      const prev = messages[i - 1];
      const next = messages[i + 1];
      const sameDayNext = next && new Date(next.created_at).toDateString() === dayKey;
      out.push({
        kind: 'msg',
        key: m.id,
        message: m,
        firstInGroup:
          !prev ||
          prev.sender_id !== m.sender_id ||
          new Date(prev.created_at).toDateString() !== dayKey,
        showAvatar: !next || next.sender_id !== m.sender_id || !sameDayNext,
      });
    });
    return out;
  }, [messages]);

  if (!user) return null;

  const title = conversation?.title || 'Conversa';
  const role = conversation?.peerType ? ROLE_LABEL[conversation.peerType.toLowerCase()] : null;
  const presenceText = isOnline === null ? 'A verificar' : isOnline ? 'Online' : 'Offline';
  const nearLimit = newMessage.length >= COUNTER_FROM;
  const loading = convLoading || msgsLoading;

  return (
    <div
      className={`flex flex-col ${embedded ? 'h-full min-h-0' : 'h-[100dvh]'}`}
      style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}
    >
      {/* Cabeçalho */}
      <header className="shrink-0 px-2 py-2 md:px-4" style={{ background: T.white }}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={`ms-icon ${embedded ? 'lg:hidden' : ''}`}
            aria-label="Voltar às conversas"
            onClick={() => navigate('/listamensagens')}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ms-peer"
            disabled={!conversation?.peerId}
            onClick={() => conversation?.peerId && navigate(`/perfil/${conversation.peerId}`)}
            aria-label={`Ver perfil de ${title}`}
          >
            <Avatar className="h-10 w-10 shrink-0">
              <AvatarImage src={conversation?.avatar || undefined} alt="" />
              <AvatarFallback style={{ background: T.g50, color: T.g900, fontWeight: 700 }}>
                {title.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 text-left">
              <span
                className="block truncate"
                style={{ fontSize: 16, fontWeight: 800, color: T.ink }}
              >
                {title}
              </span>
              <span className="flex items-center gap-1.5" style={{ fontSize: 13, color: T.muted }}>
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: isOnline === true ? T.g500 : T.faint }}
                />
                {role ? `${role} · ` : ''}
                {presenceText}
              </span>
            </span>
          </button>
        </div>
      </header>

      {/* Mensagens */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="ms-scroll min-h-0 flex-1 overflow-y-auto px-3 py-5 md:px-6"
        role="log"
        aria-live="polite"
        aria-busy={loading}
      >
        {loadError ? (
          <div
            role="alert"
            className="mx-auto flex max-w-sm flex-col items-center py-16 text-center"
          >
            <span className="ms-circle" style={{ background: TOMATO_SOFT, color: TOMATO_TEXT }}>
              <MessageSquare size={26} aria-hidden="true" />
            </span>
            <p style={{ fontSize: 17, fontWeight: 800, margin: '14px 0 6px' }}>
              Não foi possível abrir a conversa
            </p>
            <p style={{ fontSize: 14, color: T.muted, margin: 0 }}>{loadError}</p>
            <button
              type="button"
              className="ms-soft mt-4"
              onClick={() => {
                setLoadError(null);
                setConvLoading(true);
                setMsgsLoading(true);
                setReloadToken((v) => v + 1);
              }}
            >
              Tentar novamente
            </button>
          </div>
        ) : loading ? (
          <div aria-hidden="true" className="flex flex-col gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={`ms-skel h-11 rounded-xl ${i % 2 ? 'ml-auto w-1/2' : 'w-2/3'}`}
              />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex max-w-xs flex-col items-center py-16 text-center">
            <span className="ms-circle" style={{ background: T.g50, color: T.g600 }}>
              <MessageSquare size={26} aria-hidden="true" />
            </span>
            <p style={{ fontSize: 17, fontWeight: 800, margin: '14px 0 6px' }}>Começa a conversa</p>
            <p style={{ fontSize: 14, color: T.muted, margin: 0 }}>
              Envia uma mensagem para negociar com {title}.
            </p>
            <p
              className="mt-4 inline-flex items-center gap-1.5"
              style={{ fontSize: 12, color: T.faint }}
            >
              <Lock size={12} aria-hidden="true" /> As mensagens são protegidas.
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col">
            {items.map((item) => {
              if (item.kind === 'day') {
                return (
                  <div key={item.key} className="my-4 flex justify-center">
                    <span className="ms-day">{item.label}</span>
                  </div>
                );
              }
              const { message: m, showAvatar, firstInGroup } = item;
              const own = m.sender_id === user.id;
              return (
                <div
                  key={item.key}
                  className={`flex ${own ? 'justify-end' : 'justify-start'}`}
                  style={{ marginTop: firstInGroup ? 10 : 3 }}
                >
                  <div
                    className={`flex max-w-[88%] items-end gap-2 md:max-w-[75%] ${own ? 'flex-row-reverse' : ''}`}
                  >
                    {!own && (
                      <div className="w-8 shrink-0">
                        {showAvatar && (
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={conversation?.avatar || undefined} alt="" />
                            <AvatarFallback
                              style={{
                                background: T.g50,
                                color: T.g900,
                                fontSize: 13,
                                fontWeight: 700,
                              }}
                            >
                              {title.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                        )}
                      </div>
                    )}
                    <div className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}>
                      <div
                        className="px-3.5 py-2.5"
                        style={{
                          background: own ? T.g600 : T.white,
                          color: own ? '#fff' : T.ink,
                          borderRadius: R.md,
                          borderTopRightRadius: own && firstInGroup ? 4 : R.md,
                          borderTopLeftRadius: !own && firstInGroup ? 4 : R.md,
                        }}
                      >
                        <p
                          style={{
                            margin: 0,
                            fontSize: 15,
                            lineHeight: 1.5,
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {m.content}
                        </p>
                      </div>
                      {showAvatar && (
                        <span
                          className="mt-1 flex items-center gap-1 px-1"
                          style={{ fontSize: 12, color: T.muted }}
                        >
                          {formatClock(m.created_at)}
                          {own &&
                            (m.read ? (
                              <CheckCheck size={14} style={{ color: T.g600 }} aria-label="Lida" />
                            ) : (
                              <Check size={14} style={{ color: T.faint }} aria-label="Enviada" />
                            ))}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Escrever */}
      <footer className="shrink-0 px-3 pb-3 pt-2 md:px-6 md:pb-5" style={{ background: T.canvas }}>
        <div className="mx-auto max-w-3xl">
          <div
            className="flex items-end gap-1 p-1.5"
            style={{ background: T.white, borderRadius: R.md }}
          >
            <textarea
              ref={textareaRef}
              className="ms-input"
              aria-label="Escreve a tua mensagem"
              placeholder="Escreve a tua mensagem…"
              rows={1}
              value={newMessage}
              disabled={!conversation || !!loadError}
              onChange={(e) => setNewMessage(e.target.value.slice(0, MAX_MESSAGE_LENGTH))}
              onCompositionStart={() => (composing.current = true)}
              onCompositionEnd={() => (composing.current = false)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !composing.current &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
            />
            <div ref={emojiRef} className="relative">
              <button
                type="button"
                className="ms-icon"
                aria-label={showEmojiPicker ? 'Fechar emojis' : 'Abrir emojis'}
                aria-expanded={showEmojiPicker}
                onClick={() => setShowEmojiPicker((v) => !v)}
              >
                <Smile size={22} aria-hidden="true" />
              </button>
              {showEmojiPicker && (
                <div
                  className="absolute bottom-14 right-0 z-50 w-80 max-w-[calc(100vw-2rem)] p-3"
                  style={{ background: T.white, borderRadius: R.md, outline: `2px solid ${T.g50}` }}
                  role="dialog"
                  aria-label="Emojis agrícolas"
                >
                  <p style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: T.muted }}>
                    Emojis agrícolas 🌾
                  </p>
                  <div className="grid grid-cols-6 gap-1">
                    {AGRO_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="ms-emoji"
                        aria-label={`Inserir ${emoji}`}
                        onClick={() => {
                          setNewMessage((p) => (p + emoji).slice(0, MAX_MESSAGE_LENGTH));
                          setShowEmojiPicker(false);
                          textareaRef.current?.focus();
                        }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              className="ms-send"
              aria-label="Enviar mensagem"
              disabled={!newMessage.trim() || isSending || !conversation}
              onClick={() => void sendMessage()}
            >
              <Send size={18} aria-hidden="true" />
            </button>
          </div>
          {nearLimit && (
            <p
              className="mt-1 px-2 text-right"
              style={{
                fontSize: 12,
                color: newMessage.length >= MAX_MESSAGE_LENGTH ? TOMATO_TEXT : T.muted,
              }}
            >
              {newMessage.length}/{MAX_MESSAGE_LENGTH}
            </p>
          )}
        </div>
      </footer>

      <style>{`
        .ms-icon { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; flex-shrink:0; border:0; border-radius:${R.button}px; background:transparent; color:${T.muted}; cursor:pointer; }
        .ms-icon:hover { background:${T.canvas}; }
        .ms-peer { display:flex; align-items:center; gap:12px; min-width:0; min-height:48px; padding:2px 10px 2px 4px; border:0; border-radius:${R.button}px; background:transparent; font-family:inherit; cursor:pointer; }
        .ms-peer:hover:not(:disabled) { background:${T.canvas}; }
        .ms-peer:disabled { cursor:default; }
        .ms-input { flex:1; min-width:0; min-height:44px; max-height:140px; resize:none; border:0; background:transparent; padding:11px 10px; color:${T.ink}; font-family:inherit; font-size:15px; line-height:1.4; }
        .ms-input::placeholder { color:${T.muted}; }
        .ms-input:focus { outline:none; box-shadow:none; }
        .ms-send { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; flex-shrink:0; border:0; border-radius:${R.button}px; background:${T.g600}; color:#fff; cursor:pointer; }
        .ms-send:hover:not(:disabled) { background:${T.g900}; }
        .ms-send:disabled { background:${T.g50}; color:${T.faint}; cursor:not-allowed; }
        .ms-soft { min-height:44px; padding:0 18px; border:0; border-radius:${R.button}px; background:${T.g50}; color:${T.g900}; font-family:inherit; font-size:14px; font-weight:700; cursor:pointer; }
        .ms-emoji { min-height:44px; min-width:40px; border:0; border-radius:${R.button}px; background:transparent; font-size:22px; cursor:pointer; }
        .ms-emoji:hover { background:${T.g50}; }
        .ms-day { padding:4px 12px; border-radius:999px; background:${T.g50}; color:${T.g900}; font-size:12px; font-weight:700; }
        .ms-circle { display:inline-flex; align-items:center; justify-content:center; width:64px; height:64px; border-radius:50%; }
        .ms-skel { background:${T.white}; animation:ms-pulse 1.6s ease-in-out infinite; }
        @keyframes ms-pulse { 0%,100% { opacity:1 } 50% { opacity:.5 } }
        .ms-icon:focus-visible, .ms-peer:focus-visible, .ms-send:focus-visible, .ms-soft:focus-visible, .ms-emoji:focus-visible { outline:2px solid ${T.g600}; outline-offset:2px; box-shadow:none; }
        .ms-scroll::-webkit-scrollbar { width:4px; }
        .ms-scroll::-webkit-scrollbar-thumb { background:${T.faint}; border-radius:12px; }
        @media (prefers-reduced-motion: reduce) { .ms-skel { animation:none; } }
      `}</style>
    </div>
  );
};

export default Messages;
