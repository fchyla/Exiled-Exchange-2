import type { Widget } from "@/web/overlay/widgets";
import type { Capture, RateBook } from "./currencies";

export function applyCapture(book: RateBook, c: Capture): RateBook {
  return { ...book, [`${c.from}>${c.to}`]: c };
}

export function isStale(
  capturedAt: number,
  now: number,
  staleMinutes: number,
): boolean {
  return now - capturedAt > staleMinutes * 60000;
}

export const initArbitrageWidget = (wmId = 0): Widget => ({
  wmId,
  wmType: "currency-arbitrage",
  wmTitle: "",
  wmWants: "hide",
  wmZorder: null,
  wmFlags: ["uninitialized"],
});

/** Adds the single arbitrage widget to configs saved before it existed. */
export function ensureArbitrageWidget(widgets: Widget[]): void {
  if (widgets.some((w) => w.wmType === "currency-arbitrage")) return;
  widgets.push(
    initArbitrageWidget(Math.max(0, ...widgets.map((w) => w.wmId)) + 1),
  );
}
