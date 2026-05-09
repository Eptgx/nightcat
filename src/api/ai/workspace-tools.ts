/**
 * 工作区沙盒工具
 *
 * 提供 AI 在工作区文件夹内读写文件的工具。
 * 所有文件操作都经过路径沙盒校验，阻止越界访问。
 */
import type { ToolDefinition, ToolCall } from "./client";

// ─── 路径沙盒校验 ─────────────────────────────────

/**
 * 校验路径是否在工作区范围内。
 * 将相对路径解析为相对于工作区的绝对路径后，检查是否越界。
 */
function validatePath(workspacePath: string, filePath: string): string | null {
  if (!workspacePath) return null;

  // 标准化路径分隔符
  const normalizedWs = workspacePath.replace(/\\/g, "/").replace(/\/+$/, "");
  let normalizedPath = filePath.replace(/\\/g, "/");

  // 如果是绝对路径，直接校验
  if (normalizedPath.startsWith("/") || /^[A-Za-z]:\//.test(normalizedPath)) {
    if (!normalizedPath.startsWith(normalizedWs)) {
      return null; // 越界
    }
    return normalizedPath;
  }

  // 相对路径：拼接到工作区路径
  const resolved = normalizedWs + "/" + normalizedPath.replace(/^\.\//, "");

  // 防止路径穿越（如 ../../etc/passwd）
  const parts = resolved.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      stack.pop();
    } else if (part !== "." && part !== "") {
      stack.push(part);
    }
  }
  const finalPath = stack.join("/");

  // 最终路径必须在工作区路径下
  if (!finalPath.startsWith(normalizedWs)) {
    return null;
  }

  return finalPath;
}

// ─── 文件操作（Tauri FS 或浏览器 fallback）────────

async function readTextFile(filePath: string): Promise<string> {
  const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
  if (isTauri) {
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    return await readTextFile(filePath, { baseDir: undefined as any });
  }
  throw new Error("文件操作仅支持 Tauri 桌面环境");
}

async function writeTextFile(filePath: string, content: string): Promise<void> {
  const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
  if (isTauri) {
    const { writeTextFile, mkdir } = await import("@tauri-apps/plugin-fs");
    // 确保目录存在
    const dir = filePath.substring(0, filePath.lastIndexOf("/"));
    if (dir.length > 0) {
      await mkdir(dir, { baseDir: undefined as any, recursive: true }).catch(() => {});
    }
    await writeTextFile(filePath, content, { baseDir: undefined as any });
    return;
  }
  throw new Error("文件操作仅支持 Tauri 桌面环境");
}

async function listDirectory(dirPath: string): Promise<string> {
  const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
  if (isTauri) {
    const { readDir, stat } = await import("@tauri-apps/plugin-fs");
    const entries = await readDir(dirPath, { baseDir: undefined as any });
    const parts: string[] = [];
    for (const entry of entries) {
      const fileStat = await stat(dirPath + "/" + entry.name, { baseDir: undefined as any });
      const type = fileStat.isDirectory ? "[目录]" : "[文件]";
      parts.push(`${type} ${entry.name}`);
    }
    return parts.join("\n") || "(空目录)";
  }
  throw new Error("文件操作仅支持 Tauri 桌面环境");
}

async function searchInFiles(workspacePath: string, keyword: string): Promise<string> {
  const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
  if (!isTauri) throw new Error("文件操作仅支持 Tauri 桌面环境");

  const { readDir, stat, readTextFile } = await import("@tauri-apps/plugin-fs");
  const results: string[] = [];

  async function scan(dir: string, depth: number = 0): Promise<void> {
    if (depth > 5) return; // 防止递归过深
    try {
      const entries = await readDir(dir, { baseDir: undefined as any });
      for (const entry of entries) {
        const fullPath = dir + "/" + entry.name;
        try {
          const entryStat = await stat(fullPath, { baseDir: undefined as any });
          if (entryStat.isDirectory) {
            if (!entry.name.startsWith(".") && !entry.name.startsWith("node_modules")) {
              await scan(fullPath, depth + 1);
            }
          } else if (entry.name.endsWith(".txt") || entry.name.endsWith(".md") || entry.name.endsWith(".json") || entry.name.endsWith(".js") || entry.name.endsWith(".ts") || entry.name.endsWith(".vue")) {
            try {
              const content = await readTextFile(fullPath, { baseDir: undefined as any });
              if (content.includes(keyword)) {
                const lines = content.split("\n");
                for (let i = 0; i < lines.length; i++) {
                  if (lines[i].includes(keyword)) {
                    results.push(`${entry.name}:${i + 1}: ${lines[i].trim().substring(0, 200)}`);
                  }
                }
              }
            } catch {
              // 跳过无法读取的文件
            }
          }
        } catch {
          // 跳过无法访问的条目
        }
      }
    } catch {
      // 跳过无法读取的目录
    }
  }

  await scan(workspacePath);
  return results.length > 0 ? results.join("\n") : `未找到包含"${keyword}"的内容`;
}

// ─── 工具定义 ────────────────────────────────────

export function getWorkspaceTools(): ToolDefinition[] {
  return [
    {
      type: "function",
      function: {
        name: "read_file",
        description: "读取工作区中指定文件的内容。支持 .txt、.md、.json、.js、.ts 等文本格式。",
        parameters: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "文件路径，可以是相对路径（如 data/notes.txt）或绝对路径（必须在工作区内）",
            },
          },
          required: ["path"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "write_file",
        description: "在工作区中创建新文件或修改已有文件的内容。会覆盖原文件内容。",
        parameters: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "文件路径，可以是相对路径或绝对路径（必须在工作区内）",
            },
            content: {
              type: "string",
              description: "要写入的文件内容（文本格式）",
            },
          },
          required: ["path", "content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "list_files",
        description: "列出工作区中指定目录的文件和子目录列表。",
        parameters: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "目录路径，留空则列出工作区根目录",
            },
          },
          required: [],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "search_text",
        description: "在工作区中搜索包含指定关键词的文件，返回匹配的文件名、行号和内容片段。",
        parameters: {
          type: "object",
          properties: {
            keyword: {
              type: "string",
              description: "要搜索的关键词",
            },
          },
          required: ["keyword"],
        },
      },
    },
  ];
}

// ─── 工具执行 ────────────────────────────────────

export interface ToolExecContext {
  workspacePath: string;
}

/**
 * 执行一次工具调用，返回结果的字符串。
 */
export async function executeToolCall(
  toolCall: ToolCall,
  ctx: ToolExecContext,
): Promise<string> {
  const { name, arguments: argsStr } = toolCall.function;
  let args: Record<string, any>;
  try {
    args = JSON.parse(argsStr);
  } catch {
    return `错误：无法解析参数 "${argsStr}"`;
  }

  try {
    switch (name) {
      case "read_file": {
        const resolved = validatePath(ctx.workspacePath, args.path);
        if (!resolved) return `错误：路径 "${args.path}" 超出工作区范围`;
        const content = await readTextFile(resolved);
        return content;
      }

      case "write_file": {
        const resolved = validatePath(ctx.workspacePath, args.path);
        if (!resolved) return `错误：路径 "${args.path}" 超出工作区范围`;
        await writeTextFile(resolved, args.content);
        return `文件已保存：${args.path}`;
      }

      case "list_files": {
        const targetPath = args.path ? args.path : ".";
        const resolved = validatePath(ctx.workspacePath, targetPath);
        if (!resolved) return `错误：路径 "${targetPath}" 超出工作区范围`;
        const listing = await listDirectory(resolved);
        return listing;
      }

      case "search_text": {
        if (!args.keyword) return "错误：请提供搜索关键词";
        const result = await searchInFiles(ctx.workspacePath, args.keyword);
        return result;
      }

      default:
        return `错误：未知工具 "${name}"`;
    }
  } catch (err: any) {
    return `执行 "${name}" 失败: ${err.message || err}`;
  }
}
