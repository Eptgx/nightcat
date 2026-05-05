import { defineStore } from "pinia";
import { ref } from "vue";

const PROJECT_DATA_PATH_KEY = "nightcat-project-data-path";

/** 应用所有数据在 localStorage 中的键名前缀 */
const STORAGE_PREFIX = "nightcat-";

export interface ExportPackage {
  version: "1.0";
  exportedAt: string;
  appName: "nightcat";
  data: Record<string, unknown>;
}

export const useDataManager = defineStore("dataManager", () => {
  const currentDataPath = ref("");
  const projectDataPath = ref(localStorage.getItem(PROJECT_DATA_PATH_KEY) || "");
  const pendingProjectDataPath = ref("");

  /** 尝试获取当前数据的实际存储位置（用户自定义路径优先，否则自动检测） */
  async function detectCurrentDataPath() {
    // 用户已自定义路径 → 优先显示
    if (projectDataPath.value) {
      currentDataPath.value = projectDataPath.value;
      return;
    }

    // 尝试从 SQLite 恢复（localStorage 可能丢失但 SQLite 有数据）
    try {
      const { useDatabaseService } = await import("../api/storage/database-service");
      const svc = useDatabaseService();
      if (svc.ready) {
        const dbPath = await svc.getItem(PROJECT_DATA_PATH_KEY);
        if (dbPath) {
          projectDataPath.value = dbPath;
          currentDataPath.value = dbPath;
          localStorage.setItem(PROJECT_DATA_PATH_KEY, dbPath);
          return;
        }
      }
    } catch {}

    // 尝试从文件系统 .nightcat-settings.json 恢复
    try {
      const { appDataDir, join } = await import("@tauri-apps/api/path");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const settingsPath = await join(await appDataDir(), ".nightcat-settings.json");
      const content = await readTextFile(settingsPath, { baseDir: undefined as any });
      const data = JSON.parse(content);
      if (data.projectDataPath) {
        projectDataPath.value = data.projectDataPath;
        currentDataPath.value = data.projectDataPath;
        localStorage.setItem(PROJECT_DATA_PATH_KEY, data.projectDataPath);
        return;
      }
    } catch {}

    // 否则自动检测 Tauri 或浏览器默认位置
    try {
      const { appDataDir } = await import("@tauri-apps/api/path");
      currentDataPath.value = await appDataDir();
    } catch {
      currentDataPath.value = "浏览器本地存储";
    }
  }
  // 初始化时检测
  detectCurrentDataPath();

  /** 设置项目数据存储路径（同时写入 localStorage + SQLite） */
  async function setProjectDataPath(path: string) {
    projectDataPath.value = path;
    if (path) {
      localStorage.setItem(PROJECT_DATA_PATH_KEY, path);
      // 同步到 SQLite
      try {
        const { useDatabaseService } = await import("../api/storage/database-service");
        const svc = useDatabaseService();
        if (svc.ready) {
          await svc.setItem(PROJECT_DATA_PATH_KEY, path);
        }
      } catch {}
    } else {
      localStorage.removeItem(PROJECT_DATA_PATH_KEY);
      // 从 SQLite 删除
      try {
        const { useDatabaseService } = await import("../api/storage/database-service");
        const svc = useDatabaseService();
        if (svc.ready) {
          await svc.removeItem(PROJECT_DATA_PATH_KEY);
        }
      } catch {}
    }
    // 更新显示
    currentDataPath.value = path || "浏览器本地存储";
    // 同步持久化到文件系统（确保重装后路径不丢失）
    syncPathToPersistentStore(path);
  }

  /** 将路径配置持久化到文件系统 settings 文件 */
  function syncPathToPersistentStore(path: string) {
    import("./project").then(({ useProjectStore }) => {
      useProjectStore().persistSettings(path);
    }).catch(() => {});
  }

  /** 打开文件夹选择对话框，让用户选择路径（仅暂存，不立即保存） */
  async function selectProjectDataPath(): Promise<void> {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title: "选择项目数据存储位置",
      });
      if (selected) {
        pendingProjectDataPath.value = selected as string;
      }
    } catch {
      alert("浏览器环境下暂不支持选择文件夹，请在 Tauri 桌面应用中使用此功能。");
    }
  }

  /** 确认保存项目数据路径（写入 localStorage + SQLite + 初始化文件系统） */
  async function confirmProjectDataPath(): Promise<void> {
    const path = pendingProjectDataPath.value;
    if (!path) return;

    // 写入 localStorage
    localStorage.setItem(PROJECT_DATA_PATH_KEY, path);

    // 写入 SQLite
    try {
      const { useDatabaseService } = await import("../api/storage/database-service");
      const svc = useDatabaseService();
      if (svc.ready) {
        await svc.setItem(PROJECT_DATA_PATH_KEY, path);
      }
    } catch {}

    // 更新状态
    projectDataPath.value = path;
    currentDataPath.value = path;
    pendingProjectDataPath.value = "";

    // 持久化到文件系统
    syncPathToPersistentStore(path);

    // 显式创建目录结构（独立于 initFileSystem，确保目录生成）
    try {
      const { useLocalFS } = await import("../api/storage/local-fs");
      const fs = useLocalFS();
      fs.setBasePath(path);
      await fs.createProjectStructure();
    } catch (err) {
      console.error("[DataManager] createProjectStructure 失败:", err);
    }

    // 初始化文件系统
    try {
      const { useProjectStore } = await import("./project");
      const projectStore = useProjectStore();
      const wasFsReady = projectStore.fsReady;
      await projectStore.initFileSystem(path);
      if (!wasFsReady && projectStore.fsReady) {
        const { useEditorStore } = await import("./editor");
        useEditorStore().flushToFS();
      }
    } catch (err) {
      console.error("[DataManager] initFileSystem 失败:", err);
    }
  }

  /** 取消待确认的路径修改 */
  function cancelPendingPath(): void {
    pendingProjectDataPath.value = "";
  }

  /** 收集所有 nightcat- 前缀的 localStorage 数据 */
  function collectAllData(): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        try {
          const raw = localStorage.getItem(key);
          if (raw !== null) {
            data[key] = JSON.parse(raw);
          }
        } catch {
          data[key] = localStorage.getItem(key);
        }
      }
    }
    return data;
  }

  /** 构建导出包 */
  function buildExportPackage(): ExportPackage {
    return {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      appName: "nightcat",
      data: collectAllData(),
    };
  }

  /** 导出到文件（通过 Tauri 对话框或浏览器下载） */
  async function exportToFile(): Promise<{ success: boolean; message: string }> {
    const pkg = buildExportPackage();
    const json = JSON.stringify(pkg, null, 2);

    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const filePath = await save({
        defaultPath: projectDataPath.value
          ? `${projectDataPath.value}/nightcat-backup.json`
          : "nightcat-backup.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!filePath) return { success: false, message: "已取消导出" };
      await writeTextFile(filePath, json);
      return { success: true, message: `数据已导出到 ${filePath}` };
    } catch {
      // 浏览器降级：下载文件
      try {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "nightcat-backup.json";
        a.click();
        URL.revokeObjectURL(url);
        return { success: true, message: "数据已导出（浏览器下载）" };
      } catch (e) {
        return { success: false, message: `导出失败: ${String(e)}` };
      }
    }
  }

  /** 从文件导入数据（通过 Tauri 对话框或浏览器文件选择） */
  async function importFromFile(): Promise<{ success: boolean; message: string }> {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readTextFile: fsRead } = await import("@tauri-apps/plugin-fs");
      const filePath = await open({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!filePath) return { success: false, message: "已取消导入" };
      const content = await fsRead(filePath as string);
      return restoreFromJson(content);
    } catch {
      // 浏览器降级：文件输入
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json";
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) {
            resolve({ success: false, message: "已取消导入" });
            return;
          }
          try {
            const text = await file.text();
            resolve(restoreFromJson(text));
          } catch (e) {
            resolve({ success: false, message: `导入失败: ${String(e)}` });
          }
        };
        input.click();
      });
    }
  }

  /** 从 JSON 字符串恢复数据 */
  function restoreFromJson(json: string): { success: boolean; message: string } {
    try {
      const pkg = JSON.parse(json) as ExportPackage;

      // 校验格式
      if (pkg.appName !== "nightcat") {
        return { success: false, message: "无效的备份文件：appName 不匹配" };
      }
      if (!pkg.data || typeof pkg.data !== "object") {
        return { success: false, message: "无效的备份文件：缺少 data 字段" };
      }

      // 还原所有 key
      let count = 0;
      for (const [key, value] of Object.entries(pkg.data)) {
        if (value === null || value === undefined) {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, JSON.stringify(value));
          count++;
        }
      }

      return {
        success: true,
        message: `导入成功：已恢复 ${count} 项数据，请刷新页面使全部设置生效`,
      };
    } catch (e) {
      return { success: false, message: `导入失败: ${String(e)}` };
    }
  }

  return {
    currentDataPath,
    projectDataPath,
    pendingProjectDataPath,
    setProjectDataPath,
    selectProjectDataPath,
    confirmProjectDataPath,
    cancelPendingPath,
    collectAllData,
    buildExportPackage,
    exportToFile,
    importFromFile,
    restoreFromJson,
  };
});
