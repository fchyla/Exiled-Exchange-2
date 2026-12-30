import type { ModifierScanWidget, Widget } from "@/web/overlay/widgets";
import type { StashSearchWidget } from "@/web/stash-search/widget";
import type { ScanResult, ScanSummary } from "./types";

const KEEP_MS = 7 * 24 * 3600_000;
const KEEP_LATEST = 2;
const TITLE = "Modifier scan";

const nextId = (widgets: Widget[]) =>
  Math.max(0, ...widgets.map((w) => w.wmId)) + 1;

export const initModifierScanWidget = (wmId = 0): ModifierScanWidget => ({
  wmId,
  wmType: "modifier-scan",
  wmTitle: TITLE,
  wmWants: "hide",
  wmZorder: null,
  wmFlags: ["invisible-on-blur"],
  anchor: { pos: "tl", x: 5, y: 20 },
  type: "Expedition Tablet",
  ranges: {},
  latest: {},
  scans: [],
  stashWidgetId: null,
});

/** Adds the single modifier scan widget to configs saved before it existed. */
export function ensureModifierScanWidget(widgets: Widget[]): void {
  if (widgets.some((w) => w.wmType === "modifier-scan")) return;
  widgets.push(initModifierScanWidget(nextId(widgets)));
}

/** Per comparable group: the latest two, plus the newest of each day for a week. */
export function pruneScans(scans: ScanSummary[], now: number): ScanSummary[] {
  const seen = new Map<string, { count: number; days: Set<string> }>();
  return [...scans]
    .sort((a, b) => b.at - a.at)
    .filter((s) => {
      const key = JSON.stringify([s.league, s.type, s.min, s.max, s.currency]);
      const group = seen.get(key) ?? { count: 0, days: new Set() };
      seen.set(key, group);
      const day = new Date(s.at).toDateString();
      const newestOfDay = !group.days.has(day);
      group.days.add(day);
      group.count += 1;
      return (
        group.count <= KEEP_LATEST || (newestOfDay && now - s.at <= KEEP_MS)
      );
    });
}

export function recordScan(
  config: ModifierScanWidget,
  result: ScanResult,
): void {
  const summary: ScanSummary & Partial<ScanResult> = { ...result };
  delete summary.texts;
  delete summary.pairs;
  config.latest[result.type] = result;
  config.scans = pruneScans([...config.scans, summary], result.at);
}

export function saveToStashSearch(
  widgets: Widget[],
  config: ModifierScanWidget,
  name: string,
  text: string,
): void {
  let stash = widgets.find(
    (w) => w.wmId === config.stashWidgetId && w.wmType === "stash-search",
  ) as StashSearchWidget | undefined;
  if (!stash) {
    stash = {
      wmId: nextId(widgets),
      wmType: "stash-search",
      wmTitle: TITLE,
      wmWants: "hide",
      wmZorder: null,
      wmFlags: ["invisible-on-blur"],
      anchor: { pos: "tl", x: 34, y: 36 },
      enableHotkeys: true,
      entries: [],
    };
    widgets.push(stash);
    config.stashWidgetId = stash.wmId;
  }

  const entry = stash.entries.find((e) => e.name === name);
  if (entry) {
    entry.text = text;
  } else {
    const id = Math.max(0, ...stash.entries.map((e) => e.id)) + 1;
    stash.entries.push({ id, name, text, hotkey: null });
  }
}
