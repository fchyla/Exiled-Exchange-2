import { CURRENCIES, type Capture, type CurrencyId } from "./currencies";

export interface Ratio {
  want: number;
  have: number;
}

const NUM = "(\\d+(?:\\.\\d+)?)";
const RATIO_RE = new RegExp(`^<?\\s*${NUM}\\s*:\\s*${NUM}$`);

export function parseRatio(s: string): Ratio | null {
  const m = RATIO_RE.exec(s.trim());
  if (!m) return null;
  const want = Number(m[1]);
  const have = Number(m[2]);
  return want > 0 && have > 0 ? { want, have } : null;
}

export function parseStock(s: string): number | null {
  // both "," and "." are thousands separators in stock counts
  const digits = s.trim().replace(/[,.]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

export function matchCurrency(text: string): CurrencyId | null {
  const t = text.trim().toLowerCase();
  const exact = CURRENCIES.find((c) => c.name.toLowerCase() === t);
  if (exact) return exact.id;
  const close = CURRENCIES.filter(
    (c) => levenshtein(t, c.name.toLowerCase()) <= 2,
  );
  return close.length === 1 ? close[0].id : null;
}

const perHave = (r: Ratio) => r.want / r.have;

/** Rate (want per have) one tick inside the spread, or null if no room. */
export function postedRate(
  available: Ratio,
  competing: Ratio | null,
): number | null {
  if (!competing) return null;
  let posted: Ratio;
  if (available.have === 1) {
    const tick = available.want >= 100 ? 1 : 0.01;
    posted = { want: round2(available.want + tick), have: 1 };
  } else if (available.want === 1) {
    const tick = available.have >= 100 ? 1 : 0.01;
    posted = { want: 1, have: round2(available.have - tick) };
  } else {
    return null;
  }
  const p = perHave(posted);
  return p > perHave(available) && p < perHave(competing) ? p : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

type ReadResult =
  | { ok: true; capture: Capture }
  | { ok: false; reason: string; paragraphs: string[] };

export function parseExchangeRead(
  paragraphs: string[],
  now: number,
): ReadResult {
  const fail = (reason: string): ReadResult => ({
    ok: false,
    reason,
    paragraphs,
  });
  if (paragraphs.length === 1 && paragraphs[0] === "!ocr-unavailable") {
    return fail(
      "Capture or OCR failed (see app log). OCR data: docs/ocr-guide.md",
    );
  }
  if (paragraphs.length !== 6) return fail("Exchange panel not found");
  const [wantName, haveName, availStr, stockStr, compStr] = paragraphs;
  const to = matchCurrency(wantName);
  const from = matchCurrency(haveName);
  if (!to || !from) return fail("Unknown currency name");
  if (to === from) return fail("Want and have are the same currency");
  const available = parseRatio(availStr);
  if (!available) return fail("No available trade ratio");
  const stock = parseStock(stockStr);
  if (stock === null) return fail("Unreadable stock");
  // only an empty string means "no competing orders"; garbage is rejected
  const competing = compStr.trim() === "" ? null : parseRatio(compStr);
  if (compStr.trim() !== "" && !competing) {
    return fail("Unreadable competing ratio");
  }
  if (competing && perHave(competing) <= perHave(available)) {
    return fail("Crossed book: competing rate is not above available rate");
  }
  // real spreads are ~1%; a dropped "." on one row gives >= 10x
  if (competing && perHave(competing) / perHave(available) > 2) {
    return fail("Spread too wide — likely misread");
  }
  return {
    ok: true,
    capture: {
      from,
      to,
      rate: perHave(available),
      postedRate: postedRate(available, competing),
      stock,
      capturedAt: now,
    },
  };
}
