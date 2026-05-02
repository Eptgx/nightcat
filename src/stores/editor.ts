import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useProjectStore } from "./project";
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

  const volumes = ref<Volume[]>([
    {
      id: "vol-001",
      number: 1,
      title: "序章：故事的开始",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ]);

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
  const expandedVolumes = ref<Set<string>>(new Set(["vol-001"]));

  // Version history
  const versions = ref<ChapterVersion[]>(loadVersionsFromStorage());
  const showHistory = ref(false);

  // Restore editorContent from current chapter after loading persisted data
  const initChapter = chapters.value.find((c) => c.id === currentChapterId.value);
  const editorContent = ref(initChapter?.content ?? "");

  function saveVersionsToStorage() {
    localStorage.setItem(VERSIONS_KEY, JSON.stringify(versions.value));
  }

  function persistChapters() {
    saveToStorage(storageKey("chapters"), chapters.value);
    saveToStorage(storageKey("current-chapter"), currentChapterId.value);
    saveToStorage(storageKey("volumes"), volumes.value);
  }

  /** 保存当前编辑器数据到指定项目 */
  function saveProjectData(targetProjectId: string) {
    saveToStorage(`nightcat-${targetProjectId}-chapters`, chapters.value);
    saveToStorage(`nightcat-${targetProjectId}-volumes`, volumes.value);
    saveToStorage(`nightcat-${targetProjectId}-current-chapter`, currentChapterId.value);
    saveToStorage(`nightcat-${targetProjectId}-versions`, versions.value);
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

    chapters.value = chs;
    volumes.value = vols;
    currentChapterId.value = curCh;
    versions.value = vers;
    expandedVolumes.value = new Set(vols.length > 0 ? [vols[0].id] : ["vol-001"]);
    editorContent.value = chs.find((c) => c.id === curCh)?.content ?? "";
    showHistory.value = false;
    lastAutoSaveMap.clear();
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
    return volumes.value.map((vol) => ({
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
   * 如果找到匹配的章节，自动切换到该章节。
   */
  function navigateToChapter(chapterNumber: number) {
    const chapter = chapters.value.find((c) => c.number === chapterNumber);
    if (chapter) {
      setCurrentChapter(chapter.id);
    }
  }

  function createVolume(overrides?: Partial<Volume>): Volume {
    const newVol = buildVolume(overrides);
    volumes.value.push(newVol);
    expandedVolumes.value.add(newVol.id);
    return newVol;
  }

  function createChapter(volumeId?: string, overrides?: Partial<Chapter>): Chapter {
    syncCurrentChapterContent();
    const targetVolId = volumeId ?? volumes.value[volumes.value.length - 1]?.id ?? "vol-001";
    const volChapters = chapters.value.filter((c) => c.volumeId === targetVolId);
    const newChapter = buildChapter({
      volumeId: targetVolId,
      number: volChapters.length + 1,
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
    }
  }

  function deleteChapter(id: string) {
    const idx = chapters.value.findIndex((c) => c.id === id);
    if (idx >= 0) {
      const wasCurrent = chapters.value[idx].id === currentChapterId.value;
      const volId = chapters.value[idx].volumeId;
      chapters.value.splice(idx, 1);
      // renumber chapters in the same volume
      const volChapters = chapters.value.filter((c) => c.volumeId === volId);
      volChapters.forEach((c, i) => {
        const cidx = chapters.value.findIndex((ch) => ch.id === c.id);
        if (cidx >= 0) chapters.value[cidx].number = i + 1;
      });
      if (wasCurrent && chapters.value.length > 0) {
        currentChapterId.value = chapters.value[0].id;
        editorContent.value = currentChapter.value?.content ?? "";
      } else if (chapters.value.length === 0) {
        const fallback = buildChapter();
        chapters.value.push(fallback);
        currentChapterId.value = fallback.id;
        editorContent.value = "";
      }
      persistChapters();
    }
  }

  function deleteVolume(id: string) {
    const volChapters = chapters.value.filter((c) => c.volumeId === id);
    if (volChapters.length > 0) {
      // move chapters to first remaining volume
      const targetVol = volumes.value.find((v) => v.id !== id);
      if (targetVol) {
        volChapters.forEach((c) => {
          const idx = chapters.value.findIndex((ch) => ch.id === c.id);
          if (idx >= 0) chapters.value[idx].volumeId = targetVol.id;
        });
      }
    }
    const idx = volumes.value.findIndex((v) => v.id === id);
    if (idx >= 0) {
      volumes.value.splice(idx, 1);
      // renumber volumes
      volumes.value.forEach((v, i) => (v.number = i + 1));
    }
    if (volumes.value.length === 0) {
      const fallback = buildVolume();
      volumes.value.push(fallback);
    }
    persistChapters();
  }

  function reorderChapters(newOrder: Chapter[]) {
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

    // 同步保存到本地文件系统（静默失败，不阻塞 UI）
    saveChapterToFS().catch(() => {});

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
