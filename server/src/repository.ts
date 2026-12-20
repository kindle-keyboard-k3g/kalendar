/**
 * @file repository.ts
 * @purpose Scope persisted device, photo, widget, and family operations to family membership.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import type { PrismaClient, Prisma } from "./generated/client.ts";
import { cardAnchor, contentInput, renderSnapshot } from "./content.ts";
import type { CardAnchor, ContentInput } from "./content.ts";
import { renderPhoto } from "./render.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "./bundle.ts";
import { calculateSync, MAX_SYNC_SECONDS, MIN_SYNC_SECONDS, signalSchema } from "./policy.ts";

export class OperationError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Actor = { userId: string; scopes: ReadonlySet<string> };

export const deviceSettingsSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  photoSeconds: z.number().int().min(10).max(MAX_SYNC_SECONDS).optional(),
  widgetSeconds: z.number().int().min(5).max(MAX_SYNC_SECONDS).optional(),
  baseSeconds: z.number().int().min(MIN_SYNC_SECONDS).max(MAX_SYNC_SECONDS).optional(),
  maximumSeconds: z.number().int().min(MIN_SYNC_SECONDS).max(MAX_SYNC_SECONDS).optional(),
  currentPage: z.string().trim().min(1).max(48).optional(),
  signal: signalSchema.optional()
});
export type DeviceSettingsInput = z.infer<typeof deviceSettingsSchema>;

export const widgetPatchSchema = z.object({
  page: z.string().min(1).max(48).optional(),
  type: z.enum(["agenda", "birthday", "weather", "week", "weekend", "notice", "list", "agent"]).optional(),
  title: z.string().min(1).max(50).optional(),
  lines: z.array(z.string().min(1).max(100)).max(12).optional(),
  priority: z.boolean().optional(),
  validFrom: z.number().int().min(0).max(2147483647).optional(),
  validUntil: z.number().int().min(0).max(2147483647).optional(),
  anchor: cardAnchor.optional()
});
export type WidgetPatchInput = z.infer<typeof widgetPatchSchema>;

function digest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function parseLines(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export async function authenticateDevice(database: PrismaClient, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new OperationError(401, "Invalid device credential");
  const device = await database.device.findUnique({ where: { credentialHash: digest(token) } });
  if (!device || device.revoked) throw new OperationError(401, "Invalid device credential");
  return device;
}

export async function provisionDevice(database: Prisma.TransactionClient, familyId: string, name: string, targetId?: string) {
  const token = randomBytes(32).toString("base64url");
  if (targetId) {
    const rotated = await database.device.updateMany({
      where: { id: targetId, familyId, revoked: false },
      data: { credentialHash: digest(token), appliedRevision: 0, lastSeen: null }
    });
    if (!rotated.count) throw new OperationError(404, "Aparelho indisponível");
    return { deviceId: targetId, token };
  }
  const device = await database.device.create({ data: { name: name.trim(), familyId, credentialHash: digest(token) } });
  return { deviceId: device.id, token };
}

export async function listDevices(database: PrismaClient, actor: Actor) {
  return database.device.findMany({
    where: { revoked: false, family: { members: { some: { userId: actor.userId } } } },
    select: {
      id: true,
      name: true,
      familyId: true,
      revision: true,
      appliedRevision: true,
      currentPage: true,
      signal: true,
      battery: true,
      wakeCount: true,
      photoSeconds: true,
      widgetSeconds: true,
      baseSeconds: true,
      maximumSeconds: true,
      lastSeen: true
    },
    orderBy: { name: "asc" }
  });
}

export async function authorizeFamily(
  database: PrismaClient,
  actor: Actor,
  familyId: string,
  adminOnly = false
) {
  const member = await database.member.findUnique({
    where: { familyId_userId: { familyId, userId: actor.userId } },
    include: { family: true }
  });
  if (!member) throw new OperationError(404, "Family not accessible");
  if (adminOnly && member.role !== "admin") throw new OperationError(403, "Family administrator required");
  return member;
}

export async function authorizeDevice(
  database: PrismaClient,
  actor: Actor,
  deviceId: string,
  write = false
) {
  const device = await database.device.findFirst({
    where: {
      id: deviceId,
      revoked: false,
      family: {
        members: {
          some: {
            userId: actor.userId,
            role: write ? { in: ["admin", "member", "agent"] } : undefined
          }
        }
      }
    },
    select: {
      id: true,
      name: true,
      familyId: true,
      currentPage: true,
      revision: true,
      appliedRevision: true,
      signal: true,
      battery: true,
      wakeCount: true,
      photoSeconds: true,
      widgetSeconds: true,
      baseSeconds: true,
      maximumSeconds: true,
      lastSeen: true
    }
  });
  if (!device) throw new OperationError(404, "Device not accessible");
  return device;
}

export async function getSessionMe(database: PrismaClient, userId: string) {
  const user = await database.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true }
  });
  if (!user) throw new OperationError(401, "Authentication required");
  const memberships = await database.member.findMany({
    where: { userId },
    include: {
      family: {
        include: {
          devices: { where: { revoked: false }, select: { id: true, name: true } },
          members: true
        }
      }
    }
  });
  const memberUserIds = [...new Set(memberships.flatMap(m => m.family.members.map(fm => fm.userId)))];
  const users = memberUserIds.length
    ? await database.user.findMany({
        where: { id: { in: memberUserIds } },
        select: { id: true, name: true, email: true }
      })
    : [];
  const userMap = new Map(users.map(u => [u.id, u]));
  return {
    user,
    families: memberships.map(m => ({
      id: m.family.id,
      name: m.family.name,
      role: m.role,
      devices: m.family.devices,
      members: m.family.members.map(fm => ({
        userId: fm.userId,
        role: fm.role,
        name: userMap.get(fm.userId)?.name ?? fm.userId,
        email: userMap.get(fm.userId)?.email ?? null
      }))
    }))
  };
}

export async function publishRevision(database: Prisma.TransactionClient, deviceId: string) {
  const snapshot = await database.device.findUniqueOrThrow({
    where: { id: deviceId },
    include: {
      widgets: { orderBy: [{ priority: "desc" }, { id: "asc" }] },
      photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] }
    }
  });
  const deviceHours = await database.deviceHour.findMany({
    where: { deviceId },
    orderBy: { hour: "asc" }
  });
  const revision = snapshot.revision + 1;
  let bundle: Buffer;
  try {
    bundle = await renderSnapshot({ ...snapshot, deviceHours } as typeof snapshot, revision);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new OperationError(409, "Limite de pacote do dispositivo atingido (máximo de fotos/balões por revisão)");
    }
    throw error;
  }
  const result = await database.device.updateMany({
    where: { id: deviceId, revision: snapshot.revision, revoked: false },
    data: { revision, bundle: new Uint8Array(bundle) }
  });
  if (!result.count) throw new OperationError(409, "Concurrent publish, please retry");
  return { revision };
}

export async function getDeviceState(database: PrismaClient, actor: Actor, deviceId: string) {
  await authorizeDevice(database, actor, deviceId);
  const device = await database.device.findUniqueOrThrow({
    where: { id: deviceId },
    include: {
      widgets: { orderBy: [{ priority: "desc" }, { id: "asc" }] },
      photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      events: { orderBy: { occurredAt: "desc" }, take: 50 },
      family: { include: { members: true } }
    }
  });
  const hours = await database.deviceHour.findMany({
    where: { deviceId },
    orderBy: { hour: "asc" }
  });
  const memberIds = device.family.members.map(m => m.userId);
  const users = memberIds.length
    ? await database.user.findMany({
        where: { id: { in: memberIds } },
        select: { id: true, name: true, email: true }
      })
    : [];
  const userMap = new Map(users.map(u => [u.id, u]));

  const photos = await Promise.all(
    device.photos.map(async (photo, index) => {
      const thumb = await sharp(Buffer.from(photo.pixels), {
        raw: { width: SCREEN_WIDTH, height: SCREEN_HEIGHT, channels: 1 }
      })
        .resize(150, 200)
        .png()
        .toBuffer();
      return {
        id: photo.id,
        index,
        anchor: photo.anchor,
        createdAt: photo.createdAt,
        previewBase64: thumb.toString("base64")
      };
    })
  );

  const nextSyncSeconds = calculateSync({
    baseSeconds: device.baseSeconds,
    maximumSeconds: device.maximumSeconds,
    battery: device.battery,
    wakeCount: device.wakeCount,
    signal: signalSchema.parse(device.signal),
    deviceHours: hours
  });

  return {
    device: {
      id: device.id,
      name: device.name,
      familyId: device.familyId,
      familyName: device.family.name,
      revision: device.revision,
      appliedRevision: device.appliedRevision,
      currentPage: device.currentPage,
      photoSeconds: device.photoSeconds,
      widgetSeconds: device.widgetSeconds,
      baseSeconds: device.baseSeconds,
      maximumSeconds: device.maximumSeconds,
      nextSyncSeconds,
      signal: device.signal,
      battery: device.battery,
      wakeCount: device.wakeCount,
      lastSeen: device.lastSeen
    },
    widgets: device.widgets.map(widget => ({
      id: widget.id,
      page: widget.page,
      type: widget.type,
      title: widget.title,
      lines: parseLines(widget.lines),
      priority: widget.priority,
      validFrom: widget.validFrom,
      validUntil: widget.validUntil,
      anchor: widget.anchor
    })),
    photos,
    events: device.events,
    hours,
    members: device.family.members.map(member => ({
      userId: member.userId,
      role: member.role,
      name: userMap.get(member.userId)?.name ?? member.userId,
      email: userMap.get(member.userId)?.email ?? null
    }))
  };
}

export async function updateDeviceSettings(
  database: PrismaClient,
  deviceId: string,
  input: DeviceSettingsInput
) {
  const parsed = deviceSettingsSchema.parse(input);
  return database.$transaction(async transaction => {
    const existing = await transaction.device.findUnique({ where: { id: deviceId } });
    if (!existing || existing.revoked) throw new OperationError(404, "Device not accessible");
    const nextBase = parsed.baseSeconds ?? existing.baseSeconds;
    const nextMax = parsed.maximumSeconds ?? existing.maximumSeconds;
    if (nextMax < nextBase) {
      throw new OperationError(400, "maximumSeconds must be greater than or equal to baseSeconds");
    }
    await transaction.device.update({
      where: { id: deviceId },
      data: {
        name: parsed.name,
        photoSeconds: parsed.photoSeconds,
        widgetSeconds: parsed.widgetSeconds,
        baseSeconds: parsed.baseSeconds,
        maximumSeconds: parsed.maximumSeconds,
        currentPage: parsed.currentPage,
        signal: parsed.signal
      }
    });
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}

export async function createContent(database: PrismaClient, deviceId: string, input: ContentInput) {
  const parsed = contentInput.parse(input);
  return database.$transaction(async transaction => {
    const content = await transaction.contentWidget.create({
      data: {
        deviceId,
        page: parsed.page,
        type: parsed.type,
        title: parsed.title,
        lines: JSON.stringify(parsed.lines),
        priority: parsed.priority,
        validFrom: parsed.validFrom,
        validUntil: parsed.validUntil,
        anchor: parsed.anchor ?? "auto"
      }
    });
    const { revision } = await publishRevision(transaction, deviceId);
    return { widgetId: content.id, revision };
  }, { timeout: 30000 });
}

export async function updateContent(
  database: PrismaClient,
  deviceId: string,
  widgetId: number,
  input: ContentInput | WidgetPatchInput
) {
  return database.$transaction(async transaction => {
    const existing = await transaction.contentWidget.findFirst({ where: { id: widgetId, deviceId } });
    if (!existing) throw new OperationError(404, "Widget not found");
    const merged = contentInput.parse({
      page: input.page ?? existing.page,
      type: input.type ?? existing.type,
      title: input.title ?? existing.title,
      lines: input.lines ?? parseLines(existing.lines),
      priority: input.priority ?? existing.priority,
      validFrom: input.validFrom ?? existing.validFrom,
      validUntil: input.validUntil ?? existing.validUntil,
      anchor: input.anchor ?? (existing.anchor as CardAnchor)
    });
    await transaction.contentWidget.update({
      where: { id: widgetId },
      data: {
        page: merged.page,
        type: merged.type,
        title: merged.title,
        lines: JSON.stringify(merged.lines),
        priority: merged.priority,
        validFrom: merged.validFrom,
        validUntil: merged.validUntil,
        anchor: merged.anchor ?? "auto"
      }
    });
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}

export async function removeContent(database: PrismaClient, deviceId: string, widgetId: number) {
  return database.$transaction(async transaction => {
    const result = await transaction.contentWidget.deleteMany({ where: { id: widgetId, deviceId } });
    if (!result.count) throw new OperationError(404, "Widget not found");
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}

export async function publishPhoto(
  database: PrismaClient,
  deviceId: string,
  encodedOrBuffer: string | Buffer,
  anchor: CardAnchor = "top-left"
) {
  const safeAnchor = cardAnchor.parse(anchor);
  const rawBuffer = Buffer.isBuffer(encodedOrBuffer)
    ? encodedOrBuffer
    : Buffer.from(encodedOrBuffer, "base64");
  if (!rawBuffer.length) throw new OperationError(400, "Empty image payload");
  let pixels: Buffer;
  try {
    pixels = await renderPhoto(rawBuffer);
  } catch {
    throw new OperationError(400, "Invalid or unsupported image format");
  }
  return database.$transaction(async transaction => {
    const count = await transaction.photo.count({ where: { deviceId } });
    if (count >= 8) throw new OperationError(409, "Limite de fotos atingido (máximo de 8 fotos)");
    const photo = await transaction.photo.create({
      data: {
        deviceId,
        pixels: new Uint8Array(pixels),
        anchor: safeAnchor,
        createdAt: Math.floor(Date.now() / 1000)
      }
    });
    const { revision } = await publishRevision(transaction, deviceId);
    return { photoId: photo.id, revision };
  }, { timeout: 30000 });
}

export async function updatePhotoAnchor(
  database: PrismaClient,
  deviceId: string,
  photoId: string,
  anchor: CardAnchor
) {
  const safeAnchor = cardAnchor.parse(anchor);
  return database.$transaction(async transaction => {
    const result = await transaction.photo.updateMany({
      where: { id: photoId, deviceId },
      data: { anchor: safeAnchor }
    });
    if (!result.count) throw new OperationError(404, "Photo not found");
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}

export async function removePhoto(database: PrismaClient, deviceId: string, photoId: string) {
  return database.$transaction(async transaction => {
    const result = await transaction.photo.deleteMany({ where: { id: photoId, deviceId } });
    if (!result.count) throw new OperationError(404, "Photo not found");
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}

export async function setPage(database: PrismaClient, deviceId: string, page: string) {
  return database.$transaction(async transaction => {
    await transaction.device.update({ where: { id: deviceId }, data: { currentPage: page } });
    return publishRevision(transaction, deviceId);
  }, { timeout: 30000 });
}
