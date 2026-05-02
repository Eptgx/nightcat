/**
 * 因果图记忆 — 事件间的因果关系网络
 *
 * @see 开发执行计划.md 4.1 — types/causality.ts
 */

import type { DateCoordinate } from "./timeline";

/**
 * 因果图节点
 */
export interface CausalityNode {
  id: string;
  event: string;
  date?: DateCoordinate;
  chapter: number;
  importance: number;
  type: "cause" | "effect" | "both";
  causes: string[];
  effects: string[];
  status: "resolved" | "pending" | "abandoned";
  originalSnippet?: string;
  snippetChapter?: number;
}

/**
 * 因果图边（关系）
 */
export interface CausalityEdge {
  from: string;
  to: string;
  relation:
    | "triggers"
    | "deepens"
    | "resolves"
    | "foreshadows"
    | "contradicts";
  delay: string;
  strength: number;
}

/**
 * 因果图
 */
export interface CausalityGraph {
  nodes: CausalityNode[];
  edges: CausalityEdge[];
  unresolvedEffects: string[];
}
