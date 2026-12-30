import { describe, expect, test } from "vitest";
import {
  ensureModifierScanWidget,
  initModifierScanWidget,
  pruneScans,
  recordScan,
  saveToStashSearch,
} from "@/web/modifier-scan/store";
import type { ScanResult, ScanSummary } from "@/web/modifier-scan/types";
import type { ModifierScanWidget, Widget } from "@/web/overlay/widgets";
import type { StashSearchWidget } from "@/web/stash-search/widget";

const HOUR = 3600_000;
const NOW = new Date(2026, 11, 26, 20).getTime(); // 20:00 local
const scan = (
  hoursAgo: number,
  over: Partial<ScanSummary> = {},
): ScanSummary => ({
  at: NOW - hoursAgo * HOUR,
  league: "L",
  type: "Expedition Tablet",
  min: 1,
  max: 20,
  currency: "divine",
  expensiveSize: 80,
  cheapSize: 80,
  counts: { a: [1, 0] },
  ...over,
});
const ages = (scans: ScanSummary[]) =>
  scans.map((s) => (NOW - s.at) / HOUR).sort((a, b) => a - b);

describe("widget", () => {
  test("ensure adds one hidden widget with a free id, only once", () => {
    const widgets = [{ wmId: 7, wmType: "x" }] as Widget[];
    ensureModifierScanWidget(widgets);
    ensureModifierScanWidget(widgets);
    expect(widgets).toHaveLength(2);
    expect(widgets[1]).toMatchObject({
      wmId: 8,
      wmType: "modifier-scan",
      wmTitle: "Modifier scan",
      wmWants: "hide",
      type: "Expedition Tablet",
      scans: [],
      stashWidgetId: null,
    });
  });
});

describe("pruneScans", () => {
  test("keeps the latest two and the newest per day", () => {
    // today: 1 h, 2 h, 3 h ago; yesterday: 25 h, 26 h ago
    const kept = pruneScans(
      [1, 2, 3, 25, 26].map((h) => scan(h)),
      NOW,
    );
    expect(ages(kept)).toEqual([1, 2, 25]);
  });

  test("drops scans older than 7 days unless in the latest two", () => {
    const old = 8 * 24;
    expect(ages(pruneScans([scan(1), scan(old)], NOW))).toEqual([1, old]);
    expect(ages(pruneScans([scan(1), scan(2), scan(old)], NOW))).toEqual([
      1, 2,
    ]);
  });

  test("treats leagues, types and ranges separately", () => {
    const scans = [
      scan(1),
      scan(2),
      scan(3, { type: "Breach Tablet" }),
      scan(4, { league: "M" }),
      scan(5, { max: 30 }),
    ];
    expect(pruneScans(scans, NOW)).toHaveLength(5);
  });
});

test("recordScan keeps the full latest result and stores a summary", () => {
  const config = initModifierScanWidget();
  const result: ScanResult = { ...scan(0), texts: { a: ["A"] }, pairs: {} };
  recordScan(config, result);
  expect(config.latest["Expedition Tablet"]).toEqual(result);
  expect(config.scans).toEqual([scan(0)]);
});

describe("saveToStashSearch", () => {
  const setup = () => {
    const config: ModifierScanWidget = initModifierScanWidget(3);
    const widgets: Widget[] = [config];
    const stash = () => widgets[1] as StashSearchWidget;
    return { config, widgets, stash };
  };

  test("first save creates a hidden Stash Search widget", () => {
    const { config, widgets, stash } = setup();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    expect(stash()).toMatchObject({
      wmId: 4,
      wmType: "stash-search",
      wmTitle: "Modifier scan",
      wmWants: "hide",
      wmFlags: ["invisible-on-blur"],
      enableHotkeys: true,
      entries: [{ name: "Expedition Tablet", text: '"a"', hotkey: null }],
    });
    expect(config.stashWidgetId).toBe(4);
  });

  test("saving again replaces the text and keeps id and hotkey", () => {
    const { config, widgets, stash } = setup();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    stash().entries[0].hotkey = "F2";
    const { id } = stash().entries[0];
    saveToStashSearch(widgets, config, "Expedition Tablet", '"b"');
    expect(stash().entries).toEqual([
      { id, name: "Expedition Tablet", text: '"b"', hotkey: "F2" },
    ]);
  });

  test("another type adds an entry with its own id", () => {
    const { config, widgets, stash } = setup();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    saveToStashSearch(widgets, config, "Breach Tablet", '"b"');
    const [a, b] = stash().entries;
    expect(b.name).toBe("Breach Tablet");
    expect(b.id).not.toBe(a.id);
  });

  test("a renamed widget is still found and keeps other entries", () => {
    const { config, widgets, stash } = setup();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    stash().wmTitle = "Mine";
    stash().entries.push({ id: 9, name: "own", text: "x", hotkey: null });
    saveToStashSearch(widgets, config, "Expedition Tablet", '"b"');
    expect(widgets).toHaveLength(2);
    expect(stash().entries.map((e) => e.text)).toEqual(['"b"', "x"]);
  });

  test("a deleted widget is created again", () => {
    const { config, widgets, stash } = setup();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    widgets.pop();
    saveToStashSearch(widgets, config, "Expedition Tablet", '"b"');
    expect(stash().entries).toHaveLength(1);
    expect(config.stashWidgetId).toBe(stash().wmId);
  });

  test("does not write into another widget that took over the id", () => {
    const { config, widgets } = setup();
    config.stashWidgetId = 4;
    widgets.push({ wmId: 4, wmType: "timer" } as Widget);
    saveToStashSearch(widgets, config, "Expedition Tablet", '"a"');
    expect(widgets).toHaveLength(3);
    expect(config.stashWidgetId).toBe(5);
  });
});
