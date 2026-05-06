import { apiFetch } from "./fetch-wrapper";

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface StreamChunk {
  content: string;
  done: boolean;
}

export interface ChatRequest {
  model: string;
  baseUrl: string;
  apiKey: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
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
    const response = await apiFetch(`${req.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(req.apiKey ? { Authorization: `Bearer ${req.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: req.model,
        messages: req.messages,
        stream: true,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.maxTokens ?? 4096,
      }),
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
            yield { content: "", done: true };
            return;
          }

          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta;
            if (delta?.content) {
              yield { content: delta.content, done: false };
            }
            // Check for finish reason
            if (parsed.choices?.[0]?.finish_reason === "stop") {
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
