import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { RateLimiter } from "@/web/price-check/trade/RateLimiter";
import {
  acquireSlot,
  hasFreeSlot,
  RequestBudget,
  ScanGate,
} from "@/web/modifier-scan/limits";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const used = (max: number, window: number, count: number) => {
  const limiter = new RateLimiter(max, window);
  for (let i = 0; i < count; i++) limiter.wait();
  return limiter;
};

describe("ScanGate", () => {
  test("only one scan runs at a time", () => {
    const gate = new ScanGate();
    gate.start(0);
    expect(gate.running).toBe(true);
    expect(() => gate.start(120_000)).toThrow();
    gate.finish();
    expect(gate.running).toBe(false);
  });

  test("60 s must pass between scan starts", () => {
    const gate = new ScanGate();
    expect(gate.remainingMs(0)).toBe(0);
    gate.start(0);
    gate.finish();
    expect(gate.remainingMs(20_000)).toBe(40_000);
    expect(() => gate.start(59_999)).toThrow();
    expect(() => gate.start(60_000)).not.toThrow();
  });

  test.each([
    [300, 300_000],
    [5, 60_000],
    [null, 60_000],
  ])("block with Retry-After %s waits %i ms", (retryAfter, expected) => {
    const gate = new ScanGate();
    gate.block(0, retryAfter);
    expect(gate.remainingMs(0)).toBe(expected);
  });
});

test("budget throws on search 13 and fetch 21", () => {
  const budget = new RequestBudget();
  for (let i = 0; i < 12; i++) budget.use("SEARCH");
  for (let i = 0; i < 20; i++) budget.use("FETCH");
  expect(() => budget.use("SEARCH")).toThrow();
  expect(() => budget.use("FETCH")).toThrow();
});

describe("hasFreeSlot", () => {
  test("a single-slot limiter can be used when idle", () => {
    expect(hasFreeSlot([used(1, 5, 0)], 1)).toBe(true);
    expect(hasFreeSlot([used(1, 5, 1)], 1)).toBe(false);
  });

  test("the reserve stays free for price checks", () => {
    expect(hasFreeSlot([used(5, 10, 3)], 1)).toBe(true);
    const limiter = used(5, 10, 4);
    expect(hasFreeSlot([limiter], 1)).toBe(false);
    expect(limiter.available).toBe(1);
  });

  test("every limiter must have room", () => {
    expect(hasFreeSlot([used(5, 10, 0), used(15, 60, 14)], 1)).toBe(false);
  });
});

describe("acquireSlot", () => {
  test("waits, then takes one slot from each limiter", async () => {
    const limiters = new Set([used(1, 5, 1), used(15, 60, 0)]);
    const done = vi.fn();
    const slot = acquireSlot(limiters, 1, new AbortController().signal);
    slot.then(done);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(done).toHaveBeenCalled();
    expect([...limiters].map((l) => l.stack.length)).toEqual([1, 1]);
  });

  test("uses limiters added while it waits", async () => {
    const limiters = new Set([used(1, 1000, 1)]);
    const done = vi.fn();
    acquireSlot(limiters, 1, new AbortController().signal).then(done);
    await vi.advanceTimersByTimeAsync(500);
    limiters.clear();
    const fresh = used(5, 10, 0);
    limiters.add(fresh);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toHaveBeenCalled();
    expect(fresh.stack).toHaveLength(1);
  });

  test("rejects on abort and takes no slot", async () => {
    const limiter = used(5, 10, 4);
    const abort = new AbortController();
    const slot = acquireSlot(new Set([limiter]), 1, abort.signal);
    const rejected = expect(slot).rejects.toThrow();
    abort.abort();
    await vi.advanceTimersByTimeAsync(500);
    await rejected;
    expect(limiter.stack).toHaveLength(4);
  });
});
