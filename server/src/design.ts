/**
 * @file design.ts
 * @purpose Define shared grayscale display design tokens.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
export const CARD_INSET = 4;
export const GLASS_OPACITY = 0.68;
export const BLUR_RADIUS = 8;
export const TEXT_INSET = 18;
export const DETAIL_FLAG = 1;
export const DETAIL_MAX_WIDTH = 360;
export const DETAIL_MAX_HEIGHT = 380;

/** Return the protocol's deterministic rounded-card radius from positive pixel dimensions. */
export function cardRadius(width: number, height: number): number {
  if (width <= 0 || height <= 0) throw new RangeError("Invalid card dimensions");
  return Math.min(24, Math.floor(Math.min(width, height) / 6));
}
