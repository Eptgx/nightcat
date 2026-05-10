<script setup lang="ts">
import { computed } from "vue";
import { useUIStore } from "../../stores/ui";
import { useProjectStore } from "../../stores/project";
import TimelinePanel from "../panels/TimelinePanel.vue";
import CausalityGraph from "../panels/CausalityGraph.vue";
import CharacterNetwork from "../panels/CharacterNetwork.vue";
import ForeshadowingBoard from "../panels/ForeshadowingBoard.vue";
import ValidationPanel from "../panels/ValidationPanel.vue";
import WorldWiki from "../panels/WorldWiki.vue";
import CompressionPanel from "../panels/CompressionPanel.vue";

const ui = useUIStore();
const projectStore = useProjectStore();

const panels = [
  { id: "timeline", label: "时间轴", icon: "📅", component: TimelinePanel },
  { id: "causality", label: "因果图", icon: "🔗", component: CausalityGraph },
  { id: "characters", label: "人物网", icon: "🕸️", component: CharacterNetwork },
  { id: "foreshadowing", label: "伏笔板", icon: "🌱", component: ForeshadowingBoard },
  { id: "validation", label: "五维校验", icon: "🛡️", component: ValidationPanel },
  { id: "world", label: "世界志", icon: "📜", component: WorldWiki },
  { id: "compression", label: "记忆压缩", icon: "🧠", component: CompressionPanel },
];

const currentPanelComponent = computed(
  () => panels.find((p) => p.id === ui.currentBottomPanel)?.component
);

function openFullscreen(panelId: string) {
  ui.enterFullscreen(panelId);
}
</script>

<template>
  <div
    class="bottom-panel-wrapper"
    :class="{ expanded: ui.bottomPanelExpanded }"
    :style="{
      background: ui.currentTheme.glass.panel,
      backdropFilter: ui.currentTheme.glass.blur,
      borderTop: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      color: ui.currentTheme.colors.text,
      fontFamily: ui.currentTheme.fonts.ui,
    }"
  >
    <div class="bottom-tabs">
      <button
        v-for="panel in panels"
        :key="panel.id"
        class="tab-btn"
        :class="{ active: ui.currentBottomPanel === panel.id && ui.bottomPanelExpanded }"
        @click="ui.setBottomPanel(panel.id)"
      >
        <span>{{ panel.icon }}</span>
        <span>{{ panel.label }}</span>
      </button>

      <div class="tab-actions">
        <button class="tab-action-btn" @click="ui.toggleBottomPanel()">
          {{ ui.bottomPanelExpanded ? '▼ 收起' : '▲ 展开' }}
        </button>
      </div>
    </div>

    <div v-if="ui.bottomPanelExpanded" class="bottom-content">
      <component :is="currentPanelComponent" :key="projectStore.currentProjectId" />
      <button class="fullscreen-trigger" @click="openFullscreen(ui.currentBottomPanel)" title="全屏查看">
        ⛶
      </button>
    </div>
  </div>
</template>

<style scoped>
.bottom-panel-wrapper {
  flex-shrink: 0;
  transition: height 0.3s ease;
  height: 40px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.bottom-panel-wrapper.expanded {
  height: 320px;
}

.bottom-tabs {
  height: 40px;
  display: flex;
  align-items: center;
  padding: 0 8px;
  gap: 4px;
  flex-shrink: 0;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.6;
  transition: all 0.2s;
  white-space: nowrap;
}

.tab-btn:hover {
  opacity: 0.9;
  background: rgba(255, 255, 255, 0.05);
}

.tab-btn.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.12);
}

.tab-actions {
  margin-left: auto;
  display: flex;
  gap: 4px;
}

.tab-action-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: none;
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  opacity: 0.6;
  transition: all 0.2s;
}

.tab-action-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

.bottom-content {
  flex: 1;
  position: relative;
  overflow: hidden;
}

.panel-placeholder {
  text-align: center;
  font-size: 13px;
  opacity: 0.6;
  line-height: 1.8;
}

.fullscreen-trigger {
  position: absolute;
  top: 8px;
  right: 12px;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-ui, 14px);
  opacity: 0.5;
  transition: all 0.2s;
}

.fullscreen-trigger:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.12);
}
</style>
