<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, nextTick } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useUIStore } from "../../stores/ui";
import { Graph } from "@antv/g6";
import type { ForeshadowingItem, ForeshadowingStatus, RecoveryQueueItem } from "../../types/foreshadowing";
import ConfirmDialog from "../common/ConfirmDialog.vue";

defineProps<{ fullscreen?: boolean }>();

const memory = useMemoryStore();
const ui = useUIStore();

// ─── 标签页切换 ────────────────────────────────────

type TabId = "list" | "graph" | "schedule";
const activeTab = ref<TabId>("list");

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: "list", label: "伏笔列表", icon: "📋" },
  { id: "graph", label: "关联图谱", icon: "🕸️" },
  { id: "schedule", label: "回收调度", icon: "⏰" },
];

// 种子数据已迁移至 memory store 的 loadMatrix() 中管理
// 使用 _seedsInjected 持久化标记，用户清空后不再重复注入

// ─── 计算属性 ──────────────────────────────────────

const allItems = computed<ForeshadowingItem[]>(() =>
  [...memory.foreshadowing.foreshadowings].sort(
    (a, b) => a.creation.chapter - b.creation.chapter
  )
);

const activeItems = computed<ForeshadowingItem[]>(() =>
  memory.activeForeshadowings
);

const recoveredItems = computed<ForeshadowingItem[]>(() =>
  memory.foreshadowing.foreshadowings.filter((f) => f.status === "recovered")
);

const abandonedItems = computed<ForeshadowingItem[]>(() =>
  memory.foreshadowing.foreshadowings.filter((f) => f.status === "abandoned")
);

const stats = computed(() => ({
  total: allItems.value.length,
  active: activeItems.value.length,
  recovered: recoveredItems.value.length,
  abandoned: abandonedItems.value.length,
}));

// ─── 列表筛选 ──────────────────────────────────────

type FilterId = "all" | "active" | "recovered" | "abandoned";
const activeFilter = ref<FilterId>("all");

const filters: { id: FilterId; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "active", label: "活跃中" },
  { id: "recovered", label: "已回收" },
  { id: "abandoned", label: "已废弃" },
];

const filteredItems = computed(() => {
  switch (activeFilter.value) {
    case "active": return activeItems.value;
    case "recovered": return recoveredItems.value;
    case "abandoned": return abandonedItems.value;
    default: return allItems.value;
  }
});

const groupedItems = computed<Record<string, ForeshadowingItem[]>>(() => {
  const groups: Record<string, ForeshadowingItem[]> = {};
  for (const item of filteredItems.value) {
    if (!groups[item.status]) groups[item.status] = [];
    groups[item.status].push(item);
  }
  const priority = ["active", "strengthened", "ready", "recovered", "abandoned"];
  const sorted: Record<string, ForeshadowingItem[]> = {};
  for (const key of priority) {
    if (groups[key]) sorted[key] = groups[key];
  }
  return sorted;
});

// ─── 紧急度计算 ────────────────────────────────────

const latestChapter = computed<number>(() =>
  memory.lastUpdatedChapter || Math.max(...allItems.value.map((f) => f.lastMentionedChapter), 7)
);

function computeUrgency(item: ForeshadowingItem, currentChapter: number): RecoveryQueueItem {
  let deadlineChapter: number;
  let score = 0;

  // Factor 1: 距离创建以来的章节数
  const chaptersSinceCreation = currentChapter - item.creation.chapter;
  if (chaptersSinceCreation > 5) {
    score += Math.min(4, (chaptersSinceCreation - 5) * 0.4);
  }

  // Factor 2: 截止日期（plannedChapter 优先于 plannedVolume）
  if (item.recoveryPlan?.plannedChapter) {
    deadlineChapter = item.recoveryPlan.plannedChapter;
    const remaining = deadlineChapter - currentChapter;
    if (remaining <= 0) score += 5;
    else if (remaining <= 3) score += 4;
    else if (remaining <= 8) score += 2.5;
    else score += 1;
  } else if (item.recoveryPlan?.plannedVolume) {
    const chaptersPerVolume = 20;
    deadlineChapter = item.recoveryPlan.plannedVolume * chaptersPerVolume;
    const remaining = deadlineChapter - currentChapter;
    if (remaining <= 0) score += 5;
    else if (remaining <= 3) score += 4;
    else if (remaining <= 8) score += 2.5;
    else score += 1;
  } else {
    deadlineChapter = currentChapter + 15;
    score += 0.5;
  }

  // Factor 3: 状态加成
  if (item.status === "ready") score += 2;
  else if (item.status === "strengthened") score += 1;

  // Factor 4: 最后提及间隔
  const chaptersSinceLastMention = currentChapter - item.lastMentionedChapter;
  if (chaptersSinceLastMention > 10) score += 2;
  else if (chaptersSinceLastMention > 5) score += 1;
  else if (chaptersSinceLastMention <= 1) score -= 0.5;

  score = Math.max(0, Math.min(10, score));

  return {
    foreshadowingId: item.id,
    urgencyScore: Math.round(score * 10) / 10,
    deadlineChapter,
  };
}

interface QueueWithItem extends RecoveryQueueItem {
  _item: ForeshadowingItem;
}

const recoveryQueue = computed<QueueWithItem[]>(() =>
  activeItems.value
    .map((item) => {
      const q = computeUrgency(item, latestChapter.value);
      return { ...q, _item: item };
    })
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
);

const scheduleEmpty = computed(() => recoveryQueue.value.length === 0);

const listEmpty = computed(() => filteredItems.value.length === 0);

// 将紧急度缓存映射到 item，避免重复计算
const urgencyMap = computed(() => {
  const map = new Map<string, RecoveryQueueItem>();
  for (const item of allItems.value) {
    map.set(item.id, computeUrgency(item, latestChapter.value));
  }
  return map;
});

function getUrgency(item: ForeshadowingItem): RecoveryQueueItem {
  return urgencyMap.value.get(item.id) ?? { foreshadowingId: item.id, urgencyScore: 0, deadlineChapter: 0 };
}

function urgencyColor(score: number): string {
  if (score >= 8) return "#c4533a";
  if (score >= 5) return "#b8943d";
  if (score >= 3) return "#4a7a9c";
  return "#4a9b7f";
}

function urgencyLabel(score: number): string {
  if (score >= 8) return "紧急";
  if (score >= 5) return "即将到期";
  if (score >= 3) return "可关注";
  return "新设伏笔";
}

// ─── 状态工具 ──────────────────────────────────────

function statusLabel(status: ForeshadowingStatus): string {
  const labels: Record<ForeshadowingStatus, string> = {
    active: "活跃中",
    strengthened: "已强化",
    ready: "待回收",
    recovered: "已回收",
    abandoned: "已废弃",
  };
  return labels[status] ?? status;
}

function statusColor(status: ForeshadowingStatus): string {
  const colors: Record<ForeshadowingStatus, string> = {
    active: "#4a7a9c",
    strengthened: "#b8943d",
    ready: "#4a9b7f",
    recovered: "#5c5c6a",
    abandoned: "#c4533a",
  };
  return colors[status] ?? "#888";
}

// ─── 详情弹窗 ──────────────────────────────────────

const selectedItem = ref<ForeshadowingItem | null>(null);
const editingRecoveryPlan = ref(false);

// 编辑用副本
const editPlan = ref({
  plannedVolume: 0,
  plannedChapter: 0,
  plannedMethod: "",
  prerequisites: "",
});

function startEditPlan(item: ForeshadowingItem) {
  editPlan.value = {
    plannedVolume: item.recoveryPlan?.plannedVolume ?? 0,
    plannedChapter: item.recoveryPlan?.plannedChapter ?? 0,
    plannedMethod: item.recoveryPlan?.plannedMethod ?? "",
    prerequisites: item.recoveryPlan?.prerequisites?.join("、") ?? "",
  };
  editingRecoveryPlan.value = true;
}

function saveRecoveryPlan() {
  if (!selectedItem.value) return;
  const plan = {
    plannedVolume: editPlan.value.plannedVolume,
    plannedChapter: editPlan.value.plannedChapter > 0 ? editPlan.value.plannedChapter : undefined,
    plannedMethod: editPlan.value.plannedMethod,
    prerequisites: editPlan.value.prerequisites
      ? editPlan.value.prerequisites.split(/[、，,]/).map((s: string) => s.trim()).filter(Boolean)
      : [],
  };
  memory.updateForeshadowingPlan(selectedItem.value.id, plan);
  editingRecoveryPlan.value = false;
}

function cancelEditPlan() {
  editingRecoveryPlan.value = false;
}

function openDetail(item: ForeshadowingItem) {
  selectedItem.value = item;
  editingRecoveryPlan.value = false;
}
function closeDetail() {
  selectedItem.value = null;
  editingRecoveryPlan.value = false;
}

function changeStatus(item: ForeshadowingItem, newStatus: ForeshadowingStatus) {
  if (newStatus === "abandoned") {
    confirmDialog.value = {
      visible: true,
      message: `确定废弃伏笔「${item.creation.intent || item.id}」吗？此操作可以撤销。`,
      onConfirm: () => {
        memory.updateForeshadowingStatus(item.id, newStatus);
        confirmDialog.value.visible = false;
        closeDetail();
      },
    };
    return;
  }
  memory.updateForeshadowingStatus(item.id, newStatus);
  if (newStatus === "recovered") closeDetail();
}

// 关联伏笔名称
const relatedForeshadowingNames = computed(() => {
  if (!selectedItem.value) return [];
  return selectedItem.value.network.relatedForeshadowings
    .map((id) => {
      const found = allItems.value.find((f) => f.id === id);
      return found ? found.creation.intent || id : id;
    });
});

const confirmDialog = ref({ visible: false, message: "", onConfirm: () => {} });

// ─── 清空确认 ────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllForeshadowings() {
  try {
    destroyGraph();
    const fs = memory.matrix.foreshadowing;
    fs.foreshadowings.splice(0, fs.foreshadowings.length);
    fs.activeQueue.splice(0, fs.activeQueue.length);
  } finally {
    showClearConfirm.value = false;
  }
}

// ─── G6 关联图谱 ───────────────────────────────────

const graphContainer = ref<HTMLDivElement>();
const graph = shallowRef<Graph | null>(null);
const graphError = ref<string | null>(null);
let resizeObs: ResizeObserver | null = null;

const graphData = computed(() => {
  const items = allItems.value;
  const validIds = new Set(items.map((f) => f.id));
  return {
    nodes: items.map((f) => ({
      id: f.id,
      data: f as unknown as Record<string, unknown>,
    })),
    edges: items.flatMap((f) =>
      f.network.relatedForeshadowings
        .filter((targetId) => validIds.has(targetId))
        .map((targetId) => ({
          id: `${f.id}->${targetId}`,
          source: f.id,
          target: targetId,
          data: { relation: "related" },
        }))
    ),
  };
});

const graphEmpty = computed(() => allItems.value.length === 0);

function getG6NodeColor(status: ForeshadowingStatus): string {
  const colors: Record<ForeshadowingStatus, string> = {
    active: "#4a7a9c",
    strengthened: "#b8943d",
    ready: "#4a9b7f",
    recovered: "#5c5c6a",
    abandoned: "#c4533a",
  };
  return colors[status] ?? "#888";
}

function truncateText(text: string, maxLen: number): string {
  if (!text) return "";
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text;
}

function createGraph() {
  graphError.value = null;
  if (!graphContainer.value) {
    graphError.value = "容器 DOM 未就绪";
    return;
  }
  const container = graphContainer.value;
  const theme = ui.currentTheme;

  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w <= 0 || h <= 0) {
    graphError.value = `容器尺寸无效: ${w} x ${h}`;
    return;
  }

  try {
    const g = new Graph({
      container,
      width: w,
      height: h,
      autoFit: "view",
      layout: {
        type: "force",
        preventOverlap: true,
        nodeSize: 80,
        linkDistance: 200,
        damping: 0.85,
      },
      data: graphData.value,
      node: {
        type: "circle",
        style: (model: any) => {
          const d = model.data as ForeshadowingItem;
          const size = d.status === "ready" ? 50 : d.status === "strengthened" ? 45 : 40;
          return {
            size,
            fill: getG6NodeColor(d.status),
            stroke: d.status === "ready" ? "#ffd54f" : "#ffffff66",
            lineWidth: d.status === "ready" ? 3 : 1,
            cursor: "pointer",
            labelText: truncateText(d.creation.intent || d.id, 12),
            labelFill: "#ffffff",
            labelFontSize: 11,
            labelPlacement: "bottom",
            labelOffsetY: 6,
            labelBackground: true,
            labelBackgroundFill: "#00000066",
            labelBackgroundOpacity: 0.6,
            labelBackgroundRadius: 4,
          };
        },
        state: {
          active: {
            lineWidth: 3,
            stroke: theme.colors.secondary,
            shadowBlur: 10,
            shadowColor: theme.colors.secondary + "66",
          },
          inactive: {
            opacity: 0.25,
          },
        },
      },
      edge: {
        type: "line",
        style: () => ({
          stroke: theme.colors.textMuted,
          lineWidth: 1,
          opacity: 0.4,
          endArrow: false,
        }),
        state: {
          active: { opacity: 0.9, lineWidth: 2 },
          inactive: { opacity: 0.05 },
        },
      },
      behaviors: [
        "drag-canvas",
        "zoom-canvas",
        {
          type: "drag-element",
          enable: (e: any) => e.targetType === "node",
        },
        {
          type: "hover-activate",
          key: "hoverActivate",
          degree: 1,
          state: "active",
          inactiveState: "inactive",
        },
      ],
      plugins: [
        {
          type: "tooltip",
          key: "node-tooltip",
          trigger: "hover",
          getContent: async (_event: any, items: any[]) => {
            const item = items[0];
            if (!item) return "";
            const d = item.data as ForeshadowingItem;
            return `
              <div style="font-size:12px;line-height:1.6;max-width:240px;color:${theme.colors.text}">
                <div style="font-weight:600;margin-bottom:4px">${truncateText(d.creation.intent || d.id, 30)}</div>
                <div style="color:${theme.colors.textMuted};font-size:11px">
                  状态: ${statusLabel(d.status)}<br>
                  📖 第${d.creation.chapter}章创建 · 最后提及: 第${d.lastMentionedChapter}章
                </div>
              </div>
            `;
          },
        },
      ],
    });

    g.render();
    graph.value = g;

    if (container.clientWidth > 0 && container.clientHeight > 0) {
      g.fitView();
    }

    g.on("node:click", (event: any) => {
      const nodeId = event.target?.id;
      if (nodeId && graph.value) {
        const nodeData = graph.value.getNodeData(nodeId);
        const item = nodeData?.data as ForeshadowingItem | undefined;
        if (item) openDetail(item);
      }
    });

    g.on("canvas:click", () => {
      closeDetail();
    });

    resizeObs = new ResizeObserver(() => {
      if (graphContainer.value) {
        const cw = graphContainer.value.clientWidth;
        const ch = graphContainer.value.clientHeight;
        if (cw > 0 && ch > 0) {
          g.setSize(cw, ch);
        }
      }
    });
    resizeObs.observe(container);
  } catch (e: any) {
    graphError.value = `图谱创建失败: ${e?.message || e}`;
    console.error("[ForeshadowingBoard] G6 error:", e);
  }
}

function destroyGraph() {
  resizeObs?.disconnect();
  resizeObs = null;
  graph.value?.destroy();
  graph.value = null;
}

// ─── 生命周期 ──────────────────────────────────────

onMounted(() => {
  if (activeTab.value === "graph") {
    nextTick(() => requestAnimationFrame(() => createGraph()));
  }
});

onUnmounted(() => destroyGraph());

watch(activeTab, (tab) => {
  if (tab === "list") {
    activeFilter.value = "all";
  } else if (tab === "graph") {
    nextTick(() => requestAnimationFrame(() => {
      if (!graph.value) createGraph();
    }));
  } else {
    destroyGraph();
  }
});

watch(graphData, () => {
  if (graph.value && activeTab.value === "graph") {
    graph.value.setData(graphData.value);
    graph.value.render();
  }
}, { deep: true });

watch(() => ui.currentThemeIndex, () => {
  destroyGraph();
  if (activeTab.value === "graph") nextTick(() => createGraph());
});
</script>

<template>
  <div
    class="foreshadowing-panel"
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
        <span class="stat-icon">🌱</span>
        <span><strong>{{ stats.total }}</strong> 伏笔</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🟢</span>
        <span><strong>{{ stats.active }}</strong> 活跃</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">✅</span>
        <span><strong>{{ stats.recovered }}</strong> 已回收</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🗑️</span>
        <span><strong>{{ stats.abandoned }}</strong> 已废弃</span>
      </div>
      <div v-if="stats.total > 0" class="stat-progress" :style="{ color: ui.currentTheme.colors.textMuted }">
        <span class="stat-sep">|</span>
        <span>回收进度 {{ stats.total > 0 ? Math.round(stats.recovered / stats.total * 100) : 0 }}%</span>
      </div>
      <button class="clear-btn" @click="showClearConfirm = true" title="清空所有伏笔数据">🗑️</button>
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

      <!-- ──────── 伏笔列表 ──────── -->
      <div v-if="activeTab === 'list'" class="scroll-area">
        <template v-if="!listEmpty">
          <!-- 筛选栏 -->
          <div
            class="filter-bar"
            :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
          >
            <button
              v-for="f in filters"
              :key="f.id"
              class="filter-btn"
              :class="{ active: activeFilter === f.id }"
              :style="activeFilter === f.id ? {
                background: ui.currentTheme.colors.primary + '22',
                color: ui.currentTheme.colors.text,
              } : { color: ui.currentTheme.colors.textMuted }"
              @click="activeFilter = f.id"
            >{{ f.label }}</button>
          </div>

          <!-- 分组列表 -->
          <div
            v-for="(items, status) in groupedItems"
            :key="status"
            class="list-group"
          >
            <div class="group-header" :style="{ color: ui.currentTheme.colors.textMuted }">
              <span class="group-status-dot" :style="{ background: statusColor(status as ForeshadowingStatus) }" />
              <span class="group-label">{{ statusLabel(status as ForeshadowingStatus) }}</span>
              <span class="group-count">({{ items.length }})</span>
            </div>
            <div
              v-for="item in items"
              :key="item.id"
              class="foreshadowing-card"
              :style="{
                background: ui.currentTheme.glass.card,
                border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              }"
              @click="openDetail(item)"
            >
              <div class="card-status-badge" :style="{ background: statusColor(item.status) + '33', color: statusColor(item.status), border: `1px solid ${statusColor(item.status)}66` }">
                {{ statusLabel(item.status) }}
              </div>
              <div class="card-info">
                <div class="card-intent">{{ item.creation.intent || item.id }}</div>
                <div class="card-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                  <span>📖 第{{ item.creation.chapter }}章创建</span>
                  <span>·</span>
                  <span>最后提及: 第{{ item.lastMentionedChapter }}章</span>
                  <span v-if="item.network.relatedForeshadowings.length > 0">· 关联 {{ item.network.relatedForeshadowings.length }} 伏笔</span>
                </div>
                <div
                  v-if="item.status !== 'recovered' && item.status !== 'abandoned'"
                  class="urgency-row"
                >
                  <div class="urgency-track" :style="{ background: ui.currentTheme.colors.borderGlass + '66' }">
                    <div
                      class="urgency-fill"
                      :style="{
                        width: (getUrgency(item).urgencyScore / 10 * 100) + '%',
                        background: urgencyColor(getUrgency(item).urgencyScore),
                      }"
                    />
                  </div>
                  <span class="urgency-text" :style="{ color: urgencyColor(getUrgency(item).urgencyScore) }">
                    {{ urgencyLabel(getUrgency(item).urgencyScore) }} {{ getUrgency(item).urgencyScore.toFixed(1) }}/10
                  </span>
                </div>
              </div>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">🌱</div>
          <p>暂无伏笔数据</p>
          <p class="sub">在编辑器工具栏点击「🧠 提取记忆」后，伏笔将在此展示</p>
        </div>
      </div>

      <!-- ──────── 关联图谱 ──────── -->
      <div v-if="activeTab === 'graph'" class="graph-area">
        <div
          v-if="!graphEmpty && !graphError"
          ref="graphContainer"
          class="g6-container"
        />
        <div v-if="graphError" class="error-state" :style="{ color: ui.currentTheme.colors.error }">
          <div class="error-icon">⚠️</div>
          <p class="error-msg">{{ graphError }}</p>
        </div>
        <div v-if="graphEmpty && !graphError" class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">🕸️</div>
          <p>暂无伏笔关联数据</p>
          <p class="sub">提取记忆后，伏笔关联网络图将在此展示</p>
        </div>
      </div>

      <!-- ──────── 回收调度 ──────── -->
      <div v-if="activeTab === 'schedule'" class="scroll-area">
        <template v-if="!scheduleEmpty">
          <div class="schedule-header" :style="{ color: ui.currentTheme.colors.textMuted }">
            <span>建议优先回收以下伏笔：</span>
          </div>
          <div
            v-for="(q, idx) in recoveryQueue"
            :key="q.foreshadowingId"
            class="schedule-card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="schedule-rank">{{ ['🥇', '🥈', '🥉'][idx] || `#${idx + 1}` }}</div>
            <div class="schedule-info">
              <div class="schedule-intent">{{ q._item.creation.intent || q.foreshadowingId }}</div>
              <div class="schedule-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                <span>📖 第{{ q._item.creation.chapter }}章创建</span>
                <span>·</span>
                <span>已过 {{ latestChapter - q._item.creation.chapter }} 章</span>
                <span v-if="q._item.recoveryPlan?.plannedVolume">
                  · ⏰ 建议 {{ q._item.recoveryPlan.plannedVolume }} 卷前回收
                </span>
              </div>
              <div class="urgency-row">
                <div class="urgency-track" :style="{ background: ui.currentTheme.colors.borderGlass + '66' }">
                  <div
                    class="urgency-fill"
                    :style="{
                      width: (q.urgencyScore / 10 * 100) + '%',
                      background: urgencyColor(q.urgencyScore),
                    }"
                  />
                </div>
                <span class="urgency-text" :style="{ color: urgencyColor(q.urgencyScore) }">
                  {{ urgencyLabel(q.urgencyScore) }} {{ q.urgencyScore.toFixed(1) }}/10
                </span>
              </div>
              <div v-if="q._item.recoveryPlan" class="schedule-plan" :style="{ color: ui.currentTheme.colors.textMuted }">
                回收方式: {{ q._item.recoveryPlan.plannedMethod }}
              </div>
            </div>
            <div class="schedule-actions">
              <button
                class="schedule-btn recover"
                :style="{ background: ui.currentTheme.colors.success + '33', color: ui.currentTheme.colors.success }"
                @click.stop="changeStatus(q._item, 'recovered')"
              >✅ 已回收</button>
              <button
                class="schedule-btn abandon"
                :style="{ background: ui.currentTheme.colors.error + '22', color: ui.currentTheme.colors.error }"
                @click.stop="changeStatus(q._item, 'abandoned')"
              >🗑️ 废弃</button>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">⏰</div>
          <p>暂无需要回收的伏笔</p>
          <p class="sub">所有伏笔已被回收或尚未创建</p>
        </div>
      </div>

    </div>

    <!-- ──────── 伏笔详情弹窗 ──────── -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="selectedItem" class="modal-overlay" @click.self="closeDetail">
          <div
            class="modal-card"
            :style="{
              background: ui.currentTheme.glass.modal,
              backdropFilter: ui.currentTheme.glass.blurHeavy,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              color: ui.currentTheme.colors.text,
            }"
          >
            <div class="modal-header">
              <span class="modal-title">{{ selectedItem.creation.intent || selectedItem.id }}</span>
              <button class="modal-close" :style="{ color: ui.currentTheme.colors.textMuted }" @click="closeDetail">✕</button>
            </div>

            <!-- 基本信息 -->
            <div class="modal-section">
              <div class="section-label">基本信息</div>
              <div class="info-grid">
                <div class="info-row">
                  <span class="info-key">状态：</span>
                  <span class="status-badge" :style="{ background: statusColor(selectedItem.status) + '33', color: statusColor(selectedItem.status), border: `1px solid ${statusColor(selectedItem.status)}66` }">{{ statusLabel(selectedItem.status) }}</span>
                </div>
                <div class="info-row">
                  <span class="info-key">创建章节：</span>
                  <span>📖 第{{ selectedItem.creation.chapter }}章</span>
                </div>
                <div class="info-row">
                  <span class="info-key">最后提及：</span>
                  <span>📝 第{{ selectedItem.lastMentionedChapter }}章</span>
                </div>
                <div v-if="selectedItem.creation.originalText" class="info-row">
                  <span class="info-key">原文摘录：</span>
                  <span class="info-quote" :style="{ color: ui.currentTheme.colors.textMuted, fontStyle: 'italic' }">"{{ selectedItem.creation.originalText }}"</span>
                </div>
              </div>
            </div>

            <!-- 创作意图 -->
            <div class="modal-section">
              <div class="section-label">创作意图</div>
              <div class="section-value" :style="selectedItem.creation.intent ? {} : { color: ui.currentTheme.colors.textMuted }">
                {{ selectedItem.creation.intent || '未记录创作意图' }}
              </div>
            </div>

            <!-- 回收计划 -->
            <div v-if="selectedItem.recoveryPlan || editingRecoveryPlan" class="modal-section">
              <div class="section-label">回收计划</div>
              <template v-if="editingRecoveryPlan">
                <div class="edit-plan-grid">
                  <div class="edit-plan-row">
                    <label>计划回收卷号</label>
                    <input
                      type="number" min="0" class="edit-input"
                      :value="editPlan.plannedVolume"
                      @input="editPlan.plannedVolume = Number(($event.target as HTMLInputElement).value)"
                      placeholder="如: 3"
                    />
                  </div>
                  <div class="edit-plan-row">
                    <label>计划回收章节</label>
                    <input
                      type="number" min="0" class="edit-input"
                      :value="editPlan.plannedChapter"
                      @input="editPlan.plannedChapter = Number(($event.target as HTMLInputElement).value)"
                      placeholder="如: 45（优先于卷号）"
                    />
                  </div>
                  <div class="edit-plan-row">
                    <label>回收方式</label>
                    <input
                      type="text" class="edit-input"
                      :value="editPlan.plannedMethod"
                      @input="editPlan.plannedMethod = ($event.target as HTMLInputElement).value"
                      placeholder="如：主角发现遗迹时揭示"
                    />
                  </div>
                  <div class="edit-plan-row">
                    <label>前置条件</label>
                    <input
                      type="text" class="edit-input"
                      :value="editPlan.prerequisites"
                      @input="editPlan.prerequisites = ($event.target as HTMLInputElement).value"
                      placeholder="逗号分隔，如：主角学会灵力感知"
                    />
                  </div>
                </div>
                <div class="plan-edit-actions">
                  <button
                    class="schedule-btn"
                    :style="{ background: ui.currentTheme.colors.success + '33', color: ui.currentTheme.colors.success }"
                    @click="saveRecoveryPlan"
                  >💾 保存</button>
                  <button
                    class="schedule-btn"
                    :style="{ background: ui.currentTheme.colors.textMuted + '33', color: ui.currentTheme.colors.textMuted }"
                    @click="cancelEditPlan"
                  >取消</button>
                </div>
              </template>
              <template v-else>
                <div class="info-grid">
                  <div class="info-row">
                    <span class="info-key">计划卷号：</span>
                    <span>第{{ selectedItem.recoveryPlan!.plannedVolume }}卷</span>
                    <span v-if="selectedItem.recoveryPlan!.plannedChapter">（章节：第{{ selectedItem.recoveryPlan!.plannedChapter }}章）</span>
                  </div>
                  <div class="info-row">
                    <span class="info-key">回收方式：</span>
                    <span>{{ selectedItem.recoveryPlan!.plannedMethod || '未指定' }}</span>
                  </div>
                  <div v-if="selectedItem.recoveryPlan!.prerequisites.length > 0" class="info-row">
                    <span class="info-key">前置条件：</span>
                    <span>{{ selectedItem.recoveryPlan!.prerequisites.join('、') }}</span>
                  </div>
                </div>
                <button
                  class="plan-edit-btn"
                  :style="{ color: ui.currentTheme.colors.secondary }"
                  @click="startEditPlan(selectedItem!)"
                >✏️ 编辑回收计划</button>
              </template>
            </div>

            <!-- 关联网络 -->
            <div class="modal-section">
              <div class="section-label">关联网络</div>
              <div class="info-grid">
                <div class="info-row">
                  <span class="info-key">关联角色：</span>
                  <span :style="{ color: ui.currentTheme.colors.textMuted }">{{ selectedItem.network.relatedCharacters.length > 0 ? selectedItem.network.relatedCharacters.join('、') : '无' }}</span>
                </div>
                <div class="info-row">
                  <span class="info-key">关联因果：</span>
                  <span :style="{ color: ui.currentTheme.colors.textMuted }">{{ selectedItem.network.relatedCausalityNodes.length > 0 ? selectedItem.network.relatedCausalityNodes.join('、') : '无' }}</span>
                </div>
                <div class="info-row">
                  <span class="info-key">关联伏笔：</span>
                  <span :style="{ color: ui.currentTheme.colors.textMuted }">{{ relatedForeshadowingNames.length > 0 ? relatedForeshadowingNames.join('、') : '无' }}</span>
                </div>
              </div>
            </div>

            <!-- 状态操作 -->
            <div class="modal-section">
              <div class="section-label">状态操作</div>
              <div class="status-actions">
                <button
                  v-if="selectedItem.status === 'active'"
                  class="status-action-btn"
                  :style="{ background: statusColor('strengthened') + '33', color: statusColor('strengthened'), border: `1px solid ${statusColor('strengthened')}66` }"
                  @click="changeStatus(selectedItem, 'strengthened')"
                >🔧 强化</button>
                <button
                  v-if="selectedItem.status === 'strengthened'"
                  class="status-action-btn"
                  :style="{ background: statusColor('ready') + '33', color: statusColor('ready'), border: `1px solid ${statusColor('ready')}66` }"
                  @click="changeStatus(selectedItem, 'ready')"
                >✅ 标记就绪</button>
                <button
                  v-if="selectedItem.status === 'ready'"
                  class="status-action-btn"
                  :style="{ background: statusColor('recovered') + '33', color: statusColor('recovered'), border: `1px solid ${statusColor('recovered')}66` }"
                  @click="changeStatus(selectedItem, 'recovered')"
                >🎯 回收</button>
                <button
                  v-if="selectedItem.status !== 'recovered' && selectedItem.status !== 'abandoned'"
                  class="status-action-btn abandon"
                  :style="{ background: statusColor('abandoned') + '22', color: statusColor('abandoned'), border: `1px solid ${statusColor('abandoned')}44` }"
                  @click="changeStatus(selectedItem, 'abandoned')"
                >🗑️ 废弃</button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <ConfirmDialog
      :visible="confirmDialog.visible"
      :message="confirmDialog.message"
      @confirm="confirmDialog.onConfirm"
      @cancel="confirmDialog.visible = false"
    />

    <ConfirmDialog
      :visible="showClearConfirm"
      title="清空伏笔网"
      message="确定要清空所有伏笔数据吗？此操作不可撤销。"
      confirmText="确认清空"
      cancelText="取消"
      :danger="true"
      @confirm="clearAllForeshadowings"
      @cancel="showClearConfirm = false"
    />
  </div>
</template>

<style scoped>
.foreshadowing-panel {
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
.stat-progress { display: flex; align-items: center; gap: 4px; }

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

.graph-area {
  width: 100%;
  height: 100%;
  position: relative;
}

.g6-container {
  width: 100%;
  height: 100%;
}

/* ── 筛选栏 ── */

.filter-bar {
  display: flex;
  gap: 4px;
  padding: 0 0 8px;
  margin-bottom: 8px;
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

/* ── 分组列表 ── */

.list-group {
  margin-bottom: 12px;
}

.group-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
  padding: 0 4px;
}

.group-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.group-label { text-transform: uppercase; letter-spacing: 0.5px; }
.group-count { opacity: 0.6; }

/* ── 伏笔卡片 ── */

.foreshadowing-card {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
  margin-bottom: 6px;
}

.foreshadowing-card:hover {
  transform: translateY(-1px);
  opacity: 0.85;
}

.card-status-badge {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  height: fit-content;
  margin-top: 1px;
}

.card-info {
  flex: 1;
  min-width: 0;
}

.card-intent {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-meta {
  font-size: 11px;
  margin-top: 3px;
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

/* ── 紧急度条 ── */

.urgency-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
}

.urgency-track {
  flex: 1;
  max-width: 120px;
  height: 5px;
  border-radius: 3px;
  overflow: hidden;
}

.urgency-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.3s ease;
}

.urgency-text {
  font-size: 10px;
  font-weight: 500;
  white-space: nowrap;
}

/* ── 回收调度 ── */

.schedule-header {
  font-size: 12px;
  padding: 0 4px 8px;
}

.schedule-card {
  display: flex;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  margin-bottom: 8px;
}

.schedule-rank {
  font-size: 22px;
  flex-shrink: 0;
  width: 32px;
  text-align: center;
  line-height: 1.2;
}

.schedule-info {
  flex: 1;
  min-width: 0;
}

.schedule-intent {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-meta {
  font-size: 11px;
  margin-top: 3px;
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.schedule-plan {
  font-size: 11px;
  margin-top: 4px;
  font-style: italic;
}

.schedule-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  justify-content: center;
}

.schedule-btn {
  padding: 4px 10px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  white-space: nowrap;
  transition: all 0.2s;
}

.schedule-btn:hover { filter: brightness(1.2); }

/* ── 空/错误状态 ── */

.empty-state, .error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 4px;
}

.empty-icon, .error-icon {
  font-size: 36px;
  opacity: 0.4;
  margin-bottom: 8px;
}

.empty-state p, .error-state p {
  margin: 0;
  font-size: 14px;
}

.empty-state .sub {
  font-size: 12px;
  opacity: 0.5;
  margin-top: 2px;
}

/* ── 详情弹窗 ── */

.modal-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  z-index: 1000;
}

.modal-card {
  width: 460px;
  max-height: 80vh;
  overflow-y: auto;
  border-radius: 14px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 600;
  font-size: 15px;
}

.modal-close {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: none;
  background: rgba(255, 255, 255, 0.06);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  transition: all 0.2s;
}

.modal-close:hover {
  background: rgba(255, 255, 255, 0.14);
}

.modal-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.section-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  opacity: 0.5;
  letter-spacing: 0.5px;
}

.section-value {
  font-size: 13px;
  line-height: 1.5;
}

/* ── 信息网格 ── */

.info-grid {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.info-row {
  display: flex;
  gap: 6px;
  font-size: 12px;
  line-height: 1.5;
  align-items: flex-start;
}

.info-key {
  font-weight: 500;
  opacity: 0.6;
  flex-shrink: 0;
  min-width: 60px;
}

.info-quote {
  line-height: 1.6;
}

.status-badge {
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  display: inline-block;
}

/* ── 状态操作按钮 ── */

.status-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.status-action-btn {
  padding: 6px 14px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.2s;
}

.status-action-btn:hover { filter: brightness(1.2); }

/* ── 弹窗动画 ── */

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-active .modal-card,
.modal-leave-active .modal-card {
  transition: transform 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .modal-card {
  transform: scale(0.95) translateY(8px);
}

.modal-leave-to .modal-card {
  transform: scale(0.95) translateY(8px);
}

/* ── 编辑回收计划 ── */

.edit-plan-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.edit-plan-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.edit-plan-row label {
  font-size: 12px;
  min-width: 80px;
  opacity: 0.6;
  flex-shrink: 0;
}

.edit-input {
  flex: 1;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
  font-size: 12px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.2s;
}

.edit-input:focus {
  border-color: rgba(255, 255, 255, 0.3);
}

.plan-edit-actions {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}

.plan-edit-btn {
  padding: 4px 10px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  background: transparent;
  transition: all 0.2s;
  margin-top: 4px;
}

.plan-edit-btn:hover {
  opacity: 0.8;
}
</style>
