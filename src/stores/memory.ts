/**
 * 五维记忆矩阵 — Pinia Store
 *
 * 在内存中维护五维记忆矩阵，localStorage 持久化
 *（后续第七阶段迁移到 SQLite）
 */

import { defineStore } from "pinia";
import { ref, computed, watch, nextTick } from "vue";
import { useProjectStore } from "./project";
import { useDatabaseService } from "../api/storage/database-service";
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
import type {
  CompressionRecord,
  VolumeCapsule,
  BatchCompressedMemory,
  VolumeCompressedMemory,
  MemoryCompressionConfig,
  CompressionProgress,
} from "../types/compression";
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
  /** 阶梯式压缩记忆 */
  compressedBatches: Record<string, BatchCompressedMemory>;
  compressedVolumes: Record<string, VolumeCompressedMemory>;
  compressionConfig: MemoryCompressionConfig;
  compressionProgress: CompressionProgress;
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
    compressedBatches: {},
    compressedVolumes: {},
    compressionConfig: { mode: "auto", autoCompressOnExtract: true, batchSize: 10 },
    compressionProgress: { active: false, type: "batch", id: "", label: "", percent: 0, step: "", currentStep: 0, totalSteps: 6, stepList: [], error: undefined },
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

  /** 异步加载序列号，防止竞态条件 */
  let _loadSeq = 0;

  // 延迟重试：Pinia 尚未就绪时用 "default"，等就绪后修正
  nextTick(() => {
    try {
      const pid = useProjectStore().currentProjectId;
      if (pid !== projectId) {
        projectId = pid;
        matrix.value = loadMatrixForProject(projectId);
      }
    } catch { /* 静默 */ }
  });

  function storageKey() {
    return `nightcat-${projectId}-memory-matrix`;
  }

  // ─── 状态（从当前项目的存储 key 加载） ──────────
  const matrix = ref<PersistedMatrix>(loadMatrixForProject(projectId));

  // 自动持久化（写入当前项目隔离的 key）
  watch(matrix, (val) => {
    localStorage.setItem(storageKey(), JSON.stringify(val));
    syncMatrixToDatabase(val, projectId);
    useProjectStore().saveMemoryToFS(val).catch(() => {});
  }, { deep: true });

  // ─── SQLite 数据库持久化 ────────────────────────────

  /** 同步记忆矩阵到 SQLite 数据库 */
  async function syncMatrixToDatabase(val: PersistedMatrix, targetProjectId?: string) {
    try {
      const svc = useDatabaseService();
      if (!svc.ready) return;
      await svc.saveMemoryMatrix(targetProjectId ?? projectId, val);
    } catch {
      // 静默
    }
  }

  /** 从 SQLite 加载记忆矩阵并覆盖内存 + localStorage */
  async function loadMatrixFromDatabase() {
    const seq = ++_loadSeq;
    try {
      const svc = useDatabaseService();
      if (!svc.ready) {
        await svc.initialize();
        if (!svc.ready) return;
      }
      // 丢弃过期的异步结果（快速切书时防竞态）
      if (seq !== _loadSeq) return;

      const dbData = await svc.loadMemoryMatrix<PersistedMatrix>(projectId);
      if (!dbData || !dbData.timeline) return;

      // 如果 localStorage 已有该项目的矩阵数据，优先保留（兼容导入恢复场景）
      // 避免 SQLite 中的旧数据覆盖刚刚导入的正确数据
      try {
        const localRaw = localStorage.getItem(storageKey());
        if (localRaw) {
          const localData = JSON.parse(localRaw) as PersistedMatrix;
          if (localData.lastUpdatedChapter >= dbData.lastUpdatedChapter) {
            // 保留 localStorage 数据并同步写回 SQLite
            syncMatrixToDatabase(matrix.value as PersistedMatrix, projectId).catch(() => {});
            return;
          }
        }
      } catch {}

      if (seq !== _loadSeq) return;
      matrix.value = dbData;
      // 同步回 localStorage
      localStorage.setItem(storageKey(), JSON.stringify(dbData));
    } catch {
      // 静默
    }
  }

  // 启动时尝试从 SQLite 加载（Tauri 模式）
  (async () => {
    try {
      const svc = useDatabaseService();
      if (svc.ready) {
        await loadMatrixFromDatabase();
      }
    } catch {
      // 静默
    }
  })();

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
    // 同步到 SQLite
    syncMatrixToDatabase(matrix.value as PersistedMatrix, targetProjectId);
    // 同步到文件系统 memory/ 目录
    useProjectStore().saveMemoryToFS(matrix.value).catch(() => {});
  }

  /** 切换并加载指定项目的矩阵数据 */
  function loadProjectData(targetProjectId: string) {
    projectId = targetProjectId;
    matrix.value = loadMatrixForProject(targetProjectId);
    // 异步尝试从 SQLite 加载
    loadMatrixFromDatabase();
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

  function updateForeshadowingPlan(id: string, plan: ForeshadowingItem["recoveryPlan"]) {
    const item = matrix.value.foreshadowing.foreshadowings.find((f) => f.id === id);
    if (!item) return;
    item.recoveryPlan = plan;
  }

  function updateForeshadowingNetwork(id: string, network: ForeshadowingItem["network"]) {
    const item = matrix.value.foreshadowing.foreshadowings.find((f) => f.id === id);
    if (!item) return;
    item.network = network;
  }

  /** 按意图文本模糊匹配活跃伏笔（用于 AI 跨章 recover/strengthen 回退） */
  function findActiveForeshadowingByIntent(intent: string): ForeshadowingItem | undefined {
    if (!intent) return undefined;
    const kw = intent.replace(/[，。！？、；：""''（）【】《》\s]/g, "").toLowerCase();
    return matrix.value.foreshadowing.foreshadowings.find(
      (f) =>
        (f.status === "active" || f.status === "strengthened" || f.status === "ready") &&
        f.creation.intent.replace(/[，。！？、；：""''（）【】《》\s]/g, "").toLowerCase().includes(kw)
    );
  }

  /** 检查是否有到期伏笔，返回提醒文本（无则为空） */
  function checkOverdueForeshadowings(currentChapter: number): string {
    const overdue = matrix.value.foreshadowing.foreshadowings.filter((f) => {
      if (f.status === "recovered" || f.status === "abandoned") return false;
      if (f.recoveryPlan?.plannedChapter && f.recoveryPlan.plannedChapter <= currentChapter) return true;
      if (f.recoveryPlan?.plannedVolume && f.recoveryPlan.plannedVolume * 20 <= currentChapter) return true;
      return false;
    });
    if (overdue.length === 0) return "";
    return overdue
      .map((f) => {
        const deadline = f.recoveryPlan?.plannedChapter
          ? `第${f.recoveryPlan.plannedChapter}章`
          : `第${f.recoveryPlan?.plannedVolume}卷`;
        return `📢 伏笔「${f.creation.intent || f.id}」计划在${deadline}回收，当前已到第${currentChapter}章，请及时处理。`;
      })
      .join("\n");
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

  // ─── 方法：阶梯式压缩记忆 ─────────────────────────

  const compressedBatches = computed(() => matrix.value.compressedBatches);
  const compressedVolumes = computed(() => matrix.value.compressedVolumes);
  const compressionConfig = computed(() => matrix.value.compressionConfig);
  const compressionProgress = computed(() => matrix.value.compressionProgress);

  /** 获取所有 batch 列表（按 ID 排序） */
  const compressedBatchList = computed(() =>
    Object.values(matrix.value.compressedBatches).sort((a, b) =>
      a.batchId.localeCompare(b.batchId)
    )
  );

  /** 获取所有卷级压缩列表（按卷号排序） */
  const compressedVolumeList = computed(() =>
    Object.values(matrix.value.compressedVolumes).sort((a, b) =>
      a.volumeNumber - b.volumeNumber
    )
  );

  function setBatchCompressedMemory(batch: BatchCompressedMemory) {
    matrix.value.compressedBatches[batch.batchId] = batch;
  }

  function getBatchCompressedMemory(batchId: string): BatchCompressedMemory | undefined {
    return matrix.value.compressedBatches[batchId];
  }

  function removeBatchCompressedMemory(batchId: string) {
    delete matrix.value.compressedBatches[batchId];
  }

  function setVolumeCompressedMemory(volume: VolumeCompressedMemory) {
    matrix.value.compressedVolumes[volume.volumeId] = volume;
  }

  function getVolumeCompressedMemory(volumeId: string): VolumeCompressedMemory | undefined {
    return matrix.value.compressedVolumes[volumeId];
  }

  function removeVolumeCompressedMemory(volumeId: string) {
    delete matrix.value.compressedVolumes[volumeId];
  }

  function updateCompressionConfig(config: Partial<MemoryCompressionConfig>) {
    Object.assign(matrix.value.compressionConfig, config);
  }

  function updateCompressionProgress(progress: Partial<CompressionProgress>) {
    Object.assign(matrix.value.compressionProgress, progress);
  }

  function resetCompressionProgress() {
    matrix.value.compressionProgress = {
      active: false, type: "batch", id: "", label: "", percent: 0, step: "",
      currentStep: 0, totalSteps: 6, stepList: [],
    };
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
    updateForeshadowingPlan,
    updateForeshadowingNetwork,
    findActiveForeshadowingByIntent,
    checkOverdueForeshadowings,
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
    // 压缩记忆
    compressedBatches,
    compressedVolumes,
    compressedBatchList,
    compressedVolumeList,
    compressionConfig,
    compressionProgress,
    setBatchCompressedMemory,
    getBatchCompressedMemory,
    removeBatchCompressedMemory,
    setVolumeCompressedMemory,
    getVolumeCompressedMemory,
    removeVolumeCompressedMemory,
    updateCompressionConfig,
    updateCompressionProgress,
    resetCompressionProgress,
    // 项目数据隔离
    saveProjectData,
    loadProjectData,
    resetToDefault,
  };
});
