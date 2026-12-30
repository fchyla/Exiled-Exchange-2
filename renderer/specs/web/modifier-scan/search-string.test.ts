import { describe, expect, test } from "vitest";
import {
  buildSearch,
  findFragment,
  suggestAny,
  suggestSelection,
} from "@/web/modifier-scan/search-string";
import type { RankedMod } from "@/web/modifier-scan/types";

const TYPE = "Expedition Tablet";
const texts = {
  remnant: [
    "Expeditions have #% Surpassing chance to contain an additional Verisium Remnant",
  ],
  runic: [
    "Verisium Remnants have #% chance to add an additional Runic Modifier in Map",
  ],
};
const ranked = (...ids: string[]): RankedMod[] =>
  ids.map((id) => ({
    id,
    text: id,
    expensiveShare: 0.5,
    cheapShare: 0,
    score: 2,
  }));

describe("findFragment", () => {
  test("is short and unique", () => {
    expect(findFragment("remnant", texts, TYPE)).toBe("surpa");
    expect(findFragment("runic", texts, TYPE)).toBe("modif");
  });

  test("is in every wording of the modifier", () => {
    const wordings = ["Contains # Shrine here", "Contains # Shrines"];
    const fragment = findFragment("a", { a: wordings }, TYPE);
    expect(fragment).toBe("conta");
    const only = ["# Shrine", "Zone has # Shrines"];
    expect(findFragment("a", { a: only }, TYPE)).toBe("shrin");
  });

  test("never crosses a number or a line break", () => {
    expect(findFragment("a", { a: ["Adds # Rare\nPacks"] }, TYPE)).toBe(
      "packs",
    );
  });

  test("uses the longest run when nothing is unique", () => {
    const t = {
      a: ["#% increased Rarity"],
      b: ["#% increased Rarity of Waystones"],
    };
    expect(findFragment("a", t, TYPE)).toBe("increased rarity");
  });
});

test("the fallback fragment is in every wording", () => {
  const t = {
    a: [
      "# extra packs of Monsters around Vaal Beacons in Map",
      "# extra pack of Monsters around Vaal Beacons in Map",
    ],
    b: [
      "#% chance for an extra packs of Monsters around Vaal Beacons in Map",
      "#% chance for an extra pack of Monsters around Vaal Beacons in Map",
    ],
  };
  const fragment = findFragment("a", t, "Temple Tablet");
  expect(fragment).toBe("of monsters around vaal beacons in map");
  for (const text of t.a) expect(text.toLowerCase()).toContain(fragment);
});

describe("buildSearch", () => {
  test("combines must-have and any-of", () => {
    expect(buildSearch(TYPE, { must: "remnant", any: ["runic"] }, texts)).toBe(
      '"expedition tablet" "surpa" "modif"',
    );
  });

  test("joins any-of with a pipe", () => {
    expect(
      buildSearch(TYPE, { must: null, any: ["remnant", "runic"] }, texts),
    ).toBe('"expedition tablet" "surpa|modif"');
  });

  test("leaves out empty groups", () => {
    expect(buildSearch(TYPE, { must: null, any: [] }, texts)).toBe(
      '"expedition tablet"',
    );
  });
});

describe("suggestions", () => {
  const pairs = { m: { a: 3, b: 9, c: 2, d: 4, e: 5, f: 6, g: 7 } };

  test("partners seen at least 3 times, best ranked first, at most 5", () => {
    const all = ranked("m", "a", "b", "c", "d", "e", "f", "g");
    expect(suggestAny("m", all, pairs)).toEqual(["a", "b", "d", "e", "f"]);
  });

  test("skips partners that are nearly as common on cheap tablets", () => {
    const all = ranked("m", "a", "b");
    all[2].score = 1.2;
    expect(suggestAny("m", all, pairs)).toEqual(["a"]);
  });

  test("ignores partners outside the ranked list", () => {
    expect(suggestAny("m", ranked("m", "a", "d"), pairs)).toEqual(["a", "d"]);
  });

  test("no must-have gives no any-of", () => {
    expect(suggestAny(null, ranked("a"), pairs)).toEqual([]);
  });

  test("must-have is the top-ranked modifier", () => {
    expect(suggestSelection(ranked("m", "a"), pairs)).toEqual({
      must: "m",
      any: ["a"],
    });
  });

  test("no ranked modifiers gives an empty selection", () => {
    expect(suggestSelection([], {})).toEqual({ must: null, any: [] });
  });
});
