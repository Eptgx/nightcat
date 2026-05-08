<script setup lang="ts">
import { ref, watch } from "vue";
import { useUIStore } from "../../stores/ui";
import { useAIWritingStore } from "../../stores/aiWriting";

const props = defineProps<{
  visible: boolean;
  position: { x: number; y: number };
  mode: "writing" | "polish";
  selectedText: string;
  selectionRange: { from: number; to: number } | null;
  editor: any;
}>();

const emit = defineEmits<{
  (e: "close"): void;
}>();

const ui = useUIStore();
const aw = useAIWritingStore();
const inputRef = ref<HTMLTextAreaElement | null>(null);
const localPrompt = ref("");

const panelStyle = ref({ left: "0px", top: "0px" });

watch(
  () => props.position,
  (pos) => {
    panelStyle.value = {
      left: Math.min(pos.x, window.innerWidth - 360) + "px",
      top: Math.min(pos.y, window.innerHeight - 360) + "px",
    };
  },
  { immediate: true }
);

watch(
  () => props.visible,
  (v) => {
    if (v) {
      localPrompt.value = "";
      setTimeout(() => inputRef.value?.focus(), 100);
    }
  }
);

function handleSubmit() {
  if (aw.isStreaming) return;
  aw.submitPrompt(localPrompt.value, props.editor);
}

function handleStop() {
  aw.stopStreaming();
}

function handleInsert() {
  if (!props.editor) return;
  aw.insertContent(props.editor);
  emit("close");
}

function handleClose() {
  aw.reset();
  emit("close");
}

function handleBackdrop(e: MouseEvent) {
  if ((e.target as HTMLElement).classList.contains("aiwp-backdrop")) {
    handleClose();
  }
}

const WRITING_PRESETS = [
  "描写周围的场景和环境氛围",
  "推进剧情发展，制造悬念",
  "描写人物的内心活动和情感变化",
  "展开人物之间的对话",
  "描写动作场面或紧张时刻",
];

const POLISH_PRESETS = [
  "使语言更优美，增强文学性",
  "简化句式，使表达更简洁有力",
  "增强画面感和细节描写",
  "调整节奏，使段落更流畅",
];
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="aiwp-backdrop"
      @mousedown="handleBackdrop"
    >
      <div
        class="aiwp-panel"
        :style="{
          left: panelStyle.left,
          top: panelStyle.top,
          color: ui.currentTheme.colors.text,
          fontFamily: ui.currentTheme.fonts.ui,
          background: ui.currentTheme.colors.surface,
          border: `1px solid ${ui.currentTheme.colors.border}`,
          boxShadow: `0 8px 32px ${ui.currentTheme.colors.shadow}`,
        }"
      >
        <!-- Header -->
        <div class="aiwp-header">
          <span class="aiwp-mode">
            {{ mode === "polish" ? "✨ 润色" : "✍️ 创作" }}
          </span>
          <button class="aiwp-close" @click="handleClose">✕</button>
        </div>

        <!-- Selected text preview -->
        <div
          v-if="selectedText"
          class="aiwp-selected"
          :style="{ borderColor: ui.currentTheme.colors.border }"
        >
          <span class="aiwp-selected-label">选中文本：</span>
          <p class="aiwp-selected-text">{{ selectedText }}</p>
        </div>

        <!-- Prompt input -->
        <textarea
          ref="inputRef"
          v-model="localPrompt"
          class="aiwp-input"
          :placeholder="mode === 'polish' ? '输入润色要求...' : '输入创作要求...'"
          rows="2"
          :style="{ color: ui.currentTheme.colors.text }"
          :disabled="aw.isStreaming"
          @keydown.enter.ctrl="handleSubmit"
        />

        <!-- Quick prompt presets -->
        <div v-if="!aw.isStreaming" class="aiwp-presets">
          <button
            v-for="p in (mode === 'polish' ? POLISH_PRESETS : WRITING_PRESETS)"
            :key="p"
            class="aiwp-preset-btn"
            @click="localPrompt = p"
          >{{ p }}</button>
        </div>

        <!-- Streaming / result preview -->
        <div
          v-if="aw.streamingContent"
          class="aiwp-preview"
          :style="{ borderColor: ui.currentTheme.colors.border }"
        >
          <div class="aiwp-preview-text">
            {{ aw.streamingContent }}<span v-if="aw.isStreaming" class="stream-cursor">▍</span>
          </div>
          <div v-if="!aw.isStreaming && aw.streamingContent" class="aiwp-preview-done">✅ 生成完成</div>
        </div>

        <!-- Error -->
        <div v-if="aw.error" class="aiwp-error">{{ aw.error }}</div>

        <!-- Actions -->
        <div class="aiwp-actions">
          <button
            v-if="aw.isStreaming"
            class="aiwp-btn stop"
            @click="handleStop"
          >⏹ 停止</button>
          <button
            v-else-if="aw.streamingContent && !aw.isStreaming && mode === 'writing'"
            class="aiwp-btn insert"
            @click="handleInsert"
          >📝 插入到正文</button>
          <button
            v-else
            class="aiwp-btn submit"
            @click="handleSubmit"
            :disabled="!localPrompt.trim() && !selectedText"
          >🚀 开始写作</button>
          <button class="aiwp-btn cancel" @click="handleClose">取消</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.aiwp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2500;
  background: transparent;
}

.aiwp-panel {
  position: fixed;
  z-index: 2501;
  width: 340px;
  border-radius: 14px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.aiwp-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.aiwp-mode {
  font-size: var(--font-size-ui, 14px);
  font-weight: 600;
}

.aiwp-close {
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
}

.aiwp-close:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

.aiwp-selected {
  border: 1px solid;
  border-radius: 8px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.03);
}

.aiwp-selected-label {
  font-size: 11px;
  opacity: 0.5;
  display: block;
  margin-bottom: 4px;
}

.aiwp-selected-text {
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.75;
  margin: 0;
  max-height: 60px;
  overflow-y: auto;
}

.aiwp-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(0, 0, 0, 0.2);
  outline: none;
  font-size: 12px;
  font-family: inherit;
  resize: none;
  line-height: 1.4;
  box-sizing: border-box;
}

.aiwp-input:focus {
  border-color: rgba(196, 92, 72, 0.4);
}

.aiwp-input:disabled {
  opacity: 0.5;
}

.aiwp-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.aiwp-preset-btn {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  opacity: 0.55;
  transition: all 0.12s;
  line-height: 1.3;
}

.aiwp-preset-btn:hover {
  opacity: 1;
  background: rgba(196, 92, 72, 0.1);
  border-color: rgba(196, 92, 72, 0.2);
}

.aiwp-preview {
  border: 1px solid;
  border-radius: 8px;
  padding: 8px 10px;
  max-height: 120px;
  overflow-y: auto;
  background: rgba(255, 255, 255, 0.03);
}

.aiwp-preview-text {
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.85;
  white-space: pre-wrap;
  word-break: break-word;
}

.aiwp-error {
  font-size: 11px;
  color: rgba(196, 92, 72, 0.85);
  padding: 6px 8px;
  background: rgba(196, 92, 72, 0.08);
  border-radius: 6px;
}

.aiwp-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}

.aiwp-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  font-weight: 500;
  transition: all 0.15s;
}

.aiwp-btn.submit {
  background: rgba(196, 92, 72, 0.2);
  color: inherit;
}

.aiwp-btn.submit:hover:not(:disabled) {
  background: rgba(196, 92, 72, 0.35);
}

.aiwp-btn.submit:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.aiwp-btn.insert {
  background: rgba(184, 151, 61, 0.2);
  color: inherit;
}

.aiwp-btn.insert:hover {
  background: rgba(184, 151, 61, 0.35);
}

.aiwp-btn.stop {
  background: rgba(196, 92, 72, 0.15);
  border: 1px solid rgba(196, 92, 72, 0.3);
  color: inherit;
}

.aiwp-btn.stop:hover {
  background: rgba(196, 92, 72, 0.3);
}

.aiwp-btn.cancel {
  background: transparent;
  color: inherit;
  opacity: 0.5;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.aiwp-btn.cancel:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.04);
}

.aiwp-preview-done {
  font-size: 10px;
  opacity: 0.4;
  margin-top: 4px;
  text-align: right;
}

.stream-cursor {
  animation: blink 0.8s step-end infinite;
}

@keyframes blink {
  50% { opacity: 0; }
}
</style>
