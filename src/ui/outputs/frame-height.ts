/** The message an `.html` output posts to its parent to set its frame's height (D28). */
export const FRAME_HEIGHT_MESSAGE = 'post-lab:height';

/** The height in CSS pixels a frame-height message asks for, or undefined for any other message. */
export function frameHeight(data: unknown): number | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, height } = data as { type?: unknown; height?: unknown };
  if (type !== FRAME_HEIGHT_MESSAGE || typeof height !== 'number') return undefined;
  return Number.isFinite(height) && height > 0 ? Math.ceil(height) : undefined;
}
