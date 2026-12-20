import { beforeAll, expect, test } from "vitest";
import { init } from "@/assets/data";
import { setupTests } from "@specs/vitest.setup";
import { JEWEL_MODS } from "@/web/jewel-check/jewel-mods";
import { isOutdated } from "@/web/map-check/common";

beforeAll(async () => {
  setupTests();
  await init("en");
});

test("no jewel mod is flagged Outdated when selected", () => {
  const outdated = JEWEL_MODS.filter((matcher) =>
    isOutdated(1, { matcher, decision: "g--" }),
  );
  expect(outdated).toEqual([]);
});

test("removed wording is still flagged Outdated", () => {
  expect(isOutdated(1, { matcher: "#% no such stat", decision: "g--" })).toBe(
    true,
  );
});

test("jewel mod list has no duplicates", () => {
  expect(new Set(JEWEL_MODS).size).toBe(JEWEL_MODS.length);
});
