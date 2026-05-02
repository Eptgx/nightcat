/**
 * 分层压缩 — 编排管理器
 *
 * 负责：
 * 1. checkAndCompress() — 写入章节后自动检查并启动压缩
 * 2. getCompressedContext() — 获取指定章节的压缩上下文
 * 3. 压缩历史记录与卷胶囊管理
 *
 * @see 开发执行计划.md 4.4
 */

import { useEditorStore } from "../../stores/editor";
import { useMemoryStore } from "../../stores/memory";
import {
  compressChapter,
  createVolumeCapsule,
  getLevelForChapter,
  detectNarrativeBoundary,
  type DetectionResult,
} from "./engine";
import type {
  CompressionLevelType,
  CompressionRecord,
  VolumeCapsule,
} from "../../types/compression";

interface BatchItem {
  chapterNumber: number;
  currentLevel: CompressionLevelType;
  targetLevel: CompressionLevelType;
  content: string;
  title: string;
}

export interface CheckCompressResult {
  records: CompressionRecord[];
  narrativeBoundaries: DetectionResult[];
}

// ─── CompressionManager ───────────────────────────────────

export class CompressionManager {
  /**
   * 检查并执行压缩
   *
   * 扫描所有章节，对达到压缩阈值的执行压缩升级。
   * 跳过已经压缩过的章节（避免重复压缩）。
   */
  async checkAndCompress(): Promise<CheckCompressResult> {
    const editorStore = useEditorStore();
    const memoryStore = useMemoryStore();
    const totalChapters = editorStore.chapters.length;
    const existingRecords = memoryStore.compressionRecords;

    // 找出需要压缩的章节
    const batch: BatchItem[] = [];

    for (const chapter of editorStore.chapters) {
      const targetLevel = getLevelForChapter(chapter.number, totalChapters);
      const existing = existingRecords.find(
        (r) => r.chapterNumber === chapter.number
      );

      const currentLevel = existing ? existing.toLevel as CompressionLevelType : 0;

      // 如果降级了（目标级别更高）或者已经是同级别，跳过
      if (targetLevel <= currentLevel) continue;

      batch.push({
        chapterNumber: chapter.number,
        currentLevel,
        targetLevel,
        content: chapter.content,
        title: chapter.title,
      });
    }

    // 执行批量压缩
    const records: CompressionRecord[] = [];
    for (const item of batch) {
      // L0→L0 不需要压缩
      if (item.targetLevel === 0) continue;

      // 空内容跳过
      if (!item.content.trim()) continue;

      const result = await compressChapter(item.content, item.targetLevel, {
        title: item.title,
        number: item.chapterNumber,
      });

      if (result.success && result.compressedContent) {
        const record: CompressionRecord = {
          id: `CR-${Date.now().toString(36)}-${item.chapterNumber}`,
          chapterNumber: item.chapterNumber,
          compressedAt: new Date().toISOString(),
          fromLevel: item.currentLevel,
          toLevel: item.targetLevel,
          originalLength: item.content.length,
          compressedLength: result.compressedContent.length,
          snippetCount: countSnippets(result.compressedContent),
        };

        records.push(record);
        memoryStore.addCompressionRecord(record);

        // 存储压缩后的内容（关联到章节）
        memoryStore.setCompressedContent(item.chapterNumber, result.compressedContent);
      }
    }

    // 检测叙事边界
    let narrativeBoundaries: DetectionResult[] = [];
    const currentChapter = editorStore.currentChapter;
    if (currentChapter?.content) {
      narrativeBoundaries = detectNarrativeBoundary(currentChapter.content);
    }

    return { records, narrativeBoundaries };
  }

  /**
   * 获取指定章节的压缩级别
   */
  getLevelForChapter(chapterNumber: number): CompressionLevelType {
    const editorStore = useEditorStore();
    return getLevelForChapter(chapterNumber, editorStore.chapters.length);
  }

  /**
   * 获取指定章节的压缩上下文
   *
   * L0: 返回原内容
   * L1/L2/L3: 从 memoryStore 读取压缩内容（如果有）
   */
  getCompressedContext(chapterNumber: number): string {
    const editorStore = useEditorStore();
    const memoryStore = useMemoryStore();

    const record = memoryStore.compressionRecords.find(
      (r) => r.chapterNumber === chapterNumber
    );

    // 没有被压缩或是 L0 → 返回原文
    if (!record) {
      const chapter = editorStore.chapters.find(
        (c) => c.number === chapterNumber
      );
      return chapter?.content ?? "";
    }

    // 尝试获取压缩内容
    const compressed = memoryStore.getCompressedContent(chapterNumber);
    if (compressed) return compressed;

    // 降级到原文
    const chapter = editorStore.chapters.find(
      (c) => c.number === chapterNumber
    );
    return chapter?.content ?? "";
  }

  /**
   * 获取所有压缩历史记录
   */
  getCompressionHistory(): CompressionRecord[] {
    const memoryStore = useMemoryStore();
    return [...memoryStore.compressionRecords].sort(
      (a, b) => b.chapterNumber - a.chapterNumber
    );
  }

  /**
   * 获取所有卷胶囊
   */
  getVolumeCapsules(): VolumeCapsule[] {
    const memoryStore = useMemoryStore();
    return [...memoryStore.volumeCapsules];
  }

  /**
   * 为指定卷生成胶囊
   */
  async compressVolume(volumeNumber: number): Promise<VolumeCapsule | null> {
    const editorStore = useEditorStore();
    const memoryStore = useMemoryStore();

    // 检查该卷是否已有胶囊
    const existing = memoryStore.volumeCapsules.find(
      (c) => c.volumeNumber === volumeNumber
    );
    if (existing) return existing;

    // 收集卷内所有章节
    const volume = editorStore.volumes.find((v) => v.number === volumeNumber);
    if (!volume) return null;

    const chapters = editorStore.chapters
      .filter((c) => c.volumeId === volume.id)
      .map((c) => ({
        number: c.number,
        content: c.content,
        title: c.title,
      }));

    if (chapters.length === 0) return null;

    const result = await createVolumeCapsule(chapters, volumeNumber);
    if (result.success && result.capsule) {
      memoryStore.addVolumeCapsule(result.capsule);
      return result.capsule;
    }

    return null;
  }
}

// ─── 辅助 ─────────────────────────────────────────────────

/**
 * 粗略统计压缩内容中的片段数量
 */
function countSnippets(content: string): number {
  let count = 0;
  // 统计 JSON 数组元素数量
  const snippetMatch = content.match(/"text":\s*"/g);
  if (snippetMatch) count += snippetMatch.length;
  // 统计 keySnippets/causalNodes 数组
  const nodeMatch = content.match(/"description":\s*"/g);
  if (nodeMatch) count += nodeMatch.length;
  return count > 0 ? count : 1;
}
