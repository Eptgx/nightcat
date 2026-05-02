/**
 * 导入导出引擎 (7.3)
 *
 * 提供完整手稿导出、角色设定书导出、伏笔追踪表导出、外部 Markdown 导入功能。
 */

import type { ForeshadowingDB } from "../../types/foreshadowing";
import type { CharacterProfile } from "../../types/character";

// ─── HTML → 纯文本 + 简易 Markdown 转换 ────────────────

function htmlToMarkdown(html: string): string {
  let text = html
    // 标题
    .replace(/<h1[^>]*>/gi, "# ")
    .replace(/<\/h1>/gi, "\n\n")
    .replace(/<h2[^>]*>/gi, "## ")
    .replace(/<\/h2>/gi, "\n\n")
    .replace(/<h3[^>]*>/gi, "### ")
    .replace(/<\/h3>/gi, "\n\n")
    .replace(/<h4[^>]*>/gi, "#### ")
    .replace(/<\/h4>/gi, "\n\n")
    // 块级元素
    .replace(/<p[^>]*>/gi, "")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<div[^>]*>/gi, "")
    .replace(/<\/div>/gi, "\n")
    .replace(/<blockquote[^>]*>/gi, "> ")
    .replace(/<\/blockquote>/gi, "\n\n")
    .replace(/<pre[^>]*>/gi, "```\n")
    .replace(/<\/pre>/gi, "\n```\n\n")
    .replace(/<hr[^>]*>/gi, "\n---\n\n")
    // 列表
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<ol[^>]*>/gi, "\n")
    .replace(/<\/ol>/gi, "")
    .replace(/<ul[^>]*>/gi, "\n")
    .replace(/<\/ul>/gi, "")
    // 行内格式
    .replace(/<strong[^>]*>/gi, "**")
    .replace(/<\/strong>/gi, "**")
    .replace(/<em[^>]*>/gi, "*")
    .replace(/<\/em>/gi, "*")
    .replace(/<code[^>]*>/gi, "`")
    .replace(/<\/code>/gi, "`")
    .replace(/<br\s*\/?>/gi, "\n")
    // 移除残余标签
    .replace(/<[^>]*>/g, "")
    // HTML 实体
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  // 合并多余空行
  text = text.replace(/\n{4,}/g, "\n\n\n");
  return text.trim();
}

// ─── 下载工具 ─────────────────────────────────────────

/** 是否运行在 Tauri 桌面环境 */
function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI__" in window;
}

/**
 * 下载文件（Tauri 环境使用原生保存对话框，浏览器环境使用 Blob 下载）
 */
async function downloadFile(content: string, filename: string, mimeType: string) {
  if (isTauri()) {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const ext = filename.split(".").pop() || "md";
      const filterName = ext === "csv" ? "CSV" : "Markdown";
      const filePath = await save({
        defaultPath: filename,
        filters: [{ name: filterName, extensions: [ext] }],
      });
      if (filePath) {
        await writeTextFile(filePath, content);
      }
    } catch (e) {
      console.error("[Export] Tauri 保存失败，降级为浏览器下载:", e);
      fallbackDownload(content, filename, mimeType);
    }
  } else {
    fallbackDownload(content, filename, mimeType);
  }
}

/** 浏览器降级方案：Blob URL 模拟下载 */
function fallbackDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── 1. 导出完整手稿 ─────────────────────────────────

export interface ManuscriptChapter {
  volumeId: string;
  number: number;
  title: string;
  content: string;
}

export interface ManuscriptVolume {
  id: string;
  number: number;
  title: string;
}

export interface ExportManuscriptOptions {
  title: string;
  author?: string;
  subtitle?: string;
  volumes: ManuscriptVolume[];
  chapters: ManuscriptChapter[];
}

export function buildFullManuscript(opts: ExportManuscriptOptions): string {
  const lines: string[] = [];

  // 封面/标题
  lines.push(`# ${opts.title}`);
  if (opts.author) lines.push(`**作者**：${opts.author}`);
  if (opts.subtitle) lines.push(`*${opts.subtitle}*`);
  const totalWords = opts.chapters.reduce((s, c) => {
    const text = htmlToMarkdown(c.content);
    return s + text.replace(/\s/g, "").length;
  }, 0);
  lines.push(`**总字数**：${totalWords.toLocaleString()}`);
  lines.push("");
  lines.push("---");
  lines.push("");

  // 按卷分组
  for (const vol of opts.volumes) {
    const volChapters = opts.chapters
      .filter((c) => c.volumeId === vol.id)
      .sort((a, b) => a.number - b.number);

    if (volChapters.length === 0) continue;

    lines.push(`# 第${vol.number}卷${vol.title ? " · " + vol.title : ""}`);
    lines.push("");

    for (const ch of volChapters) {
      lines.push(`## 第${ch.number}章${ch.title ? " · " + ch.title : ""}`);
      lines.push("");

      const markdown = htmlToMarkdown(ch.content);
      if (markdown) {
        lines.push(markdown);
      } else {
        lines.push("*(本章暂无内容)*");
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

export async function downloadFullManuscript(opts: ExportManuscriptOptions) {
  const content = buildFullManuscript(opts);
  const safe = opts.title.replace(/[/\\?%*:|"<>]/g, "_");
  downloadFile(content, `${safe}-完整手稿.md`, "text/markdown;charset=utf-8");
}

// ─── 2. 导出角色设定书 ───────────────────────────────

export function buildCharacterBible(characters: CharacterProfile[]): string {
  if (characters.length === 0) {
    return "# 角色设定书\n\n*暂无角色数据*\n";
  }

  const lines: string[] = [];
  lines.push(`# 角色设定书\n`);
  lines.push(`**共 ${characters.length} 位角色**\n`);

  for (const char of characters) {
    lines.push("---");
    lines.push("");
    lines.push(`## ${char.name}`);
    lines.push("");
    lines.push(`- **ID**：\`${char.id}\``);

    // 宪法
    if (char.constitution) {
      lines.push("");
      lines.push("### 📜 角色宪法");
      if (char.constitution.corePrinciples.length > 0) {
        lines.push(
          `- **核心原则**：${char.constitution.corePrinciples.join("、")}`
        );
      }
      if (char.constitution.fears.length > 0) {
        lines.push(`- **恐惧**：${char.constitution.fears.join("、")}`);
      }
      if (char.constitution.drives.length > 0) {
        lines.push(`- **驱动**：${char.constitution.drives.join("、")}`);
      }
      if (char.constitution.moralConstraints.length > 0) {
        lines.push(
          `- **道德约束**：${char.constitution.moralConstraints.join("、")}`
        );
      }
      if (char.constitution.voicePattern) {
        lines.push(`- **说话风格**：${char.constitution.voicePattern}`);
      }
    }

    // 当前状态
    if (char.currentState) {
      lines.push("");
      lines.push("### 📊 当前状态");
      lines.push(`- **体能**：${char.currentState.physical || "-"}`);
      lines.push(`- **心理**：${char.currentState.mental || "-"}`);
      lines.push(`- **社交**：${char.currentState.social || "-"}`);
      lines.push(`- **知识**：${char.currentState.knowledge || "-"}`);
      if (char.currentState.possessions?.length > 0) {
        lines.push(`- **持有物**：${char.currentState.possessions.join("、")}`);
      }
      if (char.currentState.location) {
        lines.push(`- **位置**：${char.currentState.location}`);
      }
    }

    // 状态变更历史
    if (char.stateHistory.length > 0) {
      lines.push("");
      lines.push(`### 📈 状态变更历史（${char.stateHistory.length} 次）`);
      lines.push("");
      lines.push(
        "| 章节 | 触发事件 | 体能 | 心理 | 社交 | 知识 |"
      );
      lines.push(
        "|------|---------|------|------|------|------|"
      );
      for (const snap of char.stateHistory) {
        lines.push(
          [
            snap.chapter || "-",
            snap.triggerEvent || "-",
            snap.state?.physical || "-",
            snap.state?.mental || "-",
            snap.state?.social || "-",
            snap.state?.knowledge || "-",
          ].join(" | ")
        );
      }
    }

    // 关系
    if (char.relationships.length > 0) {
      lines.push("");
      lines.push(`### 🔗 关系（${char.relationships.length} 条）`);
      lines.push("");
      lines.push("| 角色 | 关系 |");
      lines.push("|------|------|");
      for (const rel of char.relationships) {
        lines.push(`| ${rel.targetName} | ${rel.relation} |`);
      }
    }

    lines.push("");
  }

  return lines.join("\n");
}

export async function downloadCharacterBible(characters: CharacterProfile[]) {
  const content = buildCharacterBible(characters);
  await downloadFile(content, "character-bible.md", "text/markdown;charset=utf-8");
}

// ─── 3. 导出伏笔追踪表 ───────────────────────────────

function csvEscape(value: string): string {
  if (
    value.includes(",") ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const STATUS_LABELS: Record<string, string> = {
  active: "活跃中",
  strengthened: "已强化",
  ready: "待回收",
  recovered: "已回收",
  abandoned: "已废弃",
};

export function buildForeshadowingTracker(foreshadowingDB: ForeshadowingDB): string {
  const headers = [
    "ID",
    "状态",
    "意图",
    "原文片段",
    "创建章节",
    "创建时间坐标",
    "最后提及章节",
    "关联伏笔",
    "关联角色",
    "关联因果节点",
    "回收目标卷",
    "回收方式",
    "前置条件",
  ];

  const rows = foreshadowingDB.foreshadowings.map((f) =>
    [
      f.id,
      STATUS_LABELS[f.status] || f.status,
      f.creation.intent,
      f.creation.originalText,
      String(f.creation.chapter),
      f.creation.date
        ? `${f.creation.date.era} ${f.creation.date.year}年${f.creation.date.month}${f.creation.date.day}日`
        : "",
      String(f.lastMentionedChapter),
      f.network.relatedForeshadowings.join("; "),
      f.network.relatedCharacters.join("; "),
      f.network.relatedCausalityNodes.join("; "),
      f.recoveryPlan?.plannedVolume
        ? `第${f.recoveryPlan.plannedVolume}卷`
        : "",
      f.recoveryPlan?.plannedMethod || "",
      (f.recoveryPlan?.prerequisites || []).join("; "),
    ].map(csvEscape)
  );

  return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
}

export async function downloadForeshadowingTracker(
  foreshadowingDB: ForeshadowingDB
) {
  const content = buildForeshadowingTracker(foreshadowingDB);
  await downloadFile(
    content,
    "foreshadowing-tracker.csv",
    "text/csv;charset=utf-8"
  );
}

// ─── 4. 导入外部 Markdown 文件 ──────────────────────

export interface ImportedChapter {
  title: string;
  content: string;
}

/**
 * 解析 Markdown 文本，按章节标题分割成章节数组。
 *
 * 支持的章节标题格式（按优先级）：
 *   - `## 章节标题`          （双 # 号，推荐格式）
 *   - `# 第X章 · 标题`       （单 # 号 + 中文"第X章"）
 *   - `第X章 · 标题`         （纯文本，无 # 号）
 *   - `# 标题`               （单 # 号，仅作为章节）
 */
export function parseMarkdownChapters(markdown: string): ImportedChapter[] {
  const lines = markdown.split("\n");
  const chapters: ImportedChapter[] = [];

  // 检测是否用 ## 做章节标题
  const hasDoubleHash = lines.some((l) => /^##\s/.test(l));

  let current: ImportedChapter | null = null;
  const preamble: string[] = []; // 正文开始前的内容

  for (const line of lines) {
    let matched = false;

    if (hasDoubleHash && /^##\s+(.+)$/.test(line)) {
      // ## 章节标题
      if (current) chapters.push(current);
      current = {
        title: line.replace(/^##\s+/, "").trim(),
        content: "",
      };
      matched = true;
    } else if (
      !hasDoubleHash &&
      /^(?:#\s*)?第[一二三四五六七八九十百千万\d]+章/.test(line)
    ) {
      // 第X章 或 # 第X章
      if (current) chapters.push(current);
      const rest = line.replace(/^#\s*/, "").trim();
      current = {
        title: rest,
        content: "",
      };
      matched = true;
    } else if (!hasDoubleHash && !current && /^#\s+(.+)$/.test(line)) {
      // # 标题（单 #，没有双 # 且不是 "第X章" 时作为章节）
      if (current) chapters.push(current);
      current = {
        title: line.replace(/^#\s+/, "").trim(),
        content: "",
      };
      matched = true;
    }

    if (!matched) {
      if (current) {
        current.content += (current.content ? "\n" : "") + line;
      } else if (line.trim()) {
        preamble.push(line);
      }
    }
  }

  // 最后一个章节
  if (current) chapters.push(current);

  // 如果没有任何章节被识别但有引子内容，创建单章
  if (chapters.length === 0 && preamble.length > 0) {
    chapters.push({
      title: "导入内容",
      content: preamble.join("\n"),
    });
  }

  // 完全为空或无法解析
  if (chapters.length === 0 && markdown.trim()) {
    chapters.push({
      title: "",
      content: markdown.trim(),
    });
  }

  return chapters;
}

/**
 * 下载导入模板文件
 */
export async function downloadImportTemplate() {
  const template = `# 小说标题

## 第一章 · 章节标题

正文内容写在这里...

## 第二章 · 章节标题

正文内容写在这里...

---

> 导入说明：
> 1. 使用 \`## 章节名\` 作为章节分隔符（推荐）
> 2. 第一个 \`# \` 为小说标题（可选）
> 3. 也支持 \`第X章\` 和 \`# 第X章 · 标题\` 格式
> 4. 每个 \`## \` 之间的内容自动识别为一个章节
> 5. 中英文标题均可`;
  await downloadFile(template, "导入模板.md", "text/markdown;charset=utf-8");
}
