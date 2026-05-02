<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useEditorStore } from "../../stores/editor";
import { useUIStore } from "../../stores/ui";
import type { ChapterElements } from "../../types/memory";
import type { ChapterReviewRecord, ChapterOutlineRecord } from "../../types/memory";
import ConfirmDialog from "../common/ConfirmDialog.vue";

defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (e: "close"): void;
}>();

const memory = useMemoryStore();
const editor = useEditorStore();
const ui = useUIStore();

type TabKey = "all" | "characters" | "events" | "summary" | "foreshadowing" | "compression" | "reviews" | "outlines";

const activeTab = ref<TabKey>("all");

const tabs: { key: TabKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "characters", label: "角色动态" },
  { key: "events", label: "事件动态" },
  { key: "summary", label: "章节摘要" },
  { key: "foreshadowing", label: "伏笔追踪" },
  { key: "compression", label: "压缩记录" },
  { key: "reviews", label: "章评记录" },
  { key: "outlines", label: "大纲记录" },
];

// ─── 搜索 ──────────────────────────────────────────────
const searchQuery = ref("");

// ─── 卷映射 ────────────────────────────────────────────

/** 章节编号 → { volumeNumber, volumeTitle } 映射 */
const chapterToVolumeMap = computed(() => {
  const map = new Map<number, { volumeNumber: number; volumeTitle: string }>();
  for (const ch of editor.chapters) {
    const vol = editor.volumes.find((v) => v.id === ch.volumeId);
    if (vol) {
      map.set(ch.number, { volumeNumber: vol.number, volumeTitle: vol.title });
    }
  }
  return map;
});

function getVolumeInfo(chapterNumber: number): { volumeNumber: number; volumeTitle: string } {
  const info = chapterToVolumeMap.value.get(chapterNumber);
  if (info) return info;
  // 回退：按每卷 20 章估算
  const fallbackVol = Math.ceil(chapterNumber / 20);
  return { volumeNumber: fallbackVol, volumeTitle: `第${fallbackVol}卷` };
}

// ─── 提取记录按卷分组 ──────────────────────────────────

/** 所有有提取记录的章节，按章节号降序排列 */
const extractionChapters = computed(() => {
  const map = memory.chapterExtractions;
  const nums = Object.keys(map).map(Number).sort((a, b) => b - a);
  return nums.map((n) => map[n]);
});

/** 按搜索过滤后的提取记录 */
const filteredExtractions = computed(() => {
  if (!searchQuery.value.trim()) return extractionChapters.value;
  const q = searchQuery.value.trim().toLowerCase();
  return extractionChapters.value.filter((e) => {
    const title = (e.chapterTitle || "").toLowerCase();
    const num = String(e.chapterNumber);
    return title.includes(q) || num.includes(q);
  });
});

/** 提取记录 → 按卷分组（降序：最新卷在前） */
const extractionVolumeGroups = computed(() => {
  const groups = new Map<number, ChapterElements[]>();
  const titles = new Map<number, string>();

  for (const elements of filteredExtractions.value) {
    const { volumeNumber, volumeTitle } = getVolumeInfo(elements.chapterNumber);
    if (!groups.has(volumeNumber)) {
      groups.set(volumeNumber, []);
      titles.set(volumeNumber, volumeTitle);
    }
    groups.get(volumeNumber)!.push(elements);
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => b - a)
    .map(([volNum, items]) => ({
      volumeNumber: volNum,
      volumeTitle: titles.get(volNum) || `第${volNum}卷`,
      items,
    }));
});

// ─── 章评按卷分组 ─────────────────────────────────────

const reviewEntries = computed(() => {
  const map = memory.chapterReviews;
  const nums = Object.keys(map).map(Number).sort((a, b) => b - a);
  return nums.map((n) => map[n]);
});

const filteredReviews = computed(() => {
  if (!searchQuery.value.trim()) return reviewEntries.value;
  const q = searchQuery.value.trim().toLowerCase();
  return reviewEntries.value.filter((r) => {
    const title = (r.chapterTitle || "").toLowerCase();
    const num = String(r.chapterNumber);
    return title.includes(q) || num.includes(q);
  });
});

const reviewVolumeGroups = computed(() => {
  const groups = new Map<number, ChapterReviewRecord[]>();
  const titles = new Map<number, string>();

  for (const record of filteredReviews.value) {
    const { volumeNumber, volumeTitle } = getVolumeInfo(record.chapterNumber);
    if (!groups.has(volumeNumber)) {
      groups.set(volumeNumber, []);
      titles.set(volumeNumber, volumeTitle);
    }
    groups.get(volumeNumber)!.push(record);
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => b - a)
    .map(([volNum, items]) => ({
      volumeNumber: volNum,
      volumeTitle: titles.get(volNum) || `第${volNum}卷`,
      items,
    }));
});

// ─── 大纲按卷分组 ─────────────────────────────────────

const outlineEntries = computed(() => {
  const map = memory.chapterOutlines;
  const nums = Object.keys(map).map(Number).sort((a, b) => b - a);
  return nums.map((n) => map[n]);
});

const filteredOutlines = computed(() => {
  if (!searchQuery.value.trim()) return outlineEntries.value;
  const q = searchQuery.value.trim().toLowerCase();
  return outlineEntries.value.filter((o) => {
    const title = (o.chapterTitle || "").toLowerCase();
    const num = String(o.chapterNumber);
    return title.includes(q) || num.includes(q);
  });
});

const outlineVolumeGroups = computed(() => {
  const groups = new Map<number, ChapterOutlineRecord[]>();
  const titles = new Map<number, string>();

  for (const record of filteredOutlines.value) {
    const { volumeNumber, volumeTitle } = getVolumeInfo(record.chapterNumber);
    if (!groups.has(volumeNumber)) {
      groups.set(volumeNumber, []);
      titles.set(volumeNumber, volumeTitle);
    }
    groups.get(volumeNumber)!.push(record);
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => b - a)
    .map(([volNum, items]) => ({
      volumeNumber: volNum,
      volumeTitle: titles.get(volNum) || `第${volNum}卷`,
      items,
    }));
});

// ─── 卷展开/折叠 ──────────────────────────────────────

/** 展开的卷号集合 */
const expandedVolumes = ref(new Set<number>());

/** 初始化展开最新的卷 */
watch(extractionVolumeGroups, (groups) => {
  if (groups.length > 0 && expandedVolumes.value.size === 0 && activeTab.value !== 'compression') {
    expandedVolumes.value.add(groups[0].volumeNumber);
  }
}, { immediate: true });

watch(reviewVolumeGroups, (groups) => {
  if (groups.length > 0 && expandedVolumes.value.size === 0 && activeTab.value === 'reviews') {
    expandedVolumes.value.add(groups[0].volumeNumber);
  }
});

watch(outlineVolumeGroups, (groups) => {
  if (groups.length > 0 && expandedVolumes.value.size === 0 && activeTab.value === 'outlines') {
    expandedVolumes.value.add(groups[0].volumeNumber);
  }
});

function toggleVolume(volNum: number) {
  if (expandedVolumes.value.has(volNum)) {
    expandedVolumes.value.delete(volNum);
  } else {
    expandedVolumes.value.add(volNum);
  }
}

// 切换 tab 时重置展开状态
watch(activeTab, () => {
  expandedVolumes.value.clear();
});

// ─── Tab 过滤 ──────────────────────────────────────────

function getTabData(elements: ChapterElements, tab: TabKey): boolean {
  if (tab === "all") return true;
  switch (tab) {
    case "characters": return elements.characterDynamics.length > 0;
    case "events": return elements.eventDynamics.length > 0;
    case "summary": return !!elements.chapterSummary.overallSummary || elements.chapterSummary.scenes.length > 0;
    case "foreshadowing": return elements.foreshadowing.length > 0;
    default: return false;
  }
}

function importanceClass(val: number): string {
  if (val >= 8) return "imp-high";
  if (val >= 5) return "imp-mid";
  return "imp-low";
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

// ─── 清空确认 ──────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllMemory() {
  try {
    const m = memory.matrix;
    m.compressionRecords.splice(0, m.compressionRecords.length);
    m.volumeCapsules.splice(0, m.volumeCapsules.length);
    m.chapterExtractions = {};
    m.chapterReviews = {};
    m.chapterOutlines = {};
  } finally {
    showClearConfirm.value = false;
  }
}

// ─── 详情查看 ──────────────────────────────────────
const detailView = ref<{
  visible: boolean;
  title: string;
  type: 'extraction' | 'review' | 'outline' | 'compression';
  data: any;
}>({
  visible: false,
  title: '',
  type: 'extraction',
  data: null,
});
var detailKey = ref(0);

function openExtractionDetail(elements: ChapterElements) {
  if (!elements) return;
  detailKey.value++;
  detailView.value = {
    visible: true,
    title: `第${elements.chapterNumber}章 · ${elements.chapterTitle || '未命名'}`,
    type: 'extraction',
    data: JSON.parse(JSON.stringify(elements)),
  };
}

function openReviewDetail(record: ChapterReviewRecord) {
  if (!record) return;
  detailKey.value++;
  detailView.value = {
    visible: true,
    title: `第${record.chapterNumber}章 · ${record.chapterTitle || '未命名'}`,
    type: 'review',
    data: JSON.parse(JSON.stringify(record)),
  };
}

function openOutlineDetail(record: ChapterOutlineRecord) {
  if (!record) return;
  detailKey.value++;
  detailView.value = {
    visible: true,
    title: `第${record.chapterNumber}章 · ${record.chapterTitle || '未命名'}`,
    type: 'outline',
    data: JSON.parse(JSON.stringify(record)),
  };
}

function openCompressionDetail() {
  detailKey.value++;
  const cloned = {
    compressionRecords: JSON.parse(JSON.stringify([...memory.compressionRecords].reverse())),
    volumeCapsules: JSON.parse(JSON.stringify(memory.volumeCapsules)),
  };
  detailView.value = {
    visible: true,
    title: '📦 压缩记录',
    type: 'compression',
    data: cloned,
  };
}

function closeDetail() {
  detailView.value.visible = false;
}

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

// ─── 压缩记录（不分卷） ────────────────────────────
const compressionEntries = computed(() => {
  return [...memory.compressionRecords].reverse();
});

// ─── 空状态 ─────────────────────────────────────────
const hasAnyData = computed(() => {
  return extractionChapters.value.length > 0 || reviewEntries.value.length > 0 || outlineEntries.value.length > 0 || compressionEntries.value.length > 0;
});
</script>

<template>
  <Teleport to="body">
    <Transition name="mem-fade">
      <div
        v-if="visible"
        class="mem-overlay"
      >
        <div
          class="mem-board"
          :style="{
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
            background: ui.currentTheme.colors.surface,
          }"
        >
          <!-- Header -->
          <div class="mem-header" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.border }">
            <button class="mem-back" @click="emit('close')">← 返回</button>
            <span class="mem-title">📖 记忆库</span>
            <button class="clear-btn" @click="showClearConfirm = true" title="清空所有记忆数据">🗑️</button>
          </div>

          <!-- Search bar -->
          <div
            class="mem-search"
            :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.border }"
          >
            <input
              v-model="searchQuery"
              class="mem-search-input"
              placeholder="搜索章节号或标题…"
              :style="{
                background: ui.currentTheme.glass.panel,
                color: ui.currentTheme.colors.text,
                border: '1px solid ' + ui.currentTheme.colors.borderGlass,
              }"
            />
          </div>

          <!-- Tabs -->
          <div class="mem-tabs-row" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.border }">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              class="mem-tab"
              :class="{ active: activeTab === tab.key }"
              :style="activeTab === tab.key ? { color: ui.currentTheme.colors.primary, borderBottomColor: ui.currentTheme.colors.primary } : {}"
              @click="activeTab = tab.key"
            >{{ tab.label }}</button>
          </div>

          <!-- Body -->
          <div class="mem-body">
            <!-- 无数据状态 -->
            <div v-if="!hasAnyData" class="mem-empty">
              <p>暂无记录</p>
              <p class="mem-empty-hint">在章节编辑器中点击「🧠 提取记忆」来提取章节四要素</p>
            </div>

            <!-- ═══════════ 提取记录（按卷分组） ═══════════ -->
            <template v-if="activeTab === 'all' || ['characters','events','summary','foreshadowing'].includes(activeTab)">
              <!-- 无匹配结果 -->
              <div v-if="extractionVolumeGroups.length === 0 && extractionChapters.length > 0" class="mem-empty">
                <p>没有匹配的记录</p>
              </div>

              <div
                v-for="group in extractionVolumeGroups"
                :key="'ext-' + group.volumeNumber"
                class="mem-vol-group"
              >
                <!-- 卷头 -->
                <div
                  class="mem-vol-header"
                  :style="{
                    borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass,
                  }"
                  @click="toggleVolume(group.volumeNumber)"
                >
                  <span class="mem-vol-arrow">{{ expandedVolumes.has(group.volumeNumber) ? '▼' : '▶' }}</span>
                  <span class="mem-vol-title">{{ group.volumeTitle }}</span>
                  <span class="mem-vol-count">{{ group.items.length }} 章</span>
                </div>

                <!-- 展开态：完整卡片 -->
                <template v-if="expandedVolumes.has(group.volumeNumber)">
                  <div
                    v-for="elements in group.items"
                    :key="elements.chapterNumber"
                    v-show="getTabData(elements, activeTab)"
                    class="mem-card"
                    :style="{
                      background: ui.currentTheme.glass.card,
                      border: '1px solid ' + ui.currentTheme.colors.borderGlass,
                    }"
                  >
                    <div class="mem-card-header" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }">
                      <div class="mem-card-header-left">
                        <button class="view-detail-btn" @click="openExtractionDetail(elements)" title="查看完整详情">🔍</button>
                        <span class="mem-card-chapter">第{{ elements.chapterNumber }}章 · {{ elements.chapterTitle || '未命名' }}</span>
                      </div>
                      <span class="mem-card-time">{{ formatTime(elements.extractedAt) }}</span>
                    </div>

                    <div class="mem-card-body">
                      <!-- 角色动态 -->
                      <div v-if="elements.characterDynamics.length > 0 && (activeTab === 'all' || activeTab === 'characters')" class="mem-section">
                        <span class="mem-section-title">🧑 角色动态</span>
                        <div class="mem-chips">
                          <span
                            v-for="cd in elements.characterDynamics"
                            :key="cd.characterId"
                            class="mem-chip"
                            :style="{ background: ui.currentTheme.glass.panel }"
                            :title="'体力: ' + (cd.changes.physical?.after ?? '—') + ' | 心境: ' + (cd.changes.mental?.after ?? '—')"
                          >{{ cd.name }}</span>
                        </div>
                        <div v-for="cd in elements.characterDynamics" :key="cd.characterId" class="mem-changes">
                          <div v-if="cd.changes.physical" class="mem-change">🏋️ 体力: {{ cd.changes.physical.before }} → {{ cd.changes.physical.after }}</div>
                          <div v-if="cd.changes.mental" class="mem-change">🧠 心境: {{ cd.changes.mental.before }} → {{ cd.changes.mental.after }}</div>
                          <div v-if="cd.changes.social" class="mem-change">👥 社交: {{ cd.changes.social.before }} → {{ cd.changes.social.after }}</div>
                          <div v-if="cd.changes.knowledge" class="mem-change">📚 认知: {{ cd.changes.knowledge.before }} → {{ cd.changes.knowledge.after }}</div>
                        </div>
                      </div>

                      <!-- 事件动态 -->
                      <div v-if="elements.eventDynamics.length > 0 && (activeTab === 'all' || activeTab === 'events')" class="mem-section">
                        <span class="mem-section-title">📅 事件动态</span>
                        <div
                          v-for="ed in elements.eventDynamics"
                          :key="ed.eventId"
                          class="mem-event"
                          :style="{ borderLeft: '2px solid ' + ui.currentTheme.colors.borderGlass }"
                        >
                          <div class="mem-event-header">
                            <span class="mem-event-type" :class="importanceClass(ed.importance)">[{{ ed.type }}]</span>
                            <span class="mem-event-imp" :class="importanceClass(ed.importance)">重要度 {{ ed.importance }}</span>
                          </div>
                          <p class="mem-event-desc">{{ ed.description }}</p>
                          <div v-if="ed.involvedCharacters.length > 0" class="mem-event-meta">
                            <span>角色: {{ ed.involvedCharacters.join(', ') }}</span>
                          </div>
                          <div v-if="ed.location" class="mem-event-meta">
                            <span>地点: {{ ed.location }}</span>
                          </div>
                        </div>
                      </div>

                      <!-- 章节摘要 -->
                      <div v-if="elements.chapterSummary.overallSummary && (activeTab === 'all' || activeTab === 'summary')" class="mem-section">
                        <span class="mem-section-title">📝 章节摘要</span>
                        <p class="mem-summary-text">{{ elements.chapterSummary.overallSummary }}</p>
                      </div>

                      <!-- 场景 -->
                      <div v-if="elements.chapterSummary.scenes.length > 0 && (activeTab === 'all' || activeTab === 'summary')" class="mem-section">
                        <span class="mem-section-title">🎬 场景 ({{ elements.chapterSummary.scenes.length }})</span>
                        <div
                          v-for="scene in elements.chapterSummary.scenes"
                          :key="scene.sceneNumber"
                          class="mem-scene"
                        >
                          <span class="mem-scene-num">场景 {{ scene.sceneNumber }}</span>
                          <span class="mem-scene-setting">{{ scene.setting }}</span>
                          <span class="mem-scene-action">{{ scene.action }}</span>
                          <span v-if="scene.emotionalTurn" class="mem-scene-emotion">→ {{ scene.emotionalTurn }}</span>
                        </div>
                      </div>

                      <!-- 关键对话 -->
                      <div v-if="elements.chapterSummary.keyDialogues.length > 0 && (activeTab === 'all' || activeTab === 'summary')" class="mem-section">
                        <span class="mem-section-title">💬 关键对话 ({{ elements.chapterSummary.keyDialogues.length }})</span>
                        <div
                          v-for="(dlg, idx) in elements.chapterSummary.keyDialogues"
                          :key="idx"
                          class="mem-dialogue"
                        >
                          <span class="mem-dlg-char">{{ dlg.characters.join(', ') }}</span>
                          <span class="mem-dlg-text">"{{ dlg.text }}"</span>
                        </div>
                      </div>

                      <!-- 伏笔追踪 -->
                      <div v-if="elements.foreshadowing.length > 0 && (activeTab === 'all' || activeTab === 'foreshadowing')" class="mem-section">
                        <span class="mem-section-title">🔗 伏笔追踪 ({{ elements.foreshadowing.length }})</span>
                        <div
                          v-for="(ft, idx) in elements.foreshadowing"
                          :key="idx"
                          class="mem-foreshadow"
                          :style="{ borderLeft: '3px solid ' + ui.currentTheme.colors.primary }"
                        >
                          <span class="mem-fs-action">{{ ft.action === 'create' ? '🆕 创建' : ft.action === 'recover' ? '✅ 回收' : '🔧 强化' }}</span>
                          <span v-if="ft.originalText" class="mem-fs-text">"{{ ft.originalText }}"</span>
                          <span v-if="ft.intent" class="mem-fs-intent">意图: {{ ft.intent }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>

                <!-- 折叠态：精简行 -->
                <template v-else>
                  <div
                    v-for="elements in group.items"
                    :key="'row-' + elements.chapterNumber"
                    v-show="getTabData(elements, activeTab)"
                    class="mem-row"
                    :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }"
                    @click="openExtractionDetail(elements)"
                  >
                    <span class="mem-row-chapter">第{{ elements.chapterNumber }}章</span>
                    <span class="mem-row-title">{{ elements.chapterTitle || '未命名' }}</span>
                    <span class="mem-row-tags">
                      <span v-if="elements.characterDynamics.length > 0" class="mem-tag" :style="{ background: ui.currentTheme.glass.panel }">{{ elements.characterDynamics.length }}角色</span>
                      <span v-if="elements.eventDynamics.length > 0" class="mem-tag" :style="{ background: ui.currentTheme.glass.panel }">{{ elements.eventDynamics.length }}事件</span>
                      <span v-if="elements.foreshadowing.length > 0" class="mem-tag" :style="{ background: ui.currentTheme.glass.panel }">{{ elements.foreshadowing.length }}伏笔</span>
                    </span>
                    <span class="mem-row-time">{{ formatTime(elements.extractedAt) }}</span>
                  </div>
                </template>
              </div>
            </template>

            <!-- ═══════════ 压缩记录 ═══════════ -->
            <div v-if="activeTab === 'all' || activeTab === 'compression'" class="mem-section-compression">
              <div
                class="mem-card"
                :style="{
                  background: ui.currentTheme.glass.card,
                  border: '1px solid ' + ui.currentTheme.colors.borderGlass,
                }"
              >
                <div class="mem-card-header" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }">
                  <div class="mem-card-header-left">
                    <button class="view-detail-btn" @click="openCompressionDetail()" title="查看完整记录">🔍</button>
                    <span class="mem-card-chapter">📦 压缩记录</span>
                  </div>
                  <span class="mem-card-time">{{ memory.compressionRecords.length }} 条</span>
                </div>
                <div class="mem-card-body">
                  <div v-if="memory.compressionRecords.length === 0" class="mem-empty-inline">
                    暂无压缩记录
                  </div>
                  <div
                    v-for="cr in compressionEntries"
                    :key="cr.id"
                    class="mem-compression-item"
                    :style="{ borderLeft: '3px solid ' + ui.currentTheme.colors.primary }"
                  >
                    <div class="mem-comp-header">
                      <span class="mem-comp-chapter">第{{ cr.chapterNumber }}章</span>
                      <span class="mem-comp-level">L{{ cr.fromLevel }} → L{{ cr.toLevel }}</span>
                      <span class="mem-comp-size">{{ cr.originalLength }} → {{ cr.compressedLength }}</span>
                    </div>
                    <div class="mem-comp-meta">
                      <span>{{ formatTime(cr.compressedAt) }}</span>
                      <span>保留 {{ cr.snippetCount }} 个片段</span>
                    </div>
                  </div>

                  <!-- 卷胶囊 -->
                  <div v-if="memory.volumeCapsules.length > 0" class="mem-volume-capsules">
                    <span class="mem-section-title">📚 卷胶囊</span>
                    <div
                      v-for="vc in memory.volumeCapsules"
                      :key="vc.volumeNumber"
                      class="mem-capsule"
                      :style="{ background: ui.currentTheme.glass.panel }"
                    >
                      <div class="mem-capsule-header">第{{ vc.volumeNumber }}卷</div>
                      <p class="mem-capsule-summary">{{ vc.summary }}</p>
                      <div v-if="vc.keyEvents.length > 0" class="mem-capsule-section">
                        <span class="mem-capsule-label">关键事件:</span>
                        <span v-for="ev in vc.keyEvents" :key="ev" class="mem-chip-sm">{{ ev }}</span>
                      </div>
                      <div v-if="vc.characterArcs.length > 0" class="mem-capsule-section">
                        <span class="mem-capsule-label">角色弧光:</span>
                        <span v-for="arc in vc.characterArcs" :key="arc" class="mem-chip-sm">{{ arc }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- ═══════════ 章评记录（按卷分组） ═══════════ -->
            <div v-if="activeTab === 'all' || activeTab === 'reviews'" class="mem-section-reviews">
              <div v-if="reviewVolumeGroups.length === 0" class="mem-empty-inline">暂无章评记录</div>
              <div
                v-for="group in reviewVolumeGroups"
                :key="'rev-' + group.volumeNumber"
                class="mem-vol-group"
              >
                <div
                  class="mem-vol-header"
                  :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }"
                  @click="toggleVolume(group.volumeNumber)"
                >
                  <span class="mem-vol-arrow">{{ expandedVolumes.has(group.volumeNumber) ? '▼' : '▶' }}</span>
                  <span class="mem-vol-title">{{ group.volumeTitle }}</span>
                  <span class="mem-vol-count">{{ group.items.length }} 章</span>
                </div>

                <template v-if="expandedVolumes.has(group.volumeNumber)">
                  <div
                    v-for="record in group.items"
                    :key="record.chapterNumber"
                    class="mem-card"
                    :style="{
                      background: ui.currentTheme.glass.card,
                      border: '1px solid ' + ui.currentTheme.colors.borderGlass,
                    }"
                  >
                    <div class="mem-card-header" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }">
                      <div class="mem-card-header-left">
                        <button class="view-detail-btn" @click="openReviewDetail(record)" title="查看完整章评">🔍</button>
                        <span class="mem-card-chapter">第{{ record.chapterNumber }}章 · {{ record.chapterTitle || '未命名' }}</span>
                      </div>
                      <span class="mem-card-time">{{ formatTime(record.reviewedAt) }}</span>
                    </div>
                    <div class="mem-card-body">
                      <div v-if="!record.content" class="mem-empty-inline">章评内容为空</div>
                      <div v-else class="mem-review-content" v-html="renderMarkdown(record.content)" />
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div
                    v-for="record in group.items"
                    :key="'rrow-' + record.chapterNumber"
                    class="mem-row"
                    :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }"
                    @click="openReviewDetail(record)"
                  >
                    <span class="mem-row-chapter">第{{ record.chapterNumber }}章</span>
                    <span class="mem-row-title">{{ record.chapterTitle || '未命名' }}</span>
                    <span class="mem-row-tags">
                      <span class="mem-tag" :style="{ background: ui.currentTheme.glass.panel }">章评</span>
                    </span>
                    <span class="mem-row-time">{{ formatTime(record.reviewedAt) }}</span>
                  </div>
                </template>
              </div>
            </div>

            <!-- ═══════════ 大纲记录（按卷分组） ═══════════ -->
            <div v-if="activeTab === 'all' || activeTab === 'outlines'" class="mem-section-reviews">
              <div v-if="outlineVolumeGroups.length === 0" class="mem-empty-inline">暂无大纲记录</div>
              <div
                v-for="group in outlineVolumeGroups"
                :key="'out-' + group.volumeNumber"
                class="mem-vol-group"
              >
                <div
                  class="mem-vol-header"
                  :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }"
                  @click="toggleVolume(group.volumeNumber)"
                >
                  <span class="mem-vol-arrow">{{ expandedVolumes.has(group.volumeNumber) ? '▼' : '▶' }}</span>
                  <span class="mem-vol-title">{{ group.volumeTitle }}</span>
                  <span class="mem-vol-count">{{ group.items.length }} 章</span>
                </div>

                <template v-if="expandedVolumes.has(group.volumeNumber)">
                  <div
                    v-for="record in group.items"
                    :key="record.chapterNumber"
                    class="mem-card"
                    :style="{
                      background: ui.currentTheme.glass.card,
                      border: '1px solid ' + ui.currentTheme.colors.borderGlass,
                    }"
                  >
                    <div class="mem-card-header" :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }">
                      <div class="mem-card-header-left">
                        <button class="view-detail-btn" @click="openOutlineDetail(record)" title="查看完整大纲">🔍</button>
                        <span class="mem-card-chapter">第{{ record.chapterNumber }}章 · {{ record.chapterTitle || '未命名' }}</span>
                      </div>
                      <span class="mem-card-time">{{ formatTime(record.outlinedAt) }}</span>
                    </div>
                    <div class="mem-card-body">
                      <div v-if="!record.content" class="mem-empty-inline">大纲内容为空</div>
                      <div v-else class="mem-review-content" v-html="renderMarkdown(record.content)" />
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div
                    v-for="record in group.items"
                    :key="'orow-' + record.chapterNumber"
                    class="mem-row"
                    :style="{ borderBottom: '1px solid ' + ui.currentTheme.colors.borderGlass }"
                    @click="openOutlineDetail(record)"
                  >
                    <span class="mem-row-chapter">第{{ record.chapterNumber }}章</span>
                    <span class="mem-row-title">{{ record.chapterTitle || '未命名' }}</span>
                    <span class="mem-row-tags">
                      <span class="mem-tag" :style="{ background: ui.currentTheme.glass.panel }">大纲</span>
                    </span>
                    <span class="mem-row-time">{{ formatTime(record.outlinedAt) }}</span>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <ConfirmDialog
    :visible="showClearConfirm"
    title="清空记忆库"
    message="确定要清空所有记忆数据吗？包括章节提取、压缩记录、章评记录和大纲记录。此操作不可撤销。"
    confirmText="确认清空"
    cancelText="取消"
    :danger="true"
    @confirm="clearAllMemory"
    @cancel="showClearConfirm = false"
  />

  <!-- ─── 详情查看弹窗 ─── -->
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="detailView.visible" class="detail-overlay" @click.self="closeDetail">
        <div
          class="detail-card"
          :key="detailKey"
          :style="{
            background: ui.currentTheme.glass.modal,
            backdropFilter: ui.currentTheme.glass.blurHeavy,
            border: '1px solid ' + ui.currentTheme.colors.borderGlass,
            color: ui.currentTheme.colors.text,
          }"
        >
          <div class="detail-header">
            <span class="detail-title">{{ detailView.title }}</span>
            <button class="detail-close" :style="{ color: ui.currentTheme.colors.textMuted }" @click="closeDetail">✕</button>
          </div>
          <div class="detail-body">

            <!-- 提取记录详情 -->
            <template v-if="detailView.type === 'extraction'">
              <div v-if="detailView.data.characterDynamics.length > 0 && (activeTab === 'all' || activeTab === 'characters')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">🧑 角色动态</h4>
                <div v-for="cd in detailView.data.characterDynamics" :key="cd.characterId" class="detail-item">
                  <span class="detail-label">{{ cd.name }}</span>
                  <div class="detail-changes" :style="{ color: ui.currentTheme.colors.textMuted }">
                    <span v-if="cd.changes.physical">🏋️ {{ cd.changes.physical.before }} → {{ cd.changes.physical.after }}</span>
                    <span v-if="cd.changes.mental">🧠 {{ cd.changes.mental.before }} → {{ cd.changes.mental.after }}</span>
                    <span v-if="cd.changes.social">👥 {{ cd.changes.social.before }} → {{ cd.changes.social.after }}</span>
                    <span v-if="cd.changes.knowledge">📚 {{ cd.changes.knowledge.before }} → {{ cd.changes.knowledge.after }}</span>
                  </div>
                </div>
              </div>

              <div v-if="detailView.data.eventDynamics.length > 0 && (activeTab === 'all' || activeTab === 'events')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">📅 事件动态</h4>
                <div v-for="ed in detailView.data.eventDynamics" :key="ed.eventId" class="detail-event" :style="{ borderLeft: '2px solid ' + ui.currentTheme.colors.borderGlass }">
                  <div class="detail-event-header">
                    <span class="detail-event-type" :class="importanceClass(ed.importance)">[{{ ed.type }}]</span>
                    <span class="detail-event-imp" :class="importanceClass(ed.importance)">重要度 {{ ed.importance }}</span>
                  </div>
                  <p class="detail-event-desc">{{ ed.description }}</p>
                  <div v-if="ed.involvedCharacters.length > 0" class="detail-event-meta" :style="{ color: ui.currentTheme.colors.textMuted }">角色: {{ ed.involvedCharacters.join(', ') }}</div>
                  <div v-if="ed.location" class="detail-event-meta" :style="{ color: ui.currentTheme.colors.textMuted }">地点: {{ ed.location }}</div>
                </div>
              </div>

              <div v-if="detailView.data.chapterSummary.overallSummary && (activeTab === 'all' || activeTab === 'summary')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">📝 章节摘要</h4>
                <p class="detail-text">{{ detailView.data.chapterSummary.overallSummary }}</p>
              </div>

              <div v-if="detailView.data.chapterSummary.scenes.length > 0 && (activeTab === 'all' || activeTab === 'summary')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">🎬 场景 ({{ detailView.data.chapterSummary.scenes.length }})</h4>
                <div v-for="scene in detailView.data.chapterSummary.scenes" :key="scene.sceneNumber" class="detail-scene" :style="{ background: ui.currentTheme.glass.panel }">
                  <span class="detail-scene-num">场景 {{ scene.sceneNumber }}</span>
                  <span>{{ scene.setting }}</span>
                  <span>{{ scene.action }}</span>
                  <span v-if="scene.emotionalTurn" :style="{ color: ui.currentTheme.colors.secondary }">→ {{ scene.emotionalTurn }}</span>
                </div>
              </div>

              <div v-if="detailView.data.chapterSummary.keyDialogues.length > 0 && (activeTab === 'all' || activeTab === 'summary')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">💬 关键对话 ({{ detailView.data.chapterSummary.keyDialogues.length }})</h4>
                <div v-for="(dlg, idx) in detailView.data.chapterSummary.keyDialogues" :key="idx" class="detail-dialogue" :style="{ background: ui.currentTheme.glass.panel }">
                  <span class="detail-dlg-char">{{ dlg.characters.join(', ') }}</span>
                  <span class="detail-dlg-text">"{{ dlg.text }}"</span>
                </div>
              </div>

              <div v-if="detailView.data.foreshadowing.length > 0 && (activeTab === 'all' || activeTab === 'foreshadowing')" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">🔗 伏笔追踪 ({{ detailView.data.foreshadowing.length }})</h4>
                <div v-for="(ft, idx) in detailView.data.foreshadowing" :key="idx" class="detail-fs" :style="{ borderLeft: '3px solid ' + ui.currentTheme.colors.primary }">
                  <span class="detail-fs-action">{{ ft.action === 'create' ? '🆕 创建' : ft.action === 'recover' ? '✅ 回收' : '🔧 强化' }}</span>
                  <span v-if="ft.originalText" class="detail-fs-text">"{{ ft.originalText }}"</span>
                  <span v-if="ft.intent" class="detail-fs-text">意图: {{ ft.intent }}</span>
                </div>
              </div>
            </template>

            <!-- 压缩记录详情 -->
            <template v-else-if="detailView.type === 'compression'">
              <div v-if="detailView.data.compressionRecords.length > 0" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">📦 压缩记录</h4>
                <div v-for="cr in detailView.data.compressionRecords" :key="cr.id" class="detail-event" :style="{ borderLeft: '2px solid ' + ui.currentTheme.colors.primary }">
                  <div class="detail-event-header">
                    <span class="detail-fs-action">第{{ cr.chapterNumber }}章</span>
                    <span class="mem-comp-level">L{{ cr.fromLevel }} → L{{ cr.toLevel }}</span>
                    <span class="detail-event-imp">{{ cr.originalLength }} → {{ cr.compressedLength }}</span>
                  </div>
                  <div class="detail-event-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
                    {{ formatTime(cr.compressedAt) }} · 保留 {{ cr.snippetCount }} 个片段
                  </div>
                </div>
              </div>
              <div v-if="detailView.data.volumeCapsules.length > 0" class="detail-section">
                <h4 class="detail-section-title" :style="{ color: ui.currentTheme.colors.textMuted }">📚 卷胶囊</h4>
                <div v-for="vc in detailView.data.volumeCapsules" :key="vc.volumeNumber" class="detail-item">
                  <span class="detail-label">第{{ vc.volumeNumber }}卷</span>
                  <p class="detail-text">{{ vc.summary }}</p>
                  <div v-if="vc.keyEvents.length > 0" class="detail-changes" :style="{ color: ui.currentTheme.colors.textMuted }">
                    关键事件: {{ vc.keyEvents.join(', ') }}
                  </div>
                  <div v-if="vc.characterArcs.length > 0" class="detail-changes" :style="{ color: ui.currentTheme.colors.textMuted }">
                    角色弧光: {{ vc.characterArcs.join(', ') }}
                  </div>
                </div>
              </div>
              <div v-if="detailView.data.compressionRecords.length === 0 && detailView.data.volumeCapsules.length === 0" class="detail-item">
                <span class="detail-text" :style="{ color: ui.currentTheme.colors.textMuted }">暂无数据</span>
              </div>
            </template>

            <!-- 章评 / 大纲详情 -->
            <template v-else-if="detailView.type === 'review' || detailView.type === 'outline'">
              <div class="detail-markdown" v-html="renderMarkdown(detailView.data.content)" />
            </template>

          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mem-overlay {
  position: fixed;
  inset: 0;
  z-index: 2800;
  display: flex;
  background: rgba(0, 0, 0, 0.5);
}

.mem-board {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ─── Header ──────────────────────────────────────── */

.mem-header {
  display: flex;
  align-items: center;
  padding: 0 24px;
  height: 48px;
  flex-shrink: 0;
  gap: 12px;
}

.mem-title {
  font-size: 15px;
  font-weight: 700;
}

.mem-back {
  padding: 4px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.1);
  background: rgba(255,255,255,0.06);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
  flex-shrink: 0;
}

.mem-back:hover {
  background: rgba(255,255,255,0.12);
}

.clear-btn {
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
  flex-shrink: 0;
}

.clear-btn:hover {
  opacity: 1;
  background: rgba(196, 92, 72, 0.15);
  border-color: rgba(196, 92, 72, 0.25);
}

/* ─── Search ───────────────────────────────────────── */

.mem-search {
  padding: 6px 24px 10px;
  flex-shrink: 0;
}

.mem-search-input {
  width: 100%;
  padding: 7px 12px;
  border-radius: 8px;
  font-size: 13px;
  font-family: inherit;
  outline: none;
  transition: all 0.2s;
}

.mem-search-input:focus {
  border-color: var(--primary, #c45c48) !important;
}

.mem-search-input::placeholder {
  opacity: 0.35;
}

/* ─── Tabs ─────────────────────────────────────────── */

.mem-tabs-row {
  display: flex;
  gap: 2px;
  padding: 0 24px;
  flex-shrink: 0;
  overflow-x: auto;
}

.mem-tab {
  padding: 6px 14px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  opacity: 0.5;
  border-bottom: 2px solid transparent;
  transition: all 0.15s;
  white-space: nowrap;
  flex-shrink: 0;
}

.mem-tab:hover {
  opacity: 0.8;
}

.mem-tab.active {
  opacity: 1;
  font-weight: 600;
}

/* ─── Body ─────────────────────────────────────────── */

.mem-body {
  flex: 1;
  overflow-y: scroll;
  padding: 12px 24px 40px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mem-empty {
  text-align: center;
  padding: 60px 0;
  opacity: 0.5;
}

.mem-empty p {
  margin: 0;
  font-size: 14px;
}

.mem-empty-hint {
  font-size: 12px !important;
  margin-top: 8px !important;
  opacity: 0.6;
}

.mem-empty-inline {
  text-align: center;
  padding: 20px 0;
  font-size: 12px;
  opacity: 0.4;
}

/* ─── Volume Group ─────────────────────────────────── */

.mem-vol-group {
  display: flex;
  flex-direction: column;
}

.mem-vol-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 8px;
  transition: background 0.15s;
  user-select: none;
  margin-bottom: 4px;
}

.mem-vol-header:hover {
  background: rgba(255, 255, 255, 0.04);
}

.mem-vol-arrow {
  font-size: 9px;
  opacity: 0.5;
  width: 12px;
  flex-shrink: 0;
}

.mem-vol-title {
  font-size: 13px;
  font-weight: 700;
}

.mem-vol-count {
  font-size: 10px;
  opacity: 0.4;
  margin-left: auto;
}

/* ─── Collapsed Row ────────────────────────────────── */

.mem-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px 6px 24px;
  cursor: pointer;
  border-radius: 6px;
  transition: background 0.12s;
}

.mem-row:hover {
  background: rgba(255, 255, 255, 0.04);
}

.mem-row-chapter {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.6;
  flex-shrink: 0;
  min-width: 60px;
}

.mem-row-title {
  font-size: 12px;
  font-weight: 500;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.85;
}

.mem-row-tags {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.mem-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 9px;
  opacity: 0.6;
  white-space: nowrap;
}

.mem-row-time {
  font-size: 9px;
  opacity: 0.3;
  flex-shrink: 0;
  min-width: 65px;
  text-align: right;
}

/* ─── Card ────────────────────────────────────────── */

.mem-card {
  border-radius: 10px;
  overflow: hidden;
  max-height: 55vh;
  display: flex;
  flex-direction: column;
  margin-bottom: 4px;
}

.mem-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  flex-shrink: 0;
}

.mem-card-chapter {
  font-size: 12px;
  font-weight: 600;
}

.mem-card-time {
  font-size: 10px;
  opacity: 0.4;
}

.mem-card-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mem-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mem-section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.6;
}

/* ─── Character chips ─────────────────────────────── */

.mem-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mem-chip {
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 500;
  opacity: 0.85;
}

.mem-changes {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mem-change {
  font-size: 11px;
  opacity: 0.7;
  padding: 1px 0;
}

.mem-change::before {
  content: "  ";
}

/* ─── Events ──────────────────────────────────────── */

.mem-event {
  padding: 6px 10px;
  border-radius: 0 6px 6px 0;
}

.mem-event-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.mem-event-type {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
}

.mem-event-imp {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 4px;
}

.imp-high {
  color: #ef5350;
}

.imp-mid {
  color: #ffa726;
}

.imp-low {
  color: #66bb6a;
}

.mem-event-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.85;
}

.mem-event-meta {
  font-size: 10px;
  opacity: 0.5;
  margin-top: 4px;
}

/* ─── Summary ─────────────────────────────────────── */

.mem-summary-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  opacity: 0.8;
}

.mem-scene {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}

.mem-scene-num {
  font-weight: 600;
  opacity: 0.6;
}

.mem-scene-setting {
  opacity: 0.8;
}

.mem-scene-action {
  opacity: 0.7;
}

.mem-scene-emotion {
  opacity: 0.6;
  font-style: italic;
}

/* ─── Dialogue ────────────────────────────────────── */

.mem-dialogue {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}

.mem-dlg-char {
  font-size: 10px;
  font-weight: 600;
  opacity: 0.6;
}

.mem-dlg-text {
  font-size: 11px;
  opacity: 0.8;
  line-height: 1.4;
}

/* ─── Foreshadowing ───────────────────────────────── */

.mem-foreshadow {
  padding: 6px 10px;
  border-radius: 0 6px 6px 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mem-fs-action {
  font-size: 10px;
  font-weight: 600;
}

.mem-fs-text {
  font-size: 11px;
  opacity: 0.8;
  font-style: italic;
}

.mem-fs-intent {
  font-size: 10px;
  opacity: 0.6;
}

/* ─── Compression ─────────────────────────────────── */

.mem-section-compression {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mem-compression-item {
  padding: 8px 12px;
  border-radius: 0 6px 6px 0;
}

.mem-comp-header {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
}

.mem-comp-chapter {
  font-weight: 600;
}

.mem-comp-level {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(74, 111, 165, 0.15);
  color: #7ba0d0;
}

.mem-comp-size {
  font-size: 10px;
  opacity: 0.5;
}

.mem-comp-meta {
  font-size: 10px;
  opacity: 0.4;
  margin-top: 4px;
  display: flex;
  gap: 12px;
}

/* ─── Volume Capsules ─────────────────────────────── */

.mem-volume-capsules {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.mem-capsule {
  padding: 10px 12px;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mem-capsule-header {
  font-size: 12px;
  font-weight: 600;
}

.mem-capsule-summary {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  opacity: 0.7;
}

.mem-capsule-section {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.mem-capsule-label {
  font-size: 10px;
  font-weight: 600;
  opacity: 0.5;
}

.mem-chip-sm {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.06);
  opacity: 0.7;
}

/* ─── Reviews / Outlines ──────────────────────────── */

.mem-section-reviews {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mem-review-content {
  font-size: 13px;
  line-height: 1.8;
  opacity: 0.9;
  max-height: 35vh;
  overflow-y: auto;
}

.mem-review-content :deep(h2),
.mem-review-content :deep(h3),
.mem-review-content :deep(h4) {
  font-size: 14px;
  font-weight: 700;
  margin: 0.8em 0 0.4em;
  opacity: 0.9;
}

.mem-review-content :deep(h2) {
  font-size: 15px;
}

.mem-review-content :deep(p) {
  margin: 0.4em 0;
}

.mem-review-content :deep(strong) {
  font-weight: 700;
  opacity: 0.95;
}

.mem-review-content :deep(em) {
  font-style: italic;
}

.mem-review-content :deep(code) {
  background: rgba(255, 255, 255, 0.06);
  padding: 0.1em 0.3em;
  border-radius: 3px;
  font-size: 0.9em;
}

.mem-review-content :deep(pre) {
  background: rgba(255, 255, 255, 0.04);
  padding: 0.6em 1em;
  border-radius: 6px;
  overflow-x: auto;
  font-size: 0.9em;
}

.mem-review-content :deep(blockquote) {
  border-left: 3px solid rgba(196, 92, 72, 0.3);
  padding-left: 1em;
  margin: 0.5em 0;
  opacity: 0.8;
}

.mem-review-content :deep(hr) {
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin: 1em 0;
}

.mem-review-content :deep(li) {
  margin: 0.2em 0 0.2em 1.5em;
  list-style: disc;
}

/* ─── Card Footer & Detail Button ──────────────── */

.mem-card-header-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.view-detail-btn {
  padding: 2px 4px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  opacity: 0.35;
  transition: all 0.2s;
  flex-shrink: 0;
  line-height: 1;
}

.view-detail-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

/* ─── Detail Modal ──────────────────────────────── */

.detail-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.5);
  z-index: 3000;
}

.detail-card {
  width: 640px;
  max-width: 90vw;
  max-height: 80vh;
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.detail-title {
  font-size: 15px;
  font-weight: 600;
}

.detail-close {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: rgba(255, 255, 255, 0.06);
  cursor: pointer;
  font-size: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.detail-close:hover {
  background: rgba(255, 255, 255, 0.14);
}

.detail-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.6;
}

.detail-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}

.detail-label {
  font-weight: 600;
  font-size: 12px;
}

.detail-changes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 11px;
}

.detail-event {
  padding: 8px 12px;
  border-radius: 0 6px 6px 0;
}

.detail-event-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.detail-event-type {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
}

.detail-event-imp {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 4px;
}

.detail-event-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  opacity: 0.85;
}

.detail-event-meta {
  font-size: 11px;
  opacity: 0.5;
  margin-top: 4px;
}

.detail-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  opacity: 0.85;
}

.detail-scene {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 6px;
}

.detail-scene-num {
  font-weight: 600;
  opacity: 0.6;
}

.detail-dialogue {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  border-radius: 6px;
}

.detail-dlg-char {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.6;
}

.detail-dlg-text {
  font-size: 12px;
  opacity: 0.85;
  line-height: 1.4;
}

.detail-fs {
  padding: 6px 10px;
  border-radius: 0 6px 6px 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.detail-fs-action {
  font-size: 11px;
  font-weight: 600;
}

.detail-fs-text {
  font-size: 12px;
  opacity: 0.8;
  font-style: italic;
}

.detail-markdown {
  font-size: 14px;
  line-height: 1.8;
  opacity: 0.9;
}

.detail-markdown :deep(h2),
.detail-markdown :deep(h3),
.detail-markdown :deep(h4) {
  font-size: 15px;
  font-weight: 700;
  margin: 0.8em 0 0.4em;
  opacity: 0.9;
}

.detail-markdown :deep(p) {
  margin: 0.4em 0;
}

.detail-markdown :deep(strong) {
  font-weight: 700;
  opacity: 0.95;
}

.detail-markdown :deep(em) {
  font-style: italic;
}

.detail-markdown :deep(code) {
  background: rgba(255, 255, 255, 0.06);
  padding: 0.1em 0.3em;
  border-radius: 3px;
  font-size: 0.9em;
}

.detail-markdown :deep(pre) {
  background: rgba(255, 255, 255, 0.04);
  padding: 0.6em 1em;
  border-radius: 6px;
  overflow-x: auto;
  font-size: 0.9em;
}

.detail-markdown :deep(blockquote) {
  border-left: 3px solid rgba(196, 92, 72, 0.3);
  padding-left: 1em;
  margin: 0.5em 0;
  opacity: 0.8;
}

/* ─── Transition ──────────────────────────────────── */

.mem-fade-enter-active,
.mem-fade-leave-active {
  transition: opacity 0.2s ease;
}

.mem-fade-enter-from,
.mem-fade-leave-to {
  opacity: 0;
}
</style>

<style>
/* ─── 记忆库滚动条样式 ──────────────────────────── */
.mem-board .mem-body::-webkit-scrollbar,
.mem-board .mem-card-body::-webkit-scrollbar,
.mem-board .mem-review-content::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}

.mem-board .mem-body::-webkit-scrollbar-track,
.mem-board .mem-card-body::-webkit-scrollbar-track,
.mem-board .mem-review-content::-webkit-scrollbar-track {
  background: transparent;
}

.mem-board .mem-body::-webkit-scrollbar-thumb,
.mem-board .mem-card-body::-webkit-scrollbar-thumb,
.mem-board .mem-review-content::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.12);
  border-radius: 5px;
  border: 2px solid transparent;
  background-clip: content-box;
}

.mem-board .mem-body::-webkit-scrollbar-thumb:hover,
.mem-board .mem-card-body::-webkit-scrollbar-thumb:hover,
.mem-board .mem-review-content::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.25);
  border: 2px solid transparent;
  background-clip: content-box;
}

.mem-board .mem-body {
  scrollbar-width: auto;
}

.mem-board .mem-card-body {
  scrollbar-width: auto;
}

.mem-board .mem-review-content {
  scrollbar-width: auto;
}
</style>
