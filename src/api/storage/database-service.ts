/**
 * DatabaseService — SQLite 数据库业务封装层
 *
 * 提供对 NightcatDatabase 的统一访问接口。
 * - Tauri 环境 → 真实 SQLite（通过 tauri-plugin-sql）
 * - 浏览器环境 → 降级到 localStorage（通过 NightcatDatabase 的 BrowserTableStore）
 *
 * @see SQLite迁移执行计划.md 4.1.1
 */

import { useDatabase } from "./sqlite";

export class DatabaseService {
  private db = useDatabase();
  private _ready = false;
  private _initPromise: Promise<void> | null = null;

  /** 数据库是否已就绪 */
  get ready(): boolean {
    return this._ready;
  }

  /** 是否运行在 Tauri 桌面环境 */
  get isTauri(): boolean {
    return this.db.isTauri;
  }

  // ─── 生命周期 ─────────────────────────────────

  /**
   * 初始化数据库连接并执行迁移。
   * 幂等操作：多次调用只初始化一次。
   */
  async initialize(): Promise<void> {
    if (this._ready) return;
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      try {
        await this.db.initialize();
        this._ready = true;
      } catch (err) {
        console.error("[DatabaseService] 初始化失败:", err);
        this._ready = false;
        this._initPromise = null;
        throw err;
      }
    })();

    return this._initPromise;
  }

  /** 主动关闭数据库连接 */
  async close(): Promise<void> {
    await this.db.close();
    this._ready = false;
    this._initPromise = null;
  }

  // ─── 基本 KV 存储（与 localStorage 接口对齐） ──

  /**
   * 读取一条配置/数据。
   * Tauri 模式 → 从 project_config 表读取
   * 浏览器模式 → 从 localStorage 读取
   */
  async getItem(key: string): Promise<string | null> {
    if (!this._ready) {
      // SQLite 未就绪时降级到 localStorage
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    }
    return this.db.getConfig(key);
  }

  /**
   * 写入一条配置/数据。
   */
  async setItem(key: string, value: string): Promise<void> {
    if (this._ready) {
      await this.db.setConfig(key, value);
    }
    // 双写 localStorage 作为降级备份
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  }

  /**
   * 删除一条配置/数据。
   */
  async removeItem(key: string): Promise<void> {
    if (this._ready) {
      await this.db.execute("DELETE FROM project_config WHERE key = $1", [key]);
    }
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }

  // ─── JSON 便捷方法 ──────────────────────────────

  /** 读取并解析 JSON */
  async getJSON<T>(key: string): Promise<T | null> {
    const raw = await this.getItem(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      console.warn(`[DatabaseService] 解析 JSON 失败: ${key}`);
      return null;
    }
  }

  /** 序列化并写入 JSON */
  async setJSON(key: string, value: unknown): Promise<void> {
    await this.setItem(key, JSON.stringify(value));
  }

  // ─── 领域特定方法 ──────────────────────────────

  /**
   * 编辑器数据：卷、章节、当前章节 ID、展开状态
   * 完整存入一个 JSON blob，用 projectId 隔离
   */

  async saveEditorData(projectId: string, data: EditorDataPayload): Promise<void> {
    await this.setJSON(`nightcat-editor:${projectId}`, data);
  }

  async loadEditorData(projectId: string): Promise<EditorDataPayload | null> {
    return this.getJSON<EditorDataPayload>(`nightcat-editor:${projectId}`);
  }

  /**
   * 记忆矩阵数据（完整 PersistedMatrix）
   */
  async saveMemoryMatrix(projectId: string, matrix: unknown): Promise<void> {
    await this.setJSON(`nightcat-memory:${projectId}`, matrix);
  }

  async loadMemoryMatrix<T>(projectId: string): Promise<T | null> {
    return this.getJSON<T>(`nightcat-memory:${projectId}`);
  }

  /**
   * 版本历史
   */
  async saveVersions(versions: unknown[]): Promise<void> {
    await this.setJSON("nightcat-versions", versions);
  }

  async loadVersions<T>(): Promise<T[]> {
    const data = await this.getJSON<T[]>("nightcat-versions");
    return data ?? [];
  }

  /**
   * 查询所有已迁移的 localStorage key 列表
   */
  async getItemKeys(): Promise<string[]> {
    if (this._ready) {
      const rows = await this.db.select<{ key: string }>(
        "SELECT key FROM project_config ORDER BY key"
      );
      return rows.map((r) => r.key);
    }
    return [];
  }

  // ─── 健康检查 ──────────────────────────────────

  /** 检查数据库是否可用 */
  async healthCheck(): Promise<boolean> {
    if (!this._ready) return false;
    try {
      await this.db.select("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }
}

// ─── 编辑器数据载荷类型 ──────────────────────────

export interface EditorDataPayload {
  volumes: unknown[];
  chapters: unknown[];
  currentChapterId: string;
  expandedVolumes: string[];
}

// ─── 单例工厂 ────────────────────────────────────

let _instance: DatabaseService | null = null;

export function useDatabaseService(): DatabaseService {
  if (!_instance) {
    _instance = new DatabaseService();
  }
  return _instance;
}

export function resetDatabaseService() {
  _instance = null;
}

// ─── 便捷同步工具 ──────────────────────────────────

/**
 * 同步写入 localStorage + SQLite（双写）。
 * 用于配置类 Store 的 watch 回调中，将值同时写入两处。
 * SQLite 写入失败时静默忽略，不影响主流程。
 */
export function syncToDB(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* ignore */ }

  const svc = useDatabaseService();
  if (svc.ready) {
    svc.setItem(key, JSON.stringify(value)).catch(() => {});
  }
}
