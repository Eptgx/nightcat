<script setup lang="ts">
import { useUIStore } from "../stores/ui";

const ui = useUIStore();
</script>

<template>
  <div class="world-builder" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <h1>🌍 世界构建</h1>
    <div class="placeholder-card" :style="{
      background: ui.currentTheme.glass.card,
      border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      backdropFilter: ui.currentTheme.glass.blur,
    }">
      <p>世界设定面板</p>
      <p class="sub">硬规则 · 软规则 · 设定锁 · 揭示日志</p>
    </div>
  </div>
</template>

<style scoped>
.world-builder {
  padding: 24px;
  overflow: auto;
}

.world-builder h1 {
  margin: 0 0 24px;
  font-size: 24px;
}

.placeholder-card {
  padding: 60px;
  border-radius: 16px;
  text-align: center;
}

.placeholder-card p {
  margin: 0;
  font-size: 16px;
}

.placeholder-card .sub {
  margin-top: 8px;
  font-size: 13px;
  opacity: 0.5;
}
</style>
