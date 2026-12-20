/** Import explicitly selected photos using Google Photos Picker API sessions. */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { cardAnchor } from "../content.ts";
import { renderPhoto } from "../render.ts";
import { OperationError, publishRevision } from "../repository.ts";
import { googleBytes, googleFetch, googleJson } from "./google-api.ts";

const API = "https://photospicker.googleapis.com/v1/";
const SESSION_TTL = 60 * 60_000;
const sessionSchema = z.object({ id: z.string().min(1).max(256), pickerUri: z.url().optional(),
  mediaItemsSet: z.boolean().default(false), expireTime: z.string().optional() });
const settingsSchema = z.object({ deviceId: z.uuid(), sessionId: z.string().min(1).max(256).optional(),
  anchor: cardAnchor.default("top-left") });
const mediaSchema = z.object({ mediaItems: z.array(z.object({ type: z.string(),
  mediaFile: z.object({ baseUrl: z.url(), mimeType: z.string() }) })).default([]), nextPageToken: z.string().optional() });
type Binding = { familyId: string; deviceId: string; userId: string; expires: number; busy: boolean };
const sessions = new Map<string, Binding>();

function sessionUrl(id: string) { return new URL(`sessions/${encodeURIComponent(id)}`, API); }

function validateDownloadUrl(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".googleusercontent.com") ||
      url.port || url.username || url.password) throw new OperationError(502, "URL de foto Google inválida");
  url.pathname += "=w1200-h1600";
  return url;
}

async function createSession(token: string, owner: Omit<Binding, "expires" | "busy">) {
  for (const [id, binding] of sessions) if (binding.expires <= Date.now()) sessions.delete(id);
  if (sessions.size >= 128) throw new OperationError(429, "Muitas seleções de fotos em andamento");
  const session = sessionSchema.parse(await googleJson(new URL("sessions", API), token, "POST"));
  const picker = new URL(session.pickerUri ?? "https://invalid.example");
  if (picker.origin !== "https://photos.google.com") throw new OperationError(502, "URL de seleção Google inválida");
  const expiration = Date.parse(session.expireTime ?? "");
  sessions.set(session.id, { ...owner, busy: false, expires: Math.min(Date.now() + SESSION_TTL,
    Number.isFinite(expiration) ? expiration : Infinity) });
  return { provider: "google_photos", synced: false, sessionId: session.id, pickerUri: picker.href,
    message: "Selecione as fotos no Google Fotos e depois importe a seleção." };
}

function requireBinding(id: string, owner: Omit<Binding, "expires" | "busy">) {
  const binding = sessions.get(id);
  if (!binding || binding.expires <= Date.now() || binding.userId !== owner.userId ||
      binding.deviceId !== owner.deviceId || binding.familyId !== owner.familyId) {
    throw new OperationError(404, "Seleção Google expirada ou indisponível para este aparelho");
  }
  if (binding.busy) throw new OperationError(409, "A seleção já está sendo importada");
  return binding;
}

async function listPhotos(token: string, sessionId: string) {
  const url = new URL("mediaItems", API);
  url.search = new URLSearchParams({ sessionId, pageSize: "100" }).toString();
  const photos: string[] = [];
  for (let page = 0; page < 10; page++) {
    const result = mediaSchema.parse(await googleJson(url, token));
    photos.push(...result.mediaItems.filter(item => item.type === "PHOTO" && item.mediaFile.mimeType.startsWith("image/"))
      .map(item => item.mediaFile.baseUrl));
    if (photos.length >= 8 || !result.nextPageToken) return photos.slice(0, 8);
    url.searchParams.set("pageToken", result.nextPageToken);
  }
  return photos.slice(0, 8);
}

async function downloadPixels(token: string, photos: string[]) {
  const pixels: Uint8Array[] = [];
  for (const url of photos) {
    const bytes = await googleBytes(await googleFetch(validateDownloadUrl(url), token));
    pixels.push(await renderPhoto(bytes));
  }
  return pixels;
}

async function publishSelection(database: PrismaClient, owner: Omit<Binding, "expires" | "busy">,
  pixels: Uint8Array[], anchor: string) {
  return database.$transaction(async transaction => {
    const device = await transaction.device.findFirst({ where: { id: owner.deviceId, familyId: owner.familyId, revoked: false },
      include: { photos: { select: { pixels: true } } } });
    if (!device) throw new OperationError(404, "Aparelho não encontrado");
    const existing = device.photos.map(photo => Buffer.from(photo.pixels));
    let imported = 0;
    for (const image of pixels) {
      if (existing.length >= 8) break;
      const bytes = Buffer.from(image);
      if (existing.some(photo => photo.equals(bytes))) continue;
      await transaction.photo.create({ data: { deviceId: owner.deviceId, pixels: new Uint8Array(bytes),
        anchor, createdAt: Math.floor(Date.now() / 1000) } });
      existing.push(bytes);
      imported++;
    }
    if (imported) await publishRevision(transaction, owner.deviceId);
    return imported;
  }, { timeout: 30_000 });
}

export async function syncGooglePhotos(database: PrismaClient, familyId: string, raw: unknown, token: string, userId: string) {
  const settings = settingsSchema.parse(raw);
  const owner = { familyId, deviceId: settings.deviceId, userId };
  if (!await database.device.findFirst({ where: { id: owner.deviceId, familyId, revoked: false }, select: { id: true } })) {
    throw new OperationError(404, "Aparelho não encontrado");
  }
  if (!settings.sessionId) return createSession(token, owner);
  const id = settings.sessionId;
  const binding = requireBinding(id, owner);
  binding.busy = true;
  try {
    const session = sessionSchema.parse(await googleJson(sessionUrl(id), token));
    if (!session.mediaItemsSet) return { provider: "google_photos", synced: false, sessionId: id,
      message: "Conclua a seleção no Google Fotos e tente novamente." };
    const pixels = await downloadPixels(token, await listPhotos(token, id));
    const imported = await publishSelection(database, owner, pixels, settings.anchor);
    await googleFetch(sessionUrl(id), token, "DELETE").catch(() => {});
    sessions.delete(id);
    return { provider: "google_photos", synced: true, imported, skipped: pixels.length - imported,
      message: `${imported} fotos importadas.` };
  } finally {
    binding.busy = false;
  }
}
