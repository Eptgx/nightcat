<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useUIStore } from "../stores/ui";
import { useAIStore } from "../stores/ai";
import { usePromptStore } from "../stores/prompt";
import type { ModelProvider } from "../types/model";
import { PROVIDER_TEMPLATES } from "../types/model";
import ConfirmDialog from "../components/common/ConfirmDialog.vue";

const ui = useUIStore();
const ai = useAIStore();
const promptStore = usePromptStore();

const systemPrompts = computed(() => promptStore.getByType("system"));

const editingProvider = ref<ModelProvider | null>(null);
const showConfig = ref(false);
const showApiKey = ref(false);
const testingId = ref<string | null>(null);
const testResult = ref<{ id: string; success: boolean; error?: string } | null>(null);
const savingId = ref<string | null>(null);

// Editable form fields (copy of editing provider)
const form = ref({
  name: "",
  baseUrl: "",
  apiKey: "",
  enabled: false,
  temperature: 0.7,
  maxTokens: 4096,
  systemPromptId: "",
});

const configuredCount = computed(() => ai.configuredCount);
const totalCount = computed(() => ai.providers.length);

function openConfig(provider: ModelProvider) {
  editingProvider.value = provider;
  form.value = {
    name: provider.name,
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKey,
    enabled: provider.enabled,
    temperature: provider.defaultParams.temperature,
    maxTokens: provider.defaultParams.maxTokens,
    systemPromptId: provider.systemPromptId ?? "",
  };
  testResult.value = null;
  showConfig.value = true;

  // 注入 autofill 覆盖样式（硬编码当前主题色，确保 100% 生效）
  injectAutofillStyle();
}

function injectAutofillStyle() {
  const surface = ui.currentTheme.colors.surface;
  const text = ui.currentTheme.colors.text;
  const styleId = "nf-autofill";
  let style = document.getElementById(styleId);
  if (!style) {
    style = document.createElement("style");
    style.id = styleId;
    document.head.appendChild(style);
  }
  style.textContent =
    `input:-webkit-autofill{` +
    `-webkit-box-shadow:0 0 0 1000px ${surface} inset !important;` +
    `-webkit-text-fill-color:${text} !important;` +
    `caret-color:${text} !important}`;
}

// 主题切换时重新注入
watch(
  () => ui.currentTheme,
  () => {
    if (showConfig.value) injectAutofillStyle();
  },
  { deep: true }
);

function closeConfig() {
  showConfig.value = false;
  editingProvider.value = null;
  testResult.value = null;
}

function saveConfig() {
  if (!editingProvider.value) return;
  savingId.value = editingProvider.value.id;

  ai.updateProvider(editingProvider.value.id, {
    name: form.value.name,
    baseUrl: form.value.baseUrl,
    apiKey: form.value.apiKey,
    enabled: form.value.enabled,
    defaultParams: {
      temperature: form.value.temperature,
      maxTokens: form.value.maxTokens,
    },
    systemPromptId: form.value.systemPromptId || undefined,
  });

  setTimeout(() => {
    savingId.value = null;
    closeConfig();
  }, 300);
}

async function testConnection() {
  if (!editingProvider.value) return;
  const id = editingProvider.value.id;

  // Save current form fields first
  ai.updateProvider(id, {
    baseUrl: form.value.baseUrl,
    apiKey: form.value.apiKey,
  });

  testingId.value = id;
  testResult.value = null;
  const result = await ai.testConnection(id);
  testingId.value = null;

  if (result.success && result.models) {
    ai.setModels(id, result.models);
    // Refresh provider with updated models
    const updated = ai.getProvider(id);
    if (updated) editingProvider.value = { ...updated };
  }

  testResult.value = {
    id,
    success: result.success,
    error: result.error,
  };
}

function resetProvider() {
  if (!editingProvider.value) return;
  ai.resetProvider(editingProvider.value.id);
  const updated = ai.getProvider(editingProvider.value.id);
  if (updated) {
    editingProvider.value = { ...updated };
    form.value = {
      name: updated.name,
      baseUrl: updated.baseUrl,
      apiKey: updated.apiKey,
      enabled: updated.enabled,
      temperature: updated.defaultParams.temperature,
      maxTokens: updated.defaultParams.maxTokens,
      systemPromptId: updated.systemPromptId ?? "",
    };
  }
  testResult.value = null;
}

function toggleModel(providerId: string, modelId: string) {
  const provider = ai.getProvider(providerId);
  if (!provider) return;
  const models = provider.models.map((m) =>
    m.id === modelId ? { ...m, enabled: !m.enabled } : m
  );
  ai.setModels(providerId, models);
  const updated = ai.getProvider(providerId);
  if (updated) editingProvider.value = { ...updated };
}

function selectAllModels() {
  if (!editingProvider.value) return;
  const provider = ai.getProvider(editingProvider.value.id);
  if (!provider) return;
  ai.setModels(editingProvider.value.id, provider.models.map((m) => ({ ...m, enabled: true })));
  const updated = ai.getProvider(editingProvider.value.id);
  if (updated) editingProvider.value = { ...updated };
}

function deselectAllModels() {
  if (!editingProvider.value) return;
  const provider = ai.getProvider(editingProvider.value.id);
  if (!provider) return;
  ai.setModels(editingProvider.value.id, provider.models.map((m) => ({ ...m, enabled: false })));
  const updated = ai.getProvider(editingProvider.value.id);
  if (updated) editingProvider.value = { ...updated };
}

function addCustom() {
  ai.addCustomProvider();
}

function isCustomProvider(provider: ModelProvider): boolean {
  return provider.id === "custom" || !PROVIDER_TEMPLATES.some((t) => t.id === provider.id);
}

const deleteTargetId = ref<string | null>(null);

function deleteCustomProvider(id: string) {
  deleteTargetId.value = id;
}

function doDeleteProvider() {
  if (deleteTargetId.value) {
    ai.removeProvider(deleteTargetId.value);
  }
  deleteTargetId.value = null;
}
</script>

<template>
  <div class="model-manager" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <div class="page-header">
      <h1>🤖 模型管理</h1>
      <span class="header-count">已配置 {{ configuredCount }} / {{ totalCount }}</span>
    </div>

    <div class="providers-grid">
      <div
        v-for="provider in ai.providers"
        :key="provider.id"
        class="provider-card"
        :class="{
          configured: provider.apiKey && provider.enabled,
          editing: editingProvider?.id === provider.id && showConfig,
        }"
        :style="{
          background: ui.currentTheme.glass.card,
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          backdropFilter: ui.currentTheme.glass.blur,
        }"
      >
        <div class="card-header">
          <span class="card-icon">{{ provider.icon }}</span>
          <div class="card-info">
            <span class="card-name">{{ provider.name }}</span>
            <span class="card-status" :class="{ active: provider.enabled && provider.apiKey }">
              {{ provider.enabled && provider.apiKey ? "已启用" : "未配置" }}
            </span>
          </div>
          <button
            v-if="isCustomProvider(provider)"
            class="card-delete-btn"
            title="删除"
            @click.stop="deleteCustomProvider(provider.id)"
          >🗑️</button>
        </div>

        <div v-if="provider.models.length > 0" class="card-models">
          <span class="models-count">{{ provider.models.filter(m => m.enabled).length }}/{{ provider.models.length }} 模型</span>
        </div>

        <div class="card-actions">
          <button
            class="card-btn primary"
            @click="openConfig(provider)"
          >
            {{ provider.apiKey ? "配置" : "配置" }}
          </button>
          <label class="toggle-label" @click.stop>
            <input
              type="checkbox"
              :checked="provider.enabled && !!provider.apiKey"
              @change="ai.updateProvider(provider.id, { enabled: !provider.enabled })"
            />
            <span class="toggle-track" />
          </label>
        </div>
      </div>

      <!-- Add custom provider card -->
      <div
        class="provider-card add-card"
        :style="{
          background: ui.currentTheme.glass.card,
          border: `1px dashed ${ui.currentTheme.colors.borderGlass}`,
          backdropFilter: ui.currentTheme.glass.blur,
        }"
        @click="addCustom"
      >
        <div class="add-inner">
          <span class="add-icon">+</span>
          <span>自定义服务商</span>
        </div>
      </div>
    </div>

    <!-- Config Modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="showConfig && editingProvider" class="modal-overlay" @click.self="closeConfig">
          <div
            class="config-modal"
            :style="{
              background: ui.currentTheme.glass.modal,
              backdropFilter: ui.currentTheme.glass.blurHeavy,
              border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
              color: ui.currentTheme.colors.text,
              fontFamily: ui.currentTheme.fonts.ui,
            }"
          >
            <div class="modal-header">
              <h2>
                {{ editingProvider.icon }}
                <span v-if="isCustomProvider(editingProvider)">
                  <input
                    v-model="form.name"
                    class="name-input"
                    :style="{ color: ui.currentTheme.colors.text }"
                  />
                </span>
                <span v-else>{{ editingProvider.name }}</span>
                配置
              </h2>
              <button class="modal-close" @click="closeConfig">✕</button>
            </div>

            <div class="modal-body">
              <!-- Connection settings -->
              <section class="config-section">
                <h3>🔌 连接设置</h3>
                <div class="form-group">
                  <label>Base URL</label>
                  <input
                    type="text"
                    v-model="form.baseUrl"
                    placeholder="https://api.example.com/v1"
                    :style="{ color: ui.currentTheme.colors.text, background: ui.currentTheme.colors.surface }"
                  />
                  <div v-if="editingProvider?.id === 'custom' || editingProvider?.id.startsWith('custom-')" class="form-hint">
                    支持任何 OpenAI 兼容接口，例如：
                    <code>http://localhost:11434/v1</code> (Ollama)，
                    <code>https://api.openai.com/v1</code> 等
                  </div>
                </div>
                <div class="form-group">
                  <label>API Key</label>
                  <div class="api-key-row">
                    <input
                      :type="showApiKey ? 'text' : 'password'"
                      v-model="form.apiKey"
                      placeholder="sk-..."
                      :style="{ color: ui.currentTheme.colors.text, background: ui.currentTheme.colors.surface }"
                    />
                    <button class="icon-btn" @click="showApiKey = !showApiKey" :title="showApiKey ? '隐藏' : '显示'">
                      {{ showApiKey ? "🙈" : "👁" }}
                    </button>
                  </div>
                  <div v-if="editingProvider?.id === 'custom' || editingProvider?.id.startsWith('custom-')" class="form-hint">
                    本地模型（如 Ollama）可留空
                  </div>
                </div>
              </section>

              <!-- Default params -->
              <section class="config-section">
                <h3>⚙️ 默认参数</h3>
                <div class="form-group">
                  <label>温度 (Temperature)</label>
                  <div class="slider-row">
                    <input
                      type="range"
                      min="0"
                      max="2"
                      step="0.05"
                      v-model.number="form.temperature"
                      class="slider"
                    />
                    <span class="slider-value">{{ form.temperature.toFixed(2) }}</span>
                  </div>
                </div>
                <div class="form-group">
                  <label>最大输出 (Max Tokens)</label>
                  <input
                    v-model.number="form.maxTokens"
                    type="number"
                    min="256"
                    max="128000"
                    step="256"
                    :style="{ color: ui.currentTheme.colors.text, background: ui.currentTheme.colors.surface }"
                  />
                </div>
                <div class="form-group">
                  <label>系统提示词</label>
                  <select v-model="form.systemPromptId" :style="{ color: ui.currentTheme.colors.text }">
                    <option value="">默认</option>
                    <option v-for="sp in systemPrompts" :key="sp.id" :value="sp.id">
                      {{ sp.name }}
                    </option>
                  </select>
                  <span v-if="systemPrompts.length === 0" class="form-hint">暂无系统提示词，请先在设置 → 提示词管理中添加</span>
                </div>
              </section>

              <!-- Test & Models -->
              <section class="config-section">
                <h3>📋 模型列表</h3>
                <div class="test-row">
                  <button class="card-btn primary" :disabled="testingId === editingProvider.id" @click="testConnection">
                    {{ testingId === editingProvider.id ? "测试中..." : "🔌 测试连接" }}
                  </button>
                  <button class="card-btn secondary" @click="resetProvider">🔄 重置</button>
                </div>

                <div v-if="testResult" class="test-result" :class="{ success: testResult.success, error: !testResult.success }">
                  {{ testResult.success ? "✅ 连接成功" : "❌ " + testResult.error }}
                </div>

                <div v-if="editingProvider.models.length > 0" class="model-list">
                  <div class="model-list-header">
                    <span class="model-count">{{ editingProvider.models.filter(m => m.enabled).length }}/{{ editingProvider.models.length }} 已选</span>
                    <div class="batch-actions">
                      <button class="batch-btn" @click="selectAllModels">✅ 全选</button>
                      <button class="batch-btn" @click="deselectAllModels">⬜ 全不选</button>
                    </div>
                  </div>
                  <div
                    v-for="model in editingProvider.models"
                    :key="model.id"
                    class="model-item"
                    :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }"
                  >
                    <label class="model-toggle">
                      <input
                        type="checkbox"
                        :checked="model.enabled"
                        @change="toggleModel(editingProvider.id, model.id)"
                      />
                      <span class="model-name">{{ model.name || model.id }}</span>
                    </label>
                    <span class="model-context">{{ (model.contextWindow / 1000).toFixed(0) }}K tokens</span>
                  </div>
                </div>

                <div v-else class="empty-models">
                  <p>尚未获取模型列表。填写 Base URL 后点击"测试连接"自动获取。本地模型（如 Ollama）无需 API Key。</p>
                </div>
              </section>
            </div>

            <div class="modal-footer">
              <button class="card-btn secondary" @click="closeConfig">取消</button>
              <button class="card-btn primary" @click="saveConfig" :disabled="savingId === editingProvider.id">
                {{ savingId === editingProvider.id ? "保存中..." : "💾 保存" }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <ConfirmDialog
      :visible="deleteTargetId !== null"
      title="删除自定义服务商"
      message="确定要删除此自定义服务商吗？此操作不可撤销。"
      confirmText="确认删除"
      cancelText="取消"
      :danger="true"
      @confirm="doDeleteProvider"
      @cancel="deleteTargetId = null"
    />
  </div>
</template>

<style scoped>
.model-manager {
  padding: 24px;
  overflow: auto;
  height: 100%;
}

.page-header {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 24px;
}

.page-header h1 {
  margin: 0;
  font-size: 24px;
}

.header-count {
  font-size: 13px;
  opacity: 0.5;
}

.providers-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 14px;
}

.provider-card {
  padding: 14px;
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: all 0.2s ease;
}

.provider-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
}

.provider-card.configured {
  border-color: color-mix(in srgb, var(--success, #4a9b7f) 35%, transparent) !important;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-icon {
  font-size: 22px;
}

.card-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.card-name {
  font-size: var(--font-size-ui, 14px);
  font-weight: 600;
}

.card-delete-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  opacity: 0;
  transition: opacity 0.2s;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.provider-card:hover .card-delete-btn {
  opacity: 0.4;
}

.card-delete-btn:hover {
  opacity: 1 !important;
  background: color-mix(in srgb, var(--error, #c4533a) 15%, transparent);
}

.card-status {
  font-size: 11px;
  opacity: 0.4;
  padding: 1px 6px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  align-self: flex-start;
}

.card-status.active {
  opacity: 1;
  background: color-mix(in srgb, var(--success, #4a9b7f) 15%, transparent);
  color: var(--success, #4a9b7f);
}

.card-models {
  font-size: 11px;
  opacity: 0.5;
}

.card-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
}

.card-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid var(--border-glass, rgba(255, 255, 255, 0.08));
  cursor: pointer;
  font-size: 12px;
  transition: all 0.2s;
  font-family: inherit;
}

.card-btn.primary {
  background: color-mix(in srgb, var(--primary, #c4533a) 15%, transparent);
  border-color: color-mix(in srgb, var(--primary, #c4533a) 25%, transparent);
  color: inherit;
  flex: 1;
}

.card-btn.primary:hover {
  background: color-mix(in srgb, var(--primary, #c4533a) 25%, transparent);
}

.card-btn.primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.card-btn.secondary {
  background: var(--surface, rgba(255, 255, 255, 0.04));
  color: inherit;
}

.card-btn.secondary:hover {
  background: var(--surface-glass, rgba(255, 255, 255, 0.1));
}

/* Toggle switch */
.toggle-label {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.toggle-label input {
  display: none;
}

.toggle-track {
  width: 32px;
  height: 18px;
  border-radius: 10px;
  background: var(--border, rgba(255, 255, 255, 0.1));
  position: relative;
  transition: background 0.2s;
  flex-shrink: 0;
}

.toggle-track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--text-muted, rgba(255, 255, 255, 0.5));
  transition: all 0.2s;
}

.toggle-label input:checked + .toggle-track {
  background: color-mix(in srgb, var(--success, #4a9b7f) 60%, transparent);
}

.toggle-label input:checked + .toggle-track::after {
  left: 16px;
  background: var(--success, #4a9b7f);
}

/* Add card */
.add-card {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  min-height: 90px;
}

.add-card:hover {
  border-color: rgba(196, 92, 72, 0.4) !important;
}

.add-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  opacity: 0.5;
  font-size: 13px;
  transition: opacity 0.2s;
}

.add-card:hover .add-inner {
  opacity: 0.9;
}

.add-icon {
  font-size: 28px;
  font-weight: 200;
}

/* Config Modal */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--shadow, #000) 45%, transparent);
}

.config-modal {
  width: 520px;
  max-height: 85vh;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px 0;
}

.modal-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 6px;
}

.name-input {
  background: transparent;
  border: none;
  border-bottom: 1px dashed var(--border-glass, rgba(255, 255, 255, 0.15));
  outline: none;
  font-size: 18px;
  font-weight: 600;
  font-family: inherit;
  color: inherit;
  min-width: 100px;
  max-width: 200px;
}

.name-input:focus {
  border-bottom-color: var(--primary, rgba(196, 92, 72, 0.4));
}

.modal-close {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: none;
  background: var(--surface, rgba(255, 255, 255, 0.04));
  color: inherit;
  cursor: pointer;
  font-size: var(--font-size-ui, 14px);
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-close:hover {
  background: var(--surface-glass, rgba(255, 255, 255, 0.1));
}

.modal-body {
  flex: 1;
  overflow: auto;
  padding: 16px 24px 0;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 24px;
}

.config-section {
  margin-bottom: 20px;
}

.config-section h3 {
  margin: 0 0 12px;
  font-size: var(--font-size-ui, 14px);
  font-weight: 600;
  opacity: 0.8;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 10px;
}

.form-group label {
  font-size: 12px;
  opacity: 0.6;
}

.form-group input[type="text"],
.form-group input[type="password"],
.form-group input[type="number"],
.form-group select {
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--border-glass, rgba(255, 255, 255, 0.1));
  background: var(--surface, rgba(0, 0, 0, 0.25));
  color: inherit;
  outline: none;
  font-size: 13px;
  font-family: inherit;
  width: 100%;
  box-sizing: border-box;
}

.form-group input:focus,
.form-group select:focus {
  border-color: var(--primary, rgba(196, 92, 72, 0.4));
}

.form-group select {
  cursor: pointer;
}

.form-group select option {
  background: var(--surface, #1a1a1e);
  color: inherit;
}

.form-hint {
  font-size: 11px;
  opacity: 0.5;
  margin-top: 3px;
  line-height: 1.5;
}
.form-hint code {
  background: var(--surface, rgba(255, 255, 255, 0.06));
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 11px;
  font-family: var(--font-mono, monospace);
}

.api-key-row {
  display: flex;
  gap: 6px;
}

.api-key-row input {
  flex: 1;
}

.icon-btn {
  width: 32px;
  height: 32px;
  border-radius: 7px;
  border: 1px solid var(--border-glass, rgba(255, 255, 255, 0.08));
  background: var(--surface, rgba(255, 255, 255, 0.04));
  color: inherit;
  cursor: pointer;
  font-size: var(--font-size-ui, 14px);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.icon-btn:hover {
  background: var(--surface-glass, rgba(255, 255, 255, 0.1));
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  margin-top: 4px;
}

.toggle-row input {
  display: none;
}

.toggle-label-text {
  font-size: 13px;
}

.slider-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.slider {
  flex: 1;
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 2px;
  background: var(--border, rgba(255, 255, 255, 0.1));
  outline: none;
}

.slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--primary, rgba(196, 92, 72, 0.7));
  cursor: pointer;
}

.slider-value {
  font-size: 12px;
  min-width: 32px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}

.test-row {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.test-result {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  margin-bottom: 12px;
}

.test-result.success {
  background: color-mix(in srgb, var(--success, #4a9b7f) 12%, transparent);
}

.test-result.error {
  background: color-mix(in srgb, var(--error, #c4533a) 12%, transparent);
}

.model-list {
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border, rgba(255, 255, 255, 0.06));
}

.model-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11px;
  opacity: 0.6;
  border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.06));
}

.batch-actions {
  display: flex;
  gap: 4px;
}

.batch-btn {
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--border-glass, rgba(255, 255, 255, 0.08));
  background: var(--surface, rgba(255, 255, 255, 0.04));
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  transition: all 0.2s;
}

.batch-btn:hover {
  background: var(--surface-glass, rgba(255, 255, 255, 0.1));
}

.model-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 13px;
}

.model-item:last-child {
  border-bottom: none !important;
}

.model-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.model-toggle input[type="checkbox"] {
  accent-color: var(--success, #4a9b7f);
}

.model-name {
  font-weight: 500;
}

.model-context {
  font-size: 11px;
  opacity: 0.5;
}

.empty-models {
  padding: 16px;
  text-align: center;
  font-size: 13px;
  opacity: 0.5;
  border: 1px dashed var(--border, rgba(255, 255, 255, 0.08));
  border-radius: 8px;
}

.empty-models p {
  margin: 0;
}

/* Modal transition */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-active .config-modal,
.modal-leave-active .config-modal {
  transition: transform 0.2s ease;
}

.modal-enter-from .config-modal {
  transform: scale(0.95);
}

.modal-leave-to .config-modal {
  transform: scale(0.95);
}
</style>
