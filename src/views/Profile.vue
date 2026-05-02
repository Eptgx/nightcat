<script setup lang="ts">
import { useUIStore } from "../stores/ui";

const ui = useUIStore();
</script>

<template>
  <div class="profile-page" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <div class="profile-placeholder">
      <div class="placeholder-icon">👤</div>
      <h2>个人中心</h2>
      <p class="placeholder-text">功能待开发</p>
    </div>
  </div>
</template>

<style scoped>
.profile-page {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

.profile-placeholder {
  text-align: center;
  opacity: 0.5;
}

.placeholder-icon {
  font-size: 48px;
  margin-bottom: 16px;
}

.profile-placeholder h2 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 600;
}

.placeholder-text {
  margin: 0;
  font-size: 14px;
  opacity: 0.6;
}
</style>
