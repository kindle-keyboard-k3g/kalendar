/** Bind Better Auth's RFC 8628 one-time claim to a device-only Kalendar bearer token. */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { generateRandomString } from "better-auth/crypto";
import { deviceAuthorization, redeemDeviceCode } from "better-auth/plugins/device-authorization";
import { z } from "zod";
import type { PrismaClient } from "./generated/client.ts";
import { provisionDevice, publishRevision } from "./repository.ts";

export const CLIENT_ID = "k4-kindler";
export const INTERNAL_PATHS = ["/device/code", "/device/token", "/device", "/device/approve", "/device/deny", "/k4/token"];
export const tokenRequest = z.strictObject({
  grant_type: z.literal("urn:ietf:params:oauth:grant-type:device_code"),
  client_id: z.literal(CLIENT_ID),
  device_code: z.string().regex(/^[A-Za-z0-9]{40}$/)
});

const pending = new AsyncLocalStorage<string>();
const digest = (code: string) => createHash("sha256").update(code).digest("hex");

/** Return the random secret only to the initiating client. Better Auth persists its digest. */
export async function startCode<T extends { device_code: string }>(issue: () => Promise<T>) {
  const secret = generateRandomString(40, "a-z", "A-Z", "0-9");
  const result = await pending.run(digest(secret), issue);
  if (result.device_code !== digest(secret)) throw new Error("Device grant mismatch");
  return { ...result, device_code: secret };
}

function deny(): never {
  throw new APIError("BAD_REQUEST", { error: "access_denied", message: "Autorização indisponível" });
}

async function issueCredential(database: PrismaClient, grantId: string) {
  const binding = await database.deviceCode.findUnique({ where: { id: grantId } });
  if (!binding?.familyId || !binding.userId || !binding.deviceName) deny();
  const { familyId, userId, deviceName, targetId } = binding;
  return async () => database.$transaction(async tx => {
    const member = await tx.member.findUnique({ where: { familyId_userId: { familyId, userId } } });
    if (member?.role !== "admin") deny();
    if (targetId && !await tx.device.count({ where: { id: targetId, revoked: false, familyId } })) deny();
    const device = await provisionDevice(tx, familyId, deviceName, targetId ?? undefined);
    await publishRevision(tx, device.deviceId);
    return { access_token: device.token, device_id: device.deviceId, token_type: "Bearer" };
  }, { timeout: 30_000 });
}

/** Only internal API calls can issue codes, verify approvals and consume the grant. */
export function pairingPlugins(database: PrismaClient, baseUrl: string) {
  const authorization = deviceAuthorization({
    expiresIn: "10m", interval: "5s", verificationUri: new URL("/pair", baseUrl).href,
    validateClient: id => id === CLIENT_ID, generateDeviceCode: () => pending.getStore() ?? deny()
  });
  const kindleToken = createAuthEndpoint("/k4/token", { method: "POST", body: tokenRequest }, async ctx => {
    const claim = await redeemDeviceCode({
      ctx, deviceCode: digest(ctx.body.device_code),
      authorizeRedemption(record) {
        if (record.clientId !== CLIENT_ID) deny();
        return { ownershipWhere: { field: "clientId", value: CLIENT_ID }, context: undefined };
      },
      prepareRedemption: record => issueCredential(database, record.id)
    });
    return ctx.json(await claim.redemptionContext());
  });
  return [authorization, { id: "k4-device-grant", endpoints: { kindleToken } }] as const;
}
