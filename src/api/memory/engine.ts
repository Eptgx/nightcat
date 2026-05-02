/**
 * 四要素提取引擎
 *
 * 负责：
 * 1. 构建章节提取 Prompt（模板见开发文档 7.1 节）
 * 2. 调用 AI 模型执行提取
 * 3. 解析 AI 返回的 JSON 并写入数据结构
 * 4. 异常处理（JSON 格式容错）
 *
 * @see 开发执行计划.md 4.2 节
 */

import { sendChatCompletion } from "../ai/client";
import { CHAPTER_EXTRACTION_PROMPT } from "../ai/prompts";
import { useModelRouter } from "../../stores/modelRouter";
import { useEditorStore } from "../../stores/editor";
import type {
  ChapterElements,
  ExtractionResult,
  CharacterDynamics,
  EventDynamics,
  ChapterSummary,
  ForeshadowingTrack,
} from "../../types/memory";

// ─── 常量 ─────────────────────────────────────────────────

/** 提取任务使用的系统提示词 */
const EXTRACTION_SYSTEM_PROMPT =
  "你是一个严格遵循指令的小说结构化信息提取器。只输出 JSON，不要添加任何解释。";

/** 最大重试解析次数 */
const MAX_PARSE_RETRIES = 3;

// ─── 公开 API ─────────────────────────────────────────────

/**
 * 对指定章节执行四要素提取
 *
 * @param chapterId  - 章节 ID（缺省时使用当前章节）
 * @param options    - 可选配置
 * @returns ExtractionResult
 */
export async function extractChapterElements(
  chapterId?: string,
  options?: {
    /** 自定义故事时间（虚构历法），缺省自动生成 */
    currentDate?: string;
    /** 信号控制器，用于取消请求 */
    signal?: AbortSignal;
  }
): Promise<ExtractionResult> {
  // 1. 获取依赖数据
  const editorStore = useEditorStore();
  const modelRouter = useModelRouter();

  const chapter = chapterId
    ? editorStore.chapters.find((c) => c.id === chapterId)
    : editorStore.currentChapter;

  if (!chapter) {
    return {
      success: false,
      error: `章节 ${chapterId ?? "current"} 不存在`,
    };
  }

  if (!chapter.content.trim()) {
    return {
      success: false,
      error: "章节内容为空，无法提取",
    };
  }

  // 2. 解析模型路由
  const route = modelRouter.resolve("extraction");
  if (!route) {
    return {
      success: false,
      error:
        "未配置提取任务模型。请在「模型管理」中绑定一个提取模型，或确保至少有一个已启用模型。",
    };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return {
      success: false,
      error: `服务商 ${route.providerId} 不存在`,
    };
  }

  // 3. 构建 Prompt
  const currentDate =
    options?.currentDate ??
    `历法纪元·${new Date().getFullYear()}年${new Date().getMonth() + 1}月`;

  const userPrompt = CHAPTER_EXTRACTION_PROMPT.replace(
    "{chapterTitle}",
    chapter.title || "未命名章节"
  )
    .replace("{chapterText}", chapter.content)
    .replace("{currentDate}", currentDate);

  // 4. 调用 AI
  try {
    const response = await sendChatCompletion({
      model: route.modelId,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      messages: [
        { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      maxTokens: 4096,
    });

    // 5. 记录用量
    if (response.usage) {
      modelRouter.recordUsage(
        "extraction",
        route.providerId,
        route.modelId,
        response.usage.promptTokens + response.usage.completionTokens
      );
    }

    // 6. 解析 JSON
    const parseResult = parseExtractionJson(response.content, chapter.id, chapter.title, chapter.number);

    if (parseResult.success && parseResult.data) {
      return {
        success: true,
        data: parseResult.data,
        usage: response.usage,
      };
    }

    // JSON 解析失败 — 返回 rawResponse 供外部调试/重试
    return {
      success: false,
      error: parseResult.error ?? "AI 返回了非 JSON 格式数据",
      rawResponse: response.content,
      usage: response.usage,
    };
  } catch (err: any) {
    if (err.name === "AbortError") {
      return { success: false, error: "提取请求被取消" };
    }
    return {
      success: false,
      error: err.message ?? "API 调用失败",
    };
  }
}

/**
 * 快速提取：仅提取角色列表和事件列表（轻量版，用于实时场景）
 */
export async function extractCharactersAndEvents(
  chapterId?: string
): Promise<{
  characters: CharacterDynamics[];
  events: EventDynamics[];
}> {
  const result = await extractChapterElements(chapterId);
  if (result.success && result.data) {
    return {
      characters: result.data.characterDynamics,
      events: result.data.eventDynamics,
    };
  }
  return { characters: [], events: [] };
}

// ─── JSON 解析（带容错）─────────────────────────────────────

/**
 * 解析 AI 返回的 JSON 文本，支持多种格式容错
 */
export function parseExtractionJson(
  raw: string,
  chapterId: string,
  chapterTitle: string,
  chapterNumber: number
): { success: boolean; data?: ChapterElements; error?: string } {
  if (!raw || !raw.trim()) {
    return { success: false, error: "AI 返回内容为空" };
  }

  let cleaned = raw.trim();

  // 容错 1: 剥离 markdown 代码块标记
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");

  // 容错 2: 剥离前后非 JSON 文本（找第一个 { 和最后一个 }）
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  // 尝试解析
  let parsed: any = null;
  let lastError = "";

  for (let attempt = 0; attempt < MAX_PARSE_RETRIES; attempt++) {
    try {
      parsed = JSON.parse(cleaned);
      break;
    } catch (e: any) {
      lastError = e.message;

      if (attempt === 0) {
        // 容错 3: 尝试修复单引号代替双引号
        cleaned = cleaned.replace(/'/g, '"');
      } else if (attempt === 1) {
        // 容错 4: 移除尾随逗号
        cleaned = cleaned.replace(/,(\s*[}\]])/g, "$1");
      } else {
        // 容错 5: 尝试只提取根级对象
        const maybeJson = extractBestEffortJson(cleaned);
        if (maybeJson) {
          try {
            parsed = JSON.parse(maybeJson);
            break;
          } catch {
            // 仍失败，继续
          }
        }
      }
    }
  }

  if (!parsed) {
    return {
      success: false,
      error: `JSON 解析失败: ${lastError}`,
    };
  }

  // 验证并标准化数据
  try {
    const elements = normalizeExtraction(parsed, chapterId, chapterTitle, chapterNumber);
    return { success: true, data: elements };
  } catch (err: any) {
    return {
      success: false,
      error: `数据结构验证失败: ${err.message}`,
    };
  }
}

// ─── 内部辅助 ───────────────────────────────────────────────

/**
 * 尝试从文本中提取最可能的 JSON 对象
 */
function extractBestEffortJson(text: string): string | null {
  // 找到第一个 { 和最后一个 }，提取中间内容
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start >= 0 && end > start) {
    let candidate = text.slice(start, end + 1);

    // 尝试补全缺失的引号
    candidate = candidate.replace(/([{,]\s*)(\w+)(\s*:)/g, '$1"$2"$3');

    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // 继续尝试
    }
  }

  return null;
}

/**
 * 标准化提取结果，确保所有字段存在且类型正确
 */
function normalizeExtraction(
  raw: any,
  chapterId: string,
  chapterTitle: string,
  chapterNumber: number
): ChapterElements {
  const result: ChapterElements = {
    chapterId,
    chapterTitle,
    chapterNumber,
    characterDynamics: normalizeCharacterDynamics(raw.characterDynamics ?? []),
    eventDynamics: normalizeEventDynamics(raw.eventDynamics ?? []),
    chapterSummary: normalizeChapterSummary(raw.chapterSummary ?? {}),
    foreshadowing: normalizeForeshadowing(raw.foreshadowing ?? []),
    extractedAt: new Date().toISOString(),
  };

  return result;
}

function normalizeCharacterDynamics(
  input: any[]
): CharacterDynamics[] {
  if (!Array.isArray(input)) return [];

  let idCounter = 0;
  const ts = Date.now().toString(36);
  return input
    .filter((item: any) => item && item.name)
    .map((item: any) => ({
      characterId: item.characterId ?? `char-${ts}-${++idCounter}`,
      name: item.name ?? "未知角色",
      changes: {
        physical: safeChange(item.changes?.physical),
        mental: safeChange(item.changes?.mental),
        social: safeChange(item.changes?.social),
        knowledge: safeChange(item.changes?.knowledge),
      },
      triggerEvent: item.triggerEvent ?? undefined,
      relationshipChanges: Array.isArray(item.relationshipChanges)
        ? item.relationshipChanges.map((rc: any) => ({
            targetName: rc.targetName ?? "未知",
            from: rc.from ?? "",
            to: rc.to ?? "",
          }))
        : undefined,
    }));
}

function safeChange(change: any): { before: string; after: string } | undefined {
  if (!change) return undefined;
  if (typeof change === "object" && (change.before || change.after)) {
    return {
      before: String(change.before ?? ""),
      after: String(change.after ?? ""),
    };
  }
  return undefined;
}

function normalizeEventDynamics(input: any[]): EventDynamics[] {
  if (!Array.isArray(input)) return [];

  const validTypes = ["scene", "dialogue", "battle", "revelation", "transition"];

  return input
    .filter((item: any) => item && item.description)
    .map((item: any) => ({
      eventId: item.eventId ?? `E${Date.now().toString(36).toUpperCase()}`,
      description: item.description ?? "",
      type: validTypes.includes(item.type) ? item.type : "scene",
      importance: clamp(item.importance ?? 5, 1, 10),
      causes: Array.isArray(item.causes) ? item.causes : [],
      effects: Array.isArray(item.effects) ? item.effects : [],
      involvedCharacters: Array.isArray(item.involvedCharacters)
        ? item.involvedCharacters
        : [],
      location: item.location ?? undefined,
    }));
}

function normalizeChapterSummary(input: any): ChapterSummary {
  return {
    scenes: Array.isArray(input.scenes)
      ? input.scenes.map((s: any) => ({
          sceneNumber: s.sceneNumber ?? 0,
          setting: s.setting ?? "",
          action: s.action ?? "",
          emotionalTurn: s.emotionalTurn ?? undefined,
        }))
      : [],
    keyDialogues: Array.isArray(input.keyDialogues)
      ? input.keyDialogues.map((d: any) => ({
          characters: Array.isArray(d.characters) ? d.characters : [],
          text: d.text ?? "",
          importance: clamp(d.importance ?? 0, 1, 10),
        }))
      : [],
    worldRevelations: Array.isArray(input.worldRevelations)
      ? input.worldRevelations
      : [],
    overallSummary: input.overallSummary ?? undefined,
  };
}

function normalizeForeshadowing(input: any[]): ForeshadowingTrack[] {
  if (!Array.isArray(input)) return [];

  const validActions = ["create", "recover", "strengthen"];

  return input
    .filter((item: any) => item && item.action)
    .map((item: any) => ({
      action: validActions.includes(item.action) ? item.action : "create",
      id: item.id ?? undefined,
      originalText: item.originalText ?? undefined,
      intent: item.intent ?? undefined,
      plannedRecoveryVolume: item.plannedRecoveryVolume ?? undefined,
      recoveryMethod: item.recoveryMethod ?? undefined,
      newClues: item.newClues ?? undefined,
    }));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ─── 快捷导出 ───────────────────────────────────────────────

export type {
  CharacterDynamics,
  EventDynamics,
  ChapterSummary,
  ForeshadowingTrack,
  ChapterElements,
};
