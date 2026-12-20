/**
 * @file registry.ts
 * @purpose Open/Closed WidgetRegistry implementation and default Kalendar catalog.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
import type { WidgetDefinition, WidgetRegistry } from "./types.ts";

export function createWidgetRegistry(initial: readonly WidgetDefinition[] = []): WidgetRegistry {
  const entries = new Map<string, WidgetDefinition>();

  const registry: WidgetRegistry = {
    register(definition: WidgetDefinition): WidgetRegistry {
      const type = definition.type.trim();
      if (!type) throw new Error("Widget type must not be empty");
      if (entries.has(type)) throw new Error(`Widget type already registered: ${type}`);
      if (definition.defaultSpan.colSpan < 1 || definition.defaultSpan.rowSpan < 1) {
        throw new Error(`Invalid defaultSpan for widget: ${type}`);
      }
      entries.set(type, Object.freeze({ ...definition, type }));
      return registry;
    },
    get(type: string): WidgetDefinition {
      const found = entries.get(type);
      if (!found) throw new Error(`Unknown widget type: ${type}`);
      return found;
    },
    has(type: string): boolean {
      return entries.has(type);
    },
    list(): readonly WidgetDefinition[] {
      return Array.from(entries.values());
    },
    types(): readonly string[] {
      return Array.from(entries.keys());
    }
  };

  for (const definition of initial) {
    registry.register(definition);
  }
  return registry;
}

export const BUILTIN_WIDGETS: readonly WidgetDefinition[] = [
  { type: "agenda", label: "Agenda", icon: "calendar", maxLines: 6, defaultSpan: { colSpan: 2, rowSpan: 1 } },
  { type: "birthday", label: "Aniversários", icon: "cake", maxLines: 8, defaultSpan: { colSpan: 2, rowSpan: 2 } },
  { type: "weather", label: "Clima", icon: "cloud", maxLines: 3, defaultSpan: { colSpan: 1, rowSpan: 1 } },
  { type: "week", label: "Semana", icon: "calendar-days", maxLines: 12, defaultSpan: { colSpan: 2, rowSpan: 3 } },
  { type: "weekend", label: "Fim de semana", icon: "sun", maxLines: 12, defaultSpan: { colSpan: 2, rowSpan: 3 } },
  { type: "notice", label: "Aviso", icon: "bell", maxLines: 4, defaultSpan: { colSpan: 3, rowSpan: 1 } },
  { type: "list", label: "Lista / Tarefas", icon: "check-square", maxLines: 10, defaultSpan: { colSpan: 2, rowSpan: 2 } },
  { type: "agent", label: "Agente IA", icon: "sparkles", maxLines: 8, defaultSpan: { colSpan: 2, rowSpan: 2 } }
];

export const defaultWidgetRegistry: WidgetRegistry = createWidgetRegistry(BUILTIN_WIDGETS);
