/**
 * @file device-events.ts
 * @purpose Validate and atomically record deduplicated operational events with hourly aggregation.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { z } from "zod";
import type { PrismaClient } from "./generated/client.ts";

const uint32 = z.number().int().min(0).max(0xffffffff);

export const eventBatchSchema = z.object({
  version: z.literal(1),
  events: z.array(z.strictObject({
    id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/),
    kind: z.enum(["applied", "interaction", "telemetry"]),
    revision: uint32.min(1),
    occurredAt: uint32,
    widgetId: uint32.min(1).optional(),
    battery: z.number().int().min(0).max(100).optional(),
    wakeCount: z.number().int().min(0).max(100000).optional()
  })).min(1).max(100)
}).strict();

type EventBatch = z.infer<typeof eventBatchSchema>;

/** Compute the UTC hour bucket (0..23) for an epoch-second timestamp. */
export function toUtcHour(epochSeconds: number): number {
  return Math.floor(epochSeconds / 3600) % 24;
}

/** Record device events, counting duplicate IDs and aggregating hourly activity atomically. */
export async function recordEvents(database: PrismaClient, deviceId: string, input: EventBatch) {
  const batch = eventBatchSchema.parse(input);
  return database.$transaction(async transaction => {
    let accepted = 0;
    for (const event of batch.events) {
      const count = await transaction.$executeRaw`INSERT OR IGNORE INTO DeviceEvent (deviceId,eventId,kind,revision,occurredAt,widgetId,battery,wakeCount) VALUES (${deviceId},${event.id},${event.kind},${event.revision},${event.occurredAt},${event.widgetId ?? null},${event.battery ?? null},${event.wakeCount ?? null})`;
      if (!count) continue;
      accepted++;
      if (event.kind === "applied") {
        await transaction.device.updateMany({
          where: { id: deviceId, appliedRevision: { lt: event.revision }, revision: { gte: event.revision } },
          data: { appliedRevision: event.revision }
        });
      }
      await transaction.device.update({
        where: { id: deviceId },
        data: {
          lastSeen: new Date(),
          battery: event.battery !== undefined ? event.battery : undefined,
          wakeCount: event.wakeCount !== undefined ? event.wakeCount : undefined
        }
      });
      const hour = toUtcHour(event.occurredAt);
      const wakeDelta = event.kind === "interaction" || (event.kind === "telemetry" && (event.wakeCount ?? 0) > 0) ? 1 : 0;
      await transaction.deviceHour.upsert({
        where: { deviceId_hour: { deviceId, hour } },
        create: { deviceId, hour, samples: 1, wakes: wakeDelta },
        update: { samples: { increment: 1 }, wakes: { increment: wakeDelta } }
      });
    }
    return { accepted, duplicates: batch.events.length - accepted };
  });
}
