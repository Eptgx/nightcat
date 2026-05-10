<script setup lang="ts">
import { useUIStore } from "../stores/ui";
import { useProjectStore } from "../stores/project";
import { onMounted, onUnmounted } from "vue";
import TimelinePanel from "./panels/TimelinePanel.vue";
import CausalityGraph from "./panels/CausalityGraph.vue";
import CharacterNetwork from "./panels/CharacterNetwork.vue";
import ForeshadowingBoard from "./panels/ForeshadowingBoard.vue";
import ValidationPanel from "./panels/ValidationPanel.vue";
import WorldWiki from "./panels/WorldWiki.vue";
import CompressionPanel from "./panels/CompressionPanel.vue";

const ui = useUIStore();
const projectStore = useProjectStore();

const panels = [
  { id: "timeline", title: "时间轴", icon: "📅", component: TimelinePanel },
  { id: "causality", title: "因果图", icon: "🔗", component: CausalityGraph },
  { id: "characters", title: "人物网", icon: "🕸️", component: CharacterNetwork },
  { id: "foreshadowing", title: "伏笔板", icon: "🌱", component: ForeshadowingBoard },
  { id: "validation", title: "五维校验", icon: "🛡️", component: ValidationPanel },
  { id: "world", title: "世界志", icon: "📜", component: WorldWiki },
  { id: "compression", title: "记忆压缩", icon: "🧠", component: CompressionPanel },
];

function handleKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    ui.exitFullscreen();
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <Transition name="fullscreen">
    <div
      v-if="ui.isFullscreen"
      class="fullscreen-container"
      :style="{
        background: ui.currentTheme.colors.background,
        color: ui.currentTheme.colors.text,
        fontFamily: ui.currentTheme.fonts.ui,
      }"
    >
      <header class="fullscreen-header" :style="{
        background: ui.currentTheme.glass.panel,
        backdropFilter: ui.currentTheme.glass.blur,
        borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      }">
        <div class="header-left">
          <button class="exit-btn" @click="ui.exitFullscreen()">
            <span>←</span>
            <span>返回编辑器</span>
          </button>
          <div class="header-title">
            <span>{{ panels.find(p => p.id === ui.currentFullscreenPanel)?.icon }}</span>
            <span>{{ panels.find(p => p.id === ui.currentFullscreenPanel)?.title }}</span>
          </div>
        </div>
      </header>

      <main class="fullscreen-content">
        <component
          :is="panels.find(p => p.id === ui.currentFullscreenPanel)?.component"
          :key="projectStore.currentProjectId"
          :fullscreen="true"
        />
      </main>

      <footer class="fullscreen-footer" :style="{
        background: ui.currentTheme.glass.panel,
        backdropFilter: ui.currentTheme.glass.blur,
        borderTop: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      }">
        <div class="panel-tabs">
          <button
            v-for="panel in panels"
            :key="panel.id"
            :class="['panel-tab', { active: ui.currentFullscreenPanel === panel.id }]"
            @click="ui.currentFullscreenPanel = panel.id"
          >
            <span>{{ panel.icon }}</span>
            <span>{{ panel.title }}</span>
          </button>
        </div>
        <div class="exit-hint">
          <kbd>Esc</kbd> 退出全屏
        </div>
      </footer>
    </div>
  </Transition>
</template>

<style scoped>
.fullscreen-container {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
}

.fullscreen-header {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.exit-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}

.exit-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}

.header-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
}

.fullscreen-content {
  flex: 1;
  overflow: auto;
  padding: 16px;
}

.fullscreen-footer {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}

.panel-tabs {
  display: flex;
  gap: 4px;
}

.panel-tab {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.6;
  transition: all 0.2s;
}

.panel-tab:hover {
  opacity: 0.9;
  background: rgba(255, 255, 255, 0.05);
}

.panel-tab.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.15);
}

.exit-hint {
  font-size: 12px;
  opacity: 0.5;
}

.exit-hint kbd {
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.06);
  font-size: 11px;
}

.fullscreen-enter-active,
.fullscreen-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.fullscreen-enter-from,
.fullscreen-leave-to {
  opacity: 0;
  transform: scale(0.98);
}
</style>
