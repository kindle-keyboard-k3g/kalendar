/** Store provider credentials outside the database in family-scoped restricted files. */
import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, open, readFile, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { Config } from "../config.ts";
import { OperationError } from "../repository.ts";

const referenceSchema = z.uuid();
const keySchema = z.string().min(1).max(256);

function secretDirectory(config: Config) {
  if (config.PROVIDER_SECRETS_DIR) return resolve(config.PROVIDER_SECRETS_DIR);
  const url = config.DATABASE_URL;
  const filePath = url.startsWith("file://") ? fileURLToPath(url) : decodeURIComponent(url.slice(5).split("?")[0]);
  return resolve(dirname(filePath), "provider-secrets");
}

function secretPath(config: Config, familyId: string, ref: unknown) {
  return join(secretDirectory(config), `${referenceSchema.parse(familyId)}.${referenceSchema.parse(ref)}.key`);
}

function missing(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

export async function createProviderSecret(config: Config, familyId: string, key: unknown) {
  const secret = keySchema.safeParse(key);
  if (!secret.success) throw new OperationError(400, "Chave de API Immich inválida");
  const directory = secretDirectory(config);
  const ref = randomUUID();
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") await chmod(directory, 0o700);
    const handle = await open(secretPath(config, familyId, ref), "wx", 0o600);
    try {
      await handle.writeFile(secret.data, "utf8");
      await handle.sync();
    } catch (error) {
      await handle.close();
      await removeProviderSecret(config, familyId, ref);
      throw error;
    }
    await handle.close();
    return ref;
  } catch {
    throw new OperationError(503, "Diretório de credenciais do provedor indisponível");
  }
}

export async function hasProviderSecret(config: Config, familyId: string, ref: unknown) {
  if (!referenceSchema.safeParse(ref).success) return false;
  try {
    const info = await lstat(secretPath(config, familyId, ref));
    return info.isFile();
  } catch (error) {
    if (missing(error)) return false;
    throw new OperationError(503, "Diretório de credenciais do provedor indisponível");
  }
}

export async function readProviderSecret(config: Config, familyId: string, ref: unknown) {
  if (!await hasProviderSecret(config, familyId, ref)) return undefined;
  try {
    const key = await readFile(secretPath(config, familyId, ref), "utf8");
    if (keySchema.safeParse(key).success) return key;
    throw new OperationError(503, "Credencial do provedor inválida");
  } catch {
    throw new OperationError(503, "Credencial do provedor indisponível");
  }
}

export async function removeProviderSecret(config: Config, familyId: string, ref: unknown) {
  if (!referenceSchema.safeParse(ref).success) return;
  try {
    await unlink(secretPath(config, familyId, ref));
  } catch (error) {
    if (missing(error)) return;
    throw new OperationError(503, "Não foi possível remover a credencial antiga do provedor");
  }
}
