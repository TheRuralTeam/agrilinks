import { assertEquals } from "jsr:@std/assert@1";
import {
  inspectProductImage,
  markDuplicateProductImages,
  MAX_PRODUCT_IMAGE_BYTES,
} from "./product-image-integrity.ts";

const setAscii = (bytes: Uint8Array, offset: number, value: string) => {
  [...value].forEach((character, index) => { bytes[offset + index] = character.charCodeAt(0); });
};
const setU32 = (bytes: Uint8Array, offset: number, value: number) => {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
};

function png(width = 640, height = 480): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  setU32(bytes, 8, 13);
  setAscii(bytes, 12, "IHDR");
  setU32(bytes, 16, width);
  setU32(bytes, 20, height);
  return bytes;
}

function jpeg(width = 640, height = 480): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x01, 0x01, 0x11, 0x00,
  ]);
}

function webp(width = 640, height = 480): Uint8Array {
  const bytes = new Uint8Array(30);
  setAscii(bytes, 0, "RIFF");
  setAscii(bytes, 8, "WEBP");
  setAscii(bytes, 12, "VP8X");
  const w = width - 1, h = height - 1;
  bytes[24] = w & 0xff; bytes[25] = (w >> 8) & 0xff; bytes[26] = (w >> 16) & 0xff;
  bytes[27] = h & 0xff; bytes[28] = (h >> 8) & 0xff; bytes[29] = (h >> 16) & 0xff;
  return bytes;
}

Deno.test("accepts JPEG, PNG and WEBP headers with matching extensions", async () => {
  const results = await Promise.all([
    inspectProductImage("user/one.jpg", jpeg()),
    inspectProductImage("user/two.png", png()),
    inspectProductImage("user/three.webp", webp()),
  ]);
  assertEquals(results.map((item) => item.ok), [true, true, true]);
  assertEquals(results.map((item) => item.ok ? [item.width, item.height] : null), [
    [640, 480], [640, 480], [640, 480],
  ]);
});

Deno.test("rejects MIME spoofing and extension mismatch", async () => {
  assertEquals((await inspectProductImage("user/fake.png", new TextEncoder().encode("not an image"))).ok, false);
  const result = await inspectProductImage("user/wrong.webp", png());
  assertEquals(result.ok ? "unexpected" : result.code, "FILE_EXTENSION_MISMATCH");
});

Deno.test("rejects empty, oversized and malformed image headers", async () => {
  assertEquals((await inspectProductImage("user/empty.jpg", new Uint8Array())).ok, false);
  assertEquals((await inspectProductImage("user/large.png", new Uint8Array(MAX_PRODUCT_IMAGE_BYTES + 1))).ok, false);
  assertEquals((await inspectProductImage("user/bad.png", png(0, 480))).ok, false);
});

Deno.test("rejects excessive dimensions before image decoding", async () => {
  const result = await inspectProductImage("user/huge.png", png(12_001, 12_001));
  assertEquals(result.ok ? "unexpected" : result.code, "IMAGE_DIMENSIONS_EXCEEDED");
});

Deno.test("marks repeated image bytes as duplicates by SHA-256", async () => {
  const first = await inspectProductImage("user/one.png", png());
  const second = await inspectProductImage("user/two.png", png());
  const results = markDuplicateProductImages([first, second]);
  assertEquals(results.map((item) => item.ok), [true, false]);
  assertEquals(results[1].ok ? "unexpected" : results[1].code, "DUPLICATE_IMAGE");
});
