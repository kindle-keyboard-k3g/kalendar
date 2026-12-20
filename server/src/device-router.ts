/**
 * @file device-router.ts
 * @purpose Serve authenticated bundle refresh and operational event uploads.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import express from "express";
import type {Request} from "express";
import type {PrismaClient} from "./generated/client.ts";
import {authenticateDevice,OperationError} from "./repository.ts";
import {eventBatchSchema,recordEvents} from "./device-events.ts";
import {livePreviewHeaders} from "./live-preview.ts";
import {
  archSchema,
  DEFAULT_UPDATE_ARCH,
  getLatestReleaseManifest,
  getReleaseArtifact,
  semverSchema
} from "./updates.ts";

function token(header?:string):string {
  const match=header?.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  if (!match) throw new OperationError(401,"Missing device credential");
  return match[1];
}

function resolveArchParam(request:Request):string {
  if (request.query.arch!==undefined) {
    if (typeof request.query.arch!=="string") throw new OperationError(400,"Invalid arch");
    return archSchema.parse(request.query.arch);
  }
  const headerArch=request.get("x-k4-arch");
  if (headerArch!==undefined) {
    return archSchema.parse(headerArch);
  }
  return DEFAULT_UPDATE_ARCH;
}

function resolveOptionalVersionParam(request:Request):string|undefined {
  if (request.query.version===undefined) return undefined;
  if (typeof request.query.version!=="string") throw new OperationError(400,"Invalid version");
  return semverSchema.parse(request.query.version);
}

/** Build the device protocol routes; credentials are required on each request. */
export function deviceRouter(database:PrismaClient) {
  const router=express.Router();
  router.get("/bundle",async (request,response)=>{
    const device=await authenticateDevice(database,token(request.get("authorization")));
    if (!device.bundle) throw new OperationError(503,"Bundle unavailable");
    const etag=`"${device.revision}"`;
    response.set({"ETag":etag,"Cache-Control":"private, no-cache",...livePreviewHeaders(device.id)});
    if (request.get("if-none-match")===etag) return response.status(304).end();
    return response.type("application/octet-stream").send(Buffer.from(device.bundle));
  });
  router.post("/events",express.json({limit:"64kb"}),async (request,response)=>{
    const device=await authenticateDevice(database,token(request.get("authorization")));
    const input=eventBatchSchema.parse(request.body);
    if (input.events.some(event=>event.revision>device.revision)) throw new OperationError(400,"Unknown revision");
    return response.json(await recordEvents(database,device.id,input));
  });
  router.get("/update/manifest",async (request,response)=>{
    await authenticateDevice(database,token(request.get("authorization")));
    const arch=resolveArchParam(request);
    const manifest=await getLatestReleaseManifest(database,arch);
    if (!manifest) throw new OperationError(404,"No release available");
    const etag=`"${manifest.sha256}"`;
    response.set({"ETag":etag,"Cache-Control":"private, no-cache"});
    if (request.get("if-none-match")===etag) return response.status(304).end();
    return response.json(manifest);
  });
  router.get("/update/artifact",async (request,response)=>{
    await authenticateDevice(database,token(request.get("authorization")));
    const arch=resolveArchParam(request);
    const version=resolveOptionalVersionParam(request);
    const artifact=await getReleaseArtifact(database,arch,version);
    if (!artifact) throw new OperationError(404,"Release artifact not found");
    const etag=`"${artifact.sha256}"`;
    response.set({
      "ETag":etag,
      "Content-Length":String(artifact.size),
      "X-K4-Sha256":artifact.sha256,
      "X-K4-Version":artifact.version,
      "Cache-Control":"private, no-cache"
    });
    if (request.get("if-none-match")===etag) return response.status(304).end();
    return response.type("application/octet-stream").send(artifact.binary);
  });
  return router;
}
