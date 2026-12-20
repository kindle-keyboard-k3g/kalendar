import test from "node:test";
import assert from "node:assert/strict";
import { createWidgetRegistry, defaultWidgetRegistry } from "../src/widgets/registry.ts";

test("default widget registry contains all 8 built-in widgets with 3x6 spans", () => {
  assert.equal(defaultWidgetRegistry.list().length, 8);
  assert.deepEqual(defaultWidgetRegistry.get("weather").defaultSpan, { colSpan: 1, rowSpan: 1 });
  assert.deepEqual(defaultWidgetRegistry.get("week").defaultSpan, { colSpan: 2, rowSpan: 3 });
  assert.deepEqual(defaultWidgetRegistry.get("notice").defaultSpan, { colSpan: 3, rowSpan: 1 });
  assert.equal(defaultWidgetRegistry.has("list"), true);
  assert.equal(defaultWidgetRegistry.has("nonexistent"), false);
});

test("custom widgets can be registered without modifying core pipeline (OCP)", () => {
  const registry = createWidgetRegistry();
  registry.register({
    type: "pomodoro",
    label: "Pomodoro",
    icon: "timer",
    maxLines: 2,
    defaultSpan: { colSpan: 1, rowSpan: 1 }
  });

  assert.equal(registry.has("pomodoro"), true);
  assert.equal(registry.get("pomodoro").label, "Pomodoro");
  assert.throws(() => registry.register({
    type: "pomodoro",
    label: "Duplicate",
    icon: "timer",
    maxLines: 2,
    defaultSpan: { colSpan: 1, rowSpan: 1 }
  }), /already registered/);
  assert.throws(() => registry.get("missing"), /Unknown widget type/);
});
