/**
 * 分层压缩引擎 — 核心压缩函数与叙事单元检测
 *
 * @see 开发执行计划.md 4.4
 * @see types/compression.ts
 */

import { sendChatCompletion } from "../ai/client";
import {
  L1_COMPRESSION_PROMPT,
  L2_COMPRESSION_PROMPT,
  L3_COMPRESSION_PROMPT,
  VOLUME_CAPSULE_PROMPT,
} from "../ai/prompts";
import { useModelRouter } from "../../stores/modelRouter";
import type { CompressionLevelType, NarrativeUnitType, VolumeCapsule } from "../../types/compression";

// ─── 公开类型 ─────────────────────────────────────────────

export interface CompressResult {
  success: boolean;
  compressedContent?: string;
  error?: string;
  usage?: { promptTokens: number; completionTokens: number };
}

export interface DetectionResult {
  type: NarrativeUnitType;
  detected: boolean;
  position?: number;
}

export interface BatchCompressResult {
  success: boolean;
  records: Array<{
    chapterNumber: number;
    fromLevel: CompressionLevelType;
    toLevel: CompressionLevelType;
    compressedContent: string;
    snippetCount: number;
  }>;
  error?: string;
}

// ─── 压缩级别判定 ─────────────────────────────────────────

/**
 * 根据章节编号和总章节数判定压缩级别
 *
 * L0: 最近 20 章（全文保留）
 * L1: 21-50 章（摘要+关键片段）
 * L2: 51-100 章（因果节点+角色快照）
 * L3: 100 章以上（仅宪法层）
 */
export function getLevelForChapter(
  chapterNumber: number,
  totalChapters: number
): CompressionLevelType {
  const distance = totalChapters - chapterNumber;

  if (distance >= 100) return 3;   // L3: constitution_only
  if (distance >= 50) return 2;    // L2: causal_snapshot
  if (distance >= 20) return 1;    // L1: summary_plus_snippets
  return 0;                        // L0: full
}

// ─── AI 压缩 ──────────────────────────────────────────────

const COMPRESSION_SYSTEM_PROMPT =
  "你是一个严格遵循指令的小说内容压缩器。只输出 JSON，不要添加任何解释。";

const COMPRESSION_LEVEL_CONFIG: Record<CompressionLevelType, { prompt: string; maxTokens: number }> = {
  0: { prompt: "", maxTokens: 0 }, // L0 不需压缩
  1: { prompt: L1_COMPRESSION_PROMPT, maxTokens: 2048 },
  2: { prompt: L2_COMPRESSION_PROMPT, maxTokens: 2048 },
  3: { prompt: L3_COMPRESSION_PROMPT, maxTokens: 1024 },
};

/**
 * 对单章内容执行压缩到指定级别
 */
export async function compressChapter(
  content: string,
  level: CompressionLevelType,
  chapterInfo: { title: string; number: number }
): Promise<CompressResult> {
  if (level === 0) {
    return { success: true, compressedContent: content };
  }

  const config = COMPRESSION_LEVEL_CONFIG[level];
  if (!config || !config.prompt) {
    return { success: false, error: `不支持的压缩级别: ${level}` };
  }

  const modelRouter = useModelRouter();
  const route = modelRouter.resolve("compression");
  if (!route) {
    return {
      success: false,
      error: "未配置压缩任务模型。请在「模型管理」中为「压缩」任务绑定模型。",
    };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return { success: false, error: `服务商 ${route.providerId} 不可用` };
  }

  const userPrompt = config.prompt
    .replace("{chapterTitle}", chapterInfo.title || `第${chapterInfo.number}章`)
    .replace("{chapterText}", content);

  try {
    const response = await sendChatCompletion({
      model: route.modelId,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      messages: [
        { role: "system", content: COMPRESSION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      maxTokens: config.maxTokens,
    });

    modelRouter.recordUsage(
      "compression",
      route.providerId,
      route.modelId,
      Math.ceil(content.length * 0.3)
    );

    // 简单 JSON 验证（压缩输出不要求严格容错）
    const cleaned = cleanJsonResponse(response.content);
    if (!cleaned) {
      return { success: false, error: "AI 返回了非 JSON 格式数据", usage: response.usage };
    }

    return { success: true, compressedContent: cleaned, usage: response.usage };
  } catch (err: any) {
    return { success: false, error: err.message ?? "压缩 API 调用失败" };
  }
}

// ─── 卷胶囊 ───────────────────────────────────────────────

/**
 * 为整卷内容生成卷胶囊摘要
 */
export async function createVolumeCapsule(
  chapters: Array<{ number: number; content: string; title: string }>,
  volumeNumber: number
): Promise<{ success: boolean; capsule?: VolumeCapsule; error?: string }> {
  if (chapters.length === 0) {
    return { success: false, error: "卷内无章节" };
  }

  const modelRouter = useModelRouter();
  const route = modelRouter.resolve("compression");
  if (!route) {
    return { success: false, error: "未配置压缩模型" };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) return { success: false, error: "服务商不可用" };

  const chaptersText = chapters
    .map((c) => `【第${c.number}章 ${c.title}】\n${c.content.slice(0, 3000)}`)
    .join("\n\n");

  const userPrompt = VOLUME_CAPSULE_PROMPT
    .replace("{volumeNumber}", String(volumeNumber))
    .replace("{chaptersText}", chaptersText);

  try {
    const response = await sendChatCompletion({
      model: route.modelId,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      messages: [
        { role: "system", content: COMPRESSION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
      maxTokens: 2048,
    });

    let parsed: any;
    try {
      parsed = JSON.parse(cleanJsonResponse(response.content) ?? "{}");
    } catch {
      return { success: false, error: "AI 返回了非 JSON 格式数据" };
    }

    const capsule: VolumeCapsule = {
      volumeNumber,
      summary: parsed.summary ?? "",
      keyEvents: Array.isArray(parsed.keyEvents) ? parsed.keyEvents : [],
      characterArcs: Array.isArray(parsed.characterArcs) ? parsed.characterArcs : [],
      causalSubgraph: Array.isArray(parsed.causalSubgraph) ? parsed.causalSubgraph : [],
      compressedAt: new Date().toISOString(),
    };

    return { success: true, capsule };
  } catch (err: any) {
    return { success: false, error: err.message ?? "卷胶囊生成失败" };
  }
}

// ─── 叙事单元检测（启发式）────────────────────────────────

/**
 * 检测文本中的叙事单元边界
 */
export function detectNarrativeBoundary(text: string): DetectionResult[] {
  const results: DetectionResult[] = [];

  // 场景转换检测
  const sceneTransition = detectSceneTransition(text);
  if (sceneTransition.detected) results.push(sceneTransition);

  // POV 切换检测
  const povSwitch = detectPOVSwitch(text);
  if (povSwitch.detected) results.push(povSwitch);

  // 高潮结束检测
  const climaxEnd = detectClimaxEnd(text);
  if (climaxEnd.detected) results.push(climaxEnd);

  return results;
}

/**
 * 检测场景转换
 * 匹配：分隔线、时间跳转、地点转换标记
 */
function detectSceneTransition(text: string): DetectionResult {
  // 分隔线模式：——、===、___ 单独成行
  const dividerPattern = /^(——+|===+|___+)$/gm;
  const dividerMatch = dividerPattern.exec(text);
  if (dividerMatch) {
    return { type: "scene_transition", detected: true, position: dividerMatch.index };
  }

  // 时间跳转标记
  const timeMarkers = [
    "第二天", "第三天", "次日", "翌日", "当天晚上", "与此同时",
    "转眼间", "不知过了多久", "几天后", "一周后", "一个月后",
    "半年后", "一年后", "多年以后", "与此同时", "就在这时",
  ];
  for (const marker of timeMarkers) {
    const idx = text.indexOf(`\n${marker}`);
    if (idx >= 0) return { type: "scene_transition", detected: true, position: idx };
  }

  // 地点转换标记
  const locationPattern = /(来到|走进|到达|离开|回到|奔向)(了)?[^。\n]{2,10}(\.|。|$)/g;
  const locMatch = locationPattern.exec(text);
  if (locMatch && locMatch.index > text.length * 0.3) {
    // 地点转换出现在文本后半段才可能是场景边界
    return { type: "scene_transition", detected: true, position: locMatch.index };
  }

  return { type: "scene_transition", detected: false };
}

/**
 * 检测 POV 切换
 * 匹配：段落首角色名+视角动词
 */
function detectPOVSwitch(text: string): DetectionResult {
  const paragraphs = text.split(/\n\s*\n/);
  if (paragraphs.length < 2) return { type: "pov_switch", detected: false };

  // 检查每个段落的开头是否包含视角切换标记
  const povMarkers = [
    "看了看", "望着", "心想", "想到", "觉得",
    "看见", "听见", "感觉到", "意识到",
  ];

  for (let i = 1; i < paragraphs.length; i++) {
    const para = paragraphs[i].trim();
    if (para.length < 5 || para.length > 200) continue;

    const firstLine = para.split("\n")[0];
    const hasPOVMarker = povMarkers.some((m) => firstLine.includes(m));
    // 且开头 2-4 字是角色名（匹配常见中文字符）
    const nameMatch = /^([一-鿿]{2,4})[：:，,。]/.exec(firstLine);

    if (hasPOVMarker && nameMatch) {
      return { type: "pov_switch", detected: true, position: text.indexOf(para) };
    }
  }

  // 检测切换词
  const switchMarkers = [
    "另一边", "与此同时", "在另一边", "同一时间",
    "视线转到", "让我们把目光转向",
  ];
  for (const marker of switchMarkers) {
    const idx = text.indexOf(marker);
    if (idx >= 0 && idx > text.length * 0.2) {
      return { type: "pov_switch", detected: true, position: idx };
    }
  }

  return { type: "pov_switch", detected: false };
}

/**
 * 检测高潮结束
 * 匹配：情绪释放、冲突解决标记
 */
function detectClimaxEnd(text: string): DetectionResult {
  const climaxMarkers = [
    "松了一口气", "终于", "一切都结束了", "总算",
    "尘埃落定", "归于平静", "恢复了平静", "结束了",
    "战斗结束了", "一切都过去了", "一切都已结束",
    "长出了一口气", "如释重负", "心头大石",
  ];

  // 高潮标记出现在文本后 50% 区域才算
  const halfPoint = text.length / 2;

  for (const marker of climaxMarkers) {
    const idx = text.lastIndexOf(marker);
    if (idx >= halfPoint) {
      return { type: "climax_end", detected: true, position: idx };
    }
  }

  return { type: "climax_end", detected: false };
}

// ─── 辅助 ─────────────────────────────────────────────────

/**
 * 清理 AI 返回的 JSON 字符串
 * - 剥离 markdown 代码块标记
 * - 提取 {} 或 [] 之间的内容
 */
function cleanJsonResponse(raw: string): string | null {
  if (!raw || !raw.trim()) return null;
  let cleaned = raw.trim();

  // 1. 剥离 markdown 代码块（支持前后有文本的情况）
  cleaned = cleaned.replace(/```(?:json)?\s*/gi, "").replace(/\s*```/gi, "");

  // 2. 找第一个 { / [ 和最后一个 } / ]
  const firstBrace = cleaned.indexOf("{");
  const firstBracket = cleaned.indexOf("[");
  const lastBrace = cleaned.lastIndexOf("}");
  const lastBracket = cleaned.lastIndexOf("]");

  const jsonStart = firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)
    ? firstBrace : firstBracket;
  const jsonEnd = lastBrace >= 0 && (lastBracket < 0 || lastBrace > lastBracket)
    ? lastBrace + 1 : lastBracket + 1;

  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    cleaned = cleaned.slice(jsonStart, jsonEnd);
  }

  // 3. 移除 JSON 中的 // 和 /* */ 注释（部分模型会添加）
  cleaned = cleaned.replace(/\/\/[^\n]*/g, "");
  cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, "");

  // 4. 尝试直接解析
  for (const attempt of [
    () => JSON.parse(cleaned),
    () => JSON.parse(cleaned.replace(/'/g, '"').replace(/,(\s*[}\]])/g, "$1")),
    () => JSON.parse(cleaned.replace(/'/g, '"').replace(/,(\s*[}\]])/g, "$1").replace(/,\s*$/, "")),
  ]) {
    try {
      attempt();
      return cleaned;
    } catch {
      continue;
    }
  }

  return null;
}
