/**
 * @file render.test.ts
 * @purpose Verify grayscale photo, Liquid Glass shader, outer corner preservation, CardAnchor placement, and preview PNGs.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { SCREEN_WIDTH, SCREEN_HEIGHT } from "../src/bundle.ts";
import { CARD_INSET, DETAIL_MAX_HEIGHT, DETAIL_MAX_WIDTH } from "../src/design.ts";
import { renderPhoto, renderCard, renderCardPreview } from "../src/render.ts";
import { resolveCardGeometry, resolveDetailGeometry, renderVariants } from "../src/content.ts";

test("render photo and card with a safe 16-level grayscale palette and preserved outer corners", async () => {
  assert.equal(CARD_INSET, 4);
  const photograph = await renderPhoto("demo/01-familia.jpg");
  assert.equal(photograph.length, SCREEN_WIDTH * SCREEN_HEIGHT);
  assert.ok(photograph.every(value => value % 17 === 0));

  const geometry = resolveCardGeometry("agenda", "top-left", "top-left");
  const card = await renderCard(photograph, {
    widgetId: 1,
    photoIndex: 0,
    flags: 0,
    ...geometry,
    validFrom: 0,
    validUntil: 0,
    type: "agenda",
    title: "09:30",
    lines: ["Dentista"]
  });

  assert.equal(card.pixels.length, geometry.width * geometry.height);
  assert.ok(card.pixels.every(value => value % 17 === 0));

  // Verify dark ink text and light glass exist inside the card
  const minPixel = Math.min(...card.pixels);
  const maxPixel = Math.max(...card.pixels);
  assert.ok(minPixel <= 34, `Expected crisp dark ink <= 34, got ${minPixel}`);
  assert.ok(maxPixel >= 204, `Expected bright glass highlight >= 204, got ${maxPixel}`);

  // Verify outermost 3x3 corner pixels remain bit-for-bit identical to original photograph
  const corners = [
    [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2],
    [geometry.width - 1, 0], [geometry.width - 2, 0], [geometry.width - 1, 1],
    [0, geometry.height - 1], [1, geometry.height - 1], [0, geometry.height - 2],
    [geometry.width - 1, geometry.height - 1], [geometry.width - 2, geometry.height - 1], [geometry.width - 1, geometry.height - 2]
  ];
  for (const [cx, cy] of corners) {
    const actual = card.pixels[cy * geometry.width + cx];
    const expected = photograph[(geometry.top + cy) * SCREEN_WIDTH + (geometry.left + cx)];
    assert.equal(actual, expected, `Outer corner (${cx},${cy}) modified: expected ${expected}, got ${actual}`);
  }
});

test("CardAnchor placement and bounded detail sheet geometry", async () => {
  const tl = resolveCardGeometry("weather", "auto", "top-left");
  const tr = resolveCardGeometry("weather", "top-right", "top-left");
  const bl = resolveCardGeometry("weather", "bottom-left", "top-left");
  const br = resolveCardGeometry("weather", "bottom-right", "top-left");

  assert.ok(tl.left < tr.left && tl.top === tr.top);
  assert.ok(bl.left === tl.left && bl.top > tl.top);
  assert.ok(br.left === tr.left && br.top === bl.top);
  assert.ok(br.left + br.width <= SCREEN_WIDTH && br.top + br.height <= SCREEN_HEIGHT);

  const weekend = resolveCardGeometry("weekend", "top-left", "top-left");
  assert.equal(weekend.width, 374);
  assert.equal(weekend.height, 374);

  const detail = resolveDetailGeometry(Array.from({ length: 12 }, (_, idx) => `Item ${idx + 1}`), "bottom-right", "top-left");
  assert.ok(detail.width <= DETAIL_MAX_WIDTH);
  assert.ok(detail.height <= DETAIL_MAX_HEIGHT);
  assert.ok(detail.left + detail.width <= SCREEN_WIDTH);
  assert.ok(detail.top + detail.height <= SCREEN_HEIGHT);
});

test("renderCardPreview outputs a valid 600x800 16-level quantized PNG and renderVariants stays bounded", async () => {
  const photo = await renderPhoto("demo/02-passeio.jpg");
  const variants = await renderVariants(photo, 0, {
    id: 10,
    deviceId: "dev",
    page: "home",
    type: "weekend",
    title: "Fim de semana",
    lines: JSON.stringify(["SÁBADO", "12:00", "Almoço em família", "DOMINGO", "09:00", "Parque"]),
    priority: true,
    validFrom: 0,
    validUntil: 0,
    anchor: "top-left"
  }, "top-left");

  assert.equal(variants.length, 2);
  assert.equal(variants[0].flags & 1, 0);
  assert.equal(variants[1].flags & 1, 1);
  assert.ok(variants[1].width <= DETAIL_MAX_WIDTH);
  assert.ok(variants[1].height <= DETAIL_MAX_HEIGHT);

  const previewPng = await renderCardPreview(photo, [{
    widgetId: 10,
    photoIndex: 0,
    flags: 0,
    ...resolveCardGeometry("weekend", "top-left", "top-left"),
    validFrom: 0,
    validUntil: 0,
    type: "weekend",
    title: "Fim de semana",
    lines: ["SÁBADO", "12:00", "Almoço em família", "DOMINGO", "09:00", "Parque"]
  }]);

  const meta = await sharp(previewPng).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.width, SCREEN_WIDTH);
  assert.equal(meta.height, SCREEN_HEIGHT);

  const raw = await sharp(previewPng).greyscale().removeAlpha().raw().toBuffer();
  assert.equal(raw.length, SCREEN_WIDTH * SCREEN_HEIGHT);
  assert.ok(raw.every(value => value % 17 === 0));
});
