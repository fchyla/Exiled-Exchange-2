// Dev check for CurrencyExchangeReader against local screenshots (not in CI).
// Usage: npx esbuild scripts/check-exchange-ocr.ts --bundle --platform=node --format=esm --outfile=$SCRATCH/check.mjs
//        node $SCRATCH/check.mjs <cv-ocr dir> <screenshot.png>...
import { spawnSync } from "child_process";
import path from "path";
import * as Bindings from "../src/vision/wasm-bindings";
import { CurrencyExchangeReader } from "../src/vision/CurrencyExchangeReader";

const FIXTURES: Record<string, string[]> = {
  "screenshot-0002.png": [
    "Exalted Orb",
    "Divine Orb",
    "296 : 1",
    "3,256",
    "299 : 1",
    "13",
  ],
  "screenshot-0003.png": [
    "Exalted Orb",
    "Chaos Orb",
    "11.93 : 1",
    "704",
    "11.96 : 1",
    "135",
  ],
  "screenshot-0004.png": [
    "Divine Orb",
    "Chaos Orb",
    "1 : 25.49",
    "59",
    "1 : 25.31",
    "886",
  ],
  // no competing orders: header replaced by a banner, book shifted up
  "screenshot-0006.png": [
    "Orb of Annulment",
    "Fracturing Orb",
    "6 : 1",
    "72",
    "",
    "",
  ],
  "screenshot-0007.png": [
    "Exalted Orb",
    "Chaos Orb",
    "12.12 : 1",
    "800",
    "12.36 : 1",
    "11",
  ],
  // 0009/0010: annulment-error.png / fracturing-error.png pasted onto a
  // 3440x1440 canvas; single-digit stock on the highlighted top row
  "screenshot-0009.png": [
    "Orb of Annulment",
    "Exalted Orb",
    "1 : 115",
    "4",
    "1 : 111",
    "11,100",
  ],
  "screenshot-0010.png": [
    "Fracturing Orb",
    "Exalted Orb",
    "1 : 720",
    "1",
    "1 : 631",
    "1,262",
  ],
  // no sellers: only the competing book, under a "Competing Trades" header
  "screenshot-0008.png": [
    "Fracturing Orb",
    "Orb of Annulment",
    "",
    "",
    "1 : 6",
    "72",
  ],
  "screenshot-0024.png": [
    "Chaos Orb",
    "Fracturing Orb",
    "59 : 1",
    "59",
    "60 : 1",
    "3",
  ],
};

const norm = (s: string) =>
  s
    .replace(/\s*:\s*/g, " : ")
    .replace(/\s+/g, " ")
    .trim();

function decode(png: string) {
  const probe = spawnSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      png,
    ],
    { encoding: "utf8" },
  );
  const [width, height] = probe.stdout.trim().split(",").map(Number);
  const raw = spawnSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-i",
      png,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "bgra",
      "-",
    ],
    { maxBuffer: 1 << 30 },
  );
  return { width, height, data: new Uint8Array(raw.stdout) };
}

const [dir, ...pngs] = process.argv.slice(2);
await Bindings.init(dir);
await Bindings.changeLanguage("en", dir);
const reader = CurrencyExchangeReader.create();

let matched = 0;
for (const png of pngs) {
  const expected = FIXTURES[path.basename(png)];
  const actual = reader.read(decode(png)).map(norm);
  const ok = expected && JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) matched++;
  console.log(`${ok ? "OK  " : "FAIL"} ${path.basename(png)}`);
  if (!ok) console.log("  actual:  ", actual, "\n  expected:", expected);
}
console.log(`${matched}/${pngs.length} screenshots match`);
process.exit(matched === pngs.length ? 0 : 1);
