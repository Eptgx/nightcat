import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { sendChatStream, type ChatMessage, type ToolCall } from "../api/ai/client";
import { getWorkspaceTools, executeToolCall } from "../api/ai/workspace-tools";
import { useAIStore } from "./ai";
import { useModelRouter } from "./modelRouter";
import { useEditorStore } from "./editor";
import { useMemoryStore } from "./memory";

export interface ChatEntry {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  reasoning_content?: string;
  timestamp: number;
}

export interface ChatSession {
  id: string;
  name: string;
  messages: ChatEntry[];
  createdAt: number;
  updatedAt: number;
}

// ─── 工具调用进度类型 ──────────────────────────────
export type ToolId =
  | "query_timeline"
  | "query_causality"
  | "query_foreshadowing"
  | "query_characters"
  | "query_world"
  | "query_memory"
  | "query_chapter"
  | "query_compressed_memory";

export interface ToolStep {
  id: string;
  label: string;
  status: "pending" | "running" | "success" | "error";
  detail?: string;
}

const SESSIONS_KEY = "nightcat-chat-sessions";
const CURRENT_SESSION_KEY = "nightcat-chat-current-session";

let msgId = 0;
function nextId(): string {
  return `msg-${++msgId}-${Date.now().toString(36)}`;
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (raw) return JSON.parse(raw) as ChatSession[];
  } catch { /* ignore */ }
  return [];
}

function saveSessions(sessions: ChatSession[]) {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
}

function generateSessionId(): string {
  return `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createDefaultMessages(): ChatEntry[] {
  return [{
    id: nextId(),
    role: "assistant",
    content: "你好，我是夜猫 AI 助手。有什么可以帮你的吗？",
    timestamp: Date.now(),
  }];
}

export const useChatStore = defineStore("chat", () => {
  // ─── 多会话管理 ──────────────────────────────────
  const sessions = ref<ChatSession[]>(loadSessions());
  const currentSessionId = ref(localStorage.getItem(CURRENT_SESSION_KEY) || "");

  // 当前会话的消息（与 sessions 中的当前会话同步）
  const messages = ref<ChatEntry[]>([]);

  /** 从 sessions 中加载当前会话的消息到 messages */
  function loadCurrentMessages() {
    const s = sessions.value.find((s) => s.id === currentSessionId.value);
    if (s) {
      messages.value = s.messages;
    }
  }

  /** 将 messages 同步回 sessions 并持久化 */
  function syncAndPersist() {
    const s = sessions.value.find((s) => s.id === currentSessionId.value);
    if (s) {
      s.messages = [...messages.value];
      s.updatedAt = Date.now();
    }
    saveSessions(sessions.value);
    localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId.value);
  }

  // 初始化：确保至少有一个会话
  function ensureSession() {
    if (!sessions.value.find((s) => s.id === currentSessionId.value)) {
      const first: ChatSession = {
        id: generateSessionId(),
        name: "新对话",
        messages: createDefaultMessages(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessions.value.unshift(first);
      currentSessionId.value = first.id;
      saveSessions(sessions.value);
    }
    loadCurrentMessages();
  }
  ensureSession();

  /** 获取当前会话信息 */
  const currentSession = computed(() =>
    sessions.value.find((s) => s.id === currentSessionId.value)
  );

  /** 创建新对话：将当前对话保存为快照，新建空白会话 */
  function createSession() {
    syncAndPersist(); // 保存当前会话

    // 尝试为当前会话命名（取第一条用户消息）
    const cur = sessions.value.find((s) => s.id === currentSessionId.value);
    if (cur) {
      const firstUser = cur.messages.find((m) => m.role === "user");
      if (firstUser) {
        cur.name = firstUser.content.slice(0, 30) + (firstUser.content.length > 30 ? "…" : "");
        cur.updatedAt = Date.now();
      }
    }

    const newSession: ChatSession = {
      id: generateSessionId(),
      name: "新对话",
      messages: createDefaultMessages(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    sessions.value.unshift(newSession);
    currentSessionId.value = newSession.id;
    messages.value = [...createDefaultMessages()];
    error.value = null;
    saveSessions(sessions.value);
    localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId.value);
  }

  /** 切换到指定会话（同步当前消息后再加载目标消息） */
  function switchSession(id: string) {
    const target = sessions.value.find((s) => s.id === id);
    if (!target) return;
    syncAndPersist(); // 保存当前会话
    currentSessionId.value = id;
    messages.value = [...target.messages];
    error.value = null;
    localStorage.setItem(CURRENT_SESSION_KEY, id);
  }

  /** 删除单个会话 */
  function deleteSession(id: string) {
    const idx = sessions.value.findIndex((s) => s.id === id);
    if (idx < 0) return;
    sessions.value.splice(idx, 1);

    if (currentSessionId.value === id) {
      if (sessions.value.length > 0) {
        currentSessionId.value = sessions.value[0].id;
        messages.value = [...sessions.value[0].messages];
      } else {
        const fresh: ChatSession = {
          id: generateSessionId(),
          name: "新对话",
          messages: createDefaultMessages(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        sessions.value.unshift(fresh);
        currentSessionId.value = fresh.id;
        messages.value = [...createDefaultMessages()];
      }
    }
    saveSessions(sessions.value);
    localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId.value);
  }

  /** 批量删除会话 */
  function deleteSessions(ids: string[]) {
    sessions.value = sessions.value.filter((s) => !ids.includes(s.id));
    if (!sessions.value.find((s) => s.id === currentSessionId.value)) {
      if (sessions.value.length > 0) {
        currentSessionId.value = sessions.value[0].id;
        messages.value = [...sessions.value[0].messages];
      } else {
        const fresh: ChatSession = {
          id: generateSessionId(),
          name: "新对话",
          messages: createDefaultMessages(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        sessions.value.unshift(fresh);
        currentSessionId.value = fresh.id;
        messages.value = [...createDefaultMessages()];
      }
    }
    saveSessions(sessions.value);
    localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId.value);
  }

  const isStreaming = ref(false);
  const streamingContent = ref("");
  const toolStatus = ref("");
  const error = ref<string | null>(null);
  let abortController: (() => void) | null = null;
  let workspaceAborted = false;

  // Model selection
  const selectedProviderId = ref("");
  const selectedModelId = ref("");

  // Session settings (overrides provider defaults)
  const sessionTemperature = ref(0.7);
  const sessionMaxTokens = ref(4096);
  const sessionSystemPrompt = ref("");

  // 上下文管理开关
  const ctxWritingContent = ref(true);
  /** 注入已完成章节数量，0=不限制全部注入 */
  const ctxWritingChapterCount = ref(5);
  const ctxMemoryBank = ref(true);
  const ctxTimeline = ref(false);
  const ctxCausality = ref(false);
  const ctxForeshadowing = ref(false);
  const ctxWorldSetting = ref(false);
  const ctxCharacterCards = ref(false);
  const ctxCompressedMemory = ref(true);

  // ─── 工具调用进度 ──────────────────────────────
  const toolSteps = ref<ToolStep[]>([]);
  const showToolProgress = ref(false);

  function clearToolProgress() {
    toolSteps.value = [];
    showToolProgress.value = false;
  }

  const aiStore = useAIStore();

  const availableModels = computed(() => {
    const models: { providerId: string; providerName: string; modelId: string; modelName: string }[] = [];
    for (const p of aiStore.providers) {
      if (!p.enabled || !p.apiKey) continue;
      for (const m of p.models) {
        if (!m.enabled) continue;
        models.push({
          providerId: p.id,
          providerName: p.name,
          modelId: m.id,
          modelName: m.name || m.id,
        });
      }
    }
    return models;
  });

  const currentModelLabel = computed(() => {
    if (!selectedProviderId.value || !selectedModelId.value) return "未选择模型";
    const p = aiStore.getProvider(selectedProviderId.value);
    if (!p) return "未选择模型";
    return `${p.icon} ${p.name} · ${selectedModelId.value.split("/").pop()}`;
  });

  function selectFirstAvailable() {
    if (availableModels.value.length > 0) {
      const first = availableModels.value[0];
      selectedProviderId.value = first.providerId;
      selectedModelId.value = first.modelId;
    }
  }

  function selectModel(providerId: string, modelId: string) {
    selectedProviderId.value = providerId;
    selectedModelId.value = modelId;
  }

  /**
   * 根据上下文开关状态，组装上下文文本
   */
  function assembleChatContextString(): string {
    const parts: string[] = [];

    // 1. 正文写作 — 有内容的章节正文（按章节编号排序，取前 N 章）
    if (ctxWritingContent.value) {
      const editorStore = useEditorStore();
      let doneChapters = editorStore.chapters
        .filter(ch => ch.content?.trim())
        .sort((a, b) => a.number - b.number);
      if (ctxWritingChapterCount.value > 0) {
        doneChapters = doneChapters.slice(0, ctxWritingChapterCount.value);
      }
      if (doneChapters.length > 0) {
        const chapterParts: string[] = [];
        for (const ch of doneChapters) {
          // 取前 3000 字符正文
          const content = ch.content.length > 3000
            ? ch.content.slice(0, 3000) + '……'
            : ch.content;
          chapterParts.push(`【第${ch.number}章 ${ch.title || '无标题'}】\n${content}`);
        }
        parts.push('===== 正文写作 =====\n' + chapterParts.join('\n\n'));
      }
    }

    // 2. 记忆库（角色动态 + 章节摘要 + 伏笔追踪 + 章节大纲 + 章评）
    if (ctxMemoryBank.value) {
      const memoryStore = useMemoryStore();
      const segments: string[] = [];

      // 收集所有有提取数据的章节编号并排序
      const extractions = memoryStore.chapterExtractions;
      const extractionKeys = Object.keys(extractions).map(Number).sort((a, b) => a - b);

      if (extractionKeys.length > 0) {
        // 角色动态
        const charSegments: string[] = [];
        for (const key of extractionKeys) {
          const ex = extractions[key];
          if (ex.characterDynamics?.length) {
            for (const cd of ex.characterDynamics) {
              const changes: string[] = [];
              if (cd.changes.physical) changes.push(`体力:${cd.changes.physical.before}→${cd.changes.physical.after}`);
              if (cd.changes.mental) changes.push(`心境:${cd.changes.mental.before}→${cd.changes.mental.after}`);
              if (cd.changes.social) changes.push(`社交:${cd.changes.social.before}→${cd.changes.social.after}`);
              if (cd.changes.knowledge) changes.push(`知识:${cd.changes.knowledge.before}→${cd.changes.knowledge.after}`);
              const rels = cd.relationshipChanges?.map(r => `${r.targetName}:${r.from}→${r.to}`).join(', ') || '';
              charSegments.push(`  - ${cd.name}: ${changes.join(', ')}${cd.triggerEvent ? ` (触发: ${cd.triggerEvent})` : ''}${rels ? ` | 关系: ${rels}` : ''}`);
            }
          }
        }
        if (charSegments.length > 0) {
          segments.push('【角色动态】\n' + charSegments.join('\n'));
        }

        // 事件动态
        const eventSegments: string[] = [];
        for (const key of extractionKeys) {
          const ex = extractions[key];
          if (ex.eventDynamics?.length) {
            for (const ed of ex.eventDynamics) {
              const parts2: string[] = [`  [${ed.type}] 第${ex.chapterNumber}章`];
              if (ed.description) parts2.push(`描述: ${ed.description}`);
              if (ed.importance) parts2.push(`重要度: ${ed.importance}`);
              if (ed.involvedCharacters?.length) parts2.push(`角色: ${ed.involvedCharacters.join(', ')}`);
              if (ed.location) parts2.push(`地点: ${ed.location}`);
              eventSegments.push(parts2.join(' | '));
            }
          }
        }
        if (eventSegments.length > 0) {
          segments.push('【事件动态】\n' + eventSegments.join('\n'));
        }

        // 章节摘要
        const summarySegments: string[] = [];
        for (const key of extractionKeys) {
          const ex = extractions[key];
          if (ex.chapterSummary) {
            const cs = ex.chapterSummary;
            const sceneText = cs.scenes?.map(s => `    - 场景${s.sceneNumber}: ${s.setting} — ${s.action}${s.emotionalTurn ? ` (情绪: ${s.emotionalTurn})` : ''}`).join('\n') || '';
            const dialogueText = cs.keyDialogues?.map(d => `    - ${d.characters.join('/')}: "${d.text.slice(0, 80)}"`).join('\n') || '';
            const worldText = cs.worldRevelations?.map(w => `    - ${w}`).join('\n') || '';
            const parts2: string[] = [];
            if (cs.overallSummary) parts2.push(`  概要: ${cs.overallSummary}`);
            if (sceneText) parts2.push(`  场景:\n${sceneText}`);
            if (dialogueText) parts2.push(`  关键对话:\n${dialogueText}`);
            if (worldText) parts2.push(`  世界观揭示:\n${worldText}`);
            if (parts2.length > 0) {
              summarySegments.push(`第${ex.chapterNumber}章 ${ex.chapterTitle || ''}:\n${parts2.join('\n')}`);
            }
          }
        }
        if (summarySegments.length > 0) {
          segments.push('【章节摘要】\n' + summarySegments.join('\n\n'));
        }

        // 伏笔追踪
        const fsSegments: string[] = [];
        for (const key of extractionKeys) {
          const ex = extractions[key];
          if (ex.foreshadowing?.length) {
            for (const ft of ex.foreshadowing) {
              const actionLabel = ft.action === 'create' ? '创建' : ft.action === 'recover' ? '回收' : '强化';
              const parts2: string[] = [`  第${ex.chapterNumber}章 [${actionLabel}]`];
              if (ft.originalText) parts2.push(`原文: "${ft.originalText.slice(0, 60)}"`);
              if (ft.intent) parts2.push(`意图: ${ft.intent}`);
              if (ft.plannedRecoveryVolume) parts2.push(`计划回收: 第${ft.plannedRecoveryVolume}卷`);
              if (ft.recoveryMethod) parts2.push(`回收方式: ${ft.recoveryMethod}`);
              if (ft.newClues) parts2.push(`新线索: ${ft.newClues}`);
              fsSegments.push(parts2.join(' | '));
            }
          }
        }
        if (fsSegments.length > 0) {
          segments.push('【伏笔追踪】\n' + fsSegments.join('\n'));
        }
      }

      // 章节大纲
      const outlines = memoryStore.chapterOutlines;
      const outlineKeys = Object.keys(outlines).map(Number).sort((a, b) => a - b);
      if (outlineKeys.length > 0) {
        const outlineSegments: string[] = [];
        for (const key of outlineKeys) {
          const ol = outlines[key];
          outlineSegments.push(`第${ol.chapterNumber}章 ${ol.chapterTitle || ''}:\n  ${ol.content.slice(0, 300)}${ol.content.length > 300 ? '……' : ''}`);
        }
        segments.push('【章节大纲】\n' + outlineSegments.join('\n\n'));
      }

      // 章评
      const reviews = memoryStore.chapterReviews;
      const reviewKeys = Object.keys(reviews).map(Number).sort((a, b) => a - b);
      if (reviewKeys.length > 0) {
        const reviewSegments: string[] = [];
        for (const key of reviewKeys) {
          const rv = reviews[key];
          reviewSegments.push(`第${rv.chapterNumber}章 ${rv.chapterTitle || ''}:\n  ${rv.content.slice(0, 300)}${rv.content.length > 300 ? '……' : ''}`);
        }
        segments.push('【章评】\n' + reviewSegments.join('\n\n'));
      }

      if (segments.length > 0) {
        parts.push('===== 记忆库 =====\n' + segments.join('\n\n'));
      }
    }

    // 3. 时间轴面板
    if (ctxTimeline.value) {
      const memoryStore = useMemoryStore();
      const events = memoryStore.timeline.events;
      const recentEvents = events.slice(-5);
      if (recentEvents.length > 0) {
        const segments: string[] = ['【时间轴事件】'];
        recentEvents.forEach(e => {
          segments.push(`- 第${e.chapter}章: ${e.description}`);
        });
        parts.push('===== 时间轴 =====\n' + segments.join('\n'));
      }
    }

    // 4. 因果面板
    if (ctxCausality.value) {
      const memoryStore = useMemoryStore();
      const pendingNodes = memoryStore.causalityGraph.nodes.filter(n => n.status === 'pending');
      if (pendingNodes.length > 0) {
        const segments: string[] = ['【待解决因果】'];
        pendingNodes.slice(0, 5).forEach(n => {
          segments.push(`- ${n.originalSnippet ? n.originalSnippet.slice(0, 60) : n.event}`);
        });
        parts.push('===== 因果图 =====\n' + segments.join('\n'));
      }
    }

    // 5. 伏笔面板
    if (ctxForeshadowing.value) {
      const memoryStore = useMemoryStore();
      const foreshadows = memoryStore.activeForeshadowings;
      if (foreshadows.length > 0) {
        const segments: string[] = ['【活跃伏笔】'];
        foreshadows.slice(0, 5).forEach(f => {
          segments.push(`- ${f.creation.intent || '未设定意图'} (状态: ${f.status})`);
        });
        parts.push('===== 伏笔 =====\n' + segments.join('\n'));
      }
    }

    // 6. 世界观
    if (ctxWorldSetting.value) {
      const memoryStore = useMemoryStore();
      const canon = memoryStore.worldCanon;
      const segments: string[] = [];

      if (canon.hardRules.length > 0) {
        segments.push('【硬规则】');
        canon.hardRules.forEach(r => segments.push(`- [${r.category}] ${r.rule}`));
      }
      if (canon.softRules.length > 0) {
        segments.push('【软规则】');
        canon.softRules.forEach(r => segments.push(`- [${r.category}] ${r.currentBelief}`));
      }

      if (segments.length > 0) {
        parts.push('===== 世界观 =====\n' + segments.join('\n'));
      }
    }

    // 7. 人物卡片
    if (ctxCharacterCards.value) {
      const memoryStore = useMemoryStore();
      const chars = memoryStore.characters;
      if (chars.length > 0) {
        const segments: string[] = [];
        chars.forEach(c => {
          segments.push(`【${c.name}】`);
          if (c.currentState) {
            const st: string[] = [];
            if (c.currentState.physical) st.push(`状态:${c.currentState.physical}`);
            if (c.currentState.mental) st.push(`心境:${c.currentState.mental}`);
            if (c.currentState.social) st.push(`社交:${c.currentState.social}`);
            if (st.length > 0) segments.push(`  状态: ${st.join(', ')}`);
          }
          if (c.constitution) {
            if (c.constitution.corePrinciples?.length) segments.push(`  原则: ${c.constitution.corePrinciples.join('、')}`);
            if (c.constitution.fears?.length) segments.push(`  恐惧: ${c.constitution.fears.join('、')}`);
            if (c.constitution.drives?.length) segments.push(`  驱动: ${c.constitution.drives.join('、')}`);
          }
          if (c.relationships?.length) {
            const rels = c.relationships.slice(0, 3).map(r => `${r.targetName}(${r.relation || '有关'})`);
            segments.push(`  关系: ${rels.join(', ')}`);
          }
        });
        parts.push('===== 人物卡片 =====\n' + segments.join('\n'));
      }
    }

    // 8. 压缩记忆
    if (ctxCompressedMemory.value) {
      const memoryStore = useMemoryStore();
      const segments: string[] = [];

      // 批次压缩
      const batchList = memoryStore.compressedBatchList;
      if (batchList.length > 0) {
        const batchSegments: string[] = [];
        for (const b of batchList) {
          if (b.status !== 'done') continue;
          batchSegments.push(`【${b.batchId} (第${b.chapterRange[0]}~${b.chapterRange[1]}章)】`);
          if (b.summary) batchSegments.push(`  概要: ${b.summary.slice(0, 200)}`);
          if (b.characters) batchSegments.push(`  角色动态: ${b.characters.slice(0, 200)}`);
          if (b.events) batchSegments.push(`  事件动态: ${b.events.slice(0, 200)}`);
          if (b.foreshadowing) batchSegments.push(`  伏笔追踪: ${b.foreshadowing.slice(0, 200)}`);
        }
        if (batchSegments.length > 0) {
          segments.push('【批次压缩记忆】\n' + batchSegments.join('\n'));
        }
      }

      // 卷级压缩
      const volumeList = memoryStore.compressedVolumeList;
      if (volumeList.length > 0) {
        const volSegments: string[] = [];
        for (const v of volumeList) {
          if (v.status !== 'done') continue;
          volSegments.push(`【第${v.volumeNumber}卷】`);
          if (v.overallSummary) volSegments.push(`  剧情概要: ${v.overallSummary.slice(0, 300)}`);
          if (v.characterArcs) volSegments.push(`  角色弧光: ${v.characterArcs.slice(0, 200)}`);
          if (v.keyEvents) volSegments.push(`  关键事件: ${v.keyEvents.slice(0, 200)}`);
          if (v.causalGraph) volSegments.push(`  因果图: ${v.causalGraph.slice(0, 200)}`);
          if (v.worldSettings) volSegments.push(`  世界观: ${v.worldSettings.slice(0, 200)}`);
        }
        if (volSegments.length > 0) {
          segments.push('【卷级压缩记忆】\n' + volSegments.join('\n'));
        }
      }

      if (segments.length > 0) {
        parts.push('===== 压缩记忆 =====\n' + segments.join('\n\n'));
      }
    }

    return parts.join('\n\n');
  }

  // ─── 意图分析 ──────────────────────────────────────

  /** 根据用户消息判断需要调用哪些数据工具 */
  function analyzeIntent(text: string): ToolId[] {
    const tools = new Set<ToolId>();

    // 灵感/建议类：收集全部已启用的数据源
    if (/灵感|建议|创意|怎么[写]|给.*想法|有什么.*可以/i.test(text)) {
      if (ctxTimeline.value) tools.add("query_timeline");
      if (ctxCausality.value) tools.add("query_causality");
      if (ctxForeshadowing.value) tools.add("query_foreshadowing");
      if (ctxCharacterCards.value) tools.add("query_characters");
      if (ctxWorldSetting.value) tools.add("query_world");
      if (ctxMemoryBank.value) tools.add("query_memory");
      if (ctxWritingContent.value) tools.add("query_chapter");
      return [...tools];
    }

    // 针对性查询/分析
    if (ctxTimeline.value && /时间轴|时间线|事件/.test(text) && /查|看|多少|几个|哪些|分析|统计|列出/.test(text))
      tools.add("query_timeline");

    if (ctxCausality.value && /因果|原因|结果|导致|因为|所以|矛盾|冲突/i.test(text))
      tools.add("query_causality");

    if (ctxForeshadowing.value && /伏笔|埋[下]|回收|伏线/.test(text))
      tools.add("query_foreshadowing");

    if (ctxCharacterCards.value && /角色|人物|性格|心境|关系|陈渡|林默|王.|变化|成长/.test(text))
      tools.add("query_characters");

    if (ctxWorldSetting.value && /世界观|规则|世界|设定|地图|历史|文化/.test(text))
      tools.add("query_world");

    if (ctxMemoryBank.value && /记忆库|记忆|连贯|一致|矛盾/.test(text))
      tools.add("query_memory");

    if (ctxWritingContent.value && /正文|章节|当前|写作|内容|字数/.test(text))
      tools.add("query_chapter");

    if (ctxCompressedMemory.value && /压缩|压缩面板|压缩记忆|压缩批次|卷级压缩/.test(text))
      tools.add("query_compressed_memory");

    return [...tools];
  }

  // ─── 工具执行器 ────────────────────────────────────

  const TOOL_LABELS: Record<ToolId, string> = {
    query_timeline: "查询时间轴",
    query_causality: "查询因果图",
    query_foreshadowing: "查询伏笔记录",
    query_characters: "查询角色数据",
    query_world: "查询世界观设定",
    query_memory: "查询记忆库",
    query_chapter: "读取已完成章节",
    query_compressed_memory: "查询压缩记忆",
  };

  async function executeTool(toolId: ToolId): Promise<string> {
    switch (toolId) {
      case "query_timeline": {
        const mem = useMemoryStore();
        const events = mem.timeline.events;
        if (events.length === 0) return "⏳ 时间轴暂无事件记录。";
        const byChapter = new Map<number, typeof events>();
        for (const e of events) {
          if (!byChapter.has(e.chapter)) byChapter.set(e.chapter, []);
          byChapter.get(e.chapter)!.push(e);
        }
        let result = `📅 时间轴共 ${events.length} 个事件：\n`;
        for (const [ch, evts] of byChapter) {
          result += `\n【第${ch}章】\n`;
          evts.forEach((e) => { result += `  • ${e.description} (${e.type})`; if (e.location) result += ` @${e.location}`; result += "\n"; });
        }
        return result;
      }

      case "query_causality": {
        const mem = useMemoryStore();
        const nodes = mem.causalityGraph.nodes;
        const pending = nodes.filter((n) => n.status === "pending");
        const resolved = nodes.filter((n) => n.status === "resolved");
        const abandoned = nodes.filter((n) => n.status === "abandoned");
        let result = `🔗 因果图：共 ${nodes.length} 个节点`;
        if (pending.length > 0) result += `，${pending.length} 个待解决`;
        if (resolved.length > 0) result += `，${resolved.length} 个已解决`;
        if (abandoned.length > 0) result += `，${abandoned.length} 个已废弃`;
        if (pending.length > 0) {
          result += "\n\n【待解决事件】\n";
          pending.forEach((n) => { result += `  • ${n.originalSnippet?.slice(0, 50) || n.event}\n`; });
        }
        return result;
      }

      case "query_foreshadowing": {
        const mem = useMemoryStore();
        const items = mem.foreshadowing.foreshadowings;
        if (items.length === 0) return "🔮 暂无伏笔记录。";
        const grouped: Record<string, typeof items> = {};
        for (const f of items) {
          const st = f.status || "unknown";
          if (!grouped[st]) grouped[st] = [];
          grouped[st].push(f);
        }
        let result = `🔮 共 ${items.length} 个伏笔：\n`;
        for (const [status, list] of Object.entries(grouped)) {
          result += `\n[${status === "active" ? "活跃" : status === "strengthened" ? "已强化" : status === "ready" ? "待回收" : status === "recovered" ? "已回收" : status === "abandoned" ? "已废弃" : status}]\n`;
          list.forEach((f) => { result += `  • ${f.creation.intent || f.creation.originalText?.slice(0, 40) || "未命名"}（第${f.creation.chapter}章）\n`; });
        }
        return result;
      }

      case "query_characters": {
        const mem = useMemoryStore();
        const chars = mem.characters;
        if (chars.length === 0) return "👤 暂无角色数据。";
        let result = `👤 共 ${chars.length} 个角色：\n`;
        chars.forEach((c) => {
          result += `\n【${c.name}】`;
          if (c.currentState) {
            const st: string[] = [];
            if (c.currentState.physical) st.push(`体力:${c.currentState.physical}`);
            if (c.currentState.mental) st.push(`心境:${c.currentState.mental}`);
            if (c.currentState.social) st.push(`社交:${c.currentState.social}`);
            if (st.length > 0) result += `\n  状态: ${st.join(", ")}`;
          }
          if (c.relationships?.length) {
            const rels = c.relationships.slice(0, 5).map((r) => `${r.targetName}（${r.relation || "有关"}）`);
            result += `\n  关系: ${rels.join("、")}`;
          }
          if (c.stateHistory?.length) {
            const recent = c.stateHistory.slice(-3);
            result += `\n  最近 ${recent.length} 次状态变化:`;
            recent.forEach((h) => { result += `\n    第${h.chapter}章: ${h.triggerEvent?.slice(0, 30) || "变化"}`; });
          }
        });
        return result;
      }

      case "query_world": {
        const mem = useMemoryStore();
        const canon = mem.worldCanon;
        const parts: string[] = [];
        if (canon.hardRules.length > 0) {
          parts.push(`📜 硬规则（${canon.hardRules.length} 条）`);
          canon.hardRules.forEach((r) => parts.push(`  • [${r.category}] ${r.rule}`));
        }
        if (canon.softRules.length > 0) {
          parts.push(`📜 软规则（${canon.softRules.length} 条）`);
          canon.softRules.forEach((r) => parts.push(`  • [${r.category}] ${r.currentBelief}`));
        }
        if (parts.length === 0) return "🌍 暂无世界观设定。";
        return "🌍 世界观设定：\n" + parts.join("\n");
      }

      case "query_memory": {
        const mem = useMemoryStore();
        const parts: string[] = [];
        const events = mem.timeline.events;
        if (events.length > 0) parts.push(`📅 时间轴: ${events.length} 个事件`);
        const pendingNodes = mem.causalityGraph.nodes.filter((n) => n.status === "pending");
        if (pendingNodes.length > 0) parts.push(`🔗 待解决因果: ${pendingNodes.length} 个`);
        const foreshadows = mem.foreshadowing.foreshadowings;
        if (foreshadows.length > 0) {
          const active = foreshadows.filter((f) => f.status === "active" || f.status === "strengthened" || f.status === "ready");
          parts.push(`🔮 伏笔: ${foreshadows.length} 个（${active.length} 个活跃）`);
        }
        const chars = mem.characters;
        if (chars.length > 0) parts.push(`👤 角色: ${chars.length} 个`);
        if (parts.length === 0) return "🧠 记忆库暂无数据。";
        return "🧠 记忆库摘要：\n" + parts.map((p) => "  • " + p).join("\n");
      }

      case "query_chapter": {
        const ed = useEditorStore();
        // 优先返回有内容的章节正文（遵循 ctxWritingChapterCount 设置，取前 N 章）
        let completed = ed.chapters
          .filter(ch => ch.content?.trim())
          .sort((a, b) => a.number - b.number);
        if (ctxWritingChapterCount.value > 0) {
          completed = completed.slice(0, ctxWritingChapterCount.value);
        }
        if (completed.length > 0) {
          const parts: string[] = [`✍️ 已完成章节正文（共 ${completed.length} 章）：`];
          for (const ch of completed) {
            const vol = ed.volumes.find(v => v.id === ch.volumeId);
            const volLabel = vol ? `第${vol.number}卷 · ` : "";
            const wordCount = ch.content.replace(/<[^>]*>/g, "").replace(/\s/g, "").length;
            parts.push(`\n【${volLabel}第${ch.number}章 ${ch.title || '无标题'}】（${wordCount}字）\n${ch.content}`);
          }
          return parts.join('\n');
        }
        // 无已完成章节时回退到当前章节
        const ch = ed.currentChapter;
        if (!ch || !ch.content?.trim()) return "✍️ 当前章节为空。";
        const wordCount = ch.content.replace(/<[^>]*>/g, "").replace(/\s/g, "").length;
        const vol = ed.volumes.find((v) => v.id === ch.volumeId);
        const volLabel = vol ? `第${vol.number}卷` : "";
        let result = `✍️ 当前：${volLabel} 第${ch.number}章 · ${ch.title || "无标题"}`;
        result += `\n  字数: ${wordCount}`;
        result += `\n  状态: ${ch.status === "draft" ? "草稿" : ch.status === "editing" ? "编辑中" : ch.status === "completed" ? "已完成" : ch.status}`;
        result += `\n  内容预览: ${ch.content.replace(/<[^>]*>/g, "").slice(0, 200)}...`;
        return result;
      }

      case "query_compressed_memory": {
        const mem = useMemoryStore();
        const parts: string[] = [];

        const batchList = mem.compressedBatchList;
        const doneBatches = batchList.filter(b => b.status === 'done');
        if (doneBatches.length > 0) {
          parts.push(`📦 批次压缩: ${doneBatches.length} 个已完成`);
          for (const b of doneBatches) {
            parts.push(`  • ${b.batchId} (第${b.chapterRange[0]}~${b.chapterRange[1]}章)`);
            if (b.summary) parts.push(`    概要: ${b.summary.slice(0, 120)}`);
          }
        }

        const volumeList = mem.compressedVolumeList;
        const doneVolumes = volumeList.filter(v => v.status === 'done');
        if (doneVolumes.length > 0) {
          parts.push(`📚 卷级压缩: ${doneVolumes.length} 个已完成`);
          for (const v of doneVolumes) {
            parts.push(`  • 第${v.volumeNumber}卷`);
            if (v.overallSummary) parts.push(`    概要: ${v.overallSummary.slice(0, 120)}`);
          }
        }

        if (parts.length === 0) return "📦 暂无压缩记忆数据。请先在压缩面板中执行压缩操作。";
        return "📦 压缩记忆数据：\n" + parts.join("\n");
      }
    }
  }

  /** 执行工具链并驱动进度 UI */
  async function executeToolsWithProgress(tools: ToolId[]): Promise<string> {
    toolSteps.value = [];
    showToolProgress.value = true;

    // 步骤 1：分析问题
    toolSteps.value.push({ id: "analyze", label: "分析你的问题", status: "running" });
    await new Promise((r) => setTimeout(r, 150));
    toolSteps.value[0].status = "success";

    // 添加待执行工具步骤
    for (const toolId of tools) {
      toolSteps.value.push({
        id: toolId,
        label: TOOL_LABELS[toolId] || toolId,
        status: "pending",
      });
    }

    const results: string[] = [];

    for (let i = 0; i < tools.length; i++) {
      const toolId = tools[i];
      const step = toolSteps.value[i + 1]; // +1 跳过分析步骤
      if (!step) continue;

      step.status = "running";

      try {
        const result = await executeTool(toolId);
        results.push(result);
        step.status = "success";
        // 提取第一行作为摘要
        const firstLine = result.split("\n")[0];
        step.detail = firstLine.length > 40 ? firstLine.slice(0, 40) + "…" : firstLine;
      } catch (err: any) {
        step.status = "error";
        step.detail = err?.message || "查询失败";
      }

      // 让 UI 有时间更新
      await new Promise((r) => setTimeout(r, 250));
    }

    // 完成步骤
    toolSteps.value.push({ id: "ready", label: "整理完成，准备回答", status: "running" });
    await new Promise((r) => setTimeout(r, 150));
    const readyStep = toolSteps.value.find((s) => s.id === "ready");
    if (readyStep) readyStep.status = "success";

    return results.join("\n\n---\n\n");
  }

  async function send(input: string) {
    if (!input.trim() || isStreaming.value) return;

    // Resolve model: use manual selection if set, otherwise fall back to router
    if (!selectedProviderId.value || !selectedModelId.value) {
      const router = useModelRouter();
      const resolved = router.resolve("conversation");
      if (resolved) {
        selectedProviderId.value = resolved.providerId;
        selectedModelId.value = resolved.modelId;
      }
    }

    if (!selectedProviderId.value || !selectedModelId.value) {
      error.value = "请先在模型管理中配置并启用至少一个模型";
      return;
    }

    const provider = aiStore.getProvider(selectedProviderId.value);
    if (!provider) {
      error.value = "所选服务商不可用，请重新选择模型";
      return;
    }

    error.value = null;
    isStreaming.value = true;
    streamingContent.value = "";

    // ─── 意图分析与工具执行 ────────────────────
    const tools = analyzeIntent(input.trim());
    let toolContextResult = "";

    if (tools.length > 0) {
      toolContextResult = await executeToolsWithProgress(tools);
    }

    // Add user message
    const userMsg: ChatEntry = {
      id: nextId(),
      role: "user",
      content: input.trim(),
      timestamp: Date.now(),
    };
    messages.value.push(userMsg);

    // Add placeholder assistant message
    const assistantId = nextId();
    const assistantMsg: ChatEntry = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: Date.now(),
    };
    messages.value.push(assistantMsg);

    // Build chat history for API
    const apiMessages: ChatMessage[] = messages.value
      .filter((m) => m.id !== assistantId) // exclude the placeholder
      .map((m) => {
        const msg: ChatMessage = { role: m.role, content: m.content };
        if (m.reasoning_content) msg.reasoning_content = m.reasoning_content;
        return msg;
      });

    // 注入上下文（始终注入被动上下文，工具结果为额外补充）
    const contextStr = assembleChatContextString();
    if (contextStr) {
      apiMessages.unshift({ role: "system", content: contextStr });
    }
    if (toolContextResult) {
      apiMessages.unshift({
        role: "system",
        content: `以下是系统根据你的问题查询到的数据，请基于这些数据回答：\n\n${toolContextResult}`,
      });
    }

    // Prepend system prompt if set
    if (sessionSystemPrompt.value.trim()) {
      apiMessages.unshift({ role: "system", content: sessionSystemPrompt.value.trim() });
    }

    // ─── 工作区沙盒工具 ────────────────────────
    const { useUIStore } = await import("./ui");
    const workspacePath = useUIStore().workspacePath;
    const workspaceTools = workspacePath ? getWorkspaceTools() : undefined;

    try {
      let fullContent = "";
      let fullReasoningContent = "";
      let currentMessages = [...apiMessages];

      // 工具调用循环：最多 10 轮防止无限循环
      for (let round = 0; round < 10; round++) {
        if (workspaceAborted) break;

        const { stream, abort } = sendChatStream({
          model: selectedModelId.value,
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
          messages: currentMessages,
          temperature: sessionTemperature.value,
          maxTokens: sessionMaxTokens.value,
          tools: workspaceTools,
        });
        abortController = abort;

        let roundContent = "";
        let roundToolCalls: ToolCall[] = [];
        let hasToolCalls = false;
        let roundReasoningContent = "";

        for await (const chunk of stream) {
          if (chunk.toolCalls && chunk.toolCalls.length > 0) {
            roundToolCalls = chunk.toolCalls;
            hasToolCalls = true;
          }
          if (chunk.reasoningContent) {
            roundReasoningContent += chunk.reasoningContent;
          }
          if (chunk.content) {
            roundContent += chunk.content;
            streamingContent.value = fullContent + roundContent;

            // 实时更新助手消息
            const msgIdx = messages.value.findIndex((m) => m.id === assistantId);
            if (msgIdx >= 0) {
              messages.value[msgIdx] = { ...messages.value[msgIdx], content: fullContent + roundContent };
            }
          }
          if (chunk.done) break;
        }

        fullContent += roundContent;
        fullReasoningContent = roundReasoningContent;

        // 如果没有工具调用，本轮结束
        if (!hasToolCalls || roundToolCalls.length === 0) break;

        // 执行工具调用
        toolStatus.value = `🔧 AI 正在调用工具...`;
        const assistantToolMsg: ChatMessage = {
          role: "assistant",
          content: roundContent || null,
          reasoning_content: roundReasoningContent || undefined,
          tool_calls: roundToolCalls,
        };
        currentMessages.push(assistantToolMsg);

        for (const tc of roundToolCalls) {
          toolStatus.value = `🔧 AI 正在${getToolLabel(tc.function.name)}...`;
          const result = await executeToolCall(tc, { workspacePath });
          currentMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: typeof result === "string" ? result : JSON.stringify(result),
          });
        }

        toolStatus.value = "";
        // 清除流式内容，下一轮重新流式输出
        streamingContent.value = fullContent;
      }

      // 最终更新
      const finalIdx = messages.value.findIndex((m) => m.id === assistantId);
      if (finalIdx >= 0) {
        messages.value[finalIdx] = {
          ...messages.value[finalIdx],
          content: fullContent,
          reasoning_content: fullReasoningContent || undefined,
          timestamp: Date.now(),
        };
      }

      // Record usage
      const estimatedTokens = Math.ceil(fullContent.length * 0.4);
      useModelRouter().recordUsage("conversation", selectedProviderId.value, selectedModelId.value, estimatedTokens);
    } catch (err: any) {
      if (err.name === "AbortError") {
        const idx = messages.value.findIndex((m) => m.id === assistantId);
        if (idx >= 0) {
          messages.value[idx] = {
            ...messages.value[idx],
            content: streamingContent.value || "(已取消)",
            timestamp: Date.now(),
          };
        }
      } else {
        error.value = err.message || "请求失败";
        messages.value = messages.value.filter((m) => m.id !== assistantId);
      }
    } finally {
      isStreaming.value = false;
      streamingContent.value = "";
      toolStatus.value = "";
      workspaceAborted = false;
      abortController = null;
      syncAndPersist();
    }
  }

  function stop() {
    workspaceAborted = true;
    if (abortController) {
      abortController();
      abortController = null;
    }
  }

  function clearConversation() {
    messages.value = [
      {
        id: nextId(),
        role: "assistant",
        content: "你好，我是夜猫 AI 助手。有什么可以帮你的吗？",
        timestamp: Date.now(),
      },
    ];
    error.value = null;
    syncAndPersist();
  }

  // ─── 工具调用辅助 ────────────────────────────
  function getToolLabel(name: string): string {
    const labels: Record<string, string> = {
      read_file: "读取文件",
      write_file: "修改文件",
      list_files: "浏览目录",
      search_text: "搜索文件",
    };
    return labels[name] || name;
  }

  return {
    messages,
    isStreaming,
    streamingContent,
    toolStatus,
    error,
    selectedProviderId,
    selectedModelId,
    sessionTemperature,
    sessionMaxTokens,
    sessionSystemPrompt,
    ctxWritingContent,
    ctxWritingChapterCount,
    ctxMemoryBank,
    ctxTimeline,
    ctxCausality,
    ctxForeshadowing,
    ctxWorldSetting,
    ctxCharacterCards,
    ctxCompressedMemory,
    availableModels,
    currentModelLabel,
    selectFirstAvailable,
    selectModel,
    send,
    stop,
    clearConversation,
    assembleChatContextString,
    // 工具调用进度
    toolSteps,
    showToolProgress,
    clearToolProgress,
    // 多会话管理
    sessions,
    currentSessionId,
    currentSession,
    createSession,
    switchSession,
    deleteSession,
    deleteSessions,
    syncAndPersist,
  };
});
