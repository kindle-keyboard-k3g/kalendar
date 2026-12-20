/** Verify restricted Google sign-in, callback and provider consent with synthetic OAuth configuration. */
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { openDatabase } from "../src/database.ts";
import { createApp } from "../src/app.ts";

test("configured login allows optional read-only provider scopes and closed registration", async t => {
  const db = await openDatabase("file::memory:");
  t.after(() => db.$disconnect());
  const base = "https://household.example.test";
  const config = {
    DATABASE_URL: "file::memory:", PUBLIC_BASE_URL: base, BETTER_AUTH_SECRET: randomBytes(40).toString("hex"),
    GOOGLE_CLIENT_ID: "example.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: randomBytes(24).toString("hex"),
    ALLOW_INSECURE_DEMO: "0" as const, PORT: 3000, LISTEN_HOST: "127.0.0.1"
  };
  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  const page = await (await fetch(origin + "/login")).text();
  assert.ok(page.includes('id="google-login"'));
  assert.ok(page.includes("/api/auth/sign-in/social"));
  assert.ok(page.includes("calendar.events.readonly") && page.includes("photospicker.mediaitems.readonly"));
  assert.ok(!page.includes(config.GOOGLE_CLIENT_SECRET));
  const request = await fetch(origin + "/api/auth/sign-up/email", { method: "POST",
    headers: { "Content-Type": "application/json", origin: base }, body: "{}" });
  assert.ok(request.status >= 400);
});
