/**
 * IndexedDB 键值存储封装
 *
 * 作为 LocalFS 浏览器降级模式的持久化后端。
 * - 内存缓存 + IndexedDB 双写（读操作从缓存直接返回，写操作异步落盘）
 * - 容量远超 localStorage（通常可达数百 MB 甚至 GB 级）
 */

const DB_NAME = "nightcat-fs";
const STORE_NAME = "kv";
const DB_VERSION = 1;

export class IDBStorage {
  private db: IDBDatabase | null = null;
  /** 内存缓存：所有读操作直接走缓存，写操作同时写入缓存和 IndexedDB */
  private cache = new Map<string, string>();
  private initPromise: Promise<void> | null = null;
  private _ready = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWrites = new Map<string, string>();

  get ready(): boolean {
    return this._ready;
  }

  /** 初始化：打开 IndexedDB 并将已有数据全部加载到内存缓存 */
  async init(): Promise<void> {
    if (this._ready) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = async () => {
        this.db = request.result;

        // 将所有数据加载到内存缓存
        try {
          await this.loadAllToCache();
          this._ready = true;
          resolve();
        } catch (e) {
          reject(e);
        }
      };

      request.onerror = () => {
        reject(request.error);
      };
    });

    return this.initPromise;
  }

  /** 从 IndexedDB 读取全部数据到内存缓存 */
  private async loadAllToCache(): Promise<void> {
    if (!this.db) return;
    this.cache.clear();

    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.openCursor();

      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          this.cache.set(cursor.key as string, cursor.value as string);
          cursor.continue();
        } else {
          resolve();
        }
      };

      request.onerror = () => reject(request.error);
    });
  }

  /** 同步读取（从内存缓存） */
  getItem(key: string): string | null {
    return this.cache.get(key) ?? null;
  }

  /** 同步写入（内存缓存 + 调度 IndexedDB 落盘） */
  setItem(key: string, value: string): void {
    this.cache.set(key, value);
    this.pendingWrites.set(key, value);
    this.scheduleFlush();
  }

  /** 同步删除（内存缓存 + 调度 IndexedDB 落盘） */
  removeItem(key: string): void {
    this.cache.delete(key);
    this.pendingWrites.set(key, "__DELETE__");
    this.scheduleFlush();
  }

  /** 获取所有键（同步，从内存缓存） */
  keys(): string[] {
    return Array.from(this.cache.keys());
  }

  /** 获取所有值（同步，从内存缓存） */
  entries(): [string, string][] {
    return Array.from(this.cache.entries());
  }

  /** 清空所有数据（同步内存 + 异步 IndexedDB） */
  clear(): void {
    this.cache.clear();
    // 标记所有当前键为删除
    if (this.db) {
      const tx = this.db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.clear();
    }
  }

  /** 缓存中的条目数 */
  get size(): number {
    return this.cache.size;
  }

  /** 调度 IndexedDB 写入（防抖 100ms） */
  private scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 100);
  }

  /** 将待处理的写入批量刷入 IndexedDB */
  private async flush(): Promise<void> {
    this.flushTimer = null;
    if (!this.db || this.pendingWrites.size === 0) return;

    const batch = new Map(this.pendingWrites);
    this.pendingWrites.clear();

    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);

      for (const [key, value] of batch) {
        if (value === "__DELETE__") {
          store.delete(key);
        } else {
          store.put(value, key);
        }
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /** 强制刷入所有待处理写入 */
  async flushNow(): Promise<void> {
    if (this.pendingWrites.size > 0) {
      await this.flush();
    }
  }

  /** 关闭数据库连接 */
  close(): void {
    if (this.db) {
      this.flushNow().catch(() => {});
      this.db.close();
      this.db = null;
    }
    this._ready = false;
    this.initPromise = null;
  }
}
