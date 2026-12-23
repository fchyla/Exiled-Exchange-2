import { describe, expect, test } from "vitest";
import {
  bestPaths,
  findLoops,
  quickReference,
  wholeChain,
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

function mini(
  over: Record<string, Partial<Capture>>,
  rates: Record<string, number>,
): RateBook {
  const book: RateBook = {};
  for (const [k, rate] of Object.entries(rates)) {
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
const dc = (
  r: number,
  c: number,
  over: Record<string, Partial<Capture>> = {},
) => mini(over, { "divine>chaos": r, "chaos>divine": c });

describe("wholeChain", () => {
  test("floors every step", () => {
    expect(wholeChain(dc(24.88, 1), ["divine", "chaos"], 1)).toEqual([1, 24]);
  });
  test("float epsilon", () => {
    expect(wholeChain(dc(1.15, 1), ["divine", "chaos"], 100)).toEqual([
      100, 115,
    ]);
  });
  test("start below 1", () => {
    expect(wholeChain(dc(2, 1), ["divine", "chaos"], 0)).toBeNull();
  });
});

describe("whole-orb loops", () => {
  const book = dc(10.5, 1 / 10);
  test("smallest paying start", () => {
    const l = find(book, "divine", "chaos", "divine")!;
    expect(l.counts).toEqual([20, 210, 21]);
    expect(l.gain).toBe(1);
    expect(l.wholePct).toBe(5);
    expect(l.rotation).toEqual(["divine", "chaos", "divine"]);
  });
  test("rotation choice", () => {
    const l = find(dc(0.27, 3.9), "divine", "chaos", "divine")!;
    expect(l.rotation).toEqual(["chaos", "divine", "chaos"]);
    expect(l.counts).toEqual([20, 78, 21]);
    expect(l.path).toEqual(["divine", "chaos", "divine"]);
  });
  test("tie keeps canonical rotation", () => {
    const l = find(dc(25.5, 1 / 25), "divine", "chaos", "divine")!;
    expect(l.rotation).toEqual(l.path);
    expect(l.counts).toEqual([50, 1275, 51]);
  });
  test("stock cap cuts one rotation, the other still pays", () => {
    const l = find(
      dc(10.5, 1 / 10, { "divine>chaos": { stock: 100 } }),
      "divine",
      "chaos",
      "divine",
    )!;
    expect(l.rotation).toEqual(["chaos", "divine", "chaos"]);
    expect(l.counts).toEqual([20, 2, 21]);
  });
  test("stock cap on every rotation", () => {
    const l = find(
      dc(10.5, 1 / 10, {
        "divine>chaos": { stock: 100 },
        "chaos>divine": { stock: 1 },
      }),
      "divine",
      "chaos",
      "divine",
    )!;
    expect(l.counts).toBeNull();
    expect(l.gain).toBeNull();
  });
  test("posted leg is not capped by the top row's stock", () => {
    const l = find(
      dc(10.5, 1 / 10, {
        "divine>chaos": { stock: 210, postedRate: 11 },
      }),
      "divine",
      "chaos",
      "divine",
    )!;
    expect(l.counts).toEqual([20, 210, 21]);
    expect(l.postedCounts).toEqual([20, 220, 22]);
  });
  test("product < 1 never pays", () => {
    const l = find(dc(9, 1 / 10), "divine", "chaos", "divine")!;
    expect(l.counts).toBeNull();
    expect(l.wholePct).toBeNull();
    expect(l.postedCounts).toBeNull();
  });
  test("postedCounts", () => {
    const f = (o: Record<string, Partial<Capture>>) =>
      find(dc(10.5, 1 / 10, o), "divine", "chaos", "divine")!;
    expect(f({ "chaos>divine": { postedRate: 1 / 9.9 } }).postedCounts).toEqual(
      [20, 210, 21],
    );
    expect(
      f({
        "chaos>divine": { postedRate: 1 / 9.9 },
        "divine>chaos": { postedRate: 11 },
      }).postedCounts,
    ).toEqual([20, 220, 22]);
    expect(f({}).postedCounts).toBeNull();
  });
});

describe("bestPaths", () => {
  test("amount 1", () => {
    const r = bestPaths(mk(), "divine", "exalted", 1);
    expect(r.direct).toEqual([1, 298]);
    expect(r.twoStep).toEqual({ via: ["chaos"], counts: [1, 27, 299] });
    expect(r.threeStep).toEqual({
      via: ["annul", "chaos"],
      counts: [1, 2, 19, 210],
    });
  });
  test("amount 10", () => {
    const r = bestPaths(mk(), "divine", "exalted", 10);
    expect(r.direct).toEqual([10, 2980]);
    expect(r.twoStep!.counts).toEqual([10, 272, 3019]);
    expect(r.threeStep!.counts).toEqual([10, 26, 254, 2819]);
  });
  test("fractional amount floors; below 1 is null", () => {
    expect(bestPaths(mk(), "divine", "exalted", 2.7)).toEqual(
      bestPaths(mk(), "divine", "exalted", 2),
    );
    expect(bestPaths(mk(), "divine", "exalted", 0)).toEqual({
      direct: null,
      twoStep: null,
      threeStep: null,
    });
  });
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
