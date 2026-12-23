<template>
  <div class="flex max-w-md flex-col gap-4 p-2">
    <HotkeysGeneric :hotkeys="hotkeys" />
    <div>
      <div class="mb-1">{{ t("currency_arbitrage.stale_minutes") }}</div>
      <input
        v-model.number="staleMinutes"
        type="number"
        min="1"
        class="w-24 rounded bg-gray-900 px-1"
      />
    </div>
  </div>
</template>

<script lang="ts">
export default {
  name: "currency_arbitrage.name",
};
</script>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  configProp,
  configModelValue,
  _configModelValue,
} from "../settings/utils.js";
import type { CurrencyArbitrageWidget } from "@/web/overlay/interfaces";
import HotkeysGeneric, { HotkeySchema } from "../settings/HotkeysGeneric.vue";

const props = defineProps(configProp<CurrencyArbitrageWidget>());
const { t } = useI18n();

const hotkeys = computed<HotkeySchema[]>(() => [
  {
    translationKey: "currency_arbitrage.hotkey",
    config: _configModelValue(props.configWidget, "hotkey"),
  },
]);

const staleMinutes = configModelValue(() => props.configWidget, "staleMinutes");
</script>
