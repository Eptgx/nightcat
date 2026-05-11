import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { PRESET_THEMES, type ThemeConfig } from "../themes";
import {
  DEFAULT_GOLDEN_WRITING_STYLE,
  DEFAULT_GOLDEN_TITLE_WORD,
  DEFAULT_BODY_WRITING_STYLE,
  DEFAULT_BODY_TITLE_WORD,
} from "../api/ai/writing-templates";

const FONT_SIZE_KEY = "nightcat-font-size";
const CUSTOM_COLORS_KEY = "nightcat-custom-colors";
const AI_PANEL_WIDTH_KEY = "nightcat-ai-panel-width";
const TEMPLATE_DEFAULTS_KEY = "nightcat-template-defaults";

interface FontSizeSettings {
  editor: number;
  ui: number;
}

interface TemplateDefaults {
  /** 黄金开篇 · 小说类型（无默认值，必填） */
  goldenNovelType: string;
  /** 黄金开篇 · 用户灵感（可选） */
  goldenInspiration: string;
  /** 黄金开篇 · 写作风格 */
  goldenWritingStyle: string;
  /** 黄金开篇 · 标题 + 字数约束 */
  goldenTitleWord: string;
  /** 正文写作 · 写作风格 */
  bodyWritingStyle: string;
  /** 正文写作 · 标题 + 字数约束 */
  bodyTitleWord: string;
}

interface CustomColors {
  borderColor: string | null;
  lineColor: string | null;
  cursorColor: string | null;
  editorFontColor: string | null;
  editorBgColor: string | null;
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
  return { borderColor: null, lineColor: null, cursorColor: null, editorFontColor: null, editorBgColor: null };
}

function loadTemplateDefaults(): TemplateDefaults {
  try {
    const raw = localStorage.getItem(TEMPLATE_DEFAULTS_KEY);
    if (raw) return JSON.parse(raw) as TemplateDefaults;
  } catch {
    /* ignore */
  }
  return {
    goldenNovelType: "",
    goldenInspiration: "",
    goldenWritingStyle: DEFAULT_GOLDEN_WRITING_STYLE,
    goldenTitleWord: DEFAULT_GOLDEN_TITLE_WORD,
    bodyWritingStyle: DEFAULT_BODY_WRITING_STYLE,
    bodyTitleWord: DEFAULT_BODY_TITLE_WORD,
  };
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

  // ─── 工作区沙盒 ──────────────────────────────────
  const workspacePath = ref(localStorage.getItem("nightcat-workspace-path") || "");
  const showWorkspaceDrawer = ref(false);

  function setWorkspacePath(path: string) {
    workspacePath.value = path;
    localStorage.setItem("nightcat-workspace-path", path);
  }

  function clearWorkspace() {
    workspacePath.value = "";
    localStorage.removeItem("nightcat-workspace-path");
  }

  function toggleWorkspaceDrawer() {
    showWorkspaceDrawer.value = !showWorkspaceDrawer.value;
  }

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

  // Template variable defaults
  const templateDefaults = ref<TemplateDefaults>(loadTemplateDefaults());

  watch(templateDefaults, (val) => {
    localStorage.setItem(TEMPLATE_DEFAULTS_KEY, JSON.stringify(val));
  }, { deep: true });

  function updateTemplateDefaults(partial: Partial<TemplateDefaults>) {
    templateDefaults.value = { ...templateDefaults.value, ...partial };
  }

  function setCustomBorderColor(color: string | null) {
    customColors.value.borderColor = color;
  }

  function setCustomLineColor(color: string | null) {
    customColors.value.lineColor = color;
  }

  function setCustomCursorColor(color: string | null) {
    customColors.value.cursorColor = color;
  }

  function setCustomEditorFontColor(color: string | null) {
    customColors.value.editorFontColor = color;
  }

  function setCustomEditorBgColor(color: string | null) {
    customColors.value.editorBgColor = color;
  }

  function resetCustomColors() {
    customColors.value = { borderColor: null, lineColor: null, cursorColor: null, editorFontColor: null, editorBgColor: null };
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
    templateDefaults,
    updateTemplateDefaults,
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
    setCustomCursorColor,
    setCustomEditorFontColor,
    setCustomEditorBgColor,
    resetCustomColors,
    workspacePath,
    showWorkspaceDrawer,
    setWorkspacePath,
    clearWorkspace,
    toggleWorkspaceDrawer,
  };
});
