/** Import open Google Tasks items into a household checklist widget. */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { cardAnchor } from "../content.ts";
import { publishRevision, OperationError } from "../repository.ts";
import { googleJson } from "./google-api.ts";

const taskSchema = z.object({
  title: z.string().optional(),
  status: z.string().optional(),
  due: z.string().optional()
});
const tasksResponseSchema = z.object({
  items: z.array(taskSchema).default([]),
  nextPageToken: z.string().optional()
});
const settingsSchema = z.object({
  deviceId: z.uuid().optional(),
  taskListId: z.string().min(1).max(128).default("@default"),
  page: z.string().min(1).max(48).default("home"),
  anchor: cardAnchor.default("auto"),
  title: z.string().min(1).max(48).default("Tarefas"),
  maxItems: z.number().int().min(1).max(20).default(8)
});

export function parseGoogleTasks(raw: unknown, maxItems = 8): string[] {
  return tasksResponseSchema.parse(raw).items
    .filter(item => item.status !== "completed" && item.title && item.title.trim().length > 0)
    .slice(0, maxItems)
    .map(item => `□ ${item.title!.trim()}`);
}

async function listOpenTasks(token: string, taskListId: string, maxItems: number): Promise<string[]> {
  const endpoint = new URL(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`);
  endpoint.search = new URLSearchParams({
    showCompleted: "false",
    showHidden: "false",
    maxResults: String(Math.min(Math.max(maxItems, 1), 100))
  }).toString();
  const result = tasksResponseSchema.parse(await googleJson(endpoint, token));
  return parseGoogleTasks(result, maxItems);
}

export async function syncGoogleTasks(database: PrismaClient, familyId: string, raw: unknown, token: string) {
  const settings = settingsSchema.parse(raw);
  const devices = await database.device.findMany({
    where: { familyId, revoked: false, ...(settings.deviceId ? { id: settings.deviceId } : {}) },
    select: { id: true }
  });
  if (!devices.length) throw new OperationError(404, "Nenhum aparelho ativo encontrado na família");
  const lines = await listOpenTasks(token, settings.taskListId, settings.maxItems);
  const desiredLines = JSON.stringify(lines);
  let published = 0;
  for (const device of devices) {
    await database.$transaction(async transaction => {
      const source = "google_tasks";
      const where = { deviceId: device.id, source };
      const current = await transaction.contentWidget.findMany({ where });
      if (lines.length === 0) {
        if (current.length === 0) return;
        await transaction.contentWidget.deleteMany({ where });
        await publishRevision(transaction, device.id);
        return;
      }
      if (current.length === 1 && current[0].page === settings.page &&
          current[0].title === settings.title && current[0].lines === desiredLines &&
          current[0].anchor === settings.anchor) return;
      await transaction.contentWidget.deleteMany({ where });
      await transaction.contentWidget.create({
        data: {
          deviceId: device.id,
          source,
          page: settings.page,
          type: "checklist",
          title: settings.title,
          lines: desiredLines,
          anchor: settings.anchor,
          priority: false
        }
      });
      await publishRevision(transaction, device.id);
      published += 1;
    }, { timeout: 30_000 });
  }
  return {
    provider: "google_tasks",
    synced: true,
    parsedTasks: lines.length,
    widgetsPublished: published,
    message: `${published} lista(s) de tarefas publicada(s) (${lines.length} itens).`
  };
}
