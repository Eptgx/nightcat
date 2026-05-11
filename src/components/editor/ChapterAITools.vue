<script setup lang="ts">
import { useUIStore } from "../../stores/ui";

defineProps<{
  showOutline: boolean;
  showReview: boolean;
  showExtraction: boolean;
  outlineContent: string;
  reviewContent: string;
  extractionReport: object | null;
  extractionProgress: { step: number; label: string; percent: number };
  loading: boolean;
}>();

defineEmits<{
  (e: "close-outline"): void;
  (e: "close-review"): void;
  (e: "close-extraction"): void;
}>();

const ui = useUIStore();

const EXTRACTION_STEPS = [
  { step: 0, label: "准备提取..." },
  { step: 1, label: "正在提取角色动态..." },
  { step: 2, label: "正在提取事件动态..." },
  { step: 3, label: "正在提取章节摘要..." },
  { step: 4, label: "正在提取伏笔追踪..." },
  { step: 5, label: "正在建立角色关联..." },
  { step: 6, label: "正在建立因果关联..." },
  { step: 7, label: "正在建立伏笔关联..." },
  { step: 8, label: "正在写入数据库..." },
  { step: 9, label: "提取已完成" },
];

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
    .replace(/^【(.+)】/gm, "<h4>【$1】</h4>")
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br>");
  return `<p>${html}</p>`;
}
</script>

<template>
  <Teleport to="body">
    <!-- Outline Panel -->
    <Transition name="panel-slide">
      <div
        v-if="showOutline"
        class="ch-tool-overlay"
        @mousedown.self="$emit('close-outline')"
      >
        <div
          class="ch-tool-panel"
          :style="{
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
            background: ui.currentTheme.colors.surface,
            border: `1px solid ${ui.currentTheme.colors.border}`,
          }"
        >
          <div class="cht-header">
            <span class="cht-title">📋 大纲</span>
            <button class="cht-close" @click="$emit('close-outline')">✕</button>
          </div>
          <div class="cht-body">
            <div v-if="loading && !outlineContent" class="cht-loading">正在生成大纲...</div>
            <div
              v-else-if="outlineContent"
              class="cht-markdown"
              v-html="renderMarkdown(outlineContent)"
            />
            <div v-else class="cht-empty">点击「生成大纲」开始分析</div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Review Panel -->
    <Transition name="panel-slide">
      <div
        v-if="showReview"
        class="ch-tool-overlay"
        @mousedown.self="$emit('close-review')"
      >
        <div
          class="ch-tool-panel"
          :style="{
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
            background: ui.currentTheme.colors.surface,
            border: `1px solid ${ui.currentTheme.colors.border}`,
          }"
        >
          <div class="cht-header">
            <span class="cht-title">📝 AI 章评</span>
            <button class="cht-close" @click="$emit('close-review')">✕</button>
          </div>
          <div class="cht-body">
            <div v-if="loading && !reviewContent" class="cht-loading">正在分析章节...</div>
            <div
              v-else-if="reviewContent"
              class="cht-markdown"
              v-html="renderMarkdown(reviewContent)"
            />
            <div v-else class="cht-empty">点击「AI 章评」开始分析</div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Extraction Panel -->
    <Transition name="panel-slide">
      <div
        v-if="showExtraction"
        class="ch-tool-overlay"
        @mousedown.self="loading && !extractionReport ? undefined : $emit('close-extraction')"
      >
        <div
          class="ch-tool-panel"
          :style="{
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
            background: ui.currentTheme.colors.surface,
            border: `1px solid ${ui.currentTheme.colors.border}`,
          }"
        >
          <div class="cht-header">
            <span class="cht-title">🧠 提取记忆</span>
            <button
              v-if="!loading || extractionReport"
              class="cht-close"
              @click="$emit('close-extraction')"
            >✕</button>
          </div>
          <div class="cht-body">
            <div v-if="loading && !extractionReport" class="extraction-progress">
              <div class="progress-steps">
                <div
                  v-for="s in EXTRACTION_STEPS"
                  :key="s.step"
                  class="progress-step"
                  :class="{
                    active: s.step === extractionProgress.step,
                    done: s.step < extractionProgress.step,
                    future: s.step > extractionProgress.step
                  }"
                >
                  <span class="step-dot">{{ s.step < extractionProgress.step ? '✓' : s.step === extractionProgress.step ? '●' : '○' }}</span>
                  <span class="step-label">{{ s.label }}</span>
                </div>
              </div>
              <div class="progress-bar-track">
                <div class="progress-bar-fill" :style="{ width: extractionProgress.percent + '%' }" />
                <span class="progress-bar-text">{{ extractionProgress.percent }}%</span>
              </div>
            </div>

            <div v-else-if="extractionReport && (extractionReport as any).success" class="extraction-result">
              <div class="extr-chapter-info">
                第{{ (extractionReport as any).chapterNumber }}章 · {{ (extractionReport as any).chapterTitle }}
              </div>
              <div class="extr-success-badge">✅ 提取成功</div>
              <div class="extr-stats-grid">
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.charactersExtracted ?? 0 }}</span>
                  <span class="extr-stat-label">角色动态</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.eventsExtracted ?? 0 }}</span>
                  <span class="extr-stat-label">事件动态</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.foreshadowingsTracked ?? 0 }}</span>
                  <span class="extr-stat-label">伏笔追踪</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.timelineUpdated ? '✓' : '—' }}</span>
                  <span class="extr-stat-label">时间轴</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.causalityUpdated ? '✓' : '—' }}</span>
                  <span class="extr-stat-label">因果图</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.characterLinks ?? 0 }}</span>
                  <span class="extr-stat-label">角色关联</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.causalityLinks ?? 0 }}</span>
                  <span class="extr-stat-label">因果关联</span>
                </div>
                <div class="extr-stat">
                  <span class="extr-stat-value">{{ (extractionReport as any).stats?.foreshadowingLinks ?? 0 }}</span>
                  <span class="extr-stat-label">伏笔关联</span>
                </div>
              </div>
              <div v-if="(extractionReport as any).compressionApplied" class="extr-compression-badge">
                📦 已压缩 {{ (extractionReport as any).compressionRecordCount }} 个章节
              </div>
              <div class="extr-note">记忆已更新至五维矩阵。</div>
            </div>

            <div v-else-if="extractionReport && !(extractionReport as any).success" class="extraction-result">
              <div class="extr-chapter-info">
                第{{ (extractionReport as any).chapterNumber }}章 · {{ (extractionReport as any).chapterTitle }}
              </div>
              <div class="extr-error-badge">❌ 提取失败</div>
              <div class="extr-error-message">
                {{ (extractionReport as any).error || '未知错误' }}
              </div>
            </div>

            <div v-else class="cht-empty">点击「提取记忆」开始分析本章节</div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ch-tool-overlay {
  position: fixed;
  inset: 0;
  z-index: 2600;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.3);
}

.ch-tool-panel {
  width: 560px;
  max-height: 70vh;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.3);
}

.cht-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.cht-title {
  font-size: 15px;
  font-weight: 600;
}

.cht-close {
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

.cht-close:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

.cht-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px;
}

.cht-loading {
  text-align: center;
  opacity: 0.5;
  padding: 32px;
  font-size: 13px;
}

.cht-empty {
  text-align: center;
  opacity: 0.35;
  padding: 32px;
  font-size: 13px;
}

.cht-markdown {
  font-size: 13px;
  line-height: 1.7;
}

.cht-markdown :deep(p) {
  margin: 0.4em 0;
}

.cht-markdown :deep(h2),
.cht-markdown :deep(h3),
.cht-markdown :deep(h4) {
  margin: 0.6em 0 0.3em;
  font-weight: 600;
}

.cht-markdown :deep(h2) { font-size: 1.15em; }
.cht-markdown :deep(h3) { font-size: 1.05em; }
.cht-markdown :deep(h4) { font-size: 1em; }

.cht-markdown :deep(strong) { font-weight: 700; }
.cht-markdown :deep(em) { font-style: italic; }

.cht-markdown :deep(code) {
  background: rgba(255, 255, 255, 0.08);
  padding: 1px 4px;
  border-radius: 3px;
  font-size: 0.9em;
}

.cht-markdown :deep(pre) {
  background: rgba(0, 0, 0, 0.2);
  padding: 8px 12px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 0.4em 0;
}

.cht-markdown :deep(pre code) {
  background: none;
  padding: 0;
}

.cht-markdown :deep(blockquote) {
  border-left: 2px solid rgba(196, 92, 72, 0.3);
  padding-left: 0.6em;
  margin: 0.3em 0;
  opacity: 0.85;
}

.cht-markdown :deep(li) {
  margin: 0.15em 0 0.15em 1.2em;
  list-style-type: disc;
}

.cht-markdown :deep(hr) {
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin: 0.5em 0;
}

/* Extraction panel styles */
.extraction-result {
  padding: 4px 0;
}
.extr-chapter-info {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 12px;
  opacity: 0.8;
}
.extr-success-badge,
.extr-error-badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
  margin-bottom: 16px;
}
.extr-success-badge {
  background: rgba(76, 175, 80, 0.15);
  color: #66bb6a;
}
.extr-error-badge {
  background: rgba(244, 67, 54, 0.15);
  color: #ef5350;
}
.extr-stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}
.extr-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}
.extr-stat-value {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.2;
}
.extr-stat-label {
  font-size: 11px;
  opacity: 0.6;
  margin-top: 4px;
}
.extr-error-message {
  font-size: 12px;
  opacity: 0.8;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgba(244, 67, 54, 0.08);
  line-height: 1.5;
}
.extr-note {
  font-size: 11px;
  opacity: 0.5;
  text-align: center;
  margin-top: 8px;
}
.extr-compression-badge {
  font-size: 11px;
  text-align: center;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(74, 111, 165, 0.15);
  color: #7ba0d0;
  margin: 8px 0 0;
}

/* Extraction progress bar */
.extraction-progress {
  padding: 8px 4px;
}
.progress-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 16px;
}
.progress-step {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  opacity: 0.35;
  transition: all 0.3s ease;
}
.progress-step.active {
  opacity: 1;
  font-weight: 600;
}
.progress-step.done {
  opacity: 0.7;
}
.step-dot {
  width: 16px;
  text-align: center;
  font-size: 11px;
  flex-shrink: 0;
}
.step-label {
  line-height: 1.3;
}
.progress-bar-track {
  height: 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  position: relative;
}
.progress-bar-fill {
  height: 100%;
  border-radius: 3px;
  background: linear-gradient(90deg, #c45c48, #e8927c);
  transition: width 0.5s ease;
}
.progress-bar-text {
  position: absolute;
  right: 0;
  top: -16px;
  font-size: 10px;
  opacity: 0.5;
}

.panel-slide-enter-active,
.panel-slide-leave-active {
  transition: opacity 0.15s ease;
}

.panel-slide-enter-from,
.panel-slide-leave-to {
  opacity: 0;
}
</style>
