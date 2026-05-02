/**
 * 四要素提取 — 核心类型定义
 *
 * 本文件仅保留提取引擎相关的类型。
 * 五维记忆矩阵的各维度类型已拆分到独立文件：
 *   timeline.ts — 时间轴 / causality.ts — 因果图
 *   character.ts — 角色 / foreshadowing.ts — 伏笔
 *   world.ts — 世界观 / compression.ts — 压缩
 */

// ─── 四要素提取：角色动态 ──────────────────────────────────

export interface CharacterChange {
  physical?: { before: string; after: string };
  mental?: { before: string; after: string };
  social?: { before: string; after: string };
  knowledge?: { before: string; after: string };
}

export interface RelationshipChange {
  targetName: string;
  from: string;
  to: string;
}

export interface CharacterDynamics {
  characterId: string;
  name: string;
  changes: CharacterChange;
  triggerEvent?: string;
  relationshipChanges?: RelationshipChange[];
}

// ─── 四要素提取：事件动态 ──────────────────────────────────

export type EventType =
  | "scene"
  | "dialogue"
  | "battle"
  | "revelation"
  | "transition";

export interface EventDynamics {
  eventId: string;
  description: string;
  type: EventType;
  importance: number; // 1–10, >=7 为关键
  causes: string[];
  effects: string[];
  involvedCharacters: string[];
  location?: string;
}

// ─── 四要素提取：章节摘要 ──────────────────────────────────

export interface SceneSummary {
  sceneNumber: number;
  setting: string;
  action: string;
  emotionalTurn?: string;
}

export interface KeyDialogue {
  characters: string[];
  text: string;
  importance: number; // 1–10
}

export interface ChapterSummary {
  scenes: SceneSummary[];
  keyDialogues: KeyDialogue[];
  worldRevelations?: string[];
  overallSummary?: string;
}

// ─── 四要素提取：伏笔追踪 ──────────────────────────────────

export type ForeshadowingAction = "create" | "recover" | "strengthen";

export interface ForeshadowingTrack {
  action: ForeshadowingAction;
  id?: string;
  originalText?: string;
  intent?: string;
  plannedRecoveryVolume?: number;
  recoveryMethod?: string;
  newClues?: string;
}

// ─── 四要素提取：完整结果 ──────────────────────────────────

export interface ChapterElements {
  chapterId: string;
  chapterTitle: string;
  chapterNumber: number;
  characterDynamics: CharacterDynamics[];
  eventDynamics: EventDynamics[];
  chapterSummary: ChapterSummary;
  foreshadowing: ForeshadowingTrack[];
  extractedAt: string;
}

// ─── 章评记录 ──────────────────────────────────────────────

export interface ChapterReviewRecord {
  chapterNumber: number;
  chapterTitle: string;
  content: string;
  reviewedAt: string;
}

// ─── 大纲记录 ──────────────────────────────────────────────

export interface ChapterOutlineRecord {
  chapterNumber: number;
  chapterTitle: string;
  content: string;
  outlinedAt: string;
}

// ─── 提取引擎结果（含错误处理）────────────────────────────

export interface ExtractionResult {
  success: boolean;
  data?: ChapterElements;
  error?: string;
  rawResponse?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}
