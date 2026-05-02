<script setup lang="ts">
import { computed, ref } from "vue";
import { useEditorStore } from "../../stores/editor";
import { useUIStore } from "../../stores/ui";
import type { ChapterVersion } from "../../stores/editor";
import ConfirmDialog from "../common/ConfirmDialog.vue";

const editor = useEditorStore();
const ui = useUIStore();

const versions = computed(() =>
  editor.getVersionsByChapter(editor.currentChapterId)
);

const showRollbackConfirm = ref(false);
const showDeleteConfirm = ref(false);
const selectedVersion = ref<ChapterVersion | null>(null);

function confirmRollback(version: ChapterVersion) {
  selectedVersion.value = version;
  showRollbackConfirm.value = true;
}

function handleRollbackWithBackup() {
  if (selectedVersion.value) {
    editor.rollbackToVersion(selectedVersion.value.id, true);
  }
  showRollbackConfirm.value = false;
  selectedVersion.value = null;
}

function handleRollbackWithoutBackup() {
  if (selectedVersion.value) {
    editor.rollbackToVersion(selectedVersion.value.id, false);
  }
  showRollbackConfirm.value = false;
  selectedVersion.value = null;
}

function handleSaveVersion() {
  const nextV = editor.getNextVNumber(editor.currentChapterId);
  editor.saveVersion(editor.currentChapterId, `V${nextV}`);
}

function handleDelete(versionId: string) {
  const v = versions.value.find((v: ChapterVersion) => v.id === versionId);
  if (v) {
    selectedVersion.value = v;
    showDeleteConfirm.value = true;
  }
}

function doDelete() {
  if (selectedVersion.value) {
    editor.deleteVersion(selectedVersion.value.id);
  }
  showDeleteConfirm.value = false;
  selectedVersion.value = null;
}

function cancelDialog() {
  showRollbackConfirm.value = false;
  showDeleteConfirm.value = false;
  selectedVersion.value = null;
}

function formatTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}

function getPreview(text: string): string {
  const plain = text.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
  return plain.replace(/\s+/g, " ").slice(0, 50) || "(空内容)";
}
</script>

<template>
  <aside
    class="version-panel"
    :class="{ open: editor.showHistory }"
    :style="{
      background: ui.currentTheme.glass.panel,
      backdropFilter: ui.currentTheme.glass.blur,
      borderLeft: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      color: ui.currentTheme.colors.text,
      fontFamily: ui.currentTheme.fonts.ui,
    }"
  >
    <div
      class="vp-header"
      :style="{ borderBottom: `1px solid ${ui.currentTheme.colors.border}` }"
    >
      <span class="vp-title">📋 版本历史</span>
      <button class="vp-close" @click="editor.toggleHistory()">✕</button>
    </div>

    <div class="vp-body">
      <div v-if="versions.length === 0" class="vp-empty">
        暂无版本记录
      </div>

      <div v-else class="vp-list">
        <div
          v-for="(version, idx) in versions"
          :key="version.id"
          class="vp-card"
          :style="{
            background: ui.currentTheme.glass.card,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          }"
        >
          <div class="vp-card-header">
            <span class="vp-card-label">{{ version.label }}</span>
            <span v-if="idx === 0" class="vp-card-current">当前</span>
          </div>
          <div class="vp-card-meta">
            <span>{{ formatTime(version.createdAt) }}</span>
            <span class="vp-card-divider">|</span>
            <span>{{ version.wordCount }} 字</span>
          </div>
          <p class="vp-card-preview">{{ getPreview(version.content) }}</p>
          <div class="vp-card-actions">
            <button
              class="vp-btn rollback"
              @click="confirmRollback(version)"
            >↺ 回滚</button>
            <button
              class="vp-btn delete"
              @click="handleDelete(version.id)"
            >🗑️ 删除</button>
          </div>
        </div>
      </div>

      <button class="vp-save-btn" @click="handleSaveVersion">
        + 保存版本
      </button>
    </div>

  </aside>

  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showRollbackConfirm" class="rollback-overlay" @click.self="cancelDialog">
        <div
          class="rollback-modal"
          :style="{
            background: ui.currentTheme.glass.modal,
            backdropFilter: ui.currentTheme.glass.blurHeavy,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
          }"
        >
          <h3>回滚版本</h3>
          <p class="rollback-message">
            确定回滚到 <strong>{{ selectedVersion ? formatTime(selectedVersion.createdAt) : '' }}</strong> 的版本？
          </p>
          <div class="rollback-actions">
            <button class="modal-btn secondary" @click="cancelDialog">取消</button>
            <button class="modal-btn backup" @click="handleRollbackWithBackup">确认备份回滚</button>
            <button class="modal-btn danger" @click="handleRollbackWithoutBackup">不备份回滚</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <ConfirmDialog
    :visible="showDeleteConfirm"
    title="删除版本"
    message="确定删除此版本？此操作不可撤销。"
    confirmText="确认删除"
    cancelText="取消"
    :danger="true"
    @confirm="doDelete"
    @cancel="cancelDialog"
  />
</template>

<style scoped>
.version-panel {
  width: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  transition: width 0.25s ease;
}

.version-panel.open {
  width: 260px;
}

.vp-header {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  flex-shrink: 0;
}

.vp-title {
  font-size: var(--font-size-ui, 14px);
  font-weight: 600;
}

.vp-close {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.5;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}

.vp-close:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.08);
}

.vp-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  min-height: 0;
}

.vp-empty {
  font-size: 12px;
  opacity: 0.4;
  text-align: center;
  padding: 24px 0;
}

.vp-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vp-card {
  border-radius: 10px;
  padding: 10px 12px;
  transition: all 0.15s;
}

.vp-card:hover {
  border-color: rgba(196, 92, 72, 0.2) !important;
}

.vp-card-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.vp-card-label {
  font-size: 12px;
  font-weight: 600;
}

.vp-card-current {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(196, 92, 72, 0.15);
  color: rgba(196, 92, 72, 0.9);
  font-weight: 600;
}

.vp-card-meta {
  font-size: 10px;
  opacity: 0.45;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.vp-card-divider {
  opacity: 0.3;
}

.vp-card-preview {
  font-size: 11px;
  opacity: 0.6;
  line-height: 1.4;
  margin: 0 0 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vp-card-actions {
  display: flex;
  gap: 6px;
}

.vp-btn {
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 10px;
  font-family: inherit;
  transition: all 0.15s;
}

.vp-btn.rollback:hover {
  background: rgba(74, 155, 127, 0.12);
  border-color: rgba(74, 155, 127, 0.25);
}

.vp-btn.delete:hover {
  background: rgba(196, 92, 72, 0.12);
  border-color: rgba(196, 92, 72, 0.2);
}

.vp-save-btn {
  width: 100%;
  margin-top: 8px;
  padding: 7px;
  border-radius: 8px;
  border: 1px dashed rgba(255, 255, 255, 0.15);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  transition: all 0.15s;
}

.vp-save-btn:hover {
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(196, 92, 72, 0.3);
}

/* Rollback three-button modal */
.rollback-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}

.rollback-modal {
  width: 400px;
  padding: 24px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rollback-modal h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.rollback-message {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  opacity: 0.8;
}

.rollback-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

.rollback-actions .modal-btn {
  padding: 8px 16px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.2s;
  white-space: nowrap;
}

.rollback-actions .modal-btn.secondary {
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
}

.rollback-actions .modal-btn.secondary:hover {
  background: rgba(255, 255, 255, 0.1);
}

.rollback-actions .modal-btn.backup {
  background: rgba(74, 155, 127, 0.2);
  color: inherit;
}

.rollback-actions .modal-btn.backup:hover {
  background: rgba(74, 155, 127, 0.35);
}

.rollback-actions .modal-btn.danger {
  background: rgba(196, 92, 72, 0.2);
  color: inherit;
}

.rollback-actions .modal-btn.danger:hover {
  background: rgba(196, 92, 72, 0.4);
}
</style>
