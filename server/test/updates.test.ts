/**
 * @file updates.test.ts
 * @purpose Verify semver logic, release validation, admin/device HTTP update endpoints, and admin CLI publish-update.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hashPassword } from "better-auth/crypto";
import { openDatabase } from "../src/database.ts";
import { createApp } from "../src/app.ts";
import { OperationError, provisionDevice } from "../src/repository.ts";
import {
  archSchema,
  compareSemver,
  decodeReleaseBase64,
  MAX_BINARY_BYTES,
  parseSemver,
  publishRelease,
  semverSchema
} from "../src/updates.ts";

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

test("semver and release validation rules", () => {
  assert.deepEqual(parseSemver("1.10.0"), { major: 1, minor: 10, patch: 0 });
  assert.deepEqual(parseSemver("0.0.0"), { major: 0, minor: 0, patch: 0 });
  assert.equal(compareSemver("1.10.0", "1.2.0"), 1);
  assert.equal(compareSemver("1.2.0", "1.10.0"), -1);
  assert.equal(compareSemver("2.0.0", "1.99.99"), 1);
  assert.equal(compareSemver("1.2.3", "1.2.3"), 0);

  for (const badVersion of ["", "1.2", "1.2.3.4", "01.0.0", "1.02.0", "v1.2.3", "1.2.3-rc1"]) {
    assert.equal(semverSchema.safeParse(badVersion).success, false, `Expected ${badVersion} to be rejected`);
  }

  for (const goodArch of ["kindle5", "kindle", "linux-x86_64", "host_1"]) {
    assert.equal(archSchema.safeParse(goodArch).success, true);
  }
  for (const badArch of ["", "Kindle5", "a/b", "../etc", "a".repeat(33)]) {
    assert.equal(archSchema.safeParse(badArch).success, false, `Expected ${badArch} to be rejected`);
  }

  assert.throws(() => decodeReleaseBase64(""), OperationError);
  assert.throws(() => decodeReleaseBase64("not!base64"), OperationError);
  assert.throws(() => decodeReleaseBase64("YWJjZA==="), OperationError);
  assert.deepEqual(decodeReleaseBase64(Buffer.from("hello").toString("base64")), Buffer.from("hello"));
});

test("decodeReleaseBase64 handles realistic 6 MiB and max 16 MiB payloads without RangeError", () => {
  const sixMib = Buffer.alloc(6 * 1024 * 1024, 0x7f);
  const decodedSixMib = decodeReleaseBase64(sixMib.toString("base64"));
  assert.equal(decodedSixMib.length, sixMib.length);

  const exactMax = Buffer.alloc(MAX_BINARY_BYTES, 0x41);
  const decodedMax = decodeReleaseBase64(exactMax.toString("base64"));
  assert.equal(decodedMax.length, MAX_BINARY_BYTES);

  const overMax = Buffer.alloc(MAX_BINARY_BYTES + 1, 0x41);
  assert.throws(
    () => decodeReleaseBase64(overMax.toString("base64")),
    (error: unknown) => error instanceof OperationError && error.status === 400
  );
});

test("HTTP update distribution lifecycle, auth, semver selection, and admin CLI", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-updates-test-"));
  const url = "file:" + path.join(directory, "test.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  const betterAuthSecret = randomBytes(48).toString("hex");
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe"
    });

    const family = await database.family.create({ data: { name: "Updates Family" } });
    const adminId = randomUUID();
    const memberId = randomUUID();
    const passwordHash = await hashPassword("SyntheticPassword!123");

    await database.user.createMany({
      data: [
        {
          id: adminId,
          name: "Admin",
          email: "admin@example.invalid",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date()
        },
        {
          id: memberId,
          name: "Member",
          email: "member@example.invalid",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ]
    });
    await database.account.createMany({
      data: [
        {
          id: randomUUID(),
          accountId: adminId,
          providerId: "credential",
          userId: adminId,
          password: passwordHash,
          createdAt: new Date(),
          updatedAt: new Date()
        },
        {
          id: randomUUID(),
          accountId: memberId,
          providerId: "credential",
          userId: memberId,
          password: passwordHash,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ]
    });
    await database.member.createMany({
      data: [
        { userId: adminId, familyId: family.id, role: "admin" },
        { userId: memberId, familyId: family.id, role: "member" }
      ]
    });

    const activeDevice = await provisionDevice(database, family.id, "Kindle Active");
    const revokedDevice = await provisionDevice(database, family.id, "Kindle Revoked");
    await database.device.update({ where: { id: revokedDevice.deviceId }, data: { revoked: true } });

    await assert.rejects(
      () => publishRelease(database, { arch: "kindle5", version: "1.0.0", binary: Buffer.alloc(0) }),
      (error: unknown) => error instanceof OperationError && error.status === 400
    );
    await assert.rejects(
      () => publishRelease(database, { arch: "kindle5", version: "1.0.0", binary: Buffer.alloc(MAX_BINARY_BYTES + 1) }),
      (error: unknown) => error instanceof OperationError && error.status === 400
    );

    const app = createApp(database, {
      DATABASE_URL: url,
      PUBLIC_BASE_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: betterAuthSecret,
      PORT: 3000,
      LISTEN_HOST: "127.0.0.1",
      ALLOW_INSECURE_DEMO: "1"
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>(resolve => server.once("listening", resolve));
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const origin = "http://127.0.0.1:" + address.port;

      // Unauthenticated device and admin checks
      assert.equal((await fetch(origin + "/v1/device/update/manifest")).status, 401);
      assert.equal((await fetch(origin + "/v1/device/update/artifact")).status, 401);
      assert.equal(
        (await fetch(origin + "/v1/device/update/manifest", { headers: { Authorization: "Bearer invalid-token" } })).status,
        401
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/manifest", { headers: { Authorization: "Bearer " + revokedDevice.token } })).status,
        401
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/artifact", { headers: { Authorization: "Bearer " + revokedDevice.token } })).status,
        401
      );
      assert.equal((await fetch(origin + "/v1/admin/updates")).status, 401);
      assert.equal((await fetch(origin + "/v1/admin/updates", { method: "POST" })).status, 401);
      assert.equal((await fetch(origin + "/v1/admin/updates/kindle5/1.0.0", { method: "DELETE" })).status, 401);

      async function signIn(email: string): Promise<string> {
        const res = await fetch(origin + "/api/auth/sign-in/email", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
          body: JSON.stringify({ email, password: "SyntheticPassword!123" })
        });
        assert.equal(res.status, 200);
        const cookie = res.headers.get("set-cookie");
        assert.ok(cookie);
        return cookie;
      }

      const memberCookie = await signIn("member@example.invalid");
      const adminCookie = await signIn("admin@example.invalid");

      // Non-admin family member must receive 403
      assert.equal(
        (await fetch(origin + "/v1/admin/updates", { headers: { Cookie: memberCookie } })).status,
        403
      );
      assert.equal(
        (
          await fetch(origin + "/v1/admin/updates", {
            method: "POST",
            headers: { Cookie: memberCookie, Origin: "http://localhost:3000", "Content-Type": "application/json" },
            body: JSON.stringify({ arch: "kindle5", version: "1.0.0", dataBase64: Buffer.from("x").toString("base64") })
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(origin + "/v1/admin/updates/kindle5/1.0.0", {
            method: "DELETE",
            headers: { Cookie: memberCookie, Origin: "http://localhost:3000" }
          })
        ).status,
        403
      );

      const adminHeaders = {
        Cookie: adminCookie,
        Origin: "http://localhost:3000",
        "Content-Type": "application/json"
      };

      // Admin input validation (400)
      for (const badBody of [
        { arch: "BAD_ARCH", version: "1.0.0", dataBase64: Buffer.from("a").toString("base64") },
        { arch: "kindle5", version: "01.0.0", dataBase64: Buffer.from("a").toString("base64") },
        { arch: "kindle5", version: "1.0.0-beta", dataBase64: Buffer.from("a").toString("base64") },
        { arch: "kindle5", version: "1.0.0", dataBase64: "not-valid-base64!" },
        { arch: "kindle5", version: "1.0.0", dataBase64: Buffer.from("a").toString("base64"), notes: "n".repeat(2001) }
      ]) {
        const res = await fetch(origin + "/v1/admin/updates", {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify(badBody)
        });
        assert.equal(res.status, 400);
      }

      // Publish 1.2.0, 1.10.0, 1.3.0 for kindle5 and 2.0.0 for kindle
      const bin120 = Buffer.from("ELF-kindle5-1.2.0-payload");
      const bin1100 = Buffer.from("ELF-kindle5-1.10.0-payload");
      const bin130 = Buffer.from("ELF-kindle5-1.3.0-payload");
      const binKindle200 = Buffer.from("ELF-kindle-2.0.0-payload");

      const postRelease = (arch: string, version: string, bytes: Buffer, notes?: string) =>
        fetch(origin + "/v1/admin/updates", {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({ arch, version, dataBase64: bytes.toString("base64"), notes })
        });

      const created120Res = await postRelease("kindle5", "1.2.0", bin120, "Initial 1.2.0");
      assert.equal(created120Res.status, 201);
      const created120 = await created120Res.json();
      assert.equal(created120.arch, "kindle5");
      assert.equal(created120.version, "1.2.0");
      assert.equal(created120.sha256, sha256Hex(bin120));
      assert.equal(created120.size, bin120.length);
      assert.equal(created120.notes, "Initial 1.2.0");
      assert.equal("binary" in created120, false);

      // Duplicate (arch, version) -> 409
      assert.equal((await postRelease("kindle5", "1.2.0", bin120)).status, 409);

      assert.equal((await postRelease("kindle5", "1.10.0", bin1100, "Latest 1.10.0")).status, 201);
      assert.equal((await postRelease("kindle5", "1.3.0", bin130)).status, 201);
      assert.equal((await postRelease("kindle", "2.0.0", binKindle200)).status, 201);

      // List releases (metadata only)
      const listAll = await (await fetch(origin + "/v1/admin/updates", { headers: { Cookie: adminCookie } })).json();
      assert.equal(listAll.length, 4);
      for (const item of listAll) {
        assert.equal("binary" in item, false);
        assert.equal("dataBase64" in item, false);
      }
      const listK5 = await (
        await fetch(origin + "/v1/admin/updates?arch=kindle5", { headers: { Cookie: adminCookie } })
      ).json();
      assert.deepEqual(
        listK5.map((item: { version: string }) => item.version),
        ["1.10.0", "1.3.0", "1.2.0"]
      );
      assert.equal(
        (await fetch(origin + "/v1/admin/updates?arch=BAD!", { headers: { Cookie: adminCookie } })).status,
        400
      );

      // Device manifest checks (1.10.0 must beat 1.3.0 and 1.2.0)
      const deviceHeaders = { Authorization: "Bearer " + activeDevice.token };
      const manifestDefaultRes = await fetch(origin + "/v1/device/update/manifest", { headers: deviceHeaders });
      assert.equal(manifestDefaultRes.status, 200);
      assert.equal(manifestDefaultRes.headers.get("etag"), `"${sha256Hex(bin1100)}"`);
      assert.equal(manifestDefaultRes.headers.get("cache-control"), "private, no-cache");
      const manifestDefault = await manifestDefaultRes.json();
      assert.equal(manifestDefault.version, "1.10.0");
      assert.equal(manifestDefault.arch, "kindle5");
      assert.equal(manifestDefault.sha256, sha256Hex(bin1100));
      assert.equal(manifestDefault.size, bin1100.length);
      assert.equal(manifestDefault.url, "/v1/device/update/artifact?arch=kindle5&version=1.10.0");
      assert.equal(manifestDefault.notes, "Latest 1.10.0");
      assert.ok(Date.parse(manifestDefault.publishedAt) > 0);

      // X-K4-Arch header and query parameter override
      const manifestHeaderArch = await fetch(origin + "/v1/device/update/manifest", {
        headers: { ...deviceHeaders, "X-K4-Arch": "kindle" }
      });
      assert.equal(manifestHeaderArch.status, 200);
      assert.equal((await manifestHeaderArch.json()).version, "2.0.0");

      assert.equal(
        (await fetch(origin + "/v1/device/update/manifest?arch=BAD!", { headers: deviceHeaders })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/manifest", { headers: { ...deviceHeaders, "X-K4-Arch": "BAD!" } })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/manifest?arch=linux-x86_64", { headers: deviceHeaders })).status,
        404
      );

      // Device artifact download (latest default and explicit version)
      const artifactLatestRes = await fetch(origin + "/v1/device/update/artifact?arch=kindle5", {
        headers: deviceHeaders
      });
      assert.equal(artifactLatestRes.status, 200);
      assert.equal(artifactLatestRes.headers.get("content-type"), "application/octet-stream");
      assert.equal(artifactLatestRes.headers.get("content-length"), String(bin1100.length));
      assert.equal(artifactLatestRes.headers.get("etag"), `"${sha256Hex(bin1100)}"`);
      assert.equal(artifactLatestRes.headers.get("x-k4-sha256"), sha256Hex(bin1100));
      assert.equal(artifactLatestRes.headers.get("x-k4-version"), "1.10.0");
      assert.equal(artifactLatestRes.headers.get("cache-control"), "private, no-cache");
      assert.deepEqual(Buffer.from(await artifactLatestRes.arrayBuffer()), bin1100);

      const artifactExplicitRes = await fetch(origin + "/v1/device/update/artifact?arch=kindle5&version=1.2.0", {
        headers: deviceHeaders
      });
      assert.equal(artifactExplicitRes.status, 200);
      assert.equal(artifactExplicitRes.headers.get("x-k4-version"), "1.2.0");
      assert.deepEqual(Buffer.from(await artifactExplicitRes.arrayBuffer()), bin120);

      assert.equal(
        (await fetch(origin + "/v1/device/update/artifact?arch=BAD!", { headers: deviceHeaders })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/artifact?arch=kindle5&version=1.2", { headers: deviceHeaders })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/artifact?arch=kindle5&version=9.9.9", { headers: deviceHeaders })).status,
        404
      );
      assert.equal(
        (await fetch(origin + "/v1/device/update/artifact?arch=linux-x86_64", { headers: deviceHeaders })).status,
        404
      );

      // Delete 1.10.0 -> 204, second delete -> 404, manifest falls back to 1.3.0
      assert.equal(
        (await fetch(origin + "/v1/admin/updates/BAD!/1.10.0", { method: "DELETE", headers: adminHeaders })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/admin/updates/kindle5/1.2", { method: "DELETE", headers: adminHeaders })).status,
        400
      );
      assert.equal(
        (await fetch(origin + "/v1/admin/updates/kindle5/1.10.0", { method: "DELETE", headers: adminHeaders })).status,
        204
      );
      assert.equal(
        (await fetch(origin + "/v1/admin/updates/kindle5/1.10.0", { method: "DELETE", headers: adminHeaders })).status,
        404
      );
      const manifestAfterDelete = await (
        await fetch(origin + "/v1/device/update/manifest?arch=kindle5", { headers: deviceHeaders })
      ).json();
      assert.equal(manifestAfterDelete.version, "1.3.0");

      // CLI publish-update
      const cliBinaryPath = path.join(directory, "k4-kindler-linux");
      const cliBytes = Buffer.from("ELF-linux-x86_64-1.4.0");
      await writeFile(cliBinaryPath, cliBytes);
      const cliOut = execFileSync(process.execPath, ["--experimental-strip-types", "src/admin.ts", "publish-update"], {
        env: {
          ...process.env,
          DATABASE_URL: url,
          BETTER_AUTH_SECRET: betterAuthSecret,
          PUBLIC_BASE_URL: "http://localhost:3000",
          ALLOW_INSECURE_DEMO: "1",
          UPDATE_ARCH: "linux-x86_64",
          UPDATE_VERSION: "1.4.0",
          UPDATE_FILE: cliBinaryPath,
          UPDATE_NOTES: "CLI release"
        },
        encoding: "utf8",
        stdio: "pipe"
      });
      const cliMeta = JSON.parse(cliOut.trim());
      assert.equal(cliMeta.arch, "linux-x86_64");
      assert.equal(cliMeta.version, "1.4.0");
      assert.equal(cliMeta.sha256, sha256Hex(cliBytes));
      assert.equal(cliMeta.size, cliBytes.length);
      assert.equal(cliMeta.notes, "CLI release");

      const linuxManifestRes = await fetch(origin + "/v1/device/update/manifest?arch=linux-x86_64", {
        headers: deviceHeaders
      });
      assert.equal(linuxManifestRes.status, 200);
      assert.equal((await linuxManifestRes.json()).version, "1.4.0");

      const linuxArtifactRes = await fetch(origin + "/v1/device/update/artifact?arch=linux-x86_64", {
        headers: deviceHeaders
      });
      assert.equal(linuxArtifactRes.status, 200);
      assert.deepEqual(Buffer.from(await linuxArtifactRes.arrayBuffer()), cliBytes);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  } finally {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
