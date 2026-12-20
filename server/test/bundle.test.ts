/**
 * @file bundle.test.ts
 * @purpose Verify wire encoding, acceptance limits, and demo bundle K4P1 budget.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import test from "node:test";
import assert from "node:assert/strict";
import { encodeBundle, crc32, MAX_BUNDLE_BYTES, SCREEN_WIDTH, SCREEN_HEIGHT } from "../src/bundle.ts";
import { DETAIL_MAX_WIDTH, DETAIL_MAX_HEIGHT } from "../src/design.ts";
import { demoBundle } from "../src/demo.ts";

const photo = Buffer.alloc(480000, 170);
const bundle = { revision: 1, photoSeconds: 300, widgetSeconds: 60, nextSyncSeconds: 900, photos: [photo], widgets: [] };

test("K4P1 little endian header and payload checksum", () => {
  const result = encodeBundle(bundle);
  assert.equal(result.subarray(0, 4).toString(), "K4P1");
  assert.equal(result.readUInt32LE(4), 1);
  assert.equal(result.readUInt16LE(8), 600);
  assert.equal(result.readUInt16LE(10), 800);
  assert.equal(result.readUInt32LE(28), crc32(photo));
  assert.equal(result.length, 480032);
  assert.deepEqual(result.subarray(32), photo);
});

test("reject invalid dimensions and quantization", () => {
  assert.throws(() => encodeBundle({ ...bundle, photos: [Buffer.alloc(5)] }));
  assert.throws(() => encodeBundle({ ...bundle, photos: [Buffer.alloc(480000, 1)] }));
});

test("IEEE reference vector", () => assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926));

test("reject overflowing widget", () => assert.throws(() => encodeBundle({
  ...bundle,
  widgets: [{ widgetId: 1, photoIndex: 0, flags: 0, left: 599, top: 0, width: 2, height: 1, validFrom: 0, validUntil: 0, pixels: Buffer.alloc(2) }]
})));

test("demoBundle stays within K4P1 16 MiB and bounded detail dimensions", async () => {
  const binary = await demoBundle(3, 900);
  assert.equal(binary.subarray(0, 4).toString(), "K4P1");
  assert.ok(binary.length <= MAX_BUNDLE_BYTES, `Bundle size ${binary.length} exceeds ${MAX_BUNDLE_BYTES}`);
  const photoCount = binary.readUInt16LE(24);
  const widgetCount = binary.readUInt16LE(26);
  assert.equal(photoCount, 2);
  assert.equal(widgetCount, 14);
  let offset = 32 + photoCount * SCREEN_WIDTH * SCREEN_HEIGHT;
  for (let i = 0; i < widgetCount; i++) {
    const flags = binary.readUInt16LE(offset + 6);
    const width = binary.readUInt16LE(offset + 12);
    const height = binary.readUInt16LE(offset + 14);
    if (flags & 1) {
      assert.ok(width <= DETAIL_MAX_WIDTH, `Detail width ${width} exceeds ${DETAIL_MAX_WIDTH}`);
      assert.ok(height <= DETAIL_MAX_HEIGHT, `Detail height ${height} exceeds ${DETAIL_MAX_HEIGHT}`);
    }
    offset += 24 + width * height;
  }
  assert.equal(offset, binary.length);
});
