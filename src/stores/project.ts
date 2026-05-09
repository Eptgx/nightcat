import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useLocalFS } from "../api/storage/local-fs";
import { useDatabaseService } from "../api/storage/database-service";
import type { ProjectConfig, VolumeMeta } from "../types/novel";

// useEditorStore 在方法内按需引入，避免初始化循环依赖

export interface NovelProject {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  wordCountTarget: number;
  currentWordCount: number;
  currentVolume: number;
  currentChapter: number;
  createdAt: string;
  updatedAt: string;
}

function createDefaultProject(overrides?: Partial<NovelProject>): NovelProject {
  const now = new Date().toISOString();
  return {
    id: "novel-" + Date.now().toString(36),
    title: "未命名小说",
    subtitle: "",
    wordCountTarget: 3000000,
    currentWordCount: 0,
    currentVolume: 1,
    currentChapter: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export const useProjectStore = defineStore("project", () => {
  const projects = ref<NovelProject[]>([
    createDefaultProject({ id: "novel-001", title: "未命名小说" }),
  ]);

  const currentProjectId = ref("novel-001");

  /** initFileSystem 防重入锁 */
  let initLock: Promise<void> | null = null;

  const project = computed<NovelProject>({
    get: () =>
      projects.value.find((p) => p.id === currentProjectId.value) ??
      projects.value[0] ??
      createDefaultProject(),
    set: (val: NovelProject) => {
      const idx = projects.value.findIndex((p) => p.id === val.id);
      if (idx >= 0) {
        projects.value[idx] = val;
      }
    },
  });

  const recentProjects = computed(() =>
    [...projects.value]
      .filter((p) => p.id !== currentProjectId.value)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  );

  // ─── 文件系统集成 ─────────────────────────────

  const fsReady = ref(false);
  const projectDir = ref("");

  // 应用启动时自动初始化文件系统（加载已保存的项目配置）
  initFileSystem().catch(err =>
    console.error("[ProjectStore] 启动初始化失败:", err)
  );

  /**
   * 从 Tauri 应用数据目录读取持久化的路径配置。
   * 此文件存储在 appDataDir/.nightcat-settings.json，跨安装持续存在。
   */
  async function readPersistedSettings(): Promise<string> {
    if (!useLocalFS().isTauri) return "";
    try {
      const { appDataDir, join } = await import("@tauri-apps/api/path");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const settingsPath = await join(await appDataDir(), ".nightcat-settings.json");
      const content = await readTextFile(settingsPath, { baseDir: undefined });
      const data = JSON.parse(content);
      return data.projectDataPath || "";
    } catch (err) {
      console.warn("[ProjectStore] readPersistedSettings 失败:", err);
      return "";
    }
  }

  /**
   * 将路径配置持久化到文件系统（appDataDir/.nightcat-settings.json），
   * 确保重装应用后路径设置不丢失。
   */
  async function persistSettings(path: string): Promise<void> {
    if (!useLocalFS().isTauri) return;
    try {
      const { appDataDir, join } = await import("@tauri-apps/api/path");
      const { writeTextFile, mkdir } = await import("@tauri-apps/plugin-fs");
      const baseDir = await appDataDir();
      const settingsPath = await join(baseDir, ".nightcat-settings.json");
      try { await mkdir(baseDir, { recursive: true, baseDir: undefined }); } catch {}
      await writeTextFile(settingsPath, JSON.stringify({ projectDataPath: path }, null, 2), { baseDir: undefined });
    } catch { /* 路径配置持久化失败，不影响应用正常运行 */ }
  }

  // ─── SQLite 项目数据同步 ─────────────────────────

  const PROJECT_DB_KEY = "nightcat-projects";

  /** 同步项目元数据到 SQLite + localStorage */
  async function syncProjectToDB(): Promise<void> {
    try {
      const data = {
        projects: projects.value,
        currentProjectId: currentProjectId.value,
      };
      try { localStorage.setItem(PROJECT_DB_KEY, JSON.stringify(data)); } catch {}
      const svc = useDatabaseService();
      if (svc.ready) {
        await svc.setJSON(PROJECT_DB_KEY, data);
      }
    } catch (err) {
      console.warn("[ProjectStore] SQLite 同步失败:", err);
    }
  }

  /** 从 SQLite 加载项目元数据，覆盖内存状态 */
  async function loadProjectFromDB(): Promise<void> {
    try {
      const svc = useDatabaseService();
      if (!svc.ready) return;
      const dbData = await svc.getJSON<{ projects: NovelProject[]; currentProjectId: string }>(PROJECT_DB_KEY);
      if (!dbData || !dbData.projects || dbData.projects.length === 0) return;
      projects.value = dbData.projects;
      currentProjectId.value = dbData.currentProjectId || projects.value[0].id;
    } catch { /* ignore */ }
  }

  // 启动时从 localStorage/SQLite 加载项目元数据
  //（放在函数声明之后执行，确保 PROJECT_DB_KEY 已定义）
  (async () => {
    try {
      const svc = useDatabaseService();
      if (svc.ready) {
        // 优先从 localStorage 加载备份
        try {
          const raw = localStorage.getItem(PROJECT_DB_KEY);
          if (raw) {
            const data = JSON.parse(raw);
            if (data.projects && data.projects.length > 0) {
              projects.value = data.projects;
              currentProjectId.value = data.currentProjectId || projects.value[0].id;
              return;
            }
          }
        } catch { /* ignore */ }
        // localStorage 无数据时从 SQLite 加载
        await loadProjectFromDB();
      }
    } catch { /* ignore */ }
  })();

  /** 初始化文件系统（自动使用用户配置的项目数据路径） */
  async function initFileSystem(dir?: string) {
    // 防重入：正在执行中时等待完成，然后重新执行
    if (initLock) {
      await initLock;
      return initFileSystem(dir);
    }

    initLock = (async () => {
      const fs = useLocalFS();

      // 路径优先级：传入参数 > 文件系统持久化配置 > localStorage > appDataDir 默认
      let targetDir = dir;
      if (!targetDir) {
        try { targetDir = localStorage.getItem("nightcat-project-data-path") || ""; } catch {}
      }
      if (!targetDir && fs.isTauri) {
        targetDir = await readPersistedSettings();
      }
      if (!targetDir && fs.isTauri) {
        try {
          const { appDataDir } = await import("@tauri-apps/api/path");
          targetDir = await appDataDir();
        } catch (err) {
          console.warn("[ProjectStore] appDataDir 获取失败:", err);
        }
      }

      if (targetDir) {
        projectDir.value = targetDir;
        fs.setBasePath(targetDir);
        // 同步到两处持久化存储，确保一致性
        try { localStorage.setItem("nightcat-project-data-path", targetDir); } catch {}
        await persistSettings(targetDir);
        // 同步到 dataManager store 的 projectDataPath，确保 UI 显示正确
        import("./dataManager").then(({ useDataManager }) => {
          useDataManager().projectDataPath = targetDir;
        }).catch(() => {});
      }

      try {
        const exists = await fs.configExists();
        if (!exists) {
          // 新建项目目录结构
          await fs.createProjectStructure();
          // 写入初始配置文件
          const config = buildConfig();
          await fs.writeConfig(JSON.stringify(config, null, 2));
        } else {
          // 配置文件已存在 → 加载配置并同步到内存 store
          const loaded = await loadConfig();
          if (loaded) {
            const idx = projects.value.findIndex((p) => p.id === loaded.project.id);
            if (idx >= 0) {
              projects.value[idx] = { ...loaded.project };
            } else {
              projects.value.unshift(loaded.project);
              currentProjectId.value = loaded.project.id;
            }
          }
          // 确保目录结构存在（可能之前只创建了配置文件，未创建子目录）
          await fs.createProjectStructure();
        }
        fsReady.value = true;
      } catch (err) {
        console.error("[ProjectFS] 初始化失败:", err);
        fsReady.value = false;
      }
    })();

    try {
      return await initLock;
    } finally {
      initLock = null;
    }
  }

  /** 构建 ProjectConfig 对象 */
  function buildConfig(): ProjectConfig {
    return {
      project: project.value,
      volumes: [],
      editor: {
        fontSize: 16,
        themeId: "dark",
        autoSave: true,
        autoSaveInterval: 30,
      },
      version: "0.1.0",
    };
  }

  /** 读取项目配置文件 */
  async function loadConfig(): Promise<ProjectConfig | null> {
    const fs = useLocalFS();
    try {
      const raw = await fs.readConfig();
      return JSON.parse(raw) as ProjectConfig;
    } catch {
      return null;
    }
  }

  /** 保存项目配置到 novel.config.json */
  async function saveConfig() {
    const fs = useLocalFS();
    try {
      // 若文件系统尚未就绪，自动初始化
      if (!fsReady.value) {
        const savedDir = localStorage.getItem("nightcat-project-data-path") || "";
        await initFileSystem(savedDir);
        if (!fsReady.value) return;
      }
      const config = buildConfig();
      await fs.writeConfig(JSON.stringify(config, null, 2));
      // 同步到 SQLite
      syncProjectToDB();
    } catch (err) {
      console.error("[ProjectFS] 保存配置失败:", err);
    }
  }

  /** 同步章节内容到文件系统 */
  async function syncChapterToFS(
    volId: string,
    chId: string,
    markdown: string
  ): Promise<boolean> {
    const fs = useLocalFS();
    try {
      await fs.createVolumeDir(volId);
      await fs.writeChapter(volId, chId, markdown);
      return true;
    } catch (err) {
      console.error(`[ProjectFS] 写入章节 ${chId} 失败:`, err);
      return false;
    }
  }

  /** 从文件系统读取章节内容 */
  async function loadChapterFromFS(
    volId: string,
    chId: string
  ): Promise<string | null> {
    const fs = useLocalFS();
    try {
      return await fs.readChapter(volId, chId);
    } catch {
      return null;
    }
  }

  /** 创建卷目录 */
  async function createVolumeDir(volId: string): Promise<boolean> {
    const fs = useLocalFS();
    try {
      await fs.createVolumeDir(volId);
      return true;
    } catch (err) {
      console.error(`[ProjectFS] 创建卷目录 ${volId} 失败:`, err);
      return false;
    }
  }

  /** 同步卷元数据到 volume-meta.json */
  async function syncVolumeMeta(volId: string, meta: VolumeMeta): Promise<boolean> {
    const fs = useLocalFS();
    try {
      await fs.writeVolumeMeta(volId, JSON.stringify(meta, null, 2));
      return true;
    } catch (err) {
      console.error(`[ProjectFS] 写入卷元数据 ${volId} 失败:`, err);
      return false;
    }
  }

  /** 从文件系统加载卷元数据 */
  async function loadVolumeMeta(volId: string): Promise<VolumeMeta | null> {
    const fs = useLocalFS();
    try {
      const raw = await fs.readVolumeMeta(volId);
      return raw ? (JSON.parse(raw) as VolumeMeta) : null;
    } catch {
      return null;
    }
  }

  /** 将完整项目保存到文件系统 */
  async function saveProjectToFS(
    chapters: { volId: string; chId: string; content: string }[],
    volumes: { id: string; number: number; title: string }[]
  ): Promise<{ success: boolean; errors: string[] }> {
    const errors: string[] = [];

    // 1. 确保目录结构存在
    if (!fsReady.value) {
      await initFileSystem();
      if (!fsReady.value) {
        return { success: false, errors: ["文件系统未就绪"] };
      }
    }

    // 2. 保存项目配置
    await saveConfig();

    // 3. 创建卷目录并写入数据
    for (const vol of volumes) {
      const ok = await createVolumeDir(vol.id);
      if (!ok) {
        errors.push(`创建卷目录 ${vol.id} 失败`);
        continue;
      }

      await syncVolumeMeta(vol.id, {
        id: vol.id,
        number: vol.number,
        title: vol.title,
        chapterCount: chapters.filter((c) => c.volId === vol.id).length,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    // 4. 写入所有章节
    for (const ch of chapters) {
      const ok = await syncChapterToFS(ch.volId, ch.chId, ch.content);
      if (!ok) {
        errors.push(`写入章节 ${ch.chId} 失败`);
      }
    }

    return { success: errors.length === 0, errors };
  }

  /** 将五维记忆矩阵保存到文件系统 memory/ 目录 */
  async function saveMemoryToFS(
    memoryData: {
      timeline?: any;
      causalityGraph?: any;
      characters?: any[];
      foreshadowing?: any;
      worldCanon?: any;
      chapterExtractions?: Record<number, any>;
    }
  ): Promise<boolean> {
    if (!fsReady.value) {
      await initFileSystem();
      if (!fsReady.value) return false;
    }

    const fs = useLocalFS();
    try {
      // 确保 memory 目录存在
      await fs.mkdir("memory");

      const writeTasks: Promise<void>[] = [];

      if (memoryData.timeline !== undefined)
        writeTasks.push(fs.writeTextFile("memory/timeline.json", JSON.stringify(memoryData.timeline, null, 2)));

      if (memoryData.causalityGraph !== undefined)
        writeTasks.push(fs.writeTextFile("memory/causality-graph.json", JSON.stringify(memoryData.causalityGraph, null, 2)));

      if (memoryData.characters !== undefined) {
        // 每个角色独立文件 + 整体索引
        await fs.mkdir("memory/characters");
        for (const ch of memoryData.characters) {
          writeTasks.push(
            fs.writeTextFile(`memory/characters/${ch.id}.json`, JSON.stringify(ch, null, 2))
          );
        }
        writeTasks.push(
          fs.writeTextFile("memory/characters/index.json", JSON.stringify(
            memoryData.characters.map((c: any) => ({ id: c.id, name: c.name })),
            null, 2
          ))
        );
      }

      if (memoryData.foreshadowing !== undefined)
        writeTasks.push(fs.writeTextFile("memory/foreshadowing.json", JSON.stringify(memoryData.foreshadowing, null, 2)));

      if (memoryData.worldCanon !== undefined)
        writeTasks.push(fs.writeTextFile("memory/world-canon.json", JSON.stringify(memoryData.worldCanon, null, 2)));

      if (memoryData.chapterExtractions !== undefined)
        writeTasks.push(fs.writeTextFile("memory/extractions.json", JSON.stringify(memoryData.chapterExtractions, null, 2)));

      await Promise.all(writeTasks);
      return true;
    } catch (err) {
      console.error("[ProjectFS] 保存记忆矩阵失败:", err);
      return false;
    }
  }

  // ─── 原有项目操作方法 ────────────────────────

  async function switchProject(id: string) {
    if (projects.value.some((p) => p.id === id)) {
      // 保存当前项目的所有数据
      const { useEditorStore } = await import("./editor");
      const { useMemoryStore } = await import("./memory");
      const { useValidationStore } = await import("./validation");
      const editor = useEditorStore();
      const memory = useMemoryStore();
      const validation = useValidationStore();
      editor.saveProjectData(currentProjectId.value);
      memory.saveProjectData(currentProjectId.value);
      validation.saveProjectData(currentProjectId.value);

      // 同步项目切换前的状态到 SQLite
      syncProjectToDB();

      currentProjectId.value = id;

      // 加载目标项目的所有数据
      editor.loadProjectData(id);
      memory.loadProjectData(id);
      validation.loadProjectData(id);

      // 同步切换后的状态到 SQLite
      syncProjectToDB();
    }
  }

  async function createProject(data: Partial<NovelProject> = {}): Promise<NovelProject> {
    // 保存当前项目的所有数据
    const { useEditorStore } = await import("./editor");
    const { useMemoryStore } = await import("./memory");
    const { useValidationStore } = await import("./validation");
    const editor = useEditorStore();
    const memory = useMemoryStore();
    const validation = useValidationStore();
    editor.saveProjectData(currentProjectId.value);
    memory.saveProjectData(currentProjectId.value);
    validation.saveProjectData(currentProjectId.value);

    const newProject = createDefaultProject(data);
    projects.value.unshift(newProject);
    currentProjectId.value = newProject.id;

    // 新项目复位所有数据为空状态（同时更新内部 projectId，避免空矩阵覆盖旧项目数据）
    editor.resetToDefault();
    memory.loadProjectData(currentProjectId.value);
    validation.resetToDefault();

    // 自动创建文件系统结构
    if (fsReady.value) {
      saveConfig();
    }

    // 同步到 SQLite
    syncProjectToDB();

    return newProject;
  }

  function deleteProject(id: string) {
    const idx = projects.value.findIndex((p) => p.id === id);
    if (idx >= 0) {
      projects.value.splice(idx, 1);
      if (currentProjectId.value === id && projects.value.length > 0) {
        currentProjectId.value = projects.value[0].id;
      } else if (projects.value.length === 0) {
        const fallback = createDefaultProject();
        projects.value.push(fallback);
        currentProjectId.value = fallback.id;
      }
    }
  }

  function updateProject(updates: Partial<NovelProject>) {
    const idx = projects.value.findIndex((p) => p.id === project.value.id);
    if (idx >= 0) {
      projects.value[idx] = {
        ...projects.value[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      // 立即持久化到文件系统
      saveConfig();
      // 同步到 SQLite
      syncProjectToDB();
    }
  }

  function updateProjectById(id: string, updates: Partial<NovelProject>) {
    const idx = projects.value.findIndex((p) => p.id === id);
    if (idx >= 0) {
      projects.value[idx] = {
        ...projects.value[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      // 立即持久化到文件系统
      saveConfig();
      // 同步到 SQLite
      syncProjectToDB();
    }
  }

  function incrementWordCount(count: number) {
    updateProject({ currentWordCount: project.value.currentWordCount + count });
  }

  return {
    project,
    projects,
    currentProjectId,
    recentProjects,
    // 文件系统
    fsReady,
    projectDir,
    initFileSystem,
    persistSettings,
    loadConfig,
    saveConfig,
    syncChapterToFS,
    loadChapterFromFS,
    createVolumeDir,
    syncVolumeMeta,
    loadVolumeMeta,
    saveProjectToFS,
    saveMemoryToFS,
    // SQLite 项目同步
    syncProjectToDB,
    loadProjectFromDB,
    // 原有方法
    switchProject,
    createProject,
    deleteProject,
    updateProject,
    updateProjectById,
    incrementWordCount,
  };
});
