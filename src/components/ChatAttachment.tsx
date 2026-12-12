import React, { useEffect, useState } from "react";
import { Download, FileAudio, FileText, Loader2 } from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { decryptChatAttachment } from "../lib/chatEncryption";
import type { ChatAttachmentMetadata } from "../lib/chatEncryption";

interface ChatAttachmentProps {
  attachment: ChatAttachmentMetadata;
  conversationId: string;
  currentUserId: string;
}

const ChatAttachment: React.FC<ChatAttachmentProps> = ({
  attachment,
  conversationId,
  currentUserId,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAudio = attachment.mime_type.startsWith("audio/");

  useEffect(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);

  const openAttachment = async () => {
    if (objectUrl) {
      if (!isAudio) {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = attachment.name;
        link.click();
      }
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const pathSegments = attachment.path.split("/");
      if (
        pathSegments.length !== 3 ||
        pathSegments[0] !== attachment.sender_id ||
        pathSegments[1] !== conversationId ||
        !/^[0-9a-f-]{36}$/i.test(pathSegments[2]) ||
        attachment.size <= 0 ||
        attachment.size > 2 * 1024 * 1024
      ) {
        throw new Error("Metadados de anexo inválidos.");
      }
      const { data, error: downloadError } = await supabase.storage
        .from("chat-files")
        .download(attachment.path);
      if (downloadError || !data) throw downloadError ?? new Error("Ficheiro indisponível.");
      const decrypted = await decryptChatAttachment(data, attachment, conversationId, currentUserId);
      const url = URL.createObjectURL(decrypted);
      setObjectUrl(url);
      if (!isAudio) {
        const link = document.createElement("a");
        link.href = url;
        link.download = attachment.name;
        link.click();
      }
    } catch (cause) {
      console.error("Não foi possível descarregar o anexo cifrado:", cause);
      setError("Não foi possível abrir este ficheiro neste dispositivo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-2 flex max-w-[min(24rem,75vw)] flex-col gap-2 rounded-xl border border-black/10 bg-black/5 p-3">
      <div className="flex items-center gap-2 min-w-0">
        {isAudio ? <FileAudio className="h-5 w-5 shrink-0" /> : <FileText className="h-5 w-5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{attachment.name}</p>
          <p className="text-xs opacity-70">
            {attachment.size < 1024 * 1024
              ? `${Math.max(1, Math.round(attachment.size / 1024))} KB`
              : `${(attachment.size / (1024 * 1024)).toFixed(2)} MB`}
            {attachment.duration_seconds ? ` · ${attachment.duration_seconds}s` : ""}
            {" · Cifrado"}
          </p>
        </div>
      </div>
      {isAudio && objectUrl ? (
        <audio controls preload="none" src={objectUrl} className="w-full" />
      ) : (
        <button
          type="button"
          onClick={() => void openAttachment()}
          disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-current/20 px-3 text-xs font-semibold hover:bg-black/5 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {loading ? "A preparar…" : objectUrl ? "Descarregar novamente" : isAudio ? "Preparar áudio" : "Descarregar ficheiro"}
        </button>
      )}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
};

export default ChatAttachment;
