/**
 * 分层压缩策略 — L0-L3 四层压缩与保留策略
 *
 * @see 开发执行计划.md 4.1 — types/compression.ts
 * @see 开发文档 6.1 节 — 双轨压缩策略
 */

/**
 * 压缩级别
 */
export type CompressionLevelType = 0 | 1 | 2 | 3;

/**
 * 压缩策略类型
 */
export type CompressionStrategyType =
  | "full"
  | "summary_plus_snippets"
  | "causal_snapshot"
  | "constitution_only";

/**
 * 片段保留规则
 */
export interface SnippetRules {
  keepForeshadowingOriginal: boolean;
  keepKeyDialogues: boolean;
  keepWorldRevelations: boolean;
  maxSnippetLength: number;
}

/**
 * 压缩策略
 */
export interface CompressionStrategy {
  type: CompressionStrategyType;
  snippetRules?: SnippetRules;
}

/**
 * 保留策略
 */
export interface RetentionPolicy {
  chapterRange: string; // 如 "1-20", "21-50", "51-100", "100+"
  queryMethod: "direct" | "index" | "causal_graph" | "constitution";
  reconstructable: number; // 还原度百分比
}

/**
 * 单层压缩配置
 */
export interface CompressionLevel {
  level: CompressionLevelType;
  name: string;
  triggerCondition: string;
  strategy: CompressionStrategy;
  retention: RetentionPolicy;
}

/**
 * 压缩引擎
 */
export interface CompressionEngine {
  levels: CompressionLevel[];
  currentRetentionWindow: number; // 当前保留的最近章节数
}

/**
 * 叙事单元类型（压缩触发条件）
 */
export type NarrativeUnitType =
  | "scene_transition"
  | "pov_switch"
  | "climax_end"
  | "volume_end"
  | "manual";

/**
 * 叙事单元触发器
 */
export interface NarrativeUnitTrigger {
  type: NarrativeUnitType;
  detect: (text: string) => boolean;
}

/**
 * 压缩历史记录
 */
export interface CompressionRecord {
  id: string;
  chapterNumber: number;
  compressedAt: string;
  fromLevel: CompressionLevelType;
  toLevel: CompressionLevelType;
  originalLength: number;
  compressedLength: number;
  snippetCount: number;
}

/**
 * 卷胶囊（整卷压缩后的汇总）
 */
export interface VolumeCapsule {
  volumeNumber: number;
  summary: string;
  keyEvents: string[];
  characterArcs: string[];
  causalSubgraph: string[];
  compressedAt: string;
}
