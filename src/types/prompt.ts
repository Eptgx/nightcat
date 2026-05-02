export interface PromptTemplate {
  id: string;
  name: string;
  content: string;
  type: "system" | "user";
  category?: string;
  createdAt: string;
  updatedAt: string;
}

export const PROMPT_CATEGORIES: { value: string; label: string }[] = [
  { value: "writing", label: "续写" },
  { value: "polish", label: "润色" },
  { value: "outline", label: "大纲" },
  { value: "extraction", label: "提取" },
  { value: "other", label: "其他" },
];

export const DEFAULT_SYSTEM_PROMPTS: Omit<PromptTemplate, "id" | "createdAt" | "updatedAt">[] = [
  {
    name: "通用写作助手",
    content:
      "你是一位资深文学编辑，擅长中国古典小说创作。你精通叙事技巧、人物塑造、情节安排，能够帮助作者提升作品质量。",
    type: "system",
  },
  {
    name: "文学评论家",
    content:
      "你是一位严格的文学评论家，擅长分析文本的结构、逻辑、人物一致性，提供建设性的批评意见。",
    type: "system",
  },
];

export const DEFAULT_USER_PROMPTS: Omit<PromptTemplate, "id" | "createdAt" | "updatedAt">[] = [
  {
    name: "续写助手",
    content: "请根据以上内容继续写作，保持风格一致，情节自然发展，语言流畅。",
    type: "user",
    category: "writing",
  },
  {
    name: "润色助手",
    content:
      "请对以上内容进行润色：改进表达方式，修正语病，优化句式结构，保持原意不变。润色后的文字与原文应有明显区别但风格统一。",
    type: "user",
    category: "polish",
  },
  {
    name: "大纲生成",
    content: "请为以上内容生成一个详细的大纲结构，包含主要情节节点、人物出场和冲突发展。",
    type: "user",
    category: "outline",
  },
];
