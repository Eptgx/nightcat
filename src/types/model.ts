export interface AIModel {
  id: string;
  name: string;
  enabled: boolean;
  contextWindow: number;
}

export interface ModelProvider {
  id: string;
  name: string;
  icon: string;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  models: AIModel[];
  defaultParams: {
    temperature: number;
    maxTokens: number;
  };
  systemPromptId?: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskType = "conversation" | "writing" | "extraction" | "validation" | "compression" | "outline" | "polish" | "generation";

export const TASK_DEFINITIONS: { type: TaskType; label: string; icon: string }[] = [
  { type: "conversation", label: "对话", icon: "💬" },
  { type: "writing", label: "写作", icon: "✍️" },
  { type: "extraction", label: "提取", icon: "🔍" },
  { type: "validation", label: "校验", icon: "✅" },
  { type: "compression", label: "压缩", icon: "📦" },
  { type: "outline", label: "大纲", icon: "📋" },
  { type: "polish", label: "润色", icon: "✨" },
  { type: "generation", label: "生成", icon: "⚡" },
];

export interface TaskModelBinding {
  taskType: TaskType;
  primaryProviderId: string;
  primaryModelId: string;
  fallbackProviderId: string;
  fallbackModelId: string;
}

export interface ModelUsage {
  providerId: string;
  modelId: string;
  date: string;
  totalTokens: number;
  totalCalls: number;
}

export const PROVIDER_TEMPLATES: { id: string; name: string; icon: string; baseUrl: string }[] = [
  { id: "deepseek", name: "DeepSeek", icon: "🔮", baseUrl: "https://api.deepseek.com/v1" },
  { id: "siliconflow", name: "硅基流动", icon: "⚡", baseUrl: "https://api.siliconflow.cn/v1" },
  { id: "aliyun-bailian", name: "阿里百炼", icon: "☁️", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { id: "volcengine", name: "字节火山", icon: "🌋", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  { id: "baidu-qianfan", name: "百度千帆", icon: "🔍", baseUrl: "https://qianfan.baidupcs.com/v2" },
  { id: "kimi", name: "月之暗面", icon: "🌙", baseUrl: "https://api.moonshot.cn/v1" },
  { id: "openai", name: "OpenAI", icon: "🅾️", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Claude", icon: "🅲", baseUrl: "https://api.anthropic.com/v1" },
  { id: "custom", name: "自定义", icon: "🔗", baseUrl: "" },
];
