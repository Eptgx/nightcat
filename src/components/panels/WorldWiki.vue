<script setup lang="ts">
import { computed, ref } from "vue";
import { useMemoryStore } from "../../stores/memory";
import { useProjectStore } from "../../stores/project";
import { useUIStore } from "../../stores/ui";
import type { HardRule, SoftRule, SettingLock, HardRuleCategory, SoftRuleCategory } from "../../types/world";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import { generateWorldCanon } from "../../api/ai/generation";

defineProps<{ fullscreen?: boolean }>();

const memory = useMemoryStore();
const ui = useUIStore();
const projectStore = useProjectStore();

// ─── 标签页 ────────────────────────────────────────

type TabId = "rules" | "locks" | "document";
const activeTab = ref<TabId>("rules");

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: "rules", label: "世界规则", icon: "📜" },
  { id: "locks", label: "设定锁", icon: "🔒" },
  { id: "document", label: "世界观文档", icon: "📖" },
];

// ─── 种子测试数据 ──────────────────────────────────
const SEEDED_KEY = "nightcat-world-seeded";

function seedTestData() {
  if (localStorage.getItem(SEEDED_KEY)) return;
  if (memory.worldCanon.hardRules.length > 0) return;

  memory.addHardRule({
    id: "HR-001",
    category: "magic",
    rule: "灵力不能直接起死回生",
    exceptions: ["若死者为灵力持有者且死亡不超过一炷香时间，可尝试灵力复苏（成功率极低）"],
  });
  memory.addHardRule({
    id: "HR-002",
    category: "physics",
    rule: "普通人无法看见灵体",
    exceptions: ["月圆之夜", "灵力浓度异常高的地区", "与灵体有血脉联系的人"],
  });
  memory.addHardRule({
    id: "HR-003",
    category: "society",
    rule: "宗门弟子不得私自传授功法给外人",
    exceptions: ["经宗主特许", "家族直系血脉"],
  });

  memory.addSoftRule({
    id: "SR-001",
    category: "history",
    currentBelief: "灵力是三百年前天地异变后才出现的",
    truth: "灵力一直存在，只是被上古封印掩盖了。三百年前的异变实为封印松动",
    revealPrerequisites: ["主角发现上古遗迹中的记载"],
  });
  memory.addSoftRule({
    id: "SR-002",
    category: "geography",
    currentBelief: "北境荒原自古以来就是无人区",
    truth: "北境地下埋藏着一座完整的古代城市，被某种力量封印在地下",
    revealPrerequisites: ["主角获得古代地图", "主角学会灵力感知"],
  });
  memory.addSoftRule({
    id: "SR-003",
    category: "culture",
    currentBelief: "剑宗是天下第一宗门，已传承千年",
    truth: "剑宗的创始人是三百年前一位意外获得上古传承的普通人",
    revealPrerequisites: ["主角在剑宗秘阁发现创始人手札"],
  });

  memory.addSettingLock({
    id: "SL-001",
    element: "灵力颜色为蓝色（基础灵力）",
    lockedAt: Date.now() - 86400000 * 30,
    mutable: false,
    changeLog: [
      { at: Date.now() - 86400000 * 60, from: "灵力颜色为白色", to: "灵力颜色为蓝色" },
    ],
  });
  memory.addSettingLock({
    id: "SL-002",
    element: "主角的出生年份为星耀历 1203 年",
    lockedAt: Date.now() - 86400000 * 15,
    mutable: false,
    changeLog: [],
  });
  memory.addSettingLock({
    id: "SL-003",
    element: "宗门排名的顺序（待定，可后续调整）",
    lockedAt: Date.now() - 86400000 * 7,
    mutable: true,
    changeLog: [],
  });
  localStorage.setItem(SEEDED_KEY, "1");
}

seedTestData();

// ─── 计算属性 ──────────────────────────────────────

const hardRules = computed<HardRule[]>(() => memory.worldCanon.hardRules);
const softRules = computed<SoftRule[]>(() => memory.worldCanon.softRules);
const settingLocks = computed<SettingLock[]>(() => memory.worldCanon.settingLocks);

const stats = computed(() => ({
  hardRules: hardRules.value.length,
  softRules: softRules.value.length,
  totalLocks: settingLocks.value.length,
  revealedSoftRules: softRules.value.filter((r) => r.revealedAt !== undefined).length,
}));

// ─── 硬规则 ────────────────────────────────────────

type HFilter = "all" | HardRuleCategory;
const hardRuleFilter = ref<HFilter>("all");

const hardRuleFilters: { id: HFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "magic", label: "魔法" },
  { id: "physics", label: "物理" },
  { id: "biology", label: "生物" },
  { id: "society", label: "社会" },
];

const filteredHardRules = computed(() => {
  if (hardRuleFilter.value === "all") return hardRules.value;
  return hardRules.value.filter((r) => r.category === hardRuleFilter.value);
});

function deleteHardRule(id: string) {
  const idx = memory.worldCanon.hardRules.findIndex((r) => r.id === id);
  if (idx >= 0) memory.worldCanon.hardRules.splice(idx, 1);
}

// ─── 软规则 ────────────────────────────────────────

type SFilter = "all" | SoftRuleCategory;
const softRuleFilter = ref<SFilter>("all");

const softRuleFilters: { id: SFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "history", label: "历史" },
  { id: "geography", label: "地理" },
  { id: "culture", label: "文化" },
];

const filteredSoftRules = computed(() => {
  if (softRuleFilter.value === "all") return softRules.value;
  return softRules.value.filter((r) => r.category === softRuleFilter.value);
});

const revealTruth = ref<Record<string, boolean>>({});

function toggleTruth(id: string) {
  revealTruth.value[id] = !revealTruth.value[id];
}

function deleteSoftRule(id: string) {
  const idx = memory.worldCanon.softRules.findIndex((r) => r.id === id);
  if (idx >= 0) memory.worldCanon.softRules.splice(idx, 1);
}


// ─── 设定锁 ────────────────────────────────────────

const lockFilter = ref<"all" | "mutable" | "immutable">("all");

const lockFilters = [
  { id: "all" as const, label: "全部" },
  { id: "mutable" as const, label: "可变更" },
  { id: "immutable" as const, label: "已锁定" },
];

const filteredLocks = computed(() => {
  let list = settingLocks.value;
  if (lockFilter.value === "mutable") list = list.filter((l) => l.mutable);
  else if (lockFilter.value === "immutable") list = list.filter((l) => !l.mutable);
  return list;
});

const expandedLock = ref<string | null>(null);

function toggleExpand(id: string) {
  expandedLock.value = expandedLock.value === id ? null : id;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function confirmDeleteLock(id: string, element: string) {
  confirmDialog.value = {
    visible: true,
    message: `确定删除设定锁「${element}」吗？`,
    onConfirm: () => {
      const idx = memory.worldCanon.settingLocks.findIndex((l) => l.id === id);
      if (idx >= 0) memory.worldCanon.settingLocks.splice(idx, 1);
      confirmDialog.value.visible = false;
    },
  };
}

// ─── 世界观文档 ────────────────────────────────────

function getDocKey() {
  return `nightcat-world-document-${projectStore.currentProjectId}`;
}

const worldDoc = ref(localStorage.getItem(getDocKey()) || "");

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function onDocInput(e: Event) {
  const target = e.target as HTMLTextAreaElement;
  worldDoc.value = target.value;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    localStorage.setItem(getDocKey(), worldDoc.value);
  }, 500);
}

const wordCount = computed(() => {
  const text = worldDoc.value.trim();
  if (!text) return 0;
  return text.length;
});

// ─── 新增弹窗 ──────────────────────────────────────

const showAddModal = ref(false);
const addType = ref<"hardRule" | "softRule" | "lock">("hardRule");

const newHardRule = ref({ category: "magic" as HardRuleCategory, rule: "", exceptions: "" });
const newSoftRule = ref({ category: "history" as SoftRuleCategory, currentBelief: "", truth: "", prerequisites: "" });
const newLock = ref({ element: "", mutable: false });

function openAddModal(type: "hardRule" | "softRule" | "lock") {
  addType.value = type;
  newHardRule.value = { category: "magic", rule: "", exceptions: "" };
  newSoftRule.value = { category: "history", currentBelief: "", truth: "", prerequisites: "" };
  newLock.value = { element: "", mutable: false };
  showAddModal.value = true;
}

function closeAddModal() {
  showAddModal.value = false;
}

function submitHardRule() {
  if (!newHardRule.value.rule.trim()) return;
  memory.addHardRule({
    id: `HR-${Date.now().toString(36).toUpperCase()}`,
    category: newHardRule.value.category,
    rule: newHardRule.value.rule.trim(),
    exceptions: newHardRule.value.exceptions.trim() ? [newHardRule.value.exceptions.trim()] : [],
  });
  closeAddModal();
}

function submitSoftRule() {
  if (!newSoftRule.value.currentBelief.trim() || !newSoftRule.value.truth.trim()) return;
  memory.addSoftRule({
    id: `SR-${Date.now().toString(36).toUpperCase()}`,
    category: newSoftRule.value.category,
    currentBelief: newSoftRule.value.currentBelief.trim(),
    truth: newSoftRule.value.truth.trim(),
    revealPrerequisites: newSoftRule.value.prerequisites.trim() ? [newSoftRule.value.prerequisites.trim()] : [],
  });
  closeAddModal();
}

function submitLock() {
  if (!newLock.value.element.trim()) return;
  memory.addSettingLock({
    id: `SL-${Date.now().toString(36).toUpperCase()}`,
    element: newLock.value.element.trim(),
    lockedAt: Date.now(),
    mutable: newLock.value.mutable,
    changeLog: [],
  });
  closeAddModal();
}

// ─── AI 自动生成世界规则 ──────────────────────────

const genLoading = ref(false);
const genProgress = ref(0);
const genStep = ref(0);
const genError = ref<string | null>(null);
const genResult = ref<string | null>(null);

const GEN_STEPS = [
  { step: 0, label: "正在收集故事数据..." },
  { step: 1, label: "正在分析事件和角色关系..." },
  { step: 2, label: "正在推断世界硬规则..." },
  { step: 3, label: "正在识别软规则和真相..." },
  { step: 4, label: "正在确定设定锁..." },
  { step: 5, label: "正在生成规则体系..." },
];

async function autoGenerateWorldCanon() {
  genLoading.value = true;
  genError.value = null;
  genResult.value = null;
  genProgress.value = 0;
  genStep.value = 0;

  const advanceStep = () => {
    if (genStep.value < 5) {
      genStep.value++;
      genProgress.value = Math.min(100, genStep.value * 18 + 5);
    }
  };
  const stepTimer = setInterval(advanceStep, 2000);

  try {
    const result = await generateWorldCanon();
    clearInterval(stepTimer);

    if (!result.success) {
      genError.value = result.error || "AI 生成失败";
      return;
    }

    genStep.value = 5;
    genProgress.value = 100;

    // 写入 store
    for (const rule of result.hardRules) {
      memory.addHardRule({
        id: `HR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6)}`,
        ...rule,
      });
    }
    for (const rule of result.softRules) {
      memory.addSoftRule({
        id: `SR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6)}`,
        ...rule,
      });
    }
    for (const lock of result.settingLocks) {
      memory.addSettingLock({
        id: `SL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6)}`,
        lockedAt: Date.now(),
        changeLog: [],
        ...lock,
      });
    }

    genResult.value = `✅ 已生成 ${result.hardRules.length} 条硬规则、${result.softRules.length} 条软规则、${result.settingLocks.length} 个设定锁`;
  } catch (err: any) {
    clearInterval(stepTimer);
    genError.value = err.message || "生成过程发生异常";
  } finally {
    genLoading.value = false;
  }
}

// ─── 删除确认 ──────────────────────────────────────

const confirmDialog = ref({ visible: false, message: "", onConfirm: () => {} });

// ─── 清空确认 ──────────────────────────────────────
const showClearConfirm = ref(false);

function clearAllWorldData() {
  try {
    const wc = memory.matrix.worldCanon;
    wc.hardRules.splice(0, wc.hardRules.length);
    wc.softRules.splice(0, wc.softRules.length);
    wc.settingLocks.splice(0, wc.settingLocks.length);
    worldDoc.value = "";
    localStorage.removeItem(getDocKey());
    localStorage.setItem(SEEDED_KEY, "1");
  } finally {
    showClearConfirm.value = false;
  }
}

// ─── 分类工具函数 ──────────────────────────────────

function catLabel(cat: string): string {
  const labels: Record<string, string> = {
    magic: "魔法", physics: "物理", biology: "生物", society: "社会",
    history: "历史", geography: "地理", culture: "文化",
  };
  return labels[cat] ?? cat;
}

function catColor(cat: string): string {
  const colors: Record<string, string> = {
    magic: "#9b6bdb", physics: "#4a7a9c", biology: "#4a9b7f", society: "#b8943d",
    history: "#b8943d", geography: "#4a7a9c", culture: "#9b6bdb",
  };
  return colors[cat] ?? "#888";
}
</script>

<template>
  <div
    class="world-panel"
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
        <span class="stat-icon">📜</span>
        <span><strong>{{ stats.hardRules }}</strong> 硬规则</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🌀</span>
        <span><strong>{{ stats.softRules }}</strong> 软规则</span>
      </div>
      <span class="stat-sep">|</span>
      <div class="stat-item">
        <span class="stat-icon">🔒</span>
        <span><strong>{{ stats.totalLocks }}</strong> 设定锁</span>
      </div>
      <button class="clear-btn" @click="showClearConfirm = true" title="清空所有数据">🗑️</button>
      <button
        class="clear-btn ai-gen-sm-btn"
        :disabled="genLoading"
        title="AI 自动生成世界规则"
        @click="autoGenerateWorldCanon()"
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

      <!-- ──────── 规则标签页 ──────── -->
      <div v-if="activeTab === 'rules'" class="scroll-area">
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

        <!-- 硬规则区 -->
        <div class="section-header">
          <div class="section-title">
            <span class="section-icon">⛓️</span>
            <span>世界硬规则</span>
            <span class="section-count" :style="{ color: ui.currentTheme.colors.textMuted }">({{ hardRules.length }})</span>
            <span class="section-sub" :style="{ color: ui.currentTheme.colors.textMuted }">不可违反</span>
          </div>
          <button
            class="add-btn"
            :style="{ color: ui.currentTheme.colors.secondary }"
            @click="openAddModal('hardRule')"
          >+ 添加</button>
        </div>

        <template v-if="hardRules.length > 0">
          <div class="filter-bar" :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
            <button
              v-for="f in hardRuleFilters"
              :key="f.id"
              class="filter-btn"
              :class="{ active: hardRuleFilter === f.id }"
              :style="hardRuleFilter === f.id ? {
                background: ui.currentTheme.colors.primary + '22',
                color: ui.currentTheme.colors.text,
              } : { color: ui.currentTheme.colors.textMuted }"
              @click="hardRuleFilter = f.id"
            >{{ f.label }}</button>
          </div>

          <div
            v-for="rule in filteredHardRules"
            :key="rule.id"
            class="card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="card-header">
              <span class="cat-badge" :style="{ background: catColor(rule.category) + '33', color: catColor(rule.category), border: `1px solid ${catColor(rule.category)}66` }">
                {{ catLabel(rule.category) }}
              </span>
              <button class="delete-btn" :style="{ color: ui.currentTheme.colors.error }" @click="deleteHardRule(rule.id)" title="删除">✕</button>
            </div>
            <div class="card-rule-text">{{ rule.rule }}</div>
            <div v-if="rule.exceptions.length > 0" class="card-exceptions">
              <span class="exception-label">例外：</span>
              <ul class="exception-list">
                <li v-for="(ex, i) in rule.exceptions" :key="i" :style="{ color: ui.currentTheme.colors.textMuted }">{{ ex }}</li>
              </ul>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">⛓️</div>
          <p>暂无硬规则</p>
          <p class="sub">添加世界的基本法则</p>
        </div>

        <!-- 软规则区 -->
        <div class="section-header" style="margin-top: 12px;">
          <div class="section-title">
            <span class="section-icon">🌀</span>
            <span>世界软规则</span>
            <span class="section-count" :style="{ color: ui.currentTheme.colors.textMuted }">({{ softRules.length }})</span>
            <span class="section-sub" :style="{ color: ui.currentTheme.colors.textMuted }">可揭示真相</span>
          </div>
          <button
            class="add-btn"
            :style="{ color: ui.currentTheme.colors.secondary }"
            @click="openAddModal('softRule')"
          >+ 添加</button>
        </div>

        <template v-if="softRules.length > 0">
          <div class="filter-bar" :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
            <button
              v-for="f in softRuleFilters"
              :key="f.id"
              class="filter-btn"
              :class="{ active: softRuleFilter === f.id }"
              :style="softRuleFilter === f.id ? {
                background: ui.currentTheme.colors.primary + '22',
                color: ui.currentTheme.colors.text,
              } : { color: ui.currentTheme.colors.textMuted }"
              @click="softRuleFilter = f.id"
            >{{ f.label }}</button>
          </div>

          <div
            v-for="rule in filteredSoftRules"
            :key="rule.id"
            class="card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="card-header">
              <span class="cat-badge" :style="{ background: catColor(rule.category) + '33', color: catColor(rule.category), border: `1px solid ${catColor(rule.category)}66` }">
                {{ catLabel(rule.category) }}
              </span>
              <div class="card-header-actions">
                <span v-if="rule.revealedAt" class="revealed-badge" :style="{ background: ui.currentTheme.colors.success + '33', color: ui.currentTheme.colors.success }">已揭示</span>
                <button class="delete-btn" :style="{ color: ui.currentTheme.colors.error }" @click="deleteSoftRule(rule.id)" title="删除">✕</button>
              </div>
            </div>

            <div class="soft-rule-row">
              <span class="soft-label">当前认知：</span>
              <span class="soft-value">{{ rule.currentBelief }}</span>
            </div>

            <div v-if="revealTruth[rule.id]" class="soft-rule-truth">
              <span class="soft-label">真相：</span>
              <span class="soft-value truth" :style="{ color: ui.currentTheme.colors.success }">{{ rule.truth }}</span>
            </div>

            <div v-if="rule.revealPrerequisites.length > 0" class="soft-prereqs" :style="{ color: ui.currentTheme.colors.textMuted }">
              揭示条件：{{ rule.revealPrerequisites.join('、') }}
            </div>

            <div class="soft-actions">
              <button
                class="soft-action-btn"
                :style="{ color: ui.currentTheme.colors.secondary }"
                @click="toggleTruth(rule.id)"
              >
                {{ revealTruth[rule.id] ? '🙈 隐藏真相' : '👁️ 查看真相' }}
              </button>
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">🌀</div>
          <p>暂无软规则</p>
          <p class="sub">添加有待揭示的世界秘密</p>
        </div>
      </div>

      <!-- ──────── 设定锁标签页 ──────── -->
      <div v-if="activeTab === 'locks'" class="scroll-area">
        <div class="section-header">
          <div class="section-title">
            <span class="section-icon">🔒</span>
            <span>设定锁</span>
            <span class="section-count" :style="{ color: ui.currentTheme.colors.textMuted }">({{ settingLocks.length }})</span>
          </div>
          <button
            class="add-btn"
            :style="{ color: ui.currentTheme.colors.secondary }"
            @click="openAddModal('lock')"
          >+ 添加</button>
        </div>

        <template v-if="settingLocks.length > 0">
          <div class="filter-bar" :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
            <button
              v-for="f in lockFilters"
              :key="f.id"
              class="filter-btn"
              :class="{ active: lockFilter === f.id }"
              :style="lockFilter === f.id ? {
                background: ui.currentTheme.colors.primary + '22',
                color: ui.currentTheme.colors.text,
              } : { color: ui.currentTheme.colors.textMuted }"
              @click="lockFilter = f.id"
            >{{ f.label }}</button>
          </div>

          <div
            v-for="lock in filteredLocks"
            :key="lock.id"
            class="card"
            :style="{
              background: ui.currentTheme.glass.card,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            }"
          >
            <div class="card-header">
              <div class="lock-status-row">
                <span class="lock-icon">{{ lock.mutable ? '🔓' : '🔒' }}</span>
                <span class="lock-element">{{ lock.element }}</span>
                <span
                  class="lock-badge"
                  :style="lock.mutable ? {
                    background: ui.currentTheme.colors.warning + '33',
                    color: ui.currentTheme.colors.warning,
                    border: `1px solid ${ui.currentTheme.colors.warning}66`,
                  } : {
                    background: ui.currentTheme.colors.success + '33',
                    color: ui.currentTheme.colors.success,
                    border: `1px solid ${ui.currentTheme.colors.success}66`,
                  }"
                >{{ lock.mutable ? '可变更' : '已锁定' }}</span>
              </div>
              <button class="delete-btn" :style="{ color: ui.currentTheme.colors.error }" @click="confirmDeleteLock(lock.id, lock.element)" title="删除">✕</button>
            </div>

            <div class="lock-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
              锁定时间：{{ formatDate(lock.lockedAt) }}
            </div>

            <div v-if="lock.changeLog.length > 0" class="lock-changelog">
              <button class="expand-btn" :style="{ color: ui.currentTheme.colors.secondary }" @click="toggleExpand(lock.id)">
                {{ expandedLock === lock.id ? '收起变更记录' : `展开变更记录（${lock.changeLog.length}）` }}
              </button>
              <div v-if="expandedLock === lock.id" class="changelog-list">
                <div v-for="(change, i) in lock.changeLog" :key="i" class="changelog-item" :style="{ borderLeft: `2px solid ${ui.currentTheme.colors.borderGlass}` }">
                  <div class="change-date" :style="{ color: ui.currentTheme.colors.textMuted }">{{ formatDate(change.at) }}</div>
                  <div class="change-detail">
                    <span class="change-old" :style="{ color: ui.currentTheme.colors.error }">{{ change.from }}</span>
                    <span class="change-arrow">→</span>
                    <span class="change-new" :style="{ color: ui.currentTheme.colors.success }">{{ change.to }}</span>
                  </div>
                </div>
              </div>
            </div>
            <div v-else class="lock-meta" :style="{ color: ui.currentTheme.colors.textMuted }">
              无变更记录
            </div>
          </div>
        </template>
        <div v-else class="empty-state" :style="{ color: ui.currentTheme.colors.textMuted }">
          <div class="empty-icon">🔒</div>
          <p>暂无设定锁</p>
          <p class="sub">添加已确定的设定信息</p>
        </div>
      </div>

      <!-- ──────── 文档标签页 ──────── -->
      <div v-if="activeTab === 'document'" class="doc-tab">
        <div class="doc-toolbar" :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}` }">
          <span class="doc-info" :style="{ color: ui.currentTheme.colors.textMuted }">
            世界观文档 · {{ wordCount }} 字
          </span>
          <span class="doc-hint" :style="{ color: ui.currentTheme.colors.textMuted }">自动保存</span>
        </div>
        <div class="doc-editor-wrap">
          <textarea
            class="doc-editor"
            :value="worldDoc"
            @input="onDocInput"
            :style="{
              background: 'transparent',
              color: ui.currentTheme.colors.text,
              fontFamily: ui.currentTheme.fonts.ui,
            }"
            placeholder="在此编写世界观设定文档&#10;&#10;示例：&#10;- 世界名称与背景&#10;- 灵力体系设定&#10;- 主要势力分布&#10;- 历史重大事件&#10;- 地理环境描述"
          />
        </div>
      </div>

    </div>

    <!-- ──────── 新增弹窗 ──────── -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="showAddModal" class="modal-overlay" @click.self="closeAddModal">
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
              <span class="modal-title">
                {{ addType === 'hardRule' ? '添加硬规则' : addType === 'softRule' ? '添加软规则' : '添加设定锁' }}
              </span>
              <button class="modal-close" :style="{ color: ui.currentTheme.colors.textMuted }" @click="closeAddModal">✕</button>
            </div>

            <!-- 硬规则表单 -->
            <template v-if="addType === 'hardRule'">
              <div class="form-group">
                <label class="form-label">分类</label>
                <select
                  v-model="newHardRule.category"
                  class="form-select"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >
                  <option value="magic">魔法</option>
                  <option value="physics">物理</option>
                  <option value="biology">生物</option>
                  <option value="society">社会</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">规则内容</label>
                <textarea
                  v-model="newHardRule.rule"
                  class="form-textarea"
                  rows="2"
                  placeholder="输入不可违反的世界法则"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <div class="form-group">
                <label class="form-label">例外情况（可选）</label>
                <textarea
                  v-model="newHardRule.exceptions"
                  class="form-textarea"
                  rows="1"
                  placeholder="允许的特殊情况"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <button class="form-submit" :style="{ background: ui.currentTheme.colors.primary + '33', color: ui.currentTheme.colors.primary }" @click="submitHardRule">添加硬规则</button>
            </template>

            <!-- 软规则表单 -->
            <template v-if="addType === 'softRule'">
              <div class="form-group">
                <label class="form-label">分类</label>
                <select
                  v-model="newSoftRule.category"
                  class="form-select"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                >
                  <option value="history">历史</option>
                  <option value="geography">地理</option>
                  <option value="culture">文化</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">当前认知</label>
                <textarea
                  v-model="newSoftRule.currentBelief"
                  class="form-textarea"
                  rows="2"
                  placeholder="角色们目前相信什么"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <div class="form-group">
                <label class="form-label">真相</label>
                <textarea
                  v-model="newSoftRule.truth"
                  class="form-textarea"
                  rows="2"
                  placeholder="实际发生的事实"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <div class="form-group">
                <label class="form-label">揭示条件（可选）</label>
                <input
                  v-model="newSoftRule.prerequisites"
                  class="form-input"
                  placeholder="如：主角发现某个遗迹"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <button class="form-submit" :style="{ background: ui.currentTheme.colors.primary + '33', color: ui.currentTheme.colors.primary }" @click="submitSoftRule">添加软规则</button>
            </template>

            <!-- 设定锁表单 -->
            <template v-if="addType === 'lock'">
              <div class="form-group">
                <label class="form-label">设定内容</label>
                <textarea
                  v-model="newLock.element"
                  class="form-textarea"
                  rows="2"
                  placeholder="如：主角的出生年份为星耀历 1203 年"
                  :style="{
                    background: ui.currentTheme.glass.card,
                    color: ui.currentTheme.colors.text,
                    border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
                  }"
                />
              </div>
              <div class="form-group checkbox-group">
                <label class="checkbox-label">
                  <input type="checkbox" v-model="newLock.mutable" />
                  <span>允许后续变更</span>
                </label>
              </div>
              <button class="form-submit" :style="{ background: ui.currentTheme.colors.primary + '33', color: ui.currentTheme.colors.primary }" @click="submitLock">添加设定锁</button>
            </template>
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
      title="清空世界志"
      message="确定要清空所有世界志数据吗？包括硬规则、软规则、设定锁和世界观文档。此操作不可撤销。"
      confirmText="确认清空"
      cancelText="取消"
      :danger="true"
      @confirm="clearAllWorldData"
      @cancel="showClearConfirm = false"
    />
  </div>
</template>

<style scoped>
.world-panel {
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

/* ── 分区标题 ── */

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding: 0 4px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}

.section-icon { font-size: 15px; }
.section-count { font-size: 12px; font-weight: normal; }
.section-sub {
  font-size: 11px;
  font-weight: normal;
  opacity: 0.6;
  margin-left: 2px;
}

.add-btn {
  padding: 3px 10px;
  border: 1px solid currentColor;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  opacity: 0.7;
  transition: all 0.2s;
}

.add-btn:hover { opacity: 1; }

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

/* ── 通用卡片 ── */

.card {
  padding: 12px;
  border-radius: 10px;
  margin-bottom: 8px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 6px;
}

.card-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cat-badge {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.delete-btn {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.5;
  transition: all 0.2s;
}

.delete-btn:hover { opacity: 1; background: rgba(255, 0, 0, 0.08); }

.card-rule-text {
  font-size: 13px;
  line-height: 1.5;
}

/* ── 硬规则例外 ── */

.card-exceptions {
  margin-top: 6px;
  font-size: 12px;
}

.exception-label {
  font-weight: 500;
  opacity: 0.6;
}

.exception-list {
  margin: 3px 0 0 12px;
  padding: 0;
  list-style: disc;
}

.exception-list li {
  margin-bottom: 2px;
}

/* ── 软规则 ── */

.soft-rule-row {
  display: flex;
  gap: 6px;
  font-size: 12px;
  line-height: 1.5;
}

.soft-rule-truth {
  display: flex;
  gap: 6px;
  font-size: 12px;
  line-height: 1.5;
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}

.soft-label {
  font-weight: 500;
  opacity: 0.6;
  flex-shrink: 0;
}

.soft-value { line-height: 1.5; }
.soft-value.truth { font-weight: 500; }

.soft-prereqs {
  font-size: 11px;
  margin-top: 4px;
}

.soft-actions {
  margin-top: 6px;
}

.soft-action-btn {
  padding: 3px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  transition: all 0.2s;
}

.soft-action-btn:hover { background: rgba(255, 255, 255, 0.04); }

.revealed-badge {
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
}

/* ── 设定锁 ── */

.lock-status-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.lock-icon { font-size: 15px; }
.lock-element { font-weight: 500; }

.lock-badge {
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
}

.lock-meta {
  font-size: 11px;
  margin-top: 4px;
}

/* ── 变更记录 ── */

.lock-changelog {
  margin-top: 6px;
}

.expand-btn {
  padding: 3px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  opacity: 0.7;
  transition: all 0.2s;
}

.expand-btn:hover { opacity: 1; background: rgba(255, 255, 255, 0.04); }

.changelog-list {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.changelog-item {
  padding: 6px 8px 6px 12px;
  font-size: 12px;
}

.change-date {
  font-size: 10px;
  margin-bottom: 2px;
}

.change-detail {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.change-old {
  text-decoration: line-through;
  opacity: 0.7;
}

.change-arrow { opacity: 0.4; }
.change-new { font-weight: 500; }

/* ── 文档编辑器 ── */

.doc-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.doc-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11px;
  flex-shrink: 0;
}

.doc-editor-wrap {
  flex: 1;
  min-height: 0;
  padding: 0;
}

.doc-editor {
  width: 100%;
  height: 100%;
  padding: 12px;
  border: none;
  outline: none;
  resize: none;
  font-size: 13px;
  line-height: 1.8;
  box-sizing: border-box;
}

.doc-editor::placeholder {
  opacity: 0.3;
}

/* ── 空状态 ── */

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px 16px;
  gap: 4px;
}

.empty-icon {
  font-size: 32px;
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

/* ── 弹窗 ── */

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
  width: 440px;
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

/* ── 表单 ── */

.form-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.form-label {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.5;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.form-textarea, .form-input, .form-select {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.2s;
}

.form-textarea:focus, .form-input:focus, .form-select:focus {
  border-color: var(--focus-color, rgba(255, 255, 255, 0.3)) !important;
}

.form-textarea {
  resize: vertical;
  min-height: 40px;
}

.form-select {
  cursor: pointer;
}

.form-select option {
  background: #1a1a2e;
  color: #e0e0e0;
}

.form-submit {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  transition: all 0.2s;
  margin-top: 4px;
}

.form-submit:hover { filter: brightness(1.15); }

.checkbox-group {
  flex-direction: row;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

.checkbox-label input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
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
  margin-bottom: 12px;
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
  margin-bottom: 12px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.5;
}
</style>
