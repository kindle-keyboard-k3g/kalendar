/**
 * @file index.ts
 * @purpose Manage persisted family provider configurations and dispatch provider syncs.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import type { Config } from "../config.ts";
import { OperationError } from "../repository.ts";
import { syncLocalPhotos } from "./local-photos.ts";
import { syncIcsCalendar } from "./ics-calendar.ts";
import { publicImmichConfig, saveImmichConfig, syncStoredImmich } from "./immich-storage.ts";
import { syncSmartThings } from "./smartthings.ts";
import { getGoogleProviderStatus, syncGoogleProvider, type GoogleSyncContext } from "./google.ts";

export const PROVIDER_KINDS = [
  "local_photos",
  "ics_calendar",
  "immich",
  "smartthings",
  "google_calendar",
  "google_photos",
  "google_tasks"
] as const;

export const providerKindSchema = z.enum(PROVIDER_KINDS);
export type ProviderKind = z.infer<typeof providerKindSchema>;

export const providerPutSchema = z.object({
  enabled: z.boolean().default(true),
  config: z.record(z.string(), z.unknown()).default({})
});

function parseConfigJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function sanitizeConfigForClient(kind: ProviderKind, raw: Record<string, unknown>): Record<string, unknown> {
  if (kind === "google_calendar" || kind === "google_photos" || kind === "google_tasks") return {};
  return raw;
}

function providerDescriptor(config: Config, kind: ProviderKind) {
  switch (kind) {
    case "local_photos":
      return {
        label: "Fotos locais",
        configured: Boolean(config.LOCAL_PHOTOS_ROOT),
        note: config.LOCAL_PHOTOS_ROOT
          ? "Diretório autorizado ativo no servidor."
          : "Defina LOCAL_PHOTOS_ROOT para importar imagens de uma pasta local."
      };
    case "ics_calendar":
      return {
        label: "Calendário iCal (.ics)",
        configured: true,
        note: "Aceita URL .ics ou texto iCal com detecção automática de aniversários."
      };
    case "immich":
      return {
        label: "Immich",
        configured: true,
        note: "Importa álbuns ou fotos recentes via URL e chave de API."
      };
    case "smartthings":
      return {
        label: "SmartThings / Casa",
        configured: true,
        note: config.SMARTTHINGS_WEBHOOK_SECRET
          ? "Webhook /v1/signals/smartthings autenticado por segredo."
          : "Modo manual ativo; defina SMARTTHINGS_WEBHOOK_SECRET para webhook externo."
      };
    case "google_calendar": {
      const status = getGoogleProviderStatus(config, "google_calendar");
      return { label: "Google Agenda", configured: status.configured, note: status.message };
    }
    case "google_photos": {
      const status = getGoogleProviderStatus(config, "google_photos");
      return { label: "Google Fotos Picker", configured: status.configured, note: status.message };
    }
    case "google_tasks": {
      const status = getGoogleProviderStatus(config, "google_tasks");
      return { label: "Google Tarefas", configured: status.configured, note: status.message };
    }
  }
}

export async function listFamilyProviders(database: PrismaClient, config: Config, familyId: string) {
  const rows = await database.providerConfig.findMany({ where: { familyId } });
  const rowMap = new Map(rows.map(row => [row.kind, row]));

  return Promise.all(PROVIDER_KINDS.map(async kind => {
    const row = rowMap.get(kind);
    const parsedConfig = row ? parseConfigJson(row.configJson) : {};
    const descriptor = providerDescriptor(config, kind);
    return {
      kind,
      label: descriptor.label,
      enabled: row?.enabled ?? false,
      configured: descriptor.configured,
      note: descriptor.note,
      updatedAt: row?.updatedAt ?? 0,
      config: kind === "immich" ? await publicImmichConfig(config, familyId, parsedConfig) : sanitizeConfigForClient(kind, parsedConfig)
    };
  }));
}

export async function upsertFamilyProvider(
  database: PrismaClient,
  config: Config,
  familyId: string,
  rawKind: string,
  rawInput: unknown
) {
  const kind = providerKindSchema.parse(rawKind);
  const input = providerPutSchema.parse(rawInput);

  const existing = await database.providerConfig.findUnique({
    where: { familyId_kind: { familyId, kind } }
  });
  const existingConfig = existing ? parseConfigJson(existing.configJson) : {};
  if (kind === "immich") {
    return saveImmichConfig(database, config, familyId, existing, existingConfig, input.enabled, input.config);
  }
  const mergedConfig: Record<string, unknown> = kind === "google_calendar" || kind === "google_photos" || kind === "google_tasks"
    ? {} : { ...input.config };

  const updatedAt = Math.floor(Date.now() / 1000);
  const saved = await database.providerConfig.upsert({
    where: { familyId_kind: { familyId, kind } },
    create: {
      familyId,
      kind,
      enabled: input.enabled,
      configJson: JSON.stringify(mergedConfig),
      updatedAt
    },
    update: {
      enabled: input.enabled,
      configJson: JSON.stringify(mergedConfig),
      updatedAt
    }
  });

  return {
    kind,
    enabled: saved.enabled,
    updatedAt: saved.updatedAt,
    config: sanitizeConfigForClient(kind, mergedConfig)
  };
}

export async function syncFamilyProvider(
  database: PrismaClient,
  config: Config,
  familyId: string,
  rawKind: string,
  overridePayload?: Record<string, unknown>,
  googleContext?: GoogleSyncContext
) {
  const kind = providerKindSchema.parse(rawKind);
  const stored = await database.providerConfig.findUnique({
    where: { familyId_kind: { familyId, kind } }
  });
  const storedConfig = stored ? parseConfigJson(stored.configJson) : {};
  const merged = { ...storedConfig, ...(overridePayload ?? {}) };

  try {
    switch (kind) {
      case "local_photos":
        return await syncLocalPhotos(database, config, familyId, merged);
      case "ics_calendar":
        return await syncIcsCalendar(database, familyId, merged);
      case "immich":
        return await syncStoredImmich(database, config, familyId, stored, storedConfig, overridePayload);
      case "smartthings":
        return await syncSmartThings(database, familyId, storedConfig, overridePayload);
      case "google_calendar":
      case "google_photos":
      case "google_tasks":
        return await syncGoogleProvider(database, config, familyId, kind, merged, googleContext);
    }
  } catch (error) {
    if (error instanceof OperationError) throw error;
    if (error instanceof z.ZodError) {
      throw new OperationError(400, error.issues[0]?.message ?? "Configuração do provedor inválida");
    }
    throw error;
  }
}
