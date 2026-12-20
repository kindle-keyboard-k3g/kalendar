/**
 * @file manifest.ts
 * @purpose Provide the PWA web app manifest and generated PNG/SVG app icons.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import sharp from "sharp";

export const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="Kalendar">
  <rect width="64" height="64" rx="14" fill="#164d45"/>
  <rect x="11" y="9" width="42" height="46" rx="6" fill="#f6f7f2"/>
  <rect x="16" y="15" width="22" height="14" rx="3" fill="#164d45"/>
  <rect x="16" y="34" width="32" height="4" rx="2" fill="#8fa69d"/>
  <rect x="16" y="42" width="24" height="4" rx="2" fill="#c5d3cd"/>
  <circle cx="32" cy="51.5" r="1.75" fill="#142b27"/>
</svg>`;

const pngCache = new Map<number, Buffer>();

/** Rasterize and cache the PNG app icon at 192px or 512px using sharp. */
export async function getAppIconPng(size: 192 | 512): Promise<Buffer> {
  const existing = pngCache.get(size);
  if (existing) return existing;
  const png = await sharp(Buffer.from(APP_ICON_SVG)).resize(size, size).png().toBuffer();
  pngCache.set(size, png);
  return png;
}

export const WEB_MANIFEST = {
  name: "Kindle Kalendar — Porta-Retratos Familiar",
  short_name: "Kalendar",
  description: "Painel familiar para organizar fotos, balões e energia do Kindle e-ink.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  lang: "pt-BR",
  theme_color: "#164d45",
  background_color: "#f6f7f2",
  icons: [
    {
      src: "/assets/icons/app-icon.svg",
      sizes: "any",
      type: "image/svg+xml",
      purpose: "any"
    },
    {
      src: "/assets/icons/app-icon-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any maskable"
    },
    {
      src: "/assets/icons/app-icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any maskable"
    }
  ]
} as const;
