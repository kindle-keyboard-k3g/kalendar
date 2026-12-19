/**
 * @file device-router.ts
 * @purpose Serve authenticated bundle refresh and operational event uploads.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import express from "express";
import type {PrismaClient} from "./generated/client.ts";
import {authenticateDevice,OperationError} from "./repository.ts";
import {eventBatchSchema,recordEvents} from "./device-events.ts";

function token(header?:string):string {
  const match=header?.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  if (!match) throw new OperationError(401,"Missing device credential");
  return match[1];
}

/** Build the device protocol routes; credentials are required on each request. */
export function deviceRouter(database:PrismaClient) {
  const router=express.Router();
  router.get("/bundle",async (request,response)=>{
    const device=await authenticateDevice(database,token(request.get("authorization")));
    if (!device.bundle) throw new OperationError(503,"Bundle unavailable");
    const etag=`"${device.revision}"`;
    response.set({"ETag":etag,"Cache-Control":"private, no-cache"});
    if (request.get("if-none-match")===etag) return response.status(304).end();
    return response.type("application/octet-stream").send(Buffer.from(device.bundle));
  });
  router.post("/events",express.json({limit:"64kb"}),async (request,response)=>{
    const device=await authenticateDevice(database,token(request.get("authorization")));
    const input=eventBatchSchema.parse(request.body);
    if (input.events.some(event=>event.revision>device.revision)) throw new OperationError(400,"Unknown revision");
    return response.json(await recordEvents(database,device.id,input));
  });
  return router;
}
