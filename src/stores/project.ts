import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useLocalFS } from "../api/storage/local-fs";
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

  /** 初始化文件系统（自动使用用户配置的项目数据路径） */
  async function initFileSystem(dir?: string) {
    const fs = useLocalFS();

    const targetDir = dir || (() => {
      try {
        const saved = localStorage.getItem("nightcat-project-data-path");
        return saved || "";
      } catch { return ""; }
    })();

    if (targetDir) {
      projectDir.value = targetDir;
      fs.setBasePath(targetDir);
    }

    try {
      const exists = await fs.configExists();
      if (!exists) {
        // 新建项目目录结构
        await fs.createProjectStructure();
        // 写入初始配置文件
        const config = buildConfig();
        await fs.writeConfig(JSON.stringify(config, null, 2));
      }
      fsReady.value = true;
    } catch (err) {
      console.error("[ProjectFS] 初始化失败:", err);
      fsReady.value = false;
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
      const config = buildConfig();
      await fs.writeConfig(JSON.stringify(config, null, 2));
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

      currentProjectId.value = id;

      // 加载目标项目的所有数据
      editor.loadProjectData(id);
      memory.loadProjectData(id);
      validation.loadProjectData(id);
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

    // 新项目复位所有数据为空状态
    editor.resetToDefault();
    memory.resetToDefault();
    validation.resetToDefault();

    // 自动创建文件系统结构
    if (fsReady.value) {
      saveConfig();
    }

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
    loadConfig,
    saveConfig,
    syncChapterToFS,
    loadChapterFromFS,
    createVolumeDir,
    syncVolumeMeta,
    loadVolumeMeta,
    saveProjectToFS,
    saveMemoryToFS,
    // 原有方法
    switchProject,
    createProject,
    deleteProject,
    updateProject,
    updateProjectById,
    incrementWordCount,
  };
});
