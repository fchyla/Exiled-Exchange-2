import { parseAffixStrings } from "@/parser/Parser";
import { Host } from "@/web/background/IPC";
import {
  adjustRateLimits,
  getTradeEndpoint,
  RATE_LIMIT_RULES,
} from "@/web/price-check/trade/common";
import type { SearchResult } from "@/web/price-check/trade/pathofexile-trade";
import { dedupe, pickEvenly, priceBands, summarize } from "./analyze";
import {
  acquireSlot,
  RequestBudget,
  RESERVE,
  scanGate,
  type RequestKind,
} from "./limits";
import type { Listing, Mod, ScanRange, ScanResult, TabletType } from "./types";

const FETCH_SIZE = 10;
const EXPENSIVE = { bands: 4, perBand: 20 };
const CHEAP = { bands: 2, perBand: 40 };
/** The trade site and poe.ninja disagree on currency rates by about 10% */
const PRICE_TOLERANCE = 0.15;
const MOD_GROUPS = [
  "explicitMods",
  "fracturedMods",
  "desecratedMods",
  "craftedMods",
] as const;

export type PriceInDivines = (tradeCurrency: string) => number | undefined;

export interface ScanOptions {
  type: TabletType;
  /** the type's name in the game client's language */
  typeName: string;
  range: ScanRange;
  league: string;
  listingType: "any" | "online" | "securable" | "available";
  price: PriceInDivines;
  signal: AbortSignal;
  /** counts requests */
  onProgress: (done: number, total: number) => void;
}

interface RawMod {
  description: string;
  hash?: string;
}

interface RawEntry {
  id: string;
  listing: {
    price?: { amount: number; currency: string };
    account: { name: string };
  };
  item: Partial<Record<(typeof MOD_GROUPS)[number], Array<RawMod | string>>>;
}

export function toExalted(
  amount: number,
  tradeCurrency: string,
  price: PriceInDivines,
): number | undefined {
  if (tradeCurrency === "exalted") return amount;
  const exalted = price("exalted");
  const other = price(tradeCurrency);
  return exalted && other ? (amount * other) / exalted : undefined;
}

function parseMod(raw: RawMod | string): Mod {
  const { description, hash } =
    typeof raw === "string" ? { description: raw, hash: undefined } : raw;
  const text = parseAffixStrings(description).replace(
    /[+-]?\d+(?:\.\d+)?/g,
    "#",
  );
  return { id: hash?.match(/stat_[\d|]+/)?.[0] ?? text, text };
}

export function parseListing(
  entry: unknown,
  price: PriceInDivines,
): Listing | undefined {
  const raw = entry as RawEntry | null;
  if (!raw?.listing.price) return undefined;
  const { amount, currency } = raw.listing.price;
  const priceEx = toExalted(amount, currency, price);
  if (priceEx === undefined) return undefined;
  return {
    id: raw.id,
    account: raw.listing.account.name,
    priceEx,
    mods: MOD_GROUPS.flatMap((group) => raw.item[group] ?? []).map(parseMod),
  };
}

async function request<T>(
  kind: RequestKind,
  path: string,
  budget: RequestBudget,
  signal: AbortSignal,
  init?: RequestInit,
): Promise<T> {
  budget.use(kind);
  await acquireSlot(RATE_LIMIT_RULES[kind], RESERVE[kind], signal);
  const response = await Host.proxy(
    `${getTradeEndpoint()}/api/trade2/${path}`,
    {
      ...init,
      signal,
    },
  );
  adjustRateLimits(RATE_LIMIT_RULES[kind], response.headers);

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after")) || null;
    scanGate.block(Date.now(), retryAfter);
    throw new Error("Too many requests to the trade site. Try again later.");
  }
  const data = (await response.json().catch(() => null)) as
    (T & { error?: { message: string } | null }) | null;
  if (data?.error) throw new Error(data.error.message);
  if (!response.ok || !data) {
    throw new Error(`The trade site answered with HTTP ${response.status}`);
  }
  return data;
}

function searchBody(opts: ScanOptions, [min, max]: [number, number]) {
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    query: {
      status: { option: opts.listingType },
      type: opts.typeName,
      stats: [{ type: "and", filters: [] }],
      filters: {
        type_filters: { filters: { rarity: { option: "nonunique" } } },
        misc_filters: { filters: { identified: { option: "true" } } },
        // no currency option: the site compares every currency in exalted
        trade_filters: {
          filters: { price: { min: round(min), max: round(max) } },
        },
      },
    },
    sort: { price: "asc" },
  };
}

export async function runScan(opts: ScanOptions): Promise<ScanResult> {
  const { range, price, signal } = opts;
  // without rates, divine and chaos listings would silently go missing
  if (!price("divine") || !price("exalted")) {
    throw new Error(
      "Currency rates are not loaded. Try again in a moment. Private leagues have no rates.",
    );
  }
  const min = toExalted(range.min, range.currency, price)!;
  const max = toExalted(range.max, range.currency, price)!;
  if (!(min > 0 && min < max)) throw new Error("Invalid price range");

  const budget = new RequestBudget();
  let done = 0;
  let total = [EXPENSIVE, CHEAP].reduce(
    (sum, s) => sum + s.bands * (1 + s.perBand / FETCH_SIZE),
    0,
  );
  const step = () => opts.onProgress(++done, total);

  async function sample(
    low: number,
    high: number,
    { bands, perBand }: typeof EXPENSIVE,
  ): Promise<Listing[]> {
    const listings: Listing[] = [];
    for (const band of priceBands(low, high, bands)) {
      const found = await request<SearchResult>(
        "SEARCH",
        `search/${encodeURIComponent(opts.league)}`,
        budget,
        signal,
        {
          method: "POST",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(searchBody(opts, band)),
        },
      );
      const ids = pickEvenly(found.result, perBand);
      total -=
        (perBand - Math.ceil(ids.length / FETCH_SIZE) * FETCH_SIZE) /
        FETCH_SIZE;
      step();
      for (let i = 0; i < ids.length; i += FETCH_SIZE) {
        const { result } = await request<{ result: unknown[] }>(
          "FETCH",
          `fetch/${ids.slice(i, i + FETCH_SIZE).join(",")}?query=${found.id}`,
          budget,
          signal,
        );
        for (const entry of result) {
          const listing = parseListing(entry, price);
          if (listing) listings.push(listing);
        }
        step();
      }
    }
    return dedupe(
      listings.filter(
        ({ priceEx }) =>
          priceEx >= low * (1 - PRICE_TOLERANCE) &&
          priceEx <= high * (1 + PRICE_TOLERANCE),
      ),
    );
  }

  const at = Date.now();
  scanGate.start(at);
  try {
    const expensive = await sample(min, max, EXPENSIVE);
    if (!expensive.length) {
      throw new Error("No tablets found in your price range");
    }
    const cheap = await sample(min / 8, min / 2, CHEAP);
    if (!cheap.length) {
      throw new Error("No cheaper tablets found to compare with");
    }
    return {
      at,
      league: opts.league,
      type: opts.type,
      min: range.min,
      max: range.max,
      currency: range.currency,
      ...summarize(expensive, cheap),
    };
  } finally {
    scanGate.finish();
  }
}
