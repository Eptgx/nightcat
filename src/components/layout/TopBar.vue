<script setup lang="ts">
import { ref } from "vue";
import { useUIStore } from "../../stores/ui";
import { useProjectStore } from "../../stores/project";

const ui = useUIStore();
const project = useProjectStore();

const showBookDropdown = ref(false);
const showNewBookForm = ref(false);
const newBookTitle = ref("");
const newBookTarget = ref(3000000);

function formatNumber(n: number): string {
  return n.toLocaleString("zh-CN");
}

function switchBook(id: string) {
  project.switchProject(id);
  showBookDropdown.value = false;
}

function openNewBook() {
  showBookDropdown.value = false;
  showNewBookForm.value = true;
  newBookTitle.value = "";
  newBookTarget.value = 3000000;
}

function confirmNewBook() {
  if (!newBookTitle.value.trim()) return;
  project.createProject({
    title: newBookTitle.value.trim(),
    wordCountTarget: newBookTarget.value,
  });
  showNewBookForm.value = false;
}

function closeDropdown(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (!target.closest(".book-dropdown-wrapper")) {
    showBookDropdown.value = false;
  }
}
</script>

<template>
  <header class="top-bar" :style="{
    background: ui.currentTheme.glass.panel,
    backdropFilter: ui.currentTheme.glass.blur,
    borderBottom: `1px solid ${ui.currentTheme.colors.borderGlass}`,
    color: ui.currentTheme.colors.text,
    fontFamily: ui.currentTheme.fonts.ui,
  }" @click="closeDropdown">
    <div class="top-bar-left">
      <div class="logo">
        <span class="logo-icon">🌙</span>
        <span class="logo-text">夜猫</span>
      </div>
      <div class="divider" />
      <div class="book-dropdown-wrapper">
        <div class="project-info" @click.stop="showBookDropdown = !showBookDropdown">
          <span class="project-title">{{ project.project.title }}</span>
          <span class="project-meta">
            {{ formatNumber(project.project.currentWordCount) }} / {{ formatNumber(project.project.wordCountTarget) }} 字
          </span>
          <span class="dropdown-arrow" :class="{ open: showBookDropdown }">▼</span>
        </div>
        <div v-show="showBookDropdown" class="book-dropdown" :style="{
          background: ui.currentTheme.glass.modal,
          backdropFilter: ui.currentTheme.glass.blurHeavy,
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          boxShadow: `0 8px 32px ${ui.currentTheme.colors.shadow}`,
        }" @click.stop>
          <div class="dropdown-header">我的书籍</div>
          <div class="dropdown-list">
            <div v-for="book in project.projects" :key="book.id" class="dropdown-item"
              :class="{ active: book.id === project.currentProjectId }" @click="switchBook(book.id)">
              <span class="item-title">{{ book.title }}</span>
              <span class="item-meta">{{ formatNumber(book.currentWordCount) }} 字</span>
            </div>
          </div>
          <div class="dropdown-footer">
            <button class="dropdown-new-btn" @click="openNewBook()">+ 新建书籍</button>
          </div>
        </div>
      </div>
    </div>
    <div class="top-bar-center">
      <div class="ai-status">
        <span class="status-dot" />
        <span>AI 就绪</span>
      </div>
    </div>
    <div class="top-bar-right">
      <button class="glass-btn" :class="{ active: !ui.aiPanelCollapsed }" @click="ui.toggleAIPanel()" title="AI 助手">
        🤖
      </button>
      <button class="glass-btn" @click="ui.toggleTheme()" title="切换主题">
        {{ ui.currentTheme.icon }}
      </button>
      <button class="glass-btn" :class="{ active: ui.settingsPanelOpen }" title="设置" @click="ui.openSettings()">
        ⚙️
      </button>
    </div>
  </header>

  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showNewBookForm" class="modal-overlay" @click.self="showNewBookForm = false">
        <div class="modal-content" :style="{
          background: ui.currentTheme.glass.modal,
          backdropFilter: ui.currentTheme.glass.blurHeavy,
          border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
          color: ui.currentTheme.colors.text,
          fontFamily: ui.currentTheme.fonts.ui,
        }">
          <h3>📖 新建书籍</h3>
          <div class="form-group">
            <label>书名</label>
            <input v-model="newBookTitle" placeholder="输入书名" :style="{ color: ui.currentTheme.colors.text }" @keyup.enter="confirmNewBook()" />
          </div>
          <div class="form-group">
            <label>目标字数</label>
            <input v-model.number="newBookTarget" type="number" placeholder="3000000" :style="{ color: ui.currentTheme.colors.text }" />
          </div>
          <div class="modal-actions">
            <button class="modal-btn secondary" @click="showNewBookForm = false">取消</button>
            <button class="modal-btn primary" @click="confirmNewBook()">创建</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.top-bar {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  position: relative;
  z-index: 100;
  flex-shrink: 0;
}
.top-bar-left, .top-bar-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.top-bar-center {
  display: flex;
  align-items: center;
}
.logo {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  font-size: 18px;
}
.logo-icon { font-size: 20px; }
.divider {
  width: 1px;
  height: 20px;
  opacity: 0.2;
  background: currentColor;
}
.book-dropdown-wrapper { position: relative; }
.project-info {
  display: flex;
  align-items: baseline;
  gap: 6px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 8px;
  transition: background 0.2s;
}
.project-info:hover { background: rgba(255,255,255,0.06); }
.project-title { font-size: 13px; font-weight: 500; }
.dropdown-arrow {
  font-size: 8px;
  opacity: 0.4;
  transition: transform 0.2s;
  line-height: 1;
}
.dropdown-arrow.open { transform: rotate(180deg); }
.project-meta { font-size: 11px; opacity: 0.45; }
.book-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 220px;
  border-radius: 12px;
  padding: 8px;
  z-index: 200;
}
.dropdown-header {
  font-size: 11px;
  opacity: 0.5;
  padding: 4px 8px 8px;
  border-bottom: 1px solid rgba(255,255,255,0.06);
  margin-bottom: 4px;
}
.dropdown-list { display: flex; flex-direction: column; gap: 2px; }
.dropdown-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
  font-size: 13px;
}
.dropdown-item:hover { background: rgba(255,255,255,0.06); }
.dropdown-item.active { background: rgba(196,92,72,0.15); }
.item-title { font-weight: 500; }
.item-meta { font-size: 11px; opacity: 0.5; }
.dropdown-footer {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid rgba(255,255,255,0.06);
}
.dropdown-new-btn {
  width: 100%;
  padding: 8px;
  border-radius: 8px;
  border: 1px dashed rgba(255,255,255,0.15);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}
.dropdown-new-btn:hover {
  background: rgba(255,255,255,0.06);
  border-color: rgba(196,92,72,0.4);
}
.ai-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 12px;
  background: rgba(74,155,127,0.15);
}
.status-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: #4a9b7f;
  animation: pulse 2s infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
.glass-btn {
  width: 32px; height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04);
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  transition: all 0.2s ease;
}
.glass-btn:hover { background: rgba(255,255,255,0.1); transform: translateY(-1px); }
.glass-btn.active { background: rgba(196,92,72,0.2); border-color: rgba(196,92,72,0.35); }
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,0.4);
}
.modal-content {
  width: 360px;
  padding: 24px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.modal-content h3 { margin: 0; font-size: 18px; }
.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.form-group label { font-size: 12px; opacity: 0.7; }
.form-group input {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.1);
  background: rgba(255,255,255,0.04);
  outline: none;
  font-size: var(--font-size-ui, 14px);
}
.form-group input:focus { border-color: rgba(196,92,72,0.4); }
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
.modal-btn {
  padding: 8px 16px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}
.modal-btn.secondary {
  background: rgba(255,255,255,0.06);
  color: inherit;
}
.modal-btn.secondary:hover { background: rgba(255,255,255,0.1); }
.modal-btn.primary {
  background: rgba(196,92,72,0.25);
  color: inherit;
}
.modal-btn.primary:hover { background: rgba(196,92,72,0.4); }
.modal-enter-active, .modal-leave-active { transition: opacity 0.2s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
</style>
