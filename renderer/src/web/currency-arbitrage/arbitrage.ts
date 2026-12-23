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
  /** in start-currency units */
  stockLimit: number;
  oldestAt: number;
}

export interface Route {
  via: CurrencyId[];
  amount: number;
}

const IDS = CURRENCIES.map((c) => c.id);
const leg = (book: RateBook, a: CurrencyId, b: CurrencyId) =>
  book[`${a}>${b}` as RateKey];

function evalLoop(book: RateBook, path: CurrencyId[]): Loop | null {
  const caps: Capture[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const c = leg(book, path[i], path[i + 1]);
    if (!c) return null;
    caps.push(c);
  }
  let product = 1;
  let stockLimit = Infinity;
  for (const c of caps) {
    product *= c.rate;
    stockLimit = Math.min(stockLimit, c.stock / product);
  }
  let posted: number | null = null;
  caps.forEach((c, i) => {
    if (c.postedRate == null) return;
    let p = 1;
    caps.forEach((o, j) => (p *= i === j ? c.postedRate! : o.rate));
    posted = posted == null ? p : Math.max(posted, p);
  });
  return {
    path,
    product,
    profitPct: (product - 1) * 100,
    postedProfitPct: posted == null ? null : (posted - 1) * 100,
    stockLimit,
    oldestAt: Math.min(...caps.map((c) => c.capturedAt)),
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
): { direct: number | null; twoStep: Route | null; threeStep: Route | null } {
  const mids = IDS.filter((id) => id !== from && id !== to);
  let twoStep: Route | null = null;
  let threeStep: Route | null = null;
  for (const m of mids) {
    const a = chain(book, [from, m, to], amount);
    if (a != null && (!twoStep || a > twoStep.amount))
      twoStep = { via: [m], amount: a };
    for (const n of mids) {
      if (n === m) continue;
      const b = chain(book, [from, m, n, to], amount);
      if (b != null && (!threeStep || b > threeStep.amount))
        threeStep = { via: [m, n], amount: b };
    }
  }
  return { direct: chain(book, [from, to], amount), twoStep, threeStep };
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
