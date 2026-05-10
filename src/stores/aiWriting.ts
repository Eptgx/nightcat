import { defineStore } from "pinia";
import { ref } from "vue";
import { sendChatStream, type ChatMessage, type ToolCall } from "../api/ai/client";
import { getWorkspaceTools, executeToolCall } from "../api/ai/workspace-tools";
import { useAIStore } from "./ai";
import { useModelRouter } from "./modelRouter";
import {
  WRITING_SYSTEM_PROMPT,
  POLISH_SYSTEM_PROMPT,
  OUTLINE_SYSTEM_PROMPT,
  REVIEW_SYSTEM_PROMPT,
} from "../api/ai/prompts";
import { MemoryManager, type MemoryWriteReport } from "../api/memory/manager";
import { useEditorStore } from "./editor";
import { useMemoryStore } from "./memory";
import { useChatStore } from "./chat";

/** 创作模式使用的极简系统提示词 */
const CREATE_SYSTEM_PROMPT = `你是一位专业的小说创作助手。请根据用户的创作指令直接输出正文内容。
要求：
- 严格遵守用户提出的写作风格和格式要求
- 不使用 Markdown 格式
- 直接输出正文内容，不要添加额外说明`;

export type AIWriterMode = "idle" | "writing" | "polish" | "outline" | "review";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const useAIWritingStore = defineStore("aiWriting", () => {
  const mode = ref<AIWriterMode>("idle");
  const selectedText = ref("");
  const selectionRange = ref<{ from: number; to: number } | null>(null);
  const prompt = ref("");
  const isStreaming = ref(false);
  const streamingContent = ref("");
  const error = ref<string | null>(null);
  const toolResult = ref("");
  const isLoadingTool = ref(false);
  const extractionReport = ref<MemoryWriteReport | null>(null);
  const extractionProgress = ref({ step: 0, label: "", percent: 0 });

  // Sidebar writing mode state (AIPanel 写作模式)
  const sidebarStreamingContent = ref("");
  const sidebarIsStreaming = ref(false);
  const sidebarToolStatus = ref("");
  const sidebarError = ref<string | null>(null);
  const sidebarToolResult = ref("");
  const sidebarIsLoadingTool = ref(false);

  // 写作模式参考文件
  const sidebarReferenceFiles = ref<{ name: string; path: string; content: string }[]>([]);
  let sidebarAbort: (() => void) | null = null;

  const EXTRACTION_STEPS = [
    { step: 0, label: "准备提取...", percent: 5 },
    { step: 1, label: "正在提取角色动态...", percent: 20 },
    { step: 2, label: "正在提取事件动态...", percent: 40 },
    { step: 3, label: "正在提取章节摘要...", percent: 55 },
    { step: 4, label: "正在提取伏笔追踪...", percent: 70 },
    { step: 5, label: "正在输出 JSON 格式...", percent: 85 },
    { step: 6, label: "提取已完成", percent: 100 },
  ];

  let abortController: (() => void) | null = null;
  let progressTimer: ReturnType<typeof setInterval> | null = null;

  function startProgressSimulation() {
    extractionProgress.value = { step: 0, label: EXTRACTION_STEPS[0].label, percent: EXTRACTION_STEPS[0].percent };
    let idx = 0;
    progressTimer = setInterval(() => {
      idx = Math.min(idx + 1, EXTRACTION_STEPS.length - 1);
      const s = EXTRACTION_STEPS[idx];
      extractionProgress.value = { step: s.step, label: s.label, percent: s.percent };
    }, 4000);
  }

  function stopProgressSimulation(completed: boolean) {
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    if (completed) {
      const last = EXTRACTION_STEPS[EXTRACTION_STEPS.length - 1];
      extractionProgress.value = { step: last.step, label: last.label, percent: last.percent };
    }
  }

  function startWriting(
    m: "writing" | "polish",
    text: string,
    range: { from: number; to: number } | null
  ) {
    mode.value = m;
    selectedText.value = text;
    selectionRange.value = range;
    prompt.value = "";
    streamingContent.value = "";
    error.value = null;
  }

  function reset() {
    mode.value = "idle";
    selectedText.value = "";
    selectionRange.value = null;
    prompt.value = "";
    isStreaming.value = false;
    streamingContent.value = "";
    error.value = null;
    toolResult.value = "";
    isLoadingTool.value = false;
    extractionReport.value = null;
    abortController = null;
  }

  function stopStreaming() {
    if (abortController) {
      abortController();
      abortController = null;
    }
    isStreaming.value = false;
  }

  function insertContent(editor: any) {
    if (!streamingContent.value || !editor) return;

    const insertPos = selectionRange.value
      ? selectionRange.value.to
      : editor.state.selection.from;

    const content = streamingContent.value;

    // Insert content into document
    editor.chain()
      .focus()
      .insertContentAt(insertPos, content)
      .run();

    // Apply highlight mark on AI-generated content
    if (content.length > 0) {
      editor.chain()
        .focus()
        .setTextSelection({ from: insertPos, to: insertPos + content.length })
        .toggleHighlight()
        .run();
    }
  }

  function buildMessages(userPrompt: string): ChatMessage[] {
    const msgs: ChatMessage[] = [];

    if (mode.value === "polish") {
      msgs.push({ role: "system", content: POLISH_SYSTEM_PROMPT });
      const text = selectedText.value || "";
      msgs.push({
        role: "user",
        content: `请润色以下文本：\n\n${text}\n\n要求：${userPrompt || "提升文笔，保持原意"}`,
      });
    } else if (mode.value === "writing") {
      msgs.push({ role: "system", content: WRITING_SYSTEM_PROMPT });
      const text = selectedText.value || "";
      if (text) {
        msgs.push({
          role: "user",
          content: `当前文本：${text}\n\n续写要求：${userPrompt || "自然地继续创作"}`,
        });
      } else {
        msgs.push({ role: "user", content: userPrompt || "请开始创作" });
      }
    }

    return msgs;
  }

  async function submitPrompt(userPrompt: string, editor: any) {
    if (!userPrompt.trim() && !selectedText.value) return;
    if (isStreaming.value) return;

    const router = useModelRouter();
    const aiStore = useAIStore();
    const taskType = mode.value === "polish" ? "polish" : "writing";
    const resolved = router.resolve(taskType);

    if (!resolved) {
      error.value = "未配置可用模型，请先在模型管理中配置并启用模型";
      return;
    }

    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) {
      error.value = "服务商不可用";
      return;
    }

    error.value = null;
    isStreaming.value = true;
    streamingContent.value = "";
    let accumulated = "";

    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: buildMessages(userPrompt),
        temperature: taskType === "polish" ? 0.5 : 0.75,
        maxTokens: 4096,
      });
      abortController = abort;

      if (mode.value === "polish") {
        // Polish: show streaming in panel only, replace in one shot after completion
        for await (const chunk of stream) {
          if (chunk.done) break;
          accumulated += chunk.content;
          streamingContent.value = accumulated;
        }

        // One-shot replacement with formatting
        if (accumulated && selectionRange.value) {
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: selectionRange.value.from, to: selectionRange.value.to },
              `<s class="ai-original">${escapeHtml(selectedText.value)}</s><mark class="ai-generated">${escapeHtml(accumulated)}</mark>`
            )
            .run();
        }
      } else {
        // Writing: stream into preview only, user clicks "insert" to add to document
        for await (const chunk of stream) {
          if (chunk.done) break;
          accumulated += chunk.content;
          streamingContent.value = accumulated;
        }
      }

      // Record usage
      router.recordUsage(
        taskType,
        resolved.providerId,
        resolved.modelId,
        Math.ceil(accumulated.length * 0.4)
      );
    } catch (err: any) {
      if (err.name !== "AbortError") {
        error.value = err.message || "AI 写作请求失败";
      }
    } finally {
      isStreaming.value = false;
      abortController = null;
    }
  }

  async function generateOutline(content: string) {
    if (!content.trim()) return;
    const router = useModelRouter();
    const aiStore = useAIStore();
    const resolved = router.resolve("outline");
    if (!resolved) {
      error.value = "未配置可用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) return;

    isLoadingTool.value = true;
    toolResult.value = "";
    error.value = null;
    let accumulated = "";

    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: [
          { role: "system", content: OUTLINE_SYSTEM_PROMPT },
          { role: "user", content: `以下是章节正文内容，请生成大纲：\n\n${content}` },
        ],
        temperature: 0.5,
        maxTokens: 4096,
      });
      abortController = abort;

      for await (const chunk of stream) {
        if (chunk.done) break;
        accumulated += chunk.content;
        toolResult.value = accumulated;
      }

      router.recordUsage(
        "outline",
        resolved.providerId,
        resolved.modelId,
        Math.ceil(accumulated.length * 0.4)
      );

      // 持久化大纲记录到记忆矩阵
      const editorStore = useEditorStore();
      const currentCh = editorStore.currentChapter;
      if (currentCh) {
        const memoryStore = useMemoryStore();
        memoryStore.saveChapterOutline({
          chapterNumber: currentCh.number,
          chapterTitle: currentCh.title,
          content: accumulated,
          outlinedAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      if (err.name !== "AbortError") {
        error.value = err.message || "大纲生成失败";
      }
    } finally {
      isLoadingTool.value = false;
      abortController = null;
    }
  }

  async function generateReview(content: string) {
    if (!content.trim()) return;
    const router = useModelRouter();
    const aiStore = useAIStore();
    const resolved = router.resolve("writing");
    if (!resolved) {
      error.value = "未配置可用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) return;

    isLoadingTool.value = true;
    toolResult.value = "";
    error.value = null;
    let accumulated = "";

    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: [
          { role: "system", content: REVIEW_SYSTEM_PROMPT },
          { role: "user", content: `请分析评价以下章节：\n\n${content}` },
        ],
        temperature: 0.5,
        maxTokens: 4096,
      });
      abortController = abort;

      for await (const chunk of stream) {
        if (chunk.done) break;
        accumulated += chunk.content;
        toolResult.value = accumulated;
      }

      router.recordUsage(
        "writing",
        resolved.providerId,
        resolved.modelId,
        Math.ceil(accumulated.length * 0.4)
      );

      // 持久化章评记录到记忆矩阵
      const editorStore = useEditorStore();
      const currentCh = editorStore.currentChapter;
      if (currentCh) {
        const memoryStore = useMemoryStore();
        memoryStore.saveChapterReview({
          chapterNumber: currentCh.number,
          chapterTitle: currentCh.title,
          content: accumulated,
          reviewedAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      if (err.name !== "AbortError") {
        error.value = err.message || "章评生成失败";
      }
    } finally {
      isLoadingTool.value = false;
      abortController = null;
    }
  }

  async function generateExtraction(content: string, chapterId?: string) {
    if (!content.trim()) {
      error.value = "章节内容为空";
      return;
    }

    isLoadingTool.value = true;
    extractionReport.value = null;
    error.value = null;
    startProgressSimulation();

    try {
      const manager = new MemoryManager();
      const report = await manager.writeChapterMemory(chapterId);
      extractionReport.value = report;
      stopProgressSimulation(report.success);
      if (!report.success) {
        error.value = report.error ?? "提取失败";
      }
    } catch (err: any) {
      extractionReport.value = {
        success: false,
        chapterNumber: 0,
        chapterTitle: "",
        error: err.message ?? "记忆提取请求失败",
        stats: {
          charactersExtracted: 0,
          eventsExtracted: 0,
          foreshadowingsTracked: 0,
          timelineUpdated: false,
          causalityUpdated: false,
        },
      };
      error.value = err.message ?? "记忆提取请求失败";
      stopProgressSimulation(false);
    } finally {
      isLoadingTool.value = false;
    }
  }

  // ─── Sidebar writing mode methods (AIPanel 写作模式) ─────────

  async function sidebarWrite(mode: "writing" | "polish", prompt: string) {
    if (!prompt.trim() || sidebarIsStreaming.value) return;

    const router = useModelRouter();
    const aiStore = useAIStore();
    const taskType = mode === "polish" ? "polish" : "writing";
    const resolved = router.resolve(taskType);
    if (!resolved) {
      sidebarError.value = "未配置可用模型，请先在模型管理中配置并启用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) {
      sidebarError.value = "服务商不可用";
      return;
    }

    sidebarError.value = null;
    sidebarIsStreaming.value = true;
    sidebarStreamingContent.value = "";

    // 使用上下文管理组装上下文（遵循用户在对话模式的上下文开关设置）
    const chatStore = useChatStore();
    const contextStr = chatStore.assembleChatContextString();

    const sysPrompt = mode === "polish" ? POLISH_SYSTEM_PROMPT : WRITING_SYSTEM_PROMPT;
    const msgs: ChatMessage[] = [{ role: "system", content: sysPrompt }];
    if (contextStr) {
      msgs.push({ role: "system", content: contextStr });
    }
    msgs.push({
      role: "user",
      content: mode === "polish"
        ? `请润色以下文本，满足要求：${prompt}`
        : `续写要求：${prompt}`,
    });

    let accumulated = "";
    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: msgs,
        temperature: mode === "polish" ? 0.5 : 0.75,
        maxTokens: 4096,
      });
      sidebarAbort = abort;

      for await (const chunk of stream) {
        if (chunk.done) break;
        accumulated += chunk.content;
        sidebarStreamingContent.value = accumulated;
      }

      router.recordUsage(taskType, resolved.providerId, resolved.modelId, Math.ceil(accumulated.length * 0.4));
    } catch (err: any) {
      if (err.name !== "AbortError") {
        sidebarError.value = err.message || "写作请求失败";
      }
    } finally {
      sidebarIsStreaming.value = false;
      sidebarAbort = null;
    }
  }

  /**
   * 创作模式：使用完整的模板提示词直接创作
   * 与 sidebarWrite 不同，此方法使用极简系统提示词 + 已经组装好的完整创作指令
   */
  async function sidebarCreate(fullPrompt: string, writingStyle?: string) {
    if (!fullPrompt.trim() || sidebarIsStreaming.value) return;

    const router = useModelRouter();
    const aiStore = useAIStore();
    const resolved = router.resolve("writing");
    if (!resolved) {
      sidebarError.value = "未配置可用模型，请先在模型管理中配置并启用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) {
      sidebarError.value = "服务商不可用";
      return;
    }

    sidebarError.value = null;
    sidebarIsStreaming.value = true;
    sidebarStreamingContent.value = "";

    // 注入上下文管理数据（与 sidebarWrite 保持一致）
    const chatStore = useChatStore();
    const contextStr = chatStore.assembleChatContextString();

    // 注入参考文件内容（放在用户提示词后面）
    let finalPrompt = fullPrompt;
    if (sidebarReferenceFiles.value.length > 0) {
      const refSections = sidebarReferenceFiles.value.map(
        (f) => `### ${f.name}\n${f.content}`
      );
      finalPrompt += `\n\n---\n以下工作区文件作为参考数据：\n${refSections.join("\n\n")}\n---`;
    }

    // 写作风格强调：注入到系统提示词（开头）和用户消息末尾（结尾）
    let sysPrompt = CREATE_SYSTEM_PROMPT;
    if (writingStyle) {
      sysPrompt += `\n\n===== 写作要求 =====\n${writingStyle}\n========================`;
      finalPrompt += `\n\n===== 写作要求（再次强调） =====\n${writingStyle}\n========================`;
    }

    const msgs: ChatMessage[] = [{ role: "system", content: sysPrompt }];
    if (contextStr) {
      msgs.push({ role: "system", content: contextStr });
    }
    msgs.push({ role: "user", content: finalPrompt });

    let accumulated = "";
    // ─── 工作区沙盒工具 ────────────────────────
    const { useUIStore } = await import("./ui");
    const workspacePath = useUIStore().workspacePath;
    const workspaceTools = workspacePath ? getWorkspaceTools() : undefined;

    try {
      let currentMsgs = [...msgs];

      for (let round = 0; round < 10; round++) {
        const { stream, abort } = sendChatStream({
          model: resolved.modelId,
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
          messages: currentMsgs,
          temperature: 0.75,
          maxTokens: 4096,
          tools: workspaceTools,
        });
        sidebarAbort = abort;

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
            accumulated += chunk.content;
            sidebarStreamingContent.value = accumulated;
          }
          if (chunk.done) break;
        }

        if (!hasToolCalls || roundToolCalls.length === 0) break;

        // 执行工具调用
        const assistantToolMsg: ChatMessage = {
          role: "assistant",
          content: roundContent || null,
          reasoning_content: roundReasoningContent || undefined,
          tool_calls: roundToolCalls,
        };
        currentMsgs.push(assistantToolMsg);

        for (const tc of roundToolCalls) {
          const result = await executeToolCall(tc, { workspacePath });
          currentMsgs.push({
            role: "tool",
            tool_call_id: tc.id,
            content: typeof result === "string" ? result : JSON.stringify(result),
          });
        }
      }

      router.recordUsage("writing", resolved.providerId, resolved.modelId, Math.ceil(accumulated.length * 0.4));
    } catch (err: any) {
      if (err.name !== "AbortError") {
        sidebarError.value = err.message || "创作请求失败";
      }
    } finally {
      sidebarIsStreaming.value = false;
      sidebarAbort = null;
    }
  }

  function sidebarInsertContent(editor: any) {
    if (!sidebarStreamingContent.value || !editor) return;

    try {
      editor.chain().focus().insertContent(sidebarStreamingContent.value).run();
    } catch (err) {
      console.error("[插入] 失败:", err);
    }
  }

  function sidebarStop() {
    if (sidebarAbort) {
      sidebarAbort();
      sidebarAbort = null;
    }
    sidebarIsStreaming.value = false;
  }

  async function sidebarGenerateOutline() {
    const editorStore = useEditorStore();
    const ch = editorStore.currentChapter;
    const content = ch?.content ?? "";
    if (!content.trim()) {
      sidebarError.value = "当前章节内容为空";
      return;
    }

    const router = useModelRouter();
    const aiStore = useAIStore();
    const resolved = router.resolve("outline");
    if (!resolved) {
      sidebarError.value = "未配置可用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) return;

    sidebarIsLoadingTool.value = true;
    sidebarToolResult.value = "";
    sidebarError.value = null;
    let accumulated = "";

    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: [
          { role: "system", content: OUTLINE_SYSTEM_PROMPT },
          { role: "user", content: `以下是章节正文内容，请生成大纲：\n\n${content}` },
        ],
        temperature: 0.5,
        maxTokens: 4096,
      });
      sidebarAbort = abort;

      for await (const chunk of stream) {
        if (chunk.done) break;
        accumulated += chunk.content;
        sidebarToolResult.value = accumulated;
      }

      router.recordUsage("outline", resolved.providerId, resolved.modelId, Math.ceil(accumulated.length * 0.4));

      const currentCh = editorStore.currentChapter;
      if (currentCh) {
        const memoryStore = useMemoryStore();
        memoryStore.saveChapterOutline({
          chapterNumber: currentCh.number,
          chapterTitle: currentCh.title,
          content: accumulated,
          outlinedAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      if (err.name !== "AbortError") {
        sidebarError.value = err.message || "大纲生成失败";
      }
    } finally {
      sidebarIsLoadingTool.value = false;
      sidebarAbort = null;
    }
  }

  async function sidebarGenerateReview() {
    const editorStore = useEditorStore();
    const ch = editorStore.currentChapter;
    const content = ch?.content ?? "";
    if (!content.trim()) {
      sidebarError.value = "当前章节内容为空";
      return;
    }

    const router = useModelRouter();
    const aiStore = useAIStore();
    const resolved = router.resolve("writing");
    if (!resolved) {
      sidebarError.value = "未配置可用模型";
      return;
    }
    const provider = aiStore.getProvider(resolved.providerId);
    if (!provider) return;

    sidebarIsLoadingTool.value = true;
    sidebarToolResult.value = "";
    sidebarError.value = null;
    let accumulated = "";

    try {
      const { stream, abort } = sendChatStream({
        model: resolved.modelId,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        messages: [
          { role: "system", content: REVIEW_SYSTEM_PROMPT },
          { role: "user", content: `请分析评价以下章节：\n\n${content}` },
        ],
        temperature: 0.5,
        maxTokens: 4096,
      });
      sidebarAbort = abort;

      for await (const chunk of stream) {
        if (chunk.done) break;
        accumulated += chunk.content;
        sidebarToolResult.value = accumulated;
      }

      router.recordUsage("writing", resolved.providerId, resolved.modelId, Math.ceil(accumulated.length * 0.4));

      const currentCh = editorStore.currentChapter;
      if (currentCh) {
        const memoryStore = useMemoryStore();
        memoryStore.saveChapterReview({
          chapterNumber: currentCh.number,
          chapterTitle: currentCh.title,
          content: accumulated,
          reviewedAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      if (err.name !== "AbortError") {
        sidebarError.value = err.message || "章评生成失败";
      }
    } finally {
      sidebarIsLoadingTool.value = false;
      sidebarAbort = null;
    }
  }

  async function sidebarGenerateExtraction() {
    const editorStore = useEditorStore();
    const ch = editorStore.currentChapter;
    const content = ch?.content ?? "";
    if (!content.trim()) {
      sidebarError.value = "章节内容为空";
      return;
    }
    sidebarIsLoadingTool.value = true;
    sidebarToolResult.value = "";
    sidebarError.value = null;

    try {
      const manager = new MemoryManager();
      const report = await manager.writeChapterMemory(ch?.id);
      if (report.success) {
        sidebarToolResult.value = `✅ 提取完成\n- 角色动态: ${report.stats.charactersExtracted} 个\n- 事件动态: ${report.stats.eventsExtracted} 个\n- 伏笔追踪: ${report.stats.foreshadowingsTracked} 个\n- 时间轴: ${report.stats.timelineUpdated ? '已更新' : '未变化'}\n- 因果图: ${report.stats.causalityUpdated ? '已更新' : '未变化'}`;
      } else {
        sidebarError.value = report.error ?? "提取失败";
      }
    } catch (err: any) {
      sidebarError.value = err.message ?? "记忆提取请求失败";
    } finally {
      sidebarIsLoadingTool.value = false;
    }
  }

  function sidebarClear() {
    sidebarStreamingContent.value = "";
    sidebarIsStreaming.value = false;
    sidebarError.value = null;
    sidebarToolResult.value = "";
    sidebarIsLoadingTool.value = false;
    if (sidebarAbort) {
      sidebarAbort();
      sidebarAbort = null;
    }
  }

  /** 添加参考文件（从工作区读取内容） */
  async function addSidebarReferenceFile(filePath: string, fileName: string): Promise<void> {
    if (!filePath) return;
    // 避免重复添加
    if (sidebarReferenceFiles.value.some(f => f.path === filePath)) return;
    try {
      const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
      if (!isTauri) throw new Error("文件操作仅支持 Tauri 桌面环境");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const content = await readTextFile(filePath, { baseDir: undefined as any });
      sidebarReferenceFiles.value.push({ name: fileName, path: filePath, content });
    } catch (err: any) {
      sidebarError.value = `读取参考文件失败：${err.message ?? err}`;
    }
  }

  /** 移除参考文件 */
  function removeSidebarReferenceFile(index: number) {
    if (index >= 0 && index < sidebarReferenceFiles.value.length) {
      sidebarReferenceFiles.value.splice(index, 1);
    }
  }

  return {
    mode,
    selectedText,
    selectionRange,
    prompt,
    isStreaming,
    streamingContent,
    error,
    toolResult,
    isLoadingTool,
    startWriting,
    reset,
    stopStreaming,
    submitPrompt,
    insertContent,
    generateOutline,
    generateReview,
    extractionReport,
    extractionProgress,
    generateExtraction,
    // Sidebar exports
    sidebarStreamingContent,
    sidebarIsStreaming,
    sidebarToolStatus,
    sidebarError,
    sidebarToolResult,
    sidebarIsLoadingTool,
    sidebarReferenceFiles,
    sidebarWrite,
    sidebarCreate,
    sidebarInsertContent,
    sidebarStop,
    sidebarGenerateOutline,
    sidebarGenerateReview,
    sidebarGenerateExtraction,
    sidebarClear,
    addSidebarReferenceFile,
    removeSidebarReferenceFile,
  };
});
