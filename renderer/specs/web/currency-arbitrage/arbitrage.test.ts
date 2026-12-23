import { describe, expect, test } from "vitest";
import {
  bestPaths,
  findLoops,
  quickReference,
} from "@/web/currency-arbitrage/arbitrage";
import type {
  Capture,
  CurrencyId,
  RateBook,
  RateKey,
} from "@/web/currency-arbitrage/currencies";

const SHEET: Record<string, number> = {
  "divine>chaos": 27.21,
  "divine>annul": 2.67,
  "divine>exalted": 298,
  "divine>fracturing": 1 / 2.6,
  "chaos>divine": 1 / 27.4,
  "chaos>annul": 0.1,
  "chaos>exalted": 11.1,
  "chaos>fracturing": 1 / 71,
  "annul>divine": 1 / 2.8,
  "annul>chaos": 9.8,
  "annul>exalted": 97.5,
  "annul>fracturing": 0.1,
  "exalted>divine": 1 / 299,
  "exalted>chaos": 1 / 11.38,
  "exalted>annul": 1 / 99,
  "exalted>fracturing": 1 / 690,
  "fracturing>divine": 2.62,
  "fracturing>chaos": 69.5,
  "fracturing>annul": 5,
  "fracturing>exalted": 674,
};

function mk(over: Record<string, Partial<Capture>> = {}): RateBook {
  const book: RateBook = {};
  for (const [k, rate] of Object.entries(SHEET)) {
    const [from, to] = k.split(">") as [CurrencyId, CurrencyId];
    book[k as RateKey] = {
      from,
      to,
      rate,
      postedRate: null,
      stock: 1e9,
      capturedAt: 0,
      ...over[k],
    };
  }
  return book;
}

const find = (book: RateBook, ...path: CurrencyId[]) =>
  findLoops(book).find((l) => l.path.join() === path.join());

describe("findLoops", () => {
  test("counts", () => {
    const loops = findLoops(mk());
    expect(loops.filter((l) => l.path.length === 3)).toHaveLength(10);
    expect(loops.filter((l) => l.path.length === 4)).toHaveLength(20);
  });
  test("products", () => {
    const b = mk();
    const l2 = find(b, "divine", "fracturing", "divine")!;
    expect(l2.product).toBeCloseTo(1.00769230769231, 6);
    expect(l2.profitPct).toBeCloseTo(0.769230769230767, 6);
    expect(
      find(b, "divine", "chaos", "exalted", "divine")!.product,
    ).toBeCloseTo(1.01013712374582, 6);
    expect(
      find(b, "divine", "exalted", "fracturing", "divine")!.product,
    ).toBeCloseTo(1.13153623188406, 6);
  });
  test("rotation dedupe", () => {
    const b = mk();
    expect(find(b, "chaos", "exalted", "fracturing", "chaos")).toBeDefined();
    expect(
      find(b, "exalted", "fracturing", "chaos", "exalted"),
    ).toBeUndefined();
    expect(find(b, "chaos", "annul", "exalted", "chaos")!.product).toBeCloseTo(
      0.85676625659051,
      6,
    );
  });
  test("missing leg", () => {
    const b = mk();
    delete b["divine>exalted"];
    const loops = findLoops(b);
    expect(
      loops.some((l) =>
        l.path.some((p, i) => p === "divine" && l.path[i + 1] === "exalted"),
      ),
    ).toBe(false);
    expect(bestPaths(b, "divine", "exalted", 1).direct).toBeNull();
  });
  test("stockLimit", () => {
    const b = mk({ "divine>fracturing": { stock: 2 } });
    expect(find(b, "divine", "fracturing", "divine")!.stockLimit).toBeCloseTo(
      5.2,
      6,
    );
  });
  test("postedProfitPct", () => {
    const b = mk({ "divine>fracturing": { postedRate: 1 / 2.59 } });
    expect(
      find(b, "divine", "fracturing", "divine")!.postedProfitPct,
    ).toBeCloseTo(((1 / 2.59) * 2.62 - 1) * 100, 6);
    expect(find(b, "divine", "chaos", "divine")!.postedProfitPct).toBeNull();
  });
  test("oldestAt", () => {
    const b = mk({
      "divine>fracturing": { capturedAt: 5 },
      "fracturing>divine": { capturedAt: 3 },
    });
    expect(find(b, "divine", "fracturing", "divine")!.oldestAt).toBe(3);
  });
});

test("bestPaths", () => {
  const r = bestPaths(mk(), "divine", "exalted", 1);
  expect(r.direct).toBeCloseTo(298, 6);
  expect(r.twoStep!.via).toEqual(["chaos"]);
  expect(r.twoStep!.amount).toBeCloseTo(302.031, 6);
  expect(r.threeStep!.via).toEqual(["fracturing", "chaos"]);
  expect(r.threeStep!.amount).toBeCloseTo(296.711538461538, 6);
});

test("quickReference", () => {
  const q = quickReference(mk(), {
    divine: 1,
    chaos: 1,
    annul: 1,
    exalted: 33,
    fracturing: 1,
  });
  expect(q.exalted.divine).toBeCloseTo(0.110367892976589, 6);
  expect(q.exalted.exalted).toBe(33);
});
