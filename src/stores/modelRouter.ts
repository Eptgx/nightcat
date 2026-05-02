import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { useAIStore } from "./ai";
import type { TaskType, TaskModelBinding, ModelUsage } from "../types/model";
import { TASK_DEFINITIONS } from "../types/model";
import { syncToDB } from "../api/storage/database-service";

const STORAGE_KEY = "nightcat-model-router";
const USAGE_KEY = "nightcat-model-usage";

export const useModelRouter = defineStore("modelRouter", () => {
  const aiStore = useAIStore();

  // ---- Bindings ----

  const bindings = ref<TaskModelBinding[]>(loadBindings());

  function loadBindings(): TaskModelBinding[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved: TaskModelBinding[] = JSON.parse(raw);
        const savedTypes = new Set(saved.map((b) => b.taskType));
        const defaults = initDefaultBindings();
        // 追加新增的任务类型（如后续添加的 generation）
        for (const def of defaults) {
          if (!savedTypes.has(def.taskType)) {
            saved.push(def);
          }
        }
        return saved;
      }
    } catch {}
    return initDefaultBindings();
  }

  function initDefaultBindings(): TaskModelBinding[] {
    // Compute directly from aiStore (avoid using `availableModels` computed
    // which is defined later in the store)
    const models: { providerId: string; modelId: string }[] = [];
    for (const p of aiStore.providers) {
      if (!p.enabled || !p.apiKey) continue;
      for (const m of p.models) {
        if (!m.enabled) continue;
        models.push({ providerId: p.id, modelId: m.id });
      }
    }
    const first = models.length > 0
      ? { providerId: models[0].providerId, modelId: models[0].modelId }
      : { providerId: "", modelId: "" };

    return TASK_DEFINITIONS.map((t) => ({
      taskType: t.type,
      primaryProviderId: first.providerId,
      primaryModelId: first.modelId,
      fallbackProviderId: "",
      fallbackModelId: "",
    }));
  }

  function saveBindings() {
    syncToDB(STORAGE_KEY, bindings.value);
  }

  // Auto-save bindings on change
  watch(bindings, saveBindings, { deep: true });

  // ---- Usage ----

  const usageLog = ref<ModelUsage[]>(loadUsage());

  function loadUsage(): ModelUsage[] {
    try {
      const raw = localStorage.getItem(USAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  }

  function saveUsage() {
    syncToDB(USAGE_KEY, usageLog.value);
  }

  watch(usageLog, saveUsage, { deep: true });

  // ---- Computed ----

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

  const totalTokens = computed(() =>
    usageLog.value.reduce((sum, u) => sum + u.totalTokens, 0)
  );

  const totalCalls = computed(() =>
    usageLog.value.reduce((sum, u) => sum + u.totalCalls, 0)
  );

  // ---- Methods: Bindings ----

  function getBinding(taskType: TaskType): TaskModelBinding | undefined {
    return bindings.value.find((b) => b.taskType === taskType);
  }

  function updateBinding(taskType: TaskType, partial: Partial<TaskModelBinding>) {
    const idx = bindings.value.findIndex((b) => b.taskType === taskType);
    if (idx >= 0) {
      bindings.value[idx] = { ...bindings.value[idx], ...partial };
    }
  }

  function resetBindings() {
    bindings.value = initDefaultBindings();
    saveBindings();
  }

  /**
   * Resolve a task type to { providerId, modelId }.
   * Returns null if no available model is found.
   */
  function resolve(taskType: TaskType): { providerId: string; modelId: string } | null {
    const binding = getBinding(taskType);
    if (!binding) return null;

    // Try primary
    if (isModelAvailable(binding.primaryProviderId, binding.primaryModelId)) {
      return { providerId: binding.primaryProviderId, modelId: binding.primaryModelId };
    }

    // Try fallback
    if (binding.fallbackProviderId && binding.fallbackModelId) {
      if (isModelAvailable(binding.fallbackProviderId, binding.fallbackModelId)) {
        return { providerId: binding.fallbackProviderId, modelId: binding.fallbackModelId };
      }
    }

    // Last resort: pick first available model
    const models = availableModels.value;
    if (models.length > 0) {
      return { providerId: models[0].providerId, modelId: models[0].modelId };
    }

    return null;
  }

  function isModelAvailable(providerId: string, modelId: string): boolean {
    if (!providerId || !modelId) return false;
    const provider = aiStore.getProvider(providerId);
    if (!provider || !provider.enabled || !provider.apiKey) return false;
    return provider.models.some((m) => m.id === modelId && m.enabled);
  }

  // ---- Methods: Usage ----

  function recordUsage(_taskType: TaskType, providerId: string, modelId: string, tokens: number) {
    const today = new Date().toISOString().slice(0, 10);
    const idx = usageLog.value.findIndex(
      (u) => u.providerId === providerId && u.modelId === modelId && u.date === today
    );

    if (idx >= 0) {
      usageLog.value[idx] = {
        ...usageLog.value[idx],
        totalTokens: usageLog.value[idx].totalTokens + tokens,
        totalCalls: usageLog.value[idx].totalCalls + 1,
      };
    } else {
      usageLog.value.push({
        providerId,
        modelId,
        date: today,
        totalTokens: tokens,
        totalCalls: 1,
      });
    }
  }

  function getModelUsage(providerId: string, modelId: string): { totalTokens: number; totalCalls: number } {
    let totalTokens = 0;
    let totalCalls = 0;
    for (const u of usageLog.value) {
      if (u.providerId === providerId && u.modelId === modelId) {
        totalTokens += u.totalTokens;
        totalCalls += u.totalCalls;
      }
    }
    return { totalTokens, totalCalls };
  }

  function resetUsage() {
    usageLog.value = [];
    saveUsage();
  }

  return {
    bindings,
    usageLog,
    availableModels,
    totalTokens,
    totalCalls,
    getBinding,
    updateBinding,
    resetBindings,
    resolve,
    recordUsage,
    getModelUsage,
    resetUsage,
  };
});
