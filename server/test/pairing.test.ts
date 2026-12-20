/** Exercise the device grant over HTTP with a real Better Auth session and SQLite. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { hashPassword } from "better-auth/crypto";
import { createApp } from "../src/app.ts";
import { openDatabase } from "../src/database.ts";
import { provisionDevice, publishRevision } from "../src/repository.ts";

const client = { client_id: "k4-kindler" };
const grant_type = "urn:ietf:params:oauth:grant-type:device_code";

test("a family administrator pairs a Kindle once without granting a web session", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-pairing-"));
  const url = "file:" + path.join(directory, "test.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  t.after(async () => {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  const app = createApp(database, {
    DATABASE_URL: url, PUBLIC_BASE_URL: "http://localhost:3000", BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    ALLOW_INSECURE_DEMO: "1", PORT: 3000, LISTEN_HOST: "127.0.0.1"
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  const post = (route: string, data: object, cookie = "") => fetch(origin + route, {
    method: "POST", headers: { "Content-Type": "application/json", cookie, origin: "http://localhost:3000" },
    body: JSON.stringify(data)
  });
  const begin = async () => {
    const response = await post("/v1/pairing/code", client);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const result = await response.json();
    assert.ok(/^[A-Z2-9]{8}$/.test(result.user_code));
    assert.ok(/^[A-Za-z0-9]{40}$/.test(result.device_code));
    assert.equal(result.interval, 5);
    assert.equal(result.expires_in, 600);
    assert.equal(result.verification_uri, "http://localhost:3000/pair");
    return result;
  };
  const poll = (device_code: string) => post("/v1/pairing/token", { ...client, grant_type, device_code });
  const first = await begin();
  assert.equal((await (await poll(first.device_code)).json()).error, "authorization_pending");
  assert.equal((await (await poll(first.device_code)).json()).error, "slow_down");
  assert.equal((await post("/api/auth/device/token", { ...client, grant_type, device_code: first.device_code })).status, 404);
  assert.equal((await post("/api/auth/device/code", client)).status, 404);
  assert.equal((await post("/api/auth/k4/token", { ...client, grant_type, device_code: first.device_code })).status, 404);
  assert.equal((await post("/v1/admin/pairing", {})).status, 401);
  assert.equal((await post("/v1/pairing/code", { ...client, user_id: randomUUID() })).status, 400);
  const userId = randomUUID();
  const email = "pairing@example.test";
  const password = randomBytes(24).toString("hex");
  const now = new Date();
  await database.user.create({ data: { id: userId, name: "K4", email, emailVerified: true, createdAt: now, updatedAt: now } });
  await database.account.create({ data: { id: randomUUID(), accountId: userId, userId, providerId: "credential",
    password: await hashPassword(password), createdAt: now, updatedAt: now } });
  const family = await database.family.create({ data: { name: "Household", members: { create: { userId, role: "admin" } } } });
  const other = await database.family.create({ data: { name: "Other", members: { create: { userId, role: "member" } } } });
  const login = await post("/api/auth/sign-in/email", { email, password });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const review = (userCode: string, extra: object = {}) => post("/v1/admin/pairing", {
    familyId: family.id, name: "Cozinha", decision: "approve", userCode, ...extra
  }, cookie);
  const expired = await begin();
  await database.deviceCode.update({ where: { userCode: expired.user_code }, data: { expiresAt: new Date(0) } });
  assert.equal((await review(expired.user_code)).status, 400);
  assert.equal((await (await poll(expired.device_code)).json()).error, "expired_token");
  const denied = await begin();
  assert.equal((await review(denied.user_code, { familyId: other.id })).status, 403);
  assert.equal((await review(denied.user_code, { decision: "deny" })).status, 200);
  assert.equal((await (await poll(denied.device_code)).json()).error, "access_denied");
  const approved = await begin();
  const code = approved.user_code.toLowerCase().replace(/^(....)/, "$1-");
  const response = await review(code);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { approved: true });
  assert.ok((await review(code)).status >= 400);
  const responses = await Promise.all([poll(approved.device_code), poll(approved.device_code)]);
  const successes = responses.filter(result => result.ok);
  assert.equal(successes.length, 1);
  assert.equal(successes[0].headers.get("set-cookie"), null);
  assert.match(successes[0].headers.get("cache-control") ?? "", /no-store/);
  const issued = await successes[0].json();
  assert.deepEqual(Object.keys(issued).sort(), ["access_token", "device_id", "token_type"]);
  assert.equal(issued.token_type, "Bearer");
  assert.equal((await (await poll(approved.device_code)).json()).error, "invalid_grant");
  const deviceGet = (token: string, route = "/v1/device/bundle") => fetch(origin + route,
    { headers: { authorization: "Bearer " + token } });
  assert.equal((await deviceGet(issued.access_token)).status, 200);
  assert.equal((await deviceGet(issued.access_token, "/v1/admin/me")).status, 401);
  const renewal = await begin();
  const foreign = await provisionDevice(database, other.id, "Foreign");
  await publishRevision(database, foreign.deviceId);
  assert.equal((await review(renewal.user_code, { deviceId: foreign.deviceId })).status, 404);
  assert.equal((await review(renewal.user_code, { deviceId: issued.device_id })).status, 200);
  assert.equal((await deviceGet(issued.access_token)).status, 200);
  const replacement = await (await poll(renewal.device_code)).json();
  assert.equal(replacement.device_id, issued.device_id);
  assert.equal((await deviceGet(issued.access_token)).status, 401);
  assert.equal((await deviceGet(replacement.access_token)).status, 200);
  const revoked = await fetch(origin + "/v1/admin/devices/" + issued.device_id, { method: "DELETE", headers: { cookie } });
  assert.equal(revoked.status, 204);
  assert.equal((await deviceGet(replacement.access_token)).status, 401);
  const pending = await begin();
  assert.equal((await review(pending.user_code)).status, 200);
  await database.member.updateMany({ where: { userId }, data: { role: "member" } });
  assert.equal((await (await poll(pending.device_code)).json()).error, "access_denied");
});
