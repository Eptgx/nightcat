import { apiFetch } from "./fetch-wrapper";

export interface ChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string | null;
  reasoning_content?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface StreamChunk {
  content: string;
  done: boolean;
  /** 工具调用（仅在流结束时收集完成） */
  toolCalls?: ToolCall[];
  /** DeepSeek Thinking 模式的推理内容 */
  reasoningContent?: string;
  /** 工具执行状态（用于 UI 显示） */
  toolStatus?: string;
}

export interface ChatRequest {
  model: string;
  baseUrl: string;
  apiKey: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  /** 工具定义（可选，传入后启用 Tool Calling） */
  tools?: ToolDefinition[];
}

/** OpenAI 兼容的工具定义 */
export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, any>;
  };
}

/** 工具调用 */
export interface ToolCall {
  /** 工具调用 ID */
  id: string;
  /** 固定为 "function" */
  type: "function";
  /** 工具索引（用于流式合并） */
  index: number;
  function: {
    name: string;
    arguments: string;
  };
}

/**
 * 非流式 Chat Completion（用于提取、校验、压缩等需要完整 JSON 返回的任务）
 */
export interface CompletionResponse {
  content: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

export async function sendChatCompletion(req: ChatRequest): Promise<CompletionResponse> {
  const response = await apiFetch(`${req.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(req.apiKey ? { Authorization: `Bearer ${req.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: req.model,
      messages: req.messages,
      stream: false,
      temperature: req.temperature ?? 0.1,
      max_tokens: req.maxTokens ?? 2048,
    }),
    signal: AbortSignal.timeout(120000),
  });

  if (!response.ok) {
    let errMsg = `HTTP ${response.status}`;
    try {
      const text = await response.text();
      errMsg += `: ${text.slice(0, 300)}`;
    } catch {}
    throw new Error(errMsg);
  }

  const body = await response.json();
  const content = body.choices?.[0]?.message?.content ?? "";

  return {
    content,
    usage: body.usage
      ? {
          promptTokens: body.usage.prompt_tokens ?? 0,
          completionTokens: body.usage.completion_tokens ?? 0,
        }
      : undefined,
  };
}

export function sendChatStream(req: ChatRequest): {
  stream: AsyncGenerator<StreamChunk>;
  abort: () => void;
} {
  const controller = new AbortController();

  const stream = (async function* () {
    const body: Record<string, any> = {
      model: req.model,
      messages: req.messages,
      stream: true,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 4096,
    };
    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools;
    }

    const response = await apiFetch(`${req.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(req.apiKey ? { Authorization: `Bearer ${req.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      let errMsg = `HTTP ${response.status}`;
      try {
        const text = await response.text();
        errMsg += `: ${text.slice(0, 300)}`;
      } catch {}
      throw new Error(errMsg);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error("Response body is not readable");

    const decoder = new TextDecoder();
    let buffer = "";
    // 用于累加流式工具调用（按 index 分组）
    const toolCallMap = new Map<number, ToolCall>();
    // 用于累加 reasoning_content
    let reasoningContent = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith("data:")) continue;

          const data = trimmed.slice(5).trim();
          if (data === "[DONE]") {
            // 如果有累积的工具调用，在结束前发出
            if (toolCallMap.size > 0) {
              yield { content: "", done: false, toolCalls: Array.from(toolCallMap.values()) };
            }
            yield { content: "", done: true };
            return;
          }

          try {
            const parsed = JSON.parse(data);
            const choice = parsed.choices?.[0];
            const delta = choice?.delta;
            const finishReason = choice?.finish_reason;

            // 处理流式工具调用
            if (delta?.tool_calls) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                if (!toolCallMap.has(idx)) {
                  toolCallMap.set(idx, {
                    id: tc.id || "",
                    type: "function",
                    index: idx,
                    function: { name: tc.function?.name || "", arguments: tc.function?.arguments || "" },
                  });
                } else {
                  const existing = toolCallMap.get(idx)!;
                  if (tc.function?.name) existing.function.name += tc.function.name;
                  if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
                  if (tc.id) existing.id = tc.id;
                }
              }
            }

            // 处理 reasoning_content（DeepSeek Thinking 模式）
            if (delta?.reasoning_content) {
              reasoningContent += delta.reasoning_content;
            }

            // 处理文本内容
            if (delta?.content) {
              yield { content: delta.content, done: false, reasoningContent: reasoningContent || undefined };
              reasoningContent = "";
            }

            // 检查 finish_reason
            if (finishReason === "stop") {
              yield { content: "", done: true };
              return;
            }
            if (finishReason === "tool_calls") {
              // 工具调用完成，发出累积的工具调用
              if (toolCallMap.size > 0) {
                yield { content: "", done: false, toolCalls: Array.from(toolCallMap.values()) };
              }
              yield { content: "", done: true };
              return;
            }
          } catch {
            // Skip malformed JSON lines
          }
        }
      }
    } finally {
      // Ensure we yield done even if the stream ends unexpectedly
      yield { content: "", done: true };
      reader.releaseLock();
    }
  })();

  return { stream, abort: () => controller.abort() };
}
