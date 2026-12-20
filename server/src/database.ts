/**
 * @file database.ts
 * @purpose Open the persistent Prisma database with verified WAL configuration.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { PrismaClient } from "./generated/client.ts";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

/** Open Prisma and require WAL. Throws on database/configuration failures. */
export async function openDatabase(url:string):Promise<PrismaClient> {
  const client = new PrismaClient({adapter:new PrismaBetterSqlite3({url})});
  try {
    await client.$queryRawUnsafe("PRAGMA journal_mode=WAL");
    await client.$executeRawUnsafe("PRAGMA busy_timeout=5000");
    const result = await client.$queryRawUnsafe<[{version:string}]>("SELECT sqlite_version() AS version");
    if (!result[0]?.version) throw new Error("SQLite version unavailable");
    return client;
  } catch(error) {
    await client.$disconnect();
    throw new Error("Unable to initialize SQLite",{cause:error});
  }
}
