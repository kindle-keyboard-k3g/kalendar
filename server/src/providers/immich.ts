/**
 * @file immich.ts
 * @purpose Fetch bounded photo assets from a household Immich server.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { cardAnchor } from "../content.ts";
import { OperationError, publishPhoto } from "../repository.ts";

export const immichConfigSchema = z.object({
  url: z.url().refine(value => {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
  }, "URL do Immich deve usar HTTP ou HTTPS, sem credenciais"),
  apiKey: z.string().min(1).max(256),
  albumId: z.string().min(1).max(128).optional(),
  deviceId: z.uuid().optional(),
  anchor: cardAnchor.default("top-left"),
  maxPhotos: z.number().int().min(1).max(8).default(4)
});

export type ImmichConfig = z.infer<typeof immichConfigSchema>;

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function normalizeBaseUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new OperationError(400, "URL do Immich deve usar HTTP ou HTTPS");
  }
  if (parsed.username || parsed.password) throw new OperationError(400, "A URL do Immich não deve conter credenciais");
  return parsed;
}

async function fetchImmich(url: URL, init: RequestInit, action: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: "error" });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "tempo esgotado" : "falha de rede";
    throw new OperationError(502, `Falha ao ${action} no Immich (${reason})`);
  }
}

async function parseImmichJson<T>(response: Response, action: string): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new OperationError(502, `Resposta inválida (não JSON) ao ${action} no Immich`);
  }
}

async function fetchImmichAssetIds(baseUrl: URL, apiKey: string, albumId?: string, limit = 4): Promise<string[]> {
  const headers = { "x-api-key": apiKey, Accept: "application/json" };
  if (albumId) {
    const endpoint = new URL(`/api/albums/${encodeURIComponent(albumId)}`, baseUrl);
    const response = await fetchImmich(
      endpoint,
      { headers, signal: AbortSignal.timeout(10_000) },
      "consultar álbum"
    );
    if (!response.ok) {
      throw new OperationError(502, `Erro ao consultar álbum Immich (HTTP ${response.status})`);
    }
    const payload = await parseImmichJson<{ assets?: Array<{ id?: string; type?: string }> }>(
      response,
      "consultar álbum"
    );
    return (payload.assets ?? [])
      .filter(item => item.id && (!item.type || item.type === "IMAGE"))
      .slice(0, limit)
      .map(item => item.id!);
  }

  const searchEndpoint = new URL("/api/search/metadata", baseUrl);
  const response = await fetchImmich(
    searchEndpoint,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "IMAGE", page: 1, size: limit }),
      signal: AbortSignal.timeout(10_000)
    },
    "consultar mídias"
  );
  if (!response.ok) {
    throw new OperationError(502, `Erro ao consultar Immich (HTTP ${response.status})`);
  }
  const payload = await parseImmichJson<{ assets?: { items?: Array<{ id?: string }> } }>(
    response,
    "consultar mídias"
  );
  return (payload.assets?.items ?? [])
    .filter(item => item.id)
    .slice(0, limit)
    .map(item => item.id!);
}

async function downloadImmichPreview(baseUrl: URL, apiKey: string, assetId: string): Promise<Buffer> {
  const endpoint = new URL(`/api/assets/${encodeURIComponent(assetId)}/thumbnail?size=preview`, baseUrl);
  const response = await fetchImmich(
    endpoint,
    {
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(15_000)
    },
    `baixar imagem ${assetId}`
  );
  if (!response.ok) {
    throw new OperationError(502, `Falha ao baixar imagem ${assetId} do Immich (HTTP ${response.status})`);
  }
  let data: Buffer;
  try {
    data = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new OperationError(502, `Falha ao ler imagem ${assetId} do Immich`);
  }
  if (!data.length || data.length > MAX_IMAGE_BYTES) {
    throw new OperationError(413, "Imagem do Immich excede o limite permitido");
  }
  return data;
}

/** Sync photos from a household Immich server into family devices. */
export async function syncImmich(database: PrismaClient, familyId: string, rawConfig: unknown) {
  const settings = immichConfigSchema.parse(rawConfig ?? {});
  const baseUrl = normalizeBaseUrl(settings.url);
  const assetIds = await fetchImmichAssetIds(baseUrl, settings.apiKey, settings.albumId, settings.maxPhotos);

  const devices = await database.device.findMany({
    where: {
      familyId,
      revoked: false,
      ...(settings.deviceId ? { id: settings.deviceId } : {})
    },
    include: { _count: { select: { photos: true } } }
  });
  if (!devices.length) {
    throw new OperationError(404, "Nenhum aparelho ativo encontrado na família");
  }

  const buffers: Buffer[] = [];
  for (const id of assetIds) {
    buffers.push(await downloadImmichPreview(baseUrl, settings.apiKey, id));
  }

  let imported = 0;
  let skipped = 0;
  for (const device of devices) {
    const slots = Math.max(0, 8 - device._count.photos);
    const toImport = buffers.slice(0, slots);
    skipped += Math.max(0, buffers.length - toImport.length);
    for (const data of toImport) {
      await publishPhoto(database, device.id, data, settings.anchor);
      imported++;
    }
  }

  return {
    provider: "immich" as const,
    discovered: buffers.length,
    imported,
    skipped
  };
}
