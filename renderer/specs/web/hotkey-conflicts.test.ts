import { expect, test, vi } from "vitest";
import { conflictingHotkeys, type Config } from "@/web/Config";

vi.unmock("@/web/Config");
// registry pulls in .vue files that vitest can't parse
vi.mock("@/web/overlay/widget-registry.js", () => ({
  registry: { widgets: [] },
}));

const config = (itemCheckKey: string) =>
  ({
    overlayKey: "Shift + Space",
    commands: [],
    widgets: [
      { wmType: "price-check", hotkeyHold: "Ctrl", hotkey: "D" },
      { wmType: "item-check", hotkey: itemCheckKey },
      { wmType: "library" },
      { wmType: "delve-grid" },
    ],
  }) as unknown as Config;

test("price check hold key + key clashing with item check is reported", () => {
  expect(conflictingHotkeys(config("Alt + D"))).toEqual([]);
  expect(conflictingHotkeys(config("Ctrl + D"))).toEqual(["Ctrl + D"]);
});
