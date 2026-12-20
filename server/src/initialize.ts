/**
 * @file initialize.ts
 * @purpose Initialize an empty SQLite file before Prisma migrations.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import {openDatabase} from "./database.ts";
const url=process.env.DATABASE_URL;
if(!url) throw new Error("DATABASE_URL required");
const database=await openDatabase(url);
await database.$disconnect();
