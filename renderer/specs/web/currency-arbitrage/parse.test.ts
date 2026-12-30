import { describe, expect, test } from "vitest";
import {
  matchCurrency,
  parseExchangeRead,
  parseRatio,
  parseStock,
  postedRate,
} from "@/web/currency-arbitrage/parse";

const r = (want: number, have: number) => ({ want, have });
const S2 = ["Exalted Orb", "Divine Orb", "296 : 1", "3,256", "299 : 1", "13"];
const S3 = ["Exalted Orb", "Chaos Orb", "11.93 : 1", "704", "11.96 : 1", "135"];
const S4 = ["Divine Orb", "Chaos Orb", "1 : 25.49", "59", "1 : 25.31", "886"];

describe("parseRatio", () => {
  test.each([
    ["296 : 1", r(296, 1)],
    ["293.50 : 1", r(293.5, 1)],
    ["1 : 25.49", r(1, 25.49)],
    ["12 : 1", r(12, 1)],
    ["12.00 : 1", r(12, 1)],
    ["< 293 : 1", r(293, 1)],
    // OCR dropped the thin "1"
    ["12.12 :", r(12.12, 1)],
    [": 25.49", r(1, 25.49)],
  ])("%s", (s, want) => expect(parseRatio(s)).toEqual(want));
  test.each(["29G : 1", "296", "0 : 1", "", ":", "1 :", ": 1", "0 :"])(
    "rejects %j",
    (s) => expect(parseRatio(s)).toBeNull(),
  );
});

test("parseStock", () => {
  expect(parseStock("3,256")).toBe(3256);
  expect(parseStock("362,762")).toBe(362762);
  expect(parseStock("3.256")).toBe(3256);
  expect(parseStock("")).toBeNull();
});

test("matchCurrency", () => {
  expect(matchCurrency("Divine Orb")).toBe("divine");
  expect(matchCurrency("Exalled Orb")).toBe("exalted");
  expect(matchCurrency("Mirror of Kalandra")).toBeNull();
});

describe("postedRate", () => {
  test("cases", () => {
    expect(postedRate(r(296, 1), r(299, 1))).toBe(297);
    expect(postedRate(r(1, 25.49), r(1, 25.31))).toBeCloseTo(1 / 25.48, 12);
    expect(postedRate(r(11.93, 1), r(11.96, 1))).toBeCloseTo(11.94, 12);
    expect(postedRate(r(296, 1), r(297, 1))).toBeNull();
    expect(postedRate(r(296, 1), null)).toBeNull();
  });
});

describe("parseExchangeRead", () => {
  test("screenshot 2", () => {
    expect(parseExchangeRead(S2, 1000)).toEqual({
      ok: true,
      capture: {
        from: "divine",
        to: "exalted",
        rate: 296,
        postedRate: 297,
        stock: 3256,
        capturedAt: 1000,
      },
    });
  });
  test("screenshot 4", () => {
    const res = parseExchangeRead(S4, 1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.capture.from).toBe("chaos");
    expect(res.capture.to).toBe("divine");
    expect(res.capture.rate).toBeCloseTo(1 / 25.49, 10);
  });
  test("screenshot 3", () => {
    expect(parseExchangeRead(S3, 1).ok).toBe(true);
  });
  test("accepts a wide but real spread (screenshot 23)", () => {
    const res = parseExchangeRead(
      ["Fracturing Orb", "Orb of Annulment", "1 : 14", "3", "1 : 6", "12"],
      1,
    );
    expect(res.ok).toBe(true);
  });
  test("rejects a dropped decimal point in the competing ratio", () => {
    const res = parseExchangeRead(
      ["Exalted Orb", "Chaos Orb", "11.93 : 1", "704", "1196 : 1", "135"],
      1,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/spread too wide/i);
  });
  test.each([
    ["panel not found", []],
    [
      "want = have",
      ["Divine Orb", "Divine Orb", "296 : 1", "5", "299 : 1", "1"],
    ],
    [
      "unknown name",
      ["Mirror of Kalandra", "Divine Orb", "296 : 1", "5", "299 : 1", "1"],
    ],
    ["no sellers", ["Exalted Orb", "Divine Orb", "", "", "", ""]],
    [
      "garbled competing",
      ["Exalted Orb", "Divine Orb", "296 : 1", "5", "29G : 1", "1"],
    ],
    [
      "equal rates",
      ["Exalted Orb", "Divine Orb", "296 : 1", "5", "296 : 1", "1"],
    ],
    ["crossed", ["Exalted Orb", "Divine Orb", "299 : 1", "5", "296 : 1", "1"]],
  ])("rejects %s", (_n, p) => {
    const res = parseExchangeRead(p, 1);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).not.toBe("");
  });
  test("empty competing", () => {
    const res = parseExchangeRead(
      ["Exalted Orb", "Divine Orb", "296 : 1", "5", "", ""],
      1,
    );
    expect(res.ok && res.capture.postedRate).toBeNull();
  });
  test("screenshot-0006, no competing orders", () => {
    const res = parseExchangeRead(
      ["Orb of Annulment", "Fracturing Orb", "6 : 1", "72", "", ""],
      1,
    );
    expect(res.ok && res.capture).toMatchObject({
      from: "fracturing",
      to: "annul",
      rate: 6,
      postedRate: null,
      stock: 72,
    });
  });
  test("screenshot-0008, no sellers", () => {
    const res = parseExchangeRead(
      ["Fracturing Orb", "Orb of Annulment", "", "", "1 : 6", "72"],
      1,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/sellers/i);
  });
  test("ocr unavailable", () => {
    const res = parseExchangeRead(["!ocr-unavailable"], 1);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("docs/ocr-guide.md");
  });
});
