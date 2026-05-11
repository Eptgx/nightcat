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

// ─── 新增：阶梯式记忆压缩类型 ────────────────────────────

/**
 * 单个 batch 的压缩状态
 */
export type BatchCompressStatus = "pending" | "compressing" | "done" | "error";

/**
 * 每 10 章为一个 batch 的压缩记忆
 */
export interface BatchCompressedMemory {
  batchId: string;           // "batch-01"
  chapterRange: [number, number]; // [1, 10]
  volumeId: string;          // 所属卷 ID
  volumeNumber: number;      // 所属卷号
  compressedAt: string;
  status: BatchCompressStatus;
  error?: string;
  // AI 浓缩后的结构化记忆
  characters: string;        // 角色动态摘要（JSON 字符串）
  events: string;            // 事件动态摘要（JSON 字符串）
  summary: string;           // 章节摘要浓缩
  foreshadowing: string;     // 伏笔追踪摘要
}

/**
 * 卷级压缩记忆
 */
export interface VolumeCompressedMemory {
  volumeId: string;
  volumeNumber: number;
  compressedAt: string;
  batchIds: string[];        // 该卷包含的 batch ID 列表
  status: BatchCompressStatus;
  error?: string;
  // AI 浓缩后的卷级记忆
  overallSummary: string;    // 整卷剧情概要
  characterArcs: string;     // 角色成长弧光
  keyEvents: string;         // 关键事件链
  causalGraph: string;       // 因果图摘要
  worldSettings: string;     // 世界观设定
}

/**
 * 压缩配置
 */
export interface MemoryCompressionConfig {
  mode: "auto" | "manual";
  autoCompressOnExtract: boolean;  // 提取后自动检测并压缩
  batchSize: number;               // 每批章节数（默认 10）
}

/**
 * 压缩进度信息
 */
export interface CompressionProgress {
  active: boolean;
  type: "batch" | "volume";
  id: string;               // batch-01 或 volume-001
  label: string;            // "压缩第1~10章记忆"
  percent: number;          // 0-100
  step: string;             // 当前步骤描述
  currentStep: number;      // 当前步骤索引
  totalSteps: number;       // 总步骤数
  stepList: string[];       // 所有步骤名称列表
  error?: string;
}
