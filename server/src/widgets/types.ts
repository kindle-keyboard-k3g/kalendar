/**
 * @file types.ts
 * @purpose SOLID contracts (ISP/DIP) for Kalendar widgets on the e-ink display.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */

export interface WidgetSpan {
  readonly colSpan: number;
  readonly rowSpan: number;
}

export interface WidgetMetadata {
  readonly type: string;
  readonly label: string;
  readonly icon: string;
  readonly maxLines: number;
}

export interface WidgetLayoutSpec {
  readonly defaultSpan: WidgetSpan;
}

export interface WidgetDefinition extends WidgetMetadata, WidgetLayoutSpec {}

export interface WidgetRegistry {
  register(definition: WidgetDefinition): WidgetRegistry;
  get(type: string): WidgetDefinition;
  has(type: string): boolean;
  list(): readonly WidgetDefinition[];
  types(): readonly string[];
}
