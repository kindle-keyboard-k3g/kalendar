/**
 * @file pwa.test.ts
 * @purpose Verify Dashboard PWA routes, /login, /consent, self-hosted assets, path traversal rejection, and Craft Floor invariants.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { openDatabase } from "../src/database.ts";
import { createApp } from "../src/app.ts";
import { createPwaRouter } from "../src/pwa/router.ts";
import { loginPage, consentPage } from "../src/login-pages.ts";
import { PWA_SHELL_HTML } from "../src/pwa/shell.ts";
import { STYLES_CSS } from "../src/pwa/styles.ts";
import { SERVICE_WORKER_JS } from "../src/pwa/sw.ts";
import { runInNewContext } from "node:vm";

test("offline worker never serves a previous family's private response", async () => {
  const listeners = new Map<string, (event: any) => void>();
  const deleted: string[] = [];
  const self = {
    location: { origin: "https://k4.test" },
    clients: { claim: async () => {} },
    addEventListener: (kind: string, callback: (event: any) => void) => listeners.set(kind, callback)
  };
  const caches = {
    keys: async () => ["k4-data-v1", "other-app"],
    delete: async (key: string) => { deleted.push(key); },
    match: async () => new Response("private data from previous session")
  };
  runInNewContext(SERVICE_WORKER_JS, { self, caches, URL, Response, Headers, fetch: async () => { throw new Error("offline"); } });
  let activation: Promise<void> | undefined;
  listeners.get("activate")!({ waitUntil: (promise: Promise<void>) => { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ["k4-data-v1"]);
  let result: Promise<Response> | undefined;
  listeners.get("fetch")!({
    request: new Request("https://k4.test/v1/admin/me"),
    respondWith: (promise: Promise<Response>) => { result = promise; }
  });
  const response = await result!;
  assert.equal(response.status, 503);
  assert.equal((await response.json()).offline, true);
});

test("PWA routes, auth pages, self-hosted assets, and path traversal protections", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "k4-pwa-"));
  const url = "file:" + path.join(directory, "pwa.sqlite").replaceAll("\\", "/");
  const database = await openDatabase(url);
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe"
    });

    const config = {
      DATABASE_URL: url,
      PUBLIC_BASE_URL: "http://127.0.0.1:3000",
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
      PORT: 3000,
      LISTEN_HOST: "127.0.0.1",
      ALLOW_INSECURE_DEMO: "0" as const,
      ALLOW_INSECURE_HTTP: "1" as const
    };

    const app = createApp(database, config, { pwaRouter: createPwaRouter(database, config) });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>(resolve => server.once("listening", resolve));
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const origin = "http://127.0.0.1:" + address.port;

      const privateResponse = await fetch(origin + "/v1/admin/me");
      assert.equal(privateResponse.status, 401);
      assert.equal(privateResponse.headers.get("cache-control"), "no-store");

      // /login
      const loginResp = await fetch(origin + "/login");
      assert.equal(loginResp.status, 200);
      assert.match(loginResp.headers.get("content-type") ?? "", /text\/html/);
      const loginHtml = await loginResp.text();
      assert.ok(!loginHtml.includes('id="google-login"'));
      const paired = await fetch(origin + "/pair", { redirect: "manual" });
      assert.equal(paired.headers.get("location"), "/#devices");
      assert.ok(PWA_SHELL_HTML.includes('id="pair-device-form"'));
      assert.match(loginHtml, /href="\/assets\/styles\.css"/);
      assert.match(loginHtml, /for="email"/);
      assert.match(loginHtml, /for="password"/);
      assert.match(loginHtml, /\/api\/auth\/sign-in\/email/);

      // /consent
      const consentResp = await fetch(origin + "/consent?client_id=test&scope=device:read");
      assert.equal(consentResp.status, 200);
      assert.match(consentResp.headers.get("content-type") ?? "", /text\/html/);
      const consentHtml = await consentResp.text();
      assert.match(consentHtml, /href="\/assets\/styles\.css"/);
      assert.match(consentHtml, /Autorizar/);
      assert.match(consentHtml, /Negar acesso/);
      assert.match(consentHtml, /\/api\/auth\/oauth2\/consent/);

      // / (PWA shell)
      const rootResp = await fetch(origin + "/");
      assert.equal(rootResp.status, 200);
      assert.match(rootResp.headers.get("content-type") ?? "", /text\/html/);
      const rootHtml = await rootResp.text();
      assert.match(rootHtml, /manifest\.webmanifest/);
      assert.match(rootHtml, /Painel e Editor/);
      assert.match(rootHtml, /Fotos e Provedores/);
      assert.match(rootHtml, /Energia e Casa/);
      assert.match(rootHtml, /Aparelhos e Família/);

      // /manifest.webmanifest
      const manifestResp = await fetch(origin + "/manifest.webmanifest");
      assert.equal(manifestResp.status, 200);
      assert.match(manifestResp.headers.get("content-type") ?? "", /application\/manifest\+json/);
      const manifest = await manifestResp.json();
      assert.equal(manifest.display, "standalone");
      assert.equal(manifest.theme_color, "#164d45");
      assert.equal(manifest.background_color, "#f6f7f2");
      assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

      // /sw.js
      const swResp = await fetch(origin + "/sw.js");
      assert.equal(swResp.status, 200);
      assert.match(swResp.headers.get("content-type") ?? "", /javascript/);
      const swJs = await swResp.text();
      assert.match(swJs, /SHELL_CACHE/);
      assert.match(swJs, /\/v1\/admin\//);

      // /assets/styles.css & /assets/app.js
      const cssResp = await fetch(origin + "/assets/styles.css");
      assert.equal(cssResp.status, 200);
      assert.match(cssResp.headers.get("content-type") ?? "", /text\/css/);
      const cssText = await cssResp.text();
      assert.match(cssText, /--bg:\s*#f6f7f2/);
      assert.match(cssText, /--accent:\s*#164d45/);
      assert.match(cssText, /tabular-nums/);

      const appJsResp = await fetch(origin + "/assets/app.js");
      assert.equal(appJsResp.status, 200);
      assert.match(appJsResp.headers.get("content-type") ?? "", /javascript/);
      assert.match(await appJsResp.text(), /preview\.png/);

      // /assets/fonts/Inter-400.ttf
      const fontResp = await fetch(origin + "/assets/fonts/Inter-400.ttf");
      assert.equal(fontResp.status, 200);
      const fontBytes = Buffer.from(await fontResp.arrayBuffer());
      assert.ok(fontBytes.byteLength > 50_000);

      // /assets/icons/cake.svg + app icons
      const cakeResp = await fetch(origin + "/assets/icons/cake.svg");
      assert.equal(cakeResp.status, 200);
      assert.match(cakeResp.headers.get("content-type") ?? "", /image\/svg\+xml/);
      const cakeSvg = await cakeResp.text();
      assert.match(cakeSvg, /<svg/);
      assert.doesNotMatch(cakeSvg, /<script/i);

      const icon192Resp = await fetch(origin + "/assets/icons/app-icon-192.png");
      assert.equal(icon192Resp.status, 200);
      assert.equal(icon192Resp.headers.get("content-type"), "image/png");
      const meta192 = await sharp(Buffer.from(await icon192Resp.arrayBuffer())).metadata();
      assert.equal(meta192.width, 192);
      assert.equal(meta192.height, 192);

      // Path traversal & non-allowlisted asset rejections
      for (const badPath of [
        "/assets/fonts/..%2f..%2fpackage.json",
        "/assets/fonts/Arial.ttf",
        "/assets/icons/..%2fpackage.json",
        "/assets/icons/nonexistent.svg",
        "/assets/icons/app.ts",
        "/assets/unknown.txt"
      ]) {
        const badResp = await fetch(origin + badPath);
        assert.equal(badResp.status, 404, `Expected 404 for ${badPath}`);
      }
    } finally {
      server.close();
    }
  } finally {
    await database.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});

test("Craft Floor static invariants across login, consent, shell, and CSS", () => {
  const htmlDocs = [loginPage, consentPage, PWA_SHELL_HTML];
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  for (const html of htmlDocs) {
    // Zero emoji icons
    assert.equal(emojiRegex.test(html), false, "HTML must not contain emoji stand-in icons");
    // Zero decorative section numbers (01 / 02 / 03)
    assert.equal(/>\s*0[1-4]\s*</.test(html), false, "HTML must not contain decorative 01/02/03 section labels");
    // Zero kickers/eyebrows classes
    assert.equal(/class="[^"]*(kicker|eyebrow)[^"]*"/i.test(html), false);
    // Zero unlabelled inputs (every non-hidden input has matching label or aria-label)
    const inputIds = [...html.matchAll(/<input\b[^>]*id="([^"]+)"[^>]*>/g)]
      .filter(m => !/type="hidden"/.test(m[0]) && !/type="checkbox"/.test(m[0]))
      .map(m => m[1]);
    for (const id of inputIds) {
      assert.ok(
        html.includes(`for="${id}"`) || new RegExp(`id="${id}"[^>]*aria-label=`).test(html),
        `Input #${id} must have an explicit <label for="${id}"> or aria-label`
      );
    }
  }

  // CSS checks: no gradient text, no thick side-tab borders, required tokens present
  assert.equal(/background-clip:\s*text/i.test(STYLES_CSS), false);
  assert.equal(/border-(left|right):\s*[2-9]px/i.test(STYLES_CSS), false);
  assert.match(STYLES_CSS, /::selection/);
  assert.match(STYLES_CSS, /:focus-visible/);
  assert.match(STYLES_CSS, /prefers-reduced-motion/);
});
