/**
 * Layer 2 后台自动校验引擎
 *
 * 时间跳跃检测、角色状态突变检测、伏笔提及检测、场景结束检测、空闲处理
 *
 * @see 开发执行计划.md 6.2 节
 */

import { generateIssueId } from "../types/validation";
import type { ValidationIssue } from "../types/validation";
import type { Layer2Config } from "../stores/validation";
import type { TimelineManager } from "../types/timeline";
import type { CharacterProfile } from "../types/character";
import type { ForeshadowingItem } from "../types/foreshadowing";
import type { DateCoordinate } from "../types/timeline";

// ─── 入口上下文 ──────────────────────────────────────

export interface Layer2CheckContext {
  config: Layer2Config;
  text: string;
  currentChapter: number;
  timeline: TimelineManager;
  characters: CharacterProfile[];
  activeForeshadowings: ForeshadowingItem[];
}

// ─── 主入口 ───────────────────────────────────────────

export function runLayer2Checks(context: Layer2CheckContext): ValidationIssue[] {
  if (!context.config.enabled) return [];

  const issues: ValidationIssue[] = [];

  issues.push(...detectTimelineJump(context.timeline, context.currentChapter));
  issues.push(...detectCharacterStateMutation(context.characters, context.currentChapter));
  issues.push(...checkForgottenForeshadowings(context.activeForeshadowings, context.currentChapter, context.text));

  return issues;
}

// ─── 时间跳跃检测 ─────────────────────────────────────

/** 将 DateCoordinate 转为可比较的总天数 */
function dateToDaysExact(d: DateCoordinate, months: string[]): number {
  const monthIndex = months.indexOf(d.month);
  const m = monthIndex >= 0 ? monthIndex : 0;
  return d.year * 360 + m * 30 + d.day;
}

function formatDateShort(d: DateCoordinate): string {
  return `${d.era} ${d.year}年${d.month}${d.day}日`;
}

export function detectTimelineJump(
  timeline: TimelineManager,
  currentChapter: number
): ValidationIssue[] {
  if (currentChapter <= 1) return [];

  const currentMapping = timeline.chapterMapping.find((m) => m.chapterNumber === currentChapter);
  const prevMapping = timeline.chapterMapping.find(
    (m) => m.chapterNumber === currentChapter - 1
  );

  if (!currentMapping || !prevMapping) return [];

  const months = timeline.calendar.months;
  const daysCurrent = dateToDaysExact(currentMapping.date, months);
  const daysPrev = dateToDaysExact(prevMapping.date, months);
  const gapDays = daysCurrent - daysPrev;

  // 已记录的时间跳跃直接跳过
  const hasJumpRecord = timeline.timeJumps.some(
    (tj) => tj.chapter === currentChapter
  );
  if (hasJumpRecord) return [];

  // 短于 3 个月的间隔不告警
  if (gapDays <= 90) return [];

  const gapMonths = Math.round(gapDays / 30);

  return [
    {
      id: generateIssueId(),
      severity: gapMonths >= 12 ? "warning" : "info",
      layer: "layer2",
      dimension: "timeline",
      title: `时间跳跃：第 ${prevMapping.chapterNumber} 章 → 第 ${currentChapter} 章`,
      description: `从 ${formatDateShort(prevMapping.date)} 跳跃到 ${formatDateShort(currentMapping.date)}，间隔约 ${gapMonths} 个月`,
      suggestion: "建议在时间轴面板中添加时间跳跃记录，明确跳跃原因。",
      location: { chapter: currentChapter },
      timestamp: Date.now(),
      dismissed: false,
    },
  ];
}

// ─── 角色状态突变检测 ─────────────────────────────────

export function detectCharacterStateMutation(
  characters: CharacterProfile[],
  currentChapter: number
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const char of characters) {
    if (!char.currentState) continue;

    const lastSnapshot =
      char.stateHistory.length > 0
        ? char.stateHistory[char.stateHistory.length - 1]
        : null;

    // 没有历史快照时首次记录不告警
    if (!lastSnapshot) continue;

    // 同一章内的变化不告警（可能是实时更新）
    if (lastSnapshot.chapter === currentChapter) continue;

    const fieldsChanged: string[] = [];
    const current = char.currentState;

    if (lastSnapshot.state.physical !== current.physical) fieldsChanged.push("物理");
    if (lastSnapshot.state.mental !== current.mental) fieldsChanged.push("心理");
    if (lastSnapshot.state.social !== current.social) fieldsChanged.push("社会");
    if (lastSnapshot.state.knowledge !== current.knowledge) fieldsChanged.push("知识");

    // 少于 2 个维度变化时视为正常演变
    if (fieldsChanged.length < 2) continue;

    // 检查 lastSnapshot 到 currentChapter 之间是否有合理的更新间隔
    const chaptersSinceSnapshot = currentChapter - lastSnapshot.chapter;
    if (chaptersSinceSnapshot <= 1) continue;

    issues.push({
      id: generateIssueId(),
      severity: "warning",
      layer: "layer2",
      dimension: "character",
      title: `${char.name} 状态突变：${fieldsChanged.join("、")}`,
      description: `自第 ${lastSnapshot.chapter} 章以来，${char.name} 的 ${fieldsChanged.join("、")} 状态发生变化，但未记录触发事件。`,
      suggestion: "更新角色状态历史记录，添加状态变化的触发事件说明。",
      location: {
        chapter: currentChapter,
        entityId: char.id,
        entityType: "character",
      },
      timestamp: Date.now(),
      dismissed: false,
    });
  }

  return issues;
}

// ─── 伏笔提及检测 ─────────────────────────────────────

/** 从伏笔项中提取关键词用于文本匹配 */
function extractForeshadowingKeywords(f: ForeshadowingItem): string[] {
  const keywords: string[] = [];

  // 从原始文本中提取 2-4 字片段
  const textClean = f.creation.originalText.replace(
    /[，。！？、；：""''「」『』（）【】《》\s,./?;:'"!\-_]+/g,
    " "
  );
  const textParts = textClean.split(/\s+/).filter((s) => s.length >= 2);
  keywords.push(...textParts);

  // 从意图描述中提取
  const intentClean = f.creation.intent.replace(
    /[，。！？、；：""''「」『』（）【】《》\s,./?;:'"!\-_]+/g,
    " "
  );
  const intentParts = intentClean.split(/\s+/).filter((s) => s.length >= 2);
  keywords.push(...intentParts);

  // 如果原文本足够长，整体也作为关键词
  if (f.creation.originalText.length >= 4) {
    keywords.push(f.creation.originalText);
  }

  return [...new Set(keywords)];
}

export function checkForgottenForeshadowings(
  items: ForeshadowingItem[],
  currentChapter: number,
  text: string
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const activeItems = items.filter(
    (f) => f.status === "active" || f.status === "strengthened" || f.status === "ready"
  );

  for (const f of activeItems) {
    // 当前章节刚创建的伏笔无需检查
    if (f.creation.chapter === currentChapter) continue;

    const chaptersSinceMention = currentChapter - f.lastMentionedChapter;

    // 少于 3 章不告警
    if (chaptersSinceMention < 3) continue;

    // 检查关键词是否在当前文本中出现
    const keywords = extractForeshadowingKeywords(f);
    const mentioned = keywords.some((kw) => kw.length >= 2 && text.includes(kw));

    if (mentioned) continue;

    const severity = chaptersSinceMention >= 5 ? "warning" : "info";

    issues.push({
      id: generateIssueId(),
      severity,
      layer: "layer2",
      dimension: "foreshadowing",
      title: `伏笔待关注：${f.creation.intent.slice(0, 40)}`,
      description: `「${f.creation.intent}」自第 ${f.lastMentionedChapter} 章起已 ${chaptersSinceMention} 章未提及。`,
      suggestion: f.recoveryPlan?.plannedMethod || "考虑在本章中回应此伏笔，或调整状态。",
      location: {
        chapter: currentChapter,
        entityId: f.id,
        entityType: "foreshadowing",
      },
      timestamp: Date.now(),
      dismissed: false,
    });
  }

  return issues;
}

// ─── 场景结束检测 ─────────────────────────────────────

/** 检查文本中是否包含场景结束标记 */
export function detectSceneEnd(text: string): boolean {
  // 行级场景分隔符：--- 或 *** 或 ___ 单独成行
  const lineBreakRegex = /^[-—*_]{3,}\s*$/gm;
  if (lineBreakRegex.test(text)) return true;

  // 3 个以上连续换行
  if (/\n{3,}/.test(text)) return true;

  // 中文段落结束 + 双换行
  if (/[。！？」」]\n\n\n/.test(text)) return true;

  return false;
}

// ─── 空闲处理器 ───────────────────────────────────────

/**
 * 创建空闲检测处理器。
 * 每次调用 reset() 重置计时器，空闲 idleMs 毫秒后触发 fn。
 */
export function createIdleHandler(
  fn: () => void,
  idleMs: number
): { reset: () => void; clear: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function reset() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      fn();
      timer = null;
    }, idleMs);
  }

  function clear() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return { reset, clear };
}
