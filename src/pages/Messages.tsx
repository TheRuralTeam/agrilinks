import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "../components/ui/avatar";
import { 
  Send, 
  ArrowLeft, 
  MessageSquare, 
  Clock,
  CheckCheck,
  Smile,
  ShieldAlert,
  Paperclip,
  Mic,
  StopCircle,
  Reply,
  Trash2
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../integrations/supabase/client";
import { useToast } from "../hooks/use-toast";
import Loader from "../components/ui/Loader";
import {
  CHAT_DECRYPTION_UNAVAILABLE,
  decryptChatMessage,
  encryptChatMessage,
  encryptChatAttachment
} from "../lib/chatEncryption";
import type { ChatAttachmentMetadata } from "../lib/chatEncryption";
import ChatAttachment from "../components/ChatAttachment";
import { formatChatLastSeen, isChatHeartbeatFresh } from "../lib/chatPresence";
import { getChatAttachmentPreviewKind, hasExpectedChatAttachmentSignature } from "../lib/chatAttachmentSecurity";

// --- Branding Tokens ---
import { FONT, R, T } from '../lib/brand';
import officialAgriLinkLogo from '../assets/LogoAgriLinkOfficiallNoBackground.png';

// --- Tipos ---

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  read: boolean;
  files?: ChatAttachmentMetadata[] | null;
  reply_to_message_id?: string | null;
  deleted_for_everyone_at?: string | null;
  deleted_by?: string | null;
}

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  senderName: string;
  isSent: boolean;
  showAvatar: boolean;
  avatarUrl?: string | null;
  conversationId: string;
  currentUserId: string;
  replyToMessage?: Message | null;
  onReply: (message: Message) => void;
  onDelete: (message: Message) => void;
  onDeleteForEveryone: (message: Message) => void;
}

interface Conversation {
  id: string;
  title: string;
  avatar: string | null;
  user_id?: string;
  participant_id: string;
  peer_user_id?: string | null;
  last_message?: string;
  last_timestamp?: string;
}

// --- Constantes ---

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MiB por ficheiro; Storage admite a tag AES-GCM
const MAX_AUDIO_DURATION_SECONDS = 240;
const MAX_MESSAGE_LENGTH = 5000;
const CHAT_MESSAGE_DELETED_LABEL = "Esta mensagem foi apagada para todos.";

const readAudioDuration = (blob: Blob): Promise<number> => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  let timeoutId: number | null = null;
  const cleanup = () => {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    URL.revokeObjectURL(url);
    audio.onloadedmetadata = null;
    audio.onerror = null;
    audio.removeAttribute("src");
    audio.load();
  };
  audio.preload = "metadata";
  audio.onloadedmetadata = () => {
    const duration = audio.duration;
    cleanup();
    if (Number.isFinite(duration) && duration > 0) resolve(duration);
    else reject(new Error("A duração do áudio não pôde ser lida."));
  };
  audio.onerror = () => {
    cleanup();
    reject(new Error("Não foi possível validar a duração do áudio gravado."));
  };
  timeoutId = window.setTimeout(() => {
    cleanup();
    reject(new Error("O navegador demorou demasiado tempo a validar o áudio."));
  }, 8000);
  audio.src = url;
});

const parseEncryptedAttachments = (value: unknown): ChatAttachmentMetadata[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const candidate = item as Record<string, unknown>;
    if (
      candidate.encrypted !== true ||
      typeof candidate.path !== "string" ||
      typeof candidate.name !== "string" ||
      typeof candidate.mime_type !== "string" ||
      typeof candidate.iv !== "string" ||
      typeof candidate.sender_id !== "string" ||
      typeof candidate.recipient_id !== "string" ||
      typeof candidate.size !== "number" ||
      !Number.isFinite(candidate.size) ||
      candidate.size <= 0 ||
      candidate.size > MAX_FILE_SIZE ||
      typeof candidate.sender_public_key !== "object" ||
      candidate.sender_public_key === null ||
      typeof candidate.recipient_public_key !== "object" ||
      candidate.recipient_public_key === null ||
      (candidate.duration_seconds !== undefined &&
        (typeof candidate.duration_seconds !== "number" ||
          candidate.duration_seconds <= 0 ||
          candidate.duration_seconds > MAX_AUDIO_DURATION_SECONDS))
    ) return [];
    return [candidate as unknown as ChatAttachmentMetadata];
  });
};

async function processPendingChatAttachmentDeletions(): Promise<boolean> {
  // Storage remove requires SELECT + DELETE. Tombstoned objects intentionally
  // lose SELECT immediately, so physical deletion runs in a server-side Edge
  // Function that keeps the service key off the browser.
  const { data, error } = await supabase.functions.invoke("process-chat-attachment-deletions", {
    method: "POST",
  });
  if (error) throw error;
  if (typeof data?.pending !== "boolean") {
    throw new Error("A resposta do serviço de limpeza de anexos é inválida.");
  }
  return data.pending;
}

const AGRO_EMOJIS = [
  "🌾", "🌽", "🍅", "🥕", "🥬", "🥦", "🍆", "🥒", 
  "🌱", "🌿", "🍃", "🌻", "🌳", "🍎", "🍊", "🍋",
  "🍇", "🍉", "🍌", "🥭", "🍍", "🥥", "🥑", "🧅",
  "🥔", "🌶️", "🧄", "🥜", "🌰", "🍞", "🥚", "🧈",
  "🐄", "🐖", "🐔", "🐑", "🐐", "🚜", "🌦️", "💧",
  "☀️", "🌈", "👨‍🌾", "👩‍🌾", "🏡", "🛒", "📦", "✅"
];

// --- Componentes Auxiliares ---


const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isOwn,
  senderName,
  isSent,
  showAvatar,
  avatarUrl,
  conversationId,
  currentUserId,
  replyToMessage,
  onReply,
  onDelete,
  onDeleteForEveryone
}) => {
  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className={`agrilink-message-row flex ${isOwn ? "justify-end" : "justify-start"} mb-1 animate-in fade-in slide-in-from-bottom-1 duration-300`}>
      <div className={`flex items-end gap-2 max-w-[85%] md:max-w-[70%] ${isOwn ? "flex-row-reverse" : "flex-row"}`}>
        <div className="w-8 flex-shrink-0">
          {showAvatar && !isOwn && (
            <Avatar className="h-8 w-8 border shadow-sm" style={{ borderColor: T.g50 }}>
              <AvatarImage src={avatarUrl || "/default-avatar.png"} />
              <AvatarFallback style={{ backgroundColor: T.ePale, color: T.e700, fontSize: '14px' }}>
                {senderName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          )}
        </div>

        <div className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}>
          <div
            className={`agrilink-message-bubble px-4 py-3 shadow-sm transition-all ${
              isOwn
                ? "rounded-2xl rounded-tr-sm"
                : "rounded-2xl rounded-tl-sm"
            }`}
            style={{ 
              backgroundColor: isOwn ? T.g600 : T.white,
              color: isOwn ? T.white : T.ink,
              border: isOwn ? 'none' : `1px solid ${T.rule}`
            }}
          >
            {replyToMessage && (
              <div className="mb-2 rounded-lg border-l-2 px-2 py-1 text-xs" style={{ borderColor: isOwn ? "rgba(255,255,255,.7)" : T.g500, backgroundColor: isOwn ? "rgba(255,255,255,.10)" : T.g50 }}>
                <p className="font-semibold">{replyToMessage.sender_id === currentUserId ? "Tu" : senderName}</p>
                <p className="line-clamp-2 opacity-80">{replyToMessage.content === CHAT_DECRYPTION_UNAVAILABLE ? "Mensagem protegida" : replyToMessage.content || (replyToMessage.files?.length ? "Anexo" : "Mensagem")}</p>
              </div>
            )}
            {message.deleted_for_everyone_at ? (
              <p className="text-[13px] italic opacity-75" role="status">{CHAT_MESSAGE_DELETED_LABEL}</p>
            ) : message.content === CHAT_DECRYPTION_UNAVAILABLE ? (
              <div className="flex max-w-[min(20rem,70vw)] items-start gap-2 text-[13px] leading-relaxed" role="status">
                <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0 opacity-80" aria-hidden="true" />
                <span>Mensagem protegida. Não foi possível abri-la neste dispositivo.</span>
              </div>
            ) : (
              <p className="max-w-[min(32rem,75vw)] whitespace-pre-wrap break-words text-[14px] leading-relaxed font-normal">{message.content}</p>
            )}
            {!message.deleted_for_everyone_at && message.files?.map((attachment) => (
              <ChatAttachment
                key={attachment.path}
                attachment={attachment}
                conversationId={conversationId}
                currentUserId={currentUserId}
              />
            ))}
          </div>

          <div className="flex items-center gap-2 mt-1 px-1">
            {!message.deleted_for_everyone_at && (
              <>
                <button type="button" onClick={() => onDelete(message)} className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold opacity-70 hover:opacity-100" style={{ color: T.muted }} aria-label="Apagar mensagem apenas para mim">
                  <Trash2 size={12} /> Apagar para mim
                </button>
                {isOwn && (
                  <button type="button" onClick={() => onDeleteForEveryone(message)} className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold opacity-70 hover:opacity-100" style={{ color: T.muted }} aria-label="Apagar mensagem para todos">
                    <Trash2 size={12} /> Apagar para todos
                  </button>
                )}
              </>
            )}
            {!message.deleted_for_everyone_at && <button type="button" onClick={() => onReply(message)} className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold opacity-70 hover:opacity-100" style={{ color: T.muted }} aria-label="Responder a esta mensagem">
              <Reply size={13} /> Responder
            </button>}
            <span className="text-sm font-medium" style={{ color: T.faint }}>
              {formatTime(message.created_at)}
            </span>
            {isOwn && (
              <span className="flex items-center">
                {isSent ? (
                  <CheckCheck size={12} style={{ color: T.g500 }} />
                ) : (
                  <Clock size={10} style={{ color: T.faint }} />
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Componente Principal ---

interface MessagesProps { embedded?: boolean; }

const Messages = ({ embedded = false }: MessagesProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [sentMessageIds, setSentMessageIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean | null>(null);
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [previewAudio, setPreviewAudio] = useState<Blob | null>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [previewAudioDuration, setPreviewAudioDuration] = useState(0);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const discardAudioPreview = useCallback(() => {
    setPreviewAudio(null);
    setPreviewAudioDuration(0);
    setPreviewAudioUrl((current) => { if (current) URL.revokeObjectURL(current); return null; });
  }, []);

  useEffect(() => {
    if (!id || !user) return;
    const loadConversation = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const { data, error } = await supabase.from("conversations").select("*").eq("id", id).maybeSingle();
        if (error) throw error;
        if (!data) {
          setConversation(null);
          setLoadError("Esta conversa não existe ou já não está disponível para a tua conta.");
          setIsLoading(false);
          return;
        }

        const peerId = data.user_id === user.id
          ? (data.participant_id || data.peer_user_id || null)
          : (data.user_id || data.peer_user_id || data.participant_id || null);
        let conversationTitle = data.title || "Conversa AgriLink";
        let conversationAvatar = data.avatar || null;
        if (peerId && peerId !== user.id) {
          const { data: peerProfile, error: peerProfileError } = await supabase
            .from("public_user_profiles")
            .select("full_name, avatar_url")
            .eq("id", peerId)
            .maybeSingle();
          if (peerProfileError) {
            console.error("Não foi possível actualizar o nome público da conversa:", peerProfileError);
          } else if (peerProfile) {
            conversationTitle = peerProfile.full_name?.trim() || conversationTitle;
            conversationAvatar = peerProfile.avatar_url || conversationAvatar;
          }
        }
        setConversation({ ...data, title: conversationTitle, avatar: conversationAvatar } as Conversation);
      } catch (err) {
        console.error("Erro ao carregar conversa:", err);
        setConversation(null);
        setLoadError("Não foi possível carregar esta conversa. Verifica a ligação e tenta novamente.");
        setIsLoading(false);
      }
    };
    loadConversation();
  }, [id, user, reloadToken]);

  // Consulta a presença global do interlocutor: o estado não depende de ele
  // estar dentro desta conversa, mas de estar ligado à AgriLink.
  useEffect(() => {
    if (!user?.id || !conversation || !id) {
      setIsOnline(null);
      setLastSeenAt(null);
      return;
    }

    const otherParticipantId =
      conversation.user_id === user.id
        ? (conversation.participant_id || conversation.peer_user_id || null)
        : (conversation.user_id || conversation.peer_user_id || conversation.participant_id || null);

    if (!otherParticipantId || otherParticipantId === user.id) {
      setIsOnline(null);
      setLastSeenAt(null);
      return;
    }

    let active = true;
    let peerExplicitlyLeft = false;
    const refreshLastSeen = async (allowHeartbeatFallback = false) => {
      const { data, error } = await supabase.rpc("get_chat_last_seen", {
        p_user_id: otherParticipantId,
      });
      if (!error && active) {
        setLastSeenAt(data);
        if (allowHeartbeatFallback) setIsOnline(isChatHeartbeatFresh(data));
      }
    };
    const presenceChannel = supabase.channel(`user-presence:${otherParticipantId}`, {
      config: { presence: { key: otherParticipantId }, private: true },
    });

    const refreshPresence = () => {
      const state = presenceChannel.presenceState();
      const peerIsPresent =
        Object.prototype.hasOwnProperty.call(state, otherParticipantId) ||
        Object.values(state).some((presences) =>
          presences.some((presence) => "user_id" in presence && presence.user_id === otherParticipantId),
        );
      if (peerIsPresent) {
        peerExplicitlyLeft = false;
        if (active) setIsOnline(true);
        return;
      }
      // A first empty sync can race with the peer's channel subscription. A fresh
      // heartbeat is a fallback until Realtime explicitly reports that peer left.
      if (peerExplicitlyLeft && active) setIsOnline(false);
      void refreshLastSeen(!peerExplicitlyLeft);
    };

    presenceChannel
      .on("presence", { event: "sync" }, refreshPresence)
      .on("presence", { event: "join" }, () => {
        peerExplicitlyLeft = false;
        refreshPresence();
      })
      .on("presence", { event: "leave" }, ({ key }) => {
        if (key === otherParticipantId) peerExplicitlyLeft = true;
        refreshPresence();
      })
      .subscribe((status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          refreshPresence();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setIsOnline(null);
        }
      });

    const refreshTimer = window.setInterval(() => {
      refreshPresence();
    }, 30_000);
    void refreshLastSeen();

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      void supabase.removeChannel(presenceChannel);
      setIsOnline(null);
    };
  }, [user?.id, conversation, id]);

  useEffect(() => {
    setReplyingTo(null);
    discardAudioPreview();
  }, [id, discardAudioPreview]);

  useEffect(() => {
    if (!user || !id) return;
    setIsLoading(true);
    setLoadError(null);
    void processPendingChatAttachmentDeletions()
      .catch((error) => console.error("Não foi possível repetir a limpeza pendente do chat:", error));
    const fetchMessages = async () => {
      try {
        const { data, error } = await supabase.from("messages").select("*").eq("conversation_id", id).order("created_at", { ascending: true });
        if (error) throw error;
        if (data) {
          const formattedMsgs = await Promise.all(data.map(async (msg) => ({
            ...msg,
            content: msg.deleted_for_everyone_at
              ? CHAT_MESSAGE_DELETED_LABEL
              : await decryptChatMessage(msg.content, id, user.id),
            files: msg.deleted_for_everyone_at ? [] : parseEncryptedAttachments(msg.files)
          }))) as Message[];
          setMessages(formattedMsgs);
          const unread = formattedMsgs.filter(m => m.receiver_id === user.id && !m.read);
          if (unread.length > 0) {
            await supabase.from("messages").update({ read: true }).in("id", unread.map(m => m.id));
          }
        }
      } catch (err) {
        console.error("Erro ao carregar mensagens:", err);
        setLoadError("Não foi possível consultar as mensagens. Verifica a ligação e tenta novamente.");
      } finally {
        setIsLoading(false);
      }
    };
    fetchMessages();

    const channel = supabase.channel(`conversation-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const rawMessage = payload.new as Message;
          void (async () => {
            const newMsg: Message = {
              ...rawMessage,
              content: rawMessage.deleted_for_everyone_at
                ? CHAT_MESSAGE_DELETED_LABEL
                : await decryptChatMessage(rawMessage.content, id, user.id),
              files: rawMessage.deleted_for_everyone_at ? [] : parseEncryptedAttachments(rawMessage.files),
            };
            setMessages((prev) => prev.some((message) => message.id === newMsg.id) ? prev : [...prev, newMsg]);
            if (newMsg.sender_id !== user.id) {
              await supabase.from("messages").update({ read: true }).eq("id", newMsg.id);
            }
          })().catch((error) => console.error("Não foi possível processar a mensagem recebida:", error));
        }
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: "conversation_id=eq." + id }, (payload) => {
        const updated = payload.new as Message;
        setMessages((previous) => previous.map((message) => message.id !== updated.id ? message : {
          ...message,
          read: updated.read,
          ...(updated.deleted_for_everyone_at ? {
            content: CHAT_MESSAGE_DELETED_LABEL,
            files: [],
            deleted_for_everyone_at: updated.deleted_for_everyone_at,
            deleted_by: updated.deleted_by,
          } : {}),
        }));
        if (updated.deleted_for_everyone_at) {
          setReplyingTo((current) => current?.id === updated.id ? null : current);
          void processPendingChatAttachmentDeletions()
            .catch((error) => console.error("Limpeza de anexos do chat será repetida:", error));
        }
      })
      .subscribe();

    const hiddenMessagesChannel = supabase.channel(`hidden-chat-messages:${user.id}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "chat_message_hidden",
        filter: `user_id=eq.${user.id}`,
      }, (payload) => {
        const hiddenMessageId = (payload.new as { message_id: string }).message_id;
        setMessages((previous) => previous.filter((message) => message.id !== hiddenMessageId));
        setReplyingTo((current) => current?.id === hiddenMessageId ? null : current);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
      void supabase.removeChannel(hiddenMessagesChannel);
    };
  }, [user, id, reloadToken]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const deleteMessageForMe = useCallback(async (message: Message) => {
    if (!user || message.conversation_id !== id) return;
    if (!window.confirm("Apagar esta mensagem apenas da tua conversa? O outro participante continuará a vê-la.")) return;
    try {
      const { error } = await supabase.rpc("hide_chat_message_for_me", { p_message_id: message.id });
      if (error) throw error;
      setMessages((previous) => previous.filter((item) => item.id !== message.id));
      if (replyingTo?.id === message.id) setReplyingTo(null);
      toast({ title: "Mensagem apagada para ti", description: "O outro participante mantém a mensagem e os anexos." });
    } catch (error) {
      console.error("Não foi possível ocultar a mensagem:", error);
      toast({ title: "Não foi possível apagar a mensagem", description: error instanceof Error ? error.message : "Tenta novamente.", variant: "destructive" });
    }
  }, [user, id, replyingTo, toast]);

  const deleteMessageForEveryone = useCallback(async (message: Message) => {
    if (!user || message.conversation_id !== id || message.sender_id !== user.id || message.deleted_for_everyone_at) return;
    if (!window.confirm("Apagar esta mensagem para todos? O conteúdo deixará de estar disponível para ambos e os anexos serão removidos do Storage.")) return;
    try {
      const { data: queueId, error } = await supabase.rpc("delete_chat_message_for_everyone", { p_message_id: message.id });
      if (error) throw error;
      setMessages((previous) => previous.map((item) => item.id === message.id ? {
        ...item,
        content: CHAT_MESSAGE_DELETED_LABEL,
        files: [],
        deleted_for_everyone_at: new Date().toISOString(),
        deleted_by: user.id,
      } : item));
      if (replyingTo?.id === message.id) setReplyingTo(null);

      if (!queueId) throw new Error("A fila segura de remoção não foi criada.");
      let cleanupPending = true;
      try {
        cleanupPending = await processPendingChatAttachmentDeletions();
      } catch (cleanupError) {
        console.error("A mensagem foi apagada, mas a limpeza física será repetida:", cleanupError);
      }
      if (cleanupPending) {
        toast({
          title: "Mensagem apagada para todos",
          description: "Os anexos já estão inacessíveis. A remoção física ficou na fila segura e será repetida quando a conversa voltar a ser aberta.",
        });
      } else {
        toast({ title: "Mensagem apagada para todos", description: "A mensagem foi ocultada para ambos e a limpeza dos anexos foi concluída." });
      }
    } catch (error) {
      console.error("Não foi possível apagar a mensagem para todos:", error);
      toast({
        title: "Não foi possível apagar para todos",
        description: error instanceof Error ? error.message : "Verifica a ligação e tenta novamente.",
        variant: "destructive",
      });
    }
  }, [user, id, replyingTo, toast]);

  const sendMessage = useCallback(async () => {
    if (!user || !conversation || !id) return;
    const recipientId = conversation.user_id === user.id
      ? (conversation.participant_id || conversation.peer_user_id || null)
      : (conversation.user_id || conversation.peer_user_id || conversation.participant_id || null);
    if (!recipientId) {
      toast({ title: "Destinatário indisponível", description: "Não foi possível identificar o outro participante desta conversa.", variant: "destructive" });
      return;
    }
    if (!newMessage.trim() || isUploading || isRecording || previewAudio) return;
    setIsSending(true);
    try {
      const plainContent = newMessage.trim();
      const encryptedContent = await encryptChatMessage(plainContent, id, user.id, recipientId);
      const { data, error } = await supabase.from("messages").insert([{
        conversation_id: id, sender_id: user.id, receiver_id: recipientId,
        content: encryptedContent, read: false,
        reply_to_message_id: replyingTo?.id ?? null,
      }]).select().single();
      if (error) throw error;
      setSentMessageIds((prev) => new Set([...prev, data.id]));
      setMessages((previous) => previous.some((message) => message.id === data.id)
        ? previous
        : [...previous, { ...data, content: plainContent, files: [], reply_to_message_id: replyingTo?.id ?? null } as Message]);
      setNewMessage("");
      setReplyingTo(null);
    } catch (err) {
      console.error("Erro ao enviar mensagem segura:", err);
      toast({
        title: "Não foi possível enviar a mensagem",
        description: err instanceof Error ? err.message : "Verifique a ligação e tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsSending(false);
    }
  }, [user, conversation, id, newMessage, isUploading, isRecording, previewAudio, replyingTo, toast]);

  const uploadAttachment = useCallback(async (
    file: Blob,
    fileName: string,
    mimeType: string,
    durationSeconds?: number,
  ) => {
    if (!user || !conversation || !id) return;
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      toast({
        title: "Ficheiro fora do limite",
        description: "Cada ficheiro, incluindo áudio, pode ter no máximo 10 MB.",
        variant: "destructive",
      });
      return;
    }

    const recipientId = conversation.user_id === user.id
      ? (conversation.participant_id || conversation.peer_user_id || null)
      : (conversation.user_id || conversation.peer_user_id || conversation.participant_id || null);
    if (!recipientId || recipientId === user.id) {
      toast({ title: "Destinatário indisponível", variant: "destructive" });
      return;
    }

    setIsUploading(true);
    let uploadedPath: string | null = null;
    try {
      const safeName = fileName.replaceAll("/", "_").replaceAll(String.fromCharCode(92), "_").replaceAll(String.fromCharCode(0), "_").slice(0, 120) || "anexo";
      const path = `${user.id}/${id}/${crypto.randomUUID()}`;
      const { encryptedBlob, metadata } = await encryptChatAttachment(file, {
        path,
        name: safeName,
        mime_type: mimeType || "application/octet-stream",
        size: file.size,
        ...(durationSeconds ? { duration_seconds: durationSeconds } : {}),
      }, id, user.id, recipientId);

      const { error: uploadError } = await supabase.storage
        .from("chat-files")
        .upload(path, encryptedBlob, {
          contentType: "application/octet-stream",
          upsert: false,
        });
      if (uploadError) throw uploadError;
      uploadedPath = path;

      const label = durationSeconds ? "Áudio enviado" : "Ficheiro enviado";
      const encryptedContent = await encryptChatMessage(label, id, user.id, recipientId);
      const { data, error } = await supabase.from("messages").insert([{
        conversation_id: id,
        sender_id: user.id,
        receiver_id: recipientId,
        content: encryptedContent,
        files: JSON.parse(JSON.stringify([metadata])),
        read: false,
        reply_to_message_id: replyingTo?.id ?? null,
      }]).select().single();
      if (error) throw error;

      setSentMessageIds((previous) => new Set([...previous, data.id]));
      setMessages((previous) => previous.some((message) => message.id === data.id)
        ? previous
        : [...previous, {
            ...data,
            content: durationSeconds ? "🎤 Áudio enviado" : "📎 Ficheiro enviado",
            files: [metadata],
            reply_to_message_id: replyingTo?.id ?? null,
          } as Message]);
      setReplyingTo(null);
      if (durationSeconds) discardAudioPreview();
    } catch (error) {
      if (uploadedPath) {
        await supabase.storage.from("chat-files").remove([uploadedPath]);
      }
      console.error("Erro ao enviar anexo cifrado:", error);
      toast({
        title: "Não foi possível enviar o ficheiro",
        description: error instanceof Error ? error.message : "Verifique a ligação e tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  }, [user, conversation, id, toast, discardAudioPreview, replyingTo]);

  const handleFileSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void uploadAttachment(file, file.name, file.type || "application/octet-stream");
  };

  const startAudioRecording = async () => {
    if (isUploading || isSending || isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast({ title: "Gravação indisponível", description: "Este navegador não suporta gravação de áudio ou não está numa ligação segura.", variant: "destructive" });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      recordingStartedAtRef.current = Date.now();
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const recorderOptions: MediaRecorderOptions = { audioBitsPerSecond: 24000, ...(preferredMime ? { mimeType: preferredMime } : {}) };
      const recorder = new MediaRecorder(stream, recorderOptions);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        const startedAt = recordingStartedAtRef.current;
        const elapsedSeconds = startedAt ? Math.max(1, (Date.now() - startedAt) / 1000) : 0;
        recordingStartedAtRef.current = null;
        setRecordingSeconds(0);
        const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        audioChunksRef.current = [];
        void (async () => {
          if (audioBlob.size === 0) throw new Error("A gravação ficou vazia. Verifique o microfone e tente novamente.");
          if (audioBlob.size > MAX_FILE_SIZE) throw new Error("A gravação excedeu 10 MB. Grave uma mensagem mais curta e tente novamente.");
          const kind = getChatAttachmentPreviewKind(audioBlob.type);
          if (kind !== "audio") throw new Error("O navegador produziu um formato de áudio não suportado.");
          const signature = new Uint8Array(await audioBlob.slice(0, 16).arrayBuffer());
          if (!hasExpectedChatAttachmentSignature(signature, kind)) throw new Error("O conteúdo gravado não corresponde ao formato de áudio declarado.");
          let duration = elapsedSeconds;
          try {
            const metadataDuration = await readAudioDuration(audioBlob);
            if (Number.isFinite(metadataDuration) && metadataDuration > 0) duration = metadataDuration;
          } catch {
            // A duração medida pelo relógio monotónico é a alternativa quando o
            // descodificador de metadados do browser não consegue ler WebM/Opus.
          }
          if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_AUDIO_DURATION_SECONDS) {
            throw new Error("A gravação tem de ter no máximo 4 minutos.");
          }
          setPreviewAudio(audioBlob);
          setPreviewAudioUrl((current) => {
            if (current) URL.revokeObjectURL(current);
            return URL.createObjectURL(audioBlob);
          });
          setPreviewAudioDuration(Math.ceil(duration));
        })().catch((error: unknown) => {
          toast({
            title: "Não foi possível preparar o áudio",
            description: error instanceof Error ? error.message : "Tente gravar novamente.",
            variant: "destructive",
          });
        });
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - (recordingStartedAtRef.current ?? Date.now())) / 1000);
        setRecordingSeconds(Math.min(MAX_AUDIO_DURATION_SECONDS, elapsed));
        if (elapsed >= MAX_AUDIO_DURATION_SECONDS && recorder.state === "recording") {
          recorder.stop();
        }
      }, 250);
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      toast({
        title: "Não foi possível iniciar a gravação",
        description: error instanceof Error ? error.message : "Verifique a permissão do microfone.",
        variant: "destructive",
      });
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecorderRef.current?.state === "recording") mediaRecorderRef.current.stop();
  };

  const sendAudioPreview = () => {
    if (!previewAudio || !previewAudioUrl || isUploading) return;
    const extension = previewAudio.type.includes("mp4") ? "m4a" : previewAudio.type.includes("ogg") ? "ogg" : "webm";
    const fileName = `audio-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`;
    void uploadAttachment(previewAudio, fileName, previewAudio.type, previewAudioDuration);
  };

  useEffect(() => () => {
    if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
  }, [previewAudioUrl]);

  useEffect(() => () => {
    if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = null;
      if (mediaRecorderRef.current.state === "recording") mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const groupedMessages = useMemo(() => {
    const groups: { messages: Message[]; sender: string }[] = [];
    messages.forEach((msg) => {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.sender === msg.sender_id) {
        lastGroup.messages.push(msg);
      } else {
        groups.push({ messages: [msg], sender: msg.sender_id });
      }
    });
    return groups;
  }, [messages]);

  if (!user) return null;

  return (
    <div className={`agrilink-chat ${embedded ? "h-full" : "h-[100dvh]"} min-h-0 flex flex-col overflow-hidden`} style={{ backgroundColor: T.canvas, fontFamily: FONT }}>
      {/* Header */}
      <header className="z-20 shrink-0 border-b" style={{ backgroundColor: T.canvas, borderColor: T.rule }}>
        <div className="flex items-center justify-between px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" aria-label="Voltar" onClick={() => navigate(embedded ? '/listamensagens' : '/app')} className={`min-h-11 min-w-11 rounded-full hover:bg-white/50 ${embedded ? "lg:hidden" : ""}`}>
              <ArrowLeft className="h-5 w-5" style={{ color: T.ink }} />
            </Button>
            <Avatar className="h-10 w-10 border-2" style={{ borderColor: T.g50 }}>
              <AvatarImage src={conversation?.avatar || "/default-avatar.png"} />
              <AvatarFallback style={{ backgroundColor: T.ePale, color: T.e700 }}>
                {conversation?.title.charAt(0).toUpperCase() || "?"}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col">
              <h1 className="text-sm font-black tracking-tight" style={{ color: T.ink }}>{conversation?.title || "Conversa"}</h1>
              <div className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${isOnline === true ? "animate-pulse" : ""}`} style={{ backgroundColor: isOnline === true ? T.g500 : T.faint }} />
                <p className="text-sm font-medium" style={{ color: T.muted }}>
                  {isOnline === null ? "A verificar" : isOnline ? "Online" : formatChatLastSeen(lastSeenAt)}
                </p>
              </div>
            </div>
          </div>

        </div>
      </header>

      {/* Chat Area */}
      <div ref={messagesContainerRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 pb-8 sm:px-4 md:px-8 md:py-6 space-y-5 custom-scrollbar">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-6 left-1/2 z-0 w-[min(70vw,335px)] -translate-x-1/2"
          style={{
            aspectRatio: "0.8375",
            opacity: 0.045,
            backgroundImage: `url(${officialAgriLinkLogo})`,
            backgroundRepeat: "no-repeat",
            backgroundSize: "373.13% 312.5%",
            backgroundPosition: "53% 33.8%",
          }}
        />
        <div className="relative z-10">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-full py-20">
            <Loader compact />
          </div>
        ) : loadError ? (
          <div role="alert" className="flex h-full flex-col items-center justify-center py-20 text-center">
            <MessageSquare className="mb-4 h-10 w-10" style={{ color: T.faint }} />
            <p className="font-bold text-lg" style={{ color: T.ink }}>Não foi possível carregar as mensagens</p>
            <p className="mt-2 max-w-sm break-words text-sm" style={{ color: T.muted }}>{loadError}</p>
            <Button variant="outline" className="mt-4 min-h-11" onClick={() => setReloadToken((value) => value + 1)}>Tentar novamente</Button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-20">
            <div className="bg-white rounded-full p-8 shadow-sm mb-6">
              <MessageSquare className="h-10 w-10" style={{ color: T.faint }} />
            </div>
            <p className="font-bold text-lg" style={{ color: T.ink }}>Inicie a conversa</p>
            <p className="text-sm mt-2 max-w-[200px]" style={{ color: T.muted }}>Envia uma mensagem para começar a negociar.</p>
          </div>
        ) : (
          groupedMessages.map((group, gIdx) => (
            <div key={gIdx} className="space-y-1">
              {group.messages.map((msg, mIdx) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isOwn={msg.sender_id === user.id}
                  senderName={conversation?.title || "Pessoa"}
                  isSent={sentMessageIds.has(msg.id) || msg.read}
                  showAvatar={mIdx === group.messages.length - 1}
                  avatarUrl={conversation?.avatar}
                  conversationId={id || ""}
                  currentUserId={user.id}
                  replyToMessage={messages.find((candidate) => candidate.id === msg.reply_to_message_id) ?? null}
                  onReply={setReplyingTo}
                  onDelete={deleteMessageForMe}
                  onDeleteForEveryone={deleteMessageForEveryone}
                />
              ))}
            </div>
          ))
        )}
        </div>
        <div ref={messagesEndRef} />
      </div>

      {/* Input Footer */}
      <footer className="shrink-0 p-3 sm:p-4 md:p-6" style={{ backgroundColor: T.canvas, paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <div className="max-w-4xl mx-auto flex flex-col gap-3">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={handleFileSelection}
            aria-label="Seleccionar ficheiro para enviar"
          />
          {(isUploading || isRecording) && (
            <p className="px-2 text-xs font-semibold" style={{ color: T.g700 }}>
              {isUploading ? "A cifrar e enviar ficheiro…" : `A gravar áudio · ${recordingSeconds}s / 240s`}
            </p>
          )}
          {replyingTo && (
            <div className="flex items-center justify-between gap-3 rounded-lg border-l-4 bg-white px-3 py-2 shadow-sm" style={{ borderColor: T.g500 }}>
              <div className="min-w-0">
                <p className="text-xs font-bold" style={{ color: T.g700 }}>A responder a {replyingTo.sender_id === user.id ? "ti" : conversation?.title || "participante"}</p>
                <p className="truncate text-xs" style={{ color: T.muted }}>{replyingTo.content === CHAT_DECRYPTION_UNAVAILABLE ? "Mensagem protegida" : replyingTo.content || (replyingTo.files?.length ? "Anexo" : "Mensagem")}</p>
              </div>
              <Button type="button" size="icon" variant="ghost" onClick={() => setReplyingTo(null)} aria-label="Cancelar resposta">×</Button>
            </div>
          )}
          {previewAudioUrl && previewAudio && (
            <div className="flex flex-col gap-3 rounded-xl border bg-white p-3 shadow-sm" style={{ borderColor: T.rule }}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold" style={{ color: T.ink }}>Pré-visualização do áudio · {previewAudioDuration}s</p>
                <Button type="button" variant="ghost" size="sm" onClick={discardAudioPreview} disabled={isUploading}>Cancelar</Button>
              </div>
              <audio controls preload="metadata" src={previewAudioUrl} className="w-full" />
              <div className="flex justify-end">
                <Button type="button" onClick={sendAudioPreview} disabled={isUploading} className="min-h-10" style={{ backgroundColor: T.g600, color: T.white }}>
                  {isUploading ? "A enviar…" : "Enviar áudio"}
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-end gap-2 bg-white p-2 shadow-lg border transition-all focus-within:ring-2" style={{ borderColor: T.rule, borderRadius: R.md, '--tw-ring-color': T.gBorder } as any}>
            <textarea
            aria-label="Escreve a tua mensagem"
            placeholder="Escreve a tua mensagem..."
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value.slice(0, MAX_MESSAGE_LENGTH))}
              onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !isSending && !isUploading && !isRecording && (e.preventDefault(), sendMessage())}
              className="min-h-11 max-h-36 flex-1 resize-none border-none bg-transparent px-2 py-2.5 text-sm font-medium outline-none focus:ring-0"
              rows={1}
              style={{ color: T.ink }}
            />

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Anexar ficheiro (máximo 2 MB)"
                title="Anexar ficheiro (máximo 2 MB)"
                className="min-h-11 min-w-11 rounded-xl hover:bg-g50"
                disabled={isUploading || isSending || isRecording || Boolean(previewAudio)}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-5 w-5" style={{ color: T.muted }} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={isRecording ? "Parar gravação" : "Gravar áudio (máximo 4 minutos)"}
                title={isRecording ? "Parar gravação" : "Gravar áudio (máximo 4 minutos)"}
                className="min-h-11 min-w-11 rounded-xl hover:bg-g50"
                disabled={isUploading || isSending || Boolean(previewAudio)}
                onClick={isRecording ? stopAudioRecording : () => void startAudioRecording()}
              >
                {isRecording
                  ? <StopCircle className="h-5 w-5 text-red-600" />
                  : <Mic className="h-5 w-5" style={{ color: T.muted }} />}
              </Button>
              <div className="relative">
                <Button variant="ghost" size="icon" aria-label={showEmojiPicker ? 'Fechar emojis' : 'Abrir emojis'} className="min-h-11 min-w-11 rounded-xl hover:bg-g50" onClick={() => setShowEmojiPicker(!showEmojiPicker)}>
                  <Smile className="h-5 w-5" style={{ color: T.muted }} />
                </Button>
                {showEmojiPicker && (
                  <div className="absolute bottom-14 right-0 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col border bg-white p-4 shadow-2xl animate-in zoom-in-95" style={{ borderColor: T.rule, borderRadius: R.md }}>
                    <p className="mb-3 text-sm font-semibold" style={{ color: T.muted }}>Emojis agrícolas 🌾</p>
                    <div className="grid grid-cols-5 gap-1 sm:grid-cols-6">
                      {AGRO_EMOJIS.map((emoji, idx) => (
                        <button key={idx} type="button" onClick={() => { setNewMessage(p => p + emoji); setShowEmojiPicker(false); }} className="min-h-11 min-w-11 rounded-lg text-xl transition-all hover:bg-g50">{emoji}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <Button onClick={sendMessage} size="icon" aria-label="Enviar mensagem" disabled={!newMessage.trim() || isSending || isUploading || isRecording || Boolean(previewAudio)} className="min-h-11 min-w-11 rounded-xl shadow-md transition-transform active:scale-95" style={{ backgroundColor: T.g600, color: T.white }}>
                {isSending ? <Loader compact className="[&_svg]:text-white" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
      </footer>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: ${T.rule}; border-radius: 12px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: ${T.faint}; }
        .agrilink-chat > header { background: rgba(255,255,255,.94) !important; border-color: ${T.rule}; }
        .agrilink-chat > footer { background: rgba(255,255,255,.94) !important; border-top: 1px solid ${T.rule}; }
        .agrilink-chat .agrilink-message-bubble { box-shadow: 0 1px 2px rgba(24,39,28,.045); }
        .agrilink-chat .agrilink-message-row:hover .agrilink-message-bubble { box-shadow: 0 4px 14px rgba(24,39,28,.075); }
        .agrilink-chat footer textarea::placeholder { color: ${T.faint}; }
        @media (max-width: 640px) {
          .agrilink-chat > header > div { padding-top: .65rem; padding-bottom: .65rem; }
          .agrilink-chat > footer { padding-left: .75rem; padding-right: .75rem; }
          .agrilink-chat .agrilink-message-bubble { padding: .7rem .85rem; }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-chat .agrilink-message-row, .agrilink-chat .agrilink-message-bubble { animation: none !important; transition: none !important; }
        }
      `}} />
    </div>
  );
};

export default Messages;
