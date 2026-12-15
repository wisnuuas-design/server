import crypto from 'crypto';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

export type ImageFormat = 'jpeg' | 'png' | 'webp';

export function detectImageMagic(buffer: Buffer): ImageFormat | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function pixelsTo8x8Phash(
  rgba: Uint8Array,
  width: number,
  height: number
): string {
  const grid = new Array<number>(64).fill(0);
  const stepX = Math.max(1, width / 8);
  const stepY = Math.max(1, height / 8);

  let sum = 0;
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const startX = Math.floor(gx * stepX);
      const endX = Math.min(width, Math.max(startX + 1, Math.floor((gx + 1) * stepX)));
      const startY = Math.floor(gy * stepY);
      const endY = Math.min(height, Math.max(startY + 1, Math.floor((gy + 1) * stepY)));

      let blockTotal = 0;
      let count = 0;
      for (let y = startY; y < endY; y++) {
        for (let x = startX; x < endX; x++) {
          const idx = (y * width + x) * 4;
          const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
          blockTotal += lum;
          count += 1;
        }
      }
      const avg = count > 0 ? blockTotal / count : 0;
      grid[gy * 8 + gx] = avg;
      sum += avg;
    }
  }

  const mean = sum / 64;
  let hex = '';
  for (let nibble = 0; nibble < 16; nibble++) {
    let val = 0;
    for (let bit = 0; bit < 4; bit++) {
      const idx = nibble * 4 + bit;
      if (grid[idx] >= mean) {
        val |= 1 << (3 - bit);
      }
    }
    hex += val.toString(16);
  }
  return hex;
}

export function computePerceptualHash(buffer: Buffer, format: ImageFormat): string {
  try {
    if (format === 'jpeg') {
      const decoded = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
      if (decoded.width > 0 && decoded.height > 0) {
        return pixelsTo8x8Phash(decoded.data, decoded.width, decoded.height);
      }
    } else if (format === 'png') {
      const decoded = PNG.sync.read(buffer);
      if (decoded.width > 0 && decoded.height > 0) {
        return pixelsTo8x8Phash(decoded.data, decoded.width, decoded.height);
      }
    }
  } catch {
    // Fallback below if malformed compressed frame
  }

  // Deterministic 64-bit structural fallback for WebP or fallback frames
  const buckets = new Array<number>(64).fill(0);
  const startOffset = Math.min(buffer.length, 24);
  const usable = Math.max(1, buffer.length - startOffset);
  let total = 0;
  for (let i = 0; i < 64; i++) {
    const pos = startOffset + Math.floor((i * usable) / 64);
    const sample = buffer[Math.min(buffer.length - 1, pos)];
    buckets[i] = sample;
    total += sample;
  }
  const mean = total / 64;
  let hex = '';
  for (let nibble = 0; nibble < 16; nibble++) {
    let val = 0;
    for (let bit = 0; bit < 4; bit++) {
      if (buckets[nibble * 4 + bit] >= mean) {
        val |= 1 << (3 - bit);
      }
    }
    hex += val.toString(16);
  }
  return hex;
}

export function computePhashSimilarityPct(hashA: string | null, hashB: string | null): number {
  if (!hashA || !hashB || hashA.length !== 16 || hashB.length !== 16) return 0;
  let differingBits = 0;
  for (let i = 0; i < 16; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    differingBits +=
      ((xor >> 0) & 1) +
      ((xor >> 1) & 1) +
      ((xor >> 2) & 1) +
      ((xor >> 3) & 1);
  }
  return Math.round(((64 - differingBits) / 64) * 100);
}
