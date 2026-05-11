<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useUIStore } from "../../stores/ui";
import { useValidationStore } from "../../stores/validation";
import { usePromptStore } from "../../stores/prompt";
import { PROMPT_CATEGORIES } from "../../types/prompt";
import { PRESET_THEMES } from "../../themes";
import type { PromptTemplate } from "../../types/prompt";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import DataManagement from "./DataManagement.vue";

const ui = useUIStore();
const validation = useValidationStore();
const promptStore = usePromptStore();

type SettingsTab = "layer1" | "layer2" | "system-prompts" | "user-prompts" | "writing-templates" | "theme" | "data";

const activeTab = ref<SettingsTab>("layer1");

const menuSections = [
  {
    label: "外观设置",
    items: [
      {
        id: "theme" as SettingsTab,
        icon: "🎨",
        title: "主题设置",
        desc: "风格主题、字体大小与颜色",
      },
    ],
  },
  {
    label: "校验设置",
    items: [
      {
        id: "layer1" as SettingsTab,
        icon: "🔍",
        title: "本地实时校验",
        desc: "实时输入检测与提醒",
      },
      {
        id: "layer2" as SettingsTab,
        icon: "🔄",
        title: "后台自动校验",
        desc: "自动触发检测与告警",
      },
    ],
  },
  {
    label: "提示词管理",
    items: [
      {
        id: "writing-templates" as SettingsTab,
        icon: "📜",
        title: "管理提示词",
        desc: "黄金开篇 & 正文写作模板默认值",
      },
      {
        id: "system-prompts" as SettingsTab,
        icon: "🤖",
        title: "系统提示词",
        desc: "AI 角色与行为设定",
      },
      {
        id: "user-prompts" as SettingsTab,
        icon: "📝",
        title: "用户提示词",
        desc: "写作任务提示模板",
      },
    ],
  },
  {
    label: "数据管理",
    items: [
      {
        id: "data" as SettingsTab,
        icon: "💾",
        title: "数据管理",
        desc: "存储路径、备份与恢复",
      },
    ],
  },
];

// --- Prompt editing state ---
const showPromptEditor = ref(false);
const editingPrompt = ref<PromptTemplate | null>(null);
const promptForm = ref({
  name: "",
  content: "",
  type: "system" as "system" | "user",
  category: "writing" as string | undefined,
});

function resetPromptForm() {
  promptForm.value = {
    name: "",
    content: "",
    type: "system",
    category: "writing",
  };
  editingPrompt.value = null;
}

function openNewPrompt(type: "system" | "user") {
  resetPromptForm();
  promptForm.value.type = type;
  if (type === "user") {
    promptForm.value.category = "writing";
  }
  showPromptEditor.value = true;
}

function openEditPrompt(prompt: PromptTemplate) {
  editingPrompt.value = prompt;
  promptForm.value = {
    name: prompt.name,
    content: prompt.content,
    type: prompt.type,
    category: prompt.category,
  };
  showPromptEditor.value = true;
}

function savePrompt() {
  if (!promptForm.value.name.trim() || !promptForm.value.content.trim()) return;

  if (editingPrompt.value) {
    promptStore.updatePrompt(editingPrompt.value.id, {
      name: promptForm.value.name,
      content: promptForm.value.content,
      category: promptForm.value.type === "user" ? promptForm.value.category : undefined,
    });
  } else {
    promptStore.addPrompt({
      name: promptForm.value.name,
      content: promptForm.value.content,
      type: promptForm.value.type,
      category: promptForm.value.type === "user" ? promptForm.value.category : undefined,
    });
  }
  showPromptEditor.value = false;
}

const deletePromptTarget = ref<PromptTemplate | null>(null);

// 关闭设置面板时清理弹窗状态
watch(() => ui.settingsPanelOpen, (open) => {
  if (!open) deletePromptTarget.value = null;
});

function confirmDeletePrompt(prompt: PromptTemplate) {
  deletePromptTarget.value = prompt;
}

function doDeletePrompt() {
  if (deletePromptTarget.value) {
    promptStore.deletePrompt(deletePromptTarget.value.id);
  }
  deletePromptTarget.value = null;
}

function getCategoryLabel(value?: string): string {
  return PROMPT_CATEGORIES.find((c) => c.value === value)?.label ?? value ?? "";
}

const systemPrompts = computed(() => promptStore.getByType("system"));
const userPrompts = computed(() => promptStore.getByType("user"));
</script>

<template>
  <Teleport to="body">
    <Transition name="settings-fade">
      <div
        v-if="ui.settingsPanelOpen"
        class="settings-fullscreen"
        :style="{
          background: ui.currentTheme.colors.background,
          color: ui.currentTheme.colors.text,
          fontFamily: ui.currentTheme.fonts.ui,
        }"
      >
        <!-- Top bar -->
        <div
          class="settings-topbar"
          :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }"
        >
          <button class="back-btn" @click="ui.closeSettings()">← 返回</button>
          <span class="settings-topbar-title">⚙️ 设置中心</span>
          <div class="back-btn-spacer"></div>
        </div>

        <!-- Body -->
        <div class="settings-layout">
          <!-- Left sidebar with menu cards -->
          <nav class="settings-sidenav">
            <div
              v-for="section in menuSections"
              :key="section.label"
              class="sidenav-section"
            >
              <div class="sidenav-section-label">{{ section.label }}</div>
              <button
                v-for="item in section.items"
                :key="item.id"
                class="menu-card-btn"
                :class="{ active: activeTab === item.id }"
                :style="{
                  background:
                    activeTab === item.id
                      ? 'rgba(196, 92, 72, 0.1)'
                      : ui.currentTheme.glass.card,
                  border:
                    activeTab === item.id
                      ? `1.5px solid rgba(196, 92, 72, 0.35)`
                      : `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                @click="activeTab = item.id"
              >
                <span class="menu-card-icon">{{ item.icon }}</span>
                <div class="menu-card-body">
                  <span class="menu-card-title">{{ item.title }}</span>
                  <span class="menu-card-desc">{{ item.desc }}</span>
                </div>
              </button>
            </div>
          </nav>

          <!-- Right content area -->
          <div class="settings-content">
            <!-- ===== Layer 1: Local Real-Time Validation ===== -->
            <div v-show="activeTab === 'layer1'" class="settings-panel">
              <div class="panel-header">
                <h2>🔍 第一层：本地实时校验</h2>
                <p class="panel-desc">
                  在写作过程中实时检测文本问题，无须网络请求
                </p>
              </div>

              <div class="settings-card">
                <label class="setting-row">
                  <input
                    type="checkbox"
                    v-model="validation.config.layer1.enabled"
                  />
                  <span>启用本地实时校验</span>
                </label>
                <div
                  class="setting-subgroup"
                  v-if="validation.config.layer1.enabled"
                >
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer1.punctuationCheck"
                    />
                    <span>标点匹配检查</span>
                  </label>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer1.characterNameCheck"
                    />
                    <span>角色名拼写检查</span>
                  </label>
                  <div class="setting-row">
                    <span>字数提醒阈值</span>
                    <div class="slider-group">
                      <input
                        type="range"
                        min="50"
                        max="100"
                        step="5"
                        v-model.number="
                          validation.config.layer1.wordCountAlertPercent
                        "
                        class="slider"
                      />
                      <span class="slider-val">{{
                        validation.config.layer1.wordCountAlertPercent
                      }}%</span>
                    </div>
                  </div>
                  <div class="setting-row">
                    <span>输入防抖间隔</span>
                    <select
                      v-model.number="validation.config.layer1.debounceMs"
                      class="select-input"
                    >
                      <option :value="150">150ms</option>
                      <option :value="300">300ms</option>
                      <option :value="500">500ms</option>
                      <option :value="1000">1000ms</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <!-- ===== Layer 2: Background Auto Validation ===== -->
            <div v-show="activeTab === 'layer2'" class="settings-panel">
              <div class="panel-header">
                <h2>🔄 第二层：后台自动校验</h2>
                <p class="panel-desc">
                  在特定触发条件下自动执行深度校验
                </p>
              </div>

              <div class="settings-card">
                <label class="setting-row">
                  <input
                    type="checkbox"
                    v-model="validation.config.layer2.enabled"
                  />
                  <span>启用后台自动校验</span>
                </label>

                <div
                  class="setting-subgroup"
                  v-if="validation.config.layer2.enabled"
                >
                  <div class="subgroup-title">触发条件</div>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer2.triggerOnSceneEnd"
                    />
                    <span>场景结束时自动校验</span>
                  </label>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer2.triggerOnIdle"
                    />
                    <span>停顿超时自动校验</span>
                  </label>
                  <div
                    class="setting-row indent"
                    v-if="validation.config.layer2.triggerOnIdle"
                  >
                    <span>停顿延迟</span>
                    <select
                      v-model.number="validation.config.layer2.idleDelaySeconds"
                      class="select-input"
                    >
                      <option :value="60">60s</option>
                      <option :value="120">120s</option>
                      <option :value="300">300s</option>
                    </select>
                  </div>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer2.triggerOnSave"
                    />
                    <span>手动保存时自动校验</span>
                  </label>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="
                        validation.config.layer2.triggerOnChapterSwitch
                      "
                    />
                    <span>切换章节时自动校验</span>
                  </label>

                  <div class="subgroup-title" style="margin-top: 12px">
                    通知方式
                  </div>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer2.silentMode"
                    />
                    <span>静默模式（仅标记不弹窗）</span>
                  </label>
                  <label class="setting-row">
                    <input
                      type="checkbox"
                      v-model="validation.config.layer2.autoPopupOnIssue"
                    />
                    <span>发现问题自动弹窗提醒</span>
                  </label>
                </div>
              </div>
            </div>

            <!-- ===== Theme Settings ===== -->
            <div v-show="activeTab === 'theme'" class="settings-panel">
              <div class="panel-header">
                <h2>🎨 主题设置</h2>
                <p class="panel-desc">选择风格主题，调整字体大小</p>
              </div>

              <!-- Theme selection cards -->
              <h3 class="section-subtitle">风格主题</h3>
              <div class="theme-card-grid">
                <div
                  v-for="(theme, idx) in PRESET_THEMES"
                  :key="theme.name"
                  class="theme-card"
                  :class="{ active: ui.currentThemeIndex === idx }"
                  :style="{
                    background: theme.glass.card,
                    border:
                      ui.currentThemeIndex === idx
                        ? `1.5px solid ${theme.colors.primary}`
                        : `1px solid ${theme.colors.borderGlass}`,
                  }"
                  @click="ui.setTheme(idx)"
                >
                  <div class="theme-card-swatches">
                    <span
                      v-for="(swatch, si) in theme.swatches"
                      :key="si"
                      class="theme-swatch"
                      :style="{ background: swatch }"
                    />
                  </div>
                  <div class="theme-card-info">
                    <span class="theme-card-name">{{ theme.icon }} {{ theme.name }}</span>
                    <span class="theme-card-desc">{{ theme.desc }}</span>
                  </div>
                  <div
                    v-if="ui.currentThemeIndex === idx"
                    class="theme-card-check"
                    :style="{ color: theme.colors.primary }"
                  >✓</div>
                </div>
              </div>

              <!-- Font size -->
              <h3 class="section-subtitle" style="margin-top: 24px">字体大小</h3>
              <div class="settings-card">
                <div class="param-row">
                  <label>编辑器字体</label>
                  <div class="slider-group-wide">
                    <input
                      type="range" min="12" max="28" step="1"
                      :value="ui.fontSize.editor"
                      class="slider"
                      @input="ui.setEditorFontSize(Number(($event.target as HTMLInputElement).value))"
                    />
                    <span class="slider-val">{{ ui.fontSize.editor }}px</span>
                  </div>
                </div>
                <div class="param-row">
                  <label>界面字体</label>
                  <div class="slider-group-wide">
                    <input
                      type="range" min="10" max="22" step="1"
                      :value="ui.fontSize.ui"
                      class="slider"
                      @input="ui.setUIFontSize(Number(($event.target as HTMLInputElement).value))"
                    />
                    <span class="slider-val">{{ ui.fontSize.ui }}px</span>
                  </div>
                </div>
              </div>

              <!-- Custom colors -->
              <h3 class="section-subtitle" style="margin-top: 24px">自定义颜色</h3>
              <div class="settings-card">
                <div class="color-row">
                  <label>卡片边框颜色</label>
                  <div class="color-picker-group">
                    <input
                      type="color"
                      :value="ui.customColors.borderColor || ui.currentTheme.colors.borderGlass"
                      class="color-input"
                      @input="ui.setCustomBorderColor(($event.target as HTMLInputElement).value)"
                    />
                    <span class="color-val">
                      {{ ui.customColors.borderColor || '跟随主题' }}
                    </span>
                    <button
                      v-if="ui.customColors.borderColor"
                      class="color-reset-btn"
                      @click="ui.setCustomBorderColor(null)"
                      title="恢复默认"
                    >↺</button>
                  </div>
                </div>
                <div class="color-row">
                  <label>线条/分割线颜色</label>
                  <div class="color-picker-group">
                    <input
                      type="color"
                      :value="ui.customColors.lineColor || ui.currentTheme.colors.border"
                      class="color-input"
                      @input="ui.setCustomLineColor(($event.target as HTMLInputElement).value)"
                    />
                    <span class="color-val">
                      {{ ui.customColors.lineColor || '跟随主题' }}
                    </span>
                    <button
                      v-if="ui.customColors.lineColor"
                      class="color-reset-btn"
                      @click="ui.setCustomLineColor(null)"
                      title="恢复默认"
                    >↺</button>
                  </div>
                </div>
                <div class="color-row">
                  <label>编辑区字体颜色</label>
                  <div class="color-picker-group">
                    <input
                      type="color"
                      :value="ui.customColors.editorFontColor || ui.currentTheme.colors.text"
                      class="color-input"
                      @input="ui.setCustomEditorFontColor(($event.target as HTMLInputElement).value)"
                    />
                    <span class="color-val">
                      {{ ui.customColors.editorFontColor || '跟随主题' }}
                    </span>
                    <button
                      v-if="ui.customColors.editorFontColor"
                      class="color-reset-btn"
                      @click="ui.setCustomEditorFontColor(null)"
                      title="恢复默认"
                    >↺</button>
                  </div>
                </div>
                <div class="color-row">
                  <label>编辑区背景颜色</label>
                  <div class="color-picker-group">
                    <input
                      type="color"
                      :value="ui.customColors.editorBgColor || ui.currentTheme.colors.background"
                      class="color-input"
                      @input="ui.setCustomEditorBgColor(($event.target as HTMLInputElement).value)"
                    />
                    <span class="color-val">
                      {{ ui.customColors.editorBgColor || '跟随主题' }}
                    </span>
                    <button
                      v-if="ui.customColors.editorBgColor"
                      class="color-reset-btn"
                      @click="ui.setCustomEditorBgColor(null)"
                      title="恢复默认"
                    >↺</button>
                  </div>
                </div>
                <div class="color-row">
                  <label>光标颜色</label>
                  <div class="color-picker-group">
                    <input
                      type="color"
                      :value="ui.customColors.cursorColor || ui.currentTheme.colors.cursorColor"
                      class="color-input"
                      @input="ui.setCustomCursorColor(($event.target as HTMLInputElement).value)"
                    />
                    <span class="color-val">
                      {{ ui.customColors.cursorColor || '跟随主题' }}
                    </span>
                    <button
                      v-if="ui.customColors.cursorColor"
                      class="color-reset-btn"
                      @click="ui.setCustomCursorColor(null)"
                      title="恢复默认"
                    >↺</button>
                  </div>
                </div>
              </div>

              <!-- Preview -->
              <h3 class="section-subtitle" style="margin-top: 24px">效果预览</h3>
              <div
                class="preview-card"
                :style="{
                  fontFamily: ui.currentTheme.fonts.editor,
                  fontSize: `${ui.fontSize.editor}px`,
                  color: ui.currentTheme.colors.text,
                  background: ui.currentTheme.colors.surface,
                  borderColor: ui.customColors.borderColor || ui.currentTheme.colors.borderGlass,
                }"
              >
                <p class="preview-title">静夜思</p>
                <p class="preview-text">床前明月光，疑是地上霜。</p>
                <div
                  class="preview-divider"
                  :style="{
                    background: ui.customColors.lineColor || ui.currentTheme.colors.border,
                  }"
                />
                <p class="preview-text">举头望明月，低头思故乡。</p>
              </div>
            </div>

            <!-- ===== 管理提示词 ===== -->
            <div v-show="activeTab === 'writing-templates'" class="settings-panel">
              <div class="panel-header">
                <h2>📜 管理提示词</h2>
                <p class="panel-desc">设置两套写作模板的变量默认值，修改后自动保存。写作模式中将使用这些默认值。</p>
              </div>

              <!-- 黄金开篇模板 -->
              <div class="template-card"
                :style="{ background: ui.currentTheme.glass.card, border: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
                <div class="template-card-header">
                  <span class="template-card-title">🔥 黄金开篇模板</span>
                  <span class="template-card-badge">第一章使用</span>
                </div>
                <div class="template-card-body">
                  <div class="template-field">
                    <label class="template-label">灵感创意 <span class="field-hint">（可选）</span></label>
                    <p class="template-hint">写下你的故事灵感或想法，写作模式中可随时修改</p>
                    <textarea
                      v-model="ui.templateDefaults.goldenInspiration"
                      rows="3"
                      class="template-textarea"
                      :style="{ color: ui.currentTheme.colors.text }"
                      placeholder="例如：主角是一个被家族抛弃的废柴，意外获得远古传承..."
                    />
                  </div>
                  <div class="template-field">
                    <label class="template-label">小说类型 <span class="required-star">*</span></label>
                    <p class="template-hint">如：末世、玄幻、都市、修仙等（写作模式中必填）</p>
                    <input
                      v-model="ui.templateDefaults.goldenNovelType"
                      placeholder="例如：末世"
                      class="template-input"
                      :style="{ color: ui.currentTheme.colors.text }"
                    />
                  </div>
                  <div class="template-field">
                    <label class="template-label">写作风格</label>
                    <textarea
                      v-model="ui.templateDefaults.goldenWritingStyle"
                      rows="4"
                      class="template-textarea"
                      :style="{ color: ui.currentTheme.colors.text }"
                    />
                  </div>
                  <div class="template-field">
                    <label class="template-label">章节标题 + 字数约束</label>
                    <textarea
                      v-model="ui.templateDefaults.goldenTitleWord"
                      rows="3"
                      class="template-textarea"
                      :style="{ color: ui.currentTheme.colors.text }"
                    />
                  </div>
                </div>
              </div>

              <!-- 正文写作模板 -->
              <div class="template-card" style="margin-top: 16px;"
                :style="{ background: ui.currentTheme.glass.card, border: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
                <div class="template-card-header">
                  <span class="template-card-title">📖 正文写作模板</span>
                  <span class="template-card-badge">第二章起使用</span>
                </div>
                <div class="template-card-body">
                  <div class="template-field">
                    <label class="template-label">写作风格</label>
                    <textarea
                      v-model="ui.templateDefaults.bodyWritingStyle"
                      rows="4"
                      class="template-textarea"
                      :style="{ color: ui.currentTheme.colors.text }"
                    />
                  </div>
                  <div class="template-field">
                    <label class="template-label">章节标题 + 字数约束</label>
                    <textarea
                      v-model="ui.templateDefaults.bodyTitleWord"
                      rows="3"
                      class="template-textarea"
                      :style="{ color: ui.currentTheme.colors.text }"
                    />
                  </div>
                </div>
              </div>

              <p class="template-footnote">💡 提示词模板中的标点符号规则和记忆链逻辑为固定内容，不可修改。</p>
            </div>

            <!-- ===== System Prompts ===== -->
            <div v-show="activeTab === 'system-prompts'" class="settings-panel">
              <div class="panel-header">
                <h2>🤖 系统提示词</h2>
                <p class="panel-desc">管理 AI 角色与行为设定</p>
              </div>

              <button class="add-prompt-btn" @click="openNewPrompt('system')">
                + 新建系统提示词
              </button>

              <div v-if="systemPrompts.length === 0" class="settings-empty">
                暂无系统提示词
              </div>
              <div v-else class="prompt-card-grid">
                <div
                  v-for="prompt in systemPrompts"
                  :key="prompt.id"
                  class="prompt-card"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >
                  <div class="prompt-card-header">
                    <span class="prompt-card-name">{{ prompt.name }}</span>
                    <span class="prompt-card-type">系统</span>
                  </div>
                  <p class="prompt-card-preview">{{ prompt.content }}</p>
                  <div class="prompt-card-actions">
                    <button
                      class="prompt-action-btn"
                      @click="openEditPrompt(prompt)"
                    >
                      编辑
                    </button>
                    <button
                      class="prompt-action-btn danger"
                      @click="confirmDeletePrompt(prompt)"
                    >
                      删除
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- ===== User Prompts ===== -->
            <div v-show="activeTab === 'user-prompts'" class="settings-panel">
              <div class="panel-header">
                <h2>📝 用户提示词</h2>
                <p class="panel-desc">管理各种写作任务的提示模板</p>
              </div>

              <button class="add-prompt-btn" @click="openNewPrompt('user')">
                + 新建用户提示词
              </button>

              <div v-if="userPrompts.length === 0" class="settings-empty">
                暂无用户提示词
              </div>
              <div v-else class="prompt-card-grid">
                <div
                  v-for="prompt in userPrompts"
                  :key="prompt.id"
                  class="prompt-card"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >
                  <div class="prompt-card-header">
                    <span class="prompt-card-name">{{ prompt.name }}</span>
                    <span class="prompt-card-type user-type">{{
                      getCategoryLabel(prompt.category)
                    }}</span>
                  </div>
                  <p class="prompt-card-preview">{{ prompt.content }}</p>
                  <div class="prompt-card-actions">
                    <button
                      class="prompt-action-btn"
                      @click="openEditPrompt(prompt)"
                    >
                      编辑
                    </button>
                    <button
                      class="prompt-action-btn danger"
                      @click="confirmDeletePrompt(prompt)"
                    >
                      删除
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <!-- ===== Data Management ===== -->
            <div v-show="activeTab === 'data'" class="settings-panel">
              <DataManagement />
            </div>
          </div>
        </div>

        <!-- Prompt Editor Modal -->
        <Transition name="modal">
          <div
            v-if="showPromptEditor"
            class="modal-overlay"
            @click.self="showPromptEditor = false"
          >
            <div
              class="modal-content"
              :style="{
                background: ui.currentTheme.glass.modal,
                backdropFilter: ui.currentTheme.glass.blurHeavy,
                border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                color: ui.currentTheme.colors.text,
                fontFamily: ui.currentTheme.fonts.ui,
              }"
            >
              <h3>
                {{
                  editingPrompt ? "编辑提示词" : "新建提示词"
                }}
              </h3>

              <div class="form-group">
                <label>名称</label>
                <input
                  v-model="promptForm.name"
                  placeholder="提示词名称"
                  :style="{ color: ui.currentTheme.colors.text }"
                />
              </div>

              <div class="form-group" v-if="promptForm.type === 'user'">
                <label>分类</label>
                <select v-model="promptForm.category" class="select-input">
                  <option
                    v-for="cat in PROMPT_CATEGORIES"
                    :key="cat.value"
                    :value="cat.value"
                  >
                    {{ cat.label }}
                  </option>
                </select>
              </div>

              <div class="form-group">
                <label>内容</label>
                <textarea
                  v-model="promptForm.content"
                  placeholder="输入提示词内容..."
                  rows="6"
                  :style="{ color: ui.currentTheme.colors.text }"
                />
              </div>

              <div class="modal-actions">
                <button
                  class="modal-btn secondary"
                  @click="showPromptEditor = false"
                >
                  取消
                </button>
                <button
                  class="modal-btn primary"
                  :disabled="!promptForm.name.trim() || !promptForm.content.trim()"
                  @click="savePrompt()"
                >
                  {{ editingPrompt ? "保存" : "创建" }}
                </button>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>

  <ConfirmDialog
    :visible="deletePromptTarget !== null"
    title="删除提示词"
    :message="deletePromptTarget ? `确定删除提示词「${deletePromptTarget.name}」？此操作不可撤销。` : ''"
    confirmText="确认删除"
    cancelText="取消"
    :danger="true"
    @confirm="doDeletePrompt"
    @cancel="deletePromptTarget = null"
  />
</template>

<style scoped>
/* === Full-screen layout === */
.settings-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.settings-topbar {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}

.back-btn {
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.15s;
}

.back-btn:hover {
  background: rgba(255, 255, 255, 0.06);
}

.back-btn-spacer {
  width: 60px;
}

.settings-topbar-title {
  font-size: 15px;
  font-weight: 600;
}

/* === Sidebar + Content layout === */
.settings-layout {
  flex: 1;
  display: flex;
  overflow: hidden;
  min-height: 0;
}

/* === Sidebar with menu cards === */
.settings-sidenav {
  width: 200px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 20px 12px;
  gap: 16px;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  overflow-y: auto;
}

.sidenav-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sidenav-section-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.35;
  padding: 0 6px;
  margin-bottom: 2px;
}

.menu-card-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  color: inherit;
  text-align: left;
  transition: all 0.15s ease;
  width: 100%;
}

.menu-card-btn:hover {
  transform: translateX(2px);
  border-color: rgba(196, 92, 72, 0.2) !important;
}

.menu-card-btn.active {
  box-shadow: 0 2px 8px rgba(196, 92, 72, 0.08);
}

.menu-card-icon {
  font-size: 20px;
  width: 28px;
  text-align: center;
  flex-shrink: 0;
}

.menu-card-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.menu-card-title {
  font-weight: 600;
  font-size: 13px;
}

.menu-card-desc {
  font-size: 11px;
  opacity: 0.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* === Content area === */
.settings-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px 28px;
  min-height: 0;
}

.settings-panel {
  max-width: 640px;
}

.panel-header {
  margin-bottom: 16px;
}

.panel-header h2 {
  margin: 0 0 4px;
  font-size: 17px;
  font-weight: 600;
}

.panel-desc {
  margin: 0;
  font-size: 13px;
  opacity: 0.5;
}

/* === Settings card === */
.settings-card {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 20px;
}

.settings-empty {
  font-size: 13px;
  opacity: 0.6;
  padding: 24px;
  text-align: center;
  border: 1px dashed rgba(255, 255, 255, 0.08);
  border-radius: 8px;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  font-size: 13px;
  cursor: pointer;
}

.setting-row.indent {
  padding-left: 24px;
}

.setting-subgroup {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.subgroup-title {
  font-size: 12px;
  font-weight: 600;
  opacity: 0.55;
  margin: 8px 0 4px;
}

.slider-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  max-width: 200px;
}

.slider {
  flex: 1;
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 2px;
  background: var(--border, rgba(255, 255, 255, 0.1));
  outline: none;
}

.slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--primary, rgba(196, 92, 72, 0.7));
  cursor: pointer;
}

.slider-val {
  font-size: 12px;
  min-width: 36px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}

.select-input {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  color: inherit;
  font-size: 13px;
  font-family: inherit;
  outline: none;
  cursor: pointer;
}

.select-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

/* === Prompt cards === */
.add-prompt-btn {
  width: 100%;
  padding: 10px;
  border-radius: 10px;
  border: 1px dashed rgba(255, 255, 255, 0.15);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  margin-bottom: 12px;
  transition: all 0.2s;
}

.add-prompt-btn:hover {
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(196, 92, 72, 0.3);
}

.prompt-card-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.prompt-card {
  border-radius: 12px;
  padding: 14px 16px;
  transition: all 0.15s;
}

.prompt-card:hover {
  border-color: rgba(196, 92, 72, 0.2) !important;
}

.prompt-card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.prompt-card-name {
  font-weight: 600;
  font-size: 14px;
}

.prompt-card-type {
  font-size: 10px;
  padding: 1px 8px;
  border-radius: 4px;
  background: rgba(74, 155, 127, 0.15);
  color: #4a9b7f;
  font-weight: 600;
}

.prompt-card-type.user-type {
  background: rgba(74, 130, 200, 0.15);
  color: #4a82c8;
}

.prompt-card-preview {
  font-size: 12px;
  opacity: 0.6;
  line-height: 1.5;
  margin: 0 0 8px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.prompt-card-actions {
  display: flex;
  gap: 8px;
}

.prompt-action-btn {
  padding: 3px 10px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  transition: all 0.15s;
}

.prompt-action-btn:hover {
  background: rgba(255, 255, 255, 0.06);
}

.prompt-action-btn.danger:hover {
  background: rgba(196, 92, 72, 0.12);
  border-color: rgba(196, 92, 72, 0.2);
}

/* === Modal === */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 2100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
}

.modal-content {
  width: 480px;
  max-height: 80vh;
  padding: 24px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
}

.modal-content h3 {
  margin: 0;
  font-size: 18px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-group label {
  font-size: 12px;
  opacity: 0.7;
}

.form-group input,
.form-group textarea {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 14px;
  font-family: inherit;
  resize: vertical;
}

.form-group input:focus,
.form-group textarea:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}

.modal-btn {
  padding: 8px 16px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.2s;
}

.modal-btn.secondary {
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
}

.modal-btn.secondary:hover {
  background: rgba(255, 255, 255, 0.1);
}

.modal-btn.primary {
  background: rgba(196, 92, 72, 0.25);
  color: inherit;
}

.modal-btn.primary:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.4);
}

.modal-btn.primary:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* === Transitions === */
.settings-fade-enter-active,
.settings-fade-leave-active {
  transition: opacity 0.18s ease;
}

.settings-fade-enter-from,
.settings-fade-leave-to {
  opacity: 0;
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

/* === Theme Settings === */
.section-subtitle {
  font-size: 13px;
  font-weight: 600;
  margin: 0 0 10px;
  opacity: 0.7;
}

.theme-card-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.theme-card {
  border-radius: 12px;
  padding: 14px;
  cursor: pointer;
  transition: all 0.15s ease;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.theme-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
}

.theme-card.active {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
}

.theme-card-swatches {
  display: flex;
  gap: 6px;
}

.theme-swatch {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.theme-card-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.theme-card-name {
  font-size: 13px;
  font-weight: 600;
}

.theme-card-desc {
  font-size: 11px;
  opacity: 0.45;
}

.theme-card-check {
  position: absolute;
  top: 8px;
  right: 10px;
  font-size: 16px;
  font-weight: 700;
}

.param-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0;
  gap: 16px;
}

.param-row label {
  font-size: 13px;
  opacity: 0.7;
  flex-shrink: 0;
  min-width: 80px;
}

.slider-group-wide {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  max-width: 260px;
}

.preview-card {
  border-radius: 12px;
  padding: 20px 24px;
  line-height: 1.8;
  min-height: 100px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  border: 1.5px solid;
}

.preview-divider {
  height: 1px;
  margin: 10px 0;
  opacity: 0.4;
}

.preview-title {
  font-size: 1.2em;
  font-weight: 700;
  margin: 0 0 8px;
}

.preview-text {
  margin: 0;
  opacity: 0.85;
}

/* === Custom Color Pickers === */
.color-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0;
  gap: 16px;
}

.color-row label {
  font-size: 13px;
  opacity: 0.7;
  flex-shrink: 0;
  min-width: 100px;
}

.color-picker-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
}

.color-input {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  padding: 2px;
  cursor: pointer;
  background: transparent;
  flex-shrink: 0;
}

.color-input::-webkit-color-swatch-wrapper {
  padding: 0;
}

.color-input::-webkit-color-swatch {
  border: none;
  border-radius: 4px;
}

.color-val {
  font-size: 11px;
  opacity: 0.5;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.color-reset-btn {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
  flex-shrink: 0;
}

.color-reset-btn:hover {
  background: rgba(255, 255, 255, 0.08);
}

/* === 管理提示词样式 === */
.template-card {
  border-radius: 14px;
  overflow: hidden;
}

.template-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  background: rgba(0, 0, 0, 0.15);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.template-card-title {
  font-size: 15px;
  font-weight: 600;
}

.template-card-badge {
  font-size: 10px;
  padding: 2px 10px;
  border-radius: 20px;
  background: rgba(196, 92, 72, 0.15);
  color: rgba(196, 92, 72, 0.8);
  font-weight: 600;
}

.template-card-body {
  padding: 16px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.template-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.template-label {
  font-size: 12px;
  font-weight: 600;
  opacity: 0.7;
}

.required-star {
  color: rgba(196, 92, 72, 0.8);
}

.field-hint {
  font-size: 11px;
  opacity: 0.5;
  font-weight: 400;
}

.template-hint {
  font-size: 11px;
  opacity: 0.4;
  margin: 0;
}

.template-input {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  transition: border-color 0.15s;
}

.template-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.template-textarea {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
  line-height: 1.5;
  transition: border-color 0.15s;
}

.template-textarea:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.template-footnote {
  margin-top: 12px;
  font-size: 12px;
  opacity: 0.45;
  line-height: 1.5;
}

</style>
