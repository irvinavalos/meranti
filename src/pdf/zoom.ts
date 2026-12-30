// The sizes a PDF is shown at.

const STEPS = [0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4];
const [SMALLEST, LARGEST] = [STEPS[0], STEPS.at(-1)!];

/** Null if it is at the end already. */
export const nextZoom = (zoom: number, direction: 1 | -1): number | null =>
  (direction > 0 ? STEPS.find((z) => z > zoom + 0.005) : [...STEPS].reverse().find((z) => z < zoom - 0.005)) ?? null;

/** After turning the wheel. A notch of a mouse is about a tenth; a touchpad sends many small steps. */
export function wheelZoom(zoom: number, { deltaY, deltaMode }: Pick<WheelEvent, "deltaY" | "deltaMode">): number {
  const pixels = Math.max(-120, Math.min(120, deltaMode === 0 ? deltaY : deltaY * 40));
  return Math.max(SMALLEST, Math.min(LARGEST, zoom * Math.exp(-pixels / 1000)));
}

/** Null fits the page to the pane. */
export const isZoom = (v: unknown): v is number | null => v === null || (typeof v === "number" && v >= SMALLEST && v <= LARGEST);
