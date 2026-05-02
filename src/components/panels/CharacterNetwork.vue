<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, nextTick } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useUIStore } from "../../stores/ui";
import { Graph } from "@antv/g6";
import { use } from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import VChart from "vue-echarts";
import type { CharacterProfile, CharacterConstitution, CharacterState, CharacterRelation } from "../../types/character";
import type { ThemeConfig } from "../../themes";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import { generateCharacterConstitutions } from "../../api/ai/generation";

use([CanvasRenderer, LineChart, TooltipComponent, GridComponent, LegendComponent]);

defineProps<{ fullscreen?: boolean }>();

const memory = useMemoryStore();
const ui = useUIStore();

// ─── 标签页切换 ────────────────────────────────────

type TabId = "list" | "graph" | "timeline" | "constitution";
const activeTab = ref<TabId>("list");

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: "list", label: "角色列表", icon: "📋" },
  { id: "graph", label: "关系图", icon: "🕸️" },
  { id: "timeline", label: "状态时间轴", icon: "📈" },
  { id: "constitution", label: "宪法编辑", icon: "📜" },
];

// ─── 统计 ──────────────────────────────────────────

const stats = computed(() => {
  const chars = memory.characters;
  const withRelations = chars.filter((c) => c.relationships.length > 0).length;
  const withConstitution = chars.filter((c) => c.constitution).length;
  return {
    total: chars.length,
    withRelations,
    withConstitution,
  };
});

// ─── 角色详情弹窗 ──────────────────────────────────

const selectedCharacter = ref<CharacterProfile | null>(null);

function openDetail(char: CharacterProfile) {
  selectedCharacter.value = char;
}
function closeDetail() {
  selectedCharacter.value = null;
}

// ─── 宪法编辑 ──────────────────────────────────────

const constitutionEditChar = ref<CharacterProfile | null>(null);
const editConstitution = ref<CharacterConstitution>({
  corePrinciples: [],
  fears: [],
  drives: [],
  moralConstraints: [],
  voicePattern: "",
});
const confirmDialog = ref({ visible: false, message: "", onConfirm: () => {} });

// ─── AI 自动生成宪法 ──────────────────────────────
const genLoading = ref(false);
const genProgress = ref(0);
const genStep = ref(0);
const genError = ref<string | null>(null);
const genResult = ref<string | null>(null);

const GEN_STEPS = [
  { step: 0, label: "正在收集角色数据..." },
  { step: 1, label: "正在分析角色行为和关系..." },
  { step: 2, label: "正在推断核心原则..." },
  { step: 3, label: "正在识别恐惧和驱动..." },
  { step: 4, label: "正在分析道德约束和说话风格..." },
  { step: 5, label: "正在生成宪法..." },
];

async function autoGenerateConstitutions() {
  if (memory.characters.length === 0) return;
  genLoading.value = true;
  genError.value = null;
  genResult.value = null;
  genProgress.value = 0;
  genStep.value = 0;

  // 模拟进度推进（实际 AI 调用是异步的）
  const advanceStep = () => {
    if (genStep.value < 5) {
      genStep.value++;
      genProgress.value = Math.min(100, genStep.value * 18 + 5);
    }
  };
  const stepTimer = setInterval(advanceStep, 2000);

  try {
    const result = await generateCharacterConstitutions();
    clearInterval(stepTimer);

    if (!result.success) {
      genError.value = result.error || "AI 生成失败";
      return;
    }

    genStep.value = 5;
    genProgress.value = 100;

    // 写入 store
    for (const [charId, constitution] of Object.entries(result.constitutions)) {
      memory.setCharacterConstitution(charId, constitution);
    }

    // 如果当前正在编辑某个角色，刷新表单
    if (constitutionEditChar.value) {
      const updated = memory.characters.find((c) => c.id === constitutionEditChar.value!.id);
      if (updated && updated.constitution) {
        editConstitution.value = {
          corePrinciples: [...(updated.constitution.corePrinciples ?? [])],
          fears: [...(updated.constitution.fears ?? [])],
          drives: [...(updated.constitution.drives ?? [])],
          moralConstraints: [...(updated.constitution.moralConstraints ?? [])],
          voicePattern: updated.constitution.voicePattern ?? "",
        };
      }
    }

    genResult.value = `✅ 已为 ${result.count} 个角色生成/增强宪法`;
  } catch (err: any) {
    clearInterval(stepTimer);
    genError.value = err.message || "生成过程发生异常";
  } finally {
    genLoading.value = false;
  }
}

// ─── 清空确认 ────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllCharacters() {
  try {
    destroyGraph();
    const chars = memory.matrix.characters;
    chars.splice(0, chars.length);
  } finally {
    showClearConfirm.value = false;
  }
}

function openConstitutionEditor(char: CharacterProfile) {
  constitutionEditChar.value = char;
  editConstitution.value = {
    corePrinciples: [...(char.constitution?.corePrinciples ?? [])],
    fears: [...(char.constitution?.fears ?? [])],
    drives: [...(char.constitution?.drives ?? [])],
    moralConstraints: [...(char.constitution?.moralConstraints ?? [])],
    voicePattern: char.constitution?.voicePattern ?? "",
  };
  activeTab.value = "constitution";
}

function saveConstitution() {
  if (!constitutionEditChar.value) return;
  memory.setCharacterConstitution(constitutionEditChar.value.id, { ...editConstitution.value });
  constitutionEditChar.value = null;
}

function cancelConstitutionEdit() {
  constitutionEditChar.value = null;
}

function addToList(list: string[], value: string) {
  if (value.trim()) list.push(value.trim());
}

function removeFromList(list: string[], index: number) {
  list.splice(index, 1);
}

// ─── 状态时间轴计算 ────────────────────────────────

/** 当前选中的时间轴角色 ID（空 = 全部） */
const timelineSelectedChar = ref<string>("");

const timelineChartOption = computed(() => {
  const chars = memory.characters;
  if (chars.length === 0 || chars.every((c) => c.stateHistory.length === 0)) return null;

  const theme = ui.currentTheme;
  const dimColors: Record<string, string> = {
    physical: theme.colors.error,
    mental: theme.colors.secondary,
    social: theme.colors.info,
    knowledge: theme.colors.success,
  };

  const series: any[] = [];
  const allChapters = new Set<number>();
  const filteredChars = timelineSelectedChar.value
    ? chars.filter((c) => c.id === timelineSelectedChar.value)
    : chars;

  for (const char of filteredChars) {
    if (char.stateHistory.length === 0) continue;
    char.stateHistory.forEach((s) => allChapters.add(s.chapter));

    // 将状态维度映射到数值
    for (const dim of ["physical", "mental", "social", "knowledge"] as const) {
      const data = char.stateHistory.map((s) => ({
        chapter: s.chapter,
        value: stateToScore(s.state[dim]),
        label: s.state[dim],
      }));
      if (data.length === 0) continue;
      series.push({
        name: `${dimLabel(dim)}`,
        type: "line",
        smooth: true,
        data: data.map((d) => [d.chapter, d.value]),
        lineStyle: { color: dimColors[dim], width: 2.5 },
        itemStyle: { color: dimColors[dim] },
        symbol: "circle",
        symbolSize: 6,
      });
    }
  }

  const sortedChapters = [...allChapters].sort((a, b) => a - b);

  return {
    tooltip: {
      trigger: "item",
      formatter: (params: any) => {
        const dimName = params.seriesName ?? "";
        const chapter = params.data[0];
        const score = params.data[1];
        const stateValue = scoreToLabel(score);
        const charName = timelineSelectedChar.value
          ? memory.characters.find((c) => c.id === timelineSelectedChar.value)?.name ?? ""
          : "";
        return `
          <strong>${charName}</strong><br/>
          📖 第${chapter}章<br/>
          ${dimName}: ${stateValue}
        `;
      },
      backgroundColor: theme.glass.tooltip,
      borderColor: theme.colors.borderGlass,
      borderWidth: 1,
      textStyle: { color: theme.colors.text, fontSize: 12 },
      extraCssText: "backdrop-filter:blur(12px);border-radius:8px;padding:10px 14px",
    },
    legend: {
      data: ["体能", "心境", "社交", "知识"],
      bottom: 0,
      textStyle: { color: theme.colors.textMuted, fontSize: 11 },
    },
    grid: {
      left: 10,
      right: 20,
      top: 10,
      bottom: 50,
      containLabel: true,
    },
    xAxis: {
      type: "value",
      min: sortedChapters.length > 0 ? sortedChapters[0] - 0.5 : 0,
      max: sortedChapters.length > 0 ? sortedChapters[sortedChapters.length - 1] + 0.5 : 1,
      splitLine: { show: false },
      axisLabel: {
        formatter: (v: number) => `第${v}章`,
        color: theme.colors.textMuted,
        fontSize: 11,
      },
      axisLine: { lineStyle: { color: theme.colors.borderGlass } },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 5,
      interval: 1,
      splitLine: {
        lineStyle: { type: "dashed", color: theme.colors.borderGlass },
      },
      axisLabel: {
        formatter: (v: number) => ["", "差", "中下", "正常", "良好", "极佳"][Math.round(v)] ?? "",
        color: theme.colors.textMuted,
        fontSize: 11,
      },
      axisLine: { show: false },
    },
    series,
  };
});

// ─── 关系图 G6 ────────────────────────────────────

const graphContainer = ref<HTMLDivElement>();
const graph = shallowRef<Graph | null>(null);
const graphError = ref<string | null>(null);
let resizeObs: ResizeObserver | null = null;

const graphData = computed(() => {
  const chars = memory.characters;
  // 按 ID 去重（防止历史数据中残留重复 ID）
  const seen = new Set<string>();
  const uniqueChars = chars.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  const validIds = new Set(uniqueChars.map((c) => c.id));
  return {
    nodes: uniqueChars.map((c) => ({
      id: c.id,
      data: c,
    })),
    edges: uniqueChars.flatMap((c) =>
      c.relationships
        .filter((r) => validIds.has(r.targetId))
        .map((r) => ({
          id: `${c.id}->${r.targetId}`,
          source: c.id,
          target: r.targetId,
          data: r,
        }))
    ),
  };
});

const graphEmpty = computed(() => memory.characters.length === 0);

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
        linkDistance: 150,
        damping: 0.8,
      },
      data: graphData.value,
      node: {
        type: "circle",
        style: (model: any) => {
          const d = model.data as CharacterProfile;
          const hasConstitution = !!d.constitution;
          return {
            size: 50,
            fill: d.currentState ? getStateColor(d.currentState, theme) : "#888",
            stroke: hasConstitution ? "#ffd54f" : "#ffffff66",
            lineWidth: hasConstitution ? 3 : 1,
            cursor: "pointer",
            labelText: d.name,
            labelFill: "#ffffff",
            labelFontSize: 13,
            labelFontWeight: "bold",
            labelPlacement: "bottom",
            labelOffsetY: 8,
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
        style: (model: any) => {
          const d = model.data as CharacterRelation;
          return {
            stroke: theme.colors.info,
            lineWidth: 1.5,
            opacity: 0.6,
            endArrow: true,
            labelText: d.relation,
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
            lineWidth: 2.5,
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
            const d = item.data as CharacterProfile;
            const state = d.currentState;
            const stateHtml = state
              ? `体:${state.physical} 心:${state.mental} 社:${state.social}`
              : "暂无状态";
            return `
              <div style="font-size:12px;line-height:1.6;max-width:240px;color:${theme.colors.text}">
                <div style="font-weight:600;margin-bottom:4px">${d.name}</div>
                <div style="color:${theme.colors.textMuted};font-size:11px">
                  ${stateHtml}<br>
                  关系: ${d.relationships.length} 人 · ${d.stateHistory.length} 次状态变更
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
        const char = nodeData?.data as CharacterProfile | undefined;
        if (char) openDetail(char);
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
    graphError.value = `关系图创建失败: ${e?.message || e}`;
    console.error("[CharacterNetwork] G6 error:", e);
  }
}

function destroyGraph() {
  resizeObs?.disconnect();
  resizeObs = null;
  graph.value?.destroy();
  graph.value = null;
}

// ─── 工具函数 ──────────────────────────────────────

function dimLabel(dim: string): string {
  return { physical: "体能", mental: "心境", social: "社交", knowledge: "知识" }[dim] ?? dim;
}

function stateToScore(state: string): number {
  const map: Record<string, number> = {
    "极佳": 5, "良好": 4, "正常": 3, "中下": 2, "差": 1,
    "优秀": 5, "健康": 4, "平静": 3.5, "中立": 3, "怀疑": 2, "恐惧": 1.5, "重伤": 1, "昏迷": 0,
  };
  return map[state] ?? 3;
}

function scoreToLabel(score: number): string {
  const labels = ["", "差", "中下", "正常", "良好", "极佳"];
  const idx = Math.round(score);
  return labels[Math.max(0, Math.min(5, idx))] ?? `${score}`;
}

function getStateColor(state: CharacterState, _theme: ThemeConfig): string {
  const score = (stateToScore(state.physical) + stateToScore(state.mental) + stateToScore(state.social)) / 3;
  if (score >= 4) return "#4caf50";
  if (score >= 3) return "#42a5f5";
  if (score >= 2) return "#ff9800";
  return "#ef5350";
}

function formatState(state: CharacterState): { label: string; score: number }[] {
  return [
    { label: "体能", score: stateToScore(state.physical) },
    { label: "心境", score: stateToScore(state.mental) },
    { label: "社交", score: stateToScore(state.social) },
    { label: "知识", score: stateToScore(state.knowledge) },
  ];
}

function relationColor(relation: string): string {
  const positive = ["朋友", "信任", "盟友", "师徒", "恋人", "家人", "帮助"];
  const negative = ["敌人", "仇恨", "怀疑", "厌恶", "对手", "背叛"];
  if (positive.some((p) => relation.includes(p))) return "#4a9b7f";
  if (negative.some((n) => relation.includes(n))) return "#c4533a";
  return "#4a7a9c";
}

function listToText(arr: string[] | undefined): string {
  if (!arr || arr.length === 0) return "无";
  return arr.join("、");
}

// ─── 生命周期 ──────────────────────────────────────

onMounted(() => { if (activeTab.value === "graph") nextTick(() => requestAnimationFrame(() => createGraph())); });
onUnmounted(() => destroyGraph());

watch(activeTab, (tab) => {
  if (tab === "graph") {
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

// 切换角色时同步宪法编辑表单
watch(constitutionEditChar, (char) => {
  if (char) {
    editConstitution.value = {
      corePrinciples: [...(char.constitution?.corePrinciples ?? [])],
      fears: [...(char.constitution?.fears ?? [])],
      drives: [...(char.constitution?.drives ?? [])],
      moralConstraints: [...(char.constitution?.moralConstraints ?? [])],
      voicePattern: char.constitution?.voicePattern ?? "",
    };
  }
});
</script>

<template>
  <div
    class="character-panel"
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
        <span class="stat-icon">👥</span>
        <span><strong>{{ stats.total }}</strong> 角色</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🔗</span>
        <span><strong>{{ stats.withRelations }}</strong> 有关系</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">📜</span>
        <span><strong>{{ stats.withConstitution }}</strong> 有宪法</span>
      </div>
      <button class="clear-btn" @click="showClearConfirm = true" title="清空所有角色数据">🗑️</button>
      <button
        class="clear-btn ai-gen-sm-btn"
        :disabled="genLoading"
        title="AI 自动生成角色宪法"
        @click="autoGenerateConstitutions()"
        :style="genLoading ? {} : { borderColor: ui.currentTheme.colors.secondary + '44', color: ui.currentTheme.colors.secondary }"
      >🤖</button>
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

      <!-- ──────── 角色列表 ──────── -->
      <div v-if="activeTab === 'list'" class="scroll-area">
        <div v-if="stats.total > 0" class="char-grid">
          <div
            v-for="char in memory.characters"
            :key="char.id"
            class="char-card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
            @click="openDetail(char)"
          >
            <div class="char-avatar" :style="{ background: char.currentState ? getStateColor(char.currentState, ui.currentTheme) : ui.currentTheme.colors.textMuted }">
              {{ char.name[0] }}
            </div>
            <div class="char-info">
              <div class="char-name">{{ char.name }}</div>
              <div class="char-state" :style="{ color: ui.currentTheme.colors.textMuted }">
                <span v-if="char.currentState">
                  体:{{ char.currentState.physical }} 心:{{ char.currentState.mental }}
                </span>
                <span v-else>暂无状态</span>
              </div>
              <div class="char-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                <span>{{ char.relationships.length }} 关系</span>
                <span>·</span>
                <span>{{ char.stateHistory.length }} 次变更</span>
                <span v-if="char.constitution">· 📜 有宪法</span>
              </div>
            </div>
            <button
              class="char-constitution-btn"
              :style="{ color: ui.currentTheme.colors.textMuted }"
              title="编辑宪法"
              @click.stop="openConstitutionEditor(char)"
            >📜</button>
          </div>
        </div>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">🕸️</div>
          <p>暂无角色数据</p>
          <p class="sub">在编辑器工具栏点击「🧠 提取记忆」后，角色将在此展示</p>
        </div>
      </div>

      <!-- ──────── 关系图 ──────── -->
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
          <p>暂无角色关系数据</p>
          <p class="sub">提取记忆后，角色关系图谱将在此展示</p>
        </div>
      </div>

      <!-- ──────── 状态时间轴 ──────── -->
      <div v-if="activeTab === 'timeline'" class="timeline-tab">
        <div
          v-if="stats.total > 0"
          class="timeline-selector"
          :style="{ color: ui.currentTheme.colors.textMuted }"
        >
          <span>📈 选择角色：</span>
          <select
            v-model="timelineSelectedChar"
            :style="{
              background: ui.currentTheme.glass.card,
              color: ui.currentTheme.colors.text,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <option value="">全部角色</option>
            <option
              v-for="char in memory.characters"
              :key="char.id"
              :value="char.id"
            >{{ char.name }}</option>
          </select>
        </div>
        <div class="chart-area">
          <VChart
            v-if="timelineChartOption"
            :option="timelineChartOption"
            autoresize
            style="width:100%;height:100%"
          />
          <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
            <div class="empty-icon">📈</div>
            <p v-if="stats.total === 0">暂无角色数据</p>
            <p v-else>暂无状态变化历史</p>
            <p class="sub">提取记忆后角色状态变化将在此展示</p>
          </div>
        </div>
      </div>

      <!-- ──────── 宪法编辑 ──────── -->
      <div v-if="activeTab === 'constitution'" class="scroll-area">
        <div v-if="stats.total === 0" class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">📜</div>
          <p>暂无角色数据</p>
          <p class="sub">提取记忆后即可编辑角色宪法</p>
        </div>
        <template v-else>
          <!-- 角色选择器 -->
          <div class="char-selector" :style="{ color: ui.currentTheme.colors.textMuted }">
            <span>选择角色：</span>
            <select
              v-model="constitutionEditChar"
              :style="{
                background: ui.currentTheme.glass.card,
                color: ui.currentTheme.colors.text,
                border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              }"
            >
              <option :value="null" disabled>-- 选择一个角色 --</option>
              <option
                v-for="char in memory.characters"
                :key="char.id"
                :value="char"
              >{{ char.name }}</option>
            </select>
          </div>

          <!-- 生成进度 -->
          <div v-if="genLoading" class="gen-progress">
            <div class="progress-steps">
              <div
                v-for="s in GEN_STEPS"
                :key="s.step"
                class="progress-step"
                :class="{
                  done: s.step < genStep,
                  active: s.step === genStep,
                  future: s.step > genStep,
                }"
              >
                <span class="step-dot">
                  {{ s.step < genStep ? '✓' : s.step === genStep ? '●' : '○' }}
                </span>
                <span class="step-label">{{ s.label }}</span>
              </div>
            </div>
            <div class="progress-bar-track">
              <div class="progress-bar-fill" :style="{ width: genProgress + '%' }" />
              <span class="progress-bar-text">{{ genProgress }}%</span>
            </div>
          </div>

          <!-- 错误提示 -->
          <div v-if="genError" class="gen-msg gen-error" :style="{ background: ui.currentTheme.colors.error + '15', border: `1px solid ${ui.currentTheme.colors.error}33` }">
            <span>⚠️</span>
            <span>{{ genError }}</span>
          </div>

          <!-- 成功提示 -->
          <div v-if="genResult" class="gen-msg gen-success" :style="{ background: ui.currentTheme.colors.success + '15', border: `1px solid ${ui.currentTheme.colors.success}33` }">
            <span>✅</span>
            <span>{{ genResult }}</span>
          </div>

          <div v-if="constitutionEditChar" class="constitution-form">
            <!-- 核心原则 -->
            <div class="form-section">
              <label class="form-label">核心原则</label>
              <div class="tag-list">
                <span
                  v-for="(item, idx) in editConstitution.corePrinciples"
                  :key="idx"
                  class="tag"
                  :style="{
                    background: ui.currentTheme.colors.primary + '22',
                    border: `1px solid ${ui.currentTheme.colors.primary}44`,
                  }"
                >
                  {{ item }}
                  <button class="tag-remove" @click="removeFromList(editConstitution.corePrinciples, idx)">×</button>
                </span>
              </div>
              <input
                class="tag-input"
                :style="{
                  background: ui.currentTheme.glass.card,
                  color: ui.currentTheme.colors.text,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                placeholder="输入原则后按 Enter"
                @keydown.enter="(e) => { const v = (e.target as HTMLInputElement).value; addToList(editConstitution.corePrinciples, v); (e.target as HTMLInputElement).value = ''; }"
              />
            </div>

            <!-- 恐惧 -->
            <div class="form-section">
              <label class="form-label">恐惧</label>
              <div class="tag-list">
                <span
                  v-for="(item, idx) in editConstitution.fears"
                  :key="idx"
                  class="tag"
                  :style="{
                    background: ui.currentTheme.colors.error + '22',
                    border: `1px solid ${ui.currentTheme.colors.error}44`,
                  }"
                >
                  {{ item }}
                  <button class="tag-remove" @click="removeFromList(editConstitution.fears, idx)">×</button>
                </span>
              </div>
              <input
                class="tag-input"
                :style="{
                  background: ui.currentTheme.glass.card,
                  color: ui.currentTheme.colors.text,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                placeholder="输入恐惧后按 Enter"
                @keydown.enter="(e) => { const v = (e.target as HTMLInputElement).value; addToList(editConstitution.fears, v); (e.target as HTMLInputElement).value = ''; }"
              />
            </div>

            <!-- 驱动 -->
            <div class="form-section">
              <label class="form-label">驱动</label>
              <div class="tag-list">
                <span
                  v-for="(item, idx) in editConstitution.drives"
                  :key="idx"
                  class="tag"
                  :style="{
                    background: ui.currentTheme.colors.success + '22',
                    border: `1px solid ${ui.currentTheme.colors.success}44`,
                  }"
                >
                  {{ item }}
                  <button class="tag-remove" @click="removeFromList(editConstitution.drives, idx)">×</button>
                </span>
              </div>
              <input
                class="tag-input"
                :style="{
                  background: ui.currentTheme.glass.card,
                  color: ui.currentTheme.colors.text,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                placeholder="输入驱动后按 Enter"
                @keydown.enter="(e) => { const v = (e.target as HTMLInputElement).value; addToList(editConstitution.drives, v); (e.target as HTMLInputElement).value = ''; }"
              />
            </div>

            <!-- 道德约束 -->
            <div class="form-section">
              <label class="form-label">道德约束</label>
              <div class="tag-list">
                <span
                  v-for="(item, idx) in editConstitution.moralConstraints"
                  :key="idx"
                  class="tag"
                  :style="{
                    background: ui.currentTheme.colors.warning + '22',
                    border: `1px solid ${ui.currentTheme.colors.warning}44`,
                  }"
                >
                  {{ item }}
                  <button class="tag-remove" @click="removeFromList(editConstitution.moralConstraints, idx)">×</button>
                </span>
              </div>
              <input
                class="tag-input"
                :style="{
                  background: ui.currentTheme.glass.card,
                  color: ui.currentTheme.colors.text,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                placeholder="输入约束后按 Enter"
                @keydown.enter="(e) => { const v = (e.target as HTMLInputElement).value; addToList(editConstitution.moralConstraints, v); (e.target as HTMLInputElement).value = ''; }"
              />
            </div>

            <!-- 说话风格 -->
            <div class="form-section">
              <label class="form-label">说话风格</label>
              <input
                class="tag-input"
                :style="{
                  background: ui.currentTheme.glass.card,
                  color: ui.currentTheme.colors.text,
                  border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                }"
                v-model="editConstitution.voicePattern"
                placeholder="描述角色的说话习惯和语气"
              />
            </div>

            <!-- 保存按钮 -->
            <div class="form-actions">
              <button
                class="action-btn secondary"
                :style="{ color: ui.currentTheme.colors.text }"
                @click="cancelConstitutionEdit()"
              >取消</button>
              <button
                class="action-btn primary"
                :style="{
                  background: ui.currentTheme.colors.primary + '33',
                  color: ui.currentTheme.colors.text,
                }"
                @click="saveConstitution()"
              >保存宪法</button>
            </div>
          </div>
        </template>
      </div>

    </div>

    <!-- ──────── 角色详情弹窗 ──────── -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="selectedCharacter" class="modal-overlay" @click.self="closeDetail">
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
              <span class="modal-title">{{ selectedCharacter.name }}</span>
              <button class="modal-close" :style="{ color: ui.currentTheme.colors.textMuted }" @click="closeDetail">✕</button>
            </div>

            <!-- 当前状态 -->
            <div v-if="selectedCharacter.currentState" class="modal-section">
              <div class="section-label">当前状态</div>
              <div class="state-bars">
                <div
                  v-for="s in formatState(selectedCharacter.currentState)"
                  :key="s.label"
                  class="state-bar-row"
                >
                  <span class="state-bar-label">{{ s.label }}</span>
                  <div class="state-bar-track" :style="{ background: ui.currentTheme.colors.borderGlass + '66' }">
                    <div
                      class="state-bar-fill"
                      :style="{
                        width: (s.score / 5 * 100) + '%',
                        background: s.score >= 4 ? ui.currentTheme.colors.success : s.score >= 3 ? ui.currentTheme.colors.info : s.score >= 2 ? ui.currentTheme.colors.warning : ui.currentTheme.colors.error,
                      }"
                    />
                  </div>
                  <span class="state-bar-value">{{ ['','差','中下','正常','良好','极佳'][Math.round(s.score)] }}</span>
                </div>
              </div>
            </div>
            <div v-else class="modal-section">
              <div class="section-label">当前状态</div>
              <div class="section-value" :style="{ color: ui.currentTheme.colors.textMuted }">暂无状态记录</div>
            </div>

            <!-- 宪法 -->
            <div v-if="selectedCharacter.constitution" class="modal-section">
              <div class="section-label">宪法</div>
              <div class="constitution-summary">
                <div class="const-item">
                  <span class="const-key">原则：</span>
                  <span>{{ listToText(selectedCharacter.constitution.corePrinciples) }}</span>
                </div>
                <div class="const-item">
                  <span class="const-key">恐惧：</span>
                  <span>{{ listToText(selectedCharacter.constitution.fears) }}</span>
                </div>
                <div class="const-item">
                  <span class="const-key">驱动：</span>
                  <span>{{ listToText(selectedCharacter.constitution.drives) }}</span>
                </div>
                <div class="const-item" v-if="selectedCharacter.constitution.voicePattern">
                  <span class="const-key">说话风格：</span>
                  <span>{{ selectedCharacter.constitution.voicePattern }}</span>
                </div>
              </div>
            </div>

            <!-- 关系 -->
            <div class="modal-section">
              <div class="section-label">关系 ({{ selectedCharacter.relationships.length }})</div>
              <div v-if="selectedCharacter.relationships.length > 0" class="relation-list">
                <div
                  v-for="rel in selectedCharacter.relationships"
                  :key="rel.targetId"
                  class="relation-item"
                  :style="{
                    borderLeft: `3px solid ${relationColor(rel.relation)}`,
                  }"
                >
                  <span class="relation-target">{{ rel.targetName }}</span>
                  <span class="relation-type">{{ rel.relation }}</span>
                </div>
              </div>
              <div v-else class="section-value" :style="{ color: ui.currentTheme.colors.textMuted }">暂无关系</div>
            </div>

            <!-- 状态历史 -->
            <div class="modal-section">
              <div class="section-label">状态变更历史 ({{ selectedCharacter.stateHistory.length }})</div>
              <div v-if="selectedCharacter.stateHistory.length > 0" class="history-list">
                <div
                  v-for="(h, idx) in [...selectedCharacter.stateHistory].reverse()"
                  :key="idx"
                  class="history-item"
                  :style="{ background: ui.currentTheme.glass.card, border: `1px solid ${ui.currentTheme.colors.borderGlass}` }"
                >
                  <div class="history-header">
                    <span class="history-chapter">📖 第{{ h.chapter }}章</span>
                    <span class="history-trigger" :style="{ color: ui.currentTheme.colors.textMuted }">{{ h.triggerEvent }}</span>
                  </div>
                  <div class="history-states">
                    <span>体力: {{ h.state.physical }}</span>
                    <span>心境: {{ h.state.mental }}</span>
                    <span>社交: {{ h.state.social }}</span>
                    <span>知识: {{ h.state.knowledge }}</span>
                  </div>
                </div>
              </div>
              <div v-else class="section-value" :style="{ color: ui.currentTheme.colors.textMuted }">暂无历史记录</div>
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
      title="清空人物网"
      message="确定要清空所有角色数据吗？此操作不可撤销。"
      confirmText="确认清空"
      cancelText="取消"
      :danger="true"
      @confirm="clearAllCharacters"
      @cancel="showClearConfirm = false"
    />
  </div>
</template>

<style scoped>
.character-panel {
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
.clear-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.clear-btn:disabled:hover {
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(255, 255, 255, 0.08);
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

.timeline-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.timeline-selector {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  font-size: 12px;
  flex-shrink: 0;
}

.timeline-selector select {
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-family: inherit;
  outline: none;
  max-width: 160px;
}

.graph-area, .chart-area {
  width: 100%;
  height: 100%;
  position: relative;
}

.g6-container {
  width: 100%;
  height: 100%;
}

/* ── 角色卡片网格 ── */

.char-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 8px;
}

.char-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}

.char-card:hover {
  transform: translateY(-1px);
  opacity: 0.85;
}

.char-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  flex-shrink: 0;
}

.char-info {
  flex: 1;
  min-width: 0;
}

.char-name {
  font-weight: 600;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.char-state {
  font-size: 11px;
  margin-top: 1px;
}

.char-meta {
  font-size: 11px;
  margin-top: 2px;
  opacity: 0.6;
}

.char-constitution-btn {
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 15px;
  opacity: 0.4;
  transition: all 0.2s;
}

.char-constitution-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.06);
}

/* ── 宪法编辑 ── */

.char-selector {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  font-size: 13px;
}

.char-selector select {
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  flex: 1;
  max-width: 300px;
}

.char-selector select option {
  background: #1a1a2e;
  color: #e0e0e0;
}

.constitution-form {
  padding: 8px 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.form-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-label {
  font-size: 12px;
  font-weight: 600;
  opacity: 0.6;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tag {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 12px;
}

.tag-remove {
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  opacity: 0.5;
  color: inherit;
  padding: 0;
  line-height: 1;
}

.tag-remove:hover { opacity: 1; }

.tag-input {
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  outline: none;
}

.tag-input:focus {
  border-color: var(--focus-color, rgba(196, 92, 72, 0.5)) !important;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

.action-btn {
  padding: 8px 18px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.2s;
}

.action-btn.secondary {
  background: rgba(255, 255, 255, 0.06);
}

.action-btn.secondary:hover {
  background: rgba(255, 255, 255, 0.1);
}

.action-btn.primary:hover {
  filter: brightness(1.2);
}

/* ── AI 生成 ── */
.ai-gen-sm-btn {
  margin-left: 4px;
}
.ai-gen-sm-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.ai-gen-sm-btn:not(:disabled):hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.15);
}

.gen-progress {
  padding: 12px;
  margin: 8px 12px;
  border-radius: 10px;
  background: rgba(255,255,255,0.03);
}
.progress-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}
.progress-step {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  opacity: 0.35;
  transition: all 0.3s;
}
.progress-step.active { opacity: 1; font-weight: 600; }
.progress-step.done { opacity: 0.65; }
.step-dot { width: 16px; text-align: center; font-size: 11px; flex-shrink: 0; }
.progress-bar-track {
  height: 6px;
  border-radius: 3px;
  background: rgba(255,255,255,0.08);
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
.gen-msg {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  margin: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.5;
}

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

/* ── 角色详情弹窗 ── */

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
  font-size: 16px;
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

/* ── 状态条 ── */

.state-bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.state-bar-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.state-bar-label {
  width: 32px;
  flex-shrink: 0;
  font-weight: 500;
}

.state-bar-track {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
}

.state-bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}

.state-bar-value {
  width: 32px;
  text-align: right;
  font-size: 11px;
  opacity: 0.7;
}

/* ── 宪法摘要 ── */

.constitution-summary {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  line-height: 1.6;
}

.const-item {
  display: flex;
  gap: 4px;
}

.const-key {
  font-weight: 600;
  opacity: 0.6;
  flex-shrink: 0;
}

/* ── 关系列表 ── */

.relation-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.relation-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  font-size: 12px;
  border-radius: 4px;
}

.relation-target {
  font-weight: 500;
}

.relation-type {
  font-size: 11px;
  opacity: 0.7;
}

/* ── 历史列表 ── */

.history-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow-y: auto;
}

.history-item {
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 12px;
}

.history-header {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.history-chapter {
  font-weight: 600;
  font-size: 11px;
}

.history-trigger {
  font-size: 11px;
  opacity: 0.6;
  text-align: right;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-states {
  display: flex;
  gap: 10px;
  font-size: 11px;
  opacity: 0.7;
}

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
</style>
