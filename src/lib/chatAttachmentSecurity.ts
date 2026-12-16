export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export type SafeChatPreviewKind = "image" | "pdf" | "audio" | "download";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getChatAttachmentPreviewKind(mime: string): SafeChatPreviewKind {
  const normalized = mime.toLowerCase().split(";")[0].trim();
  if (["image/jpeg", "image/png", "image/gif", "image/webp"].includes(normalized)) return "image";
  if (normalized === "application/pdf") return "pdf";
  if (["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/mp3", "audio/wav"].includes(normalized)) return "audio";
  return "download";
}

export function hasExpectedChatAttachmentSignature(bytes: Uint8Array, kind: SafeChatPreviewKind): boolean {
  if (kind === "image") {
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const header = String.fromCharCode(...bytes.slice(0, 12));
    const isGif = header.startsWith("GIF87a") || header.startsWith("GIF89a");
    const isWebp = header.startsWith("RIFF") && header.slice(8, 12) === "WEBP";
    return isJpeg || isPng || isGif || isWebp;
  }
  if (kind === "pdf") return String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  if (kind === "audio") {
    const header = String.fromCharCode(...bytes.slice(0, 4));
    const riffForm = String.fromCharCode(...bytes.slice(8, 12));
    const mp4Brand = String.fromCharCode(...bytes.slice(4, 8));
    return (header === "RIFF" && riffForm === "WAVE") || header === "OggS" || header === "fLaC" ||
      (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) ||
      (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) ||
      mp4Brand === "ftyp";
  }
  return false;
}

export function isValidChatAttachmentPath(path: string, senderId: string, conversationId: string): boolean {
  if (!UUID_PATTERN.test(senderId) || !UUID_PATTERN.test(conversationId)) return false;
  const segments = path.split("/");
  return segments.length === 3 &&
    segments[0] === senderId &&
    segments[1] === conversationId &&
    UUID_PATTERN.test(segments[2]);
}
