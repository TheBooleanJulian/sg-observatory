/** Small map icons, drawn once at runtime at twice their size so they stay sharp. Coordinates are in a 24-unit box. */
export const BOLT_PATH = "M13.5 1.5 4.5 13.5h6L9 22.5l10.5-13h-6.6z";
export const FLAME_PATH = "M12 2c1 4 6 6.5 6 12a6 6 0 0 1-12 0c0-2.600 1.300-4.200 2.500-5.500.3 1.700 1 2.600 2 3C10 8 10.500 5 12 2z";
export const PLANE_PATH = "M12 1.500c.9 0 1.500 1.100 1.500 2.700v5l8 4.800v2.200l-8-2.500v4.600l2.300 1.800v1.700L12 20.800l-3.800 1v-1.700l2.300-1.800v-4.600l-8 2.500V14l8-4.800v-5c0-1.600.6-2.700 1.500-2.700z";

/** Data colours, not interface colours. The dark outline keeps them readable on both themes. */
export const LIGHTNING_YELLOW = "#ffd91a";
export const FIRE_ORANGE = "#e76624"; // the middle of the temperature ramp
export const ICON_OUTLINE = "#05060d";

export interface MapIcon {
  width: number;
  height: number;
  data: Uint8Array;
}

/** `fill` null draws a plain shape for an SDF image, which the layer then tints. */
export function pathIcon(path: string, fill: string | null, size = 24): MapIcon {
  const px = size * 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(px / 24, px / 24);
  const shape = new Path2D(path);
  if (fill) {
    ctx.strokeStyle = ICON_OUTLINE;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.stroke(shape);
  }
  ctx.fillStyle = fill ?? "#000";
  ctx.fill(shape);
  return { width: px, height: px, data: new Uint8Array(ctx.getImageData(0, 0, px, px).data.buffer) };
}
