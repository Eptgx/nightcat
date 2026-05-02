/**
 * 五维记忆矩阵 — Pinia Store
 *
 * 在内存中维护五维记忆矩阵，localStorage 持久化
 *（后续第七阶段迁移到 SQLite）
 */

import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { useProjectStore } from "./project";
import type {
  TimelineManager,
  TimelineEvent,
  TimeJump,
  DateCoordinate,
} from "../types/timeline";
import type {
  CausalityGraph,
  CausalityNode,
  CausalityEdge,
} from "../types/causality";
import type {
  CharacterProfile,
  CharacterState,
  CharacterConstitution,
} from "../types/character";
import type {
  ForeshadowingDB,
  ForeshadowingItem,
} from "../types/foreshadowing";
import type { WorldCanon, HardRule, SoftRule, SettingLock } from "../types/world";
import type { CompressionRecord, VolumeCapsule } from "../types/compression";
import type { ChapterElements, ChapterReviewRecord, ChapterOutlineRecord } from "../types/memory";

// ─── 工厂函数 ─────────────────────────────────────────────

function createDefaultTimeline(): TimelineManager {
  return {
    calendar: {
      era: "默认纪元",
      yearStart: 1,
      months: ["一月", "二月", "三月", "四月", "五月", "六月",
               "七月", "八月", "九月", "十月", "十一月", "十二月"],
      daysPerMonth: 30,
    },
    events: [],
    chapterMapping: [],
    timeJumps: [],
  };
}

function createDefaultCausalityGraph(): CausalityGraph {
  return {
    nodes: [],
    edges: [],
    unresolvedEffects: [],
  };
}

function createDefaultForeshadowingDB(): ForeshadowingDB {
  return { foreshadowings: [], activeQueue: [] };
}

function createDefaultWorldCanon(): WorldCanon {
  return {
    hardRules: [],
    softRules: [],
    settingLocks: [],
  };
}

interface PersistedMatrix {
  timeline: TimelineManager;
  causalityGraph: CausalityGraph;
  characters: CharacterProfile[];
  foreshadowing: ForeshadowingDB;
  worldCanon: WorldCanon;
  lastUpdatedChapter: number;
  compressionRecords: CompressionRecord[];
  volumeCapsules: VolumeCapsule[];
  compressedContents: Record<number, string>;
  /** 逐章四要素提取原始结果 */
  chapterExtractions: Record<number, ChapterElements>;
  /** 逐章节评记录 */
  chapterReviews: Record<number, ChapterReviewRecord>;
  /** 逐章大纲记录 */
  chapterOutlines: Record<number, ChapterOutlineRecord>;
  /** 种子数据已注入标记（防止用户清空后再次出现） */
  _seedsInjected?: boolean;
}

function createDefaultMatrix(): PersistedMatrix {
  return {
    timeline: createDefaultTimeline(),
    causalityGraph: createDefaultCausalityGraph(),
    characters: [],
    foreshadowing: createDefaultForeshadowingDB(),
    worldCanon: createDefaultWorldCanon(),
    lastUpdatedChapter: 0,
    compressionRecords: [],
    volumeCapsules: [],
    compressedContents: {},
    chapterExtractions: {},
    chapterReviews: {},
    chapterOutlines: {},
  };
}

/** 伏笔种子数据 */
function injectForeshadowingSeeds(matrix: PersistedMatrix) {
  const seeds: ForeshadowingItem[] = [
    { id: "FS-seed-001", creation: { chapter: 1, originalText: "老人递给少年一枚古铜色的令牌，上面刻着模糊的兽纹。", intent: "这枚令牌将是后来开启密室的钥匙" }, status: "active", network: { relatedForeshadowings: ["FS-seed-003"], relatedCharacters: [], relatedCausalityNodes: [] }, lastMentionedChapter: 3 },
    { id: "FS-seed-002", creation: { chapter: 1, originalText: "城墙上的旗帜在无风的日子里突然猎猎作响。", intent: "暗示灵力波动与某种古老存在的苏醒有关" }, status: "strengthened", recoveryPlan: { plannedVolume: 2, plannedMethod: "主角在第二卷发现遗迹时揭示真相", prerequisites: ["主角到达北境遗迹"] }, network: { relatedForeshadowings: [], relatedCharacters: ["char-001"], relatedCausalityNodes: [] }, lastMentionedChapter: 4 },
    { id: "FS-seed-003", creation: { chapter: 2, originalText: "井水在月圆之夜会散发出微弱的蓝光。", intent: "井水连接地下灵脉，后期将是重要能量源" }, status: "ready", recoveryPlan: { plannedVolume: 3, plannedMethod: "主角在第三卷需要灵脉能量时揭示", prerequisites: ["主角学会灵力感知"] }, network: { relatedForeshadowings: ["FS-seed-001"], relatedCharacters: [], relatedCausalityNodes: [] }, lastMentionedChapter: 5 },
    { id: "FS-seed-004", creation: { chapter: 3, originalText: "藏书阁深处有一本被锁链缠绕的古籍，封面没有书名。", intent: "古籍记载了失传的封印术，将在最终决战中使用" }, status: "recovered", recoveryPlan: { plannedVolume: 4, plannedMethod: "主角在第四卷查阅古籍时发现封印术", prerequisites: ["主角获得长老许可"] }, network: { relatedForeshadowings: [], relatedCharacters: [], relatedCausalityNodes: [] }, lastMentionedChapter: 6 },
    { id: "FS-seed-005", creation: { chapter: 4, originalText: "路边的算命先生看了主角一眼，叹了口气说：'不该来的还是来了。'", intent: "暗示主角的真实身份与天外之灾有关（大纲废弃路线）" }, status: "abandoned", network: { relatedForeshadowings: [], relatedCharacters: [], relatedCausalityNodes: [] }, lastMentionedChapter: 4 },
    { id: "FS-seed-006", creation: { chapter: 5, originalText: "主角在梦中看到一座倒悬的黑色高塔。", intent: "黑色高塔是最终 Boss 的封印地" }, status: "active", network: { relatedForeshadowings: [], relatedCharacters: [], relatedCausalityNodes: [] }, lastMentionedChapter: 5 },
  ];
  for (const item of seeds) {
    matrix.foreshadowing.foreshadowings.push(item);
    if (item.status === "active" || item.status === "strengthened" || item.status === "ready") {
      matrix.foreshadowing.activeQueue.push(item.id);
    }
  }
  matrix._seedsInjected = true;
}

// ─── Store ────────────────────────────────────────────────

export const useMemoryStore = defineStore("memory", () => {
  // ─── 项目 ID（从 project store 同步） ─────────
  let projectId = "default";
  try {
    projectId = useProjectStore().currentProjectId;
  } catch { /* Pinia 尚未初始化 */ }

  function storageKey() {
    return `nightcat-${projectId}-memory-matrix`;
  }

  // ─── 状态（从当前项目的存储 key 加载） ──────────
  const matrix = ref<PersistedMatrix>(loadMatrixForProject(projectId));

  // 自动持久化（写入当前项目隔离的 key）
  watch(matrix, (val) => {
    localStorage.setItem(storageKey(), JSON.stringify(val));
    scheduleFSSync(val);
  }, { deep: true });

  // ─── 文件系统持久化（防抖） ────────────────────
  let fsSyncTimer: ReturnType<typeof setTimeout> | null = null;

  function scheduleFSSync(val: PersistedMatrix) {
    if (fsSyncTimer) clearTimeout(fsSyncTimer);
    fsSyncTimer = setTimeout(() => {
      fsSyncTimer = null;
      syncMatrixToFS(val).catch(() => {});
    }, 3000); // 防抖 3 秒，避免频繁写入
  }

  async function syncMatrixToFS(val: PersistedMatrix) {
    try {
      // 动态导入避免循环依赖
      const { useProjectStore } = await import("./project");
      const projectStore = useProjectStore();
      if (!projectStore.fsReady) {
        await projectStore.initFileSystem();
      }
      if (!projectStore.fsReady) return;

      await projectStore.saveMemoryToFS({
        timeline: val.timeline,
        causalityGraph: val.causalityGraph,
        characters: val.characters,
        foreshadowing: val.foreshadowing,
        worldCanon: val.worldCanon,
        chapterExtractions: val.chapterExtractions,
      });
    } catch {
      // 静默失败，不干扰用户
    }
  }

  /** 加载指定项目的矩阵数据，不存在时返回空默认 */
  function loadMatrixForProject(targetProjectId: string): PersistedMatrix {
    try {
      const raw = localStorage.getItem(`nightcat-${targetProjectId}-memory-matrix`);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedMatrix;
        // 已有种子标记 → 直接使用
        if (parsed._seedsInjected) {
          return { ...createDefaultMatrix(), ...parsed };
        }
        // 旧数据升级：注入种子并标记
        const merged = { ...createDefaultMatrix(), ...parsed };
        if (!merged.causalityGraph.nodes || merged.causalityGraph.nodes.length === 0) {
          merged.causalityGraph = createDefaultCausalityGraph();
        }
        if (merged.foreshadowing.foreshadowings.length === 0) {
          injectForeshadowingSeeds(merged);
        }
        merged._seedsInjected = true;
        return merged;
      }
    } catch { /* ignore */ }
    // 新项目：返回完全空矩阵（无种子数据），仅标记已注入防止旧逻辑误触
    const fresh = createDefaultMatrix();
    fresh._seedsInjected = true;
    return fresh;
  }

  /** 保存当前矩阵到指定项目 */
  function saveProjectData(targetProjectId: string) {
    localStorage.setItem(`nightcat-${targetProjectId}-memory-matrix`, JSON.stringify(matrix.value));
  }

  /** 切换并加载指定项目的矩阵数据 */
  function loadProjectData(targetProjectId: string) {
    projectId = targetProjectId;
    matrix.value = loadMatrixForProject(targetProjectId);
  }

  /** 复位为新项目的完全空状态（无种子数据） */
  function resetToDefault() {
    const fresh = createDefaultMatrix();
    fresh._seedsInjected = true;
    matrix.value = fresh;
  }

  // ─── 计算属性 ────────────────────────────────────────

  const timeline = computed(() => matrix.value.timeline);
  const causalityGraph = computed(() => matrix.value.causalityGraph);
  const characters = computed(() => matrix.value.characters);
  const foreshadowing = computed(() => matrix.value.foreshadowing);
  const worldCanon = computed(() => matrix.value.worldCanon);
  const lastUpdatedChapter = computed(() => matrix.value.lastUpdatedChapter);

  /** 所有角色姓名 → ID 的映射 */
  const characterNameMap = computed(() => {
    const map = new Map<string, string>();
    for (const c of matrix.value.characters) {
      map.set(c.name, c.id);
    }
    return map;
  });

  /** 活跃伏笔列表 */
  const activeForeshadowings = computed(() =>
    matrix.value.foreshadowing.foreshadowings.filter(
      (f) => f.status === "active" || f.status === "strengthened" || f.status === "ready"
    )
  );

  /** 所有角色当前状态摘要 */
  const characterStateSummary = computed(() =>
    matrix.value.characters.map((c) => ({
      id: c.id,
      name: c.name,
      state: c.currentState,
    }))
  );

  // ─── 方法：时间轴 ──────────────────────────────────

  function addTimelineEvent(event: TimelineEvent) {
    const existing = matrix.value.timeline.events.findIndex((e) => e.id === event.id);
    if (existing >= 0) {
      matrix.value.timeline.events[existing] = event;
    } else {
      matrix.value.timeline.events.push(event);
    }
  }

  function addTimeJump(jump: TimeJump) {
    matrix.value.timeline.timeJumps.push(jump);
  }

  function addChapterMapping(chapterNumber: number, date: DateCoordinate) {
    const existing = matrix.value.timeline.chapterMapping.findIndex(
      (m) => m.chapterNumber === chapterNumber
    );
    if (existing >= 0) {
      matrix.value.timeline.chapterMapping[existing] = { chapterNumber, date };
    } else {
      matrix.value.timeline.chapterMapping.push({ chapterNumber, date });
    }
  }

  // ─── 方法：因果图 ──────────────────────────────────

  function addCausalityNode(node: CausalityNode) {
    const existing = matrix.value.causalityGraph.nodes.findIndex((n) => n.id === node.id);
    if (existing >= 0) {
      matrix.value.causalityGraph.nodes[existing] = node;
    } else {
      matrix.value.causalityGraph.nodes.push(node);
    }
  }

  function addCausalityEdge(edge: CausalityEdge) {
    // 避免重复边
    const existing = matrix.value.causalityGraph.edges.findIndex(
      (e) => e.from === edge.from && e.to === edge.to && e.relation === edge.relation
    );
    if (existing >= 0) {
      matrix.value.causalityGraph.edges[existing] = edge;
    } else {
      matrix.value.causalityGraph.edges.push(edge);
    }
  }

  // ─── 方法：角色 ──────────────────────────────────

  function getOrCreateCharacter(name: string, characterId?: string): CharacterProfile {
    const existing = matrix.value.characters.find(
      (c) => c.id === characterId || c.name === name
    );
    if (existing) {
      // 如果找到了但 id 不匹配（通过 name 找到的），更新 id
      if (characterId && existing.id !== characterId) {
        existing.id = characterId;
      }
      return existing;
    }

    const newChar: CharacterProfile = {
      id: characterId ?? `char-${Date.now().toString(36)}`,
      name,
      stateHistory: [],
      relationships: [],
    };
    matrix.value.characters.push(newChar);
    return newChar;
  }

  function updateCharacterState(characterId: string, state: CharacterState, chapter: number, triggerEvent: string, date?: DateCoordinate) {
    const char = matrix.value.characters.find((c) => c.id === characterId);
    if (!char) return;

    // 保存历史快照
    if (char.currentState) {
      char.stateHistory.push({
        chapter,
        date,
        state: { ...char.currentState },
        triggerEvent,
      });
    }

    char.currentState = state;
  }

  function setCharacterConstitution(characterId: string, constitution: CharacterConstitution) {
    const char = matrix.value.characters.find((c) => c.id === characterId);
    if (char) char.constitution = constitution;
  }

  function updateRelationship(characterId: string, targetId: string, targetName: string, relation: string) {
    const char = matrix.value.characters.find((c) => c.id === characterId);
    if (!char) return;

    const existing = char.relationships.findIndex((r) => r.targetId === targetId);
    if (existing >= 0) {
      char.relationships[existing].relation = relation;
    } else {
      char.relationships.push({ targetId, targetName, relation });
    }
  }

  // ─── 方法：伏笔 ──────────────────────────────────

  function addForeshadowingItem(item: ForeshadowingItem) {
    const existing = matrix.value.foreshadowing.foreshadowings.findIndex(
      (f) => f.id === item.id
    );
    if (existing >= 0) {
      matrix.value.foreshadowing.foreshadowings[existing] = item;
    } else {
      matrix.value.foreshadowing.foreshadowings.push(item);
      // 新伏笔默认加入活跃队列
      if (item.status === "active") {
        matrix.value.foreshadowing.activeQueue.push(item.id);
      }
    }
  }

  function updateForeshadowingStatus(id: string, status: ForeshadowingItem["status"]) {
    const item = matrix.value.foreshadowing.foreshadowings.find((f) => f.id === id);
    if (!item) return;
    item.status = status;

    // 更新活跃队列
    if (status === "recovered" || status === "abandoned") {
      matrix.value.foreshadowing.activeQueue =
        matrix.value.foreshadowing.activeQueue.filter((qid) => qid !== id);
    } else if (!matrix.value.foreshadowing.activeQueue.includes(id)) {
      matrix.value.foreshadowing.activeQueue.push(id);
    }
  }

  // ─── 方法：世界观 ──────────────────────────────────

  function addHardRule(rule: HardRule) {
    matrix.value.worldCanon.hardRules.push(rule);
  }

  function addSoftRule(rule: SoftRule) {
    matrix.value.worldCanon.softRules.push(rule);
  }

  function addSettingLock(lock: SettingLock) {
    matrix.value.worldCanon.settingLocks.push(lock);
  }

  // ─── 方法：压缩记录 ────────────────────────────────

  const compressionRecords = computed(() => matrix.value.compressionRecords);
  const volumeCapsules = computed(() => matrix.value.volumeCapsules);

  function addCompressionRecord(record: CompressionRecord) {
    const existing = matrix.value.compressionRecords.findIndex(
      (r) => r.id === record.id
    );
    if (existing >= 0) {
      matrix.value.compressionRecords[existing] = record;
    } else {
      matrix.value.compressionRecords.push(record);
    }
  }

  function removeCompressionRecord(id: string) {
    matrix.value.compressionRecords =
      matrix.value.compressionRecords.filter((r) => r.id !== id);
  }

  function addVolumeCapsule(capsule: VolumeCapsule) {
    const existing = matrix.value.volumeCapsules.findIndex(
      (c) => c.volumeNumber === capsule.volumeNumber
    );
    if (existing >= 0) {
      matrix.value.volumeCapsules[existing] = capsule;
    } else {
      matrix.value.volumeCapsules.push(capsule);
    }
  }

  function removeVolumeCapsule(volumeNumber: number) {
    matrix.value.volumeCapsules =
      matrix.value.volumeCapsules.filter((c) => c.volumeNumber !== volumeNumber);
  }

  /** 存储压缩后的内容 keyed by 章节编号 */
  function setCompressedContent(chapterNumber: number, content: string) {
    matrix.value.compressedContents[chapterNumber] = content;
  }

  /** 读取压缩后的内容 */
  function getCompressedContent(chapterNumber: number): string | null {
    return matrix.value.compressedContents[chapterNumber] ?? null;
  }

  // ─── 方法：逐章提取记录 ────────────────────────────

  const chapterExtractions = computed(() => matrix.value.chapterExtractions);

  function saveChapterExtraction(elements: ChapterElements) {
    matrix.value.chapterExtractions[elements.chapterNumber] = elements;
  }

  function getChapterExtraction(chapterNumber: number): ChapterElements | null {
    return matrix.value.chapterExtractions[chapterNumber] ?? null;
  }

  function removeChapterExtraction(chapterNumber: number) {
    delete matrix.value.chapterExtractions[chapterNumber];
  }

  // ─── 方法：章评记录 ──────────────────────────────

  const chapterReviews = computed(() => matrix.value.chapterReviews);

  function saveChapterReview(record: ChapterReviewRecord) {
    matrix.value.chapterReviews[record.chapterNumber] = record;
  }

  function getChapterReview(chapterNumber: number): ChapterReviewRecord | null {
    return matrix.value.chapterReviews[chapterNumber] ?? null;
  }

  function removeChapterReview(chapterNumber: number) {
    delete matrix.value.chapterReviews[chapterNumber];
  }

  // ─── 方法：大纲记录 ──────────────────────────────

  const chapterOutlines = computed(() => matrix.value.chapterOutlines);

  function saveChapterOutline(record: ChapterOutlineRecord) {
    matrix.value.chapterOutlines[record.chapterNumber] = record;
  }

  function getChapterOutline(chapterNumber: number): ChapterOutlineRecord | null {
    return matrix.value.chapterOutlines[chapterNumber] ?? null;
  }

  function removeChapterOutline(chapterNumber: number) {
    delete matrix.value.chapterOutlines[chapterNumber];
  }

  // ─── 通用 ──────────────────────────────────────────

  function markChapterUpdated(chapterNumber: number) {
    matrix.value.lastUpdatedChapter = Math.max(matrix.value.lastUpdatedChapter, chapterNumber);
  }

  function resetMatrix() {
    matrix.value = createDefaultMatrix();
  }

  function clearTimeline() {
    matrix.value = {
      ...matrix.value,
      timeline: {
        ...matrix.value.timeline,
        events: [],
        chapterMapping: [],
        timeJumps: [],
      },
    };
  }

  return {
    // 状态
    matrix,
    // 计算属性
    timeline,
    causalityGraph,
    characters,
    foreshadowing,
    worldCanon,
    lastUpdatedChapter,
    characterNameMap,
    activeForeshadowings,
    characterStateSummary,
    // 方法
    addTimelineEvent,
    addTimeJump,
    addChapterMapping,
    addCausalityNode,
    addCausalityEdge,
    getOrCreateCharacter,
    updateCharacterState,
    setCharacterConstitution,
    updateRelationship,
    addForeshadowingItem,
    updateForeshadowingStatus,
    addHardRule,
    addSoftRule,
    addSettingLock,
    compressionRecords,
    volumeCapsules,
    addCompressionRecord,
    removeCompressionRecord,
    addVolumeCapsule,
    removeVolumeCapsule,
    setCompressedContent,
    getCompressedContent,
    chapterExtractions,
    saveChapterExtraction,
    getChapterExtraction,
    removeChapterExtraction,
    chapterReviews,
    saveChapterReview,
    getChapterReview,
    removeChapterReview,
    chapterOutlines,
    saveChapterOutline,
    getChapterOutline,
    removeChapterOutline,
    markChapterUpdated,
    resetMatrix,
    clearTimeline,
    // 项目数据隔离
    saveProjectData,
    loadProjectData,
    resetToDefault,
  };
});
