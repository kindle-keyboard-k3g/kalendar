/**
 * @file demo.ts
 * @purpose Generate synthetic fixture data for device interoperability and visual verification.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderPhoto } from "./render.ts";
import { encodeBundle } from "./bundle.ts";
import { renderVariants } from "./content.ts";
import type { CardAnchor } from "./content.ts";

const demoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../demo");

export type DemoCardSpec = {
  id: number;
  type: "agenda" | "birthday" | "weather" | "weekend" | "week" | "notice" | "list" | "agent";
  title: string;
  lines: string[];
  priority: boolean;
  anchor: CardAnchor;
};

export const DEMO_PHOTO_DECK: Array<{ file: string; anchor: CardAnchor; cards: DemoCardSpec[] }> = [
  {
    file: "01-familia.jpg",
    anchor: "top-left",
    cards: [
      { id: 1, type: "agenda", title: "09:30", lines: ["Dentista", "Hoje • Centro"], priority: true, anchor: "top-left" },
      { id: 2, type: "birthday", title: "HOJE", lines: ["Aniversário", "da Bia"], priority: false, anchor: "top-left" },
      { id: 3, type: "weather", title: "24°", lines: ["Sol", "Máx 27° · Mín 18°"], priority: false, anchor: "top-left" }
    ]
  },
  {
    file: "02-passeio.jpg",
    anchor: "top-left",
    cards: [
      {
        id: 4,
        type: "weekend",
        title: "Fim de semana",
        lines: ["SÁBADO", "12:00", "Almoço em família", "DOMINGO", "09:00", "Parque"],
        priority: true,
        anchor: "top-left"
      },
      {
        id: 5,
        type: "week",
        title: "Semana",
        lines: ["SEGUNDA", "08:30 Escola", "QUARTA", "15:00 Dentista"],
        priority: false,
        anchor: "top-left"
      },
      { id: 6, type: "list", title: "Compras", lines: ["Frutas da feira", "Café torrado", "Leite e pão"], priority: false, anchor: "top-left" },
      { id: 7, type: "weather", title: "24°", lines: ["Sol"], priority: false, anchor: "top-left" }
    ]
  }
];

/** Produce synthetic dashboard K4P1 bytes suitable for an isolated demo. */
export async function demoBundle(revision = 1, nextSyncSeconds = 900): Promise<Buffer> {
  const photos = await Promise.all(
    DEMO_PHOTO_DECK.map(entry => renderPhoto(path.join(demoDir, entry.file)))
  );
  const widgets = await Promise.all(
    DEMO_PHOTO_DECK.flatMap((entry, photoIndex) =>
      entry.cards.map(card =>
        renderVariants(
          photos[photoIndex],
          photoIndex,
          {
            id: card.id,
            deviceId: "demo",
            page: "home",
            type: card.type,
            title: card.title,
            lines: JSON.stringify(card.lines),
            priority: card.priority,
            validFrom: 0,
            validUntil: 0,
            anchor: card.anchor
          },
          entry.anchor
        )
      )
    )
  );
  return encodeBundle({
    revision,
    photoSeconds: 300,
    widgetSeconds: 60,
    nextSyncSeconds,
    photos,
    widgets: widgets.flat()
  });
}

if (process.argv[1]?.endsWith("demo.ts")) {
  await writeFile(process.argv[2] ?? "demo.bundle", await demoBundle());
}
