import test from "node:test";
import assert from "node:assert/strict";
import {
  LIVE_PREVIEW_POLL_SEC,
  isLivePreviewActive,
  livePreviewHeaders,
  setLivePreview
} from "../src/live-preview.ts";

test("live preview lease activates, expires by TTL, and clears cleanly", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const t0 = 1_700_000_000_000;

  assert.equal(isLivePreviewActive(id, t0), false);
  assert.deepEqual(livePreviewHeaders(id, t0), { "X-K4-Live-Preview": "0" });

  const lease = setLivePreview(id, true, 90_000, t0);
  assert.equal(lease.active, true);
  assert.equal(lease.pollIntervalSec, LIVE_PREVIEW_POLL_SEC);
  assert.equal(isLivePreviewActive(id, t0 + 89_999), true);
  assert.deepEqual(livePreviewHeaders(id, t0 + 1_000), {
    "X-K4-Live-Preview": "1",
    "X-K4-Next-Poll-Sec": String(LIVE_PREVIEW_POLL_SEC)
  });

  // Auto-expire when TTL elapses
  assert.equal(isLivePreviewActive(id, t0 + 90_000), false);
  assert.deepEqual(livePreviewHeaders(id, t0 + 90_000), { "X-K4-Live-Preview": "0" });

  // Explicit deactivate
  setLivePreview(id, true, 90_000, t0);
  const cleared = setLivePreview(id, false, 90_000, t0);
  assert.equal(cleared.active, false);
  assert.equal(cleared.pollIntervalSec, null);
  assert.equal(isLivePreviewActive(id, t0), false);
});
