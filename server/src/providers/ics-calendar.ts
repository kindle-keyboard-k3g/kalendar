/**
 * @file ics-calendar.ts
 * @purpose Parse .ics calendar feeds into agenda, birthday, week, and weekend widgets.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */
import { z } from "zod";
import type { PrismaClient } from "../generated/client.ts";
import { cardAnchor } from "../content.ts";
import type { CardAnchor, ContentInput } from "../content.ts";
import { createContent, OperationError } from "../repository.ts";

export const icsCalendarConfigSchema = z.object({
  url: z.url().optional(),
  icsContent: z.string().min(1).max(2_000_000).optional(),
  deviceId: z.uuid().optional(),
  page: z.string().min(1).max(48).default("home"),
  anchor: cardAnchor.default("auto"),
  horizonDays: z.number().int().min(1).max(30).default(14)
}).refine(value => Boolean(value.url || value.icsContent), {
  message: "Informe a URL do feed .ics ou o conteúdo iCal"
});

export type IcsCalendarConfig = z.infer<typeof icsCalendarConfigSchema>;

export interface ParsedIcsEvent {
  summary: string;
  start: Date;
  allDay: boolean;
  isBirthday: boolean;
  categories: string[];
}

const BIRTHDAY_KEYWORDS = [
  "aniversário",
  "aniversario",
  "birthday",
  "niver",
  "bday",
  "parabéns",
  "parabens"
];

const PT_WEEKDAYS = [
  "DOMINGO",
  "SEGUNDA",
  "TERÇA",
  "QUARTA",
  "QUINTA",
  "SEXTA",
  "SÁBADO"
] as const;

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDate(rawValue: string): { date: Date; allDay: boolean } | null {
  const value = rawValue.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return {
      date: new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 9, 0, 0)),
      allDay: true
    };
  }
  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (dateTime) {
    const [, y, m, d, hh, mm, ss] = dateTime;
    const timestamp = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
    return { date: new Date(timestamp), allDay: false };
  }
  return null;
}

function detectBirthday(summary: string, categories: string[]): boolean {
  const haystack = `${summary} ${categories.join(" ")}`.toLowerCase();
  return BIRTHDAY_KEYWORDS.some(keyword => haystack.includes(keyword));
}

/** Parse RFC 5545 VEVENT blocks into structured calendar & birthday items. */
export function parseIcsEvents(icsText: string): ParsedIcsEvent[] {
  const lines = unfoldIcsLines(icsText);
  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let summary = "";
  let dtStart = "";
  let categories: string[] = [];

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      inEvent = true;
      summary = "";
      dtStart = "";
      categories = [];
      continue;
    }
    if (upper === "END:VEVENT") {
      if (inEvent && summary && dtStart) {
        const parsedDate = parseIcsDate(dtStart);
        if (parsedDate) {
          events.push({
            summary,
            start: parsedDate.date,
            allDay: parsedDate.allDay,
            isBirthday: detectBirthday(summary, categories),
            categories
          });
        }
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;
    const keyPart = line.slice(0, colonIndex).toUpperCase();
    const propName = keyPart.split(";")[0];
    const propValue = line.slice(colonIndex + 1);

    if (propName === "SUMMARY") {
      summary = unescapeIcsText(propValue);
    } else if (propName === "DTSTART") {
      dtStart = propValue.trim();
    } else if (propName === "CATEGORIES") {
      categories = propValue.split(",").map(item => unescapeIcsText(item)).filter(Boolean);
    }
  }

  return events.sort((a, b) => a.start.getTime() - b.start.getTime());
}

function formatTime(event: ParsedIcsEvent): string {
  if (event.allDay) return "Dia todo";
  const hh = String(event.start.getUTCHours()).padStart(2, "0");
  const mm = String(event.start.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function clipText(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max - 1).trimEnd() + "…";
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/** Convert parsed ICS events into Kalendar declarative ContentInput widgets. */
export function buildWidgetsFromIcs(
  events: ParsedIcsEvent[],
  options: { page: string; anchor: CardAnchor; now?: Date; horizonDays?: number }
): ContentInput[] {
  const now = options.now ?? new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const horizonEnd = startOfToday + (options.horizonDays ?? 14) * 86400 * 1000;

  const upcoming = events.filter(ev => ev.start.getTime() >= startOfToday && ev.start.getTime() <= horizonEnd);
  if (!upcoming.length) return [];

  const widgets: ContentInput[] = [];
  const birthdays = upcoming.filter(ev => ev.isBirthday);
  const regular = upcoming.filter(ev => !ev.isBirthday);

  if (birthdays.length > 0) {
    const first = birthdays[0];
    const isToday = isSameUtcDay(first.start, now);
    const dayLabel = isToday
      ? "HOJE"
      : `${String(first.start.getUTCDate()).padStart(2, "0")}/${String(first.start.getUTCMonth() + 1).padStart(2, "0")}`;
    widgets.push({
      page: options.page,
      type: "birthday",
      title: dayLabel,
      lines: [clipText(first.summary, 42), ...(birthdays[1] ? [clipText(birthdays[1].summary, 42)] : [])],
      priority: isToday,
      validFrom: 0,
      validUntil: 0,
      anchor: options.anchor
    });
  }

  if (regular.length > 0) {
    const nextEvent = regular[0];
    const dayLabel = isSameUtcDay(nextEvent.start, now)
      ? "Hoje"
      : PT_WEEKDAYS[nextEvent.start.getUTCDay()];
    widgets.push({
      page: options.page,
      type: "agenda",
      title: nextEvent.allDay ? dayLabel : formatTime(nextEvent),
      lines: [clipText(nextEvent.summary, 46), dayLabel],
      priority: true,
      validFrom: 0,
      validUntil: 0,
      anchor: options.anchor
    });
  }

  const weekendEvents = regular.filter(ev => {
    const day = ev.start.getUTCDay();
    return day === 0 || day === 6;
  });
  if (weekendEvents.length > 0) {
    const lines: string[] = [];
    for (const ev of weekendEvents.slice(0, 2)) {
      lines.push(PT_WEEKDAYS[ev.start.getUTCDay()]);
      lines.push(formatTime(ev));
      lines.push(clipText(ev.summary, 36));
    }
    widgets.push({
      page: options.page,
      type: "weekend",
      title: "Fim de semana",
      lines,
      priority: false,
      validFrom: 0,
      validUntil: 0,
      anchor: options.anchor
    });
  }

  const weekdayEvents = regular.filter(ev => {
    const day = ev.start.getUTCDay();
    return day >= 1 && day <= 5;
  });
  if (weekdayEvents.length > 0) {
    const lines: string[] = [];
    for (const ev of weekdayEvents.slice(0, 3)) {
      lines.push(PT_WEEKDAYS[ev.start.getUTCDay()]);
      lines.push(clipText(`${formatTime(ev)} ${ev.summary}`, 42));
    }
    widgets.push({
      page: options.page,
      type: "week",
      title: "Semana",
      lines,
      priority: false,
      validFrom: 0,
      validUntil: 0,
      anchor: options.anchor
    });
  }

  return widgets;
}

async function fetchIcsContent(url: string): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new OperationError(400, "URL de calendário deve usar HTTP ou HTTPS");
  }
  let response: Response;
  try {
    response = await fetch(parsed, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "tempo esgotado" : "falha de rede";
    throw new OperationError(502, `Falha ao conectar ao feed .ics (${reason})`);
  }
  if (!response.ok) {
    throw new OperationError(502, `Falha ao buscar feed .ics (HTTP ${response.status})`);
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new OperationError(502, "Falha ao ler resposta do feed .ics");
  }
  if (Buffer.byteLength(text, "utf8") > 2_000_000) {
    throw new OperationError(413, "Feed .ics excede o limite de 2 MB");
  }
  return text;
}

/** Sync an ICS feed into widgets on target family devices. */
export async function syncIcsCalendar(
  database: PrismaClient,
  familyId: string,
  rawConfig: unknown,
  now?: Date
) {
  const settings = icsCalendarConfigSchema.parse(rawConfig ?? {});
  const icsText = settings.icsContent ?? (await fetchIcsContent(settings.url!));
  const events = parseIcsEvents(icsText);
  const widgets = buildWidgetsFromIcs(events, {
    page: settings.page,
    anchor: settings.anchor,
    now,
    horizonDays: settings.horizonDays
  });

  const devices = await database.device.findMany({
    where: {
      familyId,
      revoked: false,
      ...(settings.deviceId ? { id: settings.deviceId } : {})
    },
    select: { id: true }
  });
  if (!devices.length) {
    throw new OperationError(404, "Nenhum aparelho ativo encontrado na família");
  }

  let created = 0;
  for (const device of devices) {
    for (const widget of widgets) {
      await createContent(database, device.id, widget);
      created++;
    }
  }

  return {
    provider: "ics_calendar" as const,
    parsedEvents: events.length,
    widgetsPublished: created,
    widgetTypes: widgets.map(w => w.type)
  };
}
