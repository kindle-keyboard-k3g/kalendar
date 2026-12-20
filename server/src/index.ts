/**
 * @file index.ts
 * @purpose Start and gracefully stop the Kalendar HTTP process.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import type express from "express";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./database.ts";
import { createApp } from "./app.ts";
import type { PrismaClient } from "./generated/client.ts";
import type { Config } from "./config.ts";

async function loadOptionalPwaRouter(
  database: PrismaClient,
  config: Config
): Promise<express.Router | undefined> {
  const pwaModulePath = "./pwa/router.ts";
  try {
    const mod = (await import(pwaModulePath)) as {
      createPwaRouter?: (db: PrismaClient, cfg: Config) => express.Router;
    };
    return typeof mod.createPwaRouter === "function" ? mod.createPwaRouter(database, config) : undefined;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "ERR_MODULE_NOT_FOUND") return undefined;
    throw error;
  }
}

const config = loadConfig();
const database = await openDatabase(config.DATABASE_URL);
const pwaRouter = await loadOptionalPwaRouter(database, config);
const app = createApp(database, config, { pwaRouter });
const server = app.listen(config.PORT, config.LISTEN_HOST, () => console.info("Kalendar server ready"));

async function stop() {
  server.close();
  await database.$disconnect();
}

process.once("SIGTERM", stop);
process.once("SIGINT", stop);
