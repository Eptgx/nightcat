/**
 * 导入导出引擎 (7.3)
 *
 * 提供完整手稿导出、外部 Markdown 导入功能。
 */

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
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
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

// ─── 3. 导入外部 Markdown 文件 ──────────────────────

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
