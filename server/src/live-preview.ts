/**
 * @file live-preview.ts
 * @purpose Track battery-safe, short-TTL Live Preview leases per Kindle deviceId.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */

export const LIVE_PREVIEW_TTL_MS = 90_000;
export const LIVE_PREVIEW_POLL_SEC = 2;

const leases = new Map<string, number>();

export function setLivePreview(
  deviceId: string,
  active: boolean,
  ttlMs = LIVE_PREVIEW_TTL_MS,
  now = Date.now()
): { active: boolean; expiresAt: number; pollIntervalSec: number | null } {
  if (!active) {
    leases.delete(deviceId);
    return { active: false, expiresAt: 0, pollIntervalSec: null };
  }
  const expiresAt = now + ttlMs;
  leases.set(deviceId, expiresAt);
  return { active: true, expiresAt, pollIntervalSec: LIVE_PREVIEW_POLL_SEC };
}

export function isLivePreviewActive(deviceId: string, now = Date.now()): boolean {
  const expiresAt = leases.get(deviceId);
  if (expiresAt === undefined) return false;
  if (expiresAt <= now) {
    leases.delete(deviceId);
    return false;
  }
  return true;
}

export function livePreviewHeaders(deviceId: string, now = Date.now()): Record<string, string> {
  if (!isLivePreviewActive(deviceId, now)) {
    return { "X-K4-Live-Preview": "0" };
  }
  return {
    "X-K4-Live-Preview": "1",
    "X-K4-Next-Poll-Sec": String(LIVE_PREVIEW_POLL_SEC)
  };
}
