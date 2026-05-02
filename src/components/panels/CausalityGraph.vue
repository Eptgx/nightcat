<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, nextTick } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useUIStore } from "../../stores/ui";
import { Graph } from "@antv/g6";
import type { CausalityNode, CausalityEdge } from "../../types/causality";
import type { TimelineEvent } from "../../types/timeline";
import type { ThemeConfig } from "../../themes";
import ConfirmDialog from "../common/ConfirmDialog.vue";

defineProps<{ fullscreen?: boolean }>();

const memory = useMemoryStore();
const ui = useUIStore();

// ─── G6 容器与实例 ────────────────────────────────────

const graphContainer = ref<HTMLDivElement>();
const graph = shallowRef<Graph | null>(null);
let resizeObs: ResizeObserver | null = null;

// ─── 节点详情弹窗 ──────────────────────────────────────

const selectedNode = ref<CausalityNode | null>(null);
const selectedEvent = computed(() =>
  selectedNode.value ? findEvent(selectedNode.value.event) : null
);

const selectedEdges = computed(() => {
  const node = selectedNode.value;
  if (!node) return [];
  return memory.causalityGraph.edges.filter(
    (e) => e.from === node.id || e.to === node.id
  );
});

function openDetail(node: CausalityNode) {
  selectedNode.value = node;
}

function closeDetail() {
  selectedNode.value = null;
}

// ─── 数据工具 ──────────────────────────────────────────

function findEvent(eventId: string): TimelineEvent | undefined {
  return memory.timeline.events.find((e) => e.id === eventId);
}

function findNodeLabel(nodeId: string): string {
  const node = memory.causalityGraph.nodes.find((n) => n.id === nodeId);
  if (!node) return nodeId;
  const detail = findEvent(node.event);
  return detail ? truncateText(detail.description, 30) : nodeId;
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen - 1) + "…" : text;
}

function formatDate(date: { month: string; day: number }): string {
  return `${date.month}${date.day}日`;
}

// ─── 标签映射 ──────────────────────────────────────────

const typeLabels: Record<string, string> = {
  cause: "因",
  effect: "果",
  both: "因果",
};

const statusLabels: Record<string, string> = {
  resolved: "已解决",
  pending: "待定",
  abandoned: "已废弃",
};

const statusIcons: Record<string, string> = {
  resolved: "✅",
  pending: "⏳",
  abandoned: "🗑️",
};

// ─── 节点 / 边配色方案 ─────────────────────────────────

const NODE_TYPE_STYLES = {
  cause: {
    fill: (t: ThemeConfig) => t.colors.info,
    stroke: (t: ThemeConfig) => t.colors.secondary,
  },
  effect: {
    fill: (t: ThemeConfig) => t.colors.warning,
    stroke: (t: ThemeConfig) => t.colors.accent,
  },
  both: {
    fill: (t: ThemeConfig) => t.colors.primary,
    stroke: (t: ThemeConfig) => t.colors.primary,
  },
};

const EDGE_STYLES: Record<
  string,
  { stroke: (t: ThemeConfig) => string; lineDash: number[]; opacity: number }
> = {
  triggers: {
    stroke: (t) => t.colors.secondary,
    lineDash: [],
    opacity: 0.8,
  },
  deepens: {
    stroke: (t) => t.colors.info,
    lineDash: [4, 4],
    opacity: 0.7,
  },
  resolves: {
    stroke: (t) => t.colors.success,
    lineDash: [],
    opacity: 0.8,
  },
  foreshadows: {
    stroke: (t) => t.colors.warning,
    lineDash: [2, 6],
    opacity: 0.6,
  },
  contradicts: {
    stroke: (t) => t.colors.error,
    lineDash: [6, 3],
    opacity: 0.8,
  },
};

// ─── G6 数据转换 ──────────────────────────────────────

const graphData = computed(() => {
  const validNodeIds = new Set(memory.causalityGraph.nodes.map((n) => n.id));
  return {
    nodes: memory.causalityGraph.nodes.map((n) => ({
      id: n.id,
      data: n,
    })),
    edges: memory.causalityGraph.edges
      .filter((e) => validNodeIds.has(e.from) && validNodeIds.has(e.to))
      .map((e) => ({
        id: `${e.from}->${e.to}`,
        source: e.from,
        target: e.to,
        data: e,
      })),
  };
});

const isEmpty = computed(() => memory.causalityGraph.nodes.length === 0);

// ─── 统计 ──────────────────────────────────────────────

const stats = computed(() => {
  const g = memory.causalityGraph;
  const causeCount = g.nodes.filter((n) => n.type === "cause").length;
  const effectCount = g.nodes.filter((n) => n.type === "effect").length;
  const bothCount = g.nodes.filter((n) => n.type === "both").length;
  const chapters = [...new Set(g.nodes.map((n) => n.chapter))].sort(
    (a, b) => a - b
  );
  return {
    nodeCount: g.nodes.length,
    edgeCount: g.edges.length,
    unresolvedCount: g.unresolvedEffects.length,
    causeCount,
    effectCount,
    bothCount,
    chapterRange:
      chapters.length > 0
        ? `${chapters[0]} - ${chapters[chapters.length - 1]}`
        : "-",
  };
});

// ─── Tooltip HTML ──────────────────────────────────────

function buildTooltipHTML(node: CausalityNode, theme: ThemeConfig): string {
  const detail = findEvent(node.event);
  const desc = detail?.description || node.id;
  const typeLabel = typeLabels[node.type] || node.type;
  const sLabel = statusLabels[node.status] || node.status;
  const dateStr = node.date ? formatDate(node.date) : "";
  const stars = "★".repeat(Math.min(node.importance, 5));
  return `
    <div style="font-size:12px;line-height:1.6;max-width:280px;color:${theme.colors.text}">
      <div style="font-weight:600;margin-bottom:4px">${desc}</div>
      <div style="color:${theme.colors.textMuted};font-size:11px">
        ${typeLabel} · 重要性 ${stars}${dateStr ? ` · ${dateStr}` : ""}<br>
        第${node.chapter}章 · ${sLabel}
      </div>
    </div>
  `;
}

// ─── 创建 / 销毁 G6 图 ────────────────────────────────

const graphError = ref<string | null>(null);

// ─── 清空确认 ────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllCausality() {
  try {
    destroyGraph();
    const cg = memory.matrix.causalityGraph;
    cg.nodes.splice(0, cg.nodes.length);
    cg.edges.splice(0, cg.edges.length);
    cg.unresolvedEffects.splice(0, cg.unresolvedEffects.length);
  } finally {
    showClearConfirm.value = false;
  }
}

function createGraph() {
  graphError.value = null;
  if (!graphContainer.value) {
    graphError.value = "容器 DOM 未就绪";
    return;
  }
  const container = graphContainer.value;
  const theme = ui.currentTheme;

  // 确保容器有有效尺寸
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w <= 0 || h <= 0) {
    graphError.value = `容器尺寸无效: ${w} x ${h}`;
    return;
  }

  try {
    const g = new Graph({
      container,
    width: container.clientWidth,
    height: container.clientHeight,
    autoFit: "view",
    layout: {
      type: "dagre",
      rankdir: "LR",
      nodesep: 30,
      ranksep: 80,
    },
    data: graphData.value,
    node: {
      type: "rect",
      style: (model: any) => {
        const d = model.data as CausalityNode;
        const s = NODE_TYPE_STYLES[d.type] || NODE_TYPE_STYLES.cause;
        return {
          size: [160, 40],
          fill: s.fill(theme),
          stroke: s.stroke(theme),
          lineWidth: 2,
          radius: 8,
          opacity: d.status === "abandoned" ? 0.4 : 1,
          cursor: "pointer",
          labelText: truncateText(
            findEvent(d.event)?.description || d.id,
            16
          ),
          labelFill: theme.colors.text,
          labelFontSize: 11,
          labelPlacement: "center",
        };
      },
      state: {
        active: {
          lineWidth: 3,
          stroke: theme.colors.primary,
          shadowBlur: 10,
          shadowColor: theme.colors.primary + "66",
        },
        inactive: {
          opacity: 0.25,
        },
      },
    },
    edge: {
      type: "line",
      style: (model: any) => {
        const d = model.data as CausalityEdge;
        const rel = EDGE_STYLES[d.relation] || EDGE_STYLES.triggers;
        return {
          stroke: rel.stroke(theme),
          lineWidth: d.strength >= 7 ? 2.5 : 1.5,
          lineDash: rel.lineDash,
          opacity: rel.opacity,
          endArrow: true,
          labelText: d.delay !== "0" && d.delay !== "" ? d.delay : "",
          labelFill: theme.colors.textMuted,
          labelFontSize: 9,
          labelBackground: true,
          labelBackgroundFill: theme.colors.surface,
          labelBackgroundOpacity: 0.8,
          labelBackgroundRadius: 2,
        };
      },
      state: {
        active: {
          opacity: 1,
          lineWidth: 3,
        },
        inactive: {
          opacity: 0.1,
        },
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
          return buildTooltipHTML(item.data as CausalityNode, theme);
        },
      },
    ],
  });

  g.render();
  graph.value = g;

  // 确保视图适应画布大小
  if (container.clientWidth > 0 && container.clientHeight > 0) {
    g.fitView();
  }

  // 交互事件
  g.on("node:click", (event: any) => {
    const nodeId = event.target?.id;
    if (nodeId && graph.value) {
      const nodeData = graph.value.getNodeData(nodeId);
      const causalityNode = nodeData?.data as CausalityNode | undefined;
      if (causalityNode) openDetail(causalityNode);
    }
  });

  g.on("canvas:click", () => {
    closeDetail();
  });

  // 自适应尺寸
  resizeObs = new ResizeObserver(() => {
    if (graphContainer.value) {
      const w = graphContainer.value.clientWidth;
      const h = graphContainer.value.clientHeight;
      if (w > 0 && h > 0) {
        g.setSize(w, h);
      }
    }
  });
  resizeObs.observe(container);
    } catch (e: any) {
      graphError.value = `G6 图创建失败: ${e?.message || e}`;
      console.error("[CausalityGraph] G6 error:", e);
    }
}

function destroyGraph() {
  resizeObs?.disconnect();
  resizeObs = null;
  graph.value?.destroy();
  graph.value = null;
}

// ─── 生命周期 ──────────────────────────────────────────

onMounted(() => {
  nextTick(() => createGraph());
});

onUnmounted(() => {
  destroyGraph();
});

// ─── Watchers ──────────────────────────────────────────

watch(
  graphData,
  (newData) => {
    if (graph.value) {
      graph.value.setData(newData);
      graph.value.render();
    }
  },
  { deep: true }
);

watch(
  () => ui.currentThemeIndex,
  () => {
    destroyGraph();
    nextTick(() => createGraph());
  }
);
</script>

<template>
  <div
    class="causality-panel"
    :class="{ fullscreen }"
    :style="{
      color: ui.currentTheme.colors.text,
      fontFamily: ui.currentTheme.fonts.ui,
    }"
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
        <span class="stat-icon">📊</span>
        <span><strong>{{ stats.nodeCount }}</strong> 节点</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🔗</span>
        <span><strong>{{ stats.edgeCount }}</strong> 关系</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">⚠️</span>
        <span><strong>{{ stats.unresolvedCount }}</strong> 未解决</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">📖</span>
        <span>{{ stats.chapterRange }} 章</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">{{ stats.causeCount + stats.effectCount + stats.bothCount > 0 ? '📊' : '' }}</span>
        <span>因 {{ stats.causeCount }} / 果 {{ stats.effectCount }}</span>
      </div>
      <button class="clear-btn" @click="showClearConfirm = true" title="清空所有因果数据">🗑️</button>
    </div>

    <!-- 图容器 -->
    <div class="graph-area">
      <div
        v-if="!isEmpty && !graphError"
        ref="graphContainer"
        class="g6-container"
      />
      <div
        v-if="graphError"
        class="error-state"
        :style="{ color: ui.currentTheme.colors.error }"
      >
        <div class="error-icon">⚠️</div>
        <p class="error-msg">{{ graphError }}</p>
      </div>
      <div
        v-if="isEmpty && !graphError"
        class="empty-state"
        :style="{ color: ui.currentTheme.colors.textMuted }"
      >
        <div class="empty-icon">🔗</div>
        <p>暂无因果数据</p>
        <p class="sub">在编辑器工具栏点击「🧠 提取记忆」后，因果图将在此展示</p>
      </div>
    </div>

    <!-- 节点详情弹窗 -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="selectedNode"
          class="node-modal-overlay"
          @click.self="closeDetail"
        >
          <div
            class="node-modal-card"
            :style="{
              background: ui.currentTheme.glass.modal,
              backdropFilter: ui.currentTheme.glass.blurHeavy,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              color: ui.currentTheme.colors.text,
            }"
          >
            <!-- 头 -->
            <div class="modal-header">
              <span class="modal-title">
                {{ statusIcons[selectedNode.status] || '📌' }} 因果节点详情
              </span>
              <button
                class="modal-close"
                :style="{ color: ui.currentTheme.colors.textMuted }"
                @click="closeDetail"
              >✕</button>
            </div>

            <!-- 事件描述 -->
            <div class="modal-section">
              <div class="section-label">事件描述</div>
              <div class="section-value">
                {{ selectedEvent?.description || selectedNode.event }}
              </div>
            </div>

            <!-- 元数据 -->
            <div class="modal-row">
              <span>
                类型: <strong>{{ typeLabels[selectedNode.type] || selectedNode.type }}</strong>
              </span>
              <span>重要性: {{ '★'.repeat(Math.min(selectedNode.importance, 5)) }}</span>
              <span>状态: {{ statusLabels[selectedNode.status] || selectedNode.status }}</span>
            </div>
            <div class="modal-row">
              <span v-if="selectedNode.date">时间: {{ formatDate(selectedNode.date) }}</span>
              <span>章节: 第{{ selectedNode.chapter }}章</span>
            </div>

            <!-- 前因 -->
            <div
              v-if="selectedNode.causes.length > 0"
              class="modal-section"
            >
              <div class="section-label">前因 ({{ selectedNode.causes.length }})</div>
              <div class="ref-list">
                <div
                  v-for="cId in selectedNode.causes"
                  :key="cId"
                  class="ref-item"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >{{ findNodeLabel(cId) }}</div>
              </div>
            </div>

            <!-- 后果 -->
            <div
              v-if="selectedNode.effects.length > 0"
              class="modal-section"
            >
              <div class="section-label">后果 ({{ selectedNode.effects.length }})</div>
              <div class="ref-list">
                <div
                  v-for="eId in selectedNode.effects"
                  :key="eId"
                  class="ref-item"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >{{ findNodeLabel(eId) }}</div>
              </div>
            </div>

            <!-- 原文摘录 -->
            <div
              v-if="selectedNode.originalSnippet"
              class="modal-section"
            >
              <div class="section-label">原文摘录</div>
              <div
                class="snippet-block"
                :style="{
                  background: ui.currentTheme.glass.card,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
              >{{ selectedNode.originalSnippet }}</div>
              <div
                v-if="selectedNode.snippetChapter"
                class="snippet-chapter"
                :style="{ color: ui.currentTheme.colors.textMuted }"
              >出自 第{{ selectedNode.snippetChapter }}章</div>
            </div>

            <!-- 关联边 -->
            <div class="modal-section">
              <div class="section-label">关联边</div>
              <div class="edge-list">
                <div
                  v-for="edge in selectedEdges"
                  :key="edge.from + edge.to"
                  class="edge-item"
                  :style="{
                    borderLeft: `3px solid ${
                      EDGE_STYLES[edge.relation]?.stroke(ui.currentTheme) || ui.currentTheme.colors.textMuted
                    }`,
                  }"
                >
                  <span class="edge-dir">
                    {{ edge.from === selectedNode.id ? '→' : '←' }}
                  </span>
                  <span class="edge-rel">{{ edge.relation }}</span>
                  <span class="edge-delay" :style="{ color: ui.currentTheme.colors.textMuted }">
                    {{ edge.delay ? ` (${edge.delay})` : '' }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>

  <ConfirmDialog
    :visible="showClearConfirm"
    title="清空因果图"
    message="确定要清空所有因果数据吗？此操作不可撤销。"
    confirmText="确认清空"
    cancelText="取消"
    :danger="true"
    @confirm="clearAllCausality"
    @cancel="showClearConfirm = false"
  />
</template>

<style scoped>
.causality-panel {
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

.stat-icon {
  font-size: 13px;
}

.stat-sep {
  opacity: 0.3;
  font-size: 11px;
}

.stat-item strong {
  font-weight: 600;
}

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

/* ── 图区域 ── */

.graph-area {
  flex: 1;
  min-height: 0;
  position: relative;
  margin: 0 4px 4px;
}

.g6-container {
  width: 100%;
  height: 100%;
}

/* ── 空状态 ── */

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

/* ── 节点详情弹窗 ── */

.node-modal-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  z-index: 1000;
}

.node-modal-card {
  width: 420px;
  max-height: 80vh;
  overflow-y: auto;
  border-radius: 14px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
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
  gap: 4px;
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

.modal-row {
  display: flex;
  gap: 16px;
  font-size: 12px;
  opacity: 0.8;
  flex-wrap: wrap;
}

.modal-row strong {
  font-weight: 600;
}

.ref-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ref-item {
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 4px;
}

.snippet-block {
  font-size: 12px;
  line-height: 1.6;
  padding: 10px 12px;
  border-radius: 8px;
  font-style: italic;
}

.snippet-chapter {
  font-size: 11px;
  opacity: 0.6;
  margin-top: 2px;
}

.edge-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.edge-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 4px;
}

.edge-dir {
  font-weight: 600;
  font-size: 14px;
}

.edge-rel {
  font-weight: 500;
}

.edge-delay {
  font-size: 11px;
}

/* ── 弹窗动画 ── */

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-active .node-modal-card,
.modal-leave-active .node-modal-card {
  transition: transform 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .node-modal-card {
  transform: scale(0.95) translateY(8px);
}

.modal-leave-to .node-modal-card {
  transform: scale(0.95) translateY(8px);
}
</style>
