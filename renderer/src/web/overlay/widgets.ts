import type { CurrencyId, RateBook } from "@/web/currency-arbitrage/currencies";
import type {
  ScanRange,
  ScanResult,
  ScanSummary,
  TabletType,
} from "@/web/modifier-scan/types";

export interface Widget {
  wmId: number;
  wmType: string;
  wmTitle: string;
  wmWants: "show" | "hide";
  wmZorder: number | "exclusive" | null;
  wmFlags: Array<WellKnownFlag | string>;
}

export interface WidgetSpec {
  type: string;
  instances: "single" | "multi";
  trNameKey?: string;
  initInstance?: () => Widget;
  defaultInstances?: () => Widget[];
}

export type WellKnownFlag =
  | "uninitialized"
  | "menu::skip"
  | "has-browser"
  | "invisible-on-blur"
  | "hide-on-blur"
  | "hide-on-focus"
  | "ignore-ui-visibility";

export interface Anchor {
  pos: string;
  x: number;
  y: number;
}

export interface WidgetMenu extends Widget {
  anchor: Anchor;
  alwaysShow: boolean;
}

export interface PriceCheckWidget extends Widget {
  hotkey: string | null;
  hotkeyHold: string;
  hotkeyLocked: string | null;
  showSeller: false | "account" | "ign";
  searchStatRange: number;
  showRateLimitState: boolean;
  apiLatencySeconds: number;
  collapseListings: "api" | "app";
  smartInitialSearch: boolean;
  lockedInitialSearch: boolean;
  activateStockFilter: boolean;
  showCursor: boolean;
  requestPricePrediction: boolean;
  builtinBrowser: boolean;
  defaultAllSelected: boolean;
  itemHoverTooltip: "off" | "keybind" | "always";
  alwaysShowTier: boolean;
  coreCurrency: "exalted" | "chaos";
  currencyVolume: "none" | "value" | "item" | "both";
  defaultCurrency: string | null;
  listingType: "online" | "any" | "available" | "securable" | "onlineleague";
  initialDelay: number;
  savedAugments: {
    [key: string]: Array<string | null>;
  };
  showItemCheck: boolean;
  bulkApi: boolean;
  // TODO: remove in 2 leagues (after 1.0)
  bulkApiHintShow: number;
}

export interface StopwatchWidget extends Widget {
  anchor: Anchor;
  toggleKey: string | null;
  resetKey: string | null;
}

export interface DelveGridWidget extends Widget {
  toggleKey: string | null;
}

export interface ImageStripWidget extends Widget {
  anchor: Anchor;
  images: Array<{
    id: number;
    url: string;
  }>;
}

export interface NotepadWidget extends Widget {
  anchor: Anchor;
  notepadBody: string;
  notepadSize: 0 | 1 | 2;
}

export interface CurrencyArbitrageWidget extends Widget {
  anchor: Anchor;
  hotkey: string | null;
  staleMinutes: number;
  rates: RateBook;
  pathFrom: CurrencyId;
  pathTo: CurrencyId;
  pathAmount: number;
  quickAmounts: Record<CurrencyId, number>;
}

export interface ModifierScanWidget extends Widget {
  anchor: Anchor;
  type: TabletType;
  ranges: Partial<Record<TabletType, ScanRange>>;
  latest: Partial<Record<TabletType, ScanResult>>;
  scans: ScanSummary[];
  stashWidgetId: number | null;
}
