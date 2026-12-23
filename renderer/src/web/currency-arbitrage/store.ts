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
