import { beforeEach, describe, expect, test, vi } from "vitest";
import { Host } from "@/web/background/IPC";
import { acquireSlot, scanGate } from "@/web/modifier-scan/limits";
import {
  parseListing,
  runScan,
  toExalted,
  type ScanOptions,
} from "@/web/modifier-scan/scan";
import fixture from "./listing.fixture.json";

vi.mock("@/web/background/IPC", () => ({ Host: { proxy: vi.fn() } }));
vi.mock("@/web/price-check/trade/common", () => ({
  getTradeEndpoint: () => "trade.test",
  adjustRateLimits: vi.fn(),
  RATE_LIMIT_RULES: { SEARCH: new Set(), FETCH: new Set() },
}));
vi.mock("@/web/modifier-scan/limits", async (original) => ({
  ...(await original<typeof import("@/web/modifier-scan/limits")>()),
  acquireSlot: vi.fn(),
}));

const PRICES: Record<string, number> = {
  exalted: 0.004,
  chaos: 0.02,
  divine: 1,
};
const price = (currency: string) => PRICES[currency];

const entry = (id: string, amount: number, currency = "exalted") => ({
  id,
  listing: { price: { amount, currency }, account: { name: `seller-${id}` } },
  item: {
    explicitMods: [
      { description: "5% [Rarity|Rare] thing", hash: "stat.explicit.stat_1" },
    ],
  },
});

interface Query {
  query: {
    type: string;
    filters: Record<string, { filters: Record<string, any> }>;
  };
}
const searches = () =>
  vi
    .mocked(Host.proxy)
    .mock.calls.filter(([url]) => String(url).includes("/search/"))
    .map(([, init]) => JSON.parse(init!.body as string) as Query);
const fetchCount = () =>
  vi
    .mocked(Host.proxy)
    .mock.calls.filter(([url]) => String(url).includes("/fetch/")).length;
const bandOf = (q: Query) => q.query.filters.trade_filters.filters.price;

/** Each search returns 50 ids priced at `priceFor(band)`. */
function mockTrade(priceFor = (band: { min: number }) => band.min, ids = 50) {
  let n = 0;
  vi.mocked(Host.proxy).mockImplementation(async (url, init) => {
    if (String(url).includes("/search/")) {
      const amount = priceFor(bandOf(JSON.parse(init!.body as string)));
      const result = Array.from({ length: ids }, () => `${n++}@${amount}`);
      return Response.json({ id: "q", result, total: ids });
    }
    const list = String(url).split("/fetch/")[1].split("?")[0].split(",");
    return Response.json({
      result: list.map((id) => entry(id, Number(id.split("@")[1]))),
    });
  });
}

const options = (over: Partial<ScanOptions> = {}): ScanOptions => ({
  type: "Expedition Tablet",
  typeName: "Expedition Tablet",
  range: { min: 1, max: 16, currency: "divine" },
  league: "Some League",
  listingType: "securable",
  price,
  signal: new AbortController().signal,
  onProgress: vi.fn(),
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(Host.proxy).mockReset();
  vi.mocked(acquireSlot).mockReset().mockResolvedValue(undefined);
  scanGate.finish();
  // the gate is shared; an expired block lets the next scan start
  scanGate.block(Date.now() - 3600_000, null);
});

describe("toExalted", () => {
  test("converts through divines", () => {
    expect(toExalted(2, "divine", price)).toBeCloseTo(500);
    expect(toExalted(3, "chaos", price)).toBeCloseTo(15);
    expect(toExalted(7, "exalted", price)).toBe(7);
  });

  test("needs a rate, except for exalted", () => {
    const none = () => undefined;
    expect(toExalted(7, "exalted", none)).toBe(7);
    expect(toExalted(1, "divine", none)).toBeUndefined();
    expect(toExalted(1, "mirror", price)).toBeUndefined();
  });
});

describe("parseListing", () => {
  test("reads the live fixture", () => {
    for (const raw of fixture) {
      const listing = parseListing(raw, price)!;
      expect(listing.mods).toHaveLength(raw.item.explicitMods.length);
      for (const mod of listing.mods) {
        expect(mod.id).toMatch(/^stat_\d+$/);
        expect(mod.text).not.toMatch(/[\d[\]]/);
      }
    }
    expect(parseListing(fixture[1], price)!.mods.map((m) => m.text)).toContain(
      "Expeditions have #% Surpassing chance to contain an additional Verisium Remnant",
    );
  });

  test("reads fractured, desecrated and crafted, not implicit", () => {
    const m = (n: number) => [{ description: "x", hash: `stat.a.stat_${n}` }];
    const raw = {
      ...entry("1", 1),
      item: {
        implicitMods: m(1),
        fracturedMods: m(2),
        desecratedMods: m(3),
        craftedMods: m(4),
      },
    };
    expect(parseListing(raw, price)!.mods.map((x) => x.id)).toEqual([
      "stat_2",
      "stat_3",
      "stat_4",
    ]);
  });

  test("skips null, unpriced and unknown-currency entries", () => {
    expect(parseListing(null, price)).toBeUndefined();
    expect(
      parseListing(
        { ...entry("1", 1), listing: { account: { name: "a" } } },
        price,
      ),
    ).toBeUndefined();
    expect(parseListing(entry("1", 1, "mirror"), price)).toBeUndefined();
  });
});

describe("runScan", () => {
  test("makes 6 searches and 16 fetches when every band is full", async () => {
    mockTrade();
    const opts = options();
    const result = await runScan(opts);
    expect(searches()).toHaveLength(6);
    expect(fetchCount()).toBe(16);
    expect([result.expensiveSize, result.cheapSize]).toEqual([80, 80]);
    expect(result.counts).toEqual({ stat_1: [80, 80] });
    expect(result.texts.stat_1).toEqual(["#% Rare thing"]);
    expect(opts.onProgress).toHaveBeenLastCalledWith(22, 22);
  });

  test("searches by type, non-unique, identified, in exalted bands", async () => {
    mockTrade();
    await runScan(options());
    const { query } = searches()[0];
    expect(query.type).toBe("Expedition Tablet");
    expect(query.filters.type_filters.filters.rarity.option).toBe("nonunique");
    expect(query.filters.misc_filters.filters.identified.option).toBe("true");
    // 1 divine = 250 exalted; min..max in 4 bands, then min/8..min/2 in 2
    expect(searches().map((q) => bandOf(q))).toEqual([
      { min: 250, max: 500 },
      { min: 500, max: 1000 },
      { min: 1000, max: 2000 },
      { min: 2000, max: 4000 },
      { min: 31.25, max: 62.5 },
      { min: 62.5, max: 125 },
    ]);
  });

  test("drops listings priced well outside their sample", async () => {
    // cheap bands return listings worth 200, between cheap and expensive
    mockTrade((band) => (band.min < 250 ? 200 : band.min));
    await expect(runScan(options())).rejects.toThrow(/cheaper/);
  });

  test("allows 15% for differing currency rates", async () => {
    mockTrade((band) => (band.min === 250 ? 220 : band.min));
    expect((await runScan(options())).expensiveSize).toBe(80);
  });

  test("a divine range with no known rate throws before any request", async () => {
    await expect(runScan(options({ price: () => undefined }))).rejects.toThrow(
      /rate/,
    );
    expect(Host.proxy).not.toHaveBeenCalled();
  });

  test("an exalted range also needs rates, to value divine listings", async () => {
    mockTrade();
    await expect(
      runScan(
        options({
          range: { min: 100, max: 3000, currency: "exalted" },
          price: () => undefined,
        }),
      ),
    ).rejects.toThrow(/rate/);
    expect(Host.proxy).not.toHaveBeenCalled();
  });

  test("an empty expensive sample throws an error naming it", async () => {
    mockTrade(undefined, 0);
    await expect(runScan(options())).rejects.toThrow(/price range/);
  });

  test("429 stops at once and blocks the gate for Retry-After", async () => {
    vi.mocked(Host.proxy).mockResolvedValue(
      new Response("", { status: 429, headers: { "retry-after": "300" } }),
    );
    await expect(runScan(options())).rejects.toThrow(/Too many requests/);
    expect(Host.proxy).toHaveBeenCalledTimes(1);
    expect(scanGate.remainingMs(Date.now())).toBeGreaterThan(290_000);
    expect(scanGate.running).toBe(false);
  });

  test("a non-JSON error reports the status", async () => {
    vi.mocked(Host.proxy).mockResolvedValue(
      new Response("<html>", { status: 403 }),
    );
    await expect(runScan(options())).rejects.toThrow(/403/);
  });

  test("shows the trade site's own error message", async () => {
    vi.mocked(Host.proxy).mockResolvedValue(
      Response.json(
        { error: { code: 2, message: "Bad query" } },
        { status: 400 },
      ),
    );
    await expect(runScan(options())).rejects.toThrow("Bad query");
  });

  test("abort stops before the next request and frees the gate", async () => {
    mockTrade();
    const abort = new AbortController();
    vi.mocked(acquireSlot).mockImplementation(async (_l, _r, signal) =>
      signal.throwIfAborted(),
    );
    const onProgress = vi.fn((done: number) => {
      if (done === 3) abort.abort();
    });
    await expect(
      runScan(options({ signal: abort.signal, onProgress })),
    ).rejects.toThrow();
    expect(Host.proxy).toHaveBeenCalledTimes(3);
    expect(scanGate.running).toBe(false);
  });

  test("a second scan inside the cooldown makes no request", async () => {
    mockTrade();
    await runScan(options());
    vi.mocked(Host.proxy).mockClear();
    await expect(runScan(options())).rejects.toThrow(/Next scan in/);
    expect(Host.proxy).not.toHaveBeenCalled();
  });
});
