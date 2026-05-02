/**
 * Layer 3 手动深度校验引擎
 *
 * AI 驱动的全量五维交叉验证。
 * 读取章节正文 + 五维记忆矩阵，调用 AI 模型进行深度分析。
 *
 * @see 开发执行计划.md 6.3 节
 */

import { sendChatCompletion } from "../ai/client";
import { DEEP_VALIDATION_PROMPT } from "../ai/prompts";
import { useAIStore } from "../../stores/ai";
import { useMemoryStore } from "../../stores/memory";
import { useModelRouter } from "../../stores/modelRouter";
import { generateIssueId } from "../../types/validation";
import type {
  ValidationIssue,
  ValidationDimension,
  ValidationSeverity,
} from "../../types/validation";

// ─── 类型 ─────────────────────────────────────────────

export interface DeepValidationConfig {
  chapterText: string;
  chapterNumber: number;
  chapterTitle: string;
}

export interface DeepValidationEngineResult {
  success: boolean;
  issues: ValidationIssue[];
  summary: string;
  error?: string;
}

/** AI 返回的原始 issue 结构 */
interface RawIssue {
  severity: string;
  dimension: string;
  title: string;
  description: string;
  suggestion?: string;
  location?: { chapter?: number };
}

/** AI 返回的完整响应结构 */
interface RawResponse {
  issues: RawIssue[];
  summary: string;
}

// ─── 记忆矩阵上下文构建 ────────────────────────────

function buildMemoryContext(): string {
  const memory = useMemoryStore();
  const parts: string[] = [];

  // 角色
  if (memory.characters.length > 0) {
    const charText = memory.characters
      .map((c) => {
        const constitution = c.constitution
          ? `宪法: 原则[${c.constitution.corePrinciples.join(",")}] 恐惧[${c.constitution.fears.join(",")}] 驱动[${c.constitution.drives.join(",")}]`
          : "无宪法";
        const state = c.currentState
          ? `状态: 体力=${c.currentState.physical} 心境=${c.currentState.mental} 社交=${c.currentState.social} 知识=${c.currentState.knowledge}`
          : "无状态";
        const relations = c.relationships.map((r) => `${r.targetName}(${r.relation})`).join(",") || "无";
        return `${c.name}: ${constitution} | ${state} | 关系: ${relations}`;
      })
      .join("\n");
    parts.push(`【角色(${memory.characters.length}个)】\n${charText}`);
  }

  // 时间轴
  if (memory.timeline.events.length > 0) {
    const events = memory.timeline.events
      .slice(-10)
      .map((e) => `[${e.date.era} ${e.date.year}年${e.date.month}${e.date.day}日] 第${e.chapter}章: ${e.description}`)
      .join("\n");
    parts.push(`【近期时间轴事件(最近10条)】\n${events}`);
  }

  // 因果图
  if (memory.causalityGraph.nodes.length > 0) {
    const nodes = memory.causalityGraph.nodes
      .slice(-10)
      .map((n) => `[${n.id}] ${n.event} (类型:${n.type} 状态:${n.status})`)
      .join("\n");
    parts.push(`【因果图节点(最近10个)】\n${nodes}`);
  }

  // 活跃伏笔
  const activeFS = memory.activeForeshadowings;
  if (activeFS.length > 0) {
    const fsText = activeFS
      .map((f) => `[${f.id}] ${f.creation.intent} (状态:${f.status} 创建章:${f.creation.chapter} 最后提及:${f.lastMentionedChapter})`)
      .join("\n");
    parts.push(`【活跃伏笔(${activeFS.length}个)】\n${fsText}`);
  }

  // 世界观
  const { hardRules, softRules, settingLocks } = memory.worldCanon;
  if (hardRules.length > 0 || softRules.length > 0 || settingLocks.length > 0) {
    const worldText = [
      hardRules.length > 0 ? `硬规则: ${hardRules.map((r) => `[${r.category}]${r.rule}`).join("; ")}` : "",
      softRules.length > 0 ? `软规则: ${softRules.map((r) => `[${r.category}]${r.currentBelief}`).join("; ")}` : "",
      settingLocks.length > 0 ? `设定锁: ${settingLocks.map((l) => `${l.element} (可变:${l.mutable})`).join("; ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    parts.push(`【世界观设定】\n${worldText}`);
  }

  return parts.join("\n\n") || "暂无五维记忆数据";
}

// ─── AI 响应解析 ─────────────────────────────────────

/**
 * 解析 AI 返回的 JSON，容错处理。
 */
function parseAIResponse(raw: string): RawResponse | null {
  // 尝试直接解析
  try {
    return JSON.parse(raw) as RawResponse;
  } catch {
    // ignore
  }

  // 尝试提取 JSON 代码块
  const jsonMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[1]) as RawResponse;
    } catch {
      // ignore
    }
  }

  // 尝试找第一个 { 和最后一个 }
  const braceStart = raw.indexOf("{");
  const braceEnd = raw.lastIndexOf("}");
  if (braceStart >= 0 && braceEnd > braceStart) {
    try {
      return JSON.parse(raw.slice(braceStart, braceEnd + 1)) as RawResponse;
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * 将 AI 原始 issue 转换为标准 ValidationIssue。
 */
function toValidationIssues(rawIssues: RawIssue[], chapterNumber: number): ValidationIssue[] {
  const validDimensions: ValidationDimension[] = [
    "character",
    "timeline",
    "causality",
    "foreshadowing",
    "world",
    "ai",
  ];

  return rawIssues.map((r) => ({
    id: generateIssueId(),
    severity: (["error", "warning", "info"].includes(r.severity)
      ? r.severity
      : "info") as ValidationSeverity,
    layer: "layer3" as const,
    dimension: validDimensions.includes(r.dimension as ValidationDimension)
      ? (r.dimension as ValidationDimension)
      : "ai" as ValidationDimension,
    title: r.title || "未命名问题",
    description: r.description || "",
    suggestion: r.suggestion || "",
    location: {
      chapter: r.location?.chapter ?? chapterNumber,
    },
    timestamp: Date.now(),
    dismissed: false,
  }));
}

// ─── 主入口 ───────────────────────────────────────────

/**
 * 执行 AI 驱动的深度校验。
 *
 * 流程：
 *   1. 从 ModelRouter 解析校验任务绑定的模型
 *   2. 收集五维记忆矩阵数据构建上下文
 *   3. 调用 AI 非流式接口
 *   4. 解析 JSON 响应并转为标准 ValidationIssue[]
 *   5. 返回结构化结果
 */
export async function runDeepAIValidation(
  config: DeepValidationConfig
): Promise<DeepValidationEngineResult> {
  // 1. 解析模型
  const router = useModelRouter();
  const resolved = router.resolve("validation");
  if (!resolved) {
    return {
      success: false,
      issues: [],
      summary: "",
      error: "未配置校验模型。请在 AI 设置 → 路由中为「校验」任务绑定模型，并确保服务商已启用。",
    };
  }

  const aiStore = useAIStore();
  const provider = aiStore.getProvider(resolved.providerId);
  if (!provider || !provider.enabled || !provider.apiKey) {
    return {
      success: false,
      issues: [],
      summary: "",
      error: `服务商「${provider?.name ?? resolved.providerId}」未启用或未配置 API Key。`,
    };
  }

  // 2. 构建记忆上下文
  const memoryContext = buildMemoryContext();

  // 3. 构建 Prompt
  const promptContent = DEEP_VALIDATION_PROMPT
    .replace("{chapterTitle}", config.chapterTitle || `第${config.chapterNumber}章`)
    .replace("{chapterNumber}", String(config.chapterNumber))
    .replace("{chapterText}", config.chapterText.slice(0, 8000))
    .replace("{memoryData}", memoryContext.slice(0, 4000));

  // 4. 调用 AI
  try {
    const response = await sendChatCompletion({
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      model: resolved.modelId,
      messages: [
        {
          role: "system",
          content: "你是一个专业的小说逻辑校验助手。请严格按照用户要求的 JSON 格式输出，不要包含任何额外的文字或代码块标记。",
        },
        { role: "user", content: promptContent },
      ],
      temperature: 0.1,
      maxTokens: 4096,
    });

    // 5. 解析响应
    const parsed = parseAIResponse(response.content);
    if (!parsed) {
      return {
        success: false,
        issues: [],
        summary: "",
        error: `AI 返回了无法解析的格式。原始响应：${response.content.slice(0, 200)}`,
      };
    }

    // 6. 转标准格式
    const issues = toValidationIssues(parsed.issues || [], config.chapterNumber);

    // 记录用量
    if (response.usage) {
      router.recordUsage(
        "validation",
        resolved.providerId,
        resolved.modelId,
        (response.usage.promptTokens + response.usage.completionTokens)
      );
    }

    return {
      success: true,
      issues,
      summary: parsed.summary || `校验完成，发现 ${issues.length} 个问题。`,
    };
  } catch (err: any) {
    return {
      success: false,
      issues: [],
      summary: "",
      error: `AI 调用失败: ${err.message}`,
    };
  }
}
