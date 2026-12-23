<template>
  <widget
    :config="config"
    move-handles="corners"
    :inline-edit="false"
    :removable="false"
  >
    <div
      class="flex w-[640px] flex-col gap-3 rounded bg-gray-900 p-2 text-sm text-gray-100"
    >
      <div class="text-center">{{ t(":name") }}</div>

      <div v-if="!status" class="text-gray-500">No capture yet</div>
      <div v-else-if="status.ok" class="flex justify-between">
        <span>
          Last capture: {{ short(status.capture.from) }} →
          {{ short(status.capture.to) }} {{ fmt(status.capture.rate) }}
        </span>
        <span class="text-green-400">
          ✓ {{ age(status.capture.capturedAt) }} ago
        </span>
      </div>
      <div v-else class="text-red-400">
        {{ status.reason }}
        <div class="font-mono text-xs text-gray-400">
          {{ JSON.stringify(status.paragraphs) }}
        </div>
      </div>

      <table>
        <tr class="text-gray-400">
          <th class="text-left">Loops (instant)</th>
          <th class="text-right">profit</th>
          <th class="text-sky-300 text-right italic">posted</th>
          <th class="text-right">stock</th>
          <th class="text-right">age</th>
        </tr>
        <tr v-if="!loops.length">
          <td colspan="5" class="text-gray-500">No profitable loops</td>
        </tr>
        <tr
          v-for="l in loops"
          :key="l.path.join('>')"
          :class="{ 'text-gray-500': l.stale }"
        >
          <td>{{ l.path.map(short).join(" → ") }}</td>
          <td class="text-right">{{ pct(l.profitPct) }}</td>
          <td class="text-right italic" :class="{ 'text-sky-300': !l.stale }">
            {{ l.postedProfitPct == null ? "…" : pct(l.postedProfitPct) }}
          </td>
          <td class="text-right">
            {{ fmt(l.stockLimit) }} {{ short(l.path[0]) }}
          </td>
          <td class="text-right">{{ age(l.oldestAt) }}</td>
        </tr>
      </table>

      <table>
        <tr class="text-gray-400">
          <th class="text-left">Rates</th>
          <th v-for="c in CURRENCIES" :key="c.id" class="text-right">
            {{ short(c.id) }}
          </th>
        </tr>
        <tr v-for="r in CURRENCIES" :key="r.id">
          <td class="text-gray-400">{{ short(r.id) }}</td>
          <td
            v-for="c in CURRENCIES"
            :key="c.id"
            class="text-right"
            :class="{ 'text-gray-500': cell(r.id, c.id)?.stale }"
          >
            <template v-if="cell(r.id, c.id)">
              {{ fmt(cell(r.id, c.id)!.rate) }}
              <span class="text-xs text-gray-500">
                {{ age(cell(r.id, c.id)!.capturedAt) }}
              </span>
            </template>
            <template v-else>—</template>
          </td>
        </tr>
      </table>

      <div>
        <div class="flex items-center gap-1">
          Path:
          <select v-model="config.pathFrom" class="rounded bg-gray-700 p-1">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">
              {{ c.name }}
            </option>
          </select>
          →
          <select v-model="config.pathTo" class="rounded bg-gray-700 p-1">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">
              {{ c.name }}
            </option>
          </select>
          amount
          <input
            v-model.number="config.pathAmount"
            type="number"
            min="0"
            class="w-20 rounded bg-gray-700 p-1"
          />
        </div>
        <div class="text-gray-300">
          direct {{ paths.direct == null ? "—" : fmt(paths.direct) }} · best
          2-step {{ route(paths.twoStep) }} · best 3-step
          {{ route(paths.threeStep) }}
        </div>
      </div>

      <table>
        <tr class="text-gray-400">
          <th class="text-left">Quick reference</th>
          <th v-for="c in CURRENCIES" :key="c.id" class="text-right">
            {{ short(c.id) }}
          </th>
        </tr>
        <tr v-for="r in CURRENCIES" :key="r.id">
          <td>
            <input
              v-model.number="config.quickAmounts[r.id]"
              type="number"
              min="0"
              class="w-16 rounded bg-gray-700 px-1"
            />
            {{ short(r.id) }}
          </td>
          <td v-for="c in CURRENCIES" :key="c.id" class="text-right">
            {{ quick[r.id][c.id] == null ? "—" : fmt(quick[r.id][c.id]!) }}
          </td>
        </tr>
      </table>
    </div>
  </widget>
</template>

<script lang="ts">
import type { WidgetSpec } from "@/web/overlay/interfaces";
import { initArbitrageWidget } from "./store";

export default {
  widget: {
    type: "currency-arbitrage",
    instances: "single",
    trNameKey: "currency_arbitrage.name",
    initInstance: () => initArbitrageWidget(),
  } satisfies WidgetSpec,
};
</script>

<script setup lang="ts">
import { computed, inject, onUnmounted, shallowRef } from "vue";
import Widget from "@/web/overlay/Widget.vue";
import type {
  CurrencyArbitrageWidget,
  WidgetManager,
} from "@/web/overlay/interfaces";
import { Host } from "@/web/background/IPC";
import { saveConfig } from "@/web/Config";
import { useI18nNs } from "@/web/i18n";
import { CURRENCIES, type CurrencyId, type RateKey } from "./currencies";
import { parseExchangeRead } from "./parse";
import { bestPaths, findLoops, quickReference, type Route } from "./arbitrage";
import { applyCapture, isStale } from "./store";

const props = defineProps<{ config: CurrencyArbitrageWidget }>();
const wm = inject<WidgetManager>("wm")!;
const { t } = useI18nNs("currency_arbitrage");

if (props.config.wmFlags[0] === "uninitialized") {
  const config = props.config;
  config.anchor = { pos: "tl", x: 5, y: 20 };
  config.wmTitle = t(":name"); // widget-menu button label
  config.wmFlags = [];
  config.hotkey = null;
  config.staleMinutes = 5;
  config.rates = {};
  config.pathFrom = "divine";
  config.pathTo = "exalted";
  config.pathAmount = 1;
  config.quickAmounts = Object.fromEntries(
    CURRENCIES.map((c) => [c.id, 1]),
  ) as Record<CurrencyId, number>;
  wm.show(config.wmId);
}
// ponytail: stays visible in game so the capture status line can be seen;
// drops the flag from configs created before this change.
props.config.wmFlags = props.config.wmFlags.filter(
  (f) => f !== "invisible-on-blur",
);

const status = shallowRef<ReturnType<typeof parseExchangeRead> | null>(null);

Host.onEvent("MAIN->CLIENT::ocr-text", (e) => {
  if (e.target !== "currency-exchange") return;
  const res = parseExchangeRead(e.paragraphs, Date.now());
  status.value = res;
  if (res.ok) {
    props.config.rates = applyCapture(props.config.rates, res.capture);
    // the overlay normally saves on blur; a read happens while the game has focus
    saveConfig();
  }
});

const now = shallowRef(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onUnmounted(() => clearInterval(timer));

const stale = (at: number) =>
  isStale(at, now.value, Number(props.config.staleMinutes) || 5);

const loops = computed(() =>
  findLoops(props.config.rates)
    .filter((l) => l.profitPct > 0)
    .map((l) => ({ ...l, stale: stale(l.oldestAt) }))
    .sort((a, b) => +a.stale - +b.stale || b.profitPct - a.profitPct),
);

function cell(from: CurrencyId, to: CurrencyId) {
  const c = props.config.rates[`${from}>${to}` as RateKey];
  return (
    c && { rate: c.rate, capturedAt: c.capturedAt, stale: stale(c.capturedAt) }
  );
}

const paths = computed(() =>
  bestPaths(
    props.config.rates,
    props.config.pathFrom,
    props.config.pathTo,
    props.config.pathAmount,
  ),
);

const quick = computed(() =>
  quickReference(props.config.rates, props.config.quickAmounts),
);

const NAMES = Object.fromEntries(
  CURRENCIES.map((c) => [c.id, c.name.replace(/ ?Orb( of)? ?/, "")]),
) as Record<CurrencyId, string>;
const short = (id: CurrencyId) => NAMES[id];

const fmt = (n: number) => String(Number(n.toPrecision(4)));
const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
const route = (r: Route | null) =>
  r ? `${fmt(r.amount)} via ${r.via.map(short).join(", ")}` : "—";

function age(at: number) {
  const s = Math.max(0, Math.floor((now.value - at) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
</script>
