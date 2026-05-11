<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from "vue";
import { useUIStore } from "./stores/ui";
import TopBar from "./components/layout/TopBar.vue";
import SideNav from "./components/layout/SideNav.vue";
import AIPanel from "./components/layout/AIPanel.vue";
import BottomPanel from "./components/layout/BottomPanel.vue";
import FullscreenPanel from "./components/FullscreenPanel.vue";
import SettingsPanel from "./components/settings/SettingsPanel.vue";

const ui = useUIStore();

// F11 切换窗口全屏（Tauri 原生窗口）
let fullscreen = false;
async function onKeydown(e: KeyboardEvent) {
  if (e.key === "F11") {
    e.preventDefault();
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      fullscreen = !fullscreen;
      await getCurrentWindow().setFullscreen(fullscreen);
    } catch {
      // 浏览器环境降级：用 Fullscreen API
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    }
  }
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("mousemove", onDragMove);
  window.addEventListener("mouseup", onDragEnd);
});
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("mousemove", onDragMove);
  window.removeEventListener("mouseup", onDragEnd);
});

// ─── AI 面板宽度拖拽调整 ──────────────────────────
const isDragging = ref(false);
const MIN_PANEL_WIDTH = 260;
const MAX_PANEL_WIDTH = Math.max(960, Math.round(window.innerWidth * 0.85));

function onDragStart(e: MouseEvent) {
  isDragging.value = true;
  if (ui.aiPanelCollapsed) ui.aiPanelCollapsed = false;
  document.body.style.cursor = "pointer";
  document.body.style.userSelect = "none";
  e.preventDefault();
}

function onDragMove(e: MouseEvent) {
  if (!isDragging.value) return;
  const newWidth = window.innerWidth - e.clientX;
  ui.aiPanelWidth = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, newWidth));
}

function onDragEnd() {
  if (!isDragging.value) return;
  isDragging.value = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
}

function applyTheme() {
  const root = document.documentElement;
  const t = ui.currentTheme;
  root.style.setProperty("--bg", t.colors.background);
  root.style.setProperty("--surface", t.colors.surface);
  root.style.setProperty("--surface-glass", t.colors.surfaceGlass);
  root.style.setProperty("--primary", t.colors.primary);
  root.style.setProperty("--secondary", t.colors.secondary);
  root.style.setProperty("--text", t.colors.text);
  root.style.setProperty("--text-muted", t.colors.textMuted);
  root.style.setProperty("--accent", t.colors.accent);
  root.style.setProperty("--success", t.colors.success);
  root.style.setProperty("--warning", t.colors.warning);
  root.style.setProperty("--error", t.colors.error);
  root.style.setProperty("--info", t.colors.info);
  // Border & line colors respect custom overrides
  root.style.setProperty("--border", ui.customColors.lineColor || t.colors.border);
  root.style.setProperty("--border-glass", ui.customColors.borderColor || t.colors.borderGlass);
  root.style.setProperty("--shadow", t.colors.shadow);
  root.style.setProperty("--font-editor", t.fonts.editor);
  root.style.setProperty("--font-ui", t.fonts.ui);
  root.style.setProperty("--font-mono", t.fonts.mono);
  root.style.setProperty("--glass-panel", t.glass.panel);
  root.style.setProperty("--glass-card", t.glass.card);
  root.style.setProperty("--glass-blur", t.glass.blur);
  root.style.setProperty("--glass-blur-heavy", t.glass.blurHeavy);
  // Font size
  root.style.setProperty("--font-size-editor", `${ui.fontSize.editor}px`);
  root.style.setProperty("--font-size-ui", `${ui.fontSize.ui}px`);
  // Custom colors: cursor, editor font, editor background
  root.style.setProperty("--cursor-color", ui.customColors.cursorColor || t.colors.cursorColor);
  root.style.setProperty("--editor-font-color", ui.customColors.editorFontColor || t.colors.text);
  root.style.setProperty("--editor-bg", ui.customColors.editorBgColor || t.colors.background);
}

watch(
  () => [ui.currentTheme, ui.customColors, ui.fontSize] as const,
  applyTheme,
  { immediate: true, deep: true }
);
</script>

<template>
  <div class="app-root" :style="{ background: ui.currentTheme.colors.background }">
    <TopBar v-if="!ui.focusMode && !ui.aiSettingsOpen && !ui.settingsPanelOpen" />
    <div class="main-layout" :class="{ 'focus-mode': ui.focusMode }">
      <SideNav v-if="!ui.focusMode && !ui.aiSettingsOpen && !ui.settingsPanelOpen" />
      <div class="content-area">
        <router-view />
      </div>
      <div
        v-show="!ui.aiSettingsOpen && !ui.settingsPanelOpen"
        class="ai-panel-wrap"
        :style="{ width: ui.aiPanelWidth + 'px' }"
      >
        <!-- AI 面板左侧拖拽抓取区 -->
        <div
          class="ai-grab-zone"
          :class="{ dragging: isDragging }"
          @mousedown="onDragStart"
        ></div>
        <AIPanel
          :style="{
            width: '100%',
            transition: isDragging ? 'none' : undefined,
          }"
        />
      </div>
    </div>
    <BottomPanel v-if="!ui.focusMode && !ui.aiSettingsOpen && !ui.settingsPanelOpen" />
    <FullscreenPanel />
    <SettingsPanel />
  </div>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  overflow: hidden;
}

body {
  font-family: var(--font-ui), "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--text);
  background: var(--bg);
  -webkit-font-smoothing: antialiased;
}

.app-root {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.main-layout {
  flex: 1;
  display: flex;
  overflow: hidden;
  min-height: 0;
}

.content-area {
  flex: 1;
  overflow: hidden;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.content-area > * {
  flex: 1;
  min-height: 0;
}
/* ─── AI 面板包裹层 ─────────────────────────────── */
.ai-panel-wrap {
  display: flex;
  flex-shrink: 0;
  position: relative;
}

/* 拖拽抓取区：AI 面板左侧 12px 宽，透明可点击 */
.ai-grab-zone {
  position: absolute;
  left: -3px;
  top: 0;
  bottom: 0;
  width: 14px;
  z-index: 20;
  cursor: pointer;
  transition: background 0.12s;
}
.ai-grab-zone::after {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 3px;
  height: 28px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.06);
  transition: background 0.15s;
}
.ai-grab-zone:hover::after,
.ai-grab-zone.dragging::after {
  background: var(--primary, #c45c48);
  opacity: 0.7;
}
.ai-grab-zone:hover {
  background: rgba(196, 92, 72, 0.08);
}

.main-layout.focus-mode {
  /* In focus mode, editor fills the entire viewport */
  position: fixed;
  inset: 0;
  z-index: 500;
}

/* Scrollbar styling */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 3px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}

/* Font size base */
html {
  font-size: var(--font-size-ui, 14px);
}

/* Glass utility */
.glass {
  background: var(--glass-panel);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid var(--border-glass);
}

.glass-card {
  background: var(--glass-card);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid var(--border-glass);
  border-radius: 16px;
}
</style>
