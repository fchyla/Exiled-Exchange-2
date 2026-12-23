import { describe, expect, test } from "vitest";
import {
  applyCapture,
  ensureArbitrageWidget,
  isStale,
} from "@/web/currency-arbitrage/store";
import type { Capture } from "@/web/currency-arbitrage/currencies";

const cap = (over: Partial<Capture> = {}): Capture => ({
  from: "divine",
  to: "exalted",
  rate: 296,
  postedRate: 297,
  stock: 1000,
  capturedAt: 1,
  ...over,
});

describe("applyCapture", () => {
  test("sets the from>to key on an empty book", () => {
    const c = cap();
    expect(applyCapture({}, c)).toEqual({ "divine>exalted": c });
  });

  test("replaces an earlier capture of the same direction", () => {
    const book = applyCapture({}, cap());
    const next = applyCapture(book, cap({ rate: 300, capturedAt: 2 }));
    expect(next["divine>exalted"]!.rate).toBe(300);
    expect(next["divine>exalted"]!.capturedAt).toBe(2);
    expect(book["divine>exalted"]!.rate).toBe(296); // input not mutated
  });

  test("the reverse direction leaves the forward rate untouched", () => {
    const fwd = cap();
    const next = applyCapture(
      applyCapture({}, fwd),
      cap({ from: "exalted", to: "divine", rate: 1 / 300 }),
    );
    expect(next["divine>exalted"]).toBe(fwd);
    expect(next["exalted>divine"]!.rate).toBeCloseTo(1 / 300);
  });
});

describe("isStale", () => {
  test("exactly at the threshold is fresh, past it is stale", () => {
    expect(isStale(0, 5 * 60000, 5)).toBe(false);
    expect(isStale(0, 5 * 60000 + 1, 5)).toBe(true);
  });
});

describe("ensureArbitrageWidget", () => {
  const w = (wmId: number, wmType: string) => ({
    wmId,
    wmType,
    wmTitle: "",
    wmWants: "hide" as const,
    wmZorder: null,
    wmFlags: [],
  });

  test("adds one uninitialized widget with the next free id", () => {
    const widgets = [w(1, "widget-menu"), w(7, "library")];
    ensureArbitrageWidget(widgets);
    const added = widgets.filter((x) => x.wmType === "currency-arbitrage");
    expect(added).toEqual([
      {
        wmId: 8,
        wmType: "currency-arbitrage",
        wmTitle: "",
        wmWants: "hide",
        wmZorder: null,
        wmFlags: ["uninitialized"],
      },
    ]);
  });

  test("leaves an existing widget alone", () => {
    const widgets = [w(1, "widget-menu"), w(2, "currency-arbitrage")];
    ensureArbitrageWidget(widgets);
    ensureArbitrageWidget(widgets);
    expect(widgets).toEqual([w(1, "widget-menu"), w(2, "currency-arbitrage")]);
  });
});
