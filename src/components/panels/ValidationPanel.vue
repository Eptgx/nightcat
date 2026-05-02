<script setup lang="ts">
import { computed, ref } from "vue";
import { useUIStore } from "../../stores/ui";
import { useValidationStore } from "../../stores/validation";
import { useEditorStore } from "../../stores/editor";
import type {
  ValidationIssue,
  ValidationLayer,
  ValidationSeverity,
} from "../../types/validation";
import ConfirmDialog from "../common/ConfirmDialog.vue";

defineProps<{ fullscreen?: boolean }>();

const ui = useUIStore();
const v = useValidationStore();

// ─── 标签页切换 ────────────────────────────────────

type TabId = "overview" | "issues" | "history";
const activeTab = ref<TabId>("overview");

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: "overview", label: "状态总览", icon: "📊" },
  { id: "issues", label: "异常列表", icon: "⚠️" },
  { id: "history", label: "校验历史", icon: "📋" },
];

// ─── 状态总览计算 ──────────────────────────────────

const layerStatus = computed(() => [
  {
    id: "layer1" as ValidationLayer,
    label: "Layer 1 · 本地实时校验",
    icon: "⚡",
    enabled: v.config.layer1.enabled,
    description: "标点匹配、角色名拼写、字数阈值、输入防抖",
    implementing: true,
    issues: v.issuesByLayer.layer1,
  },
  {
    id: "layer2" as ValidationLayer,
    label: "Layer 2 · 后台自动校验",
    icon: "🔄",
    enabled: v.config.layer2.enabled,
    description: "场景结束检测、停顿超时、保存触发、章节切换",
    implementing: true,
    issues: v.issuesByLayer.layer2,
  },
  {
    id: "layer3" as ValidationLayer,
    label: "Layer 3 · 手动深度校验",
    icon: "🛡️",
    enabled: true,
    description: "角色宪法校验、AI 五维交叉验证（点击一键校验运行）",
    implementing: false,
    issues: v.issuesByLayer.layer3,
  },
]);

function layerHealthIcon(enabled: boolean, issues: ValidationIssue[]): string {
  if (!enabled) return "⚪";
  if (issues.some((i) => i.severity === "error")) return "🔴";
  if (issues.some((i) => i.severity === "warning")) return "🟡";
  return "🟢";
}

// ─── 异常列表筛选 ──────────────────────────────────

type SevFilter = "all" | "error" | "warning" | "info";
const severityFilter = ref<SevFilter>("all");

const severityFilters: { id: SevFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "error", label: "错误" },
  { id: "warning", label: "警告" },
  { id: "info", label: "建议" },
];

const filteredIssues = computed(() => {
  let items = v.activeIssues;
  if (severityFilter.value !== "all") {
    items = items.filter((i) => i.severity === severityFilter.value);
  }
  return items;
});

const groupedIssues = computed(() => {
  const groups: Record<string, ValidationIssue[]> = {};
  for (const item of filteredIssues.value) {
    const key = item.layer;
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  }
  const priority = ["layer3", "layer2", "layer1"];
  const sorted: Record<string, ValidationIssue[]> = {};
  for (const key of priority) {
    if (groups[key]) sorted[key] = groups[key];
  }
  return sorted;
});

const issuesEmpty = computed(() => filteredIssues.value.length === 0);

// ─── 历史 ──────────────────────────────────────────

const historyEmpty = computed(() => v.reports.length === 0);

const expandedReport = ref<string | null>(null);

function toggleReport(id: string) {
  expandedReport.value = expandedReport.value === id ? null : id;
}

function severityBadge(sev: ValidationSeverity): { label: string; color: string } {
  const colors: Record<ValidationSeverity, string> = {
    error: "#c4533a",
    warning: "#b8943d",
    info: "#4a7a9c",
  };
  const labels: Record<ValidationSeverity, string> = {
    error: "错误",
    warning: "警告",
    info: "建议",
  };
  return { label: labels[sev], color: colors[sev] };
}

function dimensionLabel(dim: string): string {
  const labels: Record<string, string> = {
    character: "角色",
    timeline: "时间轴",
    causality: "因果",
    foreshadowing: "伏笔",
    world: "世界观",
    ai: "AI",
  };
  return labels[dim] ?? dim;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}:${d.getSeconds().toString().padStart(2, "0")}`;
}

function navigateToIssue(issue: ValidationIssue) {
  if (issue.location?.chapter) {
    const chapterNum = Number(issue.location.chapter);
    const editorStore = useEditorStore();
    const found = editorStore.chapters.find((c) => c.number === chapterNum);
    if (found) {
      editorStore.navigateToChapter(chapterNum);
      // 退出全屏或收起底部面板，以便看到编辑器
      if (ui.isFullscreen) {
        ui.exitFullscreen();
      } else if (ui.bottomPanelExpanded) {
        ui.toggleBottomPanel();
      }
    }
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ─── ConfirmDialog ─────────────────────────────────

const confirmDialog = ref({ visible: false, message: "", onConfirm: () => {} });

function handleClearHistory() {
  confirmDialog.value = {
    visible: true,
    message: "确定清除所有校验历史记录吗？此操作不可撤销。",
    onConfirm: () => {
      v.clearHistory();
      confirmDialog.value.visible = false;
    },
  };
}

// ─── 清空全部确认 ──────────────────────────────────
const showClearAllConfirm = ref(false);

function clearAllValidation() {
  try {
    v.clearIssues();
    v.clearHistory();
    v.layer1Issues = [];
    v.layer2Issues = [];
  } finally {
    showClearAllConfirm.value = false;
  }
}
</script>

<template>
  <div
    class="validation-panel"
    :class="{ fullscreen }"
    :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }"
  >
    <!-- 统计栏 -->
    <div
      class="stats-bar"
      :style="{
        borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        background: ui.currentTheme.glass.card,
      }"
    >
      <div class="stat-item">
        <span class="stat-icon">🛡️</span>
        <span><strong>{{ v.overviewStats.total }}</strong> 问题</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item" :style="{ color: ui.currentTheme.colors.error }">
        <span>🔴</span>
        <span><strong>{{ v.overviewStats.errors }}</strong> 错误</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item" :style="{ color: ui.currentTheme.colors.warning }">
        <span>🟡</span>
        <span><strong>{{ v.overviewStats.warnings }}</strong> 警告</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item" :style="{ color: ui.currentTheme.colors.info }">
        <span>🔵</span>
        <span><strong>{{ v.overviewStats.infos }}</strong> 建议</span>
      </div>
      <button class="clear-btn" @click="showClearAllConfirm = true" title="清空所有校验数据">🗑️</button>
    </div>

    <!-- 标签栏 -->
    <div
      class="tab-bar"
      :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="tab-btn"
        :class="{ active: activeTab === tab.id }"
        @click="activeTab = tab.id"
      >
        <span>{{ tab.icon }}</span>
        <span>{{ tab.label }}</span>
      </button>
    </div>

    <!-- 标签内容 -->
    <div class="tab-content">

      <!-- ──────── 状态总览 ──────── -->
      <div v-if="activeTab === 'overview'" class="scroll-area">
        <!-- 三层状态卡片 -->
        <div class="layer-grid">
          <div
            v-for="layer in layerStatus"
            :key="layer.id"
            class="layer-card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="layer-header">
              <span class="layer-icon">{{ layer.icon }}</span>
              <span class="layer-label">{{ layer.label }}</span>
            </div>
            <div class="layer-indicator">
              <span class="layer-dot">{{ layerHealthIcon(layer.enabled, layer.issues) }}</span>
              <span class="layer-status" :style="{ color: ui.currentTheme.colors.textMuted }">
                {{ layer.enabled ? (layer.issues.length > 0 ? `${layer.issues.length} 个问题` : '运行正常') : '已禁用' }}
              </span>
            </div>
            <div class="layer-desc" :style="{ color: ui.currentTheme.colors.textMuted }">{{ layer.description }}</div>
            <div v-if="layer.implementing" class="layer-badge" :style="{ color: ui.currentTheme.colors.textMuted }">引擎开发中</div>
          </div>
        </div>

        <!-- 一键深度校验 -->
        <div
          class="deep-validation-section"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <div class="deep-validation-info">
            <div class="deep-validation-title">🛡️ 一键深度校验</div>
            <div class="deep-validation-desc" :style="{ color: ui.currentTheme.colors.textMuted }">
              对所有角色执行宪法/状态/历史三层校验，生成一致性报告
            </div>
          </div>
          <button
            class="deep-validation-btn"
            :disabled="v.deepValidationRunning"
            :style="{
              background: v.deepValidationRunning ? ui.currentTheme.colors.textMuted + '44' : ui.currentTheme.colors.primary + '33',
              color: ui.currentTheme.colors.text,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
            @click="v.runDeepValidation()"
          >
            <span v-if="v.deepValidationRunning" class="btn-spinner">⏳</span>
            <span v-else>🛡️</span>
            <span>{{ v.deepValidationRunning ? '校验中...' : '一键深度校验' }}</span>
          </button>
        </div>

        <!-- 摘要统计 -->
        <div
          v-if="v.overviewStats.total > 0"
          class="summary-section"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <div class="summary-title">📊 维度分布</div>
          <div class="summary-grid">
            <div
              v-for="(count, dim) in v.overviewStats.byDimension"
              :key="dim"
              class="summary-item"
              :style="{ color: ui.currentTheme.colors.textMuted }"
            >
              <span class="summary-dim">{{ dimensionLabel(dim) }}</span>
              <span class="summary-count" :style="{ color: count > 0 ? ui.currentTheme.colors.text : ui.currentTheme.colors.textMuted }">{{ count }}</span>
            </div>
          </div>
        </div>

        <!-- AI 校验结果 -->
        <div
          v-if="v.lastDeepValidation?.aiSummary"
          class="ai-summary-section"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <div class="ai-summary-title">🤖 AI 校验总结</div>
          <div class="ai-summary-text" :style="{ color: ui.currentTheme.colors.textMuted }">
            {{ v.lastDeepValidation.aiSummary }}
          </div>
        </div>

        <!-- 空状态 -->
        <div
          v-if="v.overviewStats.total === 0 && !v.deepValidationRunning"
          class="empty-state"
          :style="{ color: ui.currentTheme.colors.textMuted }"
        >
          <div class="empty-icon">🛡️</div>
          <p>暂无校验数据</p>
          <p class="sub">点击「一键深度校验」运行 AI 全量五维分析</p>
        </div>
      </div>

      <!-- ──────── 异常列表 ──────── -->
      <div v-if="activeTab === 'issues'" class="scroll-area">
        <template v-if="!issuesEmpty">
          <!-- 筛选栏 -->
          <div
            class="filter-bar"
            :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
          >
            <button
              v-for="f in severityFilters"
              :key="f.id"
              class="filter-btn"
              :class="{ active: severityFilter === f.id }"
              :style="severityFilter === f.id ? {
                background: ui.currentTheme.colors.primary + '22',
                color: ui.currentTheme.colors.text,
              } : { color: ui.currentTheme.colors.textMuted }"
              @click="severityFilter = f.id"
            >{{ f.label }}</button>
            <button
              class="filter-btn clear-all"
              :style="{ color: ui.currentTheme.colors.textMuted }"
              @click="v.clearIssues()"
            >🗑️ 清除全部</button>
          </div>

          <!-- 分组列表 -->
          <div
            v-for="(items, layer) in groupedIssues"
            :key="layer"
            class="issue-group"
          >
            <div class="issue-group-header" :style="{ color: ui.currentTheme.colors.textMuted }">
              <span>{{ { layer1: 'Layer 1 · 实时校验', layer2: 'Layer 2 · 后台校验', layer3: 'Layer 3 · 深度校验' }[layer as ValidationLayer] || layer }}</span>
              <span class="issue-group-count">({{ items.length }})</span>
            </div>
            <div
              v-for="issue in items"
              :key="issue.id"
              class="issue-card"
              :style="{
                background: ui.currentTheme.glass.card,
                border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              }"
            >
              <div
                class="issue-severity-bar"
                :style="{ background: severityBadge(issue.severity).color }"
              />
              <div class="issue-content">
                <div class="issue-title-row">
                  <span
                    class="issue-severity-badge"
                    :style="{
                      background: severityBadge(issue.severity).color + '22',
                      color: severityBadge(issue.severity).color,
                      border: `1px solid ${severityBadge(issue.severity).color}44`,
                    }"
                  >{{ severityBadge(issue.severity).label }}</span>
                  <span
                    class="issue-layer-badge"
                    :style="{ color: ui.currentTheme.colors.textMuted }"
                  >{{ issue.layer.toUpperCase() }}</span>
                  <span
                    class="issue-dim-badge"
                    :style="{ color: ui.currentTheme.colors.textMuted }"
                  >{{ dimensionLabel(issue.dimension) }}</span>
                </div>
                <div class="issue-title">{{ issue.title }}</div>
                <div class="issue-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                  <span>{{ formatDate(issue.timestamp) }}</span>
                  <span v-if="issue.location?.chapter"> · 📖 第{{ issue.location.chapter }}章</span>
                </div>
              </div>
              <div class="issue-actions">
                <button
                  v-if="issue.location?.chapter"
                  class="issue-action-btn"
                  :style="{ color: ui.currentTheme.colors.textMuted }"
                  title="跳转到章节"
                  @click.stop="navigateToIssue(issue)"
                >📍</button>
                <button
                  class="issue-action-btn"
                  :style="{ color: ui.currentTheme.colors.textMuted }"
                  title="忽略"
                  @click.stop="v.dismissIssue(issue.id)"
                >✕</button>
              </div>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">✅</div>
          <p>没有发现问题</p>
          <p class="sub">运行一键深度校验来检查五维一致性</p>
          <button
            class="empty-action-btn"
            :style="{
              background: ui.currentTheme.colors.primary + '33',
              color: ui.currentTheme.colors.text,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
            @click="activeTab = 'overview'"
          >🛡️ 去校验</button>
        </div>
      </div>

      <!-- ──────── 校验历史 ──────── -->
      <div v-if="activeTab === 'history'" class="scroll-area">
        <template v-if="!historyEmpty">
          <div class="history-toolbar">
            <span class="history-count" :style="{ color: ui.currentTheme.colors.textMuted }">共 {{ v.reports.length }} 次校验</span>
            <div class="history-toolbar-actions">
              <button
                v-if="v.reports.length > 0"
                class="history-export-btn"
                :style="{ color: ui.currentTheme.colors.textMuted }"
                title="导出最新报告"
                @click="v.exportReport()"
              >📥 导出</button>
              <button
                class="history-clear-btn"
                :style="{ color: ui.currentTheme.colors.textMuted }"
                @click="handleClearHistory"
              >🗑️ 清除全部</button>
            </div>
          </div>
          <div
            v-for="report in v.reports"
            :key="report.id"
            class="history-card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="history-card-header" @click="toggleReport(report.id)">
              <div class="history-card-left">
                <span class="history-layer-icon">{{ { layer1: '⚡', layer2: '🔄', layer3: '🛡️' }[report.layer] || '🛡️' }}</span>
                <div class="history-card-info">
                  <div class="history-card-title">
                    {{ { layer1: '实时校验', layer2: '后台校验', layer3: '深度校验' }[report.layer] || '校验' }}
                  </div>
                  <div class="history-card-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                    {{ formatDate(report.startedAt) }} · {{ formatDuration(report.durationMs) }}
                    · {{ report.triggeredBy === 'manual' ? '手动' : report.triggeredBy === 'auto' ? '自动' : '深度' }}
                  </div>
                </div>
              </div>
              <div class="history-card-stats">
                <span v-if="report.summary.errors > 0" class="history-stat error" :style="{ color: ui.currentTheme.colors.error }">{{ report.summary.errors }} 错误</span>
                <span v-if="report.summary.warnings > 0" class="history-stat warning" :style="{ color: ui.currentTheme.colors.warning }">{{ report.summary.warnings }} 警告</span>
                <span v-if="report.summary.infos > 0" class="history-stat info" :style="{ color: ui.currentTheme.colors.info }">{{ report.summary.infos }} 建议</span>
                <span v-if="report.summary.total === 0" :style="{ color: ui.currentTheme.colors.success }">✅ 无问题</span>
              </div>
              <span class="history-expand-icon" :style="{ color: ui.currentTheme.colors.textMuted }">
                {{ expandedReport === report.id ? '▼' : '▶' }}
              </span>
            </div>
            <div v-if="expandedReport === report.id" class="history-card-detail">
              <div class="history-detail-grid">
                <div
                  v-for="(count, dim) in report.summary.byDimension"
                  :key="dim"
                  class="history-detail-item"
                >
                  <span class="detail-dim">{{ dimensionLabel(dim) }}</span>
                  <span class="detail-count" :style="{ color: count > 0 ? ui.currentTheme.colors.text : ui.currentTheme.colors.textMuted }">{{ count }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">📋</div>
          <p>暂无校验历史</p>
          <p class="sub">运行一键深度校验后，结果将在此展示</p>
        </div>
      </div>

    </div>

    <ConfirmDialog
      :visible="confirmDialog.visible"
      :message="confirmDialog.message"
      @confirm="confirmDialog.onConfirm"
      @cancel="confirmDialog.visible = false"
    />

    <ConfirmDialog
      :visible="showClearAllConfirm"
      title="清空五维校验"
      message="确定要清空所有校验数据（问题、校验历史、运行状态）吗？此操作不可撤销。"
      confirmText="确认清空"
      cancelText="取消"
      :danger="true"
      @confirm="clearAllValidation"
      @cancel="showClearAllConfirm = false"
    />
  </div>
</template>

<style scoped>
.validation-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

/* ── 统计栏 ── */

.stats-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
  flex-shrink: 0;
  border-radius: 8px;
  margin: 6px 8px;
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}

.stat-icon { font-size: 13px; }
.stat-sep { opacity: 0.3; font-size: 11px; }
.stat-item strong { font-weight: 600; }

.clear-btn {
  margin-left: 16px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.2s;
  opacity: 0.5;
}

.clear-btn:hover {
  opacity: 1;
  background: rgba(196, 92, 72, 0.15);
  border-color: rgba(196, 92, 72, 0.25);
}

/* ── 标签栏 ── */

.tab-bar {
  display: flex;
  gap: 4px;
  padding: 0 8px;
  flex-shrink: 0;
  margin: 0 4px;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 6px 6px 0 0;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.5;
  transition: all 0.2s;
  white-space: nowrap;
}

.tab-btn:hover { opacity: 0.8; }
.tab-btn.active {
  opacity: 1;
  background: rgba(255, 255, 255, 0.04);
  border-bottom: 2px solid;
}

/* ── 内容区 ── */

.tab-content {
  flex: 1;
  min-height: 0;
  position: relative;
}

.scroll-area {
  height: 100%;
  overflow-y: auto;
  padding: 8px;
}

/* ── 状态总览 ── */

.layer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}

.layer-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border-radius: 10px;
}

.layer-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}

.layer-icon { font-size: 16px; }

.layer-indicator {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.layer-dot { font-size: 14px; }

.layer-status {
  font-size: 12px;
}

.layer-desc {
  font-size: 11px;
  line-height: 1.4;
  opacity: 0.7;
}

.layer-badge {
  font-size: 10px;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.04);
  align-self: flex-start;
  opacity: 0.5;
}

/* ── 深度校验 ── */

.deep-validation-section {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 10px;
  margin-bottom: 8px;
}

.deep-validation-info {
  flex: 1;
  min-width: 0;
}

.deep-validation-title {
  font-size: 14px;
  font-weight: 600;
}

.deep-validation-desc {
  font-size: 11px;
  margin-top: 2px;
}

.deep-validation-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  white-space: nowrap;
  transition: all 0.2s;
  flex-shrink: 0;
}

.deep-validation-btn:hover:not(:disabled) {
  filter: brightness(1.2);
}

.deep-validation-btn:disabled {
  cursor: not-allowed;
}

.btn-spinner {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* ── 摘要统计 ── */

.summary-section {
  padding: 12px;
  border-radius: 10px;
}

.summary-title {
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 8px;
  opacity: 0.6;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.summary-item {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 4px;
}

.summary-dim { opacity: 0.7; }
.summary-count { font-weight: 600; }

/* ── 筛选栏 ── */

.filter-bar {
  display: flex;
  gap: 4px;
  padding: 0 0 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.filter-btn {
  padding: 4px 12px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  background: transparent;
  transition: all 0.2s;
  white-space: nowrap;
}

.filter-btn:hover { opacity: 0.8; }
.filter-btn.clear-all { margin-left: auto; }

/* ── 异常列表 ── */

.issue-group {
  margin-bottom: 12px;
}

.issue-group-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
  padding: 0 4px;
}

.issue-group-count { opacity: 0.6; }

.issue-card {
  display: flex;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  margin-bottom: 6px;
  overflow: hidden;
}

.issue-severity-bar {
  width: 4px;
  flex-shrink: 0;
  border-radius: 2px;
}

.issue-content {
  flex: 1;
  min-width: 0;
}

.issue-title-row {
  display: flex;
  gap: 4px;
  align-items: center;
  margin-bottom: 3px;
  flex-wrap: wrap;
}

.issue-severity-badge {
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 500;
}

.issue-layer-badge,
.issue-dim-badge {
  font-size: 10px;
  opacity: 0.5;
}

.issue-title {
  font-size: 12px;
  line-height: 1.4;
}

.issue-meta {
  font-size: 10px;
  margin-top: 3px;
  opacity: 0.6;
}

.issue-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  justify-content: flex-start;
}

.issue-action-btn {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  opacity: 0.4;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.issue-action-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.06);
}

/* ── 校验历史 ── */

.history-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 4px 8px;
  font-size: 12px;
}

.history-clear-btn {
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  opacity: 0.5;
  transition: all 0.2s;
}

.history-clear-btn:hover { opacity: 1; }

.history-card {
  border-radius: 10px;
  margin-bottom: 6px;
  overflow: hidden;
}

.history-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.history-card-header:hover {
  opacity: 0.85;
}

.history-card-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.history-layer-icon { font-size: 16px; }

.history-card-info {
  display: flex;
  flex-direction: column;
}

.history-card-title {
  font-size: 13px;
  font-weight: 500;
}

.history-card-meta {
  font-size: 10px;
  margin-top: 1px;
}

.history-card-stats {
  display: flex;
  gap: 6px;
  font-size: 11px;
  flex-shrink: 0;
}

.history-expand-icon {
  font-size: 10px;
  flex-shrink: 0;
}

.history-card-detail {
  padding: 0 12px 10px;
}

.history-detail-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.history-detail-item {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
}

.detail-dim { opacity: 0.6; }
.detail-count { font-weight: 600; }

/* ── 空/错误状态 ── */

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 4px;
}

.empty-icon {
  font-size: 36px;
  opacity: 0.4;
  margin-bottom: 8px;
}

.empty-state p {
  margin: 0;
  font-size: 14px;
}

.empty-state .sub {
  font-size: 12px;
  opacity: 0.5;
  margin-top: 2px;
}

.empty-action-btn {
  margin-top: 8px;
  padding: 6px 14px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.2s;
}

.empty-action-btn:hover {
  filter: brightness(1.2);
}

/* ── AI 校验结果 ── */
.ai-summary-section {
  padding: 12px;
  border-radius: 8px;
  margin: 0 8px;
}
.ai-summary-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}
.ai-summary-text {
  font-size: 12px;
  line-height: 1.6;
}

/* ── 历史工具栏 ── */
.history-toolbar-actions {
  display: flex;
  gap: 6px;
  margin-left: auto;
}
.history-export-btn {
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04);
  cursor: pointer;
  font-size: 11px;
  transition: all 0.2s;
}
.history-export-btn:hover {
  background: rgba(255,255,255,0.1);
}
</style>
