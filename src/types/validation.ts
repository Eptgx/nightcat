/**
 * 五维校验系统 — 校验结果类型定义
 *
 * 定义校验问题、校验报告、深度校验结果等运行时类型。
 *
 * @see 开发执行计划.md 5.5 节
 */

/**
 * 校验问题严重性
 */
export type ValidationSeverity = "error" | "warning" | "info";

/**
 * 校验层级
 */
export type ValidationLayer = "layer1" | "layer2" | "layer3";

/**
 * 校验问题来源维度
 */
export type ValidationDimension =
  | "character"
  | "timeline"
  | "causality"
  | "foreshadowing"
  | "world"
  | "ai";

/**
 * 单个校验问题
 */
export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  layer: ValidationLayer;
  dimension: ValidationDimension;
  title: string;
  description: string;
  suggestion?: string;
  location?: {
    chapter?: number;
    entityId?: string;
    entityType?: string;
  };
  timestamp: number;
  dismissed: boolean;
}

/**
 * 校验报告摘要统计
 */
export interface ValidationSummary {
  total: number;
  errors: number;
  warnings: number;
  infos: number;
  byDimension: Record<ValidationDimension, number>;
}

/**
 * 一次校验运行的结果报告
 */
export interface ValidationReport {
  id: string;
  layer: ValidationLayer;
  triggeredBy: "manual" | "auto" | "deep";
  startedAt: number;
  completedAt: number;
  durationMs: number;
  issueIds: string[];
  summary: ValidationSummary;
}

/**
 * 深度校验中的单角色校验结果
 */
export interface CharacterValidationResult {
  characterId: string;
  characterName: string;
  passed: boolean;
  violations: string[];
  suggestions: string[];
}

/**
 * 深度校验总结果
 */
export interface DeepValidationResult {
  startedAt: number;
  completedAt: number;
  characterResults: CharacterValidationResult[];
  overall: {
    passed: boolean;
    totalViolations: number;
    totalSuggestions: number;
  };
  aiSummary?: string;
}

/**
 * 生成唯一 ID
 */
let _idCounter = 0;
export function generateIssueId(): string {
  return `VI-${Date.now().toString(36).toUpperCase()}-${++_idCounter}`;
}

export function generateReportId(): string {
  return `VR-${Date.now().toString(36).toUpperCase()}-${++_idCounter}`;
}
