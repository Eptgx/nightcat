<script setup lang="ts">
import { use } from "echarts/core";
import { ScatterChart } from "echarts/charts";
import {
  TooltipComponent,
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import VChart from "vue-echarts";
import { computed, ref } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useUIStore } from "../../stores/ui";
import type { DateCoordinate } from "../../types/timeline";
import ConfirmDialog from "../common/ConfirmDialog.vue";


use([
  CanvasRenderer,
  ScatterChart,
  TooltipComponent,
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
]);

defineProps<{ fullscreen?: boolean }>();

const memory = useMemoryStore();
const ui = useUIStore();

// ─── 事件列表收展（全屏模式） ────────────────────
const showEventList = ref(true);

// ─── 清空确认 ────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllTimeline() {
  try {
    const tl = memory.matrix.timeline;
    tl.events.splice(0, tl.events.length);
    tl.chapterMapping.splice(0, tl.chapterMapping.length);
    tl.timeJumps.splice(0, tl.timeJumps.length);
  } finally {
    showClearConfirm.value = false;
  }
}

// ─── 工具函数 ─────────────────────────────────────

function dateToDays(date: DateCoordinate, months: string[]): number {
  const monthIndex = months.indexOf(date.month);
  return date.year * 365 + (monthIndex >= 0 ? monthIndex : 0) * 30 + date.day;
}

function formatDate(date: DateCoordinate): string {
  return `${date.era} ${date.year}年 ${date.month} ${date.day}日`;
}

// ─── 事件类型配置 ─────────────────────────────────

type EventTypeKey = "scene" | "dialogue" | "battle" | "revelation" | "transition";

const eventTypeConfig: Record<EventTypeKey, { label: string; color: string }> = {
  scene: { label: "场景", color: "#c4533a" },
  dialogue: { label: "对话", color: "#4a7a9c" },
  battle: { label: "战斗", color: "#c4533a" },
  revelation: { label: "揭示", color: "#b8943d" },
  transition: { label: "过渡", color: "#4a9b7f" },
};

function getTypeConfig(type: string) {
  return eventTypeConfig[type as EventTypeKey] || {
    label: type,
    color: ui.currentTheme.colors.text,
  };
}

// ─── 排序事件 ─────────────────────────────────────

const sortedEvents = computed(() => {
  const { events } = memory.timeline;
  return [...events].sort((a, b) =>
    dateToDays(a.date, memory.timeline.calendar.months) - dateToDays(b.date, memory.timeline.calendar.months)
  );
});

// ─── ECharts 配置（横向布局：Y=章节，X=事件序号）──

const chartOption = computed(() => {
  const evts = memory.timeline.events;
  if (evts.length === 0) return null;

  const theme = ui.currentTheme;

  // 收集所有涉及的章节（按编号排序）
  const chapterNums = [...new Set(evts.map((e) => e.chapter))].sort(
    (a, b) => a - b
  );

  // 章节编号 -> 显示标签（含日期）
  const chapterLabelMap = new Map<
    number,
    { label: string; date: string }
  >();
  for (const ch of chapterNums) {
    const mapping = memory.timeline.chapterMapping.find(
      (m) => m.chapterNumber === ch
    );
    chapterLabelMap.set(ch, {
      label: `第${ch}章`,
      date: mapping
        ? `${mapping.date.month}${mapping.date.day}日`
        : "",
    });
  }

  // 散点数据：x = 事件序号（按时间排序），y = 章节在分类轴中的索引
  const scatterData = sortedEvents.value.map((e, i) => ({
    value: [i, chapterNums.indexOf(e.chapter)],
    eventId: e.id,
    description: e.description,
    chapter: e.chapter,
    dateStr: formatDate(e.date),
    type: e.type,
    typeLabel: getTypeConfig(e.type).label,
    characters: e.involvedCharacters.join(", "),
    location: e.location,
  }));

  // 时间跳跃标记：标记跳跃前后的事件索引区间
  const markAreaData: Array<[Record<string, unknown>, Record<string, unknown>]> = [];
  for (const j of memory.timeline.timeJumps) {
    // 找到跳跃章节的最后一个事件索引
    const lastIdx = sortedEvents.value.reduce(
      (found, e, i) => (e.chapter <= j.chapter ? i : found),
      -1
    );
    const nextIdx = lastIdx + 1;
    if (lastIdx >= 0 && nextIdx < sortedEvents.value.length) {
      markAreaData.push([
        {
          xAxis: lastIdx + 0.3,
          itemStyle: {
            color: theme.colors.warning + "18",
          },
          label: {
            show: true,
            formatter: `⏱ ${j.narrativeGap}`,
            position: "insideTop" as const,
            color: theme.colors.warning,
            fontSize: 10,
          },
        },
        {
          xAxis: nextIdx - 0.3,
        },
      ]);
    }
  }

  return {
    tooltip: {
      trigger: "item",
      formatter: (params: any) => {
        const d = params.data;
        if (!d || !d.description) return "";
        const cfg = getTypeConfig(d.type);
        return `
          <div style="margin-bottom:6px">
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${cfg.color};margin-right:6px"></span>
            <strong>${d.description}</strong>
          </div>
          <div style="font-size:12px;opacity:0.7;line-height:1.7">
            📅 ${d.dateStr}<br>
            📖 第${d.chapter}章 · 🏷️ ${cfg.label}
            ${d.characters ? ` <br>👥 ${d.characters}` : ""}
            ${d.location ? ` <br>📍 ${d.location}` : ""}
          </div>
        `;
      },
      backgroundColor: theme.glass.tooltip,
      borderColor: theme.colors.borderGlass,
      borderWidth: 1,
      textStyle: { color: theme.colors.text, fontSize: 12 },
      extraCssText:
        "backdrop-filter:blur(12px);border-radius:8px;padding:10px 14px",
    },
    grid: {
      left: 72,
      right: 20,
      top: 10,
      bottom: 10,
    },
    xAxis: {
      type: "value",
      min: -0.6,
      max: sortedEvents.value.length - 1 + 0.6,
      splitLine: { show: false },
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: "category",
      data: chapterNums.map((ch) => {
        const info = chapterLabelMap.get(ch)!;
        return info.date ? `${info.label}  ${info.date}` : info.label;
      }),
      axisLabel: {
        color: theme.colors.textMuted,
        fontSize: 11,
        fontWeight: "bold" as const,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        show: true,
        lineStyle: {
          type: "dashed" as const,
          color: theme.colors.borderGlass,
          width: 1,
        },
      },
    },
    dataZoom: [
      {
        type: "inside",
        orient: "horizontal",
      },
      {
        type: "inside",
        orient: "vertical",
      },
    ],
    series: [
      {
        type: "scatter",
        data: scatterData,
        symbolSize: 14,
        itemStyle: {
          color: (params: any) => getTypeConfig(params.data.type).color,
          borderColor: theme.colors.borderGlass,
          borderWidth: 1,
          shadowBlur: 4,
          shadowColor: "rgba(0,0,0,0.2)",
        },
        emphasis: {
          itemStyle: {
            borderColor: theme.colors.text,
            borderWidth: 2,
            shadowBlur: 8,
            shadowColor: "rgba(0,0,0,0.4)",
          },
          label: {
            show: true,
            formatter: (params: any) => params.data.description,
            position: "right",
            color: theme.colors.text,
            fontSize: 11,
            backgroundColor: theme.glass.tooltip,
            padding: [4, 8],
            borderRadius: 4,
          },
        },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: {
            type: "dashed" as const,
            color: theme.colors.borderGlass,
            width: 1,
          },
          data: chapterNums.map((_, idx) => ({ yAxis: idx })),
        },
        ...(markAreaData.length > 0 && {
          markArea: {
            silent: true,
            data: markAreaData,
          },
        }),
      },
    ],
  };
});
</script>

<template>
  <div
    class="timeline-panel"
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
        <span class="stat-icon">📅</span>
        <span>{{ memory.timeline.calendar.era }}</span>
      </div>
      <span class="stat-sep" :style="{ color: ui.currentTheme.colors.textMuted }">|</span>
      <div class="stat-item">
        <span class="stat-icon">📆</span>
        <span>{{ memory.timeline.calendar.months.length }}个月</span>
      </div>
      <span class="stat-sep" :style="{ color: ui.currentTheme.colors.textMuted }">|</span>
      <div class="stat-item">
        <span class="stat-icon">📐</span>
        <span>{{ memory.timeline.calendar.daysPerMonth }}天/月</span>
      </div>
      <span class="stat-sep" :style="{ color: ui.currentTheme.colors.textMuted }">|</span>
      <div class="stat-item">
        <span class="stat-icon">📍</span>
        <span>
          <strong>{{ memory.timeline.events.length }}</strong> 事件
        </span>
      </div>
      <span class="stat-sep" :style="{ color: ui.currentTheme.colors.textMuted }">|</span>
      <div class="stat-item">
        <span class="stat-icon">⏱️</span>
        <span>
          <strong>{{ memory.timeline.timeJumps.length }}</strong> 跳跃
        </span>
      </div>
      <span class="stat-sep" :style="{ color: ui.currentTheme.colors.textMuted }">|</span>
      <div class="stat-item">
        <span class="stat-icon">📖</span>
        <span>
          <strong>{{ memory.timeline.chapterMapping.length }}</strong> 章
        </span>
      </div>
      <button class="clear-btn" @click="showClearConfirm = true" title="清空所有时间轴数据">🗑️</button>
    </div>

    <!-- 图表区 -->
    <div class="chart-area">
      <VChart
        v-if="chartOption"
        :option="chartOption"
        autoresize
        style="width:100%;height:100%"
      />
      <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
        <div class="empty-icon">📅</div>
        <p>暂无时间轴数据</p>
        <p class="sub">在编辑器工具栏点击「🧠 提取记忆」后，时间轴将在此展示</p>
      </div>
    </div>

    <!-- 事件列表（全屏模式，可收展） -->
    <div
      v-if="fullscreen && sortedEvents.length > 0"
      class="event-list"
      :class="{ collapsed: !showEventList }"
      :style="{
        borderTop: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      }"
    >
      <div
        class="event-list-header clickable"
        :style="{ color: ui.currentTheme.colors.textMuted }"
        @click="showEventList = !showEventList"
      >
        <span>{{ showEventList ? '📋' : '📌' }} 事件列表</span>
        <span>
          <span class="event-count">共 {{ sortedEvents.length }} 个事件</span>
          <span class="toggle-icon">{{ showEventList ? '▲' : '▼' }}</span>
        </span>
      </div>
      <div v-show="showEventList" class="event-list-body">
        <div
          v-for="evt in sortedEvents"
          :key="evt.id"
          class="event-item"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <span
            class="event-dot"
            :style="{ background: getTypeConfig(evt.type).color }"
          />
          <div class="event-info">
            <div class="event-desc">{{ evt.description }}</div>
            <div class="event-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
              <span>📅 {{ formatDate(evt.date) }}</span>
              <span>📖 第{{ evt.chapter }}章</span>
              <span v-if="evt.involvedCharacters.length">
                👥 {{ evt.involvedCharacters.join(", ") }}
              </span>
              <span v-if="evt.location">📍 {{ evt.location }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <ConfirmDialog
    :visible="showClearConfirm"
    title="清空时间轴"
    message="确定要清空所有时间轴数据吗？此操作不可撤销。"
    confirmText="确认清空"
    cancelText="取消"
    :danger="true"
    @confirm="clearAllTimeline"
    @cancel="showClearConfirm = false"
  />
</template>

<style scoped>
.timeline-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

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

.chart-area {
  flex: 1;
  min-height: 0;
  position: relative;
  margin: 0 4px 4px;
}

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

/* ── 事件列表（全屏） ── */

.event-list {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  margin: 0 8px 8px;
  max-height: 240px;
  overflow: hidden;
  transition: max-height 0.3s ease;
}

.event-list.collapsed {
  max-height: 30px;
}

.event-list-header {
  display: flex;
  justify-content: space-between;
  padding: 6px 4px;
  font-size: 12px;
  user-select: none;
}

.event-list-header.clickable {
  cursor: pointer;
}

.event-list-header.clickable:hover {
  opacity: 0.8;
}

.event-count {
  opacity: 0.6;
  margin-right: 8px;
}

.toggle-icon {
  display: inline-block;
  font-size: 10px;
  opacity: 0.5;
}


.event-list-body {
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 200px;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}

.event-list.collapsed .event-list-body {
  max-height: 0;
  opacity: 0;
  overflow: hidden;
}

.event-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.event-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  margin-top: 4px;
}

.event-info {
  flex: 1;
  min-width: 0;
}

.event-desc {
  font-weight: 500;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.event-meta {
  display: flex;
  gap: 10px;
  font-size: 11px;
  margin-top: 2px;
  flex-wrap: wrap;
}

.clear-btn {
  margin-left: 16px;
  margin-right: 0;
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
</style>
