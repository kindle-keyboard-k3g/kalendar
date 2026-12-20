/**
 * @file admin-router.ts
 * @purpose Expose session-authenticated family admin routes and the SmartThings signal webhook.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import type { Request, RequestHandler } from "express";
import { z } from "zod";
import type { PrismaClient } from "./generated/client.ts";
import type { Config } from "./config.ts";
import type { Auth } from "./auth.ts";
import { reviewLimit, reviewPairing } from "./pairing-router.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "./bundle.ts";
import { cardAnchor, contentInput, resolveCardGeometry, resolveDetailGeometry } from "./content.ts";
import { renderCardPreview } from "./render.ts";
import { setLivePreview } from "./live-preview.ts";
import { defaultWidgetRegistry } from "./widgets/registry.ts";
import {
  authorizeDevice,
  authorizeFamily,
  createContent,
  deviceSettingsSchema,
  getDeviceState,
  getSessionMe,
  listDevices,
  OperationError,
  provisionDevice,
  publishPhoto,
  publishRevision,
  removeContent,
  removePhoto,
  updateContent,
  updateDeviceSettings,
  updatePhotoAnchor,
  widgetPatchSchema
} from "./repository.ts";
import {
  listFamilyProviders,
  providerKindSchema,
  syncFamilyProvider,
  upsertFamilyProvider
} from "./providers/index.ts";
import {
  applySmartThingsSignal,
  evaluateSmartThingsSignal,
  smartthingsPayloadSchema
} from "./providers/smartthings.ts";
import {
  archSchema,
  decodeReleaseBase64,
  deleteRelease,
  listReleases,
  publishRelease,
  publishUpdateBodySchema,
  requireAnyFamilyAdmin,
  semverSchema
} from "./updates.ts";

const widgetIdParam = z.coerce.number().int().positive();

function stripDataUrlPrefix(base64OrDataUrl: string): string {
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/s.exec(base64OrDataUrl.trim());
  return match ? match[1] : base64OrDataUrl.trim();
}

function constantTimeMatch(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

function parseLines(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** Construct session-authenticated `/v1/admin` routes scoped to family memberships. */
export function adminRouter(database: PrismaClient, config: Config, auth: Auth): express.Router {
  const router = express.Router();
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });
  const smallJson = express.json({ limit: "128kb" });
  const largeJson = express.json({ limit: "12mb" });
  const updateJson = express.json({ limit: "24mb" });
  const rawImage = express.raw({ type: "image/*", limit: "10mb" });

  type AuthenticatedRequest = Request & { userId?: string };

  const requireAuth: RequestHandler = async (request, _response, next) => {
    try {
      const headers = new Headers();
      if (request.headers.cookie) headers.set("cookie", request.headers.cookie);
      const session = await auth.api.getSession({ headers });
      if (!session) throw new OperationError(401, "Authentication required");
      (request as AuthenticatedRequest).userId = session.user.id;
      next();
    } catch (error) {
      next(error);
    }
  };

  function authenticatedUserId(request: Request): string {
    const userId = (request as AuthenticatedRequest).userId;
    if (!userId) throw new OperationError(401, "Authentication required");
    return userId;
  }

  const requireFamilyAdmin: RequestHandler = async (request, _response, next) => {
    try {
      await requireAnyFamilyAdmin(database, authenticatedUserId(request));
      next();
    } catch (error) {
      next(error);
    }
  };

  router.get("/me", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    response.json(await getSessionMe(database, userId));
  });

  router.get("/widgets/catalog", requireAuth, (_request, response) => {
    response.json(defaultWidgetRegistry.list());
  });

  router.post("/pairing", requireAuth, reviewLimit, smallJson, async (request, response) => {
    if (request.get("origin") !== new URL(config.PUBLIC_BASE_URL).origin) {
      throw new OperationError(403, "Abra o painel da família para confirmar o código.");
    }
    response.json(await reviewPairing(database, auth, authenticatedUserId(request), request));
  });

  router.get("/devices", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    response.json(await listDevices(database, { userId, scopes: new Set() }));
  });

  router.post("/devices", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const input = z.object({ familyId: z.uuid(), name: z.string().trim().min(1).max(80) }).parse(request.body);
    await authorizeFamily(database, { userId, scopes: new Set() }, input.familyId, true);
    const result = await provisionDevice(database, input.familyId, input.name);
    await publishRevision(database, result.deviceId);
    response.status(201).json(result);
  });

  router.delete("/devices/:deviceId", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const id = z.uuid().parse(request.params.deviceId);
    const result = await database.device.updateMany({
      where: { id, family: { members: { some: { userId, role: "admin" } } } },
      data: { revoked: true }
    });
    if (!result.count) throw new OperationError(404, "Device not found");
    response.status(204).end();
  });

  router.get("/devices/:deviceId/state", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    response.json(await getDeviceState(database, { userId, scopes: new Set() }, deviceId));
  });

  router.post("/devices/:deviceId/live-preview", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    const input = z.object({ active: z.boolean() }).parse(request.body);
    await getDeviceState(database, { userId, scopes: new Set() }, deviceId);
    const lease = setLivePreview(deviceId, input.active);
    response.json({ deviceId, ...lease });
  });

  router.patch("/devices/:deviceId/settings", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    const input = deviceSettingsSchema.parse(request.body);
    response.json(await updateDeviceSettings(database, deviceId, input));
  });

  router.post("/devices/:deviceId/widgets", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    const input = contentInput.parse(request.body);
    const created = await createContent(database, deviceId, input);
    response.status(201).json(created);
  });

  router.patch("/devices/:deviceId/widgets/:widgetId", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    const widgetId = widgetIdParam.parse(request.params.widgetId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    const input = widgetPatchSchema.parse(request.body);
    response.json(await updateContent(database, deviceId, widgetId, input));
  });

  router.delete("/devices/:deviceId/widgets/:widgetId", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    const widgetId = widgetIdParam.parse(request.params.widgetId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    response.json(await removeContent(database, deviceId, widgetId));
  });

  router.post("/devices/:deviceId/photos", requireAuth, rawImage, largeJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);

    if (Buffer.isBuffer(request.body)) {
      const anchor = request.query.anchor ? cardAnchor.parse(String(request.query.anchor)) : "top-left";
      const created = await publishPhoto(database, deviceId, request.body, anchor);
      return response.status(201).json(created);
    }

    const body = z
      .object({
        filename: z.string().max(180).optional(),
        dataBase64: z.string().min(4).max(12_000_000),
        anchor: cardAnchor.optional()
      })
      .parse(request.body);
    const cleanBase64 = stripDataUrlPrefix(body.dataBase64);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
      throw new OperationError(400, "Invalid base64 image payload");
    }
    const created = await publishPhoto(database, deviceId, cleanBase64, body.anchor ?? "top-left");
    return response.status(201).json(created);
  });

  router.patch("/devices/:deviceId/photos/:photoId", requireAuth, smallJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    const photoId = z.uuid().parse(request.params.photoId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    const body = z.object({ anchor: cardAnchor }).parse(request.body);
    response.json(await updatePhotoAnchor(database, deviceId, photoId, body.anchor));
  });

  router.delete("/devices/:deviceId/photos/:photoId", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    const photoId = z.uuid().parse(request.params.photoId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId, true);
    response.json(await removePhoto(database, deviceId, photoId));
  });

  router.get("/devices/:deviceId/preview.png", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const deviceId = z.uuid().parse(request.params.deviceId);
    await authorizeDevice(database, { userId, scopes: new Set() }, deviceId);

    const query = z
      .object({
        photoIndex: z.coerce.number().int().min(0).max(7).default(0),
        widgetId: z.coerce.number().int().positive().optional(),
        page: z.string().min(1).max(48).optional(),
        detail: z.enum(["0", "1"]).optional()
      })
      .parse(request.query);

    const device = await database.device.findUniqueOrThrow({
      where: { id: deviceId },
      include: {
        photos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        widgets: { orderBy: [{ priority: "desc" }, { id: "asc" }] }
      }
    });

    const chosenPhoto = device.photos[query.photoIndex] ?? device.photos[0];
    const photoPixels = chosenPhoto ? Buffer.from(chosenPhoto.pixels) : Buffer.alloc(SCREEN_WIDTH * SCREEN_HEIGHT, 238);
    const photoAnchor = chosenPhoto?.anchor ?? "top-left";

    const now = Math.floor(Date.now() / 1000);
    const targetPage = query.page ?? device.currentPage;
    const selectedWidgets = query.widgetId
      ? device.widgets.filter(w => w.id === query.widgetId)
      : device.widgets
          .filter(w => w.page === targetPage && (!w.validFrom || w.validFrom <= now) && (!w.validUntil || w.validUntil > now))
          .slice(0, 1);

    if (query.widgetId && selectedWidgets.length === 0) {
      throw new OperationError(404, "Widget not found");
    }

    const cards = selectedWidgets.map(widget => {
      const lines = parseLines(widget.lines);
      const isDetail = query.detail === "1";
      const geometry = isDetail
        ? resolveDetailGeometry(lines, widget.anchor, photoAnchor)
        : resolveCardGeometry(
            widget.type as z.infer<typeof contentInput>["type"],
            widget.anchor,
            photoAnchor
          );
      return {
        widgetId: widget.id,
        photoIndex: query.photoIndex,
        flags: (widget.priority ? 2 : 0) | (isDetail ? 1 : 0),
        ...geometry,
        validFrom: widget.validFrom,
        validUntil: widget.validUntil,
        type: widget.type,
        title: widget.title,
        lines
      };
    });

    const png = await renderCardPreview(photoPixels, cards);
    response.set("Cache-Control", "no-store");
    response.type("image/png").send(png);
  });

  router.get("/families/:familyId/providers", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const familyId = z.uuid().parse(request.params.familyId);
    await authorizeFamily(database, { userId, scopes: new Set() }, familyId);
    response.json(await listFamilyProviders(database, config, familyId));
  });

  router.get("/families/:familyId/providers/:kind", requireAuth, async (request, response) => {
    const userId = authenticatedUserId(request);
    const familyId = z.uuid().parse(request.params.familyId);
    const kind = providerKindSchema.parse(request.params.kind);
    await authorizeFamily(database, { userId, scopes: new Set() }, familyId);
    const all = await listFamilyProviders(database, config, familyId);
    const match = all.find(item => item.kind === kind);
    if (!match) throw new OperationError(404, "Provider not found");
    response.json(match);
  });

  router.put("/families/:familyId/providers/:kind", requireAuth, largeJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const familyId = z.uuid().parse(request.params.familyId);
    const kind = providerKindSchema.parse(request.params.kind);
    await authorizeFamily(database, { userId, scopes: new Set() }, familyId, true);
    response.json(await upsertFamilyProvider(database, config, familyId, kind, request.body));
  });

  router.post("/families/:familyId/providers/:kind/sync", requireAuth, largeJson, async (request, response) => {
    const userId = authenticatedUserId(request);
    const familyId = z.uuid().parse(request.params.familyId);
    const kind = providerKindSchema.parse(request.params.kind);
    await authorizeFamily(database, { userId, scopes: new Set() }, familyId, true);
    const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
      ? (request.body as Record<string, unknown>)
      : undefined;
    response.json(await syncFamilyProvider(database, config, familyId, kind, body, { auth, userId }));
  });

  router.get("/updates", requireAuth, requireFamilyAdmin, async (request, response) => {
    let arch: string | undefined;
    if (request.query.arch !== undefined) {
      if (typeof request.query.arch !== "string") {
        throw new OperationError(400, "Invalid arch");
      }
      arch = archSchema.parse(request.query.arch);
    }
    response.json(await listReleases(database, arch));
  });

  router.post("/updates", requireAuth, requireFamilyAdmin, updateJson, async (request, response) => {
    const input = publishUpdateBodySchema.parse(request.body);
    const binary = decodeReleaseBase64(input.dataBase64);
    const created = await publishRelease(database, {
      arch: input.arch,
      version: input.version,
      binary,
      notes: input.notes
    });
    response.status(201).json(created);
  });

  router.delete("/updates/:arch/:version", requireAuth, requireFamilyAdmin, async (request, response) => {
    const arch = archSchema.parse(request.params.arch);
    const version = semverSchema.parse(request.params.version);
    await deleteRelease(database, arch, version);
    response.status(204).end();
  });

  return router;
}

/** Construct the authenticated SmartThings webhook router mounted at `/v1/signals/smartthings`. */
export function smartthingsWebhookRouter(database: PrismaClient, config: Config): express.Router {
  const router = express.Router();
  router.post("/", express.json({ limit: "64kb" }), async (request, response) => {
    const expectedSecret = config.SMARTTHINGS_WEBHOOK_SECRET;
    if (!expectedSecret) {
      throw new OperationError(503, "SMARTTHINGS_WEBHOOK_SECRET não configurado no servidor");
    }
    const bearer = request.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    const headerSecret = request.get("x-smartthings-secret") ?? bearer;
    if (!headerSecret || !constantTimeMatch(headerSecret, expectedSecret)) {
      throw new OperationError(401, "Invalid SmartThings webhook secret");
    }

    const payload = smartthingsPayloadSchema.parse(request.body);
    let familyId = payload.familyId;
    if (!familyId && !payload.deviceId) {
      const enabledConfigs = await database.providerConfig.findMany({
        where: { kind: "smartthings", enabled: true },
        select: { familyId: true }
      });
      if (enabledConfigs.length === 1) {
        familyId = enabledConfigs[0].familyId;
      } else {
        throw new OperationError(400, "Informe familyId ou deviceId no evento SmartThings");
      }
    }

    const signal = evaluateSmartThingsSignal(payload);
    const result = await applySmartThingsSignal(database, {
      familyId,
      deviceId: payload.deviceId,
      signal
    });
    response.json(result);
  });
  return router;
}
