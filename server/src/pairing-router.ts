/** Public device grant and session-bound household approval. Never return tokens to the dashboard. */
import express from "express";
import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { APIError } from "better-auth/api";
import { z } from "zod";
import type { Auth } from "./auth.ts";
import type { PrismaClient } from "./generated/client.ts";
import { CLIENT_ID, startCode, tokenRequest } from "./pairing-grant.ts";
import { authorizeFamily, OperationError } from "./repository.ts";

const reviewSchema = z.strictObject({
  userCode: z.string().trim().toUpperCase().regex(/^[A-HJ-NP-Z2-9]{4}[- ]?[A-HJ-NP-Z2-9]{4}$/).transform(s => s.replace(/[- ]/, "")),
  familyId: z.uuid(), name: z.string().trim().min(1).max(80).default("Kindle"),
  decision: z.enum(["approve", "deny"]), deviceId: z.uuid().optional()
});

function limit(max: number) {
  return rateLimit({ windowMs: 60_000, limit: max, standardHeaders: "draft-7", legacyHeaders: false,
    keyGenerator: request => request.socket.remoteAddress ?? "unknown",
    message: { error: "slow_down" } });
}

function grantError(error: unknown, response: Response) {
  if (!(error instanceof APIError)) throw error;
  const code = (error.body as { error?: string })?.error;
  return response.status(error.statusCode).json({ error: code ?? "invalid_grant" });
}

/** Create a small, uncached surface independent of the authenticated synchronization routes. */
export function pairingRouter(database: PrismaClient, auth: Auth) {
  const router = express.Router();
  router.use((_request, response, next) => {
    response.set({ "Cache-Control": "no-store", Pragma: "no-cache" });
    next();
  });
  router.use(express.json({ limit: "2kb" }), express.urlencoded({ extended: false, limit: "2kb" }));
  router.post("/code", limit(12), async (request, response) => {
    const body = z.strictObject({ client_id: z.literal(CLIENT_ID) }).parse(request.body);
    await database.deviceCode.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const result = await startCode(() => auth.api.deviceCode({ body }));
    response.json(result);
  });
  router.post("/token", limit(120), async (request, response) => {
    const body = tokenRequest.parse(request.body);
    try {
      response.json(await auth.api.kindleToken({ body }));
    } catch (error) {
      grantError(error, response);
    }
  });
  return router;
}

export const reviewLimit = limit(12);

/** Claim the code for this session and reserve the administrator's choice exactly once. */
export async function reviewPairing(database: PrismaClient, auth: Auth, userId: string, request: Request) {
  const { familyId, name, deviceId, decision, userCode } = reviewSchema.parse(request.body);
  await authorizeFamily(database, { userId, scopes: new Set() }, familyId, true);
  if (deviceId && !await database.device.count({ where: { id: deviceId, familyId, revoked: false } })) {
    throw new OperationError(404, "Aparelho indisponível");
  }
  const headers = new Headers({ cookie: request.headers.cookie ?? "" });
  try {
    const review = await auth.api.deviceVerify({ query: { user_code: userCode }, headers });
    if (review.client_id !== CLIENT_ID || review.status !== "pending") throw invalidCode();
    const reserved = await database.deviceCode.updateMany({
      where: { userCode, userId, status: "pending", familyId: null, expiresAt: { gt: new Date() } },
      data: { familyId, deviceName: name, targetId: deviceId }
    });
    if (!reserved.count) throw invalidCode();
    const act = decision === "approve" ? auth.api.deviceApprove : auth.api.deviceDeny;
    await act({ body: { userCode }, headers });
    return { approved: decision === "approve" };
  } catch (error) {
    if (error instanceof APIError) throw invalidCode();
    throw error;
  }
}

function invalidCode() {
  return new OperationError(400, "Código inválido, expirado ou já utilizado. Confira a tela do Kindle.");
}
