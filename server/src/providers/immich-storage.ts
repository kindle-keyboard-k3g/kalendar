/** Persist nonsecret Immich settings and reference independently versioned credentials. */
import type { PrismaClient, ProviderConfig } from "../generated/client.ts";
import type { Config } from "../config.ts";
import { OperationError } from "../repository.ts";
import { immichConfigSchema, syncImmich } from "./immich.ts";
import { createProviderSecret, hasProviderSecret, readProviderSecret, removeProviderSecret } from "./provider-secrets.ts";

const nonsecretSchema = immichConfigSchema.omit({ apiKey: true }).partial();
type RawConfig = Record<string, unknown>;

function nonsecret(raw: RawConfig) {
  const parsed = nonsecretSchema.safeParse(raw);
  if (!parsed.success) throw new OperationError(400, "Configuração do Immich inválida");
  return parsed.data;
}

function explicitKey(raw: RawConfig) {
  const key = raw.apiKey;
  if (key === undefined || key === "") return undefined;
  if (typeof key !== "string" || key.length > 256 || key.length === 0) throw new OperationError(400, "Chave de API Immich inválida");
  return key;
}

function requireKeyForNewOrigin(existing: RawConfig, input: RawConfig) {
  if (typeof input.url !== "string" || explicitKey(input) || !(existing.secretRef || explicitKey(existing))) return;
  if (typeof existing.url !== "string" || !URL.canParse(existing.url) || new URL(existing.url).origin !== new URL(input.url).origin) {
    throw new OperationError(400, "Informe a chave de API ao alterar o servidor Immich");
  }
}

export async function publicImmichConfig(config: Config, familyId: string, raw: RawConfig) {
  return { ...nonsecret(raw), apiKeyConfigured: Boolean(explicitKey(raw)) ||
    await hasProviderSecret(config, familyId, raw.secretRef) };
}

async function commitImmichConfig(database: PrismaClient, familyId: string, existing: ProviderConfig | null,
  enabled: boolean, values: RawConfig) {
  const updatedAt = Math.floor(Date.now() / 1000);
  const configJson = JSON.stringify(values);
  if (existing) {
    const result = await database.providerConfig.updateMany({ where: { familyId, kind: "immich", configJson: existing.configJson,
      updatedAt: existing.updatedAt }, data: { configJson, enabled, updatedAt } });
    if (!result.count) throw new OperationError(409, "Configuração Immich alterada. Atualize e tente novamente.");
    return updatedAt;
  }
  await database.providerConfig.create({ data: { familyId, kind: "immich", configJson, enabled, updatedAt } });
  return updatedAt;
}

async function prepareImmichConfig(config: Config, familyId: string, existing: RawConfig, input: RawConfig) {
  const values: RawConfig = nonsecret(input);
  if (values.url === undefined && typeof existing.url === "string" && (existing.secretRef || explicitKey(existing))) {
    values.url = nonsecret(existing).url;
  }
  requireKeyForNewOrigin(existing, { ...values, apiKey: explicitKey(input) });
  const key = explicitKey(input) ?? explicitKey(existing);
  if (key) {
    const ref = await createProviderSecret(config, familyId, key);
    return { values: { ...values, secretRef: ref }, newRef: ref };
  }
  if (existing.secretRef) values.secretRef = existing.secretRef;
  return { values, newRef: undefined };
}

export async function saveImmichConfig(database: PrismaClient, config: Config, familyId: string,
  existing: ProviderConfig | null, previousConfig: RawConfig, enabled: boolean, input: RawConfig) {
  const { values, newRef } = await prepareImmichConfig(config, familyId, previousConfig, input);
  let updatedAt: number;
  try {
    updatedAt = await commitImmichConfig(database, familyId, existing, enabled, values);
  } catch (error) {
    if (newRef) await removeProviderSecret(config, familyId, newRef);
    throw error;
  }
  if (newRef && previousConfig.secretRef !== newRef) {
    await removeProviderSecret(config, familyId, previousConfig.secretRef);
  }
  return { kind: "immich" as const, enabled, updatedAt, config: await publicImmichConfig(config, familyId, values) };
}

async function migrateLegacyKey(database: PrismaClient, config: Config, familyId: string, existing: ProviderConfig | null,
  stored: RawConfig) {
  if (!existing || !explicitKey(stored)) return stored;
  const { values, newRef } = await prepareImmichConfig(config, familyId, stored, stored);
  try {
    await commitImmichConfig(database, familyId, existing, existing.enabled, values);
  } catch (error) {
    if (newRef) await removeProviderSecret(config, familyId, newRef);
    throw error;
  }
  if (newRef && stored.secretRef !== newRef) await removeProviderSecret(config, familyId, stored.secretRef);
  return values;
}

export async function syncStoredImmich(database: PrismaClient, config: Config, familyId: string,
  existing: ProviderConfig | null, stored: RawConfig, override: RawConfig = {}) {
  const migrated = await migrateLegacyKey(database, config, familyId, existing, stored);
  const settings = nonsecret({ ...migrated, ...override });
  requireKeyForNewOrigin(migrated, { ...settings, apiKey: explicitKey(override) });
  const key = explicitKey(override) ?? await readProviderSecret(config, familyId, migrated.secretRef);
  if (!key) throw new OperationError(400, "Configure a chave de API do Immich");
  return syncImmich(database, familyId, { ...settings, apiKey: key });
}
