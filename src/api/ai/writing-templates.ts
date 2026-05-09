/**
 * 固定写作提示词模板 + 精确记忆链
 *
 * 这些模板内容源自 deepseek_html_20260508_dc3db6.html，
 * 代码固定不可修改，用户只能编辑变量部分（小说类型、写作风格、标题字数）。
 */

// ─── 标点符号规则（固定不可修改）──────────────────────────────
export const FIXED_PUNCTUATION_RULES =
  `标点符号规则（硬性要求：每个自然段内，最多只能出现1个句号、感叹号或问号（句尾使用），段内其余需要停顿的地方，全部使用逗号，对话中"他说""她想"后面用逗号，对话内容末尾用句号/叹号/问号，禁止使用分号、顿号以外的冒号（除非引出对话），正确示例："他推开门，看见桌上放着一封信，信封已经泛黄，边角卷曲着，他拿起信，手指微微发抖，拆开后才读了一句，眼泪就掉了下来。"错误示例禁止这样："他推开门。看见桌上放着一封信。信封已经泛黄。边角卷曲着。他拿起信。手指微微发抖。"）禁止使用破折号"——"`;

// ─── 变量默认值（用户可在齿轮设置中修改）─────────────────────

/** 黄金开篇 · 写作风格（默认值） */
export const DEFAULT_GOLDEN_WRITING_STYLE = `白描写作手法，禁止生成任何比喻词（像，好像，彷佛，宛如，似乎，如同，如等所有比喻词），减少环境描写，对话占正文内容的35%，给角色加入情感（面部表情或动作或心里活动）。`;

/** 黄金开篇 · 章节标题 + 字数约束（默认值） */
export const DEFAULT_GOLDEN_TITLE_WORD = `生成章节标题（标题要吸引眼球，常见模式如"死局"、"觉醒"、"陷阱"、"光芒"等两到四字短语，不包含比喻），字数2000字以上，2200字以内（包含标点符号）。`;

/** 正文写作 · 写作风格（默认值） */
export const DEFAULT_BODY_WRITING_STYLE = `白描写作手法，禁止生成任何比喻词（像，好像，彷佛，宛如，似乎，如同，如等所有比喻词），减少环境描写，给角色加入情感（面部表情或动作或心里活动），对话占正文内容的35%。`;

/** 正文写作 · 标题 + 字数约束（默认值） */
export const DEFAULT_BODY_TITLE_WORD = `生成吸引眼球的章节标题（两到四字短语，如"死局"、"觉醒"、"陷阱"、"光芒"等，不包含比喻），字数2000字以上，2100字以内（包含标点符号）。`;

// ─── 精确记忆链 ──────────────────────────────────────

/**
 * 根据章节号生成记忆链前缀。
 * 逻辑与 deepseek_html_20260508_dc3db6.html 中的 getMemoryPrefix() 完全一致。
 *
 * - 第2章：仅引用第1章
 * - 第3-10章：引用第1章至第(n-1)章
 * - 第11章起：引入压缩块机制，每10章为一个块
 *
 * @param chapterNum 当前章节号（>= 2）
 */
export function getMemoryPrefix(chapterNum: number): string {
  const num = Math.floor(chapterNum);
  if (isNaN(num) || num < 2) return "";

  const blockIndex = Math.floor((num - 1) / 10); // 0:1-10, 1:11-20, 2:21-30...
  const blockStart = blockIndex * 10 + 1;

  // 第2章特殊
  if (num === 2) {
    return `根据第1章的记忆，第1章结尾的正文内容和第2章开头内容一定要紧密联系，保持剧情连贯（注意前后剧情矛盾），创作第2章小说正文。`;
  }
  // 第3-10章
  if (blockIndex === 0 && num >= 3 && num <= 10) {
    return `根据第1章至第${num - 1}章的记忆，第${num - 1}章结尾的正文内容和第${num}章开头内容一定要紧密联系，保持剧情连贯（注意前后剧情矛盾），创作第${num}章小说正文。`;
  }
  // 每个压缩块的首章 (11,21,31...)
  if (num === blockStart && num > 10) {
    const compressedBlocks: string[] = [];
    for (let b = 0; b < blockIndex; b++) {
      const startPrev = b * 10 + 1;
      const endPrev = (b + 1) * 10;
      compressedBlocks.push(`第${startPrev}章至第${endPrev}章的压缩记忆`);
    }
    const memoryStr = `根据${compressedBlocks.join("+")}`;
    const prevChap = num - 1;
    return `${memoryStr}，第${prevChap}章结尾的正文内容和第${num}章开头内容一定要紧密联系，保持剧情连贯（注意前后剧情矛盾），创作第${num}章小说正文。`;
  }
  // 非压缩块首章，且位于块内 (12-20, 22-30...)
  if (blockIndex >= 1 && num > blockStart) {
    const compressedParts: string[] = [];
    for (let b = 0; b < blockIndex; b++) {
      const startPrev = b * 10 + 1;
      const endPrev = (b + 1) * 10;
      compressedParts.push(`第${startPrev}章至第${endPrev}章的压缩记忆`);
    }
    const baseMemory = `根据${compressedParts.join("+")}`;
    const singleChapters: string[] = [];
    for (let i = blockStart; i <= num - 1; i++) {
      singleChapters.push(`第${i}章的记忆`);
    }
    const additional = singleChapters.join("+");
    const fullMemory = `${baseMemory}+${additional}`;
    const prevChap = num - 1;
    return `${fullMemory}，第${prevChap}章结尾的正文内容和第${num}章开头内容一定要紧密联系，保持剧情连贯（注意前后剧情矛盾），创作第${num}章小说正文。`;
  }
  // fallback
  return `根据第1章至第${num - 1}章的记忆，第${num - 1}章结尾的正文内容和第${num}章开头内容一定要紧密联系，保持剧情连贯（注意前后剧情矛盾），创作第${num}章小说正文。`;
}

// ─── 提示词构建器 ────────────────────────────────────

export interface GoldenOpeningVars {
  /** 小说类型，如「末世」「玄幻」「都市」（必填） */
  novelType: string;
  /** 用户灵感/创意（可选） */
  inspiration: string;
  /** 写作风格 */
  writingStyle: string;
  /** 章节标题 + 字数约束 */
  titleWord: string;
}

export interface BodyWritingVars {
  /** 写作风格 */
  writingStyle: string;
  /** 章节标题 + 字数约束 */
  titleWord: string;
}

/**
 * 构建黄金开篇提示词（第一章使用）
 * 模板固定，仅变量部分由用户填写
 */
export function buildGoldenOpeningPrompt(vars: GoldenOpeningVars): string {
  const inspirationSection = vars.inspiration.trim()
    ? `\n\n===== 用户灵感 =====\n${vars.inspiration.trim()}`
    : '';
  return `根据下列小说灵感，创作${vars.novelType}类型小说的黄金开篇第一章，必须要符合各大网文平台同类型爆款小说的开篇风格，${vars.writingStyle} ${FIXED_PUNCTUATION_RULES} ${vars.titleWord}${inspirationSection}`;
}

/**
 * 构建正文写作提示词（第二章起使用）
 * 包含精确记忆链前缀，自动识别当前章节
 */
export function buildBodyWritingPrompt(
  chapterNum: number,
  vars: BodyWritingVars,
): string {
  const memoryLine = getMemoryPrefix(chapterNum);
  return `${memoryLine}\n\n${vars.writingStyle}\n\n${FIXED_PUNCTUATION_RULES}\n\n${vars.titleWord}`;
}
