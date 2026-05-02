/**
 * 世界观记忆 — 硬规则、软规则、设定锁
 *
 * @see 开发执行计划.md 4.1 — types/world.ts
 */

/**
 * 硬规则分类
 */
export type HardRuleCategory = "magic" | "physics" | "biology" | "society";

/**
 * 软规则分类
 */
export type SoftRuleCategory = "history" | "geography" | "culture";

/**
 * 世界硬规则（不可违反）
 */
export interface HardRule {
  id: string;
  category: HardRuleCategory;
  rule: string;
  exceptions: string[];
}

/**
 * 世界软规则（可揭示真相）
 */
export interface SoftRule {
  id: string;
  category: SoftRuleCategory;
  currentBelief: string;
  truth: string;
  revealedAt?: number;
  revealPrerequisites: string[];
}

/**
 * 设定锁变更记录
 */
export interface SettingLockChange {
  at: number;
  from: string;
  to: string;
}

/**
 * 设定锁（锁定后不再更改的设定）
 */
export interface SettingLock {
  id: string;
  element: string;
  lockedAt: number;
  mutable: boolean;
  changeLog: SettingLockChange[];
}

/**
 * 世界观管理器
 */
export interface WorldCanon {
  hardRules: HardRule[];
  softRules: SoftRule[];
  settingLocks: SettingLock[];
}
