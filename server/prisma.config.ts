/**
 * @file prisma.config.ts
 * @purpose Configure SQLite migration and client generation.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { defineConfig } from "prisma/config";
export default defineConfig({ schema:"prisma/schema.prisma",migrations:{path:"prisma/migrations"},datasource:{url:process.env.DATABASE_URL ?? "file:./k4.sqlite"} });
