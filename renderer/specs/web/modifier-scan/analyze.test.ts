import { describe, expect, test } from "vitest";
import {
  dedupe,
  displayRows,
  findComparison,
  pickEvenly,
  priceBands,
  rankMods,
  shareChange,
  summarize,
} from "@/web/modifier-scan/analyze";
import type {
  Listing,
  ScanResult,
  ScanSummary,
} from "@/web/modifier-scan/types";

const mod = (id: string) => ({ id, text: id });
const listing = (id: string, account: string, ...mods: string[]): Listing => ({
  id,
  account,
  priceEx: 1,
  mods: mods.map(mod),
});
const HOUR = 3600_000;
const summary = (over: Partial<ScanSummary> = {}): ScanSummary => ({
  at: 0,
  league: "L",
  type: "Expedition Tablet",
  min: 1,
  max: 20,
  currency: "divine",
  expensiveSize: 80,
  cheapSize: 80,
  counts: {},
  ...over,
});
const result = (
  counts: ScanResult["counts"],
  pairs: ScanResult["pairs"] = {},
): ScanResult => ({
  ...summary({ counts }),
  texts: Object.fromEntries(Object.keys(counts).map((id) => [id, [id]])),
  pairs,
});

describe("sampling", () => {
  test("bands have equal price ratios", () => {
    const bands = priceBands(1, 16, 4);
    const expected = [1, 2, 2, 4, 4, 8, 8, 16];
    expect(bands).toHaveLength(4);
    bands.flat().forEach((n, i) => expect(n).toBeCloseTo(expected[i]));
  });

  test("pickEvenly spans the list, first and last included", () => {
    expect(pickEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8], 3)).toEqual([0, 4, 8]);
    expect(pickEvenly([1, 2], 20)).toEqual([1, 2]);
    expect(pickEvenly([], 20)).toEqual([]);
  });

  test("dedupe drops a repeated listing id", () => {
    expect(
      dedupe([listing("1", "x", "a"), listing("1", "y", "b")]),
    ).toHaveLength(1);
  });

  test("dedupe drops one seller's same modifier set, in any order", () => {
    expect(
      dedupe([listing("1", "x", "a", "b"), listing("2", "x", "b", "a")]),
    ).toHaveLength(1);
  });

  test("dedupe keeps other modifier sets and other sellers", () => {
    expect(
      dedupe([
        listing("1", "x", "a"),
        listing("2", "x", "b"),
        listing("3", "y", "a"),
      ]),
    ).toHaveLength(3);
  });
});

describe("summarize", () => {
  test("counts a modifier once per tablet, per sample", () => {
    const s = summarize(
      [listing("1", "x", "a", "a", "b")],
      [listing("2", "y", "b")],
    );
    expect(s.counts).toEqual({ a: [1, 0], b: [1, 1] });
    expect([s.expensiveSize, s.cheapSize]).toEqual([1, 1]);
  });

  test("pairs are symmetric and come from expensive tablets only", () => {
    const s = summarize(
      [listing("1", "x", "a", "b")],
      [listing("2", "y", "a", "c")],
    );
    expect(s.pairs).toEqual({ a: { b: 1 }, b: { a: 1 } });
  });

  test("keeps every wording of a modifier", () => {
    const s = summarize(
      [{ ...listing("1", "x"), mods: [{ id: "a", text: "# Shrine" }] }],
      [{ ...listing("2", "y"), mods: [{ id: "a", text: "# Shrines" }] }],
    );
    expect(s.texts.a).toEqual(["# Shrine", "# Shrines"]);
  });
});

describe("rankMods", () => {
  test("score uses add-one smoothing", () => {
    const [a] = rankMods(result({ a: [32, 5] }), "score");
    expect(a.score).toBeCloseTo(5.5);
    expect(a.expensiveShare).toBe(0.4);
    expect(a.cheapShare).toBe(0.0625);
  });

  test("drops modifiers seen under 5 times or no more common than in cheap", () => {
    const r = result({ a: [4, 0], b: [5, 0], c: [40, 40] });
    expect(rankMods(r, "score").map((m) => m.id)).toEqual(["b"]);
  });

  test("common sort keeps those and orders by expensive share", () => {
    const r = result({ a: [4, 0], b: [5, 0], c: [40, 40] });
    expect(rankMods(r, "common").map((m) => m.id)).toEqual(["c", "b"]);
  });

  test("returns at most 10", () => {
    const counts = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`m${i}`, [10, 0]]),
    ) as ScanResult["counts"];
    expect(rankMods(result(counts), "score")).toHaveLength(10);
  });

  test("oftenWith is the most frequent partner", () => {
    const r = result({ a: [10, 0] }, { a: { c: 2, b: 7 } });
    expect(rankMods(r, "score")[0].oftenWith).toEqual({ id: "b", share: 0.7 });
  });

  test("an empty sample does not produce NaN", () => {
    const r = { ...result({}), expensiveSize: 0, cheapSize: 0 };
    expect(rankMods(r, "score")).toEqual([]);
  });
});

describe("displayRows", () => {
  // a is over-represented; c is common everywhere, so only "common" lists it
  const counts: ScanResult["counts"] = { a: [5, 0], c: [40, 40] };
  for (let i = 0; i < 10; i++) counts[`m${i}`] = [20, 5];
  const ids = (sort: "score" | "common", selected: string[]) =>
    displayRows(result(counts), sort, selected).map((r) => r.id);

  test("adds selected modifiers the current sort leaves out", () => {
    expect(ids("score", ["c"])).toContain("c");
    expect(ids("common", ["a"])).toContain("a");
  });

  test("adds nothing else, and no duplicates", () => {
    expect(ids("score", [])).toHaveLength(10);
    expect(ids("common", ["c"]).filter((id) => id === "c")).toHaveLength(1);
  });
});

describe("comparison", () => {
  const now = summary({ at: 100 * HOUR });
  const ago = (h: number, over: Partial<ScanSummary> = {}) =>
    summary({ at: (100 - h) * HOUR, ...over });

  test("picks the newest scan at least 24 h older", () => {
    expect(findComparison(now, [ago(60), ago(30), ago(2)])).toEqual(ago(30));
  });

  test("falls back to the previous scan", () => {
    expect(findComparison(now, [ago(5), ago(2)])).toEqual(ago(2));
  });

  test("does not compare a scan with itself", () => {
    expect(findComparison(now, [now])).toBeUndefined();
  });

  test.each<Partial<ScanSummary>>([
    { league: "M" },
    { type: "Breach Tablet" },
    { min: 2 },
    { max: 30 },
    { currency: "exalted" },
  ])("ignores a scan with a different %o", (over) => {
    expect(findComparison(now, [ago(30, over)])).toBeUndefined();
  });

  test("shareChange is in points, or new", () => {
    const cur = summary({ expensiveSize: 100, counts: { a: [62, 0] } });
    const prev = (counts: ScanSummary["counts"]) =>
      summary({ expensiveSize: 50, counts });
    expect(shareChange("a", cur, prev({ a: [22, 0] }))).toBeCloseTo(18);
    expect(shareChange("a", cur, prev({}))).toBe("new");
    expect(shareChange("a", cur, prev({ a: [0, 3] }))).toBe("new");
  });
});
