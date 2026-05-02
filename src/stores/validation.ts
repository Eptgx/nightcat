import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { useMemoryStore } from "./memory";
import { useEditorStore } from "./editor";
import { useProjectStore } from "./project";
import { MemoryManager } from "../api/memory/manager";
import { runDeepAIValidation } from "../api/validation/deep-validation";
import { runLayer1Validation } from "../engine/validation-trigger";
import {
  runLayer2Checks as runLayer2Engine,
  type Layer2CheckContext,
} from "../engine/validation-layer2";
import type {
  ValidationIssue,
  ValidationReport,
  ValidationSummary,
  DeepValidationResult,
  CharacterValidationResult,
  ValidationDimension,
} from "../types/validation";
import type { LocalIssue } from "../engine/validation-trigger";
import { generateIssueId, generateReportId } from "../types/validation";
import { syncToDB } from "../api/storage/database-service";

const STORAGE_KEY = "nightcat-validation";

export interface Layer1Config {
  enabled: boolean;
  punctuationCheck: boolean;
  characterNameCheck: boolean;
  wordCountAlertPercent: number;
  debounceMs: number;
}

export interface Layer2Config {
  enabled: boolean;
  triggerOnSceneEnd: boolean;
  triggerOnIdle: boolean;
  triggerOnSave: boolean;
  triggerOnChapterSwitch: boolean;
  idleDelaySeconds: number;
  silentMode: boolean;
  autoPopupOnIssue: boolean;
}

export interface ValidationConfig {
  layer1: Layer1Config;
  layer2: Layer2Config;
}

function defaultConfig(): ValidationConfig {
  return {
    layer1: {
      enabled: true,
      punctuationCheck: true,
      characterNameCheck: true,
      wordCountAlertPercent: 80,
      debounceMs: 300,
    },
    layer2: {
      enabled: true,
      triggerOnSceneEnd: true,
      triggerOnIdle: true,
      triggerOnSave: true,
      triggerOnChapterSwitch: true,
      idleDelaySeconds: 120,
      silentMode: true,
      autoPopupOnIssue: false,
    },
  };
}

export const useValidationStore = defineStore("validation", () => {
  // ─── 项目 ID（从 project store 同步） ─────────
  let projectId = "default";
  try {
    projectId = useProjectStore().currentProjectId;
  } catch { /* Pinia 尚未初始化 */ }

  // ─── 配置状态（全局共享，不按项目隔离） ────────

  const config = ref<ValidationConfig>(loadConfig());

  function loadConfig(): ValidationConfig {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as ValidationConfig;
    } catch {
      /* ignore */
    }
    return defaultConfig();
  }

  function saveConfig() {
    syncToDB(STORAGE_KEY, config.value);
  }

  watch(config, saveConfig, { deep: true });

  function resetConfig() {
    config.value = defaultConfig();
    saveConfig();
  }

  // ─── 运行时校验状态 ────────────────────────────────

  const issues = ref<ValidationIssue[]>([]);
  const reports = ref<ValidationReport[]>(loadHistoryForProject(projectId));
  const deepValidationRunning = ref(false);
  const lastDeepValidation = ref<DeepValidationResult | null>(null);

  // Layer 1 实时校验状态
  const layer1Issues = ref<LocalIssue[]>([]);
  const layer1Status = ref<"pass" | "warn" | "error" | "disabled">("disabled");
  const lastLayer1Run = ref<number>(0);

  // Layer 2 后台校验状态
  const layer2Issues = ref<ValidationIssue[]>([]);
  const lastLayer2Run = ref<number>(0);

  // ─── 项目数据隔离 ────────────────────────────────

  /** 从 localStorage 加载指定项目的校验历史 */
  function loadHistoryForProject(targetProjectId: string): ValidationReport[] {
    try {
      const raw = localStorage.getItem(`nightcat-${targetProjectId}-validation-history`);
      if (raw) return JSON.parse(raw) as ValidationReport[];
    } catch { /* ignore */ }
    return [];
  }

  function saveHistoryToProject(targetProjectId: string) {
    syncToDB(`nightcat-${targetProjectId}-validation-history`, reports.value);
  }

  /** 保存当前校验数据到指定项目，再加载目标项目的数据 */
  function saveProjectData(targetProjectId: string) {
    saveHistoryToProject(targetProjectId);
  }

  /** 加载指定项目的校验数据（配置全局共享，只切换历史报告） */
  function loadProjectData(targetProjectId: string) {
    projectId = targetProjectId;
    reports.value = loadHistoryForProject(targetProjectId);
    issues.value = [];
    layer1Issues.value = [];
    layer1Status.value = "disabled";
    layer2Issues.value = [];
    lastDeepValidation.value = null;
  }

  /** 复位为新项目的空状态 */
  function resetToDefault() {
    reports.value = [];
    issues.value = [];
    layer1Issues.value = [];
    layer1Status.value = "disabled";
    layer2Issues.value = [];
    lastDeepValidation.value = null;
  }

  // 自动持久化历史报告（写入当前项目的 key）
  watch(reports, (val) => {
    syncToDB(`nightcat-${projectId}-validation-history`, val);
  }, { deep: true });

  // ─── 计算属性 ──────────────────────────────────────

  const activeIssues = computed(() => issues.value.filter((i) => !i.dismissed));

  const issuesBySeverity = computed(() => ({
    error: activeIssues.value.filter((i) => i.severity === "error"),
    warning: activeIssues.value.filter((i) => i.severity === "warning"),
    info: activeIssues.value.filter((i) => i.severity === "info"),
  }));

  const issuesByLayer = computed(() => ({
    layer1: activeIssues.value.filter((i) => i.layer === "layer1"),
    layer2: activeIssues.value.filter((i) => i.layer === "layer2"),
    layer3: activeIssues.value.filter((i) => i.layer === "layer3"),
  }));

  const overviewStats = computed(() => {
    const all = activeIssues.value;
    const errors = all.filter((i) => i.severity === "error").length;
    const warnings = all.filter((i) => i.severity === "warning").length;
    const infos = all.filter((i) => i.severity === "info").length;
    const byDimension = {} as Record<ValidationDimension, number>;
    for (const dim of ["character", "timeline", "causality", "foreshadowing", "world", "ai"] as ValidationDimension[]) {
      byDimension[dim] = all.filter((i) => i.dimension === dim).length;
    }
    return { total: all.length, errors, warnings, infos, byDimension };
  });

  // ─── 校验方法 ──────────────────────────────────────

  /**
   * Layer 1 实时校验 — 基于输入文本执行标点/角色名/字数检查
   */
  function runLayer1Checks(text: string): LocalIssue[] {
    const memoryStore = useMemoryStore();
    const knownNames = memoryStore.characters.map((c) => c.name);
    const result = runLayer1Validation(text, config.value.layer1, knownNames);
    return result.issues;
  }

  /**
   * 对编辑器文本执行 Layer 1 校验并更新 store 状态
   */
  function runLayer1OnText(text: string) {
    const memoryStore = useMemoryStore();
    const knownNames = memoryStore.characters.map((c) => c.name);
    const result = runLayer1Validation(text, config.value.layer1, knownNames);
    layer1Issues.value = result.issues;
    layer1Status.value = result.status;
    lastLayer1Run.value = Date.now();
  }

  /**
   * Layer 2 后台校验
   *
   * 执行时间跳跃检测 + 角色状态突变检测 + 伏笔提及检测。
   * 清空旧的 Layer 2 问题并用新结果替换。
   */
  function runLayer2Checks(text: string): ValidationIssue[] {
    const memoryStore = useMemoryStore();
    const editorStore = useEditorStore();

    const context: Layer2CheckContext = {
      config: config.value.layer2,
      text,
      currentChapter: editorStore.currentChapter?.number ?? 0,
      timeline: memoryStore.timeline,
      characters: memoryStore.characters,
      activeForeshadowings: memoryStore.activeForeshadowings,
    };

    const newIssues = runLayer2Engine(context);
    layer2Issues.value = newIssues;
    lastLayer2Run.value = Date.now();

    // 替换 issues 中旧的 Layer 2 条目
    const filtered = issues.value.filter((i) => i.layer !== "layer2");
    issues.value = [...filtered, ...newIssues];

    return newIssues;
  }

  /**
   * 由触发器调用（切换章节/手动保存/空闲超时/场景结束）。
   * 从 editor 获取当前文本并执行 Layer 2 校验。
   * 静默模式下仅更新 store，弹窗模式额外输出到 console。
   */
  function triggerLayer2(triggeredBy: "manual" | "auto" = "auto") {
    const editorStore = useEditorStore();
    const text = stripHtmlLayer2(editorStore.editorContent);

    const issues = runLayer2Checks(text);

    if (!config.value.layer2.silentMode && issues.length > 0) {
      console.info(
        `[Layer 2] ${triggeredBy === "manual" ? "手动" : "自动"}校验发现 ${issues.length} 个问题:`,
        issues.map((i) => `[${i.severity}] ${i.title}`).join("\n")
      );
    }
  }

  /** 简单的 HTML 转纯文本 */
  function stripHtmlLayer2(html: string): string {
    return html
      .replace(/<\/(p|h[1-6]|div|li|blockquote|pre)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .trim();
  }

  /**
   * Layer 3 深度校验 — AI 全量五维交叉验证 + 结构性回退校验
   *
   * 流程：
   *   1. 尝试 AI 驱动深度校验（读取章节正文 + 五维矩阵，调用绑定的校验模型）
   *   2. 同时执行结构性角色宪法/状态/历史一致性检查
   *   3. 合并结果并生成报告
   *   4. 若 AI 不可用，仅执行结构性检查
   */
  async function runDeepValidation(): Promise<ValidationReport> {
    const memoryStore = useMemoryStore();
    const editorStore = useEditorStore();
    const manager = new MemoryManager();
    const startedAt = Date.now();

    deepValidationRunning.value = true;

    const newIssues: ValidationIssue[] = [];
    const charResults: CharacterValidationResult[] = [];
    let aiSummary = "";

    try {
      // === Step 1: AI 深度校验（可选，仅在配置了校验模型时执行）===
      const chapter = editorStore.currentChapter;
      const aiResult = await runDeepAIValidation({
        chapterText: stripHtmlLayer2(chapter?.content ?? ""),
        chapterNumber: chapter?.number ?? 0,
        chapterTitle: chapter?.title ?? "",
      });

      if (aiResult.success) {
        newIssues.push(...aiResult.issues);
        aiSummary = aiResult.summary;
      } else if (aiResult.error) {
        // AI 失败但给出了原因（未配置模型等），仅记录不阻塞
        console.info(`[Layer 3] AI 深度校验跳过: ${aiResult.error}`);
      }

      // === Step 2: 结构性角色校验（始终执行，与 AI 校验互补）===
      for (const char of memoryStore.characters) {
        const result = manager.validateCharacter(char.id);
        charResults.push({
          characterId: char.id,
          characterName: char.name,
          passed: result.passed,
          violations: result.violations,
          suggestions: result.suggestions,
        });

        for (const v of result.violations) {
          newIssues.push({
            id: generateIssueId(),
            severity: "error",
            layer: "layer3",
            dimension: "character",
            title: v,
            description: v,
            location: { entityId: char.id, entityType: "character" },
            timestamp: Date.now(),
            dismissed: false,
          });
        }

        for (const s of result.suggestions) {
          newIssues.push({
            id: generateIssueId(),
            severity: "info",
            layer: "layer3",
            dimension: "character",
            title: s,
            description: s,
            suggestion: s,
            location: { entityId: char.id, entityType: "character" },
            timestamp: Date.now(),
            dismissed: false,
          });
        }
      }

      // 添加到全局 issues 列表
      issues.value.push(...newIssues);

      const completedAt = Date.now();
      const totalViolations = charResults.reduce((sum, r) => sum + r.violations.length, 0);
      const totalSuggestions = charResults.reduce((sum, r) => sum + r.suggestions.length, 0);

      // 构建深度校验总结果
      lastDeepValidation.value = {
        startedAt,
        completedAt,
        characterResults: charResults,
        overall: {
          passed: charResults.every((r) => r.passed) && newIssues.filter((i) => i.severity === "error").length === 0,
          totalViolations,
          totalSuggestions,
        },
        aiSummary,
      };

      // 构建报告
      const summary: ValidationSummary = {
        total: newIssues.length,
        errors: newIssues.filter((i) => i.severity === "error").length,
        warnings: newIssues.filter((i) => i.severity === "warning").length,
        infos: newIssues.filter((i) => i.severity === "info").length,
        byDimension: { character: 0, timeline: 0, causality: 0, foreshadowing: 0, world: 0, ai: 0 },
      };
      for (const dim of ["character", "timeline", "causality", "foreshadowing", "world", "ai"] as ValidationDimension[]) {
        summary.byDimension[dim] = newIssues.filter((i) => i.dimension === dim).length;
      }

      const report: ValidationReport = {
        id: generateReportId(),
        layer: "layer3",
        triggeredBy: "deep",
        startedAt,
        completedAt,
        durationMs: completedAt - startedAt,
        issueIds: newIssues.map((i) => i.id),
        summary,
      };

      // 添加到历史
      reports.value.unshift(report);

      return report;
    } finally {
      deepValidationRunning.value = false;
    }
  }

  /**
   * 导出校验报告为 JSON 文件下载
   */
  function exportReport(reportId?: string) {
    const target = reportId
      ? reports.value.find((r) => r.id === reportId)
      : reports.value[0];
    if (!target) return;

    const reportData = {
      report: target,
      issues: issues.value.filter((i) => target.issueIds.includes(i.id)),
      exportedAt: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `validation-report-${target.id}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /**
   * 忽略单个问题
   */
  function dismissIssue(id: string) {
    const issue = issues.value.find((i) => i.id === id);
    if (issue) issue.dismissed = true;
  }

  /**
   * 清除所有问题
   */
  function clearIssues() {
    issues.value = [];
  }

  /**
   * 清除所有校验历史
   */
  function clearHistory() {
    reports.value = [];
    lastDeepValidation.value = null;
    const key = `nightcat-${projectId}-validation-history`;
    localStorage.removeItem(key);
    // 同时从 SQLite 删除
    import("../api/storage/database-service").then(({ useDatabaseService }) => {
      const svc = useDatabaseService();
      if (svc.ready) svc.removeItem(key);
    });
  }

  return {
    // 配置
    config,
    saveConfig,
    resetConfig,
    // 运行时状态
    issues,
    reports,
    deepValidationRunning,
    lastDeepValidation,
    // Layer 1 实时校验
    layer1Issues,
    layer1Status,
    lastLayer1Run,
    // Layer 2 后台校验
    layer2Issues,
    lastLayer2Run,
    // 计算属性
    activeIssues,
    issuesBySeverity,
    issuesByLayer,
    overviewStats,
    // 方法
    runLayer1Checks,
    runLayer1OnText,
    runLayer2Checks,
    triggerLayer2,
    runDeepValidation,
    dismissIssue,
    clearIssues,
    clearHistory,
    exportReport,
    // 项目数据隔离
    saveProjectData,
    loadProjectData,
    resetToDefault,
  };
});
