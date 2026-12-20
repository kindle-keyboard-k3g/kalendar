/**
 * @file policy.ts
 * @purpose Compute an adaptive, bounded energy policy from operational signals and hourly activity.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { z } from "zod";

export const MIN_SYNC_SECONDS = 60;
export const MAX_SYNC_SECONDS = 86400;

export const signalSchema = z.enum(["normal", "occupied", "sleeping", "returning"]);

export const deviceHourSchema = z.object({
  hour: z.number().int().min(0).max(23),
  samples: z.number().int().min(0),
  wakes: z.number().int().min(0)
});

const policySchema = z.object({
  baseSeconds: z.number().int().min(MIN_SYNC_SECONDS).max(MAX_SYNC_SECONDS),
  maximumSeconds: z.number().int().min(MIN_SYNC_SECONDS).max(MAX_SYNC_SECONDS),
  battery: z.number().min(0).max(100),
  wakeCount: z.number().int().min(0),
  signal: signalSchema,
  currentHourUtc: z.number().int().min(0).max(23).optional(),
  hourlyActivity: z.array(deviceHourSchema).optional(),
  deviceHours: z.array(deviceHourSchema).optional()
});

export type Policy = z.infer<typeof policySchema>;

function hourlyMultiplier(policy: Policy): number {
  const history = policy.hourlyActivity ?? policy.deviceHours;
  if (!history || history.length === 0) return 1;

  const hour = policy.currentHourUtc ?? new Date().getUTCHours();
  const current = history.find(entry => entry.hour === hour);
  let totalSamples = 0;
  let totalWakes = 0;
  for (const entry of history) {
    totalSamples += entry.samples;
    totalWakes += entry.wakes;
  }

  if (current && (current.wakes >= 3 || (current.samples >= 2 && current.wakes / current.samples >= 0.5))) {
    return 0.75;
  }

  if (
    policy.signal === "normal" &&
    policy.wakeCount === 0 &&
    totalSamples >= 6 &&
    totalWakes > 0 &&
    (current?.wakes ?? 0) === 0
  ) {
    return 1.5;
  }

  return 1;
}

/** Return a 60–86400-second sync interval within the household cap; invalid input throws ZodError. */
export function computeSyncInterval(input: Policy): number {
  const policy = policySchema.parse(input);
  const lowBatteryOrSleep = policy.battery < 20 || policy.signal === "sleeping";
  const baseMultiplier = lowBatteryOrSleep
    ? 3
    : policy.signal === "returning"
      ? 1 / 3
      : policy.signal === "occupied" || policy.wakeCount > 3
        ? 1 / 2
        : 1;
  const activityFactor = lowBatteryOrSleep ? 1 : hourlyMultiplier(policy);
  const effectiveCap = Math.max(MIN_SYNC_SECONDS, Math.min(MAX_SYNC_SECONDS, policy.maximumSeconds));
  return Math.max(
    MIN_SYNC_SECONDS,
    Math.min(effectiveCap, Math.round(policy.baseSeconds * baseMultiplier * activityFactor))
  );
}

/** Backwards-compatible alias consumed by content snapshot rendering and existing tests. */
export const calculateSync = computeSyncInterval;
export const nextSyncSeconds = computeSyncInterval;
