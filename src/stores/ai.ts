import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import type { ModelProvider, AIModel } from "../types/model";
import { PROVIDER_TEMPLATES } from "../types/model";
import { syncToDB } from "../api/storage/database-service";

const STORAGE_KEY = "nightcat-ai-providers";

function loadProviders(): ModelProvider[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return initDefaultProviders();
}

function initDefaultProviders(): ModelProvider[] {
  const now = new Date().toISOString();
  return PROVIDER_TEMPLATES.map((t) => ({
    ...t,
    apiKey: "",
    enabled: false,
    models: [],
    defaultParams: { temperature: 0.7, maxTokens: 4096 },
    systemPromptId: undefined,
    createdAt: now,
    updatedAt: now,
  }));
}

export const useAIStore = defineStore("ai", () => {
  const providers = ref<ModelProvider[]>(loadProviders());

  // Auto-save to localStorage + SQLite on change
  watch(
    providers,
    (val) => {
      syncToDB(STORAGE_KEY, val);
    },
    { deep: true }
  );

  const enabledProviders = computed(() =>
    providers.value.filter((p) => p.enabled && p.apiKey)
  );

  const configuredCount = computed(
    () => providers.value.filter((p) => p.apiKey && p.enabled).length
  );

  function getProvider(id: string): ModelProvider | undefined {
    return providers.value.find((p) => p.id === id);
  }

  function updateProvider(id: string, data: Partial<ModelProvider>) {
    const idx = providers.value.findIndex((p) => p.id === id);
    if (idx >= 0) {
      providers.value[idx] = {
        ...providers.value[idx],
        ...data,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  function resetProvider(id: string) {
    const template = PROVIDER_TEMPLATES.find((t) => t.id === id);
    if (template) {
      updateProvider(id, {
        name: template.name,
        icon: template.icon,
        baseUrl: template.baseUrl,
        apiKey: "",
        enabled: false,
        models: [],
        defaultParams: { temperature: 0.7, maxTokens: 4096 },
        systemPromptId: undefined,
      });
    }
  }

  function setModels(id: string, models: AIModel[]) {
    const idx = providers.value.findIndex((p) => p.id === id);
    if (idx >= 0) {
      providers.value[idx] = {
        ...providers.value[idx],
        models,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  async function testConnection(providerId: string): Promise<{ success: boolean; error?: string; models?: AIModel[] }> {
    const provider = getProvider(providerId);
    if (!provider) return { success: false, error: "未找到服务商" };
    if (!provider.baseUrl) return { success: false, error: "Base URL 未填写" };

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (provider.apiKey) {
        headers["Authorization"] = `Bearer ${provider.apiKey}`;
      }

      const response = await fetch(`${provider.baseUrl}/models`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const text = await response.text();
        return { success: false, error: `HTTP ${response.status}: ${text.slice(0, 200)}` };
      }

      const data = await response.json();
      const rawModels = data.data || data.models || [];

      // Extract model list from various API response formats
      const modelList: AIModel[] = rawModels
        .filter((m: any) => {
          const id = m.id || m.modelId || m.name || "";
          return !id.includes("embedding") && !id.includes("tts");
        })
        .map((m: any) => {
          const id = m.id || m.modelId || m.name || "";
          return {
            id,
            name: m.name || m.id || id,
            enabled: true,
            contextWindow: estimateContextWindow(id),
          };
        });

      // Auto-enable the provider on successful connection
      updateProvider(providerId, { enabled: true });

      return { success: true, models: modelList };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "连接失败" };
    }
  }

  function estimateContextWindow(id: string): number {
    if (id.includes("128k") || id.includes("128K")) return 128000;
    if (id.includes("32k") || id.includes("32K")) return 32000;
    if (id.includes("8k") || id.includes("8K")) return 8192;
    if (id.includes("4k") || id.includes("4K")) return 4096;
    if (id.includes("claude") || id.includes("anthropic")) return 200000;
    if (id.includes("gpt-4") || id.includes("gpt4")) return 128000;
    if (id.includes("deepseek")) return 64000;
    return 8000;
  }

  function addCustomProvider() {
    const count = providers.value.filter((p) => p.id.startsWith("custom-")).length;
    const now = new Date().toISOString();
    const newProv: ModelProvider = {
      id: `custom-${count + 1}`,
      name: `自定义 ${count + 1}`,
      icon: "🔗",
      baseUrl: "",
      apiKey: "",
      enabled: false,
      models: [],
      defaultParams: { temperature: 0.7, maxTokens: 4096 },
      systemPromptId: undefined,
      createdAt: now,
      updatedAt: now,
    };
    providers.value.push(newProv);
    return newProv;
  }

  function removeProvider(id: string) {
    const template = PROVIDER_TEMPLATES.find((t) => t.id === id);
    // Allow removal of custom-type providers (no template match, or "custom" template)
    if (!template || id === "custom") {
      const idx = providers.value.findIndex((p) => p.id === id);
      if (idx >= 0) providers.value.splice(idx, 1);
    }
  }

  return {
    providers,
    enabledProviders,
    configuredCount,
    getProvider,
    updateProvider,
    resetProvider,
    setModels,
    testConnection,
    addCustomProvider,
    removeProvider,
  };
});
