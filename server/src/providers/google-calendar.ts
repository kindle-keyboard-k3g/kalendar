/** Import upcoming Google Calendar events into the existing calendar widget pipeline. */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { cardAnchor } from "../content.ts";
import { publishRevision, OperationError } from "../repository.ts";
import { buildWidgetsFromIcs, type ParsedIcsEvent } from "./ics-calendar.ts";
import { googleJson } from "./google-api.ts";

const eventSchema = z.object({
  summary: z.string().optional(), eventType: z.string().optional(),
  start: z.object({ date: z.string().optional(), dateTime: z.string().optional() }).optional()
});
const eventsSchema = z.object({ items: z.array(eventSchema).default([]), nextPageToken: z.string().optional() });
const settingsSchema = z.object({
  deviceId: z.uuid().optional(), page: z.string().min(1).max(48).default("home"),
  anchor: cardAnchor.default("auto"), horizonDays: z.number().int().min(1).max(30).default(14)
});

export function parseGoogleCalendarEvents(raw: unknown): ParsedIcsEvent[] {
  return eventsSchema.parse(raw).items.flatMap(event => {
    if (!event.summary || !event.start) return [];
    const date = new Date(event.start.dateTime ?? `${event.start.date}T09:00:00Z`);
    if (!Number.isFinite(date.getTime())) return [];
    return [{ summary: event.summary, start: date, allDay: !event.start.dateTime,
      isBirthday: event.eventType === "birthday" || /anivers[aá]rio|birthday/i.test(event.summary), categories: [] }];
  }).sort((a, b) => a.start.getTime() - b.start.getTime());
}

async function listEvents(token: string, now: Date, horizonDays: number) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start.getTime() + horizonDays * 86400_000);
  const endpoint = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  endpoint.search = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(),
    singleEvents: "true", orderBy: "startTime", maxResults: "250" }).toString();
  const events: ParsedIcsEvent[] = [];
  for (let page = 0; page < 10; page++) {
    const result = eventsSchema.parse(await googleJson(endpoint, token));
    events.push(...parseGoogleCalendarEvents(result));
    if (!result.nextPageToken) return events;
    endpoint.searchParams.set("pageToken", result.nextPageToken);
  }
  throw new OperationError(413, "Muitos eventos Google no período escolhido");
}

export async function syncGoogleCalendar(database: PrismaClient, familyId: string, raw: unknown, token: string) {
  const settings = settingsSchema.parse(raw);
  const devices = await database.device.findMany({ where: { familyId, revoked: false,
    ...(settings.deviceId ? { id: settings.deviceId } : {}) }, select: { id: true } });
  if (!devices.length) throw new OperationError(404, "Nenhum aparelho ativo encontrado na família");
  const now = new Date();
  const events = await listEvents(token, now, settings.horizonDays);
  const widgets = buildWidgetsFromIcs(events, { ...settings, now });
  let published = 0;
  for (const device of devices) {
    await database.$transaction(async transaction => {
      const source = "google_calendar";
      const where = { deviceId: device.id, source };
      const desired = widgets.map(widget => ({ ...widget, ...where, lines: JSON.stringify(widget.lines) }));
      const current = await transaction.contentWidget.findMany({ where });
      if (desired.length === current.length && desired.every(widget => current.some(item =>
        item.page === widget.page && item.type === widget.type && item.title === widget.title &&
        item.lines === widget.lines && item.anchor === widget.anchor && item.priority === widget.priority))) return;
      await transaction.contentWidget.deleteMany({ where });
      await transaction.contentWidget.createMany({ data: desired });
      await publishRevision(transaction, device.id);
      published += desired.length;
    }, { timeout: 30_000 });
  }
  return { provider: "google_calendar", synced: true, parsedEvents: events.length,
    widgetsPublished: published, message: `${published} balões publicados.` };
}
