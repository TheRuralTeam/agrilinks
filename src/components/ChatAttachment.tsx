import React, { useEffect, useState } from "react";
import { Download, FileAudio, FileImage, FileText, Loader2, Eye, ShieldCheck } from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { decryptChatAttachment } from "../lib/chatEncryption";
import type { ChatAttachmentMetadata } from "../lib/chatEncryption";

interface ChatAttachmentProps {
  attachment: ChatAttachmentMetadata;
  conversationId: string;
  currentUserId: string;
}

const MAX_FILE_SIZE = 2 * 1024 * 1024;
type SafePreview = "image" | "pdf" | "audio" | "download";

const getPreviewKind = (mime: string): SafePreview => {
  const normalized = mime.toLowerCase().split(";")[0].trim();
  if (["image/jpeg", "image/png", "image/gif", "image/webp"].includes(normalized)) return "image";
  if (normalized === "application/pdf") return "pdf";
  if (["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/mp3", "audio/wav"].includes(normalized)) return "audio";
  return "download";
};

const hasExpectedSignature = (bytes: Uint8Array, kind: SafePreview): boolean => {
  if (kind === "image") {
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isGif = String.fromCharCode(...bytes.slice(0, 6)) === "GIF87a" || String.fromCharCode(...bytes.slice(0, 6)) === "GIF89a";
    const isWebp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    return isJpeg || isPng || isGif || isWebp;
  }
  if (kind === "pdf") return String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  if (kind === "audio") {
    const ascii = String.fromCharCode(...bytes.slice(0, 4));
    return ascii === "RIFF" || ascii === "OggS" || ascii === "fLaC" ||
      (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) ||
      (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) ||
      (ascii === "ftyp");
  }
  return false;
};

const ChatAttachment: React.FC<ChatAttachmentProps> = ({ attachment, conversationId, currentUserId }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = getPreviewKind(attachment.mime_type);
  const canPreview = kind !== "download";

  useEffect(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);

  const prepareAttachment = async () => {
    if (objectUrl) return;
    setLoading(true);
    setError(null);
    try {
      const segments = attachment.path.split("/");
      if (
        segments.length !== 3 ||
        segments[0] !== attachment.sender_id ||
        segments[1] !== conversationId ||
        !/^[0-9a-f-]{36}$/i.test(segments[2]) ||
        !Number.isSafeInteger(attachment.size) ||
        attachment.size <= 0 ||
        attachment.size > MAX_FILE_SIZE ||
        attachment.encrypted !== true
      ) throw new Error("Metadados de anexo inválidos.");

      const { data, error: downloadError } = await supabase.storage.from("chat-files").download(attachment.path);
      if (downloadError || !data) throw downloadError ?? new Error("Ficheiro indisponível.");
      if (data.size > MAX_FILE_SIZE + 16) throw new Error("O ficheiro cifrado excede o limite permitido.");

      const decrypted = await decryptChatAttachment(data, attachment, conversationId, currentUserId);
      if (decrypted.size !== attachment.size) throw new Error("O tamanho do ficheiro não corresponde aos metadados.");
      const signature = new Uint8Array(await decrypted.slice(0, 16).arrayBuffer());
      if (canPreview && !hasExpectedSignature(signature, kind)) {
        throw new Error("O conteúdo não corresponde ao formato declarado. A pré-visualização foi bloqueada.");
      }
      const safeBlob = new Blob([decrypted], { type: kind === "download" ? "application/octet-stream" : kind === "pdf" ? "application/pdf" : attachment.mime_type });
      setObjectUrl(URL.createObjectURL(safeBlob));
    } catch (cause) {
      console.error("Não foi possível preparar o anexo E2EE:", cause);
      setError(cause instanceof Error ? cause.message : "Não foi possível abrir este ficheiro neste dispositivo.");
    } finally {
      setLoading(false);
    }
  };

  const downloadPrepared = () => {
    if (!objectUrl) return;
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = attachment.name.replace(/[\\/\0]/g, "_").slice(0, 120) || "anexo";
    link.rel = "noopener";
    link.click();
  };

  return (
    <section className="mt-2 flex w-full max-w-[min(30rem,78vw)] min-w-0 flex-col gap-2 overflow-hidden rounded-xl border border-black/10 bg-black/5 p-3" aria-label={`Anexo cifrado: ${attachment.name}`}>
      <div className="flex min-w-0 items-center gap-2">
        {kind === "audio" ? <FileAudio className="h-5 w-5 shrink-0" /> : kind === "image" ? <FileImage className="h-5 w-5 shrink-0" /> : <FileText className="h-5 w-5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{attachment.name}</p>
          <p className="text-xs opacity-70">
            {attachment.size < 1024 * 1024 ? `${Math.max(1, Math.round(attachment.size / 1024))} KB` : `${(attachment.size / (1024 * 1024)).toFixed(2)} MB`}
            {attachment.duration_seconds ? ` · ${attachment.duration_seconds}s` : ""} · E2EE
          </p>
        </div>
        <ShieldCheck className="h-4 w-4 shrink-0 opacity-60" aria-label="Cifrado ponta a ponta" />
      </div>

      {!objectUrl ? (
        <button type="button" onClick={() => void prepareAttachment()} disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-current/20 px-3 text-xs font-semibold hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
          {loading ? "A descifrar no dispositivo…" : canPreview ? "Pré-visualizar no chat" : "Descifrar e descarregar em segurança"}
        </button>
      ) : (
        <div className="min-w-0 space-y-2">
          {kind === "image" && <img src={objectUrl} alt={attachment.name} loading="lazy" className="max-h-80 w-full rounded-lg object-contain" />}
          {kind === "audio" && <audio controls preload="metadata" src={objectUrl} className="w-full" />}
          {kind === "pdf" && <iframe title={`Pré-visualização de ${attachment.name}`} src={objectUrl} sandbox="" loading="lazy" className="h-[min(65vh,34rem)] w-full rounded-lg border bg-white" />}
          {kind === "download" && <p className="text-xs opacity-70">Formato sem pré-visualização. O conteúdo será descarregado como ficheiro, sem execução no chat.</p>}
          <button type="button" onClick={downloadPrepared} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-current/20 px-3 text-xs font-semibold hover:bg-black/5">
            <Download className="h-4 w-4" /> Descarregar cópia
          </button>
        </div>
      )}
      {error && <p role="alert" className="break-words text-xs text-red-600">{error}</p>}
      <p className="text-[11px] opacity-60">O conteúdo é descifrado apenas neste dispositivo. Formatos ativos, scripts e SVG não são executados nem pré-visualizados.</p>
    </section>
  );
};

export default ChatAttachment;
