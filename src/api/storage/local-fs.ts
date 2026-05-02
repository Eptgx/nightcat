/**
 * 本地文件系统封装
 *
 * Tauri @tauri-apps/plugin-fs 的浏览器兼容封装。
 * 在 Tauri 桌面环境中使用真实文件系统，在浏览器开发环境中
 * 使用 localStorage 虚拟文件系统作为 fallback。
 *
 * @see 夜猫开发文档.md 3.1 节 — 项目文件结构
 * @see 开发执行计划.md 7.1 — 本地文件系统
 */

// ─── Tauri 环境检测 ─────────────────────────────────

function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI__" in window;
}

// ─── 浏览器 fallback：localStorage 虚拟文件系统 ───────

const FS_PREFIX = "nightcat-fs:";

function fsKey(path: string): string {
  return FS_PREFIX + path.replace(/\\/g, "/");
}

function isVirtualDir(path: string): boolean {
  const prefix = fsKey(path) + "/";
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) return true;
  }
  return false;
}

function getVirtualChildren(dirPath: string): string[] {
  const prefix = fsKey(dirPath) + "/";
  const names = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) {
      const rel = key.slice(prefix.length);
      const name = rel.split("/")[0];
      if (name) names.add(name);
    }
  }
  return Array.from(names);
}

// ─── 路径工具 ─────────────────────────────────────────

export function joinPath(...segments: string[]): string {
  return segments
    .join("/")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

export function dirname(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash >= 0 ? normalized.slice(0, lastSlash) || "/" : ".";
}

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.split("/").filter(Boolean).pop() || "";
}

// ─── FsEntry 类型 ────────────────────────────────────

export interface FsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size?: number;
  modifiedAt?: string;
}

// ─── 目录结构描述 ─────────────────────────────────────

export interface DirSpec {
  name: string;
  children?: DirSpec[];
}

/**
 * 项目目录结构定义（匹配夜猫开发文档.md 3.1 节）
 */
const PROJECT_DIR_SPEC: DirSpec = {
  name: "project",
  children: [
    { name: "volumes", children: [] },
    { name: "memory", children: [] },
    { name: "compressed", children: [] },
    { name: "audit", children: [] },
    { name: "exports", children: [] },
    { name: "assets", children: [] },
  ],
};

// ─── 主类 ─────────────────────────────────────────────

export class LocalFS {
  private _basePath = "";
  private _tauri = isTauriEnv();

  /** 当前项目根目录路径 */
  get basePath(): string {
    return this._basePath;
  }

  setBasePath(p: string) {
    this._basePath = p.replace(/\\/g, "/").replace(/\/+$/, "");
  }

  /** 是否运行在 Tauri 桌面环境 */
  get isTauri(): boolean {
    return this._tauri;
  }

  /**
   * 将相对路径转为绝对路径。
   * 若路径已是绝对路径或 Tauri 路径标记，则直接返回。
   */
  private absPath(relativePath: string): string {
    if (relativePath.startsWith("/") || relativePath.startsWith("$")) {
      return relativePath;
    }
    return joinPath(this._basePath, relativePath);
  }

  // ─── 文件读取 ─────────────────────────────────

  /** 读取文本文件内容 */
  async readTextFile(filePath: string): Promise<string> {
    const path = this.absPath(filePath);

    if (this._tauri) {
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      return await readTextFile(path, { baseDir: undefined as any });
    }

    // Browser fallback
    const data = localStorage.getItem(fsKey(path));
    if (data === null) throw new Error(`ENOENT: file not found: ${path}`);
    return data;
  }

  /** 写入文本文件 */
  async writeTextFile(filePath: string, content: string): Promise<void> {
    const path = this.absPath(filePath);

    if (this._tauri) {
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      await writeTextFile(path, content, { baseDir: undefined as any });
      return;
    }

    // Browser fallback
    localStorage.setItem(fsKey(path), content);
  }

  /** 检查文件或目录是否存在 */
  async exists(filePath: string): Promise<boolean> {
    const path = this.absPath(filePath);

    if (this._tauri) {
      const { exists } = await import("@tauri-apps/plugin-fs");
      return await exists(path);
    }

    // Browser fallback
    const key = fsKey(path);
    return localStorage.getItem(key) !== null || isVirtualDir(path);
  }

  /** 创建目录（含父目录） */
  async mkdir(dirPath: string): Promise<void> {
    const path = this.absPath(dirPath);

    if (this._tauri) {
      const { mkdir } = await import("@tauri-apps/plugin-fs");
      await mkdir(path, { recursive: true });
      return;
    }

    // Browser fallback: 仅标记目录存在
    const key = fsKey(path);
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, "__DIR__");
    }

    // 递归创建父目录
    const parent = dirname(path);
    if (parent && parent !== "." && parent !== "/") {
      await this.mkdir(parent);
    }
  }

  /** 删除文件或空目录 */
  async remove(targetPath: string, recursive = false): Promise<void> {
    const path = this.absPath(targetPath);

    if (this._tauri) {
      const { remove } = await import("@tauri-apps/plugin-fs");
      await remove(path, { recursive });
      return;
    }

    // Browser fallback
    const key = fsKey(path);
    if (recursive) {
      const prefix = key + "/";
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(prefix) || k === key) toRemove.push(k);
      }
      toRemove.forEach((k) => localStorage.removeItem(k));
    } else {
      localStorage.removeItem(key);
    }
  }

  /** 读取目录内容 */
  async readDir(dirPath: string): Promise<FsEntry[]> {
    const path = this.absPath(dirPath);

    if (this._tauri) {
      const { readDir } = await import("@tauri-apps/plugin-fs");
      const entries = await readDir(path);
      return entries.map((e) => ({
        name: e.name ?? "",
        path: joinPath(path, e.name ?? ""),
        isDirectory: e.isDirectory ?? false,
      }));
    }

    // Browser fallback
    const names = getVirtualChildren(path);
    const entries: FsEntry[] = names.map((name) => {
      const childPath = joinPath(path, name);
      const childKey = fsKey(childPath);
      const raw = localStorage.getItem(childKey);
      const isDirectory = raw === "__DIR__" || isVirtualDir(childPath);
      return {
        name,
        path: childPath,
        isDirectory,
        ...(isDirectory ? {} : { size: (raw ?? "").length }),
      };
    });
    return entries.sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1));
  }

  // ─── 项目目录结构操作 ─────────────────────────

  /**
   * 根据 DirSpec 递归创建目录结构。
   * volumes 等容器目录的子目录在创建卷时动态创建。
   */
  async createProjectStructure(): Promise<void> {
    await this.mkdir("");
    await this.createDirSpec(PROJECT_DIR_SPEC, "");
  }

  private async createDirSpec(spec: DirSpec, parentPath: string): Promise<void> {
    const curPath = joinPath(parentPath, spec.name);
    if (spec.name !== "project") {
      await this.mkdir(curPath);
    }
    if (spec.children) {
      for (const child of spec.children) {
        await this.createDirSpec(child, spec.name === "project" ? "" : curPath);
      }
    }
  }

  /** 在 volumes 下创建卷目录及 chapters 子目录 */
  async createVolumeDir(volId: string): Promise<string> {
    const dir = joinPath("volumes", volId, "chapters");
    await this.mkdir(dir);
    return dir;
  }

  /** 获取卷目录的章节文件列表 */
  async listChapterFiles(volId: string): Promise<string[]> {
    const chaptersDir = joinPath("volumes", volId, "chapters");
    try {
      const entries = await this.readDir(chaptersDir);
      return entries
        .filter((e) => !e.isDirectory && e.name.endsWith(".md"))
        .map((e) => e.name);
    } catch {
      return [];
    }
  }

  // ─── 项目配置文件 ─────────────────────────────

  /** 项目配置文件名 */
  static readonly CONFIG_FILE = "novel.config.json";

  /** 读取项目配置文件 */
  async readConfig(): Promise<string> {
    return await this.readTextFile(LocalFS.CONFIG_FILE);
  }

  /** 写入项目配置文件 */
  async writeConfig(content: string): Promise<void> {
    await this.writeTextFile(LocalFS.CONFIG_FILE, content);
  }

  /** 配置是否存在 */
  async configExists(): Promise<boolean> {
    return await this.exists(LocalFS.CONFIG_FILE);
  }

  // ─── 章节文件操作 ─────────────────────────────

  /** 生成章节文件路径 */
  chapterFilePath(volId: string, chId: string): string {
    return joinPath("volumes", volId, "chapters", `${chId}.md`);
  }

  /** 读取章节 Markdown 内容 */
  async readChapter(volId: string, chId: string): Promise<string> {
    return await this.readTextFile(this.chapterFilePath(volId, chId));
  }

  /** 写入章节 Markdown 内容 */
  async writeChapter(volId: string, chId: string, content: string): Promise<void> {
    await this.writeTextFile(this.chapterFilePath(volId, chId), content);
  }

  /** 删除章节文件 */
  async deleteChapter(volId: string, chId: string): Promise<void> {
    await this.remove(this.chapterFilePath(volId, chId));
  }

  // ─── 卷元数据文件 ─────────────────────────────

  /** 卷元数据文件路径 */
  volumeMetaPath(volId: string): string {
    return joinPath("volumes", volId, "volume-meta.json");
  }

  /** 读取卷元数据 */
  async readVolumeMeta(volId: string): Promise<string | null> {
    try {
      return await this.readTextFile(this.volumeMetaPath(volId));
    } catch {
      return null;
    }
  }

  /** 写入卷元数据 */
  async writeVolumeMeta(volId: string, data: string): Promise<void> {
    await this.writeTextFile(this.volumeMetaPath(volId), data);
  }
}

// ─── 单例工厂 ────────────────────────────────────────

let _instance: LocalFS | null = null;

export function useLocalFS(): LocalFS {
  if (!_instance) {
    _instance = new LocalFS();
  }
  return _instance;
}

export function resetLocalFS() {
  _instance = null;
}
