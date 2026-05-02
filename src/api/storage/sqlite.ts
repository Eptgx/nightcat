/**
 * SQLite 数据库封装
 *
 * Tauri @tauri-apps/plugin-sql 封装 + 浏览器 localStorage 兼容层。
 * 管理五维记忆矩阵所有表的 CRUD 与自动迁移。
 *
 * @see 夜猫开发文档.md 3.2 节 — 核心类型定义
 * @see 开发执行计划.md 7.2 — SQLite 数据库
 */

// ─── Tauri 环境检测 ─────────────────────────────────

function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI__" in window;
}

// ─── 查询结果类型 ───────────────────────────────────

export interface QueryResult {
  rowsAffected: number;
  lastInsertId?: number;
}

// ─── 迁移定义 ───────────────────────────────────────

export interface Migration {
  version: number;
  name: string;
  up: string[]; // SQL 语句数组
}

/**
 * 数据库迁移定义。
 * 每个迁移包含版本号、名称和需要执行的 SQL 语句列表。
 */
const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up: [
      // ── 迁移记录 ──
      `CREATE TABLE IF NOT EXISTS migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )`,

      // ── 项目配置 ──
      `CREATE TABLE IF NOT EXISTS project_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 卷 ──
      `CREATE TABLE IF NOT EXISTS volumes (
        id TEXT PRIMARY KEY,
        number INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 章节 ──
      `CREATE TABLE IF NOT EXISTS chapters (
        id TEXT PRIMARY KEY,
        volume_id TEXT NOT NULL,
        number INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        word_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'draft',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (volume_id) REFERENCES volumes(id)
      )`,

      // ── 虚构历法 ──
      `CREATE TABLE IF NOT EXISTS calendar (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        era TEXT NOT NULL DEFAULT 'default',
        year_start INTEGER NOT NULL DEFAULT 0,
        months TEXT NOT NULL DEFAULT '[]',
        days_per_month INTEGER NOT NULL DEFAULT 30,
        created_at TEXT NOT NULL
      )`,

      // ── 时间轴事件 ──
      `CREATE TABLE IF NOT EXISTS timeline_events (
        id TEXT PRIMARY KEY,
        era TEXT NOT NULL,
        year INTEGER NOT NULL,
        month TEXT NOT NULL,
        day INTEGER NOT NULL,
        chapter INTEGER NOT NULL,
        narrative_time REAL NOT NULL DEFAULT 0,
        reading_time REAL NOT NULL DEFAULT 0,
        description TEXT NOT NULL,
        event_type TEXT NOT NULL DEFAULT 'scene',
        involved_characters TEXT NOT NULL DEFAULT '[]',
        location TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 章节-日期映射 ──
      `CREATE TABLE IF NOT EXISTS chapter_mapping (
        chapter_number INTEGER PRIMARY KEY,
        era TEXT NOT NULL,
        year INTEGER NOT NULL,
        month TEXT NOT NULL,
        day INTEGER NOT NULL
      )`,

      // ── 时间跳跃 ──
      `CREATE TABLE IF NOT EXISTS time_jumps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_era TEXT NOT NULL,
        from_year INTEGER NOT NULL,
        from_month TEXT NOT NULL,
        from_day INTEGER NOT NULL,
        to_era TEXT NOT NULL,
        to_year INTEGER NOT NULL,
        to_month TEXT NOT NULL,
        to_day INTEGER NOT NULL,
        chapter INTEGER NOT NULL,
        narrative_gap TEXT NOT NULL DEFAULT ''
      )`,

      // ── 因果图节点 ──
      `CREATE TABLE IF NOT EXISTS causality_nodes (
        id TEXT PRIMARY KEY,
        event TEXT NOT NULL DEFAULT '',
        era TEXT,
        year INTEGER,
        month TEXT,
        day INTEGER,
        chapter INTEGER NOT NULL DEFAULT 0,
        importance REAL NOT NULL DEFAULT 5,
        node_type TEXT NOT NULL DEFAULT 'cause',
        causes TEXT NOT NULL DEFAULT '[]',
        effects TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending',
        original_snippet TEXT,
        snippet_chapter INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 因果图边 ──
      `CREATE TABLE IF NOT EXISTS causality_edges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        relation TEXT NOT NULL DEFAULT 'triggers',
        delay TEXT DEFAULT '',
        strength REAL NOT NULL DEFAULT 0.5,
        FOREIGN KEY (from_id) REFERENCES causality_nodes(id),
        FOREIGN KEY (to_id) REFERENCES causality_nodes(id)
      )`,

      // ── 角色 ──
      `CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        constitution TEXT,
        current_state TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 角色状态历史 ──
      `CREATE TABLE IF NOT EXISTS character_state_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL,
        chapter INTEGER NOT NULL,
        state TEXT NOT NULL DEFAULT '{}',
        trigger_event TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (character_id) REFERENCES characters(id)
      )`,

      // ── 角色关系 ──
      `CREATE TABLE IF NOT EXISTS character_relationships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_name TEXT NOT NULL DEFAULT '',
        relation TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (character_id) REFERENCES characters(id)
      )`,

      // ── 伏笔 ──
      `CREATE TABLE IF NOT EXISTS foreshadowings (
        id TEXT PRIMARY KEY,
        creation_chapter INTEGER NOT NULL,
        original_text TEXT NOT NULL DEFAULT '',
        intent TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        planned_volume INTEGER,
        planned_method TEXT,
        prerequisites TEXT NOT NULL DEFAULT '[]',
        related_foreshadowings TEXT NOT NULL DEFAULT '[]',
        related_characters TEXT NOT NULL DEFAULT '[]',
        related_causality_nodes TEXT NOT NULL DEFAULT '[]',
        last_mentioned_chapter INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 世界硬规则 ──
      `CREATE TABLE IF NOT EXISTS world_hard_rules (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL DEFAULT 'physics',
        rule TEXT NOT NULL,
        exceptions TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 世界软规则 ──
      `CREATE TABLE IF NOT EXISTS world_soft_rules (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL DEFAULT 'history',
        current_belief TEXT NOT NULL DEFAULT '',
        truth TEXT NOT NULL DEFAULT '',
        revealed_at INTEGER,
        reveal_prerequisites TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 设定锁 ──
      `CREATE TABLE IF NOT EXISTS world_setting_locks (
        id TEXT PRIMARY KEY,
        element TEXT NOT NULL DEFAULT '',
        locked_at INTEGER NOT NULL DEFAULT 0,
        mutable INTEGER NOT NULL DEFAULT 0,
        change_log TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,

      // ── 审计日志 ──
      `CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        detail TEXT,
        chapter_number INTEGER,
        created_at TEXT NOT NULL
      )`,
    ],
  },
];

// ─── 浏览器兼容模式：localStorage 表存储 ─────────────

const DB_PREFIX = "nightcat-db:";

class BrowserTableStore {
  private cache = new Map<string, any[]>();
  private dirty = new Set<string>();

  hasTable(name: string): boolean {
    return this.getTable(name) !== undefined;
  }

  getTable(name: string): any[] | undefined {
    if (this.cache.has(name)) return this.cache.get(name);
    const raw = localStorage.getItem(DB_PREFIX + name);
    if (raw === null) return undefined;
    try {
      const data = JSON.parse(raw);
      this.cache.set(name, data);
      return data;
    } catch {
      return undefined;
    }
  }

  createTable(name: string) {
    if (!this.cache.has(name)) {
      this.cache.set(name, []);
      this.dirty.add(name);
    }
  }

  insert(table: string, row: Record<string, any>): QueryResult {
    const rows = this.getTable(table);
    if (!rows) return { rowsAffected: 0 };
    rows.push({ ...row });
    this.dirty.add(table);
    return { rowsAffected: 1, lastInsertId: rows.length };
  }

  select(
    table: string,
    where?: (row: any) => boolean
  ): any[] {
    const rows = this.getTable(table);
    if (!rows) return [];
    if (!where) return [...rows];
    return rows.filter(where);
  }

  update(
    table: string,
    set: Record<string, any>,
    where: (row: any) => boolean
  ): QueryResult {
    const rows = this.getTable(table);
    if (!rows) return { rowsAffected: 0 };
    let count = 0;
    for (let i = 0; i < rows.length; i++) {
      if (where(rows[i])) {
        rows[i] = { ...rows[i], ...set };
        count++;
      }
    }
    if (count > 0) this.dirty.add(table);
    return { rowsAffected: count };
  }

  delete(
    table: string,
    where: (row: any) => boolean
  ): QueryResult {
    const rows = this.getTable(table);
    if (!rows) return { rowsAffected: 0 };
    const before = rows.length;
    const filtered = rows.filter((r) => !where(r));
    const count = before - filtered.length;
    if (count > 0) {
      this.cache.set(table, filtered);
      this.dirty.add(table);
    }
    return { rowsAffected: count };
  }

  markDirty(name: string) {
    this.dirty.add(name);
  }

  flush() {
    for (const name of this.dirty) {
      const data = this.cache.get(name);
      if (data !== undefined) {
        localStorage.setItem(DB_PREFIX + name, JSON.stringify(data));
      }
    }
    this.dirty.clear();
  }

  loadFromStorage() {
    this.cache.clear();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(DB_PREFIX)) {
        const name = key.slice(DB_PREFIX.length);
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            this.cache.set(name, JSON.parse(raw));
          }
        } catch {
          /* skip corrupt data */
        }
      }
    }
  }
}

// ─── 主数据库类 ──────────────────────────────────────

export class NightcatDatabase {
  private db: any = null;
  private tauri = isTauriEnv();
  private ready = false;
  private browser = new BrowserTableStore();
  private dbName: string;

  constructor(dbName = "nightcat.db") {
    this.dbName = dbName;
  }

  /** 数据库是否已就绪 */
  get isReady(): boolean {
    return this.ready;
  }

  /** 是否运行在 Tauri 桌面环境 */
  get isTauri(): boolean {
    return this.tauri;
  }

  /**
   * 初始化数据库连接并执行迁移。
   * Tauri 环境：连接 SQLite 文件。
   * 浏览器环境：从 localStorage 加载已有表数据。
   */
  async initialize(): Promise<void> {
    if (this.ready) return;

    if (this.tauri) {
      const { default: TauriDb } = await import("@tauri-apps/plugin-sql");
      this.db = await TauriDb.load(`sqlite:${this.dbName}`);
    } else {
      this.browser.loadFromStorage();
    }

    await this.runMigrations();
    this.ready = true;
  }

  // ─── 迁移系统 ─────────────────────────────────

  /**
   * 获取已应用的迁移版本列表
   */
  private async getAppliedVersions(): Promise<number[]> {
    if (this.tauri) {
      try {
        const rows: { version: number }[] = await this.db.select(
          "SELECT version FROM migrations ORDER BY version"
        );
        return rows.map((r) => r.version);
      } catch {
        // migrations 表可能还不存在
        return [];
      }
    }

    const meta = this.browser.select("__meta");
    return (meta[0]?.migrations as number[]) ?? [];
  }

  /**
   * 记录已应用的迁移
   */
  private async recordMigration(version: number, name: string) {
    const now = new Date().toISOString();
    if (this.tauri) {
      await this.db.execute(
        "INSERT INTO migrations (version, name, applied_at) VALUES ($1, $2, $3)",
        [version, name, now]
      );
    } else {
      let meta = this.browser.select("__meta");
      if (meta.length === 0) {
        this.browser.insert("__meta", { migrations: [version] });
      } else {
        meta[0].migrations = [...(meta[0].migrations || []), version];
        this.browser.markDirty("__meta");
      }
    }
  }

  /**
   * 运行所有待执行的迁移
   */
  async runMigrations(): Promise<void> {
    if (this.tauri) {
      // 确保 migrations 表存在（最基础的表必须先建）
      try {
        await this.db.execute(
          "CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)"
        );
      } catch {
        // ignore
      }
    }

    const applied = await this.getAppliedVersions();

    for (const migration of MIGRATIONS) {
      if (applied.includes(migration.version)) continue;

      for (const sql of migration.up) {
        if (this.tauri) {
          await this.db.execute(sql);
        } else {
          // 浏览器模式：从 CREATE TABLE 提取表名
          const match = sql.match(
            /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i
          );
          if (match) {
            this.browser.createTable(match[1]);
          }
        }
      }

      await this.recordMigration(migration.version, migration.name);
    }

    if (!this.tauri) {
      this.browser.flush();
    }
  }

  // ─── 基本查询 ─────────────────────────────────

  /**
   * 执行 SQL 查询（SELECT），返回结果行数组。
   * 浏览器模式：使用简化的 mock 查询。
   */
  async select<T = Record<string, any>>(
    sql: string,
    params?: any[]
  ): Promise<T[]> {
    if (!this.ready) throw new Error("Database not initialized");

    if (this.tauri) {
      return await (this.db.select as (sql: string, params?: any[]) => Promise<T[]>)(sql, params);
    }

    return this.browserSelect<T>(sql, params) as T[];
  }

  /**
   * 执行 SQL（INSERT/UPDATE/DELETE/CREATE）。
   * 浏览器模式：使用简化的 mock 执行。
   */
  async execute(sql: string, params?: any[]): Promise<QueryResult> {
    if (!this.ready) throw new Error("Database not initialized");

    if (this.tauri) {
      return await this.db.execute(sql, params);
    }

    return this.browserExecute(sql, params);
  }

  /** 关闭数据库连接 */
  async close(): Promise<void> {
    if (this.tauri && this.db) {
      // Tauri plugin-sql 没有显式的 close，但可以置空引用
      this.db = null;
    } else {
      this.browser.flush();
    }
    this.ready = false;
  }

  /** 强制刷入持久化存储（浏览器模式） */
  flush() {
    if (!this.tauri) {
      this.browser.flush();
    }
  }

  // ─── 浏览器模式 SQL mock ──────────────────────

  /**
   * 从 SQL 中提取表名
   */
  private parseTableName(sql: string): string | null {
    const patterns = [
      /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+(\w+)/i,
      /SELECT\s+.*?\s+FROM\s+(\w+)/i,
      /UPDATE\s+(\w+)/i,
      /DELETE\s+FROM\s+(\w+)/i,
    ];
    for (const p of patterns) {
      const m = sql.match(p);
      if (m) return m[1];
    }
    return null;
  }

  /**
   * 从 SQL 中提取列名（用于 INSERT）
   */
  private parseInsertColumns(sql: string): string[] | null {
    const m = sql.match(/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+\w+\s*\(([^)]+)\)/i);
    if (!m) return null;
    return m[1].split(",").map((c) => c.trim());
  }

  /**
   * 从 SQL 中提取占位符数量
   */

  /**
   * 浏览器模式 SELECT mock
   */
  private browserSelect<T>(
    sql: string,
    _params?: any[]
  ): T[] {
    // CREATE TABLE 语句返回空
    if (/^\s*CREATE\s+TABLE/i.test(sql)) return [] as T[];

    const tableName = this.parseTableName(sql);
    if (!tableName) return [] as T[];

    const rows = this.browser.getTable(tableName);
    if (!rows) return [] as T[];

    // 简单分页支持
    const limitMatch = sql.match(/\s+LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
    const limit = limitMatch ? parseInt(limitMatch[1], 10) : undefined;
    const offset = limitMatch && limitMatch[2] ? parseInt(limitMatch[2], 10) : 0;

    let result = [...rows];

    // ORDER BY 支持
    const orderMatch = sql.match(/\s+ORDER\s+BY\s+(\w+)\s+(ASC|DESC)?/i);
    if (orderMatch) {
      const col = orderMatch[1];
      const dir = (orderMatch[2] || "ASC").toUpperCase();
      result.sort((a, b) => {
        if (dir === "DESC") return b[col] > a[col] ? 1 : -1;
        return a[col] > b[col] ? 1 : -1;
      });
    }

    // WHERE 支持（简化：仅支持 AND 连接的 = 条件）
    const whereMatch = sql.match(/\s+WHERE\s+(.+?)(?:\s+ORDER\s+BY|\s+LIMIT|\s*$)/i);
    if (whereMatch) {
      const conditions = whereMatch[1].split(/\s+AND\s+/i);
      result = result.filter((row) => {
        return conditions.every((cond) => {
          // 支持 param($N) 和 literal
          const eqMatch = cond.match(/(\w+)\s*=\s*(\$\d+|'[^']*')/);
          if (!eqMatch) return true;
          const [, col, val] = eqMatch;
          const strVal = val.startsWith("'") ? val.slice(1, -1) : val; // 简化
          return String(row[col]) === strVal;
        });
      });
    }

    // LIMIT / OFFSET
    if (offset > 0) result = result.slice(offset);
    if (limit !== undefined) result = result.slice(0, limit);

    return result as T[];
  }

  /**
   * 浏览器模式 EXECUTE mock
   */
  private browserExecute(
    sql: string,
    params?: any[]
  ): QueryResult {
    // CREATE TABLE
    if (/^\s*CREATE\s+TABLE/i.test(sql)) {
      const match = sql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i
      );
      if (match) {
        this.browser.createTable(match[1]);
      }
      return { rowsAffected: 0 };
    }

    // INSERT
    if (/^\s*INSERT/i.test(sql)) {
      const tableName = this.parseTableName(sql);
      const columns = this.parseInsertColumns(sql);
      if (tableName && columns && params) {
        const row: Record<string, any> = {};
        columns.forEach((col, i) => {
          row[col] = params[i];
        });
        return this.browser.insert(tableName, row);
      }
      return { rowsAffected: 0 };
    }

    // UPDATE
    if (/^\s*UPDATE/i.test(sql)) {
      const tableName = this.parseTableName(sql);
      if (!tableName) return { rowsAffected: 0 };

      // 解析 SET 子句
      const setMatch = sql.match(/SET\s+(.+?)(?:\s+WHERE|\s*$)/i);
      if (!setMatch) return { rowsAffected: 0 };

      const sets = setMatch[1].split(",").map((s) => s.trim());
      const setData: Record<string, any> = {};
      let paramIdx = 0;

      for (const s of sets) {
        const m = s.match(/(\w+)\s*=\s*(\$\d+)/);
        if (m && params) {
          setData[m[1]] = params[paramIdx++];
        }
      }

      // 解析 WHERE
      const whereMatch = sql.match(/\s+WHERE\s+(.+)$/i);
      const whereFn = whereMatch
        ? (row: any) => {
            const conds = whereMatch[1].split(/\s+AND\s+/i);
            let idx = paramIdx;
            return conds.every((cond) => {
              const m = cond.match(/(\w+)\s*=\s*(\$\d+)/);
              if (!m) return true;
              return params ? String(row[m[1]]) === String(params[idx++]) : true;
            });
          }
        : () => true;

      return this.browser.update(tableName, setData, whereFn);
    }

    // DELETE
    if (/^\s*DELETE/i.test(sql)) {
      const tableName = this.parseTableName(sql);
      if (!tableName) return { rowsAffected: 0 };

      const whereMatch = sql.match(/\s+WHERE\s+(.+)$/i);
      const whereFn = whereMatch
        ? (row: any) => {
            const conds = whereMatch[1].split(/\s+AND\s+/i);
            return conds.every((cond) => {
              const m = cond.match(/(\w+)\s*=\s*(\$\d+|'[^']*')/);
              if (!m) return true;
              const val = m[2].startsWith("'")
                ? m[2].slice(1, -1)
                : params?.[parseInt(m[2].slice(1)) - 1];
              return String(row[m[1]]) === String(val);
            });
          }
        : () => true;

      return this.browser.delete(tableName, whereFn);
    }

    return { rowsAffected: 0 };
  }

  // ─── 高级辅助方法 ─────────────────────────────

  /** 获取项目配置项 */
  async getConfig(key: string): Promise<string | null> {
    const rows = await this.select<{ value: string }>(
      "SELECT value FROM project_config WHERE key = $1",
      [key]
    );
    return rows.length > 0 ? rows[0].value : null;
  }

  /** 设置项目配置项 */
  async setConfig(key: string, value: string): Promise<void> {
    const now = new Date().toISOString();
    await this.execute(
      "INSERT OR REPLACE INTO project_config (key, value, updated_at) VALUES ($1, $2, $3)",
      [key, value, now]
    );
  }

  /** 写入审计日志 */
  async writeAuditLog(
    action: string,
    entityType: string,
    entityId?: string,
    detail?: Record<string, any>,
    chapterNumber?: number
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.execute(
      `INSERT INTO audit_log (action, entity_type, entity_id, detail, chapter_number, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        action,
        entityType,
        entityId ?? null,
        detail ? JSON.stringify(detail) : null,
        chapterNumber ?? null,
        now,
      ]
    );
  }

  /** 获取最近的审计日志 */
  async getRecentAuditLogs(limit = 50): Promise<any[]> {
    return await this.select(
      "SELECT * FROM audit_log ORDER BY created_at DESC LIMIT $1",
      [limit]
    );
  }

  /** 清空所有数据（重置） */
  async clearAll(): Promise<void> {
    const tables = [
      "project_config",
      "volumes",
      "chapters",
      "calendar",
      "timeline_events",
      "chapter_mapping",
      "time_jumps",
      "causality_nodes",
      "causality_edges",
      "characters",
      "character_state_history",
      "character_relationships",
      "foreshadowings",
      "world_hard_rules",
      "world_soft_rules",
      "world_setting_locks",
      "audit_log",
    ];

    if (this.tauri) {
      for (const t of tables) {
        await this.db.execute(`DELETE FROM ${t}`);
      }
    } else {
      for (const t of tables) {
        this.browser.delete(t, () => true);
      }
      this.browser.flush();
    }
  }
}

// ─── 单例工厂 ────────────────────────────────────────

let _dbInstance: NightcatDatabase | null = null;

export function useDatabase(dbName?: string): NightcatDatabase {
  if (!_dbInstance) {
    _dbInstance = new NightcatDatabase(dbName);
  }
  return _dbInstance;
}

export function resetDatabase() {
  if (_dbInstance) {
    _dbInstance.close();
    _dbInstance = null;
  }
}
