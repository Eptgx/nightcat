import { defineStore } from "pinia";
import { ref } from "vue";

const STORAGE_PATH_KEY = "nightcat-storage-path";
const PROJECT_DATA_PATH_KEY = "nightcat-project-data-path";

/** 所有需要导出/导入的 localStorage key 列表 */
const DATA_KEYS = [
  "nightcat-memory-matrix",
  "nightcat-ai-providers",
  "nightcat-model-router",
  "nightcat-model-router-usage",
  "nightcat-validation",
  "nightcat-validation-history",
  "nightcat-prompts",
  "nightcat-font-size",
  "nightcat-custom-colors",
  "nightcat-versions",
  "nightcat-chapters-persist",
  "nightcat-volumes-persist",
  "nightcat-current-chapter-persist",
  "nightcat-storage-path",
] as const;

export interface ExportPackage {
  version: "1.0";
  exportedAt: string;
  appName: "nightcat";
  data: Record<string, unknown>;
}

export const useDataManager = defineStore("dataManager", () => {
  const storagePath = ref(localStorage.getItem(STORAGE_PATH_KEY) || "");
  const currentDataPath = ref("");
  const projectDataPath = ref(localStorage.getItem(PROJECT_DATA_PATH_KEY) || "");

  /** 尝试获取当前数据的实际存储位置（用户自定义路径优先，否则自动检测） */
  async function detectCurrentDataPath() {
    // 用户已自定义路径 → 优先显示
    if (projectDataPath.value) {
      currentDataPath.value = projectDataPath.value;
      return;
    }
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

  function setStoragePath(path: string) {
    storagePath.value = path;
    if (path) {
      localStorage.setItem(STORAGE_PATH_KEY, path);
    } else {
      localStorage.removeItem(STORAGE_PATH_KEY);
    }
  }

  /** 打开文件夹选择对话框，让用户选择存储路径 */
  async function selectStoragePath(): Promise<void> {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title: "选择数据存储目录",
      });
      if (selected) {
        setStoragePath(selected as string);
      }
    } catch {
      // 浏览器降级：提示不支持
      setStoragePath("");
      alert("浏览器环境下暂不支持选择文件夹，请在 Tauri 桌面应用中使用此功能。");
    }
  }

  /** 设置项目数据存储路径 */
  function setProjectDataPath(path: string) {
    projectDataPath.value = path;
    if (path) {
      localStorage.setItem(PROJECT_DATA_PATH_KEY, path);
    } else {
      localStorage.removeItem(PROJECT_DATA_PATH_KEY);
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

  /** 打开文件夹选择对话框，让用户自定义项目数据存储位置 */
  async function selectProjectDataPath(): Promise<void> {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title: "选择项目数据存储位置",
      });
      if (selected) {
        const dir = selected as string;
        setProjectDataPath(dir);
        // 同步到项目 Store，使后续文件系统操作使用新路径
        try {
          const { useProjectStore } = await import("./project");
          const projectStore = useProjectStore();
          const wasFsReady = projectStore.fsReady;
          await projectStore.initFileSystem(dir);
          // 若是新路径（首次设置），将现有编辑器数据迁移到文件系统
          if (!wasFsReady && projectStore.fsReady) {
            const { useEditorStore } = await import("./editor");
            const editorStore = useEditorStore();
            // 触发一次写入，将当前 localStorage 中的编辑器数据同步到新路径
            editorStore.flushToFS();
          }
        } catch { /* store 可能尚未初始化，静默忽略 */ }
      }
    } catch {
      alert("浏览器环境下暂不支持选择文件夹，请在 Tauri 桌面应用中使用此功能。");
    }
  }

  /** 收集所有数据 */
  function collectAllData(): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    for (const key of DATA_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          data[key] = JSON.parse(raw);
        }
      } catch {
        data[key] = localStorage.getItem(key);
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
        defaultPath: storagePath.value
          ? `${storagePath.value}/nightcat-backup.json`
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
    storagePath,
    currentDataPath,
    projectDataPath,
    setStoragePath,
    selectStoragePath,
    setProjectDataPath,
    selectProjectDataPath,
    collectAllData,
    buildExportPackage,
    exportToFile,
    importFromFile,
    restoreFromJson,
  };
});
