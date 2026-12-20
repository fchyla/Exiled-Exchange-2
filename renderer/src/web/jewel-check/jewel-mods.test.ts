import { readFileSync } from "fs";
import { JEWEL_MODS } from "./jewel-mods";

test("every jewel mod matcher exists in stats data", () => {
  const stats = readFileSync("public/data/en/stats.ndjson", "utf8");
  const missing = JEWEL_MODS.filter(
    (m) => !stats.includes(JSON.stringify(m)),
  );
  expect(missing).toEqual([]);
});

test("jewel mod list has no duplicates", () => {
  expect(new Set(JEWEL_MODS).size).toBe(JEWEL_MODS.length);
});
