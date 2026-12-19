/**
 * @file google.ts
 * @purpose Gate Google Calendar / Photos OAuth providers cleanly behind server env credentials.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import type { Config } from "../config.ts";
import { OperationError } from "../repository.ts";

export type GoogleProviderKind = "google_calendar" | "google_photos";

export function isGoogleOAuthConfigured(config: Config): boolean {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
}

/** Return Google integration readiness and clear PT-BR instructions when OAuth env vars are absent. */
export function getGoogleProviderStatus(config: Config, kind: GoogleProviderKind) {
  const configured = isGoogleOAuthConfigured(config);
  const label = kind === "google_calendar" ? "Google Agenda" : "Google Fotos Picker";
  return {
    provider: kind,
    configured,
    setupRequired: !configured,
    message: configured
      ? `${label} pronto para pareamento OAuth 2.0.`
      : `Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no ambiente do servidor para habilitar ${label}. Enquanto isso, use feed .ics (agenda) ou diretório local/Immich (fotos).`
  };
}

export async function syncGoogleProvider(config: Config, kind: GoogleProviderKind) {
  const status = getGoogleProviderStatus(config, kind);
  if (!status.configured) {
    throw new OperationError(412, status.message);
  }
  return {
    ...status,
    synced: false,
    message: "Autorize uma sessão OAuth Google na conta familiar para concluir a importação inicial."
  };
}
