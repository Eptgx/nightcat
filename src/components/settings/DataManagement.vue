<script setup lang="ts">
import { ref } from "vue";
import { useUIStore } from "../../stores/ui";
import { useDataManager } from "../../stores/dataManager";

const ui = useUIStore();
const dm = useDataManager();

function reloadApp() {
  window.location.reload();
}

const exportLoading = ref(false);
const importLoading = ref(false);
const statusMsg = ref("");
const statusType = ref<"success" | "error" | "">("");

function showStatus(msg: string, type: "success" | "error") {
  statusMsg.value = msg;
  statusType.value = type;
  setTimeout(() => { statusMsg.value = ""; statusType.value = ""; }, 6000);
}

async function handleExport() {
  exportLoading.value = true;
  try {
    const result = await dm.exportToFile();
    showStatus(result.message, result.success ? "success" : "error");
  } catch (e) {
    showStatus(`导出失败: ${String(e)}`, "error");
  } finally {
    exportLoading.value = false;
  }
}

async function handleImport() {
  importLoading.value = true;
  try {
    const result = await dm.importFromFile();
    showStatus(result.message, result.success ? "success" : "error");
    if (result.success) {
      // 导入成功后延迟刷新页面，使 store 从新写入的 localStorage 重新初始化
      setTimeout(() => window.location.reload(), 1500);
    }
  } catch (e) {
    showStatus(`导入失败: ${String(e)}`, "error");
  } finally {
    importLoading.value = false;
  }
}
</script>

<template>
  <div class="settings-panel">
    <div class="panel-header">
      <h2>💾 数据管理</h2>
      <p class="panel-desc">管理数据存储路径，备份与恢复全部数据</p>
    </div>

    <!-- 项目数据存储位置 -->
    <div class="settings-card">
      <div class="card-title">项目数据位置</div>
      <div class="path-row">
        <button class="action-btn secondary" @click="dm.selectProjectDataPath()">
          📁 选择文件夹
        </button>

        <!-- 有待确认的路径 -->
        <template v-if="dm.pendingProjectDataPath">
          <span class="path-value pending">{{ dm.pendingProjectDataPath }}</span>
          <span class="pending-badge">待保存</span>
          <button class="action-btn primary" @click="dm.confirmProjectDataPath()">
            ✓ 确认保存
          </button>
          <button class="action-btn secondary" @click="dm.cancelPendingPath()">
            取消
          </button>
        </template>

        <!-- 无待确认路径，显示已保存的路径 -->
        <template v-else>
          <span v-if="dm.projectDataPath" class="path-value">{{ dm.projectDataPath }}</span>
          <span v-else class="path-value default">使用默认位置</span>
          <button
            v-if="dm.projectDataPath"
            class="action-btn-sm"
            @click="dm.setProjectDataPath('')"
            title="恢复默认"
          >
            ✕
          </button>
        </template>
      </div>
      <p class="path-hint">
        当前：{{ dm.currentDataPath }}<br>
        选择文件夹后点击"确认保存"生效，数据将保存到新位置
      </p>
    </div>

    <!-- 导出 / 导入 -->
    <div class="settings-card">
      <div class="card-title">备份与恢复</div>
      <p class="card-desc">
        导出所有数据为 JSON 文件，或从 JSON 文件恢复全部数据（含项目、章节、AI 配置、记忆矩阵、校验设置等）
      </p>
      <div class="io-row">
        <button
          class="action-btn primary"
          :disabled="exportLoading"
          @click="handleExport"
        >
          {{ exportLoading ? '导出中…' : '📤 导出数据' }}
        </button>
        <button
          class="action-btn secondary"
          :disabled="importLoading"
          @click="handleImport"
        >
          {{ importLoading ? '导入中…' : '📥 导入数据' }}
        </button>
      </div>
    </div>

    <!-- 状态提示 -->
    <Transition name="fade">
      <div
        v-if="statusMsg"
        class="status-bar"
        :class="statusType"
        :style="{ color: ui.currentTheme.colors.text }"
      >
        {{ statusMsg }}
        <span v-if="statusType === 'success' && statusMsg.includes('请刷新')" class="refresh-tip">
          <button class="refresh-btn" @click="reloadApp">立即刷新</button>
        </span>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.card-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 8px;
}
.card-desc {
  font-size: 13px;
  opacity: 0.6;
  margin-bottom: 16px;
  line-height: 1.5;
}
.path-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.path-value {
  font-size: 12px;
  opacity: 0.6;
  word-break: break-all;
  flex: 1;
  min-width: 0;
}
.path-value.default {
  font-style: italic;
  opacity: 0.35;
}
.path-value.pending {
  color: var(--primary, #c45c48);
  font-weight: 500;
}
.pending-badge {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(196, 92, 72, 0.15);
  color: var(--primary, #c45c48);
  font-weight: 500;
}
.data-location-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
}
.location-icon {
  font-size: 16px;
  flex-shrink: 0;
}
.location-path {
  font-size: 13px;
  opacity: 0.6;
  word-break: break-all;
  line-height: 1.4;
}
.path-hint {
  font-size: 11px;
  opacity: 0.35;
  margin-top: 6px;
}
.io-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.action-btn {
  padding: 10px 20px;
  border-radius: 10px;
  border: none;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.15s;
}
.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.action-btn.primary {
  background: rgba(196, 92, 72, 0.85);
  color: #fff;
}
.action-btn.primary:hover:not(:disabled) {
  background: rgba(196, 92, 72, 1);
}
.action-btn.secondary {
  background: rgba(255,255,255,0.06);
  color: inherit;
  border: 1px solid rgba(255,255,255,0.1);
}
.action-btn.secondary:hover:not(:disabled) {
  background: rgba(255,255,255,0.1);
}
.action-btn-sm {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.1);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
}
.action-btn-sm:hover {
  background: rgba(255,255,255,0.06);
}
.status-bar {
  margin-top: 16px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.status-bar.success {
  background: rgba(76, 175, 80, 0.12);
  border: 1px solid rgba(76, 175, 80, 0.2);
}
.status-bar.error {
  background: rgba(244, 67, 54, 0.12);
  border: 1px solid rgba(244, 67, 54, 0.2);
}
.refresh-tip {
  margin-left: 8px;
}
.refresh-btn {
  padding: 2px 10px;
  border-radius: 4px;
  border: 1px solid rgba(76, 175, 80, 0.3);
  background: rgba(76, 175, 80, 0.1);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
}
.fade-enter-active, .fade-leave-active {
  transition: opacity 0.3s;
}
.fade-enter-from, .fade-leave-to {
  opacity: 0;
}
</style>
