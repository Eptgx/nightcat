import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useProjectStore } from "./project";
import { useLocalFS } from "../api/storage/local-fs";
import { useDatabaseService, type EditorDataPayload } from "../api/storage/database-service";
import {
  saveRecoverySnapshot,
  clearRecoverySnapshot,
} from "../engine/recovery";

export interface Volume {
  id: string;
  number: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  volumeId: string;
  number: number;
  title: string;
  content: string;
  wordCount: number;
  status: "draft" | "editing" | "completed" | "archived";
  createdAt: string;
  updatedAt: string;
}

let chapterCounter = 1;
let volumeCounter = 1;

function generateChapterId(): string {
  chapterCounter++;
  return `ch-${String(chapterCounter).padStart(3, "0")}`;
}

function buildChapter(overrides: Partial<Chapter> = {}): Chapter {
  const now = new Date().toISOString();
  return {
    id: generateChapterId(),
    volumeId: "vol-001",
    number: chapterCounter,
    title: "",
    content: "",
    wordCount: 0,
    status: "draft",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function buildVolume(overrides: Partial<Volume> = {}): Volume {
  volumeCounter++;
  const now = new Date().toISOString();
  return {
    id: `vol-${String(volumeCounter).padStart(3, "0")}`,
    number: volumeCounter,
    title: "",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export interface ChapterVersion {
  id: string;
  chapterId: string;
  content: string;
  wordCount: number;
  label: string;
  createdAt: string;
}

function generateVersionId(): string {
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const VERSIONS_KEY = "nightcat-versions";
const EDITOR_DATA_FILE = "editor-data.json";

function loadVersionsFromStorage(): ChapterVersion[] {
  try {
    const raw = localStorage.getItem(VERSIONS_KEY);
    if (raw) return JSON.parse(raw) as ChapterVersion[];
  } catch {
    /* ignore */
  }
  return [];
}

const MAX_VERSIONS_PER_CHAPTER = 20;
const AUTO_SAVE_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

/** Strip HTML tags to get plain text for counting */
function stripHtml(html: string): string {
  return html
    .replace(/<\/(p|h[1-6]|div|li|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch { /* ignore */ }
  return fallback;
}

function saveToStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* ignore */ }
}

/** Track last auto-save timestamp per chapter to avoid duplicates */
const lastAutoSaveMap = new Map<string, number>();

export const useEditorStore = defineStore("editor", () => {
  // ─── 当前项目 ID（从 project store 同步） ─────
  let projectId = "default";
  try {
    projectId = useProjectStore().currentProjectId;
  } catch { /* Pinia 尚未初始化，延后由 loadProjectData 设置 */ }

  function storageKey(suffix: string) {
    return `nightcat-${projectId}-${suffix}`;
  }

  const volumes = ref<Volume[]>(
    loadFromStorage<Volume[]>(storageKey("volumes"), [
      {
        id: "vol-001",
        number: 1,
        title: "序章：故事的开始",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ])
  );

  const chapters = ref<Chapter[]>(
    loadFromStorage<Chapter[]>(storageKey("chapters"), [
      {
        id: "ch-001",
        volumeId: "vol-001",
        number: 1,
        title: "相遇",
        content: "",
        wordCount: 0,
        status: "editing",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ])
  );

  const currentChapterId = ref(
    loadFromStorage<string>(storageKey("current-chapter"), "ch-001")
  );
  const expandedVolumes = ref<Set<string>>(
    new Set(loadFromStorage<string[]>(storageKey("expanded-volumes"), ["vol-001"]))
  );

  // Version history
  const versions = ref<ChapterVersion[]>(loadVersionsFromStorage());
  const showHistory = ref(false);

  // Restore editorContent from current chapter after loading persisted data
  // 清理不属于任何已存在卷的孤立章节
  const validVolIds = new Set(volumes.value.map((v) => v.id));
  if (chapters.value.some((c) => !validVolIds.has(c.volumeId))) {
    chapters.value = chapters.value.filter((c) => validVolIds.has(c.volumeId));
  }
  // 全局重编号，确保存量数据也使用全局连续编号
  chapters.value.forEach((c, i) => { c.number = i + 1; });
  // 确保 currentChapterId 指向有效章节
  if (!chapters.value.find((c) => c.id === currentChapterId.value)) {
    currentChapterId.value = chapters.value[0]?.id ?? "ch-001";
  }
  // 根据已有数据同步 ID 计数器，防止新创建的 ID 与存量数据冲突
  const maxChNum = chapters.value.reduce((max, c) => {
    const m = c.id.match(/^ch-(\d+)$/);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  chapterCounter = Math.max(chapterCounter, maxChNum);
  const maxVolNum = volumes.value.reduce((max, v) => {
    const m = v.id.match(/^vol-(\d+)$/);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  volumeCounter = Math.max(volumeCounter, maxVolNum);
  const initChapter = chapters.value.find((c) => c.id === currentChapterId.value);
  const editorContent = ref(initChapter?.content ?? "");

  function saveVersionsToStorage() {
    localStorage.setItem(VERSIONS_KEY, JSON.stringify(versions.value));
  }

  /** 数据版本号：递增表示 store 发生过修改，防止异步 init 覆盖用户操作 */
  let dataVersion = 0;

  function persistChapters() {
    dataVersion++;
    saveToStorage(storageKey("chapters"), chapters.value);
    saveToStorage(storageKey("current-chapter"), currentChapterId.value);
    saveToStorage(storageKey("volumes"), volumes.value);
    saveToStorage(storageKey("expanded-volumes"), Array.from(expandedVolumes.value));
    // 显式写入 localStorage 合并键，作为加载时的双层保障
    saveToStorage(`nightcat-editor:${projectId}`, {
      volumes: volumes.value,
      chapters: chapters.value,
      currentChapterId: currentChapterId.value,
      expandedVolumes: Array.from(expandedVolumes.value),
    });
    // SQLite 同步（静默异步，不阻塞 UI）
    syncEditorToDatabase();
  }

  /** 将编辑器数据（卷、章节、当前章节等）写入文件系统 editor-data.json */
  async function persistChaptersToFS(): Promise<void> {
    try {
      const projectStore = useProjectStore();
      if (!projectStore.fsReady) return;
      const fs = useLocalFS();
      await fs.writeTextFile(EDITOR_DATA_FILE, JSON.stringify({
        volumes: volumes.value,
        chapters: chapters.value.map((c) => ({
          id: c.id,
          volumeId: c.volumeId,
          number: c.number,
          title: c.title,
          content: c.content,
          wordCount: c.wordCount,
          status: c.status,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        })),
        currentChapterId: currentChapterId.value,
        expandedVolumes: Array.from(expandedVolumes.value),
      }, null, 2));
    } catch {
      // 文件系统写入失败不阻塞 UI
    }
  }

  // ─── SQLite 数据库持久化 ────────────────────────────

  /** 同步编辑器数据到 SQLite 数据库（静默异步，不阻塞 UI） */
  async function syncEditorToDatabase(targetProjectId?: string): Promise<void> {
    const pid = targetProjectId ?? projectId;
    try {
      const svc = useDatabaseService();
      if (!svc.ready) return;
      await svc.saveEditorData(pid, {
        volumes: volumes.value,
        chapters: chapters.value as unknown[],
        currentChapterId: currentChapterId.value,
        expandedVolumes: Array.from(expandedVolumes.value),
      });
    } catch (err) {
      console.warn("[EditorStore] SQLite 同步失败:", err);
    }
  }

  /** 从持久化层加载编辑器数据
   *
   * 加载策略（按优先级）：
   * 1. 优先从 SQLite 读取合并数据
   * 2. SQLite 无数据时，回退到 localStorage 合并键
   * 3. 如果 localStorage 独立键已有更新的数据（通过 updatedAt 比较），
   *    保留 localStorage 数据，同时将最新数据写回 SQLite 以保持同步
   */
  async function loadEditorFromDatabase(): Promise<void> {
    // 记录当前版本号，如果异步加载过程中 store 已被用户修改则放弃加载
    const versionAtStart = dataVersion;
    let dbData: EditorDataPayload | null = null;

    // 1. 优先从 SQLite 加载
    try {
      const svc = useDatabaseService();
      if (svc.ready) {
        dbData = await svc.loadEditorData(projectId);
      }
    } catch { /* SQLite 不可用，静默降级 */ }

    // 2. SQLite 无数据时，回退到 localStorage 合并键
    if (!dbData) {
      try {
        const raw = localStorage.getItem(`nightcat-editor:${projectId}`);
        if (raw) dbData = JSON.parse(raw) as EditorDataPayload;
      } catch { /* ignore */ }
    }

    if (!dbData) return;

    // 防止异步操作期间用户已修改 store，覆盖用户操作
    if (dataVersion !== versionAtStart) return;

    // 3. 校验 SQLite/merged 键数据的有效性：若返回的数据为空（无卷或无章节），
    //    但 localStorage 独立键中有有效数据，则保留 localStorage 数据，
    //    并将数据写回 SQLite 以修复不一致
    const dbVolumes = (dbData.volumes as Volume[]) || [];
    const dbChapters = (dbData.chapters as Chapter[]) || [];
    if (dbVolumes.length === 0 || dbChapters.length === 0) {
      const localCh = loadFromStorage<Chapter[]>(storageKey("chapters"), []);
      const localVols = loadFromStorage<Volume[]>(storageKey("volumes"), []);
      if (localCh.length > 0 && localVols.length > 0) {
        // localStorage 有数据但 SQLite 是空的 → 保留 localStorage 数据并修复 SQLite
        syncEditorToDatabase().catch(() => {});
        return;
      }
    }

    // 4. 比较时间戳：保留 localStorage 独立键中更新的数据
    //    防止因 SQLite 写入失败/陈旧导致内容被覆盖丢失
    const localChapters = loadFromStorage<Chapter[]>(storageKey("chapters"), []);
    const localVolumes = loadFromStorage<Volume[]>(storageKey("volumes"), []);

    if (localChapters.length > 0 && localVolumes.length > 0) {
      // 计算现有数据的最新时间戳
      const localMaxUpdated = localChapters.reduce((max, c) => {
        const t = new Date(c.updatedAt).getTime();
        return t > max ? t : max;
      }, 0);

      // 计算加载数据的最新时间戳
      const dbChapters = (dbData.chapters as Chapter[]) || [];
      const dbMaxUpdated = dbChapters.reduce((max, c) => {
        const t = new Date(c.updatedAt).getTime();
        return t > max ? t : max;
      }, 0);

      // 如果 localStorage 数据更新（或时间戳相同），保留它并同步写回 SQLite
      // 使用 >= 确保导入恢复的数据不被 SQLite 旧数据覆盖
      if (localMaxUpdated >= dbMaxUpdated) {
        const validVolIds = new Set(volumes.value.map((v) => v.id));
        chapters.value = localChapters.filter((c) => validVolIds.has(c.volumeId));
        volumes.value = localVolumes;
        currentChapterId.value = loadFromStorage<string>(
          storageKey("current-chapter"),
          chapters.value[0]?.id ?? "ch-001"
        );
        editorContent.value =
          chapters.value.find((c) => c.id === currentChapterId.value)?.content ?? "";
        // 将最新数据写回 SQLite 以修复不一致
        syncEditorToDatabase().catch(() => {});
        return;
      }
    }

    // 4. SQLite/merged 键数据更新 → 使用它
    volumes.value = (dbData.volumes as Volume[]) || [];
    chapters.value = (dbData.chapters as Chapter[]) || [];
    currentChapterId.value =
      dbData.currentChapterId || chapters.value[0]?.id || "ch-001";
    expandedVolumes.value = new Set(dbData.expandedVolumes || []);

    const initCh = chapters.value.find((c) => c.id === currentChapterId.value);
    editorContent.value = initCh?.content ?? "";

    // 同步回 localStorage 保持一致性
    saveToStorage(storageKey("volumes"), volumes.value);
    saveToStorage(storageKey("chapters"), chapters.value);
    saveToStorage(storageKey("current-chapter"), currentChapterId.value);
    saveToStorage(
      storageKey("expanded-volumes"),
      Array.from(expandedVolumes.value)
    );
  }

  // 启动时从持久化层加载编辑器数据（覆盖默认值）
  loadEditorFromDatabase();

  /** 保存当前编辑器数据到指定项目 */
  function saveProjectData(targetProjectId: string) {
    saveToStorage(`nightcat-${targetProjectId}-chapters`, chapters.value);
    saveToStorage(`nightcat-${targetProjectId}-volumes`, volumes.value);
    saveToStorage(`nightcat-${targetProjectId}-current-chapter`, currentChapterId.value);
    saveToStorage(`nightcat-${targetProjectId}-versions`, versions.value);
    // 同步到 SQLite
    syncEditorToDatabase(targetProjectId);
  }

  /** 加载指定项目的编辑器数据 */
  function loadProjectData(targetProjectId: string) {
    projectId = targetProjectId;
    const chs = loadFromStorage<Chapter[]>(`nightcat-${targetProjectId}-chapters`, [
      {
        id: "ch-001",
        volumeId: "vol-001",
        number: 1,
        title: "相遇",
        content: "",
        wordCount: 0,
        status: "editing",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    const vols = loadFromStorage<Volume[]>(`nightcat-${targetProjectId}-volumes`, [
      {
        id: "vol-001",
        number: 1,
        title: "序章：故事的开始",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    const curCh = loadFromStorage<string>(
      `nightcat-${targetProjectId}-current-chapter`,
      chs[0]?.id ?? "ch-001"
    );
    const vers = loadFromStorage<ChapterVersion[]>(
      `nightcat-${targetProjectId}-versions`,
      []
    );

    // 清理不属于已存在卷的孤立章节
    const volIds = new Set(vols.map((v) => v.id));
    chapters.value = chs.filter((c) => volIds.has(c.volumeId));
    // 全局重编号
    chapters.value.forEach((c, i) => { c.number = i + 1; });
    // 同步 ID 计数器，防止新创建章节 ID 冲突
    const maxChNum = chapters.value.reduce((max, c) => {
      const m = c.id.match(/^ch-(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    chapterCounter = Math.max(chapterCounter, maxChNum);
    const maxVolNum = volumes.value.reduce((max, v) => {
      const m = v.id.match(/^vol-(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    volumeCounter = Math.max(volumeCounter, maxVolNum);
    volumes.value = vols.sort((a, b) => a.number - b.number);
    currentChapterId.value = curCh;
    versions.value = vers;
    expandedVolumes.value = new Set(
      loadFromStorage<string[]>(storageKey("expanded-volumes"),
        volumes.value.length > 0 ? [volumes.value[0].id] : ["vol-001"]
      )
    );
    editorContent.value = chs.find((c) => c.id === curCh)?.content ?? "";
    showHistory.value = false;
    lastAutoSaveMap.clear();

    // 异步尝试从 SQLite 加载（若 DB 有数据则覆盖 localStorage 数据）
    loadEditorFromDatabase();
  }

  /** 重置为全新项目的默认数据 */
  function resetToDefault() {
    const now = new Date().toISOString();
    const defaultVol = {
      id: "vol-001",
      number: 1,
      title: "序章：故事的开始",
      createdAt: now,
      updatedAt: now,
    };
    const defaultCh = {
      id: "ch-001",
      volumeId: "vol-001",
      number: 1,
      title: "相遇",
      content: "",
      wordCount: 0,
      status: "editing" as const,
      createdAt: now,
      updatedAt: now,
    };
    chapters.value = [defaultCh];
    volumes.value = [defaultVol];
    currentChapterId.value = "ch-001";
    editorContent.value = "";
    versions.value = [];
    expandedVolumes.value = new Set(["vol-001"]);
    showHistory.value = false;
    lastAutoSaveMap.clear();
  }

  function getVersionsByChapter(chapterId: string): ChapterVersion[] {
    return versions.value
      .filter((v) => v.chapterId === chapterId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  function getNextVNumber(chapterId: string): number {
    const chapterVersions = versions.value.filter((v) => v.chapterId === chapterId);
    const vVersions = chapterVersions
      .map((v) => v.label.match(/^V(\d+)$/))
      .filter(Boolean)
      .map((m) => parseInt(m![1], 10));
    return vVersions.length > 0 ? Math.max(...vVersions) + 1 : 1;
  }

  function saveVersion(chapterId: string, label = "手动保存") {
    const chapter = chapters.value.find((c) => c.id === chapterId);
    if (!chapter || !chapter.content.trim()) return;

    const newVersion: ChapterVersion = {
      id: generateVersionId(),
      chapterId,
      content: chapter.content,
      wordCount: chapter.wordCount,
      label,
      createdAt: new Date().toISOString(),
    };

    versions.value.push(newVersion);

    // Enforce max versions per chapter
    const chapterVersions = versions.value.filter((v) => v.chapterId === chapterId);
    if (chapterVersions.length > MAX_VERSIONS_PER_CHAPTER) {
      const toRemove = chapterVersions
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        .slice(0, chapterVersions.length - MAX_VERSIONS_PER_CHAPTER);
      const removeIds = new Set(toRemove.map((v) => v.id));
      versions.value = versions.value.filter((v) => !removeIds.has(v.id));
    }

    saveVersionsToStorage();
  }

  function autoSaveVersion(chapterId: string) {
    const now = Date.now();
    const last = lastAutoSaveMap.get(chapterId) ?? 0;
    if (now - last < AUTO_SAVE_COOLDOWN_MS) return;
    lastAutoSaveMap.set(chapterId, now);
    const nextNum = getNextVNumber(chapterId);
    saveVersion(chapterId, `V${nextNum}`);
  }

  function rollbackToVersion(versionId: string, backup: boolean = true) {
    const version = versions.value.find((v) => v.id === versionId);
    if (!version) return;

    const idx = chapters.value.findIndex((c) => c.id === version.chapterId);
    if (idx < 0) return;

    if (backup) {
      const nextNum = getNextVNumber(version.chapterId);
      saveVersion(version.chapterId, `V${nextNum}`);
    }

    chapters.value[idx] = {
      ...chapters.value[idx],
      content: version.content,
      wordCount: version.wordCount,
      updatedAt: new Date().toISOString(),
    };

    // Update the rolled-to version's timestamp so it appears at top of the list
    version.createdAt = new Date().toISOString();

    // If rolling back the current chapter, update editorContent too
    if (version.chapterId === currentChapterId.value) {
      editorContent.value = version.content;
    }
  }

  function deleteVersion(versionId: string) {
    versions.value = versions.value.filter((v) => v.id !== versionId);
    saveVersionsToStorage();
  }

  function toggleHistory() {
    showHistory.value = !showHistory.value;
  }

  const currentChapter = computed<Chapter | null>({
    get: () => chapters.value.find((c) => c.id === currentChapterId.value) ?? null,
    set: (val: Chapter | null) => {
      if (val) {
        const idx = chapters.value.findIndex((c) => c.id === val.id);
        if (idx >= 0) chapters.value[idx] = val;
      }
    },
  });

  const chaptersByVolume = computed(() => {
    return [...volumes.value]
      .sort((a, b) => a.number - b.number)
      .map((vol) => ({
        ...vol,
        chapters: chapters.value
          .filter((c) => c.volumeId === vol.id)
          .sort((a, b) => a.number - b.number),
      }));
  });

  /** 所有章节按卷顺序平铺排序 */
  const sortedChapters = computed(() => {
    return chaptersByVolume.value.flatMap((v) => v.chapters);
  });

  /** 当前章节在排序列表中的索引 */
  const currentChapterIndex = computed(() =>
    sortedChapters.value.findIndex((c) => c.id === currentChapterId.value)
  );

  /** 上一章，若无则返回 null */
  const prevChapter = computed(() => {
    const idx = currentChapterIndex.value;
    return idx > 0 ? sortedChapters.value[idx - 1] : null;
  });

  /** 下一章，若无则返回 null */
  const nextChapter = computed(() => {
    const idx = currentChapterIndex.value;
    return idx >= 0 && idx < sortedChapters.value.length - 1
      ? sortedChapters.value[idx + 1]
      : null;
  });

  const isSaving = ref(false);
  const lastSaved = ref<string | null>(null);

  // Daily writing tracking
  const dailyGoal = ref(2000);
  const sessionStartTotal = ref(0);
  const sessionStarted = ref(false);

  const allChaptersWordCount = computed(() =>
    chapters.value.reduce((sum, c) => sum + c.wordCount, 0)
  );

  const todayWordCount = computed(() => {
    if (!sessionStarted.value) return 0;
    return Math.max(0, allChaptersWordCount.value - sessionStartTotal.value);
  });

  const todayProgressPercent = computed(() =>
    Math.min(100, Math.round((todayWordCount.value / dailyGoal.value) * 100))
  );

  function initDailyTracking() {
    if (!sessionStarted.value) {
      sessionStartTotal.value = allChaptersWordCount.value;
      sessionStarted.value = true;
    }
  }

  function setDailyGoal(goal: number) {
    dailyGoal.value = Math.max(100, goal);
  }

  function resetDailyTracking() {
    sessionStarted.value = false;
    sessionStartTotal.value = 0;
  }

  function syncCurrentChapterContent() {
    if (currentChapter.value) {
      const idx = chapters.value.findIndex((c) => c.id === currentChapter.value!.id);
      if (idx >= 0) {
        chapters.value[idx] = {
          ...chapters.value[idx],
          content: editorContent.value,
          wordCount: stripHtml(editorContent.value).replace(/\s/g, "").length,
          updatedAt: new Date().toISOString(),
        };
        persistChapters();
      }
    }
  }

  function setCurrentChapter(chapterId: string) {
    // Auto-save version for previous chapter before switching
    if (currentChapterId.value && currentChapterId.value !== chapterId) {
      autoSaveVersion(currentChapterId.value);
    }

    syncCurrentChapterContent();
    currentChapterId.value = chapterId;
    const chapter = chapters.value.find((c) => c.id === chapterId);
    if (chapter) {
      editorContent.value = chapter.content;
      expandedVolumes.value.add(chapter.volumeId);
    }
    persistChapters();
  }

  /**
   * 按章节编号导航到对应章节。
   * 如果提供了 volumeId，仅在该卷内查找；否则按全局查找。
   */
  function navigateToChapter(chapterNumber: number, volumeId?: string) {
    const chapter = volumeId
      ? chapters.value.find((c) => c.number === chapterNumber && c.volumeId === volumeId)
      : chapters.value.find((c) => c.number === chapterNumber);
    if (chapter) {
      setCurrentChapter(chapter.id);
    }
  }

  function createVolume(overrides?: Partial<Volume>): Volume {
    const newVol = buildVolume(overrides);
    volumes.value.push(newVol);
    // 重新编号所有卷，确保序号连续
    volumes.value.forEach((v, i) => { v.number = i + 1; });
    expandedVolumes.value.add(newVol.id);
    persistChapters();
    return newVol;
  }

  function createChapter(volumeId?: string, overrides?: Partial<Chapter>): Chapter {
    syncCurrentChapterContent();
    const targetVolId = volumeId ?? volumes.value[volumes.value.length - 1]?.id ?? "vol-001";
    // 只统计已存在卷内的章节（排除孤立章节数据），实现全局连续编号
    const validVolIds = new Set(volumes.value.map((v) => v.id));
    const globalMaxNum = chapters.value
      .filter((c) => validVolIds.has(c.volumeId))
      .reduce((max, c) => Math.max(max, c.number), 0);
    const newChapter = buildChapter({
      volumeId: targetVolId,
      number: globalMaxNum + 1,
      ...overrides,
    });
    chapters.value.push(newChapter);
    currentChapterId.value = newChapter.id;
    editorContent.value = "";
    expandedVolumes.value.add(targetVolId);
    persistChapters();
    return newChapter;
  }

  function renameChapter(id: string, newTitle: string) {
    const idx = chapters.value.findIndex((c) => c.id === id);
    if (idx >= 0) {
      chapters.value[idx] = {
        ...chapters.value[idx],
        title: newTitle,
        updatedAt: new Date().toISOString(),
      };
      persistChapters();
    }
  }

  function renameVolume(id: string, newTitle: string) {
    const idx = volumes.value.findIndex((v) => v.id === id);
    if (idx >= 0) {
      volumes.value[idx] = {
        ...volumes.value[idx],
        title: newTitle,
        updatedAt: new Date().toISOString(),
      };
      persistChapters();
    }
  }

  function deleteChapter(id: string) {
    const idx = chapters.value.findIndex((c) => c.id === id);
    if (idx < 0) return;

    const wasCurrent = chapters.value[idx].id === currentChapterId.value;
    chapters.value.splice(idx, 1);

    if (chapters.value.length === 0) {
      // 所有章节都被删了 → 创建一个空白章节，序号固定为 1
      const volId = volumes.value[0]?.id ?? "vol-001";
      const fallback = buildChapter({ volumeId: volId, number: 1 });
      chapters.value.push(fallback);
      currentChapterId.value = fallback.id;
      editorContent.value = "";
    } else {
      // 全局重新编号并更新时间戳
      const now = new Date().toISOString();
      chapters.value.forEach((c, i) => {
        c.number = i + 1;
        c.updatedAt = now;
      });
      if (wasCurrent) {
        currentChapterId.value = chapters.value[0].id;
        editorContent.value = chapters.value[0].content ?? "";
      }
    }
    persistChapters();
  }

  function deleteVolume(id: string) {
    const idx = volumes.value.findIndex((v) => v.id === id);
    if (idx < 0) return;

    // 删除该卷下的所有章节
    chapters.value = chapters.value.filter((c) => c.volumeId !== id);

    // 删除卷
    volumes.value.splice(idx, 1);
    // 重新编号卷（连续编号）
    volumes.value.forEach((v, i) => { v.number = i + 1; });

    // 如果所有卷都被删了，创建一个空卷
    if (volumes.value.length === 0) {
      const fallbackV = buildVolume();
      fallbackV.number = 1;
      volumes.value.push(fallbackV);
    }

    // 重新编号并更新剩余章节时间戳
    const now = new Date().toISOString();
    chapters.value.forEach((c, i) => {
      c.number = i + 1;
      c.updatedAt = now;
    });

    // 处理当前章节被删的情况
    if (!chapters.value.find((c) => c.id === currentChapterId.value)) {
      if (chapters.value.length > 0) {
        currentChapterId.value = chapters.value[0].id;
        editorContent.value = chapters.value[0].content ?? "";
      } else {
        // 没有章节了，创建一个空白章节
        const fallbackCh = buildChapter({
          volumeId: volumes.value[0]?.id ?? "vol-001",
          number: 1,
        });
        chapters.value.push(fallbackCh);
        currentChapterId.value = fallbackCh.id;
        editorContent.value = "";
      }
    }

    persistChapters();
  }

  function reorderChapters(newOrder: Chapter[]) {
    // 全局连续编号
    chapters.value = newOrder.map((c, i) => ({ ...c, number: i + 1 }));
    persistChapters();
  }

  function toggleVolumeExpansion(volId: string) {
    if (expandedVolumes.value.has(volId)) {
      expandedVolumes.value.delete(volId);
    } else {
      expandedVolumes.value.add(volId);
    }
  }

  function updateContent(content: string) {
    initDailyTracking();
    editorContent.value = content;
    if (currentChapter.value) {
      const idx = chapters.value.findIndex((c) => c.id === currentChapter.value!.id);
      if (idx >= 0) {
        chapters.value[idx] = {
          ...chapters.value[idx],
          content,
          wordCount: stripHtml(content).replace(/\s/g, "").length,
          updatedAt: new Date().toISOString(),
        };
        persistChapters();
      }
    }
  }

  function saveChapter() {
    syncCurrentChapterContent();
    isSaving.value = true;

    // 成功保存后清除崩溃恢复快照
    clearRecoverySnapshot();

    setTimeout(() => {
      isSaving.value = false;
      lastSaved.value = new Date().toISOString();
    }, 300);
  }

  /** 将当前章节保存到本地文件系统（Tauri 模式）或 localStorage（浏览器模式） */
  async function saveChapterToFS(): Promise<boolean> {
    const ch = currentChapter.value;
    if (!ch || !ch.content.trim()) return false;

    try {
      const projectStore = useProjectStore();
      if (!projectStore.fsReady) {
        await projectStore.initFileSystem();
        if (!projectStore.fsReady) return false;
      }

      const ok = await projectStore.syncChapterToFS(
        ch.volumeId,
        ch.id,
        ch.content
      );
      if (ok) {
        clearRecoverySnapshot();
      }
      return ok;
    } catch {
      return false;
    }
  }

  /** 立即将全部编辑器数据同步到文件系统（用于切换存储路径后的首次迁移） */
  async function flushToFS(): Promise<void> {
    await persistChaptersToFS();
  }

  /** 保存恢复快照（由外层防抖后调用） */
  function saveRecoveryCheckpoint() {
    const ch = currentChapter.value;
    if (!ch) return;
    saveRecoverySnapshot({
      content: ch.content,
      chapterId: ch.id,
      chapterNumber: ch.number,
      chapterTitle: ch.title,
      volumeId: ch.volumeId,
      wordCount: ch.wordCount,
      savedAt: new Date().toISOString(),
    });
  }

  return {
    currentChapter,
    currentChapterId,
    volumes,
    chapters,
    chaptersByVolume,
    expandedVolumes,
    editorContent,
    isSaving,
    lastSaved,
    dailyGoal,
    todayWordCount,
    todayProgressPercent,
    allChaptersWordCount,
    sortedChapters,
    currentChapterIndex,
    prevChapter,
    nextChapter,
    setCurrentChapter,
    navigateToChapter,
    createVolume,
    createChapter,
    renameChapter,
    renameVolume,
    deleteChapter,
    deleteVolume,
    reorderChapters,
    toggleVolumeExpansion,
    updateContent,
    saveChapter,
    saveChapterToFS,
    flushToFS,
    saveRecoveryCheckpoint,
    setDailyGoal,
    resetDailyTracking,
    // Version history
    versions,
    showHistory,
    getVersionsByChapter,
    getNextVNumber,
    saveVersion,
    autoSaveVersion,
    rollbackToVersion,
    deleteVersion,
    toggleHistory,
    saveProjectData,
    loadProjectData,
    resetToDefault,
  };
});
