import type { Viewport } from '@xyflow/react';

const pattern = /^#(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/;

/** The viewport kept in the URL's hash as `#x,y,zoom`, so a refresh opens where the user was. */
export function parseViewportHash(hash: string): Viewport | undefined {
  const match = pattern.exec(hash);
  if (match === null) return undefined;
  const [, x, y, zoom] = match;
  return Number(zoom) > 0 ? { x: Number(x), y: Number(y), zoom: Number(zoom) } : undefined;
}

export function formatViewportHash({ x, y, zoom }: Viewport): string {
  return `#${String(Math.round(x))},${String(Math.round(y))},${String(Number(zoom.toFixed(3)))}`;
}
