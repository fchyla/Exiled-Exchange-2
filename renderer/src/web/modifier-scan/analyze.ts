import type { Listing, RankedMod, ScanResult, ScanSummary } from "./types";

const TOP = 10;
const MIN_LISTINGS = 5;
const DAY_MS = 24 * 3600_000;

export function priceBands(
  min: number,
  max: number,
  count: number,
): Array<[number, number]> {
  const edge = (i: number) => min * (max / min) ** (i / count);
  return Array.from({ length: count }, (_, i) => [edge(i), edge(i + 1)]);
}

export function pickEvenly<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  const step = (items.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => items[Math.round(i * step)]);
}

export function dedupe(listings: Listing[]): Listing[] {
  const seen = new Set<string>();
  return listings.filter((l) => {
    const mods = l.mods.map((m) => m.id).sort();
    const keys = [`id:${l.id}`, JSON.stringify([l.account, mods])];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}

export function summarize(
  expensive: Listing[],
  cheap: Listing[],
): Pick<
  ScanResult,
  "expensiveSize" | "cheapSize" | "counts" | "texts" | "pairs"
> {
  const counts: ScanResult["counts"] = {};
  const texts: ScanResult["texts"] = {};
  const pairs: ScanResult["pairs"] = {};

  [expensive, cheap].forEach((sample, side) => {
    for (const { mods } of sample) {
      for (const { id, text } of mods) {
        const wordings = (texts[id] ??= []);
        if (!wordings.includes(text)) wordings.push(text);
      }
      const ids = [...new Set(mods.map((m) => m.id))];
      for (const id of ids) {
        (counts[id] ??= [0, 0])[side] += 1;
        if (side !== 0) continue;
        for (const other of ids) {
          if (other === id) continue;
          const partners = (pairs[id] ??= {});
          partners[other] = (partners[other] ?? 0) + 1;
        }
      }
    }
  });

  return {
    expensiveSize: expensive.length,
    cheapSize: cheap.length,
    counts,
    texts,
    pairs,
  };
}

export function rankMods(
  result: ScanResult,
  sort: "score" | "common",
): RankedMod[] {
  const { expensiveSize: n, cheapSize: m } = result;
  return Object.entries(result.counts)
    .filter(([, [a]]) => a >= MIN_LISTINGS)
    .map(([id, [a, b]]): RankedMod => {
      const [partner] = Object.entries(result.pairs[id] ?? {}).sort(
        (x, y) => y[1] - x[1],
      );
      return {
        id,
        text: result.texts[id][0],
        expensiveShare: a / n,
        cheapShare: m ? b / m : 0,
        score: (a + 1) / (n + 2) / ((b + 1) / (m + 2)),
        oftenWith: partner && { id: partner[0], share: partner[1] / a },
      };
    })
    .filter((r) => sort === "common" || r.expensiveShare > r.cheapShare)
    .sort((x, y) =>
      sort === "common"
        ? y.expensiveShare - x.expensiveShare
        : y.score - x.score,
    )
    .slice(0, TOP);
}

/** The ranking, plus selected modifiers it leaves out: they are in the string. */
export function displayRows(
  result: ScanResult,
  sort: "score" | "common",
  selected: string[],
): RankedMod[] {
  const shown = rankMods(result, sort);
  const other = rankMods(result, sort === "score" ? "common" : "score");
  return shown.concat(
    other.filter(
      ({ id }) => selected.includes(id) && !shown.some((r) => r.id === id),
    ),
  );
}

export function findComparison(
  current: ScanSummary,
  saved: ScanSummary[],
): ScanSummary | undefined {
  const older = saved
    .filter(
      (s) =>
        s.at < current.at &&
        s.league === current.league &&
        s.type === current.type &&
        s.min === current.min &&
        s.max === current.max &&
        s.currency === current.currency,
    )
    .sort((a, b) => b.at - a.at);
  return older.find((s) => current.at - s.at >= DAY_MS) ?? older[0];
}

export function shareChange(
  id: string,
  current: ScanSummary,
  previous: ScanSummary,
): number | "new" {
  const before = previous.counts[id]?.[0];
  if (!before) return "new";
  const now = current.counts[id]?.[0] ?? 0;
  return (now / current.expensiveSize - before / previous.expensiveSize) * 100;
}
