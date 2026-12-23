import {
  CURRENCIES,
  type Capture,
  type CurrencyId,
  type RateBook,
  type RateKey,
} from "./currencies";

export interface Loop {
  path: CurrencyId[];
  product: number;
  profitPct: number;
  postedProfitPct: number | null;
  oldestAt: number;
  /** the same cycle, starting at the best currency to start from */
  rotation: CurrencyId[];
  /** whole-orb count per node of `rotation`; null if no start pays */
  counts: number[] | null;
  gain: number | null;
  wholePct: number | null;
  /** same start, best ending count with exactly one leg at its posted rate */
  postedCounts: number[] | null;
}

export interface Route {
  via: CurrencyId[];
  counts: number[];
}

const IDS = CURRENCIES.map((c) => c.id);
const leg = (book: RateBook, a: CurrencyId, b: CurrencyId) =>
  book[`${a}>${b}` as RateKey];
const MAX_START = 10000;

/** Whole-orb chain: every step receives floor(given * rate), capped by that leg's stock. */
export function wholeChain(
  book: RateBook,
  nodes: CurrencyId[],
  start: number,
  uncappedLeg = -1,
): number[] | null {
  if (!(start >= 1)) return null;
  const counts = [start];
  for (let i = 0; i < nodes.length - 1; i++) {
    const c = leg(book, nodes[i], nodes[i + 1]);
    if (!c) return null;
    const got = Math.floor(counts[i] * c.rate + 1e-9);
    if (i !== uncappedLeg && got > c.stock) return null;
    counts.push(got);
  }
  return counts;
}

/** Smallest start that ends at least one orb up (null if none within the cap or stock). */
function smallestPaying(book: RateBook, rot: CurrencyId[]) {
  for (let n = 1; n <= MAX_START; n++) {
    const c = wholeChain(book, rot, n);
    if (!c) return null; // stock exceeded; larger starts won't fit either
    if (c[c.length - 1] >= n + 1) return c;
  }
  return null;
}

function postedChain(
  book: RateBook,
  rot: CurrencyId[],
  start: number,
): number[] | null {
  let best: number[] | null = null;
  for (let i = 0; i < rot.length - 1; i++) {
    const c = leg(book, rot[i], rot[i + 1]);
    if (c?.postedRate == null) continue;
    const alt: RateBook = {
      ...book,
      [`${rot[i]}>${rot[i + 1]}`]: { ...c, rate: c.postedRate },
    };
    // posted order is filled by other players: no top-row stock cap on that leg
    const r = wholeChain(alt, rot, start, i);
    if (r && (!best || r[r.length - 1] > best[best.length - 1])) best = r;
  }
  return best;
}

function evalLoop(book: RateBook, path: CurrencyId[]): Loop | null {
  const caps: Capture[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const c = leg(book, path[i], path[i + 1]);
    if (!c) return null;
    caps.push(c);
  }
  let product = 1;
  for (const c of caps) product *= c.rate;
  let posted: number | null = null;
  caps.forEach((c, i) => {
    if (c.postedRate == null) return;
    let p = 1;
    caps.forEach((o, j) => (p *= i === j ? c.postedRate! : o.rate));
    posted = posted == null ? p : Math.max(posted, p);
  });

  // best rotation: highest gain/start, then smaller start, then earlier (canonical) rotation
  const cycle = path.slice(0, -1);
  let rotation = path;
  let counts: number[] | null = null;
  // flooring can never turn a product <= 1 into a gain; skip the search
  for (let r = 0; r < (product > 1 ? cycle.length : 0); r++) {
    const rot = [...cycle.slice(r), ...cycle.slice(0, r), cycle[r]];
    const c = smallestPaying(book, rot);
    if (!c) continue;
    if (counts) {
      const [s, g] = [c[0], c[c.length - 1] - c[0]];
      const [bs, bg] = [counts[0], counts.at(-1)! - counts[0]];
      if (g * bs < bg * s || (g * bs === bg * s && s >= bs)) continue;
    }
    rotation = rot;
    counts = c;
  }
  const gain = counts ? counts.at(-1)! - counts[0] : null;
  return {
    path,
    product,
    profitPct: (product - 1) * 100,
    postedProfitPct: posted == null ? null : (posted - 1) * 100,
    oldestAt: Math.min(...caps.map((c) => c.capturedAt)),
    rotation,
    counts,
    gain,
    wholePct: gain == null ? null : (gain / counts![0]) * 100,
    postedCounts: counts ? postedChain(book, rotation, counts[0]) : null,
  };
}

export function findLoops(book: RateBook): Loop[] {
  const paths: CurrencyId[][] = [];
  for (let i = 0; i < IDS.length; i++) {
    for (let j = i + 1; j < IDS.length; j++) {
      paths.push([IDS[i], IDS[j], IDS[i]]);
      for (let k = j + 1; k < IDS.length; k++) {
        paths.push([IDS[i], IDS[j], IDS[k], IDS[i]]);
        paths.push([IDS[i], IDS[k], IDS[j], IDS[i]]);
      }
    }
  }
  return paths.flatMap((p) => evalLoop(book, p) ?? []);
}

function chain(book: RateBook, nodes: CurrencyId[], amount: number) {
  let a = amount;
  for (let i = 0; i < nodes.length - 1; i++) {
    const c = leg(book, nodes[i], nodes[i + 1]);
    if (!c) return null;
    a *= c.rate;
  }
  return a;
}

export function bestPaths(
  book: RateBook,
  from: CurrencyId,
  to: CurrencyId,
  amount: number,
): { direct: number[] | null; twoStep: Route | null; threeStep: Route | null } {
  const start = Math.floor(amount);
  const mids = IDS.filter((id) => id !== from && id !== to);
  const end = (c: number[]) => c[c.length - 1];
  let twoStep: Route | null = null;
  let threeStep: Route | null = null;
  for (const m of mids) {
    const a = wholeChain(book, [from, m, to], start);
    if (a && (!twoStep || end(a) > end(twoStep.counts)))
      twoStep = { via: [m], counts: a };
    for (const n of mids) {
      if (n === m) continue;
      const b = wholeChain(book, [from, m, n, to], start);
      if (b && (!threeStep || end(b) > end(threeStep.counts)))
        threeStep = { via: [m, n], counts: b };
    }
  }
  return { direct: wholeChain(book, [from, to], start), twoStep, threeStep };
}

export function quickReference(
  book: RateBook,
  amounts: Record<CurrencyId, number>,
): Record<CurrencyId, Record<CurrencyId, number | null>> {
  const out = {} as Record<CurrencyId, Record<CurrencyId, number | null>>;
  for (const r of IDS) {
    out[r] = {} as Record<CurrencyId, number | null>;
    for (const c of IDS)
      out[r][c] = r === c ? amounts[r] : chain(book, [r, c], amounts[r]);
  }
  return out;
}
