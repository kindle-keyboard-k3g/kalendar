/**
 * @file router.ts
 * @purpose Mount the k4 Dashboard PWA routes, manifest, service worker, and self-hosted static assets.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { PrismaClient } from "../generated/client.ts";
import type { Config } from "../config.ts";
import { APP_CLIENT_JS } from "./client.ts";
import { APP_ICON_SVG, getAppIconPng, WEB_MANIFEST } from "./manifest.ts";
import { PWA_SHELL_HTML } from "./shell.ts";
import { STYLES_CSS } from "./styles.ts";
import { SERVICE_WORKER_JS } from "./sw.ts";

const require = createRequire(import.meta.url);
const lucideIconsDir = path.join(path.dirname(require.resolve("lucide-static/package.json")), "icons");
const fontsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/fonts");

const ALLOWED_FONTS = new Set(["Inter-400.ttf", "Inter-600.ttf", "Inter-700.ttf"]);

const ALLOWED_LUCIDE_ICONS = new Set([
  "activity.svg",
  "alarm-clock.svg",
  "alert-circle.svg",
  "alert-triangle.svg",
  "battery-charging.svg",
  "battery.svg",
  "bell.svg",
  "cake.svg",
  "calendar-days.svg",
  "calendar-range.svg",
  "check.svg",
  "chevron-left.svg",
  "chevron-right.svg",
  "clock.svg",
  "cloud-sun.svg",
  "cloud.svg",
  "compass.svg",
  "copy.svg",
  "eye-off.svg",
  "eye.svg",
  "folder.svg",
  "home.svg",
  "image.svg",
  "images.svg",
  "key-round.svg",
  "layers.svg",
  "list-check.svg",
  "lock.svg",
  "log-in.svg",
  "log-out.svg",
  "menu.svg",
  "message-square.svg",
  "pencil.svg",
  "plus.svg",
  "refresh-cw.svg",
  "shield-check.svg",
  "sliders-horizontal.svg",
  "smartphone.svg",
  "sparkles.svg",
  "trash-2.svg",
  "upload.svg",
  "users.svg",
  "wifi-off.svg",
  "wifi.svg",
  "x.svg",
  "zap.svg"
]);

function sanitizeSvg(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
}

/** Create the Express router serving the Dashboard PWA shell, manifest, SW, and self-hosted assets. */
export function createPwaRouter(_database: PrismaClient, _config: Config): express.Router {
  const router = express.Router();

  router.get("/", (_request, response) => {
    response.set("Cache-Control", "no-cache");
    response.type("text/html; charset=utf-8").send(PWA_SHELL_HTML);
  });

  router.get("/manifest.webmanifest", (_request, response) => {
    response.set("Cache-Control", "public, max-age=3600");
    response.type("application/manifest+json; charset=utf-8").send(JSON.stringify(WEB_MANIFEST, null, 2));
  });

  router.get("/sw.js", (_request, response) => {
    response.set("Cache-Control", "no-cache");
    response.type("application/javascript; charset=utf-8").send(SERVICE_WORKER_JS);
  });

  router.get("/assets/styles.css", (_request, response) => {
    response.set("Cache-Control", "public, max-age=3600");
    response.type("text/css; charset=utf-8").send(STYLES_CSS);
  });

  router.get("/assets/app.js", (_request, response) => {
    response.set("Cache-Control", "public, max-age=3600");
    response.type("application/javascript; charset=utf-8").send(APP_CLIENT_JS);
  });

  router.get("/assets/fonts/:file", async (request, response) => {
    const file = request.params.file;
    if (!ALLOWED_FONTS.has(file)) {
      return response.status(404).json({ error: "Font not found" });
    }
    const fontPath = path.resolve(fontsDir, file);
    if (!fontPath.startsWith(fontsDir + path.sep)) {
      return response.status(404).json({ error: "Font not found" });
    }
    const bytes = await readFile(fontPath);
    response.set("Cache-Control", "public, max-age=86400");
    return response.type("font/ttf").send(bytes);
  });

  router.get("/assets/icons/:file", async (request, response) => {
    const file = request.params.file;
    if (file === "app-icon.svg") {
      response.set("Cache-Control", "public, max-age=86400");
      return response.type("image/svg+xml; charset=utf-8").send(APP_ICON_SVG);
    }
    if (file === "app-icon-192.png") {
      const png = await getAppIconPng(192);
      response.set("Cache-Control", "public, max-age=86400");
      return response.type("image/png").send(png);
    }
    if (file === "app-icon-512.png") {
      const png = await getAppIconPng(512);
      response.set("Cache-Control", "public, max-age=86400");
      return response.type("image/png").send(png);
    }
    if (!ALLOWED_LUCIDE_ICONS.has(file)) {
      return response.status(404).json({ error: "Icon not found" });
    }
    const iconPath = path.resolve(lucideIconsDir, file);
    if (!iconPath.startsWith(lucideIconsDir + path.sep)) {
      return response.status(404).json({ error: "Icon not found" });
    }
    const svg = sanitizeSvg(await readFile(iconPath, "utf8"));
    response.set("Cache-Control", "public, max-age=86400");
    return response.type("image/svg+xml; charset=utf-8").send(svg);
  });

  router.get("/assets/{*path}", (_request, response) => {
    response.status(404).json({ error: "Asset not found" });
  });

  return router;
}
