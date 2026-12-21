/**
 * @file Hash-GlassBaseline.ts
 * @purpose Hash the quantized pixels of renderCard/renderVariants for fixed inputs, as a byte-level regression gate for the liquid-glass engine.
 * @inputs none. Optional env: GLASS_BASELINE_LABEL (free-text label stored in the output).
 * @output outputs/glass-baseline/<YYYY-MM-DD_HHMMSS>.json (path printed at the end).
 * @example node --experimental-strip-types scripts/simulator/Hash-GlassBaseline.ts
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderCard, type Card } from "../../server/src/render.ts";
import { renderVariants } from "../../server/src/content.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../server/src/bundle.ts";

const ROOT = resolve(import.meta.dirname, "..", "..");

/** Deterministic synthetic photograph: diagonal gradient plus stripes, 600×800 grayscale. */
function syntheticPhoto(): Buffer {
  const pixels = Buffer.alloc(SCREEN_WIDTH * SCREEN_HEIGHT);
  for (let row = 0; row < SCREEN_HEIGHT; row++) {
    for (let col = 0; col < SCREEN_WIDTH; col++) {
      const stripe = ((col + row) >> 4) % 2 === 0 ? 40 : 0;
      pixels[row * SCREEN_WIDTH + col] = (col * 255 / SCREEN_WIDTH + row * 60 / SCREEN_HEIGHT + stripe) & 255;
    }
  }
  return pixels;
}

const CARD_RECTS: Array<[string, number, number, number, number]> = [
  ["grid-3x6-cell", 16, 18, 182, 118],
  ["detail-sheet", 18, 22, 268, 156],
  ["reference-1x1", 40, 40, 136, 136],
  ["reference-2x2", 100, 200, 280, 280],
  ["reference-2x4", 0, 0, 280, 568],
  ["oblong-tall", 500, 300, 80, 400],
  ["oblong-wide", 24, 600, 552, 164],
  ["minimum-card", 300, 400, 8, 8],
  ["corner-1x1", 599, 799, 1, 1]
];

function card(left: number, top: number, width: number, height: number): Card {
  return {
    widgetId: 1, photoIndex: 0, flags: 0, left, top, width, height,
    validFrom: 0, validUntil: 0, title: "Agenda", lines: ["09:00 Reunião", "12:30 Almoço"], type: "agenda"
  };
}

function digest(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/** Hash the rendered pixels, or record the thrown message so edge-case behavior is part of the baseline. */
async function renderOrError(photo: Buffer, input: Card): Promise<string> {
  try {
    return digest((await renderCard(photo, input)).pixels);
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

async function main(): Promise<void> {
  const photo = syntheticPhoto();
  const cases: Record<string, string> = {};
  for (const [name, left, top, width, height] of CARD_RECTS) {
    cases[name] = await renderOrError(photo, card(left, top, width, height));
  }
  const variants = await renderVariants(photo, 0, {
    id: 7, page: "home", type: "agenda", title: "Hoje", lines: JSON.stringify(["08:00 Consulta"]),
    validFrom: 0, validUntil: 0, priority: false, anchor: null
  } as never, null);
  cases["variant-main"] = digest(variants[0].pixels);
  cases["variant-detail"] = digest(variants[1].pixels);

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15);
  const outputDir = join(ROOT, "outputs", "glass-baseline");
  mkdirSync(outputDir, { recursive: true });
  const outputPath = join(outputDir, `${stamp}.json`);
  writeFileSync(outputPath, JSON.stringify({
    label: process.env.GLASS_BASELINE_LABEL ?? "",
    generatedAt: new Date().toISOString(),
    cases
  }, null, 2));
  console.log(outputPath);
}

await main();
