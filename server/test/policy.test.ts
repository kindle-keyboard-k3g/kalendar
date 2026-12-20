/**
 * @file policy.test.ts
 * @purpose Verify bounded adaptive energy policy with DeviceHour history and cookie/config decoupling.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { calculateSync, computeSyncInterval, nextSyncSeconds } from "../src/policy.ts";
import { loadConfig } from "../src/config.ts";
import { resolveSecureCookies } from "../src/auth.ts";

test("low battery and sleeping stretch sync but obey upper bound", () => {
  assert.equal(calculateSync({ baseSeconds: 900, maximumSeconds: 1800, battery: 15, wakeCount: 0, signal: "sleeping" }), 1800);
});

test("returning home and recent use favor sync", () => {
  assert.equal(calculateSync({ baseSeconds: 900, maximumSeconds: 1800, battery: 80, wakeCount: 5, signal: "returning" }), 300);
});

test("computeSyncInterval incorporates DeviceHour activity history and clamps 60..86400", () => {
  const active = computeSyncInterval({
    baseSeconds: 900,
    maximumSeconds: 3600,
    battery: 85,
    wakeCount: 1,
    signal: "normal",
    currentHourUtc: 14,
    hourlyActivity: [
      { hour: 14, samples: 6, wakes: 5 },
      { hour: 3, samples: 6, wakes: 0 }
    ]
  });
  assert.equal(active, 675);

  const quiet = nextSyncSeconds({
    baseSeconds: 900,
    maximumSeconds: 3600,
    battery: 85,
    wakeCount: 0,
    signal: "normal",
    currentHourUtc: 3,
    hourlyActivity: [
      { hour: 14, samples: 6, wakes: 5 },
      { hour: 3, samples: 6, wakes: 0 }
    ]
  });
  assert.equal(quiet, 1350);

  const floorClamped = computeSyncInterval({
    baseSeconds: 120,
    maximumSeconds: 1800,
    battery: 90,
    wakeCount: 0,
    signal: "returning"
  });
  assert.equal(floorClamped, 60);

  const ceilClamped = computeSyncInterval({
    baseSeconds: 50000,
    maximumSeconds: 86400,
    battery: 10,
    wakeCount: 0,
    signal: "sleeping"
  });
  assert.equal(ceilClamped, 86400);
});

test("COOKIE_SECURE and ALLOW_INSECURE_HTTP are decoupled from ALLOW_INSECURE_DEMO", () => {
  const secret = randomBytes(48).toString("hex");

  const prodHttps = loadConfig({
    DATABASE_URL: "file:./prod.sqlite",
    BETTER_AUTH_SECRET: secret,
    PUBLIC_BASE_URL: "https://k4.example.invalid"
  });
  assert.equal(prodHttps.ALLOW_INSECURE_DEMO, "0");
  assert.equal(resolveSecureCookies(prodHttps), true);

  const blankProviders = loadConfig({
    DATABASE_URL: "file:./prod.sqlite",
    BETTER_AUTH_SECRET: secret,
    PUBLIC_BASE_URL: "https://k4.example.invalid",
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
    SMARTTHINGS_WEBHOOK_SECRET: "", LOCAL_PHOTOS_ROOT: ""
  });
  assert.equal(blankProviders.GOOGLE_CLIENT_ID, undefined);
  assert.equal(blankProviders.GOOGLE_CLIENT_SECRET, undefined);
  assert.equal(blankProviders.SMARTTHINGS_WEBHOOK_SECRET, undefined);
  assert.equal(blankProviders.LOCAL_PHOTOS_ROOT, undefined);

  const lanHttp = loadConfig({
    DATABASE_URL: "file:./lan.sqlite",
    BETTER_AUTH_SECRET: secret,
    PUBLIC_BASE_URL: "http://192.168.15.10:3000",
    ALLOW_INSECURE_HTTP: "1"
  });
  assert.equal(lanHttp.ALLOW_INSECURE_DEMO, "0");
  assert.equal(resolveSecureCookies(lanHttp), false);

  const explicitDisable = loadConfig({
    DATABASE_URL: "file:./proxy.sqlite",
    BETTER_AUTH_SECRET: secret,
    PUBLIC_BASE_URL: "https://k4.example.invalid",
    COOKIE_SECURE: "false"
  });
  assert.equal(resolveSecureCookies(explicitDisable), false);

  assert.throws(() =>
    loadConfig({
      DATABASE_URL: "file:./bad.sqlite",
      BETTER_AUTH_SECRET: secret,
      PUBLIC_BASE_URL: "http://192.168.15.10:3000"
    })
  );
});
