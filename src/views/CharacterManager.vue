<script setup lang="ts">
import { useUIStore } from "../stores/ui";

const ui = useUIStore();
</script>

<template>
  <div class="character-manager" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <h1>👥 人物管理</h1>
    <div class="placeholder-card" :style="{
      background: ui.currentTheme.glass.card,
      border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      backdropFilter: ui.currentTheme.glass.blur,
    }">
      <p>角色管理面板</p>
      <p class="sub">角色状态机 · 关系网络 · 宪法定义</p>
    </div>
  </div>
</template>

<style scoped>
.character-manager {
  padding: 24px;
  overflow: auto;
}

.character-manager h1 {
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
