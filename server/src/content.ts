/**
 * @file content.ts
 * @purpose Define and render declarative widgets with photo-safe anchor placement.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { z } from "zod";
import { renderCard } from "./render.ts";
import { encodeBundle, SCREEN_HEIGHT, SCREEN_WIDTH } from "./bundle.ts";
import { DETAIL_MAX_HEIGHT, DETAIL_MAX_WIDTH } from "./design.ts";
import { calculateSync, signalSchema } from "./policy.ts";
import { defaultWidgetRegistry } from "./widgets/registry.ts";
import type { ContentWidget, Device, Photo } from "./generated/client.ts";

const epoch = z.number().int().min(0).max(2147483647);
export const cardAnchor = z.enum(["auto", "top-left", "top-right", "bottom-left", "bottom-right"]);
export type CardAnchor = z.infer<typeof cardAnchor>;

export const contentType = z.enum(["agenda", "birthday", "weather", "week", "weekend", "notice", "list", "agent"]);
export const contentInput = z.object({
  page: z.string().trim().min(1).max(48).default("home"),
  type: contentType,
  title: z.string().trim().min(1).max(50),
  lines: z.array(z.string().trim().max(100)).max(12).transform(items => items.filter(Boolean)),
  priority: z.boolean().default(false),
  validFrom: epoch.default(0),
  validUntil: epoch.default(0),
  anchor: cardAnchor.optional()
}).refine(item => !item.validUntil || item.validUntil > item.validFrom);
export type ContentInput = z.infer<typeof contentInput>;

export const gridConfigSchema = z.object({
  cols: z.number().int().min(2).max(6).default(3),
  rows: z.number().int().min(2).max(8).default(6),
  gap: z.number().int().min(4).max(24).default(10)
});
export type GridConfig = z.infer<typeof gridConfigSchema>;
export const DEFAULT_GRID: GridConfig = { cols: 3, rows: 6, gap: 10 };

export const defaultSpans: Record<z.infer<typeof contentType>, { readonly colSpan: number; readonly rowSpan: number }> = {
  agenda: defaultWidgetRegistry.get("agenda").defaultSpan,
  birthday: defaultWidgetRegistry.get("birthday").defaultSpan,
  weather: defaultWidgetRegistry.get("weather").defaultSpan,
  week: defaultWidgetRegistry.get("week").defaultSpan,
  weekend: defaultWidgetRegistry.get("weekend").defaultSpan,
  notice: defaultWidgetRegistry.get("notice").defaultSpan,
  list: defaultWidgetRegistry.get("list").defaultSpan,
  agent: defaultWidgetRegistry.get("agent").defaultSpan
};

export function resolveGridCellGeometry(
  grid: GridConfig,
  span: { colSpan: number; rowSpan: number },
  position?: { col?: number | null; row?: number | null },
  anchor: Exclude<CardAnchor, "auto"> = "top-left"
) {
  const cols = Math.max(2, Math.min(6, Math.round(grid.cols)));
  const rows = Math.max(2, Math.min(8, Math.round(grid.rows)));
  const gap = Math.max(4, Math.min(24, Math.round(grid.gap)));
  const marginX = 16;
  const marginTop = 18;
  const marginBottom = 20;
  const cellW = Math.floor((SCREEN_WIDTH - marginX * 2 - gap * (cols - 1)) / cols);
  const cellH = Math.floor((SCREEN_HEIGHT - marginTop - marginBottom - gap * (rows - 1)) / rows);
  const colSpan = Math.max(1, Math.min(cols, Math.round(span.colSpan)));
  const rowSpan = Math.max(1, Math.min(rows, Math.round(span.rowSpan)));
  const defaultCol = anchor.endsWith("right") ? cols - colSpan : 0;
  const defaultRow = anchor.startsWith("bottom") ? rows - rowSpan : 0;
  const col = Math.max(0, Math.min(cols - colSpan, position?.col ?? defaultCol));
  const row = Math.max(0, Math.min(rows - rowSpan, position?.row ?? defaultRow));
  const width = colSpan * cellW + (colSpan - 1) * gap;
  const height = rowSpan * cellH + (rowSpan - 1) * gap;
  const left = marginX + col * (cellW + gap);
  const top = marginTop + row * (cellH + gap);
  return {
    left: Math.max(0, Math.min(SCREEN_WIDTH - width, left)),
    top: Math.max(0, Math.min(SCREEN_HEIGHT - height, top)),
    width,
    height
  };
}

type WidgetWithAnchor = Omit<ContentWidget, "source" | "colSpan" | "rowSpan" | "col" | "row"> & {
  anchor?: string | null;
  colSpan?: number | null;
  rowSpan?: number | null;
  col?: number | null;
  row?: number | null;
};
type PhotoWithAnchor = Photo & { anchor?: string | null };
type DeviceSnapshot = Device & {
  widgets: WidgetWithAnchor[];
  photos: PhotoWithAnchor[];
  gridCols?: number | null;
  gridRows?: number | null;
  gridGap?: number | null;
};

function parseAnchor(value?: string | null): CardAnchor {
  const parsed = cardAnchor.safeParse(value);
  return parsed.success ? parsed.data : "auto";
}

function resolveAnchor(widgetAnchor?: string | null, photoAnchor?: string | null): Exclude<CardAnchor, "auto"> {
  const widget = parseAnchor(widgetAnchor);
  if (widget !== "auto") return widget;
  const photo = parseAnchor(photoAnchor);
  return photo === "auto" ? "top-left" : photo;
}

export function resolveCardGeometry(
  type: z.infer<typeof contentType>,
  widgetAnchor?: string | null,
  photoAnchor?: string | null,
  grid: GridConfig = DEFAULT_GRID,
  spanOverride?: { colSpan?: number | null; rowSpan?: number | null },
  position?: { col?: number | null; row?: number | null }
) {
  const parsedType = contentType.parse(type);
  const baseSpan = defaultSpans[parsedType];
  const anchor = resolveAnchor(widgetAnchor, photoAnchor);
  return resolveGridCellGeometry(
    grid,
    {
      colSpan: spanOverride?.colSpan ?? baseSpan.colSpan,
      rowSpan: spanOverride?.rowSpan ?? baseSpan.rowSpan
    },
    position,
    anchor
  );
}

export function resolveDetailGeometry(
  lines: string[],
  widgetAnchor?: string | null,
  photoAnchor?: string | null
) {
  const maxLineLen = lines.reduce((longest, line) => Math.max(longest, line.length), 0);
  const width = Math.min(DETAIL_MAX_WIDTH, maxLineLen > 28 ? 344 : 268);
  const height = Math.min(DETAIL_MAX_HEIGHT, Math.max(156, 124 + lines.length * 32));
  const anchor = resolveAnchor(widgetAnchor, photoAnchor);
  const marginX = 18;
  const marginTop = 22;
  const marginBottom = 24;
  const rawLeft = anchor.endsWith("right") ? SCREEN_WIDTH - width - marginX : marginX;
  const rawTop = anchor.startsWith("bottom") ? SCREEN_HEIGHT - height - marginBottom : marginTop;
  return {
    left: Math.max(0, Math.min(SCREEN_WIDTH - width, rawLeft)),
    top: Math.max(0, Math.min(SCREEN_HEIGHT - height, rawTop)),
    width,
    height
  };
}

export async function renderVariants(
  photo: Buffer,
  photoIndex: number,
  content: WidgetWithAnchor,
  photoAnchor?: string | null
) {
  const lines = z.array(z.string()).parse(JSON.parse(content.lines));
  const attributes = {
    widgetId: content.id,
    photoIndex,
    title: content.title,
    lines,
    validFrom: content.validFrom,
    validUntil: content.validUntil,
    type: content.type
  };
  const flags = content.priority ? 2 : 0;
  const mainGeometry = resolveCardGeometry(contentType.parse(content.type), content.anchor, photoAnchor);
  const detailGeom = resolveDetailGeometry(lines, content.anchor, photoAnchor);
  return Promise.all([
    renderCard(photo, { ...attributes, ...mainGeometry, flags }),
    renderCard(photo, { ...attributes, ...detailGeom, flags: flags | 1 })
  ]);
}

/** Render a new revision from an isolated, persisted snapshot. Throws for invalid data or wire limits. */
export async function renderSnapshot(snapshot: DeviceSnapshot, revision: number): Promise<Buffer> {
  const photos = snapshot.photos.length
    ? snapshot.photos.map(photo => ({ pixels: Buffer.from(photo.pixels), anchor: photo.anchor ?? "top-left" }))
    : [{ pixels: Buffer.alloc(480000, 238), anchor: "top-left" }];
  const current = Math.floor(Date.now() / 1000);
  const widgets = snapshot.widgets.filter(
    content => content.page === snapshot.currentPage && (!content.validUntil || content.validUntil > current)
  );
  if (widgets.length > Math.floor(128 / (photos.length * 2))) {
    throw new RangeError("Too many active widget variants");
  }
  const rendered = await Promise.all(
    photos.flatMap((photo, photoIndex) =>
      widgets.map(content => renderVariants(photo.pixels, photoIndex, content, photo.anchor))
    )
  );
  const nextSyncSeconds = calculateSync({ ...snapshot, signal: signalSchema.parse(snapshot.signal) });
  return encodeBundle({
    revision,
    photoSeconds: snapshot.photoSeconds,
    widgetSeconds: snapshot.widgetSeconds,
    nextSyncSeconds,
    photos: photos.map(photo => photo.pixels),
    widgets: rendered.flat()
  });
}
