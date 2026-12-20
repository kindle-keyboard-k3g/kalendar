/**
 * @file updates.ts
 * @purpose Validate, store, query, and select semantic-versioned client binary releases.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { Prisma } from "./generated/client.ts";
import type { PrismaClient } from "./generated/client.ts";
import { OperationError } from "./repository.ts";

export const DEFAULT_UPDATE_ARCH = "kindle5";
export const MAX_BINARY_BYTES = 16 * 1024 * 1024;
export const MAX_NOTES_LENGTH = 2000;

export const archSchema = z.string().regex(/^[a-z0-9_-]{1,32}$/);
export const semverSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .refine(value => value.split(".").every(part => Number.isSafeInteger(Number(part))), {
    message: "Semver components exceed safe integer range"
  });
export const notesSchema = z.string().max(MAX_NOTES_LENGTH).optional().default("");

export const publishUpdateBodySchema = z.object({
  arch: archSchema,
  version: semverSchema,
  dataBase64: z.string().min(1),
  notes: notesSchema
});

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
}

export interface ReleaseMetadata {
  id: string;
  arch: string;
  version: string;
  sha256: string;
  size: number;
  notes: string;
  publishedAt: string;
}

export interface ReleaseManifest {
  version: string;
  arch: string;
  sha256: string;
  size: number;
  url: string;
  publishedAt: string;
  notes: string;
}

export interface ReleaseArtifact {
  arch: string;
  version: string;
  sha256: string;
  size: number;
  binary: Buffer;
}

const releaseMetadataSelect = {
  id: true,
  arch: true,
  version: true,
  sha256: true,
  size: true,
  notes: true,
  publishedAt: true
} as const;

/** Parse a strict MAJOR.MINOR.PATCH version string into numeric components. */
export function parseSemver(version: string): SemverParts {
  const valid = semverSchema.parse(version);
  const [major, minor, patch] = valid.split(".").map(Number);
  return { major, minor, patch };
}

/** Compare two strict semver strings numerically (-1, 0, or 1). */
export function compareSemver(left: string, right: string): -1 | 0 | 1 {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

/** Compute lowercase 64-character hex SHA-256 digest of binary bytes. */
export function computeSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64_TWO_PAD_LAST_CHAR = new Set(["A", "Q", "g", "w"]);
const BASE64_ONE_PAD_LAST_CHAR = new Set([
  "A", "E", "I", "M", "Q", "U", "Y", "c", "g", "k", "o", "s", "w", "0", "4", "8"
]);

/** Decode and validate a base64 binary payload within the 1..16 MiB release limit. */
export function decodeReleaseBase64(dataBase64: string): Buffer {
  const compact = dataBase64.replace(/\s+/g, "");
  if (!compact || compact.length % 4 !== 0 || !BASE64_PATTERN.test(compact)) {
    throw new OperationError(400, "Invalid base64 binary payload");
  }
  if (compact.endsWith("==")) {
    if (!BASE64_TWO_PAD_LAST_CHAR.has(compact.charAt(compact.length - 3))) {
      throw new OperationError(400, "Invalid base64 binary payload");
    }
  } else if (compact.endsWith("=")) {
    if (!BASE64_ONE_PAD_LAST_CHAR.has(compact.charAt(compact.length - 2))) {
      throw new OperationError(400, "Invalid base64 binary payload");
    }
  }
  const decoded = Buffer.from(compact, "base64");
  if (decoded.length < 1 || decoded.length > MAX_BINARY_BYTES) {
    throw new OperationError(400, `Binary size must be between 1 and ${MAX_BINARY_BYTES} bytes`);
  }
  return decoded;
}

function toMetadata(row: {
  id: string;
  arch: string;
  version: string;
  sha256: string;
  size: number;
  notes: string;
  publishedAt: Date;
}): ReleaseMetadata {
  return {
    id: row.id,
    arch: row.arch,
    version: row.version,
    sha256: row.sha256,
    size: row.size,
    notes: row.notes,
    publishedAt: row.publishedAt.toISOString()
  };
}

function selectLatest<T extends { version: string }>(releases: readonly T[]): T | null {
  let latest: T | null = null;
  for (const item of releases) {
    if (!latest || compareSemver(item.version, latest.version) > 0) {
      latest = item;
    }
  }
  return latest;
}

/** Verify that the authenticated user holds an admin role in at least one family. */
export async function requireAnyFamilyAdmin(database: PrismaClient, userId: string): Promise<void> {
  const membership = await database.member.findFirst({
    where: { userId, role: "admin" },
    select: { familyId: true }
  });
  if (!membership) {
    throw new OperationError(403, "Family administrator required");
  }
}

/** Store a new client binary release, rejecting invalid sizes or duplicate (arch, version) pairs. */
export async function publishRelease(
  database: PrismaClient,
  input: { arch: string; version: string; binary: Uint8Array; notes?: string }
): Promise<ReleaseMetadata> {
  const arch = archSchema.parse(input.arch);
  const version = semverSchema.parse(input.version);
  const notes = notesSchema.parse(input.notes);
  if (input.binary.byteLength < 1 || input.binary.byteLength > MAX_BINARY_BYTES) {
    throw new OperationError(400, `Binary size must be between 1 and ${MAX_BINARY_BYTES} bytes`);
  }
  const sha256 = computeSha256(input.binary);
  try {
    const created = await database.clientRelease.create({
      data: {
        arch,
        version,
        sha256,
        size: input.binary.byteLength,
        binary: new Uint8Array(input.binary),
        notes
      },
      select: releaseMetadataSelect
    });
    return toMetadata(created);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new OperationError(409, `Release ${arch}@${version} already exists`);
    }
    throw error;
  }
}

/** List release metadata without binary payloads, optionally filtered by architecture. */
export async function listReleases(database: PrismaClient, rawArch?: string): Promise<ReleaseMetadata[]> {
  const arch = rawArch === undefined ? undefined : archSchema.parse(rawArch);
  const rows = await database.clientRelease.findMany({
    where: arch ? { arch } : undefined,
    select: releaseMetadataSelect
  });
  return rows
    .sort((left, right) => {
      if (left.arch !== right.arch) return left.arch.localeCompare(right.arch);
      return compareSemver(right.version, left.version);
    })
    .map(toMetadata);
}

/** Resolve the latest release manifest for an architecture using numeric semver ordering. */
export async function getLatestReleaseManifest(
  database: PrismaClient,
  rawArch = DEFAULT_UPDATE_ARCH
): Promise<ReleaseManifest | null> {
  const arch = archSchema.parse(rawArch);
  const rows = await database.clientRelease.findMany({
    where: { arch },
    select: releaseMetadataSelect
  });
  const latest = selectLatest(rows);
  if (!latest) return null;
  return {
    version: latest.version,
    arch: latest.arch,
    sha256: latest.sha256,
    size: latest.size,
    url: `/v1/device/update/artifact?arch=${encodeURIComponent(latest.arch)}&version=${encodeURIComponent(latest.version)}`,
    publishedAt: latest.publishedAt.toISOString(),
    notes: latest.notes
  };
}

/** Fetch a specific or latest release binary artifact for an architecture. */
export async function getReleaseArtifact(
  database: PrismaClient,
  rawArch = DEFAULT_UPDATE_ARCH,
  rawVersion?: string
): Promise<ReleaseArtifact | null> {
  const arch = archSchema.parse(rawArch);
  if (rawVersion !== undefined) {
    const version = semverSchema.parse(rawVersion);
    const row = await database.clientRelease.findUnique({
      where: { arch_version: { arch, version } }
    });
    if (!row) return null;
    return {
      arch: row.arch,
      version: row.version,
      sha256: row.sha256,
      size: row.size,
      binary: Buffer.from(row.binary)
    };
  }

  const rows = await database.clientRelease.findMany({
    where: { arch },
    select: { id: true, version: true }
  });
  const latest = selectLatest(rows);
  if (!latest) return null;
  const row = await database.clientRelease.findUnique({ where: { id: latest.id } });
  if (!row) return null;
  return {
    arch: row.arch,
    version: row.version,
    sha256: row.sha256,
    size: row.size,
    binary: Buffer.from(row.binary)
  };
}

/** Delete a release by (arch, version); throws 404 if not found. */
export async function deleteRelease(
  database: PrismaClient,
  rawArch: string,
  rawVersion: string
): Promise<void> {
  const arch = archSchema.parse(rawArch);
  const version = semverSchema.parse(rawVersion);
  const deleted = await database.clientRelease.deleteMany({
    where: { arch, version }
  });
  if (deleted.count === 0) {
    throw new OperationError(404, "Release not found");
  }
}
