import { expect, test, vi } from "vitest";
import { AppConfig, initConfig } from "@/web/Config";
import type { PriceCheckWidget } from "@/web/overlay/widgets";
import type { ItemCheckWidget } from "@/web/item-check/widget";

vi.unmock("@/web/Config");
// registry pulls in .vue files that vitest can't parse
vi.mock("@/web/overlay/widget-registry.js", () => ({
  registry: { widgets: [] },
}));
const getConfig = vi.hoisted(() => vi.fn());
vi.mock("@/web/background/IPC", () => ({
  Host: { getConfig, onEvent: vi.fn(), sendEvent: vi.fn() },
}));

vi.stubGlobal("document", { documentElement: { style: {} } });

const jewels = { profile: 2, showNewStats: true, selectedStats: [] };

// configVersion 38 means `jewels` in old fork builds, `bulkApi` upstream
test.each([
  ["37", 37, {}, {}],
  ["fork 38", 38, { jewels }, {}],
  ["upstream 38", 38, {}, { bulkApi: true, bulkApiHintShow: 3 }],
])("config %s gets both fork and upstream fields", async (...args) => {
  const [, configVersion, itemCheck, priceCheck] = args;
  getConfig.mockResolvedValue(
    JSON.stringify({
      configVersion,
      widgets: [
        { wmId: 1, wmType: "price-check", ...priceCheck },
        { wmId: 2, wmType: "item-check", ...itemCheck },
      ],
    }),
  );
  await initConfig();

  expect(AppConfig<PriceCheckWidget>("price-check")).toMatchObject({
    bulkApi: false,
    bulkApiHintShow: 10,
    ...priceCheck,
  });
  expect(AppConfig<ItemCheckWidget>("item-check")!.jewels).toEqual(
    "jewels" in itemCheck
      ? jewels
      : { profile: 1, showNewStats: false, selectedStats: [] },
  );
});
