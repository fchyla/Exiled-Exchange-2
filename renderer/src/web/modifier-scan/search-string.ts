import type { RankedMod, ScanResult } from "./types";

export const MAX_SEARCH_LENGTH = 250;
const MIN_FRAGMENT = 5;
const MIN_PAIRS = 3;
/** Below this a modifier is nearly as common on cheap tablets */
const MIN_SCORE = 1.5;
const MAX_ANY = 5;

/** Modifier ids */
export interface Selection {
  must: string | null;
  any: string[];
}

/** The game matches line by line, and rolls differ, so stay inside one run. */
function letterRuns(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{M} ]+/gu) ?? [])
    .map((run) => run.trim())
    .filter(Boolean);
}

export function findFragment(
  id: string,
  texts: Record<string, string[]>,
  typeName: string,
): string {
  const own = texts[id].map((text) => text.toLowerCase());
  const others = Object.entries(texts)
    .filter(([other]) => other !== id)
    .flatMap(([, wordings]) => wordings)
    .concat(typeName)
    .map((text) => text.toLowerCase());
  const runs = letterRuns(texts[id][0]);

  let best: { text: string; word: number } | undefined;
  for (const run of runs) {
    for (const { index, 0: word } of run.matchAll(/[^ ]+/g)) {
      for (let end = index + MIN_FRAGMENT; end <= run.length; end++) {
        const text = run.slice(index, end);
        if (text.endsWith(" ")) continue;
        if (!own.every((t) => t.includes(text))) break;
        if (others.some((t) => t.includes(text))) continue;
        if (
          !best ||
          text.length < best.text.length ||
          (text.length === best.text.length && word.length > best.word)
        ) {
          best = { text, word: word.length };
        }
        break;
      }
    }
  }
  if (best) return best.text;

  // not unique: accept false matches, but stay in every wording seen
  let longest = "";
  for (const run of runs) {
    for (const { index } of run.matchAll(/[^ ]+/g)) {
      for (let end = index + 1; end <= run.length; end++) {
        const text = run.slice(index, end);
        if (!own.every((t) => t.includes(text))) break;
        if (text.length > longest.length) longest = text;
      }
    }
  }
  return longest.trim();
}

export function suggestAny(
  must: string | null,
  ranked: RankedMod[],
  pairs: ScanResult["pairs"],
): string[] {
  if (must == null) return [];
  return ranked
    .filter(
      ({ id, score }) =>
        score >= MIN_SCORE && (pairs[must]?.[id] ?? 0) >= MIN_PAIRS,
    )
    .slice(0, MAX_ANY)
    .map(({ id }) => id);
}

export function suggestSelection(
  ranked: RankedMod[],
  pairs: ScanResult["pairs"],
): Selection {
  const must = ranked[0]?.id ?? null;
  return { must, any: suggestAny(must, ranked, pairs) };
}

export function buildSearch(
  typeName: string,
  sel: Selection,
  texts: Record<string, string[]>,
): string {
  const fragment = (id: string) => findFragment(id, texts, typeName);
  return [
    typeName.toLowerCase(),
    sel.must == null ? "" : fragment(sel.must),
    sel.any.map(fragment).join("|"),
  ]
    .filter(Boolean)
    .map((group) => `"${group}"`)
    .join(" ");
}
