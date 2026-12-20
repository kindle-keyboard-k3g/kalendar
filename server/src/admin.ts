/**
 * @file admin.ts
 * @purpose Bootstrap an administrator, create families, and provision credentials locally.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import {hashPassword} from "better-auth/crypto";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {z} from "zod";
import {openDatabase} from "./database.ts";
import {loadConfig} from "./config.ts";
import {provisionDevice,publishRevision} from "./repository.ts";
import {demoBundle} from "./demo.ts";
import {archSchema,notesSchema,publishRelease,semverSchema} from "./updates.ts";

const database=await openDatabase(loadConfig().DATABASE_URL);
try {
  const command=process.argv[2];
  if(command==="bootstrap") {
    const input=z.object({email:z.email(),password:z.string().min(12),name:z.string().min(1),family:z.string().min(1)}).parse({
      email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD,name:process.env.ADMIN_NAME,family:process.env.FAMILY_NAME
    });
    const password=await hashPassword(input.password);
    const userId=randomUUID();
    const family=await database.$transaction(async transaction=>{
      await transaction.user.create({data:{id:userId,name:input.name,email:input.email,emailVerified:true,createdAt:new Date(),updatedAt:new Date()}});
      await transaction.account.create({data:{id:randomUUID(),accountId:userId,providerId:"credential",userId,password,createdAt:new Date(),updatedAt:new Date()}});
      return transaction.family.create({data:{name:input.family,members:{create:{userId,role:"admin"}}}});
    });
    console.log(JSON.stringify({familyId:family.id,userId}));
  } else if(command==="provision") {
    const input=z.object({familyId:z.uuid(),deviceName:z.string().min(1)}).parse({familyId:process.env.FAMILY_ID,deviceName:process.env.DEVICE_NAME});
    const device=await provisionDevice(database,input.familyId,input.deviceName);
    await publishRevision(database,device.deviceId);
    console.log(JSON.stringify(device));
  } else if(command==="demo") {
    if(process.env.ALLOW_INSECURE_DEMO!=="1") throw new Error("Demo mode disabled");
    const family=await database.family.create({data:{name:"Família sintética"}});
    const device=await provisionDevice(database,family.id,"Kindle demo");
    await database.device.update({where:{id:device.deviceId},data:{revision:1,bundle:new Uint8Array(await demoBundle())}});
    console.log(JSON.stringify(device));
  } else if(command==="publish-update") {
    const input=z.object({
      arch:archSchema,
      version:semverSchema,
      file:z.string().min(1),
      notes:notesSchema
    }).parse({
      arch:process.env.UPDATE_ARCH,
      version:process.env.UPDATE_VERSION,
      file:process.env.UPDATE_FILE,
      notes:process.env.UPDATE_NOTES
    });
    const binary=await readFile(input.file);
    const release=await publishRelease(database,{
      arch:input.arch,
      version:input.version,
      binary,
      notes:input.notes
    });
    console.log(JSON.stringify(release));
  } else {
    throw new Error("Command must be bootstrap, provision, demo or publish-update");
  }
} finally {
  await database.$disconnect();
}
