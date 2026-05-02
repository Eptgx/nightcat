/**
 * Layer 1 本地实时校验引擎
 *
 * 标点匹配、角色名拼写、字数进度、输入防抖。
 *
 * @see 夜猫开发文档.md 10.4 节
 */

import { useEditorStore } from "../stores/editor";
import type { Layer1Config } from "../stores/validation";

// ─── 类型 ─────────────────────────────────────────────

export interface LocalIssue {
  type: "punctuation" | "character_name" | "word_count";
  severity: "error" | "warning" | "info";
  message: string;
  location?: { chapter?: number; line?: number; column?: number };
}

export interface LocalValidationResult {
  status: "pass" | "warn" | "error" | "disabled";
  issues: LocalIssue[];
}

// ─── 中文标点配对检查 ─────────────────────────────────

/** 标点配对定义：每种左括号对应的右括号 */
const PAIRS: [string, string, string][] = [
  ["「", "」", "中文引号"],
  ["『", "』", "中文双引号"],
  ["（", "）", "圆括号"],
  ["《", "》", "书名号"],
  ["【", "】", "方头括号"],
  ["“", "”", "双引号"],
  ["‘", "’", "单引号"],
];

const LEFT_SET = new Set(PAIRS.map((p) => p[0]));
const RIGHT_MAP = new Map(PAIRS.map((p) => [p[0], p[1]]));
const NAME_MAP = new Map(PAIRS.map((p) => [p[0], p[2]]));
const RIGHT_SET = new Set(PAIRS.map((p) => p[1]));

export function checkPunctuationPairs(text: string): LocalIssue[] {
  const issues: LocalIssue[] = [];

  // 按对名分组统计
  const leftCount = new Map<string, number>();
  const rightCount = new Map<string, number>();

  for (const [left] of PAIRS) {
    leftCount.set(left, 0);
    rightCount.set(left, 0);
  }

  const lines = text.split("\n");

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const stack: Array<{ char: string; col: number }> = [];

    for (let col = 0; col < line.length; col++) {
      const ch = line[col];

      if (LEFT_SET.has(ch)) {
        stack.push({ char: ch, col });
      } else if (RIGHT_SET.has(ch)) {
        // 找到这个右括号对应的左括号
        let matchedLeft: string | undefined;
        for (const [left, right] of PAIRS) {
          if (right === ch) {
            matchedLeft = left;
            break;
          }
        }
        if (!matchedLeft) continue;

        if (stack.length > 0) {
          const last = stack[stack.length - 1];
          // 检查是否匹配同一对
          if (last.char === matchedLeft) {
            stack.pop();
          } else {
            const name = NAME_MAP.get(last.char) ?? last.char;
            const expected = RIGHT_MAP.get(last.char) ?? "?";
            issues.push({
              type: "punctuation",
              severity: "warning",
              message: `第 ${lineIdx + 1} 行第 ${last.col + 1} 列：${name}「${last.char}」未正确闭合，期望「${expected}」但遇到「${ch}」`,
              location: { line: lineIdx + 1, column: last.col + 1 },
            });
            stack.pop();
            // 把当前右括号也处理掉
          }
        } else {
          leftCount.set(matchedLeft, (leftCount.get(matchedLeft) ?? 0) + 1);
          // 多出的右括号
          issues.push({
            type: "punctuation",
            severity: "error",
            message: `第 ${lineIdx + 1} 行第 ${col + 1} 列：多余的「${ch}」无对应左括号`,
            location: { line: lineIdx + 1, column: col + 1 },
          });
        }
      }
    }

    // 行末检查未闭合的左括号
    for (const item of stack) {
      const name = NAME_MAP.get(item.char) ?? item.char;
      const expected = RIGHT_MAP.get(item.char) ?? "?";
      issues.push({
        type: "punctuation",
        severity: "warning",
        message: `第 ${lineIdx + 1} 行第 ${item.col + 1} 列：${name}「${item.char}」缺少对应的「${expected}」`,
        location: { line: lineIdx + 1, column: item.col + 1 },
      });
    }
  }

  return issues;
}

// ─── 角色名拼写检查 ───────────────────────────────────

/**
 * 从文本中提取潜在的对话角色名。
 * 中文对话模式：在对话标记前找 2-3 字的潜在人名。
 */
function extractPotentialNames(text: string): string[] {
  const names: string[] = [];
  // 匹配 "XXX说"、"XXX道"、"XXX问" 等模式，XXX 为 2-4 个中文字符
  const pattern = /([一-鿿]{2,4})(?:说|道|问|喊|答|叫|骂|叹|劝|赞|喝道|问道|喊道|笑道|叹道|骂道|答道|叫道)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const name = match[1];
    // 过滤掉常见的非人名词
    if (
      !["一个", "这个", "那个", "什么", "怎么", "只有", "不是", "就是", "还是", "没有", "可以", "因为", "所以", "于是", "但是", "然而", "虽然", "如果", "他们", "她们", "它们", "我们", "你们", "大家", "有人", "无人", "只见", "突然", "然后", "后面", "前面", "上面", "下面", "里面", "外面", "旁边", "心中", "手里", "眼前", "身后", "头上", "脚下", "之间", "之中", "之外", "之内", "之后", "之前"].includes(name)
    ) {
      names.push(name);
    }
  }
  return names;
}

/**
 * 提取连续的引号对之间的内容，也检查引号前的名字
 */
function extractDialogNames(text: string): string[] {
  const names: string[] = [];
  // 匹配 "XXX：“内容”" 或 "XXX：「内容」" 模式
  const pattern = /([一-鿿]{2,4})[：:][「「"「『（(（]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const name = match[1];
    if (!["一个", "这个", "那个", "什么", "怎么", "只有", "不是", "就是", "还是", "没有", "可以", "因为", "所以", "于是", "但是", "然而", "虽然", "如果", "他们", "她们", "它们", "我们", "你们", "大家", "有人", "无人", "只见", "突然", "然后", "后面", "前面", "上面", "下面", "里面", "外面", "旁边", "心中", "手里", "眼前", "身后", "头上", "脚下", "之间", "之中", "之外", "之内", "之后", "之前"].includes(name)) {
      names.push(name);
    }
  }
  return names;
}

export function checkUnknownCharacterNames(
  text: string,
  knownNames: string[]
): LocalIssue[] {
  const issues: LocalIssue[] = [];

  if (knownNames.length === 0) {
    // 没有已知角色时跳过检查
    return issues;
  }

  const knownSet = new Set(knownNames);
  const knownLowerMap = new Map<string, string>();
  for (const name of knownNames) {
    knownLowerMap.set(name.toLowerCase(), name);
  }

  // 从文本中提取潜在的人名
  const potentialNames = [
    ...extractPotentialNames(text),
    ...extractDialogNames(text),
  ];

  // 去重
  const uniqueNames = [...new Set(potentialNames)];

  for (const name of uniqueNames) {
    const nameLower = name.toLowerCase();
    if (!knownSet.has(name) && !knownLowerMap.has(nameLower)) {
      // 检查是否是已知角色的相似拼写（模糊匹配）
      const similar = findSimilarName(name, knownNames);
      if (similar) {
        issues.push({
          type: "character_name",
          severity: "warning",
          message: `「${name}」与已知角色「${similar}」拼写相似，请确认是否正确`,
        });
      } else {
        issues.push({
          type: "character_name",
          severity: "info",
          message: `文本中出现「${name}」，不在已知角色库中，是否为新角色或拼写错误？`,
        });
      }
    }
  }

  // 检查已知角色是否在本章中被提及
  const visibleChars = new Set<string>();
  for (const name of knownNames) {
    if (text.includes(name)) {
      visibleChars.add(name);
    }
  }
  // 仅提示长时间未出现的角色（非强制）

  return issues;
}

/** 简单的相似名查找：公共前缀长度 >= 1 且 Levenshtein 距离小 */
function findSimilarName(
  name: string,
  knownNames: string[]
): string | null {
  for (const known of knownNames) {
    // 如果已知名包含新名，或新名包含已知名
    if (known.includes(name) || name.includes(known)) {
      return known;
    }
    // Levenshtein 距离 <= 1
    if (levenshtein(name, known) <= 1) {
      return known;
    }
    // 首字相同且长度相同
    if (name[0] === known[0] && name.length === known.length) {
      return known;
    }
  }
  return null;
}

function levenshtein(a: string, b: string): number {
  if (a.length < b.length) return levenshtein(b, a);
  if (b.length === 0) return a.length;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = a[i - 1] === b[j - 1] ? row[j - 1] : Math.min(row[j - 1] + 1, prev + 1, row[j] + 1);
      row[j - 1] = prev;
      prev = cur;
    }
    row[b.length] = prev;
  }
  return row[b.length];
}

// ─── 字数统计与目标 ───────────────────────────────────

export function countChineseWords(text: string): number {
  // 只统计中文字符（CJK 统一表意文字）
  const matches = text.match(/[一-鿿㐀-䶿豈-﫿]/g);
  return matches ? matches.length : 0;
}

export function countTotalChars(text: string): number {
  // 去除空格和空行的所有可见字符
  return text.replace(/\s/g, "").length;
}

export function getCurrentChapterTarget(): number {
  const editorStore = useEditorStore();
  // 使用每日目标作为字数参考，或按章节预期字数
  return editorStore.dailyGoal || 2000;
}

// ─── 输入防抖 ─────────────────────────────────────────

export function createDebouncedHandler(
  fn: () => void,
  delayMs: number
): { handle: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function handle() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      fn();
      timer = null;
    }, delayMs);
  }

  function cancel() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return { handle, cancel };
}

// ─── Layer 1 主校验入口 ───────────────────────────────

/**
 * 执行 Layer 1 本地实时校验的完整流程。
 *
 * @param text 编辑器当前文本（纯文本，去 HTML）
 * @param config Layer 1 配置
 * @param knownCharacterNames 已知角色名列表（从记忆矩阵获取）
 * @returns 校验结果
 */
export function runLayer1Validation(
  text: string,
  config: Layer1Config,
  knownCharacterNames: string[]
): LocalValidationResult {
  if (!config.enabled) {
    return { status: "disabled", issues: [] };
  }

  const issues: LocalIssue[] = [];

  // 1. 标点匹配检查
  if (config.punctuationCheck) {
    const punctIssues = checkPunctuationPairs(text);
    issues.push(...punctIssues);
  }

  // 2. 角色名拼写检查
  if (config.characterNameCheck) {
    const nameIssues = checkUnknownCharacterNames(text, knownCharacterNames);
    issues.push(...nameIssues);
  }

  // 3. 字数目标进度提醒
  if (config.wordCountAlertPercent > 0 && config.wordCountAlertPercent < 100) {
    const chineseCount = countChineseWords(text);
    const target = getCurrentChapterTarget();
    if (target > 0) {
      const percent = Math.round((chineseCount / target) * 100);
      if (percent >= config.wordCountAlertPercent) {
        const remaining = target - chineseCount;
        issues.push({
          type: "word_count",
          severity: percent >= 100 ? "info" : "info",
          message:
            percent >= 100
              ? `🎉 字数已达目标！当前 ${chineseCount} 字，超出 ${Math.abs(remaining)} 字`
              : `📊 字数已达目标的 ${percent}%（${chineseCount}/${target}），剩余 ${remaining} 字`,
        });
      }
    }
  }

  const hasError = issues.some((i) => i.severity === "error");
  return {
    status: issues.length === 0 ? "pass" : hasError ? "error" : "warn",
    issues,
  };
}
