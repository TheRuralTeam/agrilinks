import { describe, expect, it } from "vitest";
import {
  getChatAttachmentPreviewKind,
  hasExpectedChatAttachmentSignature,
  isValidChatAttachmentPath,
  MAX_CHAT_ATTACHMENT_BYTES,
} from "./chatAttachmentSecurity";

describe("chat attachment security", () => {
  it("only enables previews for the explicit passive-format allowlist", () => {
    expect(getChatAttachmentPreviewKind("image/jpeg")).toBe("image");
    expect(getChatAttachmentPreviewKind("application/pdf")).toBe("pdf");
    expect(getChatAttachmentPreviewKind("audio/webm; codecs=opus")).toBe("audio");
    expect(getChatAttachmentPreviewKind("image/svg+xml")).toBe("download");
    expect(getChatAttachmentPreviewKind("text/html")).toBe("download");
    expect(getChatAttachmentPreviewKind("application/x-msdownload")).toBe("download");
  });

  it("checks signatures rather than trusting MIME metadata", () => {
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0xff, 0xd8, 0xff, 0]), "image")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), "image")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0x89,0x50,0x4e,0x47,0,0,0,0]), "image")).toBe(false);
    expect(hasExpectedChatAttachmentSignature(new TextEncoder().encode("%PDF-1.7"), "pdf")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new TextEncoder().encode("<html"), "pdf")).toBe(false);
    expect(hasExpectedChatAttachmentSignature(new TextEncoder().encode("<svg "), "image")).toBe(false);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0x52,0x49,0x46,0x46,0x04,0,0,0,0x57,0x41,0x56,0x45]), "audio")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0,0,0,0,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]), "audio")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0x1a,0x45,0xdf,0xa3,0x93,0x42,0x82,0x88]), "audio")).toBe(true);
    expect(hasExpectedChatAttachmentSignature(new Uint8Array([0x52,0x49,0x46,0x46,0x04,0,0,0,0x57,0x45,0x42,0x50]), "audio")).toBe(false);
    expect(hasExpectedChatAttachmentSignature(new TextEncoder().encode("MZ\x90\x00"), "download")).toBe(false);
  });

  it("accepts only the exact sender/conversation/UUID object path", () => {
    const sender = "a0000000-0000-4000-8000-000000000001";
    const conversation = "b0000000-0000-4000-8000-000000000001";
    const objectId = "c0000000-0000-4000-8000-000000000001";
    expect(isValidChatAttachmentPath(`${sender}/${conversation}/${objectId}`, sender, conversation)).toBe(true);
    expect(isValidChatAttachmentPath(`${sender}/${conversation}/../${objectId}`, sender, conversation)).toBe(false);
    expect(isValidChatAttachmentPath(`${sender}/${conversation}/not-a-uuid`, sender, conversation)).toBe(false);
    expect(isValidChatAttachmentPath(`${sender}/${conversation.toUpperCase()}/${objectId}`, sender, conversation)).toBe(false);
  });

  it("allows 10 MiB plaintext attachments while keeping a bounded encrypted object size", () => {
    expect(MAX_CHAT_ATTACHMENT_BYTES).toBe(10 * 1024 * 1024);
  });
});
