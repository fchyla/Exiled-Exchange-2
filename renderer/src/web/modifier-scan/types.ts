export const TABLETS = [
  "Breach Tablet",
  "Expedition Tablet",
  "Delirium Tablet",
  "Ritual Tablet",
  "Irradiated Tablet",
  "Overseer Tablet",
  "Abyss Tablet",
  "Temple Tablet",
] as const;

/** Also the item's refName */
export type TabletType = (typeof TABLETS)[number];

export interface ScanRange {
  min: number;
  max: number;
  currency: "exalted" | "divine";
}

export interface Mod {
  id: string;
  /** markup removed, numbers replaced by "#" */
  text: string;
}

export interface Listing {
  id: string;
  account: string;
  priceEx: number;
  mods: Mod[];
}

export interface ScanSummary extends ScanRange {
  at: number;
  league: string;
  type: TabletType;
  expensiveSize: number;
  cheapSize: number;
  counts: Record<string, [expensive: number, cheap: number]>;
}

export interface ScanResult extends ScanSummary {
  /** every wording seen, in both samples */
  texts: Record<string, string[]>;
  /** expensive sample only, symmetric */
  pairs: Record<string, Record<string, number>>;
}

export interface RankedMod {
  id: string;
  text: string;
  expensiveShare: number;
  cheapShare: number;
  score: number;
  oftenWith?: { id: string; share: number };
}
