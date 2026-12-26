import { shallowRef } from "vue";
import type { RateLimiter } from "@/web/price-check/trade/RateLimiter";

export const COOLDOWN_MS = 60_000;
export const MAX_REQUESTS = { SEARCH: 12, FETCH: 20 } as const;
/** Slots one price check needs at first */
export const RESERVE = { SEARCH: 1, FETCH: 2 } as const;
const POLL_MS = 250;

export type RequestKind = keyof typeof MAX_REQUESTS;

export class ScanGate {
  private readonly _running = shallowRef(false);
  private readonly blockedUntil = shallowRef(0);

  get running() {
    return this._running.value;
  }

  start(now: number) {
    if (this.running) throw new Error("A scan is already running");
    const wait = this.remainingMs(now);
    if (wait) {
      throw new Error(`Next scan in ${Math.ceil(wait / 1000)} seconds`);
    }
    this._running.value = true;
    this.blockedUntil.value = now + COOLDOWN_MS;
  }

  finish() {
    this._running.value = false;
  }

  block(now: number, retryAfterSec: number | null) {
    this.blockedUntil.value =
      now + Math.max(COOLDOWN_MS, (retryAfterSec ?? 0) * 1000);
  }

  remainingMs(now: number) {
    return Math.max(0, this.blockedUntil.value - now);
  }
}

export const scanGate = new ScanGate();

export class RequestBudget {
  private readonly used = { SEARCH: 0, FETCH: 0 };

  use(kind: RequestKind) {
    if (this.used[kind] >= MAX_REQUESTS[kind]) {
      throw new Error("The scan reached its request limit");
    }
    this.used[kind] += 1;
  }
}

export function hasFreeSlot(limiters: Iterable<RateLimiter>, reserve: number) {
  return [...limiters].every(
    (limiter) => limiter.available > reserve || !limiter.stack.length,
  );
}

export async function acquireSlot(
  limiters: Set<RateLimiter>,
  reserve: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  // the set's contents change whenever the server reports new limits
  while (!hasFreeSlot(limiters, reserve)) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    signal.throwIfAborted();
  }
  for (const limiter of limiters) limiter.wait();
}
