<template>
  <SettingsMaps :config="config" kind="jewels" />
</template>

<script lang="ts">
export default {
  name: "jewel_check.name",
};
</script>

<script setup lang="ts">
import { configProp } from "../settings/utils";
import SettingsMaps from "../map-check/settings-maps.vue";

defineProps(configProp());
</script>
