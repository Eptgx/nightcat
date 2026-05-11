<script setup lang="ts">
import { ref, watch, nextTick, onMounted, computed } from "vue";
import { useUIStore } from "../../stores/ui";
import { useChatStore } from "../../stores/chat";
import { useAIWritingStore } from "../../stores/aiWriting";
import { useEditorStore } from "../../stores/editor";
import { useModelRouter } from "../../stores/modelRouter";
import { TASK_DEFINITIONS } from "../../types/model";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import {
  buildGoldenOpeningPrompt,
  buildBodyWritingPrompt,
  getMemoryPrefix,
} from "../../api/ai/writing-templates";

const ui = useUIStore();
const chat = useChatStore();
const aiWriting = useAIWritingStore();
const editorStore = useEditorStore();

const panelMode = ref<"chat" | "writing">("chat");
const chatInput = ref("");
const messagesContainer = ref<HTMLElement | null>(null);
const showSettings = ref(false);
const showFullscreenInput = ref(false);
const fullscreenInputContent = ref("");
const chatTextareaRef = ref<HTMLTextAreaElement | null>(null);

// ─── 创作模式状态 ──────────────────────────────────
const chapterNumber = computed(() => editorStore.currentChapter?.number ?? 1);
const isFirstChapter = computed(() => chapterNumber.value === 1);

// 变量输入框（从 ui store 读取默认值，允许当前会话修改）
const localNovelType = ref(ui.templateDefaults.goldenNovelType);
const localInspiration = ref(ui.templateDefaults.goldenInspiration);
const localWritingStyle = ref(ui.templateDefaults.goldenWritingStyle);
const localTitleWord = ref(ui.templateDefaults.goldenTitleWord);
const localBodyWritingStyle = ref(ui.templateDefaults.bodyWritingStyle);
const localBodyTitleWord = ref(ui.templateDefaults.bodyTitleWord);

// 当前章节记忆前缀预览
const memoryPrefixPreview = computed(() => {
  if (isFirstChapter.value) return "";
  return getMemoryPrefix(chapterNumber.value);
});

// 创作按钮是否可用（第一章需要填写小说类型）
const canCreate = computed(() => {
  if (isFirstChapter.value) {
    return localNovelType.value.trim().length > 0;
  }
  return true;
});

// 会话管理
const showSessionList = ref(false);
const batchMode = ref(false);
const selectedSessionIds = ref<Set<string>>(new Set());
const showBatchDeleteConfirm = ref(false);
const batchDeleteCount = ref(0);

function toggleSessionList() {
  showSessionList.value = !showSessionList.value;
  batchMode.value = false;
  selectedSessionIds.value = new Set();
}

function toggleBatchMode() {
  batchMode.value = !batchMode.value;
  selectedSessionIds.value = new Set();
}

function toggleSelectSession(id: string) {
  const s = selectedSessionIds.value;
  if (s.has(id)) s.delete(id);
  else s.add(id);
}

function selectAllSessions() {
  selectedSessionIds.value = new Set(chat.sessions.map((s) => s.id));
}

function deselectAllSessions() {
  selectedSessionIds.value = new Set();
}

function doBatchDelete() {
  if (selectedSessionIds.value.size === 0) return;
  batchDeleteCount.value = selectedSessionIds.value.size;
  showBatchDeleteConfirm.value = true;
}

function confirmBatchDelete() {
  chat.deleteSessions(Array.from(selectedSessionIds.value));
  batchMode.value = false;
  selectedSessionIds.value = new Set();
  showBatchDeleteConfirm.value = false;
}
const router = useModelRouter();
const editingTask = ref<import("../../types/model").TaskType | null>(null);
const settingsTab = ref("model");
const availableModelOptions = computed(() => chat.availableModels);

const tabs = [
  { id: "model", label: "\u{1F916} 模型" },
  { id: "params", label: "\u{1F39B}️ 参数" },
  { id: "prompt", label: "\u{1F4DD} 提示词" },
  { id: "routing", label: "\u{1F517} 路由" },
  { id: "usage", label: "\u{1F4CA} 统计" },
  { id: "context", label: "\u{1F9E0} 上下文" },
];

onMounted(() => {
  if (chat.availableModels.length > 0 && !chat.selectedProviderId) {
    chat.selectFirstAvailable();
  }
});

// Auto-scroll to bottom on new messages
watch(
  () => chat.messages.length,
  async () => {
    await nextTick();
    scrollToBottom();
  }
);

watch(
  () => chat.streamingContent,
  async () => {
    await nextTick();
    scrollToBottom();
  }
);

function scrollToBottom() {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight;
  }
}

function sendMessage() {
  if (!chatInput.value.trim() || chat.isStreaming) return;
  const text = chatInput.value;
  chatInput.value = "";
  chat.send(text);
  nextTick(autoResizeTextarea);
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

function autoResizeTextarea() {
  const el = chatTextareaRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

function openFullscreenInput() {
  fullscreenInputContent.value = chatInput.value;
  showFullscreenInput.value = true;
  nextTick(() => {
    const el = document.querySelector('.fullscreen-textarea') as HTMLTextAreaElement;
    el?.focus();
  });
}

function closeFullscreenInput() {
  showFullscreenInput.value = false;
  fullscreenInputContent.value = "";
}

function confirmFullscreenInput() {
  chatInput.value = fullscreenInputContent.value;
  showFullscreenInput.value = false;
  fullscreenInputContent.value = "";
  nextTick(() => {
    chatTextareaRef.value?.focus();
    autoResizeTextarea();
  });
}

function handleFullscreenKeydown(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    confirmFullscreenInput();
  }
}

function selectModel(providerId: string, modelId: string) {
  chat.selectModel(providerId, modelId);
}

function getBindingLabel(taskType: import("../../types/model").TaskType): string {
  const b = router.getBinding(taskType);
  if (!b || (!b.primaryProviderId && !b.primaryModelId)) return "未绑定";
  const model = chat.availableModels.find(
    (m) => m.providerId === b.primaryProviderId && m.modelId === b.primaryModelId
  );
  return model ? `${model.providerName} · ${model.modelName}` : "未绑定";
}

function selectTaskModel(taskType: import("../../types/model").TaskType, providerId: string, modelId: string) {
  router.updateBinding(taskType, {
    primaryProviderId: providerId,
    primaryModelId: modelId,
  });
  editingTask.value = null;
}

function openSettings() {
  showSettings.value = true;
  ui.openAISettings();
}

function closeSettings() {
  showSettings.value = false;
  ui.closeAISettings();
}

/** 创作：根据当前章节组装完整提示词并发送 */
async function handleCreate() {
  if (aiWriting.sidebarIsStreaming) return;
  if (isFirstChapter.value && !localNovelType.value.trim()) return;

  const writingStyle = isFirstChapter.value
    ? localWritingStyle.value.trim()
    : localBodyWritingStyle.value.trim();

  let fullPrompt: string;
  if (isFirstChapter.value) {
    fullPrompt = buildGoldenOpeningPrompt({
      novelType: localNovelType.value.trim(),
      inspiration: localInspiration.value.trim(),
      writingStyle,
      titleWord: localTitleWord.value.trim(),
    });
  } else {
    fullPrompt = buildBodyWritingPrompt(chapterNumber.value, {
      writingStyle,
      titleWord: localBodyTitleWord.value.trim(),
    });
  }

  await aiWriting.sidebarCreate(fullPrompt, writingStyle);
}

function insertWritingResult() {
  const editor = (window as any).__editor;
  aiWriting.sidebarInsertContent(editor);
}

function clearWritingResult() {
  aiWriting.sidebarClear();
}

// ─── 工作区沙盒 ──────────────────────────────────
async function selectWorkspaceFolder() {
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({ directory: true, multiple: false, title: "选择工作区文件夹" });
    if (selected) {
      ui.setWorkspacePath(selected as string);
    }
  } catch {
    // 浏览器模式不支持
  }
}

async function openWorkspaceFolder() {
  if (!ui.workspacePath) return;
  try {
    const { openPath } = await import("@tauri-apps/plugin-opener");
    openPath(ui.workspacePath);
  } catch {
    // 浏览器模式不支持
  }
}

/** 选择参考文件（从工作区选取） */
async function selectReferenceFiles() {
  if (!ui.workspacePath) return;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      directory: false,
      multiple: true,
      title: "选择参考文件",
      defaultPath: ui.workspacePath,
      filters: [{ name: "文本文件", extensions: ["txt", "md", "json", "js", "ts", "vue", "yaml", "yml", "toml", "css", "html"] }],
    });
    if (selected) {
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const fp of paths) {
        const name = fp.replace(/\\/g, "/").split("/").pop() || fp;
        await aiWriting.addSidebarReferenceFile(fp, name);
      }
    }
  } catch {
    // 浏览器模式不支持
  }
}

const currentChapterInfo = computed(() => {
  const ch = editorStore.currentChapter;
  if (!ch) return "";
  const vol = editorStore.volumes.find(v => v.id === ch.volumeId);
  const volLabel = vol ? `第${vol.number}卷 · ` : "";
  return `${volLabel}第${ch.number}章 · ${ch.title || '无标题'}`;
});

// Simple markdown to HTML renderer
function renderMarkdown(text: string): string {
  if (!text) return "";
  let html = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/```(\w*)\n?([\s\S]*?)```/g, '<pre><code>$2</code></pre>')
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/^### (.+)$/gm, "<h4>$1</h4>")
    .replace(/^## (.+)$/gm, "<h3>$1</h3>")
    .replace(/^# (.+)$/gm, "<h2>$1</h2>")
    .replace(/^---$/gm, "<hr>")
    .replace(/^> (.+)$/gm, "<blockquote>$1</blockquote>")
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br>");
  return `<p>${html}</p>`;
}
</script>

<template>
  <aside
    v-bind="$attrs"
    v-show="!ui.aiPanelCollapsed"
    class="ai-panel"
    :style="{
      background: ui.currentTheme.glass.panel,
      backdropFilter: ui.currentTheme.glass.blur,
      borderLeft: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      color: ui.currentTheme.colors.text,
      fontFamily: ui.currentTheme.fonts.ui,
    }"
  >
    <div class="ai-panel-header" :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }">
      <div class="header-left">
        <div class="mode-tabs">
          <button
            class="mode-tab"
            :class="{ active: panelMode === 'chat' }"
            @click="panelMode = 'chat'"
          >💬 对话</button>
          <button
            class="mode-tab"
            :class="{ active: panelMode === 'writing' }"
            @click="panelMode = 'writing'"
          >✍️ 写作</button>
        </div>
        <button class="gear-btn" title="AI 设置" @click="openSettings">⚙️</button>
        <button class="gear-btn" :title="ui.workspacePath ? '工作区：' + ui.workspacePath : '选择工作区文件夹'" @click="ui.toggleWorkspaceDrawer()">📁</button>
      </div>
      <div class="header-right">
        <button
          v-if="panelMode === 'chat'"
          class="header-btn" title="新建对话" @click="chat.createSession()"
        >✏️</button>
        <button
          v-if="panelMode === 'chat'"
          class="header-btn"
          :class="{ active: showSessionList }"
          title="对话列表"
          @click="toggleSessionList()"
        >📋</button>
        <button
          v-if="panelMode === 'chat'"
          class="header-btn" title="清空当前对话" @click="chat.clearConversation()"
        >🗑️</button>
        <button
          v-if="panelMode === 'writing' && aiWriting.sidebarStreamingContent"
          class="header-btn" title="清空结果" @click="clearWritingResult()"
        >🗑️</button>
        <button class="close-btn" @click="ui.toggleAIPanel()">✕</button>
      </div>
    </div>

    <!-- 工作区沙盒抽屉 -->
    <div v-show="ui.showWorkspaceDrawer" class="workspace-drawer" :style="{
      borderBottom: `1px solid ${ui.currentTheme.colors.border}`,
      background: ui.currentTheme.glass.card,
    }">
      <div class="workspace-drawer-content">
        <template v-if="ui.workspacePath">
          <div class="workspace-path" :title="ui.workspacePath">
            <span class="workspace-path-text">{{ ui.workspacePath }}</span>
          </div>
          <div class="workspace-actions">
            <button class="workspace-btn" @click="openWorkspaceFolder()" title="在文件管理器中打开">📂 打开</button>
            <button class="workspace-btn" @click="selectWorkspaceFolder()" title="更换文件夹">🔄 更换</button>
            <button class="workspace-btn workspace-btn-danger" @click="ui.clearWorkspace()" title="断开工作区">⛔ 断开</button>
          </div>
        </template>
        <template v-else>
          <div class="workspace-empty">
            <p>未选择工作区</p>
            <p class="workspace-hint">选择一个本地文件夹作为 AI 的工作区，AI 可读取和修改其中的文件</p>
            <button class="workspace-btn workspace-btn-primary" @click="selectWorkspaceFolder()">📁 选择文件夹</button>
          </div>
        </template>
      </div>
    </div>

    <!-- 会话列表面板 -->
    <div v-if="panelMode === 'chat' && showSessionList" class="session-panel" :style="{
      borderBottom: `1px solid ${ui.currentTheme.colors.border}`,
    }">
      <div class="session-toolbar">
        <span class="session-count">共 {{ chat.sessions.length }} 个对话</span>
        <div class="session-actions">
          <button
            v-if="!batchMode"
            class="session-action-btn" title="批量删除" @click="toggleBatchMode()"
          >☑️ 批量</button>
          <template v-else>
            <button class="session-action-btn" @click="selectAllSessions()">全选</button>
            <button class="session-action-btn" @click="deselectAllSessions()">取消</button>
            <button
              class="session-action-btn danger"
              :disabled="selectedSessionIds.size === 0"
              @click="doBatchDelete()"
            >🗑️ 删除({{ selectedSessionIds.size }})</button>
            <button class="session-action-btn" @click="toggleBatchMode()">完成</button>
          </template>
        </div>
      </div>
      <div class="session-list">
        <div
          v-for="s in chat.sessions"
          :key="s.id"
          class="session-item"
          :class="{
            active: s.id === chat.currentSessionId,
            selected: selectedSessionIds.has(s.id),
          }"
          @click="batchMode ? toggleSelectSession(s.id) : chat.switchSession(s.id)"
        >
          <div v-if="batchMode" class="session-check">
            <div class="check-box" :class="{ checked: selectedSessionIds.has(s.id) }">
              {{ selectedSessionIds.has(s.id) ? '✓' : '' }}
            </div>
          </div>
          <div class="session-info">
            <span class="session-name">{{ s.name }}</span>
            <span class="session-meta">{{ s.messages.length }} 条消息 · {{ new Date(s.updatedAt).toLocaleString('zh-CN') }}</span>
          </div>
          <button
            v-if="!batchMode && chat.sessions.length > 1"
            class="session-del-btn"
            title="删除此对话"
            @click.stop="chat.deleteSession(s.id)"
          >✕</button>
        </div>
      </div>
    </div>

    <div v-if="panelMode === 'chat'" class="ai-panel-body" ref="messagesContainer">
      <div class="chat-messages">

        <!-- ─── 工具执行进度面板 ─── -->
        <div
          v-if="chat.showToolProgress && chat.toolSteps.length > 0"
          class="tool-progress-panel"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <div class="tool-progress-title">🤖 AI 正在分析…</div>
          <div class="tool-progress-steps">
            <div
              v-for="step in chat.toolSteps"
              :key="step.id"
              class="tool-progress-step"
              :class="'status-' + step.status"
            >
              <span class="step-icon">
                <span v-if="step.status === 'running'" class="step-spinner">⟳</span>
                <span v-else-if="step.status === 'success'" class="step-ok">✅</span>
                <span v-else-if="step.status === 'error'" class="step-err">⚠️</span>
                <span v-else class="step-pending">○</span>
              </span>
              <span class="step-label">{{ step.label }}</span>
              <span v-if="step.detail" class="step-detail">{{ step.detail }}</span>
            </div>
          </div>
        </div>

        <div
          v-for="msg in chat.messages"
          :key="msg.id"
          class="chat-message"
          :class="msg.role"
        >
          <div
            class="message-bubble"
            :style="{
              background: msg.role === 'user'
                ? 'rgba(196, 92, 72, 0.15)'
                : ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div
              v-if="msg.role === 'assistant'"
              class="markdown-body"
              v-html="renderMarkdown(msg.content)"
            />
            <template v-else>{{ msg.content }}</template>
            <div
              v-if="msg.id === chat.messages[chat.messages.length - 1]?.id && chat.isStreaming"
              class="streaming-cursor"
            >▍</div>
          </div>
        </div>

        <div v-if="chat.error" class="error-banner" :style="{
          background: 'rgba(196, 92, 72, 0.12)',
          border: `1px solid rgba(196, 92, 72, 0.25)`,
        }">
          ❌ {{ chat.error }}
        </div>
        <div v-if="chat.toolStatus" class="tool-status-bar">
          {{ chat.toolStatus }}
        </div>
      </div>
    </div>

    <!-- Writing mode body -->
    <div v-if="panelMode === 'writing'" class="ai-panel-body writing-body">
      <div
        class="writing-chapter-bar"
        :style="{ background: ui.currentTheme.glass.card, border: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
      >
        <span class="writing-chapter-label">✍️ 写作模式 · {{ isFirstChapter ? '黄金开篇' : '正文创作' }}</span>
        <span class="writing-chapter-info">{{ currentChapterInfo || '当前无章节' }}</span>
      </div>

      <!-- 参考文件 -->
      <div class="ref-files-section">
        <div class="ref-files-header">
          <span class="ref-files-label">📎 参考文件</span>
          <button
            v-if="ui.workspacePath"
            class="ref-files-add-btn"
            :style="{ border: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
            :disabled="aiWriting.sidebarIsStreaming"
            @click="selectReferenceFiles"
          >+ 选择文件</button>
          <span v-else class="ref-files-hint">请先设置工作区路径</span>
        </div>
        <div v-if="aiWriting.sidebarReferenceFiles.length === 0" class="ref-files-empty">
          未选择参考文件，AI 将仅根据提示词模板生成内容
        </div>
        <div
          v-for="(file, idx) in aiWriting.sidebarReferenceFiles"
          :key="idx"
          class="ref-file-item"
          :style="{ border: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
        >
          <span class="ref-file-name">{{ file.name }}</span>
          <button
            class="ref-file-remove"
            :disabled="aiWriting.sidebarIsStreaming"
            @click="aiWriting.removeSidebarReferenceFile(idx)"
          >✕</button>
        </div>
      </div>

      <!-- 第一章：黄金开篇变量输入 -->
      <template v-if="isFirstChapter">
        <div class="template-field-group">
          <label class="template-field-label">小说类型 <span class="required-star">*</span></label>
          <input
            v-model="localNovelType"
            class="writing-field-input"
            placeholder="例如：末世、玄幻、都市、修仙等"
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
        <div class="template-field-group">
          <label class="template-field-label">写作风格</label>
          <textarea
            v-model="localWritingStyle"
            class="writing-field-textarea"
            rows="3"
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
        <div class="template-field-group">
          <label class="template-field-label">章节标题 + 字数约束</label>
          <textarea
            v-model="localTitleWord"
            class="writing-field-textarea"
            rows="2"
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
        <div class="template-field-group">
          <label class="template-field-label">灵感创意 <span class="field-hint">（可选，写下你的故事想法）</span></label>
          <textarea
            v-model="localInspiration"
            class="writing-field-textarea"
            rows="3"
            placeholder="例如：主角是一个被家族抛弃的废柴，意外获得远古传承..."
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
      </template>

      <!-- 第二章起：正文写作变量输入 -->
      <template v-else>
        <!-- 记忆前缀预览 -->
        <div
          class="memory-preview-box"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <span class="memory-preview-label">📌 当前章节记忆前缀预览</span>
          <p class="memory-preview-text">{{ memoryPrefixPreview }}</p>
        </div>
        <div class="template-field-group">
          <label class="template-field-label">写作风格</label>
          <textarea
            v-model="localBodyWritingStyle"
            class="writing-field-textarea"
            rows="3"
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
        <div class="template-field-group">
          <label class="template-field-label">章节标题 + 字数约束</label>
          <textarea
            v-model="localBodyTitleWord"
            class="writing-field-textarea"
            rows="2"
            :style="{ color: ui.currentTheme.colors.text, borderColor: ui.currentTheme.colors.borderGlass }"
            :disabled="aiWriting.sidebarIsStreaming"
          />
        </div>
      </template>

      <!-- 创作按钮 -->
      <div class="writing-actions">
        <button
          v-if="!aiWriting.sidebarIsStreaming"
          class="writing-action-btn create-btn"
          :style="{
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            background: canCreate ? 'rgba(196,92,72,0.2)' : 'rgba(196,92,72,0.08)',
          }"
          @click="handleCreate"
          :disabled="!canCreate || aiWriting.sidebarIsStreaming"
        >✍️ 创作</button>
        <button
          v-else
          class="writing-action-btn stop-btn"
          :style="{
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
          @click="aiWriting.sidebarStop()"
        >⏹ 停止</button>
      </div>

      <div v-if="aiWriting.sidebarToolStatus" class="tool-status-bar">
        {{ aiWriting.sidebarToolStatus }}
      </div>

      <!-- 生成结果 -->
      <div v-if="aiWriting.sidebarIsStreaming" class="writing-result">
        <div class="section-label">─── 生成结果 ───</div>
        <div v-if="aiWriting.sidebarStreamingContent" class="writing-preview" v-html="renderMarkdown(aiWriting.sidebarStreamingContent)" />
        <div v-else class="writing-loading">
          <span class="loading-dot"></span>
          <span>正在生成中...</span>
        </div>
        <div v-if="aiWriting.sidebarStreamingContent" class="streaming-cursor">▍</div>
      </div>
      <div v-if="aiWriting.sidebarStreamingContent && !aiWriting.sidebarIsStreaming" class="writing-result">
        <div class="section-label">─── 生成结果 ───</div>
        <div class="writing-preview" v-html="renderMarkdown(aiWriting.sidebarStreamingContent)" />
        <div class="writing-result-actions">
          <button class="writing-result-btn insert-btn" @click="insertWritingResult()">📋 插入正文</button>
          <button class="writing-result-btn clear-btn" @click="clearWritingResult()">🗑️ 清空</button>
        </div>
      </div>
      <div v-if="aiWriting.sidebarError" class="error-banner" :style="{
        background: 'rgba(196, 92, 72, 0.12)',
        border: `1px solid rgba(196, 92, 72, 0.25)`,
      }">
        ❌ {{ aiWriting.sidebarError }}
      </div>
    </div>

    <!-- Chat mode footer -->
    <div v-if="panelMode === 'chat'" class="ai-panel-footer" :style="{ borderTop: `1px solid ${ui.currentTheme.colors.border}` }">
      <div class="input-row">
        <textarea
          ref="chatTextareaRef"
          v-model="chatInput"
          class="chat-input"
          placeholder="输入消息... (Enter 发送, Shift+Enter 换行)"
          rows="1"
          @keydown="handleKeydown"
          @input="autoResizeTextarea"
          :style="{ color: ui.currentTheme.colors.text }"
          :disabled="chat.isStreaming"
        />
        <div class="input-actions">
          <button
            class="expand-btn"
            @click="openFullscreenInput()"
            title="全屏输入"
            :disabled="chat.isStreaming"
          >⛶</button>
          <button
            v-if="chat.isStreaming"
            class="stop-btn"
            @click="chat.stop()"
          >⏹ 停止</button>
          <button
            v-else
            class="send-btn"
            @click="sendMessage()"
            :disabled="!chatInput.trim()"
          >➤</button>
        </div>
      </div>
    </div>

    <!-- Fullscreen input overlay -->
    <Teleport to="body">
      <Transition name="settings-fade">
        <div
          v-if="showFullscreenInput"
          class="fullscreen-input-overlay"
          :style="{
            background: ui.currentTheme.colors.background,
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
          }"
        >
          <div
            class="fullscreen-topbar"
            :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }"
          >
            <button class="back-btn" @click="closeFullscreenInput">← 返回</button>
            <span class="fullscreen-title">编辑消息</span>
            <button
              class="send-fullscreen-btn"
              @click="confirmFullscreenInput"
              :disabled="!fullscreenInputContent.trim()"
            >发送 ➤</button>
          </div>
          <textarea
            v-model="fullscreenInputContent"
            class="fullscreen-textarea"
            placeholder="输入消息..."
            @keydown="handleFullscreenKeydown"
            :style="{ color: ui.currentTheme.colors.text }"
          />
        </div>
      </Transition>
    </Teleport>

    <!-- Writing mode footer -->
    <div v-if="panelMode === 'writing'" class="ai-panel-footer" :style="{ borderTop: `1px solid ${ui.currentTheme.colors.border}` }">
      <div class="writing-footer-status">
        <span v-if="aiWriting.sidebarIsStreaming" class="streaming-cursor">▍ 正在创作...</span>
        <span v-else-if="aiWriting.sidebarStreamingContent" class="writing-footer-ready">✅ 内容已生成，可插入正文</span>
        <span v-else-if="isFirstChapter && !localNovelType.trim()" class="writing-footer-idle">请填写小说类型后开始创作</span>
        <span v-else class="writing-footer-idle">修改变量后点击「创作」</span>
      </div>
    </div>
  </aside>

  <!-- Full-screen AI Settings -->
  <Teleport to="body">
    <Transition name="settings-fade">
      <div
        v-if="showSettings"
        class="settings-fullscreen"
        :style="{
          background: ui.currentTheme.colors.background,
          color: ui.currentTheme.colors.text,
          fontFamily: ui.currentTheme.fonts.ui,
        }"
      >
        <!-- Top bar with back button -->
        <div
          class="settings-topbar"
          :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }"
        >
          <button class="back-btn" @click="closeSettings">← 返回</button>
          <span class="settings-topbar-title">⚙️ AI 设置</span>
          <div class="back-btn-spacer"></div>
        </div>

        <!-- Sidebar + Content -->
        <div class="settings-layout">
          <nav class="settings-sidenav">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              class="sidenav-btn"
              :class="{ active: settingsTab === tab.id }"
              @click="settingsTab = tab.id"
            >{{ tab.label }}</button>
          </nav>
          <div class="settings-content">
          <!-- Tab: Model -->
          <div v-show="settingsTab === 'model'" class="settings-panel">
            <div class="panel-header">
              <h2>🤖 选择模型</h2>
              <p class="panel-desc">当前：<strong>{{ chat.selectedProviderId && chat.selectedModelId ? (chat.availableModels.find(m => m.providerId === chat.selectedProviderId && m.modelId === chat.selectedModelId)?.providerName || '未知') + ' · ' + chat.selectedModelId.split('/').pop() : '未选择' }}</strong></p>
            </div>
            <div v-if="chat.availableModels.length === 0" class="settings-empty">
              暂无可用模型。请先在
              <router-link to="/models" @click="closeSettings">模型管理</router-link>
              中配置并启用模型。
            </div>
            <div v-else class="model-grid-v2">
              <div
                v-for="m in chat.availableModels"
                :key="m.providerId + '/' + m.modelId"
                class="model-card-v2"
                :class="{ active: m.providerId === chat.selectedProviderId && m.modelId === chat.selectedModelId }"
                :style="{
                  background: ui.currentTheme.glass.card,
                  border: m.providerId === chat.selectedProviderId && m.modelId === chat.selectedModelId
                    ? `1.5px solid ${ui.currentTheme.colors.primary}`
                    : `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                @click="selectModel(m.providerId, m.modelId)"
              >
                <div class="mcv2-icon">{{ m.providerName === 'DeepSeek' ? '\u{1F52E}' : m.providerName === '硅基流动' ? '⚡' : m.providerName === 'OpenAI' ? '\u{1F17E}️' : m.providerName === 'Claude' ? '\u{1F172}️' : m.providerName === '月之暗面' ? '\u{1F319}' : m.providerName === '阿里百炼' ? '☁️' : m.providerName === '字节火山' ? '\u{1F30B}' : m.providerName === '百度千帆' ? '\u{1F50D}' : '\u{1F517}' }}</div>
                <div class="mcv2-body">
                  <span class="mcv2-name">{{ m.modelName }}</span>
                  <span class="mcv2-provider">{{ m.providerName }}</span>
                </div>
                <div v-if="m.providerId === chat.selectedProviderId && m.modelId === chat.selectedModelId" class="mcv2-check">✓</div>
              </div>
            </div>
          </div>

          <!-- Tab: Parameters -->
          <div v-show="settingsTab === 'params'" class="settings-panel">
            <div class="panel-header">
              <h2>🎛️ 参数调节</h2>
              <p class="panel-desc">调整 AI 生成参数以获得不同的输出效果</p>
            </div>
            <div class="settings-card">
              <div class="param-row">
                <label>温度 <span class="param-hint">(Temperature)</span></label>
                <div class="slider-group">
                  <input
                    type="range" min="0" max="2" step="0.1"
                    v-model.number="chat.sessionTemperature"
                    class="slider"
                  />
                  <span class="slider-val">{{ chat.sessionTemperature.toFixed(1) }}</span>
                </div>
              </div>
              <div class="param-row">
                <label>最大输出 <span class="param-hint">(Max Tokens)</span></label>
                <input
                  type="number" min="256" max="128000" step="256"
                  v-model.number="chat.sessionMaxTokens"
                  class="num-input"
                />
              </div>
            </div>
          </div>

          <!-- Tab: System Prompt -->
          <div v-show="settingsTab === 'prompt'" class="settings-panel">
            <div class="panel-header">
              <h2>📝 系统提示词</h2>
              <p class="panel-desc">设定 AI 的角色或行为规则，留空则使用模型默认行为</p>
            </div>
            <div class="settings-card">
              <textarea
                v-model="chat.sessionSystemPrompt"
                class="prompt-textarea"
                placeholder="例如：你是一位资深文学编辑，擅长中国古典小说创作..."
                rows="8"
                :style="{ color: ui.currentTheme.colors.text }"
              />
            </div>
          </div>

          <!-- Tab: Routing -->
          <div v-show="settingsTab === 'routing'" class="settings-panel">
            <div class="panel-header">
              <h2 v-if="!editingTask">🔗 任务路由</h2>
              <h2 v-else>🔗 选择模型 — {{ TASK_DEFINITIONS.find(t => t.type === editingTask)?.label }}</h2>
              <p class="panel-desc">{{ editingTask ? '选择该任务使用的模型' : '点击任务卡片选择专用模型' }}</p>
            </div>

            <!-- Level 1: Task cards (when no task is being edited) -->
            <div v-if="!editingTask" class="route-task-grid">
              <div
                v-for="def in TASK_DEFINITIONS"
                :key="def.type"
                class="route-task-card"
                :style="{
                  background: ui.currentTheme.glass.card,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                @click="editingTask = def.type"
              >
                <div class="routetask-icon">{{ def.icon }}</div>
                <div class="routetask-body">
                  <span class="routetask-label">{{ def.label }}</span>
                  <span class="routetask-binding">{{ getBindingLabel(def.type) }}</span>
                </div>
              </div>
            </div>

            <!-- Level 2: Model selection cards (when a task is selected) -->
            <div v-if="editingTask" class="route-model-grid">
              <div
                v-for="m in availableModelOptions"
                :key="m.providerId + '/' + m.modelId"
                class="model-card-v2"
                :class="{ active: m.providerId === router.getBinding(editingTask)?.primaryProviderId && m.modelId === router.getBinding(editingTask)?.primaryModelId }"
                :style="{
                  background: ui.currentTheme.glass.card,
                  border: m.providerId === router.getBinding(editingTask)?.primaryProviderId && m.modelId === router.getBinding(editingTask)?.primaryModelId
                    ? `1.5px solid ${ui.currentTheme.colors.primary}`
                    : `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                @click="selectTaskModel(editingTask, m.providerId, m.modelId)"
              >
                <div class="mcv2-icon">{{ m.providerName === 'DeepSeek' ? '\u{1F52E}' : m.providerName === '硅基流动' ? '⚡' : m.providerName === 'OpenAI' ? '\u{1F17E}️' : m.providerName === 'Claude' ? '\u{1F172}️' : m.providerName === '月之暗面' ? '\u{1F319}' : m.providerName === '阿里百炼' ? '☁️' : m.providerName === '字节火山' ? '\u{1F30B}' : m.providerName === '百度千帆' ? '\u{1F50D}' : '\u{1F517}' }}</div>
                <div class="mcv2-body">
                  <span class="mcv2-name">{{ m.modelName }}</span>
                  <span class="mcv2-provider">{{ m.providerName }}</span>
                </div>
                <div v-if="m.providerId === router.getBinding(editingTask)?.primaryProviderId && m.modelId === router.getBinding(editingTask)?.primaryModelId" class="mcv2-check">✓</div>
              </div>
            </div>

            <button v-if="editingTask" class="back-btn" style="margin-top:12px" @click="editingTask = null">← 返回任务列表</button>
          </div>

          <!-- Tab: Usage -->
          <div v-show="settingsTab === 'usage'" class="settings-panel">
            <div class="panel-header">
              <h2>📊 用量统计</h2>
              <p class="panel-desc">AI 模型调用汇总</p>
            </div>
            <div class="settings-card">
              <div class="usage-summary">
                <div class="usage-stat">
                  <span class="usage-num">{{ router.totalTokens.toLocaleString() }}</span>
                  <span class="usage-label">总 Token</span>
                </div>
                <div class="usage-stat">
                  <span class="usage-num">{{ router.totalCalls.toLocaleString() }}</span>
                  <span class="usage-label">总调用次数</span>
                </div>
              </div>
              <button class="usage-reset-btn" @click="router.resetUsage()" v-if="router.totalCalls > 0">重置统计</button>
            </div>
          </div>

          <!-- Tab: Context -->
          <div v-show="settingsTab === 'context'" class="settings-panel">
            <div class="panel-header">
              <h2>🧠 上下文管理</h2>
              <p class="panel-desc">选择要注入到 AI 助手对话上下文中的数据源。开启后，AI 将理解相关创作信息。</p>
            </div>
            <div class="context-grid">
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">✍️</span>
                  <div class="context-card-info">
                    <span class="context-card-title">正文写作</span>
                    <span class="context-card-desc">有正文内容的章节（按章号顺序取前N章），让 AI 掌握完整故事脉络</span>
                  </div>
                </div>
                <div class="context-card-right">
                  <div class="chapter-count-input">
                    <input
                      type="number" min="0" max="999" step="1"
                      v-model.number="chat.ctxWritingChapterCount"
                      class="count-num"
                      title="注入章节数量，0=不限制"
                    />
                    <span class="count-label">章</span>
                  </div>
                  <label class="toggle-switch">
                    <input type="checkbox" v-model="chat.ctxWritingContent" />
                    <span class="toggle-slider"></span>
                  </label>
                </div>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">🧠</span>
                  <div class="context-card-info">
                    <span class="context-card-title">记忆库</span>
                    <span class="context-card-desc">五维记忆数据（时间轴/因果/伏笔），保持故事连贯性</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxMemoryBank" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">📅</span>
                  <div class="context-card-info">
                    <span class="context-card-title">时间轴面板</span>
                    <span class="context-card-desc">时间线事件，让 AI 了解故事的时间脉络</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxTimeline" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">🔗</span>
                  <div class="context-card-info">
                    <span class="context-card-title">因果面板</span>
                    <span class="context-card-desc">因果图节点（待解决事件），确保逻辑连贯性</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxCausality" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">🔮</span>
                  <div class="context-card-info">
                    <span class="context-card-title">伏笔面板</span>
                    <span class="context-card-desc">活跃伏笔及其状态，辅助 AI 合理回收伏笔</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxForeshadowing" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">🌍</span>
                  <div class="context-card-info">
                    <span class="context-card-title">世界观</span>
                    <span class="context-card-desc">世界观设定（硬规则/软规则），确保 AI 遵循世界规则</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxWorldSetting" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
              <div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">🧠</span>
                  <div class="context-card-info">
                    <span class="context-card-title">压缩记忆</span>
                    <span class="context-card-desc">批次/卷级浓缩记忆，提供全局剧情脉络</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxCompressedMemory" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
<div class="context-card">
                <div class="context-card-left">
                  <span class="context-card-icon">👤</span>
                  <div class="context-card-info">
                    <span class="context-card-title">人物卡片</span>
                    <span class="context-card-desc">角色档案（宪法/状态/关系），让 AI 准确把握人物</span>
                  </div>
                </div>
                <label class="toggle-switch">
                  <input type="checkbox" v-model="chat.ctxCharacterCards" />
                  <span class="toggle-slider"></span>
                </label>
              </div>
            </div>
            <p class="context-hint">💡 提示：开启上下文后，AI 助手将按选择自动注入相关数据到对话中。数据量会影响 Token 消耗，建议按需开启。</p>
          </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <ConfirmDialog
    :visible="showBatchDeleteConfirm"
    title="删除对话"
    :message="`确定删除选中的 ${batchDeleteCount} 个对话吗？此操作不可撤销。`"
    confirmText="删除"
    cancelText="取消"
    :danger="true"
    @confirm="confirmBatchDelete"
    @cancel="showBatchDeleteConfirm = false"
  />
</template>

<style scoped>
.ai-panel {
  width: 100%;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  transition: width 0.3s ease;
}

.ai-panel-header {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  flex-shrink: 0;
  position: relative;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 4px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.panel-title {
  font-size: var(--font-size-ui, 14px);
  font-weight: 600;
}

.gear-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  opacity: 0.5;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.gear-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

/* ─── 工作区沙盒抽屉 ──────────────────── */
.workspace-drawer {
  padding: 10px 14px;
  flex-shrink: 0;
}

.workspace-drawer-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.workspace-path {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  opacity: 0.7;
  overflow: hidden;
}

.workspace-path-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.workspace-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.workspace-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  text-align: center;
  font-size: 12px;
  opacity: 0.7;
}

.workspace-hint {
  font-size: 11px;
  opacity: 0.5;
  margin: 0;
}

.workspace-btn {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.workspace-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}

.workspace-btn-danger:hover {
  background: rgba(196, 72, 72, 0.2);
  border-color: rgba(196, 72, 72, 0.3);
}

.workspace-btn-primary {
  background: rgba(196, 92, 72, 0.2);
  border-color: rgba(196, 92, 72, 0.3);
  font-weight: 600;
}

.workspace-btn-primary:hover {
  background: rgba(196, 92, 72, 0.35) !important;
}

.tool-status-bar {
  padding: 6px 12px;
  font-size: 11px;
  opacity: 0.7;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  animation: pulse-status 1.5s ease-in-out infinite;
}

@keyframes pulse-status {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 0.85; }
}

.header-btn {
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.5;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.header-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

.header-btn.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.15);
}

.close-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  opacity: 0.6;
  transition: all 0.2s;
}

.close-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

/* Messages */
.ai-panel-body {
  flex: 1;
  overflow: auto;
  padding: 12px;
}

.chat-messages {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chat-message {
  display: flex;
}

.chat-message.user {
  justify-content: flex-end;
}

.message-bubble {
  max-width: 95%;
  padding: 8px 12px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
}

.markdown-body {
  line-height: 1.6;
}

.markdown-body :deep(p) {
  margin: 0.3em 0;
}

.markdown-body :deep(p:first-child) {
  margin-top: 0;
}

.markdown-body :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(strong) {
  font-weight: 700;
}

.markdown-body :deep(em) {
  font-style: italic;
}

.markdown-body :deep(code) {
  background: rgba(255, 255, 255, 0.08);
  padding: 1px 4px;
  border-radius: 3px;
  font-size: 0.9em;
  font-family: var(--font-mono, monospace);
}

.markdown-body :deep(pre) {
  background: rgba(0, 0, 0, 0.2);
  padding: 8px 12px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 0.4em 0;
}

.markdown-body :deep(pre code) {
  background: none;
  padding: 0;
  border-radius: 0;
}

.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin: 0.5em 0 0.2em;
  font-weight: 600;
}

.markdown-body :deep(h2) { font-size: 1.1em; }
.markdown-body :deep(h3) { font-size: 1em; }
.markdown-body :deep(h4) { font-size: 0.95em; }

.markdown-body :deep(blockquote) {
  border-left: 2px solid rgba(196, 92, 72, 0.3);
  padding-left: 0.6em;
  margin: 0.3em 0;
  opacity: 0.85;
}

.markdown-body :deep(li) {
  margin: 0.15em 0 0.15em 1.2em;
  list-style-type: disc;
}

.markdown-body :deep(hr) {
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin: 0.5em 0;
}

.streaming-cursor {
  display: inline;
  animation: blink 0.8s step-end infinite;
}

@keyframes blink {
  50% { opacity: 0; }
}

/* ─── 工具进度面板 ────────────────────────────── */

.tool-progress-panel {
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 8px;
}

.tool-progress-title {
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 8px;
  opacity: 0.8;
}

.tool-progress-steps {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tool-progress-step {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  line-height: 1.3;
  transition: opacity 0.15s;
}

.tool-progress-step.status-pending {
  opacity: 0.35;
}

.tool-progress-step.status-success {
  opacity: 0.85;
}

.tool-progress-step.status-error {
  opacity: 0.85;
}

.step-icon {
  width: 16px;
  flex-shrink: 0;
  text-align: center;
  font-size: 11px;
}

.step-spinner {
  display: inline-block;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.step-ok {
  font-size: 11px;
}

.step-err {
  font-size: 11px;
}

.step-pending {
  opacity: 0.4;
}

.step-label {
  font-weight: 500;
  white-space: nowrap;
}

.step-detail {
  opacity: 0.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}

.error-banner {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.4;
}

/* Footer */
.ai-panel-footer {
  padding: 8px 12px;
  flex-shrink: 0;
}

.input-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.chat-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  resize: none;
  min-height: 36px;
  line-height: 1.4;
  box-sizing: border-box;
}

.chat-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.chat-input:disabled {
  opacity: 0.5;
}

.input-actions {
  display: flex;
  justify-content: flex-end;
}

.send-btn {
  width: 34px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: rgba(196, 92, 72, 0.2);
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-ui, 14px);
  transition: all 0.2s;
}

.send-btn:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.35);
}

.send-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.stop-btn {
  padding: 4px 12px;
  border-radius: 8px;
  border: 1px solid rgba(196, 92, 72, 0.3);
  background: rgba(196, 92, 72, 0.15);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.2s;
}

.stop-btn:hover {
  background: rgba(196, 92, 72, 0.3);
}

/* ===== Full-screen AI Settings ===== */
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

/* Sidebar layout */
.settings-layout {
  flex: 1;
  display: flex;
  overflow: hidden;
  min-height: 0;
}

.settings-sidenav {
  width: 150px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 20px 10px;
  gap: 2px;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
}

.sidenav-btn {
  padding: 9px 14px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  opacity: 0.55;
  transition: all 0.12s;
}

.sidenav-btn:hover {
  opacity: 0.85;
  background: rgba(255, 255, 255, 0.04);
}

.sidenav-btn.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.12);
  font-weight: 600;
}

/* Content area */
.settings-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px 24px;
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

.settings-card {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 20px;
}

.settings-empty {
  font-size: 13px;
  opacity: 0.6;
  padding: 16px;
  text-align: center;
  border: 1px dashed rgba(255, 255, 255, 0.08);
  border-radius: 8px;
}

.settings-empty a {
  color: inherit;
  text-decoration: underline;
}

/* Model grid v2 - visual cards */
.model-grid-v2 {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}

.model-card-v2 {
  border-radius: 12px;
  padding: 14px;
  cursor: pointer;
  transition: all 0.15s;
  display: flex;
  align-items: center;
  gap: 12px;
  position: relative;
}

.model-card-v2:hover {
  border-color: rgba(196, 92, 72, 0.3) !important;
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}

.model-card-v2.active {
  box-shadow: 0 4px 16px rgba(196, 92, 72, 0.12);
}

.mcv2-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.mcv2-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.mcv2-name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mcv2-provider {
  font-size: 11px;
  opacity: 0.45;
}

.mcv2-check {
  position: absolute;
  top: 8px;
  right: 10px;
  font-size: var(--font-size-ui, 14px);
  font-weight: 700;
  color: rgba(196, 92, 72, 0.8);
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
}

.param-hint {
  opacity: 0.5;
  font-weight: 400;
}

.slider-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  max-width: 240px;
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
  min-width: 32px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}

.num-input {
  width: 120px;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  color: inherit;
  font-size: 13px;
  font-family: inherit;
  outline: none;
}

.num-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.prompt-textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
  line-height: 1.5;
  box-sizing: border-box;
}

.prompt-textarea:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.settings-hint {
  font-size: 11px;
  opacity: 0.4;
  margin: 4px 0 0;
}

/* Settings fade transition */
.settings-fade-enter-active,
.settings-fade-leave-active {
  transition: opacity 0.18s ease;
}

.settings-fade-enter-from,
.settings-fade-leave-to {
  opacity: 0;
}

/* === Task Routing === */
.route-task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.route-task-card {
  border-radius: 12px;
  padding: 16px;
  cursor: pointer;
  transition: all 0.15s;
  display: flex;
  align-items: center;
  gap: 12px;
}

.route-task-card:hover {
  border-color: rgba(196, 92, 72, 0.25) !important;
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
}

.routetask-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
}

.routetask-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.routetask-label {
  font-size: 13px;
  font-weight: 600;
}

.routetask-binding {
  font-size: 11px;
  opacity: 0.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.route-model-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}

/* === Usage Statistics === */
.usage-summary {
  display: flex;
  gap: 16px;
  margin-bottom: 10px;
}

.usage-stat {
  display: flex;
  flex-direction: column;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  padding: 10px 16px;
  min-width: 100px;
}

.usage-num {
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.usage-label {
  font-size: 11px;
  opacity: 0.5;
  margin-top: 2px;
}

.usage-reset-btn {
  padding: 4px 12px;
  border-radius: 4px;
  border: 1px solid rgba(196, 92, 72, 0.2);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  transition: all 0.15s;
}

.usage-reset-btn:hover {
  background: rgba(196, 92, 72, 0.1);
}

/* === Context Management === */
.context-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 16px;
}

.context-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  transition: all 0.15s;
}

.context-card:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.1);
}

.context-card-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.context-card-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.chapter-count-input {
  display: flex;
  align-items: center;
  gap: 4px;
}

.count-num {
  width: 48px;
  padding: 3px 6px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  color: inherit;
  font-size: 12px;
  font-family: inherit;
  text-align: center;
  outline: none;
  appearance: textfield;
  -moz-appearance: textfield;
}

.count-num::-webkit-inner-spin-button,
.count-num::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.count-num:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.count-label {
  font-size: 11px;
  opacity: 0.5;
}

.context-card-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.context-card-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.context-card-title {
  font-size: 13px;
  font-weight: 600;
}

.context-card-desc {
  font-size: 11px;
  opacity: 0.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Toggle Switch */
.toggle-switch {
  position: relative;
  width: 36px;
  height: 20px;
  flex-shrink: 0;
  cursor: pointer;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  transition: 0.2s;
}

.toggle-slider::before {
  content: '';
  position: absolute;
  width: 16px;
  height: 16px;
  left: 2px;
  bottom: 2px;
  background: rgba(255, 255, 255, 0.6);
  border-radius: 50%;
  transition: 0.2s;
}

.toggle-switch input:checked + .toggle-slider {
  background: rgba(196, 92, 72, 0.55);
}

.toggle-switch input:checked + .toggle-slider::before {
  transform: translateX(16px);
  background: #fff;
}

.context-hint {
  margin: 12px 0 0;
  font-size: 12px;
  opacity: 0.45;
  line-height: 1.5;
}

/* ===== Mode Tabs ===== */
.mode-tabs {
  display: flex;
  gap: 2px;
}

.mode-tab {
  padding: 4px 10px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  opacity: 0.5;
  transition: all 0.2s;
  white-space: nowrap;
}

.mode-tab:hover {
  opacity: 0.8;
  background: rgba(255, 255, 255, 0.06);
}

.mode-tab.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.15);
  font-weight: 600;
}

/* ===== Writing Mode Body ===== */
.writing-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}

.writing-chapter-bar {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 8px;
  flex-shrink: 0;
}

.writing-chapter-label {
  font-size: 13px;
  font-weight: 600;
}

.writing-chapter-info {
  font-size: 11px;
  opacity: 0.6;
}

.writing-textarea {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  resize: none;
  line-height: 1.4;
  box-sizing: border-box;
  flex-shrink: 0;
}

.writing-textarea:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.writing-textarea:disabled {
  opacity: 0.5;
}

.writing-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.writing-action-btn {
  flex: 1;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(196, 92, 72, 0.12);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}

.writing-action-btn:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.25);
}

.writing-action-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.section-label {
  font-size: 11px;
  opacity: 0.4;
  margin-bottom: 6px;
  text-align: center;
}

.writing-result {
  display: flex;
  flex-direction: column;
}

.writing-preview {
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.15);
  font-size: 13px;
  line-height: 1.6;
  max-height: 300px;
  overflow-y: auto;
  word-break: break-word;
}

.writing-preview.tool-preview {
  margin-top: 6px;
}

.writing-result-actions {
  display: flex;
  gap: 6px;
  margin-top: 6px;
}

.writing-result-btn {
  flex: 1;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}

.writing-result-btn:hover {
  background: rgba(255, 255, 255, 0.1);
}

.writing-result-btn.insert-btn {
  background: rgba(196, 92, 72, 0.15);
  border-color: rgba(196, 92, 72, 0.2);
}

.writing-result-btn.insert-btn:hover {
  background: rgba(196, 92, 72, 0.3);
}

.writing-tools {
  display: flex;
  flex-direction: column;
}

.writing-tool-btns {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.writing-tool-btn {
  flex: 1;
  min-width: 80px;
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}

.writing-tool-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}

.writing-tool-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* ─── 参考文件样式 ───────────────────── */
.ref-files-section {
  margin-bottom: 12px;
}

.ref-files-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.ref-files-label {
  font-size: 13px;
  font-weight: 500;
  opacity: 0.85;
}

.ref-files-hint {
  font-size: 11px;
  opacity: 0.5;
}

.ref-files-add-btn {
  margin-left: auto;
  padding: 3px 10px;
  border-radius: 6px;
  background: rgba(196, 92, 72, 0.15);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}

.ref-files-add-btn:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.3);
}

.ref-files-add-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ref-files-empty {
  font-size: 11px;
  opacity: 0.45;
  padding: 4px 0;
}

.ref-file-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 6px;
  margin-bottom: 4px;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.04);
}

.ref-file-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ref-file-remove {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgba(196, 92, 72, 0.6);
  cursor: pointer;
  font-size: 11px;
  transition: all 0.15s;
}

.ref-file-remove:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.2);
  color: rgba(196, 92, 72, 0.9);
}

.ref-file-remove:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

/* ─── 创作模式变量输入样式 ───── */
.template-field-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
}

.template-field-label {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.6;
  display: flex;
  align-items: center;
  gap: 4px;
}

.required-star {
  color: rgba(196, 92, 72, 0.8);
}

.field-hint {
  font-size: 11px;
  opacity: 0.5;
  font-weight: 400;
}

.writing-field-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 12px;
  font-family: inherit;
  line-height: 1.4;
  box-sizing: border-box;
  flex-shrink: 0;
}

.writing-field-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.writing-field-input:disabled {
  opacity: 0.5;
}

.writing-field-textarea {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 12px;
  font-family: inherit;
  resize: vertical;
  line-height: 1.4;
  box-sizing: border-box;
  flex-shrink: 0;
  min-height: 48px;
}

.writing-field-textarea:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.writing-field-textarea:disabled {
  opacity: 0.5;
}

.memory-preview-box {
  border-radius: 10px;
  padding: 10px 12px;
  flex-shrink: 0;
}

.memory-preview-label {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.7;
}

.memory-preview-text {
  font-size: 11px;
  line-height: 1.5;
  opacity: 0.65;
  margin: 4px 0 0;
  word-break: break-word;
}

.create-btn {
  font-weight: 600;
  letter-spacing: 0.5px;
}

.create-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.stop-btn {
  font-weight: 600;
  letter-spacing: 0.5px;
  background: rgba(196, 72, 72, 0.15) !important;
}

.stop-btn:hover {
  background: rgba(196, 72, 72, 0.3) !important;
}

.writing-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  font-size: 12px;
  opacity: 0.6;
}

.loading-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(196, 92, 72, 0.5);
  animation: pulse 0.8s ease-in-out infinite;
}

.writing-footer-status {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0;
  font-size: 12px;
  opacity: 0.5;
}

.writing-footer-ready {
  opacity: 0.7;
  font-size: 12px;
}

/* ─── 会话列表面板 ─────────────────────────────── */

.session-panel {
  flex-shrink: 0;
  max-height: 240px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.session-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11px;
  opacity: 0.7;
  flex-shrink: 0;
}

.session-actions {
  display: flex;
  gap: 4px;
}

.session-action-btn {
  padding: 2px 8px;
  border-radius: 4px;
  border: none;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  color: inherit;
  background: rgba(255, 255, 255, 0.04);
  transition: background 0.15s;
}

.session-action-btn:hover {
  background: rgba(255, 255, 255, 0.1);
}

.session-action-btn.danger {
  color: var(--primary, #c4533a);
}

.session-action-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

.session-list {
  flex: 1;
  overflow: auto;
  padding: 0 8px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;
  font-size: 12px;
}

.session-item:hover {
  background: rgba(255, 255, 255, 0.04);
}

.session-item.active {
  background: rgba(196, 92, 72, 0.1);
}

.session-item.selected {
  background: rgba(196, 92, 72, 0.08);
}

.session-check {
  flex-shrink: 0;
}

.check-box {
  width: 16px;
  height: 16px;
  border-radius: 3px;
  border: 1px solid var(--border-glass, rgba(255, 255, 255, 0.15));
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  transition: all 0.15s;
}

.check-box.checked {
  background: var(--primary, #c4533a);
  border-color: var(--primary, #c4533a);
  color: #fff;
}

.session-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.session-name {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-meta {
  font-size: 10px;
  opacity: 0.5;
}

.session-del-btn {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 10px;
  opacity: 0;
  transition: all 0.15s;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.session-item:hover .session-del-btn {
  opacity: 0.4;
}

.session-del-btn:hover {
  opacity: 1 !important;
  background: rgba(196, 92, 72, 0.15);
}

/* ─── 全屏输入 ────────────────────────────── */
.fullscreen-input-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.fullscreen-topbar {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}

.fullscreen-title {
  font-size: 15px;
  font-weight: 600;
}

.send-fullscreen-btn {
  padding: 6px 16px;
  border-radius: 8px;
  border: none;
  background: rgba(196, 92, 72, 0.2);
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  font-weight: 600;
  transition: all 0.2s;
}

.send-fullscreen-btn:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.35);
}

.send-fullscreen-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.fullscreen-textarea {
  flex: 1;
  width: 100%;
  padding: 20px 24px;
  border: none;
  background: transparent;
  outline: none;
  font-size: 15px;
  font-family: inherit;
  line-height: 1.7;
  resize: none;
  box-sizing: border-box;
}

.fullscreen-textarea::placeholder {
  opacity: 0.35;
}

.expand-btn {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  opacity: 0.4;
  transition: all 0.2s;
}

.expand-btn:hover:not(:disabled) {
  opacity: 0.8;
  background: rgba(255, 255, 255, 0.08);
}

.expand-btn:disabled {
  opacity: 0.2;
  cursor: not-allowed;
}
</style>
