/**
 * 伏笔生命周期 — 伏笔追踪、状态管理、回收调度
 *
 * @see 开发执行计划.md 4.1 — types/foreshadowing.ts
 */

import type { DateCoordinate } from "./timeline";

/**
 * 伏笔状态
 */
export type ForeshadowingStatus =
  | "active"
  | "strengthened"
  | "ready"
  | "recovered"
  | "abandoned";

/**
 * 单个伏笔条目
 */
export interface ForeshadowingItem {
  id: string;
  creation: {
    chapter: number;
    date?: DateCoordinate;
    originalText: string;
    intent: string;
  };
  status: ForeshadowingStatus;
  recoveryPlan?: {
    plannedVolume: number;
    plannedChapter?: number;
    plannedMethod: string;
    prerequisites: string[];
  };
  network: {
    relatedForeshadowings: string[];
    relatedCharacters: string[];
    relatedCausalityNodes: string[];
  };
  lastMentionedChapter: number;
}

/**
 * 伏笔数据库
 */
export interface ForeshadowingDB {
  foreshadowings: ForeshadowingItem[];
  activeQueue: string[];
}

/**
 * 伏笔回收优先级队列项
 */
export interface RecoveryQueueItem {
  foreshadowingId: string;
  urgencyScore: number;
  deadlineChapter: number;
}
