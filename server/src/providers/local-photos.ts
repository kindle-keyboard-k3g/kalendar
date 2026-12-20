/**
 * @file local-photos.ts
 * @purpose Safely import photographs from an authorized local directory without path traversal.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import type { Config } from "../config.ts";
import { cardAnchor } from "../content.ts";
import { OperationError, publishPhoto } from "../repository.ts";

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export const localPhotosConfigSchema = z.object({
  directory: z.string().trim().min(1).max(200).default("."),
  deviceId: z.uuid().optional(),
  anchor: cardAnchor.default("top-left"),
  maxPhotos: z.number().int().min(1).max(8).default(8)
});

export type LocalPhotosConfig = z.infer<typeof localPhotosConfigSchema>;

function isInsideRoot(rootReal: string, candidateReal: string): boolean {
  const normalizedRoot = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  return candidateReal === rootReal || candidateReal.startsWith(normalizedRoot);
}

/** Resolve a subpath strictly inside LOCAL_PHOTOS_ROOT, rejecting traversal or symlink escapes. */
export async function resolveAuthorizedPhotoDirectory(root: string | undefined, subpath: string): Promise<string> {
  if (!root) {
    throw new OperationError(400, "LOCAL_PHOTOS_ROOT não configurado no servidor");
  }
  if (path.isAbsolute(subpath) || subpath.split(/[\\/]+/).includes("..")) {
    throw new OperationError(403, "Caminho de fotos fora do diretório autorizado");
  }
  const rootResolved = path.resolve(root);
  let rootReal: string;
  try {
    rootReal = await realpath(rootResolved);
  } catch {
    throw new OperationError(400, "Diretório LOCAL_PHOTOS_ROOT inacessível");
  }

  const candidate = path.resolve(rootReal, subpath);
  if (!isInsideRoot(rootReal, candidate)) {
    throw new OperationError(403, "Caminho de fotos fora do diretório autorizado");
  }

  let candidateReal: string;
  try {
    candidateReal = await realpath(candidate);
  } catch {
    throw new OperationError(404, "Subpasta de fotos não encontrada");
  }
  if (!isInsideRoot(rootReal, candidateReal)) {
    throw new OperationError(403, "Caminho de fotos fora do diretório autorizado");
  }
  const info = await stat(candidateReal);
  if (!info.isDirectory()) {
    throw new OperationError(400, "O caminho informado não é um diretório");
  }
  return candidateReal;
}

/** Import up to remaining photo slots from an authorized local directory into family devices. */
export async function syncLocalPhotos(
  database: PrismaClient,
  config: Config,
  familyId: string,
  rawConfig: unknown
) {
  const settings = localPhotosConfigSchema.parse(rawConfig ?? {});
  const directory = await resolveAuthorizedPhotoDirectory(config.LOCAL_PHOTOS_ROOT, settings.directory);
  const rootReal = await realpath(path.resolve(config.LOCAL_PHOTOS_ROOT!));

  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile() || entry.isSymbolicLink())
    .map(entry => entry.name)
    .filter(name => ALLOWED_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, settings.maxPhotos);

  const devices = await database.device.findMany({
    where: {
      familyId,
      revoked: false,
      ...(settings.deviceId ? { id: settings.deviceId } : {})
    },
    include: { _count: { select: { photos: true } } }
  });

  if (!devices.length) {
    throw new OperationError(404, "Nenhum aparelho ativo encontrado na família");
  }

  let imported = 0;
  let skipped = 0;
  const buffers: Buffer[] = [];
  for (const name of files) {
    const filePath = path.join(directory, name);
    const fileReal = await realpath(filePath);
    if (!isInsideRoot(rootReal, fileReal)) continue;
    const fileStat = await stat(fileReal);
    if (!fileStat.isFile() || fileStat.size === 0 || fileStat.size > 20 * 1024 * 1024) {
      skipped++;
      continue;
    }
    buffers.push(await readFile(fileReal));
  }

  for (const device of devices) {
    const slots = Math.max(0, 8 - device._count.photos);
    const toImport = buffers.slice(0, slots);
    skipped += Math.max(0, buffers.length - toImport.length);
    for (const data of toImport) {
      await publishPhoto(database, device.id, data, settings.anchor);
      imported++;
    }
  }

  return {
    provider: "local_photos" as const,
    directory: settings.directory,
    discovered: buffers.length,
    imported,
    skipped
  };
}
