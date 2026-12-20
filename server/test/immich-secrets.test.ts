import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDatabase } from "../src/database.ts";
import { provisionDevice } from "../src/repository.ts";
import { listFamilyProviders, upsertFamilyProvider, syncFamilyProvider } from "../src/providers/index.ts";

test("Immich secrets stay in family-scoped files, migrate on use and support one-off overrides", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-immich-"));
  const databaseUrl = "file:" + path.join(directory, "immich.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(databaseUrl);
  t.after(async () => { await database.$disconnect(); await rm(directory, { recursive: true, force: true }); });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe"
  });
  const config = { DATABASE_URL: databaseUrl, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    PUBLIC_BASE_URL: "https://k4.example.invalid", PORT: 3000, LISTEN_HOST: "127.0.0.1", ALLOW_INSECURE_DEMO: "0" as const };
  const family = await database.family.create({ data: { name: "Family one" } });
  const other = await database.family.create({ data: { name: "Family two" } });
  const device = await provisionDevice(database, family.id, "K4");
  const secrets = path.join(directory, "provider-secrets");
  const fakeKey = randomBytes(20).toString("hex");
  const oneOff = randomBytes(20).toString("hex");
  const settings = { url: "https://immich.example.invalid", deviceId: device.deviceId };
  const stored = await upsertFamilyProvider(database, config, family.id, "immich", { enabled: true, config: { ...settings, apiKey: fakeKey } });
  assert.equal(stored.config.apiKeyConfigured, true);
  assert.equal(JSON.stringify(stored).includes(fakeKey), false);
  const rows = () => database.providerConfig.findMany({ where: { kind: "immich" } });
  assert.equal(JSON.stringify(await rows()).includes(fakeKey), false);
  const files = await readdir(secrets);
  assert.equal(files.length, 1);
  assert.equal((await readFile(path.join(secrets, files[0]), "utf8")) === fakeKey, true);
  if (process.platform !== "win32") assert.equal((await stat(path.join(secrets, files[0]))).mode & 0o777, 0o600);

  const listed = await listFamilyProviders(database, config, family.id);
  assert.equal(listed.find(row => row.kind === "immich")?.config.apiKeyConfigured, true);
  const isolated = await listFamilyProviders(database, config, other.id);
  assert.equal(isolated.find(row => row.kind === "immich")?.config.apiKeyConfigured, false);
  await upsertFamilyProvider(database, config, family.id, "immich", { enabled: true, config: settings });
  assert.equal((await readdir(secrets)).length, 1);

  let expected = fakeKey;
  t.mock.method(globalThis, "fetch", async (_: unknown, init?: RequestInit) => {
    assert.equal(new Headers(init?.headers).get("x-api-key") === expected, true);
    return Response.json({ assets: { items: [] } });
  });
  await syncFamilyProvider(database, config, family.id, "immich");
  expected = oneOff;
  await assert.rejects(syncFamilyProvider(database, config, family.id, "immich", { url: "https://other.example.invalid" }), { status: 400 });
  await assert.rejects(upsertFamilyProvider(database, config, family.id, "immich", { enabled: true, config: { ...settings, url: "https://other.example.invalid" } }), { status: 400 });
  await syncFamilyProvider(database, config, family.id, "immich", { apiKey: oneOff });
  expected = fakeKey;
  await syncFamilyProvider(database, config, family.id, "immich");
  assert.equal((await readFile(path.join(secrets, files[0]), "utf8")) === fakeKey, true);

  // Simulate a row created before the secret file adapter was introduced.
  await database.providerConfig.update({ where: { familyId_kind: { familyId: family.id, kind: "immich" } },
    data: { configJson: JSON.stringify({ ...settings, apiKey: fakeKey }) } });
  await syncFamilyProvider(database, config, family.id, "immich");
  assert.equal(JSON.stringify(await rows()).includes(fakeKey), false);

  await upsertFamilyProvider(database, config, family.id, "immich", { enabled: true, config: { ...settings, apiKey: oneOff } });
  expected = oneOff;
  await syncFamilyProvider(database, config, family.id, "immich");
  const current = (await rows()).find(row => row.familyId === family.id)!;
  const ref = JSON.parse(current.configJson).secretRef;
  assert.equal((await readFile(path.join(secrets, `${family.id}.${ref}.key`), "utf8")) === oneOff, true);
  const forged = await upsertFamilyProvider(database, config, other.id, "immich", { enabled: true, config: { ...settings, secretRef: ref } });
  assert.equal(forged.config.apiKeyConfigured, false);
  await assert.rejects(syncFamilyProvider(database, config, other.id, "immich"), { status: 400 });
});
