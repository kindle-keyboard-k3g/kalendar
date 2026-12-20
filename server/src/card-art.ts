/**
 * @file card-art.ts
 * @purpose Rasterize bounded Lucide icons, crisp hairline dividers, and licensed Inter typography.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { OverlayOptions } from "sharp";
import { DETAIL_FLAG, TEXT_INSET } from "./design.ts";
import type { Card } from "./render.ts";

const require = createRequire(import.meta.url);
const iconRoot = path.dirname(require.resolve("lucide-static/package.json"));
const fontsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/fonts");

const icons = {
  agenda: "alarm-clock",
  birthday: "cake",
  weather: "cloud-sun",
  week: "calendar-range",
  weekend: "calendar-days",
  notice: "bell",
  list: "list-check",
  agent: "message-square"
} as const;

type IconType = keyof typeof icons;
type Layer = OverlayOptions;

type MeasuredBlock = {
  input: Buffer;
  width: number;
  height: number;
};

type TextSpec = {
  value: string;
  size: number;
  weight: 400 | 600 | 700;
  maxWidth: number;
  maxHeight?: number;
  letterSpacing?: number;
  color?: string;
  align?: "left" | "centre" | "right";
};

function escapeMarkup(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;"
  }[character]!));
}

async function iconLayer(type: IconType, size: number, left: number, top: number, strokeWidth = 2.15): Promise<Layer> {
  const rawSvg = await readFile(path.join(iconRoot, "icons", icons[type] + ".svg"), "utf8");
  const styled = rawSvg
    .replaceAll("currentColor", "#111111")
    .replace(/stroke-width="[^"]*"/, `stroke-width="${strokeWidth}"`);
  const input = await sharp(Buffer.from(styled)).resize(size, size).png().toBuffer();
  return { input, left, top };
}

async function renderTextBlock(spec: TextSpec): Promise<MeasuredBlock> {
  const maxW = Math.max(16, Math.floor(spec.maxWidth));
  const maxH = spec.maxHeight ? Math.max(1, Math.floor(spec.maxHeight)) : undefined;
  if (!spec.value.trim()) {
    const blank = await sharp({
      create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
    }).png().toBuffer();
    return { input: blank, width: 1, height: 1 };
  }
  const weightName = spec.weight === 700 ? "Bold" : spec.weight === 600 ? "SemiBold" : "Regular";
  const color = spec.color ?? "#111111";
  const letterAttr = spec.letterSpacing ? ` letter_spacing="${spec.letterSpacing}"` : "";
  const markup = `<span foreground="${color}"${letterAttr}>${escapeMarkup(spec.value)}</span>`;
  const rendered = await sharp({
    text: {
      text: markup,
      font: `Inter ${weightName} ${spec.size}`,
      fontfile: path.join(fontsDir, `Inter-${spec.weight}.ttf`),
      rgba: true,
      dpi: 72,
      width: maxW,
      align: spec.align ?? "left"
    }
  }).png().toBuffer();
  const meta = await sharp(rendered).metadata();
  const naturalW = meta.width ?? maxW;
  const naturalH = meta.height ?? spec.size;
  if (naturalW > maxW || (maxH !== undefined && naturalH > maxH)) {
    const scale = Math.min(1, maxW / naturalW, maxH !== undefined ? maxH / naturalH : 1);
    const targetW = Math.max(1, Math.min(maxW, Math.floor(naturalW * scale)));
    const targetH = Math.max(1, Math.min(maxH ?? naturalH, Math.floor(naturalH * scale)));
    const resized = await sharp(rendered)
      .resize({ width: targetW, height: targetH, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    const resizedMeta = await sharp(resized).metadata();
    return {
      input: resized,
      width: resizedMeta.width ?? targetW,
      height: resizedMeta.height ?? targetH
    };
  }
  return { input: rendered, width: naturalW, height: naturalH };
}

function dividerLayer(width: number, y: number, padX: number): Layer {
  const yCenter = Math.round(y);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="3">
    <line x1="${padX}" y1="1.5" x2="${width - padX}" y2="1.5" stroke="#666666" stroke-width="1"/>
  </svg>`;
  return { input: Buffer.from(svg), left: 0, top: Math.max(0, yCenter - 1) };
}

function isUppercaseHeader(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed === trimmed.toUpperCase() && /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(trimmed);
}

async function renderWeather(card: Card): Promise<Layer[]> {
  const iconSize = Math.max(36, Math.round(Math.min(card.width, card.height) * 0.36));
  const tempSize = Math.max(36, Math.round(card.height * 0.38));
  const titleValue = card.title.trim();
  const temp = titleValue
    ? await renderTextBlock({
      value: titleValue,
      size: tempSize,
      weight: 700,
      maxWidth: Math.max(16, card.width - 20),
      maxHeight: Math.round(card.height * 0.45),
      color: "#000000",
      align: "centre"
    })
    : null;
  const gap = 6;
  const totalHeight = iconSize + (temp ? gap + temp.height : 0);
  const startTop = Math.max(10, Math.round((card.height - totalHeight) / 2));
  const iconLeft = Math.round((card.width - iconSize) / 2);
  const layers: Layer[] = [await iconLayer("weather", iconSize, iconLeft, startTop, 2.2)];
  if (temp) {
    const tempLeft = Math.max(10, Math.round((card.width - temp.width) / 2));
    layers.push({ input: temp.input, left: tempLeft, top: startTop + iconSize + gap });
  }
  return layers;
}

async function renderAgenda(card: Card): Promise<Layer[]> {
  const padX = Math.max(TEXT_INSET, Math.round(card.width * 0.07));
  const iconSize = Math.round(card.height * 0.37);
  const iconGap = Math.max(12, Math.round(card.width * 0.045));
  const textLeft = padX + iconSize + iconGap;
  const textMaxWidth = Math.max(16, card.width - textLeft - padX);
  const timeSize = Math.round(card.height * 0.36);
  const subjectSize = Math.round(card.height * 0.22);

  const timeValue = card.title.trim();
  const timeBlock = timeValue
    ? await renderTextBlock({
      value: timeValue,
      size: timeSize,
      weight: 700,
      maxWidth: textMaxWidth,
      maxHeight: Math.round(card.height * 0.46),
      color: "#000000"
    })
    : null;
  const subjectValue = card.lines.map(line => line.trim()).find(Boolean) ?? "";
  const subjectBlock = subjectValue
    ? await renderTextBlock({
      value: subjectValue,
      size: subjectSize,
      weight: 700,
      maxWidth: textMaxWidth,
      maxHeight: Math.round(card.height * 0.34),
      color: "#111111"
    })
    : null;

  const lineGap = Math.max(2, Math.round(card.height * 0.015));
  const stackHeight =
    (timeBlock ? timeBlock.height : 0) +
    (timeBlock && subjectBlock ? lineGap : 0) +
    (subjectBlock ? subjectBlock.height : 0);
  const textTop = Math.max(12, Math.round((card.height - stackHeight) / 2));
  const iconTop = Math.round((card.height - iconSize) / 2);

  const layers: Layer[] = [await iconLayer("agenda", iconSize, padX, iconTop, 2.25)];
  let cursorY = textTop;
  if (timeBlock) {
    layers.push({ input: timeBlock.input, left: textLeft, top: cursorY });
    cursorY += timeBlock.height + lineGap;
  }
  if (subjectBlock) {
    layers.push({ input: subjectBlock.input, left: textLeft, top: cursorY });
  }
  return layers;
}

async function renderBirthday(card: Card): Promise<Layer[]> {
  const cleanLines = card.lines.map(line => line.trim()).filter(Boolean);
  const headerValue = card.title.trim().toUpperCase();
  const isBanner = card.width >= card.height * 1.8;
  if (isBanner) {
    const padX = Math.max(22, Math.round(card.width * 0.055));
    const iconSize = Math.round(card.height * 0.44);
    const textLeft = padX + iconSize + 18;
    const textMaxWidth = Math.max(16, card.width - textLeft - padX);
    const header = headerValue
      ? await renderTextBlock({
        value: headerValue,
        size: Math.max(15, Math.round(card.height * 0.16)),
        weight: 700,
        maxWidth: textMaxWidth,
        maxHeight: Math.max(20, Math.round(card.height * 0.34)),
        letterSpacing: 2200,
        color: "#111111"
      })
      : null;
    const bodyValue = cleanLines.join(" ");
    const body = bodyValue
      ? await renderTextBlock({
        value: bodyValue,
        size: Math.max(22, Math.round(card.height * 0.27)),
        weight: 700,
        maxWidth: textMaxWidth,
        maxHeight: Math.round(card.height * 0.46),
        color: "#000000"
      })
      : null;
    const gap = 6;
    const stackH =
      (header ? header.height : 0) +
      (header && body ? gap : 0) +
      (body ? body.height : 0);
    const topY = Math.max(8, Math.round((card.height - stackH) / 2));
    const layers: Layer[] = [
      await iconLayer("birthday", iconSize, padX, Math.round((card.height - iconSize) / 2), 2.15)
    ];
    let cursorY = topY;
    if (header) {
      layers.push({ input: header.input, left: textLeft, top: cursorY });
      cursorY += header.height + gap;
    }
    if (body) {
      layers.push({ input: body.input, left: textLeft, top: cursorY });
    }
    return layers;
  }

  const padX = Math.max(20, Math.round(card.width * 0.088));
  const padY = Math.max(20, Math.round(card.height * 0.095));
  const iconSize = Math.max(34, Math.round(Math.min(card.width, card.height) * 0.17));
  const header = headerValue
    ? await renderTextBlock({
      value: headerValue,
      size: Math.max(18, Math.round(card.width * 0.088)),
      weight: 700,
      maxWidth: Math.max(16, card.width - padX * 2 - iconSize - 12),
      maxHeight: iconSize + 10,
      letterSpacing: 2200,
      color: "#111111"
    })
    : null;
  const bodyValue = cleanLines.join("\n");
  const bodySize = Math.max(28, Math.round(card.width * 0.145));
  const availableBodyH = Math.max(24, card.height - (padY + iconSize + 14 + padY));
  const body = bodyValue
    ? await renderTextBlock({
      value: bodyValue,
      size: bodySize,
      weight: 700,
      maxWidth: Math.max(16, card.width - 2 * padX),
      maxHeight: availableBodyH,
      color: "#000000"
    })
    : null;

  const layers: Layer[] = [await iconLayer("birthday", iconSize, padX, padY, 2.15)];
  if (header) {
    const headerTop = padY + Math.max(0, Math.round((iconSize - header.height) / 2));
    layers.push({ input: header.input, left: padX + iconSize + 12, top: headerTop });
  }
  if (body) {
    const bodyRoom = card.height - (padY + iconSize) - padY;
    const bodyTop = padY + iconSize + Math.max(12, Math.round((bodyRoom - body.height) * 0.48));
    layers.push({ input: body.input, left: padX, top: bodyTop });
  }
  return layers;
}

function groupAgendaLines(lines: string[]): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isUppercaseHeader(line) && current.length > 0) {
      groups.push(current);
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function expandAgendaGroup(group: string[], splitInlineTime: boolean): string[] {
  if (!splitInlineTime) return group;
  const expanded: string[] = [];
  for (const item of group) {
    const match = item.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
    if (match) {
      expanded.push(match[1], match[2]);
    } else {
      expanded.push(item);
    }
  }
  return expanded;
}

async function renderAgendaColumn(card: Card, type: "weekend" | "week"): Promise<Layer[]> {
  const padX = Math.max(TEXT_INSET, 20);
  const padY = 22;
  const iconSize = 36;
  const contentWidth = card.width - 2 * padX;
  const layers: Layer[] = [await iconLayer(type, iconSize, padX, padY, 2.2)];

  const headingSize = Math.min(23, Math.max(19, Math.round(card.width * 0.105)));
  const headingValue = card.title.trim();
  let cursorY = padY + iconSize + 12;
  if (headingValue) {
    const heading = await renderTextBlock({
      value: headingValue,
      size: headingSize,
      weight: 700,
      maxWidth: contentWidth,
      maxHeight: 54,
      color: "#000000"
    });
    layers.push({ input: heading.input, left: padX, top: cursorY });
    cursorY += heading.height + 16;
  }

  const rawGroups = groupAgendaLines(card.lines);
  const splitInlineTime = rawGroups.length <= 3 && card.height >= 320;
  const groups = rawGroups.map(group => expandAgendaGroup(group, splitInlineTime));
  const bottomLimit = card.height - 20;
  const daySize = 15;
  const timeSize = Math.min(38, Math.max(28, Math.round(card.width * 0.175)));
  const eventSize = Math.min(18, Math.max(15, Math.round(card.width * 0.082)));

  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    const group = groups[groupIndex];
    const groupLayers: Array<{ block: MeasuredBlock; offsetY: number }> = [];
    let groupHeight = 0;

    for (let itemIndex = 0; itemIndex < group.length; itemIndex++) {
      const value = group[itemIndex];
      const isDay = isUppercaseHeader(value);
      const isTime = /^\d{1,2}:\d{2}$/.test(value);
      const block = await renderTextBlock({
        value,
        size: isDay ? daySize : isTime ? timeSize : eventSize,
        weight: isDay || isTime ? 700 : 600,
        maxWidth: contentWidth,
        maxHeight: isDay ? 22 : isTime ? 48 : 54,
        letterSpacing: isDay ? 1900 : undefined,
        color: isTime ? "#000000" : "#111111"
      });
      if (itemIndex > 0) groupHeight += isTime ? 6 : 5;
      groupLayers.push({ block, offsetY: groupHeight });
      groupHeight += block.height;
    }

    const dividerSpace = 16;
    const needed = dividerSpace + groupHeight;
    if (cursorY + needed > bottomLimit) break;

    layers.push(dividerLayer(card.width, cursorY, padX));
    cursorY += dividerSpace;
    for (const item of groupLayers) {
      layers.push({ input: item.block.input, left: padX, top: cursorY + item.offsetY });
    }
    cursorY += groupHeight + 18;
  }

  return layers;
}

async function renderStructuredCard(card: Card, type: IconType): Promise<Layer[]> {
  const padX = Math.max(TEXT_INSET, 20);
  const padY = Math.max(TEXT_INSET, 20);
  const isWide = card.width >= card.height * 2;
  const iconSize = isWide ? 34 : 30;
  const contentWidth = card.width - 2 * padX;
  const layers: Layer[] = [await iconLayer(type, iconSize, padX, padY, 2.15)];

  const titleLeft = padX + iconSize + 12;
  const titleValue = card.title.trim();
  const titleBlock = titleValue
    ? await renderTextBlock({
      value: titleValue,
      size: isWide ? 24 : 21,
      weight: 700,
      maxWidth: Math.max(16, card.width - titleLeft - padX),
      maxHeight: 54,
      color: "#000000"
    })
    : null;
  const titleTop = titleBlock ? padY + Math.max(0, Math.round((iconSize - titleBlock.height) / 2)) : padY;
  if (titleBlock) {
    layers.push({ input: titleBlock.input, left: titleLeft, top: titleTop });
  }

  let cursorY = Math.max(padY + iconSize, titleTop + (titleBlock?.height ?? 0)) + 12;
  const bottomLimit = card.height - padY;
  const cleanLines = card.lines.map(line => line.trim()).filter(Boolean);
  if (cleanLines.length > 0 && cursorY + 28 <= bottomLimit) {
    layers.push(dividerLayer(card.width, cursorY, padX));
    cursorY += 12;
    for (const value of cleanLines) {
      const uppercase = isUppercaseHeader(value);
      const block = await renderTextBlock({
        value,
        size: uppercase ? 14 : 18,
        weight: uppercase ? 700 : 600,
        maxWidth: contentWidth,
        maxHeight: 52,
        letterSpacing: uppercase ? 1600 : undefined,
        color: "#111111"
      });
      if (cursorY + block.height > bottomLimit) break;
      layers.push({ input: block.input, left: padX, top: cursorY });
      cursorY += block.height + (uppercase ? 4 : 8);
    }
  }
  return layers;
}

async function renderDetailSheet(card: Card, type: IconType): Promise<Layer[]> {
  const padX = 22;
  const padY = 18;
  const iconSize = 26;
  const contentWidth = card.width - 2 * padX;
  const layers: Layer[] = [await iconLayer(type, iconSize, padX, padY, 2.15)];

  const titleLeft = padX + iconSize + 10;
  const titleValue = card.title.trim();
  const title = titleValue
    ? await renderTextBlock({
      value: titleValue,
      size: 22,
      weight: 700,
      maxWidth: Math.max(16, card.width - titleLeft - padX),
      maxHeight: 46,
      color: "#000000"
    })
    : null;
  const titleTop = title ? padY + Math.max(0, Math.round((iconSize - title.height) / 2)) : padY;
  if (title) {
    layers.push({ input: title.input, left: titleLeft, top: titleTop });
  }

  let cursorY = Math.max(padY + iconSize, titleTop + (title?.height ?? 0)) + 12;
  layers.push(dividerLayer(card.width, cursorY, padX));
  cursorY += 12;

  const footer = await renderTextBlock({
    value: "← Voltar  ·  ↑↓ Trocar",
    size: 13,
    weight: 600,
    maxWidth: contentWidth,
    maxHeight: 24,
    color: "#333333"
  });
  const footerTop = card.height - padY - footer.height;
  const bodyLimit = footerTop - 12;

  const groups = groupAgendaLines(card.lines);
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    const group = groups[groupIndex];
    if (groupIndex > 0) cursorY += 8;
    for (const value of group) {
      const uppercase = isUppercaseHeader(value);
      const isTime = /^\d{1,2}:\d{2}$/.test(value);
      const block = await renderTextBlock({
        value,
        size: uppercase ? 14 : isTime ? 24 : 18,
        weight: uppercase || isTime ? 700 : 400,
        maxWidth: contentWidth,
        maxHeight: 58,
        letterSpacing: uppercase ? 1600 : undefined,
        color: isTime ? "#000000" : "#111111"
      });
      if (cursorY + block.height > bodyLimit) break;
      layers.push({ input: block.input, left: padX, top: cursorY });
      cursorY += block.height + (uppercase || isTime ? 4 : 7);
    }
  }

  layers.push({ input: footer.input, left: padX, top: footerTop });
  return layers;
}

/** Produce visual overlays scoped inside the card. The renderer owns the backdrop and mask. */
export async function cardArt(card: Card): Promise<Layer[]> {
  const isDetail = (card.flags & DETAIL_FLAG) !== 0;
  const type = card.type && card.type in icons ? card.type as IconType : "notice";
  if (isDetail) return renderDetailSheet(card, type);
  if (type === "weather" && card.width <= 180) return renderWeather(card);
  if (type === "agenda" && card.width >= 240) return renderAgenda(card);
  if (type === "birthday") return renderBirthday(card);
  if (type === "weekend" || type === "week") return renderAgendaColumn(card, type);
  return renderStructuredCard(card, type);
}

