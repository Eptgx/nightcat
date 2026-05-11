<script setup lang="ts">
import { ref, computed } from "vue";
import { useUIStore } from "../../stores/ui";
import { useMemoryStore } from "../../stores/memory";
import { useEditorStore } from "../../stores/editor";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import {
  getPendingBatches,
  getPendingVolumes,
  compressBatchMemory,
  compressVolumeMemory,
} from "../../api/compression/memory-compressor";

defineProps<{ fullscreen?: boolean }>();

const ui = useUIStore();
const memory = useMemoryStore();
const editor = useEditorStore();

const isCompressing = ref(false);
const showError = ref("");
const autoMode = ref(memory.compressionConfig.mode === "auto");

/** 已完成的批次压缩（按时间排序） */
const completedBatches = computed(() =>
  memory.compressedBatchList
    .filter(b => b.status === "done")
    .sort((a, b) => b.compressedAt.localeCompare(a.compressedAt))
);

/** 已完成的卷级压缩（按时间排序） */
const completedVolumes = computed(() =>
  memory.compressedVolumeList
    .filter(v => v.status === "done")
    .sort((a, b) => b.compressedAt.localeCompare(a.compressedAt))
);

// 卡片展开状态
const expandedBatchCards = ref<Set<string>>(new Set());
const expandedVolumeCards = ref<Set<string>>(new Set());

function toggleBatchCard(id: string) {
  const s = expandedBatchCards.value;
  if (s.has(id)) s.delete(id); else s.add(id);
  expandedBatchCards.value = new Set(s);
}

function toggleVolumeCard(id: string) {
  const s = expandedVolumeCards.value;
  if (s.has(id)) s.delete(id); else s.add(id);
  expandedVolumeCards.value = new Set(s);
}

/** 尝试解析 JSON 字符串为可读文本 */
function parseJsonField(val: string): string {
  if (!val) return '';
  try {
    const parsed = JSON.parse(val);
    return typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2);
  } catch {
    return val;
  }
}

// ─── 待压缩列表 ─────────────────────────────

const pendingBatches = computed(() => {
  const totalCh = editor.chapters.length;
  if (totalCh === 0) return [];
  const firstVol = editor.volumes[0];
  if (!firstVol) return [];
  return getPendingBatches(
    totalCh,
    memory.compressedBatchList,
    firstVol.id,
    firstVol.number
  );
});

const pendingVolumes = computed(() => {
  return getPendingVolumes(
    editor.volumes,
    memory.compressedVolumeList,
    memory.compressedBatchList
  );
});

// ─── 进度状态 ─────────────────────────────

const progress = computed(() => memory.compressionProgress);
const isProgressActive = computed(() => progress.value.active);

// ─── 手动压缩 ─────────────────────────────

async function handleCompressBatch(item: {
  batchId: string;
  chapterRange: [number, number];
  volumeId: string;
  volumeNumber: number;
}) {
  if (isCompressing.value) return;
  isCompressing.value = true;
  showError.value = "";

  const batchSteps = [
    "准备提取数据...",
    "正在发送数据给 AI...",
    "AI 正在分析合并中，请稍候...",
    "正在解析返回结果...",
    "正在写入数据库...",
  ];
  memory.updateCompressionProgress({
    active: true,
    type: "batch",
    id: item.batchId,
    label: `压缩第${item.chapterRange[0]}~${item.chapterRange[1]}章记忆`,
    percent: 0,
    step: "准备中...",
    currentStep: 0,
    totalSteps: 5,
    stepList: batchSteps,
  });

  // 收集该 batch 内所有章节的提取数据
  const extractions: any[] = [];
  for (let ch = item.chapterRange[0]; ch <= item.chapterRange[1]; ch++) {
    const extraction = memory.getChapterExtraction(ch);
    if (extraction) extractions.push(extraction);
  }

  const result = await compressBatchMemory(
    item.batchId,
    item.chapterRange,
    extractions,
    item.volumeId,
    item.volumeNumber,
    (p) => {
      const updates: Record<string, any> = {};
      if (p.step) updates.step = p.step;
      if (p.percent !== undefined) updates.percent = p.percent;
      if (p.currentStep !== undefined) updates.currentStep = p.currentStep;
      memory.updateCompressionProgress(updates);
    }
  );

  if (result.success && result.batch) {
    memory.setBatchCompressedMemory(result.batch);
    memory.resetCompressionProgress();
  } else {
    memory.updateCompressionProgress({
      error: result.error,
      step: `失败: ${result.error}`,
    });
    showError.value = result.error ?? "压缩失败";
  }

  isCompressing.value = false;
}

async function handleCompressVolume(item: { volumeId: string; volumeNumber: number }) {
  if (isCompressing.value) return;
  isCompressing.value = true;
  showError.value = "";

  const volSteps = [
    "准备批次浓缩数据...",
    "正在发送整卷记忆给 AI...",
    "AI 正在生成卷摘要中，请稍候...",
    "正在解析卷级结果...",
    "正在写入数据库...",
  ];
  memory.updateCompressionProgress({
    active: true,
    type: "volume",
    id: item.volumeId,
    label: `压缩第${item.volumeNumber}卷记忆`,
    percent: 0,
    step: "准备中...",
    currentStep: 0,
    totalSteps: volSteps.length,
    stepList: volSteps,
  });

  const batches = memory.compressedBatchList.filter(
    (b) => b.volumeId === item.volumeId && b.status === "done"
  );

  const result = await compressVolumeMemory(
    item.volumeId,
    item.volumeNumber,
    batches,
    (p) => {
      const updates: Record<string, any> = {};
      if (p.step) updates.step = p.step;
      if (p.percent !== undefined) updates.percent = p.percent;
      if (p.currentStep !== undefined) updates.currentStep = p.currentStep;
      memory.updateCompressionProgress(updates);
    }
  );

  if (result.success && result.volume) {
    memory.setVolumeCompressedMemory(result.volume);
    memory.resetCompressionProgress();
  } else {
    memory.updateCompressionProgress({
      error: result.error,
      step: `失败: ${result.error}`,
    });
    showError.value = result.error ?? "卷级压缩失败";
  }

  isCompressing.value = false;
}

async function handleCompressAll() {
  if (isCompressing.value) return;
  // 先压缩所有待压缩的 batch
  for (const item of pendingBatches.value) {
    await handleCompressBatch(item);
    if (showError.value) break;
  }
  // 再压缩所有待压缩的卷
  if (!showError.value) {
    for (const item of pendingVolumes.value) {
      await handleCompressVolume(item);
      if (showError.value) break;
    }
  }
}

function dismissError() {
  showError.value = "";
  memory.resetCompressionProgress();
}

function toggleAutoMode() {
  autoMode.value = !autoMode.value;
  memory.updateCompressionConfig({ mode: autoMode.value ? "auto" : "manual" });
}

// ─── 清空 ──────────────────────────────────────────

const showClearConfirm = ref(false);

function clearAllCompressedMemory() {
  for (const id of Object.keys(memory.compressedBatches)) {
    memory.removeBatchCompressedMemory(id);
  }
  for (const id of Object.keys(memory.compressedVolumes)) {
    memory.removeVolumeCompressedMemory(id);
  }
  showClearConfirm.value = false;
}

function formatChapterRange(range: [number, number]): string {
  return `第${range[0]}章 ~ 第${range[1]}章`;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}
</script>

<template>
  <div class="compression-panel" :class="{ fullscreen }" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <!-- 标题栏 -->
    <div class="panel-header">
      <div class="header-left">
        <h3>🧠 记忆压缩</h3>
        <label class="toggle-label">
          <input type="checkbox" :checked="autoMode" @change="toggleAutoMode" />
          <span>自动压缩</span>
        </label>
        <button class="clear-btn" @click="showClearConfirm = true" title="清空所有压缩记忆">🗑️</button>
      </div>
    </div>

    <!-- 进度条 -->
    <div v-if="isProgressActive" class="progress-section" :style="{
      background: ui.currentTheme.colors.surface + '88',
      border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
    }">
      <div class="progress-header">
        <span class="progress-label">{{ progress.label }}</span>
        <span class="progress-percent">{{ progress.percent }}%</span>
      </div>
      <div class="progress-bar-bg">
        <div
          class="progress-bar-fill"
          :class="{ error: progress.error }"
          :style="{ width: progress.percent + '%' }"
        />
      </div>
      <!-- 步骤列表 -->
      <div v-if="progress.stepList && progress.stepList.length > 0" class="cp-steps">
        <div
          v-for="(s, idx) in progress.stepList"
          :key="idx"
          class="cp-step"
          :class="{
            done: idx < progress.currentStep,
            active: idx === progress.currentStep,
            future: idx > progress.currentStep,
          }"
        >
          <span class="cp-step-dot">{{ idx < progress.currentStep ? '✓' : idx === progress.currentStep ? '●' : '○' }}</span>
          <span class="cp-step-label">{{ s }}</span>
        </div>
      </div>
      <div v-else class="progress-step" :class="{ error: progress.error }">
        {{ progress.error ? `❌ ${progress.error}` : progress.step }}
      </div>
      <button v-if="progress.error" class="retry-btn" @click="dismissError">
        关闭
      </button>
    </div>

    <!-- 错误提示 -->
    <div v-if="showError && !isProgressActive" class="error-banner" :style="{
      background: ui.currentTheme.colors.error + '22',
      border: `1px solid ${ui.currentTheme.colors.error}44`,
    }">
      <span>{{ showError }}</span>
      <button class="dismiss-btn" @click="showError = ''">✕</button>
    </div>

    <!-- 待压缩列表 -->
    <div class="compress-sections">
      <!-- Batch 压缩 -->
      <div class="section">
        <div class="section-header">
          <h4>📦 批次压缩（每10章）</h4>
          <button
            v-if="pendingBatches.length > 0 && !isCompressing"
            class="compress-all-btn"
            :style="{ color: ui.currentTheme.colors.primary }"
            @click="handleCompressAll"
          >
            压缩全部
          </button>
        </div>
        <div v-if="pendingBatches.length === 0 && memory.compressedBatchList.length === 0" class="empty-hint">
          暂无章节数据，写完章节并提取记忆后即可压缩
        </div>
        <div v-if="pendingBatches.length === 0 && memory.compressedBatchList.length > 0" class="empty-hint">
          所有 batch 已压缩完成
        </div>
        <div v-for="item in pendingBatches" :key="item.batchId" class="compress-item" :style="{
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        }">
          <div class="item-info">
            <span class="item-name">{{ item.batchId }}</span>
            <span class="item-range">{{ formatChapterRange(item.chapterRange) }}</span>
          </div>
          <button
            class="compress-btn"
            :disabled="isCompressing"
            :style="{
              color: ui.currentTheme.colors.primary,
              border: `1px solid ${ui.currentTheme.colors.primary}44`,
            }"
            @click="handleCompressBatch(item)"
          >
            {{ isCompressing && memory.compressionProgress.id === item.batchId ? '压缩中...' : '压缩' }}
          </button>
        </div>
      </div>

      <!-- 卷级压缩 -->
      <div class="section">
        <div class="section-header">
          <h4>📚 卷级压缩</h4>
        </div>
        <div v-if="pendingVolumes.length === 0 && memory.compressedVolumeList.length === 0" class="empty-hint">
          需要先完成批次压缩
        </div>
        <div v-if="pendingVolumes.length === 0 && memory.compressedVolumeList.length > 0" class="empty-hint">
          所有卷已压缩完成
        </div>
        <div v-for="item in pendingVolumes" :key="item.volumeId" class="compress-item" :style="{
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        }">
          <div class="item-info">
            <span class="item-name">第{{ item.volumeNumber }}卷</span>
            <span class="item-range">所有 batch 已就绪</span>
          </div>
          <button
            class="compress-btn"
            :disabled="isCompressing"
            :style="{
              color: ui.currentTheme.colors.primary,
              border: `1px solid ${ui.currentTheme.colors.primary}44`,
            }"
            @click="handleCompressVolume(item)"
          >
            {{ isCompressing && memory.compressionProgress.id === item.volumeId ? '压缩中...' : '压缩' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 已完成的压缩记录 -->
    <div class="history-section">
      <h4>📋 压缩历史</h4>
      <div v-if="memory.compressedBatchList.length === 0 && memory.compressedVolumeList.length === 0" class="empty-hint">
        暂无压缩记录
      </div>

      <div v-if="memory.compressedBatchList.length > 0" class="history-group">
        <div class="history-group-title">批次压缩</div>
        <div v-for="batch in memory.compressedBatchList" :key="batch.batchId" class="history-item" :style="{
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        }">
          <div class="history-info">
            <span class="history-name">{{ batch.batchId }}</span>
            <span class="history-range">{{ formatChapterRange(batch.chapterRange) }}</span>
            <span class="history-status" :class="batch.status">{{ statusText(batch.status) }}</span>
          </div>
          <div class="history-meta">
            <span v-if="batch.status === 'done'">{{ timeAgo(batch.compressedAt) }}</span>
            <span v-if="batch.error" class="history-error" :style="{ color: ui.currentTheme.colors.error }">⚠️ {{ batch.error }}</span>
          </div>
        </div>
      </div>

      <div v-if="memory.compressedVolumeList.length > 0" class="history-group">
        <div class="history-group-title">卷级压缩</div>
        <div v-for="vol in memory.compressedVolumeList" :key="vol.volumeId" class="history-item" :style="{
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        }">
          <div class="history-info">
            <span class="history-name">第{{ vol.volumeNumber }}卷</span>
            <span class="history-range">{{ vol.batchIds.length }} 个 batch</span>
            <span class="history-status" :class="vol.status">{{ statusText(vol.status) }}</span>
          </div>
          <div class="history-meta">
            <span v-if="vol.status === 'done'">{{ timeAgo(vol.compressedAt) }}</span>
            <span v-if="vol.error" class="history-error" :style="{ color: ui.currentTheme.colors.error }">⚠️ {{ vol.error }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ═══════════ 压缩记忆内容卡片 ═══════════ -->
    <div class="cards-section">
      <h4>📖 压缩记忆内容</h4>
      <div v-if="completedBatches.length === 0 && completedVolumes.length === 0" class="empty-hint">
        暂无已完成的压缩记忆
      </div>

      <!-- 批次压缩卡片 -->
      <div v-if="completedBatches.length > 0" class="cards-group">
        <div class="cards-group-title">批次压缩记忆</div>
        <div
          v-for="batch in completedBatches"
          :key="batch.batchId"
          class="memory-card"
          :style="{
            background: ui.currentTheme.glass?.card || ui.currentTheme.colors.surface + '44',
            border: '1px solid ' + ui.currentTheme.colors.borderGlass,
          }"
        >
          <div class="memory-card-header" @click="toggleBatchCard(batch.batchId)">
            <div class="memory-card-title">
              <span class="memory-card-name">{{ batch.batchId }}</span>
              <span class="memory-card-range">{{ formatChapterRange(batch.chapterRange) }}</span>
            </div>
            <span class="memory-card-toggle">{{ expandedBatchCards.has(batch.batchId) ? '▼' : '▶' }}</span>
          </div>
          <div v-if="expandedBatchCards.has(batch.batchId)" class="memory-card-body">
            <div v-if="batch.summary" class="memory-card-field">
              <span class="field-label">📝 章节摘要</span>
              <p class="field-value">{{ parseJsonField(batch.summary) }}</p>
            </div>
            <div v-if="batch.characters" class="memory-card-field">
              <span class="field-label">👤 角色动态</span>
              <p class="field-value">{{ parseJsonField(batch.characters) }}</p>
            </div>
            <div v-if="batch.events" class="memory-card-field">
              <span class="field-label">🔗 事件动态</span>
              <p class="field-value">{{ parseJsonField(batch.events) }}</p>
            </div>
            <div v-if="batch.foreshadowing" class="memory-card-field">
              <span class="field-label">🔮 伏笔追踪</span>
              <p class="field-value">{{ parseJsonField(batch.foreshadowing) }}</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 卷级压缩卡片 -->
      <div v-if="completedVolumes.length > 0" class="cards-group">
        <div class="cards-group-title">卷级压缩记忆</div>
        <div
          v-for="vol in completedVolumes"
          :key="vol.volumeId"
          class="memory-card"
          :style="{
            background: ui.currentTheme.glass?.card || ui.currentTheme.colors.surface + '44',
            border: '1px solid ' + ui.currentTheme.colors.borderGlass,
          }"
        >
          <div class="memory-card-header" @click="toggleVolumeCard(vol.volumeId)">
            <div class="memory-card-title">
              <span class="memory-card-name">第{{ vol.volumeNumber }}卷</span>
              <span class="memory-card-range">{{ vol.batchIds.length }} 个 batch</span>
            </div>
            <span class="memory-card-toggle">{{ expandedVolumeCards.has(vol.volumeId) ? '▼' : '▶' }}</span>
          </div>
          <div v-if="expandedVolumeCards.has(vol.volumeId)" class="memory-card-body">
            <div v-if="vol.overallSummary" class="memory-card-field">
              <span class="field-label">📖 整卷剧情概要</span>
              <p class="field-value">{{ parseJsonField(vol.overallSummary) }}</p>
            </div>
            <div v-if="vol.characterArcs" class="memory-card-field">
              <span class="field-label">👤 角色成长弧光</span>
              <p class="field-value">{{ parseJsonField(vol.characterArcs) }}</p>
            </div>
            <div v-if="vol.keyEvents" class="memory-card-field">
              <span class="field-label">🔑 关键事件链</span>
              <p class="field-value">{{ parseJsonField(vol.keyEvents) }}</p>
            </div>
            <div v-if="vol.causalGraph" class="memory-card-field">
              <span class="field-label">🔗 因果图摘要</span>
              <p class="field-value">{{ parseJsonField(vol.causalGraph) }}</p>
            </div>
            <div v-if="vol.worldSettings" class="memory-card-field">
              <span class="field-label">🌍 世界观设定</span>
              <p class="field-value">{{ parseJsonField(vol.worldSettings) }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <ConfirmDialog
    :visible="showClearConfirm"
    title="清空压缩记忆"
    message="确定要清空所有压缩记忆吗？包括所有 batch 和卷级压缩结果。此操作不可撤销。"
    confirmText="确认清空"
    cancelText="取消"
    :danger="true"
    @confirm="clearAllCompressedMemory"
    @cancel="showClearConfirm = false"
  />
</template>

<script lang="ts">
function statusText(status: string): string {
  switch (status) {
    case "done": return "✅ 已完成";
    case "pending": return "⏳ 待压缩";
    case "compressing": return "🔄 压缩中";
    case "error": return "❌ 失败";
    default: return status;
  }
}
</script>

<style scoped>
.compression-panel {
  padding: 16px;
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.compression-panel.fullscreen {
  padding: 24px 32px;
}
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.panel-header h3 {
  margin: 0;
  font-size: 15px;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.clear-btn {
  width: 28px; height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.08);
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.5;
  transition: all 0.15s;
  flex-shrink: 0;
}
.clear-btn:hover {
  opacity: 1;
  background: rgba(196,92,72,0.15);
}
.toggle-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
  opacity: 0.8;
}
.toggle-label input {
  accent-color: #c45c48;
}

/* 进度条 */
.progress-section {
  padding: 12px;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.progress-header {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
}
.progress-label {
  font-weight: 600;
}
.progress-percent {
  opacity: 0.6;
}
.progress-bar-bg {
  height: 6px;
  border-radius: 3px;
  background: rgba(255,255,255,0.08);
  overflow: hidden;
}
.progress-bar-fill {
  height: 100%;
  border-radius: 3px;
  background: #c45c48;
  transition: width 0.3s ease;
}
.progress-bar-fill.error {
  background: #e53935;
}
.progress-step {
  font-size: 11px;
  opacity: 0.7;
}
.progress-step.error {
  opacity: 1;
  color: #e53935;
}

/* 步骤列表 */
.cp-steps {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 0;
}
.cp-step {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  transition: all 0.2s;
}
.cp-step.future {
  opacity: 0.3;
}
.cp-step.done {
  opacity: 0.75;
}
.cp-step.active {
  opacity: 1;
  font-weight: 600;
}
.cp-step-dot {
  width: 14px;
  text-align: center;
  font-size: 10px;
  flex-shrink: 0;
}
.cp-step-label {
  line-height: 1.3;
}

.retry-btn {
  align-self: flex-end;
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.15);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
}
.retry-btn:hover {
  background: rgba(255,255,255,0.08);
}

/* 错误提示 */
.error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
}
.dismiss-btn {
  width: 20px; height: 20px;
  border-radius: 4px;
  border: none;
  background: transparent;
  cursor: pointer;
  color: inherit;
  font-size: 12px;
}

/* 压缩区域 */
.compress-sections {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.section-header h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.compress-all-btn {
  padding: 2px 10px;
  border-radius: 6px;
  border: 1px solid currentColor;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  opacity: 0.8;
}
.compress-all-btn:hover {
  opacity: 1;
}
.compress-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
}
.item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.item-name {
  font-size: 13px;
  font-weight: 600;
}
.item-range {
  font-size: 11px;
  opacity: 0.6;
}
.compress-btn {
  padding: 4px 14px;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}
.compress-btn:hover:not(:disabled) {
  background: rgba(196,92,72,0.1);
}
.compress-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* 空状态 */
.empty-hint {
  font-size: 12px;
  opacity: 0.4;
  padding: 8px 0;
}

/* 历史记录 */
.history-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.history-section h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.history-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history-group-title {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.5;
  padding: 4px 0;
}
.history-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-radius: 6px;
}
.history-info {
  display: flex;
  align-items: center;
  gap: 8px;
}
.history-name {
  font-size: 12px;
  font-weight: 600;
}
.history-range {
  font-size: 11px;
  opacity: 0.5;
}
.history-status {
  font-size: 11px;
}
.history-status.error {
  color: #e53935;
}
.history-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  opacity: 0.5;
}
.history-error {
  font-size: 11px;
}

/* 压缩记忆内容卡片 */
.cards-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cards-section h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.cards-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cards-group-title {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.5;
  padding: 4px 0;
}
.memory-card {
  border-radius: 10px;
  overflow: hidden;
}
.memory-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  cursor: pointer;
  transition: background 0.15s;
  user-select: none;
}
.memory-card-header:hover {
  background: rgba(255,255,255,0.04);
}
.memory-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
}
.memory-card-name {
  font-size: 12px;
  font-weight: 600;
}
.memory-card-range {
  font-size: 11px;
  opacity: 0.5;
}
.memory-card-toggle {
  font-size: 10px;
  opacity: 0.4;
}
.memory-card-body {
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.memory-card-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.field-label {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.7;
}
.field-value {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  opacity: 0.85;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
