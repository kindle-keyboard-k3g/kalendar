import test from "node:test";
import assert from "node:assert/strict";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../src/bundle.ts";
import { DEFAULT_GRID, resolveCardGeometry, resolveGridCellGeometry } from "../src/content.ts";

test("default 3x6 grid geometry stays inside 600x800 and widens week cards", () => {
  assert.deepEqual(DEFAULT_GRID, { cols: 3, rows: 6, gap: 10 });

  const weather = resolveCardGeometry("weather", "top-left");
  assert.equal(weather.width, 182);
  assert.equal(weather.height, 118);

  const week = resolveCardGeometry("week", "top-left");
  assert.ok(week.width >= 370, `expected wider week card, got ${week.width}`);
  assert.ok(week.left + week.width <= SCREEN_WIDTH);
  assert.ok(week.top + week.height <= SCREEN_HEIGHT);

  const notice = resolveCardGeometry("notice", "top-left");
  assert.ok(notice.width >= 550);
  assert.ok(notice.left + notice.width <= SCREEN_WIDTH);
});

test("custom grid clamps oversized spans and aligns to right/bottom anchors", () => {
  const custom = { cols: 2, rows: 4, gap: 12 };
  const clamped = resolveGridCellGeometry(custom, { colSpan: 9, rowSpan: 9 }, undefined, "bottom-right");
  assert.ok(clamped.left >= 0 && clamped.top >= 0);
  assert.ok(clamped.left + clamped.width <= SCREEN_WIDTH);
  assert.ok(clamped.top + clamped.height <= SCREEN_HEIGHT);
});
