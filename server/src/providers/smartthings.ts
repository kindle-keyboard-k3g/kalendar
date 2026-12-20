/**
 * @file smartthings.ts
 * @purpose Evaluate SmartThings webhook payloads or manual signals and update family devices.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { signalSchema } from "../policy.ts";
import { OperationError, publishRevision } from "../repository.ts";

export type HouseholdSignal = z.infer<typeof signalSchema>;

export const smartthingsConfigSchema = z.object({
  deviceId: z.uuid().optional(),
  defaultSignal: signalSchema.default("normal")
});

export const smartthingsPayloadSchema = z.object({
  familyId: z.uuid().optional(),
  deviceId: z.uuid().optional(),
  signal: signalSchema.optional(),
  capability: z.string().min(1).max(64).optional(),
  attribute: z.string().min(1).max(64).optional(),
  value: z.union([z.string(), z.boolean(), z.number()]).optional(),
  scene: z.string().min(1).max(64).optional(),
  events: z
    .array(
      z.object({
        capability: z.string().optional(),
        attribute: z.string().optional(),
        value: z.union([z.string(), z.boolean(), z.number()]).optional()
      })
    )
    .max(32)
    .optional()
});

export type SmartThingsPayload = z.infer<typeof smartthingsPayloadSchema>;

function mapCapabilityEvent(capability: string, attribute: string, rawValue: unknown): HouseholdSignal | null {
  const cap = capability.toLowerCase();
  const attr = attribute.toLowerCase();
  const val = String(rawValue ?? "").trim().toLowerCase();

  if (cap.includes("presence") || attr === "presence") {
    if (val === "present" || val === "arrived" || val === "true") return "returning";
    if (val === "not present" || val === "away" || val === "false") return "sleeping";
  }
  if (cap.includes("motion") || attr === "motion") {
    if (val === "active" || val === "true") return "occupied";
    if (val === "inactive" || val === "false") return "normal";
  }
  if (
    cap.includes("switch") ||
    cap.includes("airconditioner") ||
    cap.includes("tv") ||
    cap.includes("washer") ||
    cap.includes("media")
  ) {
    if (val === "sleep" || val === "night") return "sleeping";
    if (val === "on" || val === "active" || val === "running" || val === "true") return "occupied";
    if (val === "off" || val === "standby" || val === "false") return "normal";
  }
  return null;
}

/** Derive a household signal from a SmartThings webhook or manual override payload. */
export function evaluateSmartThingsSignal(payload: SmartThingsPayload, fallback: HouseholdSignal = "normal"): HouseholdSignal {
  if (payload.signal) return payload.signal;

  if (payload.scene) {
    const scene = payload.scene.trim().toLowerCase();
    if (scene.includes("sleep") || scene.includes("dormir") || scene.includes("noite")) return "sleeping";
    if (scene.includes("return") || scene.includes("cheg") || scene.includes("volta")) return "returning";
    if (scene.includes("occup") || scene.includes("casa") || scene.includes("ativ")) return "occupied";
    if (scene.includes("normal")) return "normal";
  }

  if (payload.capability || payload.attribute) {
    const mapped = mapCapabilityEvent(payload.capability ?? "", payload.attribute ?? "", payload.value);
    if (mapped) return mapped;
  }

  if (payload.events?.length) {
    for (const item of payload.events) {
      const mapped = mapCapabilityEvent(item.capability ?? "", item.attribute ?? "", item.value);
      if (mapped) return mapped;
    }
  }

  return fallback;
}

/** Apply a household signal across targeted or family devices and publish updated revisions. */
export async function applySmartThingsSignal(
  database: PrismaClient,
  options: { familyId?: string; deviceId?: string; signal: HouseholdSignal }
) {
  const signal = signalSchema.parse(options.signal);
  const devices = await database.device.findMany({
    where: {
      revoked: false,
      ...(options.familyId ? { familyId: options.familyId } : {}),
      ...(options.deviceId ? { id: options.deviceId } : {})
    },
    select: { id: true, signal: true, revision: true }
  });

  if (!devices.length) {
    throw new OperationError(404, "Nenhum aparelho ativo encontrado para aplicar o sinal");
  }

  const updated: Array<{ deviceId: string; revision: number; signal: HouseholdSignal }> = [];
  for (const device of devices) {
    await database.device.update({
      where: { id: device.id },
      data: { signal }
    });
    const { revision } = await publishRevision(database, device.id);
    updated.push({ deviceId: device.id, revision, signal });
  }

  return {
    provider: "smartthings" as const,
    signal,
    updatedCount: updated.length,
    devices: updated
  };
}

/** Sync SmartThings provider state from stored config or an inline trigger payload. */
export async function syncSmartThings(
  database: PrismaClient,
  familyId: string,
  rawConfig: unknown,
  overridePayload?: unknown
) {
  const settings = smartthingsConfigSchema.parse(rawConfig ?? {});
  const payload = overridePayload ? smartthingsPayloadSchema.parse(overridePayload) : {};
  const signal = evaluateSmartThingsSignal(payload, settings.defaultSignal);
  return applySmartThingsSignal(database, {
    familyId,
    deviceId: payload.deviceId ?? settings.deviceId,
    signal
  });
}
