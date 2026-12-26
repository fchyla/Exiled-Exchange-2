<template>
  <widget
    :config="config"
    move-handles="corners"
    :inline-edit="false"
    :removable="false"
  >
    <div
      class="flex w-[680px] flex-col gap-2 rounded bg-gray-900 p-2 text-sm text-gray-100"
    >
      <div class="flex justify-between">
        <span>{{ t(":name") }}</span>
        <span class="text-gray-500">asking prices, not sales</span>
      </div>

      <div class="flex items-center gap-1">
        <select
          v-model="config.type"
          :disabled="scanGate.running"
          aria-label="Tablet type"
          class="rounded bg-gray-700 p-1"
        >
          <option v-for="type in TABLETS" :key="type" :value="type">
            {{ typeName(type) }}
          </option>
        </select>
        <template v-if="range">
          <input
            v-model.number="range.min"
            type="number"
            min="0"
            step="any"
            aria-label="Minimum price"
            class="w-20 rounded bg-gray-700 p-1"
          />
          to
          <input
            v-model.number="range.max"
            type="number"
            min="0"
            step="any"
            aria-label="Maximum price"
            class="w-20 rounded bg-gray-700 p-1"
          />
          <select
            v-model="range.currency"
            aria-label="Currency"
            class="rounded bg-gray-700 p-1"
          >
            <option value="divine">divine</option>
            <option value="exalted">exalted</option>
          </select>
        </template>
        <button v-if="abort" class="btn" @click="abort.abort()">Cancel</button>
        <button v-else class="btn" :disabled="!canScan" @click="scan">
          {{ cooldown ? `Scan (${cooldown} s)` : "Scan" }}
        </button>
        <span v-if="abort" class="text-gray-400">
          {{ progress.done }}/{{ progress.total }} requests
        </span>
      </div>

      <div v-if="!rangeValid" class="text-gray-400">
        Enter a minimum above 0 and a higher maximum.
      </div>
      <div v-if="error" class="text-red-400">{{ error }}</div>

      <template v-if="result">
        <div class="text-gray-400">
          {{ result.expensiveSize }} in range ({{ result.min }} to
          {{ result.max }} {{ result.currency }}), {{ result.cheapSize }} cheap
          · {{ ago(result.at) }}
          <template v-if="previous">
            · compared with {{ new Date(previous.at).toLocaleString() }}
          </template>
        </div>
        <div v-if="thinSamples.length" class="text-yellow-400">
          Few tablets found ({{ thinSamples.join(", ") }}), so these numbers are
          rough.
        </div>

        <div class="flex gap-3">
          Sort:
          <label>
            <input v-model="sort" type="radio" value="score" />
            over-represented
          </label>
          <label>
            <input v-model="sort" type="radio" value="common" /> most common
          </label>
        </div>

        <div v-if="!rows.length" class="text-gray-400">
          No modifier stands out in this price range.
        </div>
        <table v-else class="[&_td]:px-1 [&_th]:px-1">
          <tr class="text-gray-400">
            <th>must</th>
            <th>any</th>
            <th class="text-left">modifier</th>
            <th class="text-right">range</th>
            <th class="text-right">cheap</th>
            <th class="text-right">change</th>
          </tr>
          <tr v-for="row in rows" :key="row.id" class="align-top">
            <td class="text-center">
              <input
                type="radio"
                :checked="selection.must === row.id"
                :aria-label="`Must have: ${row.text}`"
                @click="toggleMust(row.id)"
              />
            </td>
            <td class="text-center">
              <input
                v-model="selection.any"
                type="checkbox"
                :value="row.id"
                :disabled="selection.must === row.id"
                :aria-label="`Any of: ${row.text}`"
              />
            </td>
            <td>
              {{ row.text }}
              <div v-if="row.oftenWith" class="text-xs text-gray-500">
                often with: {{ result.texts[row.oftenWith.id][0] }} ({{
                  percent(row.oftenWith.share)
                }})
              </div>
            </td>
            <td class="text-right">{{ percent(row.expensiveShare) }}</td>
            <td class="text-right">{{ percent(row.cheapShare) }}</td>
            <td class="text-right">{{ change(row.id) }}</td>
          </tr>
        </table>

        <div class="flex items-center gap-2">
          <code class="grow break-all rounded bg-gray-800 p-1">{{
            search
          }}</code>
          <span :class="tooLong ? 'text-red-400' : 'text-gray-400'">
            {{ search.length }}/{{ MAX_SEARCH_LENGTH }}
          </span>
          <button class="btn" :disabled="!canSave" @click="save">Save</button>
        </div>
        <div v-if="tooLong" class="text-red-400">
          Too long for the game's search box. Untick a modifier.
        </div>
        <div v-if="saved === search" class="text-green-400">
          Saved to the "Modifier scan" stash search.
        </div>
      </template>
      <div v-else class="text-gray-500">
        No scan yet for this tablet in this league.
      </div>
    </div>
  </widget>
</template>

<script lang="ts">
import type { WidgetSpec } from "@/web/overlay/interfaces";
import { initModifierScanWidget } from "./store";

export default {
  widget: {
    type: "modifier-scan",
    instances: "single",
    trNameKey: "modifier_scan.name",
    initInstance: () => initModifierScanWidget(),
  } satisfies WidgetSpec,
};
</script>

<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from "vue";
import { ITEM_BY_REF } from "@/assets/data";
import { useLeagues } from "@/web/background/Leagues";
import { usePoeninja } from "@/web/background/Prices";
import { AppConfig, pushHostConfig, saveConfig } from "@/web/Config";
import { useI18nNs } from "@/web/i18n";
import type {
  ModifierScanWidget,
  PriceCheckWidget,
} from "@/web/overlay/interfaces";
import Widget from "@/web/overlay/Widget.vue";
import { getCurrencyDetailsId } from "@/web/price-check/trends/getDetailsId";
import { findComparison, rankMods, shareChange } from "./analyze";
import { scanGate } from "./limits";
import { runScan } from "./scan";
import {
  buildSearch,
  MAX_SEARCH_LENGTH,
  suggestAny,
  suggestSelection,
  type Selection,
} from "./search-string";
import { recordScan, saveToStashSearch } from "./store";
import { TABLETS, type TabletType } from "./types";

const THIN_SAMPLE = 30;

const props = defineProps<{ config: ModifierScanWidget }>();
const { t } = useI18nNs("modifier_scan");
const leagues = useLeagues();
const { findPriceByQuery, queuePricesFetch } = usePoeninja();

const now = shallowRef(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);

const abort = shallowRef<AbortController | null>(null);
const progress = shallowRef({ done: 0, total: 0 });
const error = shallowRef("");
const saved = shallowRef("");
const sort = shallowRef<"score" | "common">("score");
const selection = ref<Selection>({ must: null, any: [] });

onUnmounted(() => {
  clearInterval(timer);
  abort.value?.abort();
});

watch(
  () => props.config.wmWants,
  (wants) => {
    if (wants === "show") queuePricesFetch();
  },
  { immediate: true },
);

watch(
  () => props.config.type,
  (type) => {
    props.config.ranges[type] ??= { min: 1, max: 20, currency: "divine" };
    error.value = "";
  },
  { immediate: true },
);

const typeName = (type: TabletType) =>
  ITEM_BY_REF("ITEM", type)?.[0].name ?? type;

const range = computed(() => props.config.ranges[props.config.type]);
const rangeValid = computed(() => {
  const { min, max } = range.value ?? { min: 0, max: 0 };
  // an emptied number input gives ""
  return Number(min) > 0 && Number(max) > Number(min);
});
const cooldown = computed(() =>
  Math.ceil(scanGate.remainingMs(now.value) / 1000),
);
const canScan = computed(
  () =>
    rangeValid.value &&
    leagues.selectedId.value != null &&
    !scanGate.running &&
    !cooldown.value,
);

const result = computed(() => {
  const latest = props.config.latest[props.config.type];
  return latest?.league === leagues.selectedId.value ? latest : undefined;
});
const previous = computed(
  () => result.value && findComparison(result.value, props.config.scans),
);
const thinSamples = computed(() => {
  const { expensiveSize, cheapSize } = result.value!;
  return [
    expensiveSize < THIN_SAMPLE && `${expensiveSize} in range`,
    cheapSize < THIN_SAMPLE && `${cheapSize} cheap`,
  ].filter(Boolean);
});

const ranked = computed(() =>
  result.value ? rankMods(result.value, "score") : [],
);
const rows = computed(() => {
  if (sort.value === "score" || !result.value) return ranked.value;
  const common = rankMods(result.value, "common");
  // keep selected modifiers visible, they are part of the string
  const { must, any } = selection.value;
  const hidden = ranked.value.filter(
    ({ id }) =>
      (id === must || any.includes(id)) && !common.some((r) => r.id === id),
  );
  return [...common, ...hidden];
});

// keyed by scan, so that saving the settings does not reset the ticks
watch(
  () => `${props.config.type} ${result.value?.at}`,
  () => {
    selection.value = suggestSelection(ranked.value, result.value?.pairs ?? {});
  },
  { immediate: true },
);

function toggleMust(id: string) {
  const must = selection.value.must === id ? null : id;
  selection.value =
    must == null
      ? { must, any: selection.value.any }
      : { must, any: suggestAny(must, ranked.value, result.value!.pairs) };
}

const search = computed(() =>
  result.value
    ? buildSearch(
        typeName(result.value.type),
        selection.value,
        result.value.texts,
      )
    : "",
);
const tooLong = computed(() => search.value.length > MAX_SEARCH_LENGTH);
const canSave = computed(
  () =>
    !tooLong.value &&
    (selection.value.must != null || selection.value.any.length > 0),
);

async function scan() {
  const { type } = props.config;
  const controller = new AbortController();
  const { listingType } = AppConfig<PriceCheckWidget>("price-check")!;
  abort.value = controller;
  progress.value = { done: 0, total: 0 };
  error.value = "";
  queuePricesFetch();
  try {
    const scanned = await runScan({
      type,
      typeName: typeName(type),
      range: { ...range.value! },
      league: leagues.selectedId.value!,
      listingType: listingType === "onlineleague" ? "securable" : listingType,
      price: (currency) =>
        findPriceByQuery(getCurrencyDetailsId(currency))?.primaryValue,
      signal: controller.signal,
      onProgress: (done, total) => (progress.value = { done, total }),
    });
    recordScan(props.config, scanned);
    saveConfig();
  } catch (e) {
    error.value = controller.signal.aborted
      ? "Scan cancelled."
      : (e as Error).message;
  } finally {
    abort.value = null;
    now.value = Date.now();
  }
}

function save() {
  saveToStashSearch(
    AppConfig().widgets,
    props.config,
    typeName(result.value!.type),
    search.value,
  );
  saveConfig();
  pushHostConfig();
  saved.value = search.value;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

function change(id: string) {
  if (!previous.value) return "—";
  const points = shareChange(id, result.value!, previous.value);
  if (points === "new") return points;
  const rounded = Math.round(points);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function ago(at: number) {
  const minutes = Math.max(0, Math.floor((now.value - at) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}
</script>
