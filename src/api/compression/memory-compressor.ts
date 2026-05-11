/**
 * 阶梯式记忆压缩引擎
 *
 * 基于五维矩阵中已提取的结构化记忆（而非原文），
 * 按每 10 章一个 batch 进行 AI 浓缩压缩，再在卷级做二次浓缩。
 *
 * 压缩对象：记忆库中的 ChapterElements（角色动态、事件动态、章节摘要、伏笔追踪）
 * 输出：BatchCompressedMemory / VolumeCompressedMemory
 *
 * @see 开发文档 6.1 节 — 分层压缩机制
 */

import { sendChatCompletion } from "../ai/client";
import {
  BATCH_COMPRESSION_PROMPT,
  VOLUME_COMPRESSION_PROMPT,
} from "../ai/prompts";
import { useModelRouter } from "../../stores/modelRouter";
import type { ChapterElements } from "../../types/memory";
import type {
  BatchCompressedMemory,
  VolumeCompressedMemory,
  CompressionProgress,
} from "../../types/compression";

const COMPRESSION_SYSTEM_PROMPT =
  "你是一个严格遵循指令的小说记忆压缩器。只输出 JSON，不要添加任何解释。";

// ─── 公共 API ─────────────────────────────────────────────

export interface CompressBatchResult {
  success: boolean;
  batch?: BatchCompressedMemory;
  error?: string;
}

export interface CompressVolumeResult {
  success: boolean;
  volume?: VolumeCompressedMemory;
  error?: string;
}

/**
 * 检查哪些 batch 需要压缩
 * 每满 10 章且尚未压缩的 batch 返回待压缩列表
 */
export function getPendingBatches(
  totalChapters: number,
  existingBatches: BatchCompressedMemory[],
  volumeId: string,
  volumeNumber: number,
  batchSize = 10
): Array<{ batchId: string; chapterRange: [number, number]; volumeId: string; volumeNumber: number }> {
  const pending: Array<{ batchId: string; chapterRange: [number, number]; volumeId: string; volumeNumber: number }> = [];
  const existingMap = new Map(existingBatches.map((b) => [b.batchId, b]));

  const batchCount = Math.ceil(totalChapters / batchSize);
  for (let i = 0; i < batchCount; i++) {
    const start = i * batchSize + 1;
    const end = Math.min((i + 1) * batchSize, totalChapters);
    const batchId = `batch-${String(i + 1).padStart(2, "0")}`;

    if (end - start + 1 < batchSize && i < batchCount - 1) continue; // 不满 10 章跳过
    if (end - start + 1 < batchSize && i === batchCount - 1) {
      // 最后一个 batch，不满 10 章也需要
    }
    if (existingMap.has(batchId) && existingMap.get(batchId)!.status === "done") continue;

    pending.push({ batchId, chapterRange: [start, end], volumeId, volumeNumber });
  }

  return pending;
}

/**
 * 检查哪些卷可以压缩（卷内所有 batch 已完成压缩）
 */
export function getPendingVolumes(
  volumes: Array<{ id: string; number: number }>,
  existingVolumes: VolumeCompressedMemory[],
  existingBatches: BatchCompressedMemory[]
): Array<{ volumeId: string; volumeNumber: number }> {
  const doneVolumeIds = new Set(existingVolumes.map((v) => v.volumeId));
  const batchByVolume = new Map<string, BatchCompressedMemory[]>();
  for (const b of existingBatches) {
    if (b.status !== "done") continue;
    const list = batchByVolume.get(b.volumeId) ?? [];
    list.push(b);
    batchByVolume.set(b.volumeId, list);
  }

  return volumes
    .filter((v) => !doneVolumeIds.has(v.id))
    .filter((v) => {
      const volBatches = batchByVolume.get(v.id) ?? [];
      // 卷内所有章节都应有对应 batch（最后一个 batch 可以不满 10 章也算）
      return volBatches.length > 0;
    })
    .map((v) => ({ volumeId: v.id, volumeNumber: v.number }));
}

/**
 * 压缩单个 batch 的记忆
 *
 * @param batchId        - "batch-01"
 * @param chapterRange   - [1, 10]
 * @param extractions    - 该 batch 内所有章节的提取数据
 * @param volumeId       - 所属卷 ID
 * @param volumeNumber   - 所属卷号
 * @param onProgress     - 进度回调
 */
export async function compressBatchMemory(
  batchId: string,
  chapterRange: [number, number],
  extractions: ChapterElements[],
  volumeId: string,
  volumeNumber: number,
  onProgress?: (progress: Partial<CompressionProgress>) => void
): Promise<CompressBatchResult> {
  onProgress?.({ step: "准备提取数据...", percent: 5, currentStep: 0 });

  if (extractions.length === 0) {
    return { success: false, error: "该 batch 内无可用的提取数据" };
  }

  // 构建喂给 AI 的提取数据摘要（精简字段以减少 token 消耗）
  const extractedData = extractions.map((e) => ({
    chapterNumber: e.chapterNumber,
    chapterTitle: e.chapterTitle,
    characterDynamics: e.characterDynamics.map((cd) => ({
      name: cd.name,
      changes: cd.changes,
      triggerEvent: cd.triggerEvent,
      relationshipChanges: cd.relationshipChanges,
    })),
    eventDynamics: e.eventDynamics.map((ed) => ({
      eventId: ed.eventId,
      description: ed.description,
      type: ed.type,
      importance: ed.importance,
      causes: ed.causes,
      effects: ed.effects,
      involvedCharacters: ed.involvedCharacters,
    })),
    chapterSummary: {
      overallSummary: e.chapterSummary.overallSummary,
      scenes: e.chapterSummary.scenes,
      keyDialogues: e.chapterSummary.keyDialogues?.filter((d) => d.importance >= 7),
    },
    foreshadowing: e.foreshadowing,
  }));

  onProgress?.({ step: "正在发送数据给 AI...", percent: 20, currentStep: 1 });

  // 调用 AI
  const modelRouter = useModelRouter();
  const route = modelRouter.resolve("compression");
  if (!route) {
    return { success: false, error: "未配置压缩任务模型" };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return { success: false, error: `服务商 ${route.providerId} 不可用` };
  }

  const userPrompt = BATCH_COMPRESSION_PROMPT
    .replace("{batchId}", batchId)
    .replace("{chapterRange}", `第${chapterRange[0]}章~第${chapterRange[1]}章`)
    .replace("{extractedData}", JSON.stringify(extractedData, null, 2));

  onProgress?.({ step: "AI 正在分析合并中，请稍候...", percent: 40, currentStep: 2 });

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
      maxTokens: 4096,
    });

    modelRouter.recordUsage(
      "compression" as any,
      route.providerId,
      route.modelId,
      Math.ceil(extractedData.length * 100)
    );

    onProgress?.({ step: "正在解析 AI 返回结果...", percent: 80, currentStep: 3 });

    // 解析 JSON
    const cleaned = cleanJsonResponse(response.content);
    if (!cleaned) {
      const preview = response.content.slice(0, 300).replace(/\n/g, "\\n").replace(/\r/g, "");
      return {
        success: false,
        error: `AI 返回了非 JSON 格式数据（响应预览: ${preview}）`,
      };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const preview = cleaned.slice(0, 300).replace(/\n/g, "\\n").replace(/\r/g, "");
      return {
        success: false,
        error: `JSON 解析失败（清洗后预览: ${preview}）`,
      };
    }

    const batch: BatchCompressedMemory = {
      batchId,
      chapterRange,
      volumeId,
      volumeNumber,
      compressedAt: new Date().toISOString(),
      status: "done",
      characters: JSON.stringify(parsed.characters ?? []),
      events: JSON.stringify(parsed.events ?? []),
      summary: parsed.summary ?? "",
      foreshadowing: JSON.stringify(parsed.foreshadowing ?? []),
    };

    onProgress?.({ step: "压缩完成", percent: 100, currentStep: 4 });

    return { success: true, batch };
  } catch (err: any) {
    return { success: false, error: err.message ?? "压缩 API 调用失败" };
  }
}

/**
 * 压缩整卷记忆（基于 batch 浓缩记忆再浓缩）
 */
export async function compressVolumeMemory(
  volumeId: string,
  volumeNumber: number,
  batchMemories: BatchCompressedMemory[],
  onProgress?: (progress: Partial<CompressionProgress>) => void
): Promise<CompressVolumeResult> {
  onProgress?.({ step: "准备批次浓缩数据...", percent: 5, currentStep: 0 });

  if (batchMemories.length === 0) {
    return { success: false, error: "该卷内无已压缩的 batch" };
  }

  // 构建 batch 浓缩数据摘要
  const batchData = batchMemories.map((b) => ({
    batchId: b.batchId,
    chapterRange: b.chapterRange,
    characters: safeParseJson(b.characters),
    events: safeParseJson(b.events),
    summary: b.summary,
    foreshadowing: safeParseJson(b.foreshadowing),
  }));

  onProgress?.({ step: "正在发送整卷记忆给 AI 浓缩...", percent: 30, currentStep: 1 });

  const modelRouter = useModelRouter();
  const route = modelRouter.resolve("compression");
  if (!route) {
    return { success: false, error: "未配置压缩任务模型" };
  }

  const aiStore = (await import("../../stores/ai")).useAIStore();
  const provider = aiStore.getProvider(route.providerId);
  if (!provider) {
    return { success: false, error: `服务商 ${route.providerId} 不可用` };
  }

  const userPrompt = VOLUME_COMPRESSION_PROMPT
    .replace("{volumeNumber}", String(volumeNumber))
    .replace("{batchMemories}", JSON.stringify(batchData, null, 2));

  onProgress?.({ step: "AI 正在生成卷摘要中，请稍候...", percent: 50, currentStep: 2 });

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
      maxTokens: 4096,
    });

    modelRouter.recordUsage(
      "compression" as any,
      route.providerId,
      route.modelId,
      Math.ceil(batchMemories.length * 200)
    );

    onProgress?.({ step: "正在解析卷级结果...", percent: 80, currentStep: 3 });

    const cleaned = cleanJsonResponse(response.content);
    if (!cleaned) {
      const preview = response.content.slice(0, 300).replace(/\n/g, "\\n").replace(/\r/g, "");
      return {
        success: false,
        error: `AI 返回了非 JSON 格式数据（响应预览: ${preview}）`,
      };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const preview = cleaned.slice(0, 300).replace(/\n/g, "\\n").replace(/\r/g, "");
      return {
        success: false,
        error: `JSON 解析失败（清洗后预览: ${preview}）`,
      };
    }

    const volume: VolumeCompressedMemory = {
      volumeId,
      volumeNumber,
      compressedAt: new Date().toISOString(),
      batchIds: batchMemories.map((b) => b.batchId),
      status: "done",
      overallSummary: parsed.overallSummary ?? "",
      characterArcs: JSON.stringify(parsed.characterArcs ?? []),
      keyEvents: JSON.stringify(parsed.keyEvents ?? []),
      causalGraph: parsed.causalGraph ?? "",
      worldSettings: JSON.stringify(parsed.worldSettings ?? []),
    };

    onProgress?.({ step: "卷级压缩完成", percent: 100, currentStep: 4 });

    return { success: true, volume };
  } catch (err: any) {
    return { success: false, error: err.message ?? "卷级压缩 API 调用失败" };
  }
}

/**
 * 获取指定章节的压缩记忆（从 batch 或卷级读取）
 */
export function getCompressedMemoryForChapter(
  chapterNumber: number,
  batches: BatchCompressedMemory[],
  volumes: VolumeCompressedMemory[],
  batchSize = 10
): {
  batch: BatchCompressedMemory | null;
  volume: VolumeCompressedMemory | null;
} {
  const batchIndex = Math.floor((chapterNumber - 1) / batchSize);
  const batchId = `batch-${String(batchIndex + 1).padStart(2, "0")}`;
  const batch = batches.find((b) => b.batchId === batchId && b.status === "done") ?? null;

  const volume = batch
    ? volumes.find((v) => v.volumeId === batch.volumeId && v.status === "done") ?? null
    : null;

  return { batch, volume };
}

// ─── 辅助函数 ─────────────────────────────────────────────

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

function safeParseJson(str: string): any {
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}
