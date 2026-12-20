/**
 * @file bundle.ts
 * @purpose Encode the versioned device wire protocol.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { z } from "zod";

export const SCREEN_WIDTH = 600;
export const SCREEN_HEIGHT = 800;
export const MAX_BUNDLE_BYTES = 16 * 1024 * 1024;
const uint32 = z.number().int().min(0).max(0xffffffff);
const interval = z.number().int().min(1).max(86400);
const pixels = z.instanceof(Buffer).refine(value => value.every(pixel => pixel % 17 === 0));
const widget = z.object({
  widgetId: uint32.min(1), photoIndex: z.number().int().min(0).max(7),
  flags: z.number().int().min(0).max(3), left: z.number().int().min(0).max(599),
  top: z.number().int().min(0).max(799), width: z.number().int().min(1).max(600),
  height: z.number().int().min(1).max(800), validFrom: uint32, validUntil: uint32, pixels
}).refine(item => item.left + item.width <= SCREEN_WIDTH && item.top + item.height <= SCREEN_HEIGHT &&
  item.width * item.height === item.pixels.length && (!item.validUntil || item.validUntil > item.validFrom));
const bundle = z.object({
  revision: uint32.min(1), photoSeconds: interval, widgetSeconds: interval, nextSyncSeconds: interval,
  photos: z.array(pixels.refine(value => value.length === SCREEN_WIDTH * SCREEN_HEIGHT)).min(1).max(8),
  widgets: z.array(widget).max(128)
}).refine(value => value.widgets.every(item => item.photoIndex < value.photos.length));

export type Bundle = z.infer<typeof bundle>;
export type Widget = z.infer<typeof widget>;

/** Calculate IEEE CRC32 of binary payload. Returns an unsigned checksum. */
export function crc32(payload: Buffer): number {
  let checksum = 0xffffffff;
  for (const octet of payload) {
    checksum = updateChecksum(checksum ^ octet);
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function updateChecksum(checksum: number): number {
  for (let bit = 0; bit < 8; bit++) {
    checksum = (checksum >>> 1) ^ ((checksum & 1) ? 0xedb88320 : 0);
  }
  return checksum;
}

function encodeWidget(item: Widget): Buffer {
  const header = Buffer.alloc(24);
  header.writeUInt32LE(item.widgetId, 0);
  header.writeUInt16LE(item.photoIndex, 4);
  header.writeUInt16LE(item.flags, 6);
  header.writeUInt16LE(item.left, 8);
  header.writeUInt16LE(item.top, 10);
  header.writeUInt16LE(item.width, 12);
  header.writeUInt16LE(item.height, 14);
  header.writeUInt32LE(item.validFrom, 16);
  header.writeUInt32LE(item.validUntil, 20);
  return Buffer.concat([header, item.pixels]);
}

/** Encode a validated bundle, throwing ZodError or RangeError for invalid or oversized input. */
export function encodeBundle(input: Bundle): Buffer {
  const value = bundle.parse(input);
  const length = 32 + value.photos.length * SCREEN_WIDTH * SCREEN_HEIGHT +
    value.widgets.reduce((sum, item) => sum + 24 + item.pixels.length, 0);
  if (length > MAX_BUNDLE_BYTES) throw new RangeError("Bundle exceeds 16 MiB");
  const payload = Buffer.concat([...value.photos, ...value.widgets.map(encodeWidget)]);
  const header = Buffer.alloc(32);
  header.write("K4P1");
  header.writeUInt32LE(value.revision, 4);
  header.writeUInt16LE(SCREEN_WIDTH, 8);
  header.writeUInt16LE(SCREEN_HEIGHT, 10);
  header.writeUInt32LE(value.photoSeconds, 12);
  header.writeUInt32LE(value.widgetSeconds, 16);
  header.writeUInt32LE(value.nextSyncSeconds, 20);
  header.writeUInt16LE(value.photos.length, 24);
  header.writeUInt16LE(value.widgets.length, 26);
  header.writeUInt32LE(crc32(payload), 28);
  return Buffer.concat([header,payload]);
}
