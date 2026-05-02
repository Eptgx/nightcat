/**
 * DataMigrator — localStorage → SQLite 数据迁移工具
 *
 * 负责将现有 localStorage 中的数据一次性迁移到 SQLite。
 * 迁移过程可追溯、可回滚，且幂等（已迁移的 key 不会重复迁移）。
 *
 * @see SQLite迁移执行计划.md 4.1.3
 */

import { useDatabaseService } from "./database-service";

// ─── 类型 ─────────────────────────────────────────

export interface MigrationRecord {
  key: string; // localStorage key
  targetKey: string; // SQLite project_config key
  migratedAt: string;
  size: number;
  success: boolean;
}

export interface MigrationResult {
  total: number;
  migrated: number;
  failed: number;
  skipped: number;
  records: MigrationRecord[];
}

// ─── 迁移映射表 ───────────────────────────────────

/**
 * 定义所有需要从 localStorage 迁移到 SQLite 的 key 映射。
 * key: localStorage 中的 key
 * targetKey: SQLite project_config 表中的 key（默认同 localStorage key）
 */
export interface MigrationEntry {
  lsKey: string; // localStorage key
  dbKey?: string; // SQLite key（默认同 lsKey）
}

// ─── 迁移器 ───────────────────────────────────────

export class DataMigrator {
  private svc = useDatabaseService();
  private metaKey = "_nightcat_migration_meta";

  // ─── 元数据管理 ───────────────────────────────

  /** 获取已完成的迁移记录 */
  private async getMeta(): Promise<MigrationRecord[]> {
    const raw = await this.svc.getItem(this.metaKey);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as MigrationRecord[];
    } catch {
      return [];
    }
  }

  /** 保存迁移记录 */
  private async saveMeta(records: MigrationRecord[]): Promise<void> {
    await this.svc.setItem(this.metaKey, JSON.stringify(records));
  }

  /** 检查某个 key 是否已迁移 */
  private async isMigrated(lsKey: string): Promise<boolean> {
    const meta = await this.getMeta();
    return meta.some((r) => r.key === lsKey);
  }

  /** 标记一个 key 为已迁移 */
  private async markMigrated(
    lsKey: string,
    targetKey: string,
    size: number,
    success: boolean
  ): Promise<void> {
    const meta = await this.getMeta();
    meta.push({
      key: lsKey,
      targetKey,
      migratedAt: new Date().toISOString(),
      size,
      success,
    });
    await this.saveMeta(meta);
  }

  // ─── 单个 key 迁移 ────────────────────────────

  /**
   * 将单个 localStorage key 迁移到 SQLite。
   *
   * @param lsKey  localStorage 中的 key
   * @param dbKey  SQLite 中的 key（默认同 lsKey）
   * @returns 是否实际执行了迁移（false=已迁移过或无数据）
   */
  async migrateKey(lsKey: string, dbKey?: string): Promise<boolean> {
    const targetKey = dbKey ?? lsKey;

    // 已迁移过 → 跳过
    if (await this.isMigrated(lsKey)) return false;

    // 读取 localStorage
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(lsKey);
    } catch {
      /* localStorage 不可用时忽略 */
    }
    if (raw === null) return false;

    // 写入 SQLite
    try {
      await this.svc.setItem(targetKey, raw);
      await this.markMigrated(lsKey, targetKey, raw.length, true);
      return true;
    } catch (err) {
      console.error(`[DataMigrator] 迁移失败: ${lsKey}`, err);
      await this.markMigrated(lsKey, targetKey, raw.length, false);
      return false;
    }
  }

  // ─── 批量迁移 ─────────────────────────────────

  /**
   * 执行批量迁移。
   *
   * @param entries 迁移条目列表
   * @returns 迁移结果统计
   */
  async migrateBatch(entries: MigrationEntry[]): Promise<MigrationResult> {
    const result: MigrationResult = {
      total: entries.length,
      migrated: 0,
      failed: 0,
      skipped: 0,
      records: [],
    };

    for (const entry of entries) {
      if (await this.isMigrated(entry.lsKey)) {
        result.skipped++;
        continue;
      }

      const ok = await this.migrateKey(entry.lsKey, entry.dbKey);
      if (ok) {
        result.migrated++;
      } else {
        // 区分失败和跳过
        try {
          const raw = localStorage.getItem(entry.lsKey);
          if (raw !== null) {
            result.failed++;
          } else {
            result.skipped++;
          }
        } catch {
          result.skipped++;
        }
      }
    }

    // 收集本次迁移记录
    result.records = await this.getMeta();
    return result;
  }

  // ─── 回滚 ─────────────────────────────────────

  /**
   * 回滚指定 key 的迁移：从 SQLite 删除数据并移除迁移标记。
   */
  async rollbackKey(lsKey: string): Promise<boolean> {
    const meta = await this.getMeta();
    const record = meta.find((r) => r.key === lsKey);
    if (!record) return false;

    try {
      await this.svc.removeItem(record.targetKey);
      const filtered = meta.filter((r) => r.key !== lsKey);
      await this.saveMeta(filtered);
      return true;
    } catch (err) {
      console.error(`[DataMigrator] 回滚失败: ${lsKey}`, err);
      return false;
    }
  }

  /**
   * 回滚所有迁移：清空 SQLite 中迁移的数据并移除所有标记。
   */
  async rollbackAll(): Promise<boolean> {
    const meta = await this.getMeta();
    let allOk = true;

    for (const record of meta) {
      try {
        await this.svc.removeItem(record.targetKey);
      } catch {
        allOk = false;
      }
    }

    await this.svc.removeItem(this.metaKey);
    return allOk;
  }

  // ─── 查询 ─────────────────────────────────────

  /** 获取所有迁移记录 */
  async getMigrationRecords(): Promise<MigrationRecord[]> {
    return this.getMeta();
  }

  /** 获取迁移统计概览 */
  async getMigrationSummary(): Promise<{
    total: number;
    success: number;
    failed: number;
    totalSizeBytes: number;
  }> {
    const meta = await this.getMeta();
    return {
      total: meta.length,
      success: meta.filter((r) => r.success).length,
      failed: meta.filter((r) => !r.success).length,
      totalSizeBytes: meta.reduce((sum, r) => sum + r.size, 0),
    };
  }

  /** 获取所有 `nightcat-` 开头的 localStorage key */
  getLocalStorageNightcatKeys(): string[] {
    const keys: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("nightcat-")) {
          keys.push(key);
        }
      }
    } catch {
      /* ignore */
    }
    return keys.sort();
  }
}

// ─── 单例工厂 ────────────────────────────────────

let _instance: DataMigrator | null = null;

export function useDataMigrator(): DataMigrator {
  if (!_instance) {
    _instance = new DataMigrator();
  }
  return _instance;
}

export function resetDataMigrator() {
  _instance = null;
}
