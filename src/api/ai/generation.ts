/**
 * AI 自动生成 — 宪法 & 世界志
 *
 * 从五维记忆矩阵中收集数据，调用 AI 分析并生成：
 * 1. 角色宪法（CharacterConstitution）
 * 2. 世界观规则（WorldCanon）
 */

import { sendChatCompletion } from "./client";
import {
  CONSTITUTION_GENERATION_PROMPT,
  WORLD_CANON_GENERATION_PROMPT,
} from "./prompts";
import { useModelRouter } from "../../stores/modelRouter";
import { useMemoryStore } from "../../stores/memory";
import type { CharacterConstitution, CharacterProfile } from "../../types/character";
import type { HardRule, SoftRule, SettingLock } from "../../types/world";

// ─── 类型 ─────────────────────────────────────────────────────

export interface ConstitutionGenResult {
  success: boolean;
  constitutions: Record<string, CharacterConstitution>;
  count: number;
  error?: string;
}

export interface WorldCanonGenResult {
  success: boolean;
  hardRules: Omit<HardRule, "id">[];
  softRules: Omit<SoftRule, "id" | "revealedAt">[];
  settingLocks: Omit<SettingLock, "id" | "lockedAt" | "changeLog">[];
  error?: string;
}

// ─── 常量 ─────────────────────────────────────────────────────

const GENERATION_SYSTEM_PROMPT =
  "你是一个严格遵循指令的小说分析助手。只输出 JSON，不要添加任何解释。";

const MAX_PARSE_RETRIES = 3;

// ─── 宪法生成 ────────────────────────────────────────────────

/**
 * 为所有角色自动生成宪法
 */
export async function generateCharacterConstitutions(): Promise<ConstitutionGenResult> {
  const memory = useMemoryStore();
  const modelRouter = useModelRouter();

  // 检查是否有角色
  if (memory.characters.length === 0) {
    return { success: false, constitutions: {}, count: 0, error: "没有角色数据，请先提取章节记忆" };
  }

  // 只处理尚无宪法的角色，避免覆盖已有宪法
  const newChars = memory.characters.filter((c) => !c.constitution);
  if (newChars.length === 0) {
    return { success: false, constitutions: {}, count: 0, error: "所有角色已有宪法，无需生成" };
  }

  // 解析模型路由
  const route = modelRouter.resolve("generation");
  if (!route) {
    return {
      success: false,
      constitutions: {},
      count: 0,
      error: "未配置生成任务模型。请在「模型管理」中绑定一个生成模型，或确保至少有一个已启用模型。",
    };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return {
      success: false,
      constitutions: {},
      count: 0,
      error: `服务商 ${route.providerId} 不存在`,
    };
  }

  // 构建记忆上下文（仅传无宪法的角色）
  const memoryData = buildCharacterContext(newChars);
  const userPrompt = CONSTITUTION_GENERATION_PROMPT.replace("{memoryData}", memoryData);

  // 调用 AI
  try {
    const response = await sendChatCompletion({
      model: route.modelId,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      messages: [
        { role: "system", content: GENERATION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      maxTokens: 4096,
    });

    // 记录用量
    if (response.usage) {
      modelRouter.recordUsage(
        "generation",
        route.providerId,
        route.modelId,
        response.usage.promptTokens + response.usage.completionTokens
      );
    }

    // 解析 JSON
    const parsed = parseGenerationJson(response.content);
    if (!parsed) {
      return {
        success: false,
        constitutions: {},
        count: 0,
        error: "AI 返回了无法解析的数据",
      };
    }

    // 验证并标准化
    const constitutions: Record<string, CharacterConstitution> = {};
    let count = 0;

    for (const [charId, data] of Object.entries(parsed)) {
      const char = memory.characters.find((c) => c.id === charId);
      if (!char || char.constitution) continue;

      const d = data as any;

      const constitution: CharacterConstitution = {
        corePrinciples: Array.isArray(d.corePrinciples) ? d.corePrinciples.map(String) : [],
        fears: Array.isArray(d.fears) ? d.fears.map(String) : [],
        drives: Array.isArray(d.drives) ? d.drives.map(String) : [],
        moralConstraints: Array.isArray(d.moralConstraints) ? d.moralConstraints.map(String) : [],
        voicePattern: d.voicePattern || "",
      };

      constitutions[charId] = constitution;
      count++;
    }

    return { success: true, constitutions, count };
  } catch (err: any) {
    if (err.name === "AbortError") {
      return { success: false, constitutions: {}, count: 0, error: "生成请求超时或被取消" };
    }
    return { success: false, constitutions: {}, count: 0, error: err.message ?? "API 调用失败" };
  }
}

// ─── 世界观生成 ──────────────────────────────────────────────

/**
 * 自动生成世界规则
 */
export async function generateWorldCanon(): Promise<WorldCanonGenResult> {
  const modelRouter = useModelRouter();

  // 解析模型路由
  const route = modelRouter.resolve("generation");
  if (!route) {
    return {
      success: false,
      hardRules: [],
      softRules: [],
      settingLocks: [],
      error: "未配置生成任务模型。请在「模型管理」中绑定一个生成模型，或确保至少有一个已启用模型。",
    };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return {
      success: false,
      hardRules: [],
      softRules: [],
      settingLocks: [],
      error: `服务商 ${route.providerId} 不存在`,
    };
  }

  // 构建记忆上下文
  const memoryData = buildWorldContext();
  const userPrompt = WORLD_CANON_GENERATION_PROMPT.replace("{memoryData}", memoryData);

  // 调用 AI
  try {
    const response = await sendChatCompletion({
      model: route.modelId,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      messages: [
        { role: "system", content: GENERATION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      maxTokens: 4096,
    });

    // 记录用量
    if (response.usage) {
      modelRouter.recordUsage(
        "generation",
        route.providerId,
        route.modelId,
        response.usage.promptTokens + response.usage.completionTokens
      );
    }

    // 解析 JSON
    const parsed = parseGenerationJson(response.content);
    if (!parsed) {
      return {
        success: false,
        hardRules: [],
        softRules: [],
        settingLocks: [],
        error: "AI 返回了无法解析的数据",
      };
    }

    // 标准化
    const hardRules = normalizeHardRules(parsed.hardRules);
    const softRules = normalizeSoftRules(parsed.softRules);
    const settingLocks = normalizeSettingLocks(parsed.settingLocks);

    return { success: true, hardRules, softRules, settingLocks };
  } catch (err: any) {
    if (err.name === "AbortError") {
      return { success: false, hardRules: [], softRules: [], settingLocks: [], error: "生成请求超时或被取消" };
    }
    return { success: false, hardRules: [], softRules: [], settingLocks: [], error: err.message ?? "API 调用失败" };
  }
}

// ─── 上下文构建 ──────────────────────────────────────────────

/** 构建角色宪法分析用的记忆上下文 */
function buildCharacterContext(chars?: CharacterProfile[]): string {
  const memory = useMemoryStore();
  const parts: string[] = [];

  // 角色列表（含状态、关系）
  const targetChars = chars ?? memory.characters;
  if (targetChars.length > 0) {
    const charText = targetChars
      .map((c) => {
        const constitution = c.constitution
          ? `已有宪法: 原则[${c.constitution.corePrinciples.join(",")}] 恐惧[${c.constitution.fears.join(",")}] 驱动[${c.constitution.drives.join(",")}] 约束[${c.constitution.moralConstraints.join(",")}] 说话风格[${c.constitution.voicePattern}]`
          : "无宪法";
        const state = c.currentState
          ? `当前状态: 体力=${c.currentState.physical} 心境=${c.currentState.mental} 社交=${c.currentState.social} 知识=${c.currentState.knowledge}`
          : "无状态记录";
        const history = c.stateHistory.length > 0
          ? `状态历史(${c.stateHistory.length}次): ` + c.stateHistory.slice(-3).map(h => `第${h.chapter}章(${h.triggerEvent})`).join(" | ")
          : "";
        const relations = c.relationships.map((r) => `${r.targetName}(${r.relation})`).join(", ") || "无关系记录";
        return `${c.name}[${c.id}]: ${constitution} | ${state} | ${history} | 关系: ${relations}`;
      })
      .join("\n");
    parts.push(`【角色(${memory.characters.length}个)】\n${charText}`);
  }

  // 近期时间轴事件
  if (memory.timeline.events.length > 0) {
    const events = memory.timeline.events
      .slice(-15)
      .map((e) => `第${e.chapter}章: ${e.description} (角色: ${e.involvedCharacters?.join(",") || "无"})`)
      .join("\n");
    parts.push(`【近期事件(最近${Math.min(15, memory.timeline.events.length)}条)】\n${events}`);
  }

  // 活跃伏笔
  const activeFS = memory.activeForeshadowings;
  if (activeFS.length > 0) {
    const fsText = activeFS
      .map((f) => `[${f.id}] ${f.creation.intent} (创建:第${f.creation.chapter}章 状态:${f.status})`)
      .join("\n");
    parts.push(`【活跃伏笔(${activeFS.length}个)】\n${fsText}`);
  }

  return parts.join("\n\n");
}

/** 构建世界观分析用的记忆上下文 */
function buildWorldContext(): string {
  const memory = useMemoryStore();
  const parts: string[] = [];

  // 所有角色（摘要）
  if (memory.characters.length > 0) {
    const chars = memory.characters
      .map((c) => {
        const state = c.currentState
          ? `[体力:${c.currentState.physical} 心境:${c.currentState.mental} 社交:${c.currentState.social}]`
          : "";
        return `${c.name} ${state}`;
      })
      .join("\n");
    parts.push(`【角色(${memory.characters.length}个)】\n${chars}`);
  }

  // 时间轴事件
  if (memory.timeline.events.length > 0) {
    const events = memory.timeline.events
      .map((e) => `第${e.chapter}章: ${e.description} (类型:${e.type})`)
      .join("\n");
    parts.push(`【时间轴事件(${memory.timeline.events.length}条)】\n${events}`);
  }

  // 因果图
  if (memory.causalityGraph.nodes.length > 0) {
    const nodes = memory.causalityGraph.nodes
      .map((n) => `[${n.id}] ${n.originalSnippet} (类型:${n.type} 重要性:${n.importance})`)
      .join("\n");
    parts.push(`【因果节点(${memory.causalityGraph.nodes.length}个)】\n${nodes}`);
  }

  // 活跃伏笔
  const activeFS = memory.activeForeshadowings;
  if (activeFS.length > 0) {
    const fsText = activeFS
      .map((f) => `[${f.id}] ${f.creation.intent} (状态:${f.status})`)
      .join("\n");
    parts.push(`【活跃伏笔(${activeFS.length}个)】\n${fsText}`);
  }

  // 章节提取摘要
  const extractions = memory.chapterExtractions;
  const extractionKeys = Object.keys(extractions);
  if (extractionKeys.length > 0) {
    const summaries = extractionKeys
      .slice(-10)
      .map((key) => {
        const ex = extractions[key as any];
        return `第${ex.chapterNumber}章: ${ex.chapterSummary?.overallSummary || ""}`;
      })
      .filter((s) => s.length > 10)
      .join("\n");
    if (summaries) {
      parts.push(`【章节摘要(最近${Math.min(10, extractionKeys.length)}章)】\n${summaries}`);
    }
  }

  // 已有世界观
  const { hardRules, softRules, settingLocks } = memory.worldCanon;
  if (hardRules.length > 0 || softRules.length > 0 || settingLocks.length > 0) {
    const existing: string[] = [];
    if (hardRules.length > 0) existing.push(`硬规则(${hardRules.length}条): ` + hardRules.map(r => r.rule).join(" | "));
    if (softRules.length > 0) existing.push(`软规则(${softRules.length}条): ` + softRules.map(r => r.currentBelief).join(" | "));
    if (settingLocks.length > 0) existing.push(`设定锁(${settingLocks.length}个): ` + settingLocks.map(s => s.element).join(" | "));
    parts.push(`【已有世界观】\n${existing.join("\n")}`);
  }

  return parts.join("\n\n");
}

// ─── JSON 解析 ──────────────────────────────────────────────

function parseGenerationJson(raw: string): any | null {
  if (!raw || !raw.trim()) return null;

  let cleaned = raw.trim();

  // 剥离 markdown 代码块
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");

  // 找首尾大括号
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  } else {
    return null;
  }

  let parsed: any = null;

  for (let attempt = 0; attempt < MAX_PARSE_RETRIES; attempt++) {
    try {
      parsed = JSON.parse(cleaned);
      break;
    } catch (_) {
      if (attempt === 0) {
        cleaned = cleaned.replace(/'/g, '"');
      } else if (attempt === 1) {
        cleaned = cleaned.replace(/,(\s*[}\]])/g, "$1");
      } else {
        cleaned = cleaned.replace(/([{,]\s*)(\w+)(\s*:)/g, '$1"$2"$3');
      }
    }
  }

  return parsed;
}

// ─── 标准化 ──────────────────────────────────────────────────

function normalizeHardRules(input: any): Omit<HardRule, "id">[] {
  if (!Array.isArray(input)) return [];
  const validCategories = ["magic", "physics", "biology", "society"];
  return input
    .filter((r: any) => r && r.rule)
    .map((r: any) => ({
      category: validCategories.includes(r.category) ? r.category : "magic",
      rule: String(r.rule),
      exceptions: Array.isArray(r.exceptions) ? r.exceptions.map(String) : [],
    }));
}

function normalizeSoftRules(input: any): Omit<SoftRule, "id" | "revealedAt">[] {
  if (!Array.isArray(input)) return [];
  const validCategories = ["history", "geography", "culture"];
  return input
    .filter((r: any) => r && r.currentBelief && r.truth)
    .map((r: any) => ({
      category: validCategories.includes(r.category) ? r.category : "history",
      currentBelief: String(r.currentBelief),
      truth: String(r.truth),
      revealPrerequisites: Array.isArray(r.revealPrerequisites)
        ? r.revealPrerequisites.map(String)
        : [],
    }));
}

function normalizeSettingLocks(input: any): Omit<SettingLock, "id" | "lockedAt" | "changeLog">[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((l: any) => l && l.element)
    .map((l: any) => ({
      element: String(l.element),
      mutable: l.mutable !== false,
    }));
}

