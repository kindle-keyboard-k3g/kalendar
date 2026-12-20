/**
 * @file google.ts
 * @purpose Authorize Google Calendar and Photos imports for a family administrator.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import type { Config } from "../config.ts";
import type { Auth } from "../auth.ts";
import type { PrismaClient } from "../generated/client.ts";
import { OperationError } from "../repository.ts";
import { syncGoogleCalendar } from "./google-calendar.ts";
import { syncGooglePhotos } from "./google-picker.ts";
import { syncGoogleTasks } from "./google-tasks.ts";

export type GoogleProviderKind = "google_calendar" | "google_photos" | "google_tasks";
export type GoogleSyncContext = { auth: Auth; userId: string };
const SCOPES = {
  google_calendar: "https://www.googleapis.com/auth/calendar.events.readonly",
  google_photos: "https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
  google_tasks: "https://www.googleapis.com/auth/tasks.readonly"
};

export function isGoogleOAuthConfigured(config: Config): boolean {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
}

/** Return Google integration readiness and clear PT-BR instructions when OAuth env vars are absent. */
export function getGoogleProviderStatus(config: Config, kind: GoogleProviderKind) {
  const configured = isGoogleOAuthConfigured(config);
  const label = kind === "google_calendar"
    ? "Google Agenda"
    : kind === "google_tasks"
      ? "Google Tarefas"
      : "Google Fotos Picker";
  return {
    provider: kind,
    configured,
    setupRequired: !configured,
    message: configured
      ? `${label} pronto para pareamento OAuth 2.0.`
      : `Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no ambiente do servidor para habilitar ${label}. Enquanto isso, use feed .ics (agenda) ou diretório local/Immich (fotos).`
  };
}

export async function syncGoogleProvider(database: PrismaClient, config: Config, familyId: string,
  kind: GoogleProviderKind, payload: unknown, context?: GoogleSyncContext) {
  const status = getGoogleProviderStatus(config, kind);
  if (!status.configured) {
    throw new OperationError(412, status.message);
  }
  if (!context) throw new OperationError(401, "Sessão familiar obrigatória para Google");
  const member = await database.member.findUnique({ where: { familyId_userId: { familyId, userId: context.userId } } });
  if (member?.role !== "admin") throw new OperationError(403, "Acesso ao provedor exige administrador da família");
  const token = await accessToken(database, kind, context);
  if (kind === "google_calendar") return syncGoogleCalendar(database, familyId, payload, token);
  if (kind === "google_tasks") return syncGoogleTasks(database, familyId, payload, token);
  return syncGooglePhotos(database, familyId, payload, token, context.userId);
}

async function accessToken(database: PrismaClient, kind: GoogleProviderKind, context: GoogleSyncContext) {
  const account = await database.account.findFirst({ where: { providerId: "google", userId: context.userId },
    select: { id: true, scope: true } });
  if (!account?.scope?.split(/[\s,]+/).includes(SCOPES[kind])) {
    throw new OperationError(412, "Autorize o acesso ao Google no painel antes de sincronizar.");
  }
  try {
    const result = await context.auth.api.getAccessToken({ body: { accountId: account.id, userId: context.userId } });
    if (result.accessToken) return result.accessToken;
  } catch {
    throw new OperationError(412, "Renove a autorização Google no painel.");
  }
  throw new OperationError(412, "Renove a autorização Google no painel.");
}
