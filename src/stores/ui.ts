import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { PRESET_THEMES, type ThemeConfig } from "../themes";

const FONT_SIZE_KEY = "nightcat-font-size";
const CUSTOM_COLORS_KEY = "nightcat-custom-colors";
const AI_PANEL_WIDTH_KEY = "nightcat-ai-panel-width";

interface FontSizeSettings {
  editor: number;
  ui: number;
}

interface CustomColors {
  borderColor: string | null;
  lineColor: string | null;
}

function loadFontSize(): FontSizeSettings {
  try {
    const raw = localStorage.getItem(FONT_SIZE_KEY);
    if (raw) return JSON.parse(raw) as FontSizeSettings;
  } catch {
    /* ignore */
  }
  return { editor: 16, ui: 14 };
}

function loadCustomColors(): CustomColors {
  try {
    const raw = localStorage.getItem(CUSTOM_COLORS_KEY);
    if (raw) return JSON.parse(raw) as CustomColors;
  } catch {
    /* ignore */
  }
  return { borderColor: null, lineColor: null };
}

export const useUIStore = defineStore("ui", () => {
  const currentThemeIndex = ref(0);
  const currentTheme = computed<ThemeConfig>(
    () => PRESET_THEMES[currentThemeIndex.value]
  );

  const sideNavCollapsed = ref(false);
  const aiPanelCollapsed = ref(false);
  const aiPanelWidth = ref(
    parseInt(
      localStorage.getItem(AI_PANEL_WIDTH_KEY) || String(Math.round(window.innerWidth * 0.5)),
      10
    )
  );

  watch(aiPanelWidth, (val) => {
    localStorage.setItem(AI_PANEL_WIDTH_KEY, String(val));
  });
  const bottomPanelExpanded = ref(false);
  const currentBottomPanel = ref("timeline");

  const isFullscreen = ref(false);
  const currentFullscreenPanel = ref("validation");
  const focusMode = ref(false);
  const aiSettingsOpen = ref(false);
  const settingsPanelOpen = ref(false);

  // Font size settings
  const fontSize = ref<FontSizeSettings>(loadFontSize());

  watch(fontSize, (val) => {
    localStorage.setItem(FONT_SIZE_KEY, JSON.stringify(val));
  }, { deep: true });

  // Custom color overrides
  const customColors = ref<CustomColors>(loadCustomColors());

  watch(customColors, (val) => {
    localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(val));
  }, { deep: true });

  function setCustomBorderColor(color: string | null) {
    customColors.value.borderColor = color;
  }

  function setCustomLineColor(color: string | null) {
    customColors.value.lineColor = color;
  }

  function resetCustomColors() {
    customColors.value = { borderColor: null, lineColor: null };
  }

  function toggleTheme() {
    currentThemeIndex.value =
      (currentThemeIndex.value + 1) % PRESET_THEMES.length;
  }

  function setTheme(index: number) {
    if (index >= 0 && index < PRESET_THEMES.length) {
      currentThemeIndex.value = index;
    }
  }

  function toggleSideNav() {
    sideNavCollapsed.value = !sideNavCollapsed.value;
  }

  function toggleAIPanel() {
    aiPanelCollapsed.value = !aiPanelCollapsed.value;
  }

  function toggleBottomPanel() {
    bottomPanelExpanded.value = !bottomPanelExpanded.value;
  }

  function setBottomPanel(panelId: string) {
    currentBottomPanel.value = panelId;
    bottomPanelExpanded.value = true;
  }

  function enterFullscreen(panelId: string) {
    currentFullscreenPanel.value = panelId;
    isFullscreen.value = true;
  }

  function exitFullscreen() {
    isFullscreen.value = false;
  }

  function toggleFocusMode() {
    focusMode.value = !focusMode.value;
  }

  function openAISettings() {
    aiSettingsOpen.value = true;
  }

  function closeAISettings() {
    aiSettingsOpen.value = false;
  }

  function openSettings() {
    settingsPanelOpen.value = true;
  }

  function closeSettings() {
    settingsPanelOpen.value = false;
  }

  // Font size methods
  function setEditorFontSize(px: number) {
    fontSize.value.editor = Math.max(12, Math.min(32, px));
  }

  function setUIFontSize(px: number) {
    fontSize.value.ui = Math.max(10, Math.min(24, px));
  }

  return {
    currentTheme,
    currentThemeIndex,
    sideNavCollapsed,
    aiPanelCollapsed,
    aiPanelWidth,
    bottomPanelExpanded,
    currentBottomPanel,
    isFullscreen,
    currentFullscreenPanel,
    focusMode,
    aiSettingsOpen,
    settingsPanelOpen,
    fontSize,
    customColors,
    toggleTheme,
    setTheme,
    toggleSideNav,
    toggleAIPanel,
    toggleBottomPanel,
    setBottomPanel,
    enterFullscreen,
    exitFullscreen,
    toggleFocusMode,
    openAISettings,
    closeAISettings,
    openSettings,
    closeSettings,
    setEditorFontSize,
    setUIFontSize,
    setCustomBorderColor,
    setCustomLineColor,
    resetCustomColors,
  };
});
