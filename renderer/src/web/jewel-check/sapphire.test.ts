import { readFileSync } from "fs";
import { SAPPHIRE_MODS } from "./sapphire";

test("every Sapphire mod matcher exists in stats data", () => {
  const stats = readFileSync("public/data/en/stats.ndjson", "utf8");
  const missing = SAPPHIRE_MODS.filter(
    (m) => !stats.includes(JSON.stringify(m)),
  );
  expect(missing).toEqual([]);
});
