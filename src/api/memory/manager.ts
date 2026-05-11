/**
 * 记忆管理 API — MemoryManager 类
 *
 * 四要素提取 → 五维矩阵更新的完整编排层。
 * 同时提供写作上下文组装与角色一致性校验功能。
 *
 * @see 开发文档 8.1 节
 * @see 开发执行计划.md 4.3 节
 */

import { extractChapterElements, type ChapterElements } from "./engine";
import { CompressionManager } from "../compression/manager";
import {
  getPendingBatches,
  getPendingVolumes,
  compressBatchMemory,
  compressVolumeMemory,
} from "../compression/memory-compressor";
import { useEditorStore } from "../../stores/editor";
import { useMemoryStore } from "../../stores/memory";
import type { Chapter } from "../../stores/editor";
import type {
  TimelineEvent,
  DateCoordinate,
  TimeJump,
} from "../../types/timeline";
import type {
  CausalityNode,
} from "../../types/causality";
import type {
  CharacterState,
  ConstitutionValidationResult,
} from "../../types/character";
import type { ForeshadowingItem } from "../../types/foreshadowing";

// ─── 公开类型 ─────────────────────────────────────────────

export interface SceneContext {
  volumeNumber?: number;
  chapterNumber?: number;
  sceneSetting?: string;
  currentLocation?: string;
  currentPOV?: string;
  involvedCharacters?: string[];
}

// ─── 外部辅助：自动压缩触发 ─────────────────────────

/**
 * 提取记忆后自动检测并触发 batch/卷级压缩
 */
async function triggerAutoCompression(
  memoryStore: ReturnType<typeof useMemoryStore>,
  editorStore: ReturnType<typeof useEditorStore>
): Promise<void> {
  const totalCh = editorStore.chapters.length;
  if (totalCh === 0) return;

  const firstVol = editorStore.volumes[0];
  if (!firstVol) return;

  // 查找待压缩的 batch
  const pending = getPendingBatches(
    totalCh,
    memoryStore.compressedBatchList,
    firstVol.id,
    firstVol.number
  );

  for (const item of pending) {
    const extractions: any[] = [];
    for (let ch = item.chapterRange[0]; ch <= item.chapterRange[1]; ch++) {
      const extraction = memoryStore.getChapterExtraction(ch);
      if (extraction) extractions.push(extraction);
    }
    if (extractions.length === 0) continue;

    const result = await compressBatchMemory(
      item.batchId,
      item.chapterRange,
      extractions,
      item.volumeId,
      item.volumeNumber
    );
    if (result.success && result.batch) {
      memoryStore.setBatchCompressedMemory(result.batch);
    }
  }

  // 查找待压缩的卷
  const volPending = getPendingVolumes(
    editorStore.volumes,
    memoryStore.compressedVolumeList,
    memoryStore.compressedBatchList
  );

  for (const item of volPending) {
    const batches = memoryStore.compressedBatchList.filter(
      (b) => b.volumeId === item.volumeId && b.status === "done"
    );
    if (batches.length === 0) continue;

    const result = await compressVolumeMemory(item.volumeId, item.volumeNumber, batches);
    if (result.success && result.volume) {
      memoryStore.setVolumeCompressedMemory(result.volume);
    }
  }
}


export interface PriorityContext {
  priority1: string[]; // 必须严格遵循
  priority2: string[]; // 参考使用
  priority3: string[]; // 不可违背
}

export interface WritingContext {
  novelTitle: string;
  currentChapter: number;
  currentDate: string;
  sceneContext: string;
  priorities: PriorityContext;
  totalLength: number;
}

export interface MemoryWriteReport {
  success: boolean;
  chapterNumber: number;
  chapterTitle: string;
  error?: string;
  stats: {
    charactersExtracted: number;
    eventsExtracted: number;
    foreshadowingsTracked: number;
    timelineUpdated: boolean;
    causalityUpdated: boolean;
    characterLinks?: number;
    causalityLinks?: number;
    foreshadowingLinks?: number;
  };
  compressionApplied?: boolean;
  compressionRecordCount?: number;
}

// ─── MemoryManager ────────────────────────────────────────

export class MemoryManager {
  /**
   * 对指定章节执行四要素提取并更新五维记忆矩阵。
   *
   * 完整流程：
   *   提取四要素 → 更新时间轴 → 更新因果图
   *   → 更新角色状态 → 更新伏笔追踪 → 校验世界观
   */
  async writeChapterMemory(
    chapterId?: string,
    onProgress?: (step: number, label: string) => void
  ): Promise<MemoryWriteReport> {
    const editorStore = useEditorStore();
    const chapter = chapterId
      ? editorStore.chapters.find((c) => c.id === chapterId)
      : editorStore.currentChapter;

    if (!chapter) {
      return {
        success: false,
        chapterNumber: 0,
        chapterTitle: "",
        error: `章节 ${chapterId ?? "current"} 不存在`,
        stats: { charactersExtracted: 0, eventsExtracted: 0, foreshadowingsTracked: 0, timelineUpdated: false, causalityUpdated: false, characterLinks: 0, causalityLinks: 0, foreshadowingLinks: 0 },
      };
    }

    if (!chapter.content.trim()) {
      return {
        success: false,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        error: "章节内容为空",
        stats: { charactersExtracted: 0, eventsExtracted: 0, foreshadowingsTracked: 0, timelineUpdated: false, causalityUpdated: false, characterLinks: 0, causalityLinks: 0, foreshadowingLinks: 0 },
      };
    }

    // 1. 四要素提取
    const result = await extractChapterElements(chapter.id);
    if (!result.success || !result.data) {
      return {
        success: false,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        error: result.error ?? "四要素提取失败",
        stats: { charactersExtracted: 0, eventsExtracted: 0, foreshadowingsTracked: 0, timelineUpdated: false, causalityUpdated: false, characterLinks: 0, causalityLinks: 0, foreshadowingLinks: 0 },
      };
    }

    const elements = result.data;
    const memoryStore = useMemoryStore();
    onProgress?.(1, "正在更新事件轴...");

    // 2. 更新五维矩阵
    try {
      this.updateTimeline(elements, chapter);
      onProgress?.(2, "正在更新因果图...");

      this.updateCausality(elements, chapter);
      onProgress?.(3, "正在更新人物状态...");

      this.updateCharacters(elements, chapter);
      onProgress?.(4, "正在更新伏笔追踪...");

      this.updateForeshadowing(elements, chapter);

      // 3. 自动关联：伏笔 ↔ 角色/因果/伏笔
      onProgress?.(5, "正在建立角色关联...");
      this.autoLinkCharacters(chapter, elements);
      onProgress?.(6, "正在建立因果关联...");
      this.autoLinkCausality(chapter, elements);
      onProgress?.(7, "正在建立伏笔关联...");
      this.autoLinkForeshadowings(chapter, elements);

      onProgress?.(8, "正在写入数据库...");
      memoryStore.markChapterUpdated(chapter.number);
      memoryStore.saveChapterExtraction(elements);

      // 3. 触发压缩检查
      let compressionApplied = false;
      let compressionRecordCount = 0;
      try {
        const cm = new CompressionManager();
        const result = await cm.checkAndCompress();
        compressionApplied = result.records.length > 0;
        compressionRecordCount = result.records.length;
      } catch {
        // 压缩失败不应阻塞主线流程
      }

      // 4. 阶梯式记忆压缩（自动模式）
      if (memoryStore.compressionConfig.mode === "auto" && memoryStore.compressionConfig.autoCompressOnExtract) {
        try {
          await triggerAutoCompression(memoryStore, useEditorStore());
        } catch {
          // 异步压缩失败不阻塞主线
        }
      }

      // 统计关联数据
      const createdIds = new Set(
        elements.foreshadowing
          .filter(ft => ft.action === "create")
          .map(ft => {
            const rawId = ft.id ?? `FS-${Date.now().toString(36).toUpperCase()}`;
            return `ch${chapter.number}-${rawId}`;
          })
      );
      let characterLinks = 0, causalityLinks = 0, foreshadowingLinks = 0;
      for (const fs of memoryStore.foreshadowing.foreshadowings) {
        if (createdIds.has(fs.id)) {
          if (fs.network.relatedCharacters.length > 0) characterLinks++;
          if (fs.network.relatedCausalityNodes.length > 0) causalityLinks++;
          if (fs.network.relatedForeshadowings.length > 0) foreshadowingLinks++;
        }
      }

      return {
        success: true,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        stats: {
          charactersExtracted: elements.characterDynamics.length,
          eventsExtracted: elements.eventDynamics.length,
          foreshadowingsTracked: elements.foreshadowing.length,
          timelineUpdated: elements.eventDynamics.length > 0,
          causalityUpdated: elements.eventDynamics.some(
            (e) => e.causes.length > 0 || e.effects.length > 0
          ),
          characterLinks,
          causalityLinks,
          foreshadowingLinks,
        },
        compressionApplied,
        compressionRecordCount,
      };
    } catch (err: any) {
      return {
        success: false,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        error: `矩阵更新失败: ${err.message}`,
        stats: { charactersExtracted: elements.characterDynamics.length, eventsExtracted: elements.eventDynamics.length, foreshadowingsTracked: elements.foreshadowing.length, timelineUpdated: false, causalityUpdated: false, characterLinks: 0, causalityLinks: 0, foreshadowingLinks: 0 },
      };
    }
  }

  // ─── 内部：各维度更新 ──────────────────────────────

  private updateTimeline(elements: ChapterElements, chapter: Chapter) {
    const memoryStore = useMemoryStore();

    // 生成当前章节对应的时间坐标（基于已有映射递增，或创建默认值）
    const dateCoord: DateCoordinate = {
      era: memoryStore.timeline.calendar.era,
      year: Math.ceil(chapter.number / 12) + 1,
      month: memoryStore.timeline.calendar.months[
        (chapter.number - 1) % memoryStore.timeline.calendar.months.length
      ] ?? "一月",
      day: ((chapter.number - 1) * 3 % memoryStore.timeline.calendar.daysPerMonth) + 1,
    };

    // 添加时间轴事件（ID 加章节前缀确保全局唯一）
    for (const ed of elements.eventDynamics) {
      const event: TimelineEvent = {
        id: `ch${chapter.number}-${ed.eventId}`,
        date: dateCoord,
        chapter: chapter.number,
        narrativeTime: chapter.number,
        readingTime: elements.chapterSummary.scenes.length || 1,
        description: ed.description,
        type: ed.type,
        involvedCharacters: ed.involvedCharacters,
        location: ed.location ?? "未知",
      };
      memoryStore.addTimelineEvent(event);
    }

    // 检测时间跳跃（与上一章的时间坐标对比）
    const lastMapping = memoryStore.timeline.chapterMapping
      .filter((m) => m.chapterNumber < chapter.number)
      .sort((a, b) => b.chapterNumber - a.chapterNumber)[0];

    if (lastMapping) {
      const gapMonths = this.calculateMonthGap(lastMapping.date, dateCoord, memoryStore.timeline.calendar);
      if (gapMonths > 1) {
        const jump: TimeJump = {
          from: lastMapping.date,
          to: dateCoord,
          chapter: chapter.number,
          narrativeGap: `${gapMonths} 个月`,
        };
        memoryStore.addTimeJump(jump);
      }
    }

    // 更新章节 → 时间映射
    memoryStore.addChapterMapping(chapter.number, dateCoord);
  }

  private updateCausality(elements: ChapterElements, chapter: Chapter) {
    const memoryStore = useMemoryStore();

    for (const ed of elements.eventDynamics) {
      // 添加/更新节点（ID 加章节前缀确保全局唯一）
      const node: CausalityNode = {
        id: `ch${chapter.number}-${ed.eventId}`,
        event: ed.description,
        chapter: chapter.number,
        importance: ed.importance,
        type: ed.causes.length > 0 && ed.effects.length > 0
          ? "both"
          : ed.causes.length > 0
            ? "effect"
            : "cause",
        causes: ed.causes.map((id: string) => `ch${chapter.number}-${id}`),
        effects: ed.effects.map((id: string) => `ch${chapter.number}-${id}`),
        status: ed.effects.length === 0 ? "pending" : "resolved",
      };
      memoryStore.addCausalityNode(node);

      // 添加因果边
      for (const causeId of ed.causes) {
        memoryStore.addCausalityEdge({
          from: `ch${chapter.number}-${causeId}`,
          to: `ch${chapter.number}-${ed.eventId}`,
          relation: "triggers",
          delay: `${chapter.number} 章`,
          strength: ed.importance >= 7 ? 0.8 : 0.4,
        });
      }

      // 标记未解决的影响（ID 加章节前缀）
      if (ed.effects.length === 0 && ed.importance >= 7) {
        const unresolvedSet = new Set(memoryStore.causalityGraph.unresolvedEffects);
        unresolvedSet.add(`ch${chapter.number}-${ed.eventId}`);
        memoryStore.causalityGraph.unresolvedEffects = Array.from(unresolvedSet);
      }
    }
  }

  private updateCharacters(elements: ChapterElements, chapter: Chapter) {
    const memoryStore = useMemoryStore();

    for (const cd of elements.characterDynamics) {
      const profile = memoryStore.getOrCreateCharacter(cd.name, cd.characterId);

      // 更新角色状态
      const changes = cd.changes;
      const newState: CharacterState = {
        physical: changes.physical?.after ?? profile.currentState?.physical ?? "正常",
        mental: changes.mental?.after ?? profile.currentState?.mental ?? "平静",
        social: changes.social?.after ?? profile.currentState?.social ?? "中立",
        knowledge: changes.knowledge?.after ?? profile.currentState?.knowledge ?? "未知",
        possessions: profile.currentState?.possessions ?? [],
        location: profile.currentState?.location ?? "未知",
      };
      memoryStore.updateCharacterState(
        profile.id,
        newState,
        chapter.number,
        cd.triggerEvent ?? `第${chapter.number}章事件`,
      );

      // 更新关系
      if (cd.relationshipChanges) {
        for (const rc of cd.relationshipChanges) {
          const targetProfile = memoryStore.getOrCreateCharacter(rc.targetName);
          memoryStore.updateRelationship(profile.id, targetProfile.id, rc.targetName, rc.to);
          // 双向关系
          memoryStore.updateRelationship(targetProfile.id, profile.id, cd.name, rc.to);
        }
      }
    }
  }

  private updateForeshadowing(elements: ChapterElements, chapter: Chapter) {
    const memoryStore = useMemoryStore();

    for (const ft of elements.foreshadowing) {
      switch (ft.action) {
        case "create": {
          // 带章节前缀的 ID，避免跨章碰撞（与时间轴/因果节点保持一致）
          const rawId = ft.id ?? `FS-${Date.now().toString(36).toUpperCase()}`;
          const prefixedId = `ch${chapter.number}-${rawId}`;
          const item: ForeshadowingItem = {
            id: prefixedId,
            creation: {
              chapter: chapter.number,
              originalText: ft.originalText ?? "",
              intent: ft.intent ?? "",
            },
            status: "active",
            recoveryPlan: ft.plannedRecoveryVolume
              ? {
                  plannedVolume: ft.plannedRecoveryVolume,
                  plannedMethod: "",
                  prerequisites: [],
                }
              : undefined,
            network: {
              relatedForeshadowings: [],
              relatedCharacters: [],
              relatedCausalityNodes: [],
            },
            lastMentionedChapter: chapter.number,
          };
          memoryStore.addForeshadowingItem(item);
          break;
        }
        case "recover": {
          if (ft.id) {
            // 1. 精确 ID 匹配（优先）
            const exactId = ft.id.startsWith("ch") ? ft.id : `ch${chapter.number}-${ft.id}`;
            memoryStore.updateForeshadowingStatus(exactId, "recovered");
            // 2. 按意图文本回退匹配（AI 可能不知道前缀 ID）
            if (ft.intent) {
              const fallback = memoryStore.findActiveForeshadowingByIntent(ft.intent);
              if (fallback && fallback.status !== "recovered") {
                memoryStore.updateForeshadowingStatus(fallback.id, "recovered");
              }
            }
          }
          break;
        }
        case "strengthen": {
          if (ft.id) {
            const exactId = ft.id.startsWith("ch") ? ft.id : `ch${chapter.number}-${ft.id}`;
            memoryStore.updateForeshadowingStatus(exactId, "strengthened");
            if (ft.intent) {
              const fallback = memoryStore.findActiveForeshadowingByIntent(ft.intent);
              if (fallback && fallback.status !== "strengthened") {
                memoryStore.updateForeshadowingStatus(fallback.id, "strengthened");
              }
            }
          }
          break;
        }
      }
    }
  }

  // ─── 自动关联：伏笔 ↔ 角色/因果/伏笔 ──────────

  /**
   * 自动关联伏笔与角色：在章节文本中匹配角色名
   */
  private autoLinkCharacters(chapter: Chapter, elements: ChapterElements) {
    const memoryStore = useMemoryStore();
    const chapterText = this.stripHtml(chapter.content);
    const createdTracks = elements.foreshadowing.filter(ft => ft.action === "create");

    for (const track of createdTracks) {
      const allChars = memoryStore.characters;
      const matchedIds = allChars
        .filter(c => c.name && chapterText.includes(c.name))
        .map(c => c.id);

      // 找到该伏笔在 store 中的完整对象
      const rawId = track.id ?? `FS-${Date.now().toString(36).toUpperCase()}`;
      const prefixedId = `ch${chapter.number}-${rawId}`;
      if (matchedIds.length > 0) {
        memoryStore.updateForeshadowingNetwork(prefixedId, {
          relatedCharacters: matchedIds,
          relatedCausalityNodes: [],
          relatedForeshadowings: [],
        });
      }
    }
  }

  /**
   * 自动关联伏笔与因果：在章节文本中匹配因果节点描述
   */
  private autoLinkCausality(chapter: Chapter, elements: ChapterElements) {
    const memoryStore = useMemoryStore();
    const chapterText = this.stripHtml(chapter.content);
    const createdTracks = elements.foreshadowing.filter(ft => ft.action === "create");

    for (const track of createdTracks) {
      const rawId = track.id ?? `FS-${Date.now().toString(36).toUpperCase()}`;
      const prefixedId = `ch${chapter.number}-${rawId}`;

      // 获取当前伏笔，保留已有网络数据
      const existing = memoryStore.foreshadowing.foreshadowings.find(f => f.id === prefixedId);
      if (!existing) continue;

      const matchedIds = memoryStore.causalityGraph.nodes
        .filter(n => chapterText.includes(n.event))
        .map(n => n.id);

      if (matchedIds.length > 0) {
        memoryStore.updateForeshadowingNetwork(prefixedId, {
          relatedCharacters: existing.network.relatedCharacters,
          relatedCausalityNodes: matchedIds,
          relatedForeshadowings: existing.network.relatedForeshadowings,
        });
      }
    }
  }

  /**
   * 自动关联伏笔间关联：在章节文本中匹配其他伏笔的意图描述
   */
  private autoLinkForeshadowings(chapter: Chapter, elements: ChapterElements) {
    const memoryStore = useMemoryStore();
    const chapterText = this.stripHtml(chapter.content);
    const createdTracks = elements.foreshadowing.filter(ft => ft.action === "create");

    for (const track of createdTracks) {
      const rawId = track.id ?? `FS-${Date.now().toString(36).toUpperCase()}`;
      const prefixedId = `ch${chapter.number}-${rawId}`;

      const existing = memoryStore.foreshadowing.foreshadowings.find(f => f.id === prefixedId);
      if (!existing) continue;

      const matchedIds = memoryStore.foreshadowing.foreshadowings
        .filter(f => f.id !== prefixedId && f.creation.intent && chapterText.includes(f.creation.intent))
        .map(f => f.id);

      if (matchedIds.length > 0) {
        memoryStore.updateForeshadowingNetwork(prefixedId, {
          relatedCharacters: existing.network.relatedCharacters,
          relatedCausalityNodes: existing.network.relatedCausalityNodes,
          relatedForeshadowings: matchedIds,
        });
      }
    }
  }

  // ─── 辅助：月份差计算 ────────────────────────────

  private calculateMonthGap(from: DateCoordinate, to: DateCoordinate, calendar: { months: string[] }): number {
    const fromIdx = calendar.months.indexOf(from.month);
    const toIdx = calendar.months.indexOf(to.month);
    if (fromIdx < 0 || toIdx < 0) return 0;
    return (to.year - from.year) * 12 + (toIdx - fromIdx);
  }

  // ─── 上下文组装 ─────────────────────────────────────

  /**
   * 为 AI 写作组装上下文（三层优先级）。
   *
   * 优先级 1 — 即时上下文，必须严格遵循
   * 优先级 2 — 高度相关记忆，参考使用
   * 优先级 3 — 全局约束，不可违背
   */
  async assembleWritingContext(
    chapterNumber: number,
    sceneContext?: SceneContext
  ): Promise<WritingContext> {
    const editorStore = useEditorStore();
    const memoryStore = useMemoryStore();
    const projectStore = (await import("../../stores/project")).useProjectStore();

    const novelTitle = projectStore.project.title || "未命名小说";
    const sceneDesc = this.formatSceneContext(sceneContext);

    // 整理各优先级内容
    const priority1: string[] = [];
    const priority2: string[] = [];
    const priority3: string[] = [];

    // === 优先级 1：即时上下文 ===

    // 最近 3 章原始文本
    const recentChapters = this.getRecentChapters(chapterNumber, 3, editorStore.chapters);
    if (recentChapters.length > 0) {
      const recentText = recentChapters
        .map((c) => `【第${c.number}章 ${c.title}】\n${this.stripHtml(c.content).slice(0, 2000)}`)
        .join("\n\n");
      priority1.push(`【最近${recentChapters.length}章原始记忆】\n${recentText}`);
    }

    // 活跃伏笔
    const activeFS = memoryStore.activeForeshadowings;
    if (activeFS.length > 0) {
      const fsText = activeFS
        .map((f) => `[${f.id}] ${f.creation.intent} (状态: ${f.status}, 提及章节: ${f.lastMentionedChapter})`)
        .join("\n");
      priority1.push(`【当前卷活跃伏笔状态】\n${fsText}`);
    }

    // 已到期/即将到期的伏笔提醒
    const overdueFS = activeFS.filter((f) => {
      if (f.recoveryPlan?.plannedChapter && f.recoveryPlan.plannedChapter <= chapterNumber) return true;
      if (f.recoveryPlan?.plannedVolume && f.recoveryPlan.plannedVolume * 20 <= chapterNumber) return true;
      return false;
    });
    if (overdueFS.length > 0) {
      const overdueText = overdueFS
        .map((f) => {
          const deadline = f.recoveryPlan?.plannedChapter
            ? `第${f.recoveryPlan.plannedChapter}章`
            : `第${f.recoveryPlan?.plannedVolume}卷`;
          return `⚠️ [${f.id}] ${f.creation.intent}（截止: ${deadline}，当前: 第${chapterNumber}章）`;
        })
        .join("\n");
      priority1.push(`【⚠️ 已到期待回收伏笔】\n${overdueText}`);
    }

    // 角色当前状态
    const charStates = memoryStore.characterStateSummary;
    if (charStates.length > 0) {
      const stateText = charStates
        .map((c) => `${c.name}: 体力=${c.state?.physical ?? "?"}, 心境=${c.state?.mental ?? "?"}, 社交=${c.state?.social ?? "?"}`)
        .join("\n");
      priority1.push(`【主要角色当前状态】\n${stateText}`);
    }

    // === 优先级 2：高度相关记忆 ===

    // 相关因果图子图（与当前场景角色关联的未解决事件）
    const involvedChars = sceneContext?.involvedCharacters ?? [];
    if (involvedChars.length > 0 && memoryStore.causalityGraph.nodes.length > 0) {
      const relevantNodes = memoryStore.causalityGraph.nodes.filter(
        (n) => n.status === "pending" || involvedChars.some((c) => n.event.includes(c))
      );
      if (relevantNodes.length > 0) {
        const causalText = relevantNodes
          .slice(0, 10)
          .map((n) => `[${n.id}] ${n.event} (重要性: ${n.importance})`)
          .join("\n");
        priority2.push(`【相关因果图子图】\n${causalText}`);
      }
    }

    // 待回收伏笔
    const readyFS = memoryStore.foreshadowing.foreshadowings.filter(
      (f) => f.status === "ready"
    );
    if (readyFS.length > 0) {
      const recoveryText = readyFS
        .map((f) => `[${f.id}] ${f.creation.originalText.slice(0, 100)}`)
        .join("\n");
      priority2.push(`【待回收伏笔原始片段】\n${recoveryText}`);
    }

    // 世界观设定（当前场景相关）
    if (sceneContext?.sceneSetting) {
      const relevantRules = memoryStore.worldCanon.softRules.filter(
        (r) => sceneContext.sceneSetting!.includes(r.category) || r.currentBelief.includes(sceneContext.sceneSetting!)
      );
      if (relevantRules.length > 0) {
        priority2.push(`【场景相关世界设定】\n${relevantRules.map((r) => `[${r.category}] ${r.currentBelief}`).join("\n")}`);
      }
    }

    // === 优先级 3：全局约束 ===

    // 角色宪法
    const constitutions = memoryStore.characters.filter((c) => c.constitution);
    if (constitutions.length > 0) {
      const constText = constitutions
        .map((c) => `${c.name} 宪法: 原则[${c.constitution!.corePrinciples.join(", ")}], 恐惧[${c.constitution!.fears.join(", ")}]`)
        .join("\n");
      priority3.push(`【角色宪法】\n${constText}`);
    }

    // 世界硬规则
    if (memoryStore.worldCanon.hardRules.length > 0) {
      const hardRulesText = memoryStore.worldCanon.hardRules
        .map((r) => `[${r.category}] ${r.rule}`)
        .join("\n");
      priority3.push(`【世界硬规则】\n${hardRulesText}`);
    }

    // 故事主题
    if (novelTitle !== "未命名小说") {
      priority3.push(`【故事主题】\n《${novelTitle}》`);
    }

    // 组装结果
    const allParts = [...priority1, ...priority2, ...priority3];
    const totalLength = allParts.reduce((sum, p) => sum + p.length, 0);

    const context: WritingContext = {
      novelTitle,
      currentChapter: chapterNumber,
      currentDate: this.guessCurrentDate(memoryStore.lastUpdatedChapter),
      sceneContext: sceneDesc,
      priorities: { priority1, priority2, priority3 },
      totalLength,
    };

    return this.optimizeContextLength(context);
  }

  // ─── 辅助：上下文优化 ──────────────────────────────

  /**
   * 确保上下文总长度不超过模型上下文窗口的限制。
   * 截断优先级：先截 P2 的详细内容，再截 P1 的历史章节文本。
   */
  private optimizeContextLength(context: WritingContext, maxTokens: number = 8000): WritingContext {
    const maxChars = maxTokens * 2; // 中文字符 ≈ 2 tokens
    if (context.totalLength <= maxChars) return context;

    const p2 = context.priorities.priority2;
    // 从 P2 末尾开始截断
    while (p2.length > 0 && context.totalLength > maxChars) {
      const removed = p2.pop()!;
      context.totalLength -= removed.length;
    }

    // 如果还不够，截断 P1 中的历史章节文本（保留最近 1 章）
    if (context.totalLength > maxChars) {
      const p1 = context.priorities.priority1;
      for (let i = p1.length - 1; i >= 0; i--) {
        if (context.totalLength <= maxChars) break;
        if (p1[i].startsWith("【最近")) {
          // 截断到保留关键信息
          const lines = p1[i].split("\n");
          const kept = lines.slice(0, Math.min(3, lines.length)).join("\n");
          const diff = p1[i].length - kept.length;
          p1[i] = kept + "\n...(截断)";
          context.totalLength -= diff;
        }
      }
    }

    return context;
  }

  // ─── 角色一致性校验 ─────────────────────────────────

  /**
   * 校验角色行为是否一致。
   *
   * 三层检查：
   * 1. 宪法层 — 行为是否违反角色核心原则/恐惧/驱动
   * 2. 状态层 — 行为是否与当前状态矛盾
   * 3. 历史层 — 行为是否与历史行为矛盾
   */
  validateCharacterConsistency(
    characterId: string,
    proposedAction: string,
    _sceneContext?: SceneContext
  ): ConstitutionValidationResult {
    const memoryStore = useMemoryStore();
    const profile = memoryStore.characters.find((c) => c.id === characterId);

    if (!profile) {
      return {
        passed: true,
        violations: [],
        suggestions: ["角色未在记忆矩阵中注册，跳过校验"],
      };
    }

    const violations: string[] = [];
    const suggestions: string[] = [];
    const actionLower = proposedAction.toLowerCase();

    // 1. 宪法层校验
    if (profile.constitution) {
      const c = profile.constitution;

      // 核心原则检查
      for (const principle of c.corePrinciples) {
        if (this.actionViolatesPrinciple(actionLower, principle)) {
          violations.push(`行为违反了核心原则「${principle}」`);
          suggestions.push(`角色的行为应当符合「${principle}」的原则`);
        }
      }

      // 恐惧检查
      for (const fear of c.fears) {
        if (actionLower.includes(fear.toLowerCase())) {
          violations.push(`行为触及了角色的恐惧「${fear}」`);
          suggestions.push(`考虑让角色表现出对「${fear}」的回避或挣扎`);
        }
      }

      // 驱动检查
      const matchedDrive = c.drives.find((d) => actionLower.includes(d.toLowerCase()));
      if (matchedDrive) {
        suggestions.push(`行为符合角色驱动「${matchedDrive}」，可以强化这一动机`);
      }
    }

    // 2. 状态层校验
    if (profile.currentState) {
      const state = profile.currentState;
      if (state.physical === "重伤" || state.physical === "昏迷") {
        if (actionLower.includes("战斗") || actionLower.includes("奔跑")) {
          violations.push(`角色当前状态为「${state.physical}」，无法进行剧烈活动`);
        }
      }
      if (state.mental === "恐惧" && actionLower.includes("勇敢")) {
        suggestions.push(`角色当前处于恐惧状态，勇敢行为需要合理的动机转折`);
      }
    }

    // 3. 历史层校验（简单实现：检查最近的行为模式）
    if (profile.stateHistory.length > 2) {
      const recentStates = profile.stateHistory.slice(-3);
      const hasContradictoryAction = recentStates.some((s) => {
        // 如果角色刚做过完全相反的事情，标记
        return s.triggerEvent.includes("拒绝") && actionLower.includes("同意");
      });
      if (hasContradictoryAction) {
        violations.push("行为与近期历史矛盾（角色刚拒绝了类似事情）");
        suggestions.push("建议添加中间事件解释角色的态度转变");
      }
    }

    return {
      passed: violations.length === 0,
      violations,
      suggestions: suggestions.slice(0, 3),
    };
  }

  /**
   * 对指定角色执行全维度校验（无 proposedAction 约束版本）
   *
   * 遍历角色的宪法、状态、历史三层，返回所有违规和建议。
   * 与 validateCharacterConsistency 不同的是，此方法不依赖
   * proposedAction 的关键词匹配，而是检查角色数据自身的结构一致性。
   */
  validateCharacter(characterId: string): ConstitutionValidationResult {
    const memoryStore = useMemoryStore();
    const profile = memoryStore.characters.find((c) => c.id === characterId);

    if (!profile) {
      return {
        passed: true,
        violations: [],
        suggestions: ["角色未在记忆矩阵中注册"],
      };
    }

    const violations: string[] = [];
    const suggestions: string[] = [];

    // 1. 宪法层校验 — 检查宪法是否完整
    if (profile.constitution) {
      const c = profile.constitution;
      if (c.corePrinciples.length === 0) {
        suggestions.push(`「${profile.name}」尚未设定核心原则`);
      }
      if (c.fears.length === 0) {
        suggestions.push(`「${profile.name}」尚未设定恐惧`);
      }
      if (c.drives.length === 0) {
        suggestions.push(`「${profile.name}」尚未设定驱动`);
      }
    } else {
      suggestions.push(`「${profile.name}」尚未设定宪法（核心原则/恐惧/驱动）`);
    }

    // 2. 状态层校验 — 检查是否有当前状态和历史
    if (profile.currentState) {
      const state = profile.currentState;
      // 检查是否有维度过低的状态需要关注
      const lowStates: string[] = [];
      if (state.physical === "重伤" || state.physical === "昏迷") lowStates.push(`体能:${state.physical}`);
      if (state.mental === "恐惧" || state.mental === "崩溃") lowStates.push(`心境:${state.mental}`);
      if (lowStates.length > 0) {
        violations.push(`角色「${profile.name}」当前状态异常（${lowStates.join("、")}），建议安排恢复剧情`);
      }
    } else {
      suggestions.push(`「${profile.name}」尚无当前状态记录`);
    }

    // 3. 历史层校验 — 检查状态历史连续性
    if (profile.stateHistory.length > 0) {
      // 检查最近的状态是否有突变
      const recent = profile.stateHistory.slice(-3);
      if (recent.length >= 2) {
        const last = recent[recent.length - 1];
        const prev = recent[recent.length - 2];
        if (last.state.physical !== prev.state.physical) {
          suggestions.push(`「${profile.name}」体能状态在第${last.chapter}章发生变化: ${prev.state.physical} → ${last.state.physical}`);
        }
      }
    } else {
      suggestions.push(`「${profile.name}」尚无状态历史记录`);
    }

    // 4. 关系层校验 — 检查关系是否对称
    if (profile.relationships.length === 0) {
      suggestions.push(`「${profile.name}」尚未建立任何关系`);
    }

    return {
      passed: violations.length === 0,
      violations,
      suggestions: suggestions.slice(0, 5),
    };
  }

  // ─── 内部辅助 ─────────────────────────────────────────

  /** 行为是否违反原则（简单关键词 + 语义判断） */
  private actionViolatesPrinciple(actionLower: string, principle: string): boolean {
    const principleLower = principle.toLowerCase();
    // 如果原则包含"不/不能/不得"，尝试检测反面行为
    if (principleLower.includes("不")) {
      const forbiddenWords = principleLower.replace(/不\S*/g, "").trim().split(/\s+/);
      return forbiddenWords.some((w) => w.length > 1 && actionLower.includes(w));
    }
    return false;
  }

  /** 获取最近 N 章 */
  private getRecentChapters(currentNumber: number, count: number, allChapters: Chapter[]): Chapter[] {
    // 过滤出编号 <= currentNumber 的，取最后 count 章，排除当前章
    const before = allChapters
      .filter((c) => c.number < currentNumber)
      .sort((a, b) => b.number - a.number)
      .slice(0, count)
      .reverse();
    return before;
  }

  /** 从当前章节编号猜测故事时间 */
  private guessCurrentDate(lastChapterNumber: number): string {
    const era = "默认纪元";
    const year = Math.ceil(lastChapterNumber / 12) + 1;
    const month = ((lastChapterNumber - 1) % 12) + 1;
    return `${era}·${year}年${month}月`;
  }

  /** 格式化场景上下文为文本 */
  private formatSceneContext(sc?: SceneContext): string {
    if (!sc) return "未知场景";
    const parts: string[] = [];
    if (sc.sceneSetting) parts.push(`场景: ${sc.sceneSetting}`);
    if (sc.currentLocation) parts.push(`地点: ${sc.currentLocation}`);
    if (sc.currentPOV) parts.push(`视角: ${sc.currentPOV}`);
    if (sc.involvedCharacters?.length) parts.push(`出场角色: ${sc.involvedCharacters.join(", ")}`);
    return parts.join(" | ");
  }

  /** 简易 HTML 标签剥离 */
  private stripHtml(html: string): string {
    return html
      .replace(/<\/(p|h[1-6]|div|li|blockquote|pre)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .trim();
  }
}
