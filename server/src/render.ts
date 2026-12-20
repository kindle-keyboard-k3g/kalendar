/**
 * @file render.ts
 * @purpose Composite photographs and frosted-glass information cards in sixteen grayscale levels.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import sharp from "sharp";
import { SCREEN_WIDTH, SCREEN_HEIGHT } from "./bundle.ts";
import type { Widget } from "./bundle.ts";
import { cardRadius, CARD_INSET, BLUR_RADIUS } from "./design.ts";
import { cardArt } from "./card-art.ts";

export type Card = Omit<Widget, "pixels"> & { title: string; lines: string[]; type?: string };

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
] as const;

export function quantize(image: Buffer): Buffer {
  return Buffer.from(image.map(pixel => Math.round(pixel / 17) * 17));
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, value));
}

/** Apply ordered Bayer 4×4 dithering to 16 grayscale levels without directional banding. */
export function ditherBayer4x4(image: Buffer, width: number, height: number, mask?: Buffer): Buffer {
  const output = Buffer.from(image);
  for (let row = 0; row < height; row++) {
    const bayerRow = BAYER_4X4[row & 3];
    for (let col = 0; col < width; col++) {
      const index = row * width + col;
      if (mask && mask[index] < 128) continue;
      const threshold = (bayerRow[col & 3] + 0.5) / 16 - 0.5;
      const dithered = clampByte(output[index] + threshold * 17);
      output[index] = Math.round(dithered / 17) * 17;
    }
  }
  return output;
}

/** Decode a bounded image and return 600×800 quantized grayscale pixels with subtle Bayer 4×4 dithering. */
export async function renderPhoto(source: string | Buffer): Promise<Buffer> {
  const image = await sharp(source, { limitInputPixels: 40_000_000 }).rotate()
    .resize(SCREEN_WIDTH, SCREEN_HEIGHT, { fit: "cover" }).greyscale().removeAlpha().raw().toBuffer();
  return ditherBayer4x4(image, SCREEN_WIDTH, SCREEN_HEIGHT);
}

function cropPhotograph(photo: Buffer, card: Card): Buffer {
  const lines = Array.from({ length: card.height }, (_, index) => {
    const start = (card.top + index) * SCREEN_WIDTH + card.left;
    return photo.subarray(start, start + card.width);
  });
  return Buffer.concat(lines);
}

function glassGeometry(width: number, height: number) {
  const inset = Math.min(CARD_INSET, Math.floor(Math.min(width, height) / 4));
  const innerWidth = Math.max(1, width - 2 * inset);
  const innerHeight = Math.max(1, height - 2 * inset);
  const outerRadius = cardRadius(width, height);
  const innerRadius = Math.max(2, outerRadius - Math.max(1, inset - 2));
  return { inset, innerWidth, innerHeight, outerRadius, innerRadius };
}

function glassMaskSvg(width: number, height: number): Buffer {
  const { inset, innerWidth, innerHeight, innerRadius } = glassGeometry(width, height);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="${inset}" y="${inset}" width="${innerWidth}" height="${innerHeight}" rx="${innerRadius}" fill="#ffffff"/>
  </svg>`);
}

function milkGradientSvg(width: number, height: number): Buffer {
  const { inset, innerWidth, innerHeight, innerRadius } = glassGeometry(width, height);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="milk" x1="0%" y1="0%" x2="72%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.74"/>
        <stop offset="48%" stop-color="#f0f0f0" stop-opacity="0.58"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0.70"/>
      </linearGradient>
    </defs>
    <rect x="${inset}" y="${inset}" width="${innerWidth}" height="${innerHeight}" rx="${innerRadius}" fill="url(#milk)"/>
  </svg>`);
}

function glassRimSvg(width: number, height: number): Buffer {
  const { inset, innerWidth, innerHeight, innerRadius } = glassGeometry(width, height);
  const hairlineX = inset - 0.5;
  const hairlineY = inset - 0.5;
  const hairlineW = innerWidth + 1;
  const hairlineH = innerHeight + 1;
  const hairlineR = innerRadius + 0.5;
  const rimX = inset + 0.75;
  const rimY = inset + 0.75;
  const rimW = Math.max(1, innerWidth - 1.5);
  const rimH = Math.max(1, innerHeight - 1.5);
  const rimR = Math.max(1, innerRadius - 0.75);
  const shadowInset = Math.max(1, inset - 1);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="rim" x1="0%" y1="0%" x2="72%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.98"/>
        <stop offset="46%" stop-color="#ebebeb" stop-opacity="0.58"/>
        <stop offset="100%" stop-color="#d4d4d4" stop-opacity="0.84"/>
      </linearGradient>
      <clipPath id="safe">
        <rect x="${shadowInset}" y="${shadowInset}" width="${width - 2 * shadowInset}" height="${height - 2 * shadowInset}" rx="${innerRadius + 1}"/>
      </clipPath>
    </defs>
    <g clip-path="url(#safe)">
      <rect x="${inset}" y="${inset + 1.25}" width="${innerWidth}" height="${innerHeight}" rx="${innerRadius}" fill="none" stroke="rgba(40,40,40,0.28)" stroke-width="1.35"/>
    </g>
    <rect x="${hairlineX}" y="${hairlineY}" width="${hairlineW}" height="${hairlineH}" rx="${hairlineR}" fill="none" stroke="rgba(75,75,75,0.44)" stroke-width="1"/>
    <rect x="${rimX}" y="${rimY}" width="${rimW}" height="${rimH}" rx="${rimR}" fill="none" stroke="url(#rim)" stroke-width="1.5"/>
  </svg>`);
}

async function frostedBackdrop(crop: Buffer, card: Card): Promise<Buffer> {
  const options = { raw: { width: card.width, height: card.height, channels: 1 as const } };
  const maskSvg = glassMaskSvg(card.width, card.height);
  const milkSvg = milkGradientSvg(card.width, card.height);
  const rimSvg = glassRimSvg(card.width, card.height);

  const maskRaw = await sharp(maskSvg).greyscale().raw().toBuffer();
  const blurred = await sharp(crop, options).blur(BLUR_RADIUS).ensureAlpha().png().toBuffer();
  const maskedBlur = await sharp(blurred).composite([{ input: maskSvg, blend: "dest-in" }]).png().toBuffer();

  const ditherSource = await sharp(crop, options)
    .toColourspace("srgb")
    .composite([{ input: maskedBlur }, { input: milkSvg }])
    .greyscale()
    .removeAlpha()
    .raw()
    .toBuffer();

  const ditheredGlass = ditherBayer4x4(ditherSource, card.width, card.height, maskRaw);
  return sharp(ditheredGlass, options)
    .toColourspace("srgb")
    .composite([{ input: rimSvg }])
    .png()
    .toBuffer();
}

/** Return an opaque quantized region for a card composited on its own photograph. */
export async function renderCard(photo: Buffer, card: Card): Promise<Widget> {
  if (photo.length !== SCREEN_WIDTH * SCREEN_HEIGHT || card.width <= 0 || card.height <= 0 ||
    card.left < 0 || card.top < 0 || card.left + card.width > SCREEN_WIDTH || card.top + card.height > SCREEN_HEIGHT) {
    throw new RangeError("Invalid card bounds");
  }
  const crop = cropPhotograph(photo, card);
  const backdrop = await frostedBackdrop(crop, card);
  const layers = await cardArt(card);
  const pixels = await sharp(backdrop).composite(layers).greyscale().removeAlpha().raw().toBuffer();
  const { title, lines, type, ...geometry } = card;
  return { ...geometry, pixels: quantize(pixels) };
}

/** Render a 600×800 16-level quantized preview PNG combining a photograph and ordered cards. */
export async function renderCardPreview(photoBuffer: Buffer, cards: Card[]): Promise<Buffer> {
  const base = photoBuffer.length === SCREEN_WIDTH * SCREEN_HEIGHT
    ? quantize(photoBuffer)
    : await renderPhoto(photoBuffer);
  const canvas = Buffer.from(base);
  for (const card of cards) {
    const widget = await renderCard(canvas, card);
    for (let row = 0; row < widget.height; row++) {
      const srcStart = row * widget.width;
      const dstStart = (widget.top + row) * SCREEN_WIDTH + widget.left;
      widget.pixels.copy(canvas, dstStart, srcStart, srcStart + widget.width);
    }
  }
  return sharp(canvas, { raw: { width: SCREEN_WIDTH, height: SCREEN_HEIGHT, channels: 1 } }).png().toBuffer();
}
