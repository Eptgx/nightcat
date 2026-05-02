<script setup lang="ts">
import { ref, watch, onMounted } from "vue";
import { useUIStore } from "../stores/ui";
import { useProjectStore } from "../stores/project";
import { useEditorStore } from "../stores/editor";
import { useRouter } from "vue-router";
import {
  hasRecoveryData,
  getRecoverySnapshot,
  clearRecoverySnapshot,
} from "../engine/recovery";

const ui = useUIStore();
const project = useProjectStore();
const editor = useEditorStore();
const router = useRouter();

const showRecoveryBanner = ref(false);
const recoveryInfo = ref("");

// 内联编辑状态
const editingTitleId = ref<string | null>(null);
const editingTitleValue = ref("");
const editingTargetId = ref<string | null>(null);
const editingTargetValue = ref(0);

function startEditTitle(book: any) {
  editingTitleId.value = book.id;
  editingTitleValue.value = book.title;
}

function confirmEditTitle() {
  if (editingTitleId.value && editingTitleValue.value.trim()) {
    project.updateProjectById(editingTitleId.value, {
      title: editingTitleValue.value.trim(),
    });
  }
  editingTitleId.value = null;
}

function cancelEditTitle() {
  editingTitleId.value = null;
}

function startEditTarget(book: any) {
  editingTargetId.value = book.id;
  editingTargetValue.value = book.wordCountTarget;
}

function confirmEditTarget() {
  if (editingTargetId.value && editingTargetValue.value > 0) {
    project.updateProjectById(editingTargetId.value, {
      wordCountTarget: editingTargetValue.value,
    });
  }
  editingTargetId.value = null;
}

function cancelEditTarget() {
  editingTargetId.value = null;
}

onMounted(() => {
  // 首次加载时将编辑器实际字数同步到当前项目
  syncWordCount();
  if (hasRecoveryData()) {
    const snap = getRecoverySnapshot();
    if (snap) {
      showRecoveryBanner.value = true;
      recoveryInfo.value = `章节「${snap.chapterTitle || `第${snap.chapterNumber}章`}」(${snap.wordCount} 字) — ${snap.savedAt}`;
    }
  }
});

function restoreFromRecovery() {
  const snap = getRecoverySnapshot();
  if (!snap) return;

  // 查找或创建对应章节
  const chapter = editor.chapters.find((c) => c.id === snap.chapterId);
  if (chapter) {
    editor.setCurrentChapter(snap.chapterId);
    // editor.updateContent will be called by the editor when it loads
  } else {
    // 章节已被删除，在第一章创建内容
    const firstCh = editor.chapters[0];
    if (firstCh) {
      editor.setCurrentChapter(firstCh.id);
    }
  }

  // 直接写入编辑器内容 (store 内部通过 updateContent 会走 Pinia)
  const target = editor.chapters.find((c) => c.id === snap.chapterId) || editor.chapters[0];
  if (target) {
    editor.editorContent = snap.content;
    editor.updateContent(snap.content);
  }

  clearRecoverySnapshot();
  showRecoveryBanner.value = false;
  router.push("/editor");
}

function dismissRecovery() {
  clearRecoverySnapshot();
  showRecoveryBanner.value = false;
}

/** 从编辑器实时总字数同步到当前项目的 currentWordCount */
function syncWordCount() {
  project.updateProject({ currentWordCount: editor.allChaptersWordCount });
}
watch(() => editor.allChaptersWordCount, syncWordCount);

function formatNumber(n: number): string {
  return n.toLocaleString("zh-CN");
}

function progressPercent(book: any): number {
  return Math.min(100, Math.round((book.currentWordCount / book.wordCountTarget) * 100));
}

function switchBook(id: string) {
  project.switchProject(id);
}

function deleteBook(id: string) {
  if (confirm("确定要删除这本书吗？此操作不可撤销。")) {
    project.deleteProject(id);
  }
}
</script>

<template>
  <div class="dashboard" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <!-- 崩溃恢复提示 -->
    <div v-if="showRecoveryBanner" class="recovery-banner" :style="{
      background: ui.currentTheme.colors.warning + '18',
      border: '1px solid ' + ui.currentTheme.colors.warning + '40',
    }">
      <div class="recovery-icon">⚠️</div>
      <div class="recovery-body">
        <div class="recovery-title">检测到未保存的编辑内容</div>
        <div class="recovery-info">{{ recoveryInfo }}</div>
      </div>
      <div class="recovery-actions">
        <button class="recovery-btn recovery-btn-restore" @click="restoreFromRecovery">
          🔄 恢复并前往编辑
        </button>
        <button class="recovery-btn recovery-btn-dismiss" @click="dismissRecovery">
          忽略
        </button>
      </div>
    </div>
    <h1>📊 项目总览</h1>

    <h2 class="section-title">📚 我的书籍</h2>
    <div class="books-grid">
      <div
        v-for="book in project.projects"
        :key="book.id"
        class="book-card glass-card"
        :class="{ active: book.id === project.currentProjectId }"
        :style="{
          background: ui.currentTheme.glass.card,
          border: `1px solid ${book.id === project.currentProjectId ? ui.currentTheme.colors.primary + '40' : ui.currentTheme.colors.borderGlass}`,
          backdropFilter: ui.currentTheme.glass.blur,
        }"
        @click="switchBook(book.id)"
      >
        <div class="book-header">
          <div v-if="editingTitleId === book.id" class="book-title-edit" @click.stop>
            <input
              v-model="editingTitleValue"
              class="inline-input"
              :style="{ color: ui.currentTheme.colors.text }"
              @keyup.enter="confirmEditTitle()"
              @keyup.esc="cancelEditTitle()"
              @blur="confirmEditTitle()"
              autofocus
            />
          </div>
          <h3 v-else class="book-title clickable" @click.stop="startEditTitle(book)">
            {{ book.title }}
          </h3>
          <button
            v-if="project.projects.length > 1"
            class="delete-btn"
            @click.stop="deleteBook(book.id)"
            title="删除"
          >
            🗑️
          </button>
        </div>
        <p v-if="book.subtitle" class="book-subtitle">{{ book.subtitle }}</p>
        <div class="book-stats">
          <span>
            {{ formatNumber(book.currentWordCount) }} /
            <span v-if="editingTargetId === book.id" class="target-edit" @click.stop>
              <input
                v-model.number="editingTargetValue"
                type="number"
                class="inline-input inline-input-number"
                :style="{ color: ui.currentTheme.colors.text }"
                @keyup.enter="confirmEditTarget()"
                @keyup.esc="cancelEditTarget()"
                @blur="confirmEditTarget()"
                autofocus
              />
            </span>
            <span v-else class="clickable clickable-target" @click.stop="startEditTarget(book)">
              {{ formatNumber(book.wordCountTarget) }}
            </span>
            字
          </span>
          <span class="book-chapter">第 {{ book.currentVolume }} 卷 · 第 {{ book.currentChapter }} 章</span>
        </div>
        <div class="progress-bar">
          <div
            class="progress-fill"
            :style="{ width: progressPercent(book) + '%', background: ui.currentTheme.colors.primary }"
          />
        </div>
        <div class="progress-label">{{ progressPercent(book) }}%</div>
      </div>

      <div
        class="book-card new-book-card"
        :style="{
          background: ui.currentTheme.glass.card,
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          backdropFilter: ui.currentTheme.glass.blur,
        }"
        @click="router.push('/editor')"
      >
        <div class="new-book-inner">
          <span class="new-book-icon">+</span>
          <span>开始写作</span>
        </div>
      </div>
    </div>

    <h2 class="section-title">📈 数据统计</h2>
    <div class="stats-grid">
      <div class="stat-card glass-card" :style="{
        background: ui.currentTheme.glass.card,
        border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        backdropFilter: ui.currentTheme.glass.blur,
      }">
        <div class="stat-value">{{ formatNumber(project.project.currentWordCount) }}</div>
        <div class="stat-label">当前字数</div>
      </div>
      <div class="stat-card glass-card" :style="{
        background: ui.currentTheme.glass.card,
        border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        backdropFilter: ui.currentTheme.glass.blur,
      }">
        <div class="stat-value">{{ project.projects.length }}</div>
        <div class="stat-label">书籍数量</div>
      </div>
      <div class="stat-card glass-card" :style="{
        background: ui.currentTheme.glass.card,
        border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        backdropFilter: ui.currentTheme.glass.blur,
      }">
        <div class="stat-value">{{ formatNumber(project.project.wordCountTarget) }}</div>
        <div class="stat-label">目标字数</div>
      </div>
      <div class="stat-card glass-card" :style="{
        background: ui.currentTheme.glass.card,
        border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
        backdropFilter: ui.currentTheme.glass.blur,
      }">
        <div class="stat-value">{{ progressPercent(project.project) }}%</div>
        <div class="stat-label">完成进度</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dashboard {
  padding: 24px;
  overflow: auto;
}
.dashboard h1 {
  margin: 0 0 20px;
  font-size: 24px;
}
.section-title {
  font-size: 15px;
  font-weight: 600;
  margin: 24px 0 12px;
  opacity: 0.8;
}
.books-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}
.book-card {
  padding: 16px;
  border-radius: 16px;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.book-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(0,0,0,0.15);
}
.book-card.active {
  box-shadow: 0 0 0 2px rgba(196,92,72,0.3);
}
.book-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.book-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.book-title.clickable {
  cursor: text;
  transition: opacity 0.15s;
}
.book-title.clickable:hover {
  opacity: 0.7;
}
.book-title-edit {
  flex: 1;
  min-width: 0;
}
.inline-input {
  width: 100%;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.06);
  outline: none;
  font-size: 16px;
  font-weight: 600;
  font-family: inherit;
}
.inline-input-number {
  width: 100px;
  font-size: 12px;
  font-weight: 400;
  text-align: right;
}
.clickable {
  cursor: text;
  transition: opacity 0.15s;
}
.clickable:hover {
  opacity: 0.6;
}
.clickable-target {
  border-bottom: 1px dashed rgba(255, 255, 255, 0.15);
}
.target-edit {
  display: inline-flex;
}
.delete-btn {
  width: 24px; height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  opacity: 0.4;
  display: flex;
  align-items: center;
  justify-content: center;
}
.delete-btn:hover { opacity: 1; background: rgba(196,92,72,0.15); }
.book-subtitle {
  margin: 0;
  font-size: 12px;
  opacity: 0.6;
}
.book-stats {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  opacity: 0.7;
}
.progress-bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(255,255,255,0.08);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.3s ease;
}
.progress-label {
  font-size: 11px;
  opacity: 0.5;
  text-align: right;
}
.new-book-card {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 140px;
}
.new-book-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  opacity: 0.5;
  transition: opacity 0.2s;
}
.new-book-card:hover .new-book-inner { opacity: 0.9; }
.new-book-icon {
  font-size: 32px;
  font-weight: 200;
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 16px;
}
.stat-card {
  padding: 20px;
  border-radius: 16px;
  text-align: center;
}
.stat-value {
  font-size: 24px;
  font-weight: 700;
  margin-bottom: 4px;
}
.stat-label {
  font-size: 12px;
  opacity: 0.6;
}

/* 崩溃恢复横幅 */
.recovery-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 12px;
  margin-bottom: 20px;
  backdrop-filter: blur(8px);
}
.recovery-icon {
  font-size: 20px;
  flex-shrink: 0;
}
.recovery-body {
  flex: 1;
  min-width: 0;
}
.recovery-title {
  font-size: 14px;
  font-weight: 600;
}
.recovery-info {
  font-size: 12px;
  opacity: 0.7;
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.recovery-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.recovery-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.15s;
}
.recovery-btn-restore {
  background: rgba(196,92,72,0.2);
  color: inherit;
}
.recovery-btn-restore:hover {
  background: rgba(196,92,72,0.35);
}
.recovery-btn-dismiss {
  background: rgba(255,255,255,0.06);
  color: inherit;
}
.recovery-btn-dismiss:hover {
  background: rgba(255,255,255,0.12);
}
</style>
