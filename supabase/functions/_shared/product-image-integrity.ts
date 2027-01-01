export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 12_000;
const MAX_IMAGE_PIXELS = 60_000_000;

export type ProductImageInspection =
  | {
      ok: true;
      path: string;
      format: "jpeg" | "png" | "webp";
      width: number;
      height: number;
      byte_length: number;
      sha256: string;
    }
  | {
      ok: false;
      path: string;
      code: string;
    };

const ascii = (bytes: Uint8Array, start: number, value: string) =>
  [...value].every((character, index) => bytes[start + index] === character.charCodeAt(0));

const u32be = (bytes: Uint8Array, offset: number) =>
  (((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]);

function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 3 < bytes.length) {
    while (offset < bytes.length && bytes[offset] !== 0xff) offset++;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= bytes.length) return null;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    if (sof.has(marker)) {
      if (segmentLength < 7) return null;
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += segmentLength;
  }
  return null;
}

function pngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || !signature.every((value, index) => bytes[index] === value)) return null;
  if (!ascii(bytes, 12, "IHDR") || u32be(bytes, 8) !== 13) return null;
  return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
}

function webpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 25 || !ascii(bytes, 0, "RIFF") || !ascii(bytes, 8, "WEBP")) return null;
  if (ascii(bytes, 12, "VP8X") && bytes.length >= 30) {
    const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
    const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
    return { width, height };
  }
  if (ascii(bytes, 12, "VP8L") && bytes[20] === 0x2f && bytes.length >= 25) {
    const b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
    const width = 1 + bytes[21] + ((b1 & 0x3f) << 8);
    const height = 1 + ((b1 >> 6) & 0x03) + (b2 << 2) + ((b3 & 0x0f) << 10);
    return { width, height };
  }
  if (ascii(bytes, 12, "VP8 ") && bytes.length >= 30 &&
      bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return {
      width: ((bytes[27] << 8) | bytes[26]) & 0x3fff,
      height: ((bytes[29] << 8) | bytes[28]) & 0x3fff,
    };
  }
  return null;
}

export async function inspectProductImage(
  path: string,
  bytes: Uint8Array,
): Promise<ProductImageInspection> {
  const fail = (code: string): ProductImageInspection => ({ ok: false, path, code });
  if (bytes.length === 0) return fail("EMPTY_FILE");
  if (bytes.length > MAX_PRODUCT_IMAGE_BYTES) return fail("FILE_TOO_LARGE");

  const extension = path.split(".").pop()?.toLowerCase();
  let format: "jpeg" | "png" | "webp";
  let dimensions: { width: number; height: number } | null;

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    format = "jpeg";
    dimensions = jpegDimensions(bytes);
  } else if (bytes[0] === 0x89 && ascii(bytes, 1, "PNG")) {
    format = "png";
    dimensions = pngDimensions(bytes);
  } else if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    format = "webp";
    dimensions = webpDimensions(bytes);
  } else {
    return fail("INVALID_IMAGE_SIGNATURE");
  }

  const expectedExtension = format === "jpeg" ? "jpg" : format;
  if (extension !== expectedExtension) return fail("FILE_EXTENSION_MISMATCH");
  if (!dimensions || !Number.isInteger(dimensions.width) || !Number.isInteger(dimensions.height) ||
      dimensions.width < 1 || dimensions.height < 1) return fail("INVALID_IMAGE_HEADER");
  if (dimensions.width > MAX_IMAGE_DIMENSION || dimensions.height > MAX_IMAGE_DIMENSION ||
      dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) return fail("IMAGE_DIMENSIONS_EXCEEDED");

  const digestInput = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(digestInput).set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", digestInput);
  const sha256 = Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0")).join("");

  return {
    ok: true,
    path,
    format,
    width: dimensions.width,
    height: dimensions.height,
    byte_length: bytes.length,
    sha256,
  };
}

export function markDuplicateProductImages(
  inspections: ProductImageInspection[],
): ProductImageInspection[] {
  const seen = new Set<string>();
  return inspections.map((inspection) => {
    if (!inspection.ok) return inspection;
    if (seen.has(inspection.sha256)) {
      return { ok: false, path: inspection.path, code: "DUPLICATE_IMAGE" };
    }
    seen.add(inspection.sha256);
    return inspection;
  });
}
