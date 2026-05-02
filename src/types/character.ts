/**
 * 角色记忆 — 角色宪法、状态机、历史快照
 *
 * @see 开发执行计划.md 4.1 — types/character.ts
 */

import type { DateCoordinate } from "./timeline";

/**
 * 角色宪法（不可变约束）
 */
export interface CharacterConstitution {
  corePrinciples: string[];
  fears: string[];
  drives: string[];
  moralConstraints: string[];
  voicePattern: string;
}

/**
 * 角色快照状态（可变层）
 */
export interface CharacterState {
  physical: string;
  mental: string;
  social: string;
  knowledge: string;
  possessions: string[];
  location?: string;
}

/**
 * 角色状态历史快照
 */
export interface StateSnapshot {
  chapter: number;
  date?: DateCoordinate;
  state: CharacterState;
  triggerEvent: string;
}

/**
 * 角色关系
 */
export interface CharacterRelation {
  targetId: string;
  targetName: string;
  relation: string;
}

/**
 * 角色完整档案
 */
export interface CharacterProfile {
  id: string;
  name: string;
  constitution?: CharacterConstitution;
  currentState?: CharacterState;
  stateHistory: StateSnapshot[];
  relationships: CharacterRelation[];
}

/**
 * 角色宪法校验结果
 */
export interface ConstitutionValidationResult {
  passed: boolean;
  violations: string[];
  suggestions: string[];
}
