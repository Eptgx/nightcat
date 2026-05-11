<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from "vue";
import { useUIStore } from "../../stores/ui";
import { useEditorStore } from "../../stores/editor";
import { useAIWritingStore } from "../../stores/aiWriting";
import { useValidationStore } from "../../stores/validation";
import { createDebouncedHandler } from "../../engine/validation-trigger";
import { createIdleHandler, detectSceneEnd } from "../../engine/validation-layer2";
import { useMemoryStore } from "../../stores/memory";
import { hasRecoveryData, getRecoverySnapshot } from "../../engine/recovery";
import {
  downloadFullManuscript,
  parseMarkdownChapters,
  downloadImportTemplate,
} from "../../api/export/export-engine";
import NovelEditor from "../editor/NovelEditor.vue";
import EditorContextMenu from "../editor/EditorContextMenu.vue";
import AIWritingPanel from "../editor/AIWritingPanel.vue";
import ChapterAITools from "../editor/ChapterAITools.vue";
import VersionHistory from "../editor/VersionHistory.vue";
import ConfirmDialog from "../common/ConfirmDialog.vue";
import MemoryBoard from "../panels/MemoryBoard.vue";

const ui = useUIStore();
const editor = useEditorStore();

const sidebarCollapsed = ref(false);
const editingChapterId = ref<string | null>(null);
const editingVolumeId = ref<string | null>(null);
const editingTitle = ref("");
const dragIndex = ref<number | null>(null);
const dragVolId = ref<string | null>(null);

// AI Writing integration
const novelEditorRef = ref<InstanceType<typeof NovelEditor> | null>(null);
const aw = useAIWritingStore();

const ctxMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  selectedText: "",
  from: 0,
  to: 0,
});

const aiPanel = ref({
  visible: false,
  x: 0,
  y: 0,
});

// ─── Layer 1 实时校验 ────────────────────────────

const val = useValidationStore();
const memory = useMemoryStore();

/** 带防抖的 Layer 1 校验处理器 */
function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<\/(p|h[1-6]|div|li|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function triggerLayer1Validation(content: string) {
  const text = stripHtmlToPlainText(content);
  val.runLayer1OnText(text);
}

const debouncedValidation = createDebouncedHandler(
  () => {
    triggerLayer1Validation(editor.editorContent);
  },
  val.config.layer1.debounceMs
);

// ─── Layer 2 后台自动校验 ─────────────────────────

/** 空闲检测处理器 */
const layer2IdleHandler = createIdleHandler(
  () => {
    if (val.config.layer2.enabled && val.config.layer2.triggerOnIdle) {
      val.triggerLayer2("auto");
    }
  },
  val.config.layer2.idleDelaySeconds * 1000
);

/** 场景结束检测（检查文本中是否有场景分隔标记） */
let lastSceneEndCheck = 0;
const SCENE_END_THROTTLE_MS = 2000;

function checkSceneEnd(content: string) {
  if (!val.config.layer2.enabled || !val.config.layer2.triggerOnSceneEnd) return;
  const now = Date.now();
  if (now - lastSceneEndCheck < SCENE_END_THROTTLE_MS) return;
  lastSceneEndCheck = now;
  const text = stripHtmlToPlainText(content);
  if (detectSceneEnd(text)) {
    val.triggerLayer2("auto");
  }
}

/** 编辑器内容变更时同步更新 + 触发校验 + 保存恢复快照 */
function handleContentChange(content: string) {
  editor.updateContent(content);

  // 每 5 秒最多保存一次恢复快照（防止频繁写入）
  const now = Date.now();
  if (now - lastRecoverySave > 5000) {
    lastRecoverySave = now;
    editor.saveRecoveryCheckpoint();
  }

  if (val.config.layer1.enabled) {
    debouncedValidation.handle();
  }
  // 重置空闲计时器
  if (val.config.layer2.enabled) {
    layer2IdleHandler.reset();
    checkSceneEnd(content);
  }
}

/** Layer 1 校验状态摘要 */
const layer1Summary = computed(() => {
  const issues = val.layer1Issues;
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const infos = issues.filter((i) => i.severity === "info").length;
  return { total: issues.length, errors, warnings, infos, status: val.layer1Status };
});

/** Layer 2 校验状态摘要 */
const layer2Summary = computed(() => {
  const issues = val.layer2Issues;
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const infos = issues.filter((i) => i.severity === "info").length;
  return { total: issues.length, errors, warnings, infos };
});

const showOutline = ref(false);
const showReview = ref(false);
const showExtraction = ref(false);
const showMemoryBoard = ref(false);
const editorBodyRef = ref<HTMLElement | null>(null);
let lastRecoverySave = 0; // 恢复快照防抖时间戳

/** 检测当前主题是否为深色 */
const isDarkTheme = computed(() => {
  const bg = ui.currentTheme.colors.background;
  if (bg.startsWith("#")) {
    const hex = bg.replace("#", "");
    if (hex.length >= 6) {
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      return (r * 299 + g * 587 + b * 114) / 1000 < 128;
    }
  }
  return true;
});

/** 根据主题计算滚动按钮样式 */
const scrollBtnStyle = computed(() => ({
  background: isDarkTheme.value
    ? "rgba(50, 50, 60, 0.85)"
    : "rgba(210, 200, 192, 0.75)",
  color: ui.currentTheme.colors.text,
  border: "1px solid " + ui.currentTheme.colors.border,
  backdropFilter: "blur(8px)",
}));

/** 导出菜单主题变量 */
const exportMenuStyle = computed(() => ({
  background: isDarkTheme.value
    ? "rgba(30, 30, 40, 0.95)"
    : "rgba(250, 245, 238, 0.95)",
  border: "1px solid " + ui.currentTheme.colors.border,
  boxShadow: isDarkTheme.value
    ? "0 8px 32px rgba(0, 0, 0, 0.4)"
    : "0 8px 32px rgba(0, 0, 0, 0.08)",
  "--export-hover": isDarkTheme.value
    ? "rgba(255, 255, 255, 0.08)"
    : "rgba(0, 0, 0, 0.06)",
  "--export-divider": isDarkTheme.value
    ? "rgba(255, 255, 255, 0.08)"
    : "rgba(0, 0, 0, 0.08)",
}));

function scrollToTop() {
  const el = editorBodyRef.value;
  if (!el) return;
  el.scrollTo({ top: 0, behavior: "smooth" });
}

function scrollToBottom() {
  const el = editorBodyRef.value;
  if (!el) return;
  // scrollHeight 可能因内容变化而更新，使用 requestAnimationFrame 确保准确
  requestAnimationFrame(() => {
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  });
}

// ─── 导入导出 ─────────────────────────────────────────

const exportDropdownOpen = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

function toggleExportDropdown() {
  exportDropdownOpen.value = !exportDropdownOpen.value;
}

function closeExportDropdown() {
  exportDropdownOpen.value = false;
}

/** 处理导出 */
async function handleExport(type: "manuscript" | "template") {
  closeExportDropdown();

  switch (type) {
    case "manuscript":
      await downloadFullManuscript({
        title: "未命名小说",
        volumes: editor.volumes.map((v) => ({
          id: v.id,
          number: v.number,
          title: v.title,
        })),
        chapters: editor.chapters.map((c) => ({
          volumeId: c.volumeId,
          number: c.number,
          title: c.title,
          content: c.content,
        })),
      });
      break;
    case "template":
      await downloadImportTemplate();
      break;
  }
}

// ─── 一键复制全文 ─────────────────────────────────
const copySuccess = ref(false);

async function handleCopyContent() {
  const ch = editor.currentChapter;
  if (!ch?.content) return;
  try {
    // 提取纯文本（保留段落结构）
    const plainText = ch.content
      // 块级标签 → 换行
      .replace(/<\/(p|div|h[1-6]|li|blockquote|pre|ol|ul)>/gi, "\n")
      // br → 换行
      .replace(/<br\s*\/?>/gi, "\n")
      // 标题标签 → 加换行
      .replace(/<(h[1-6])[^>]*>/gi, "\n")
      // 剩余 HTML 标签
      .replace(/<[^>]+>/g, "")
      // HTML 实体
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      // 合并连续空行为最多两个
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    await navigator.clipboard.writeText(plainText);
    copySuccess.value = true;
    setTimeout(() => { copySuccess.value = false; }, 2000);
  } catch {
    // 降级方案
    try {
      const textarea = document.createElement("textarea");
      textarea.value = ch.content.replace(/<[^>]+>/g, "").trim();
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      copySuccess.value = true;
      setTimeout(() => { copySuccess.value = false; }, 2000);
    } catch { /* 静默失败 */ }
  }
}

/** 处理导入 */
async function handleImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  // 重置 input 以便重复选择同文件
  input.value = "";

  try {
    const text = await file.text();
    const importedChapters = parseMarkdownChapters(text);

    if (importedChapters.length === 0) {
      alert("未能从文件中解析出章节内容。请确认文件格式正确，可下载导入模板参考。");
      return;
    }

    // 创建新卷存放导入内容
    const volName = file.name.replace(/\.md$/i, "").replace(/[/\\?%*:|"<>]/g, "_");
    const newVol = editor.createVolume({ title: volName });

    for (let i = 0; i < importedChapters.length; i++) {
      const ic = importedChapters[i];
      editor.createChapter(newVol.id, {
        title: ic.title,
      });
      // 写入内容（创建章节后会自动切换为当前章节）
      editor.updateContent(ic.content);
    }

    // 导航到第一个导入的章节
    const firstCh = editor.chapters.find((c) => c.volumeId === newVol.id);
    if (firstCh) {
      editor.setCurrentChapter(firstCh.id);
    }

    editor.saveChapter();
  } catch (err) {
    console.error("[Import] 导入失败:", err);
    alert("导入文件失败，请检查文件格式。");
  }
}

/** 点击导入按钮 */
function triggerImport() {
  fileInput.value?.click();
}

function onEditorContextMenu(ev: { x: number; y: number; selectedText: string; from: number; to: number }) {
  ctxMenu.value = { visible: true, ...ev };
}

function onContextMenuSelect(action: "writing" | "polish") {
  ctxMenu.value.visible = false;

  aiPanel.value = {
    visible: true,
    x: Math.min(ctxMenu.value.x, window.innerWidth - 360),
    y: Math.min(ctxMenu.value.y, window.innerHeight - 400),
  };

  // Set the mode in the store so AIWritingPanel uses the right prompt
  aw.startWriting(action, ctxMenu.value.selectedText, { from: ctxMenu.value.from, to: ctxMenu.value.to });
}

function closeAIPanel() {
  aiPanel.value.visible = false;
  aw.reset();
}

function onAIWrite(ev: { x: number; y: number }) {
  aiPanel.value = {
    visible: true,
    x: Math.min(ev.x, window.innerWidth - 360),
    y: Math.min(ev.y, window.innerHeight - 400),
  };
  aw.startWriting("writing", "", null);
}

async function handleGenerateOutline() {
  const editor = novelEditorRef.value?.editor;
  if (!editor) return;
  const content = editor.state.doc.textContent;
  if (!content.trim()) return;
  showOutline.value = true;
  showReview.value = false;
  aw.toolResult = "";
  await aw.generateOutline(content);
}

async function handleChapterReview() {
  const editor = novelEditorRef.value?.editor;
  if (!editor) return;
  const content = editor.state.doc.textContent;
  if (!content.trim()) return;
  showReview.value = true;
  showOutline.value = false;
  aw.toolResult = "";
  await aw.generateReview(content);
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = "正在提取记忆，关闭将丢失所有数据！";
}

async function handleExtractMemory() {
  const editor = novelEditorRef.value?.editor;
  if (!editor) return;
  const content = editor.state.doc.textContent;
  if (!content.trim()) return;
  showExtraction.value = true;
  showOutline.value = false;
  showReview.value = false;
  aw.extractionReport = null;
  // 注入 beforeunload 警告，防止误关页面
  window.addEventListener("beforeunload", onBeforeUnload);
  await aw.generateExtraction(content);
  window.removeEventListener("beforeunload", onBeforeUnload);
}

/** 一键清空当前章节所有内容 */
const showClearConfirm = ref(false);

function clearCurrentChapter() {
  showClearConfirm.value = true;
}

function confirmClear() {
  // 清空 TipTap 编辑器内容
  if (novelEditorRef.value?.editor) {
    novelEditorRef.value.editor.commands.clearContent();
  }
  // 同步清空 store 内容
  editor.updateContent("");
  showClearConfirm.value = false;
}

/** 一键排版：按小说平台标准格式化段落 */
const navBtnStyle = computed(() => ({
  color: ui.currentTheme.colors.textMuted,
  borderColor: ui.currentTheme.colors.border,
}));

function formatNovelParagraphs() {
  const e = novelEditorRef.value?.editor;
  if (!e) {
    console.warn("[排版] 编辑器未就绪");
    return;
  }

  // 从编辑器获取纯文本，段落间用双换行分隔
  const plainText = e.state.doc.textBetween(0, e.state.doc.content.size, '\n\n', '\n');

  // 按双换行以上分段，清理段内换行和首尾空白
  const paragraphs = plainText
    .split(/\n{2,}/)
    .map(p => p.replace(/\n+/g, '').trim())
    .filter(p => p.length > 0);

  if (paragraphs.length === 0) {
    console.warn("[排版] 无段落需要排版");
    return;
  }

  // 用 HTML 字符串重建文档（<p> 标签在 replaceFull 时有效）
  const html = paragraphs.map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('');
  e.commands.setContent(html);

  // 同步到 store
  editor.updateContent(html);
  console.log(`[排版] 完成：${paragraphs.length} 个段落`);
}

// Chinese text stats
function htmlToText(html: string): string {
  return html
    .replace(/<\/(p|h[1-6]|div|li|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}
function countChineseChars(text: string): number {
  return (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
}
function countParagraphs(text: string): number {
  return text.split("\n").filter((p) => p.trim()).length;
}

// Auto-save
let autoSaveTimer: ReturnType<typeof setInterval> | null = null;

function startAutoSave() {
  stopAutoSave();
  autoSaveTimer = setInterval(() => {
    editor.saveChapter();
    // 同时保存到本地文件系统（静默失败）
    editor.saveChapterToFS().catch(() => {});
    // 将完整编辑器数据（卷、章节元数据等）写入文件系统作为冗余备份
    editor.flushToFS();
  }, 30000);
}

function stopAutoSave() {
  if (autoSaveTimer !== null) {
    clearInterval(autoSaveTimer);
    autoSaveTimer = null;
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    editor.saveChapter();
  }
}

function handleBeforeUnload() {
  editor.saveChapter();
  // 退出时同步写入文件系统，确保数据不丢失
  editor.flushToFS();
  editor.saveChapterToFS().catch(() => {});
}

// ─── Ctrl+Shift+V 深度校验快捷键 ─────────────────

function handleKeydown(e: KeyboardEvent) {
  if (e.ctrlKey && e.shiftKey && (e.key === "v" || e.key === "V")) {
    e.preventDefault();
    val.runDeepValidation();
  }
}

onMounted(() => {
  startAutoSave();
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("beforeunload", handleBeforeUnload);
  document.addEventListener("keydown", handleKeydown);

  // 检查崩溃恢复数据
  if (hasRecoveryData()) {
    const snap = getRecoverySnapshot();
    if (snap) {
      console.warn(
        "[Recovery] 检测到未保存的恢复快照，章节:", snap.chapterTitle,
        "保存时间:", snap.savedAt
      );
    }
  }
});

onUnmounted(() => {
  stopAutoSave();
  layer2IdleHandler.clear();
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  document.removeEventListener("keydown", handleKeydown);
});

	const overdueAlert = ref("");

// Watch for chapter switch to trigger Layer 2 and restart auto-save
watch(
  () => editor.currentChapterId,
  () => {
    startAutoSave();
    if (val.config.layer2.enabled && val.config.layer2.triggerOnChapterSwitch) {
      val.triggerLayer2("auto");
    }
    // 检查到期伏笔
    const currentCh = editor.currentChapter;
    if (currentCh) {
      overdueAlert.value = memory.checkOverdueForeshadowings(currentCh.number);
    }
  }
);

// Watch for manual save to trigger Layer 2
watch(
  () => editor.lastSaved,
  (newVal) => {
    if (newVal && val.config.layer2.enabled && val.config.layer2.triggerOnSave) {
      val.triggerLayer2("auto");
    }
  }
);

function startRenameChapter(chapter: any) {
  editingChapterId.value = chapter.id;
  editingVolumeId.value = null;
  editingTitle.value = chapter.title;
}

function startRenameVolume(volume: any) {
  editingVolumeId.value = volume.id;
  editingChapterId.value = null;
  editingTitle.value = volume.title;
}

function confirmRename() {
  if (!editingTitle.value.trim()) {
    editingChapterId.value = null;
    editingVolumeId.value = null;
    return;
  }
  if (editingChapterId.value) {
    editor.renameChapter(editingChapterId.value, editingTitle.value.trim());
  } else if (editingVolumeId.value) {
    editor.renameVolume(editingVolumeId.value, editingTitle.value.trim());
  }
  editingChapterId.value = null;
  editingVolumeId.value = null;
}

function handleDragStart(index: number, volId: string) {
  dragIndex.value = index;
  dragVolId.value = volId;
}

function handleDrop(_e: DragEvent, index: number, volId: string) {
  if (dragIndex.value === null || dragVolId.value !== volId || dragIndex.value === index) return;
  const volChapters = editor.chapters.filter((c) => c.volumeId === volId);
  const newChapters = [...volChapters];
  const [moved] = newChapters.splice(dragIndex.value, 1);
  newChapters.splice(index, 0, moved);
  const otherChapters = editor.chapters.filter((c) => c.volumeId !== volId);
  const reordered = newChapters.map((c, i) => ({ ...c, number: i + 1 }));
  editor.reorderChapters([...otherChapters, ...reordered]);
  dragIndex.value = index;
  handleDragEnd();
}

function handleDragEnd() {
  dragIndex.value = null;
  dragVolId.value = null;
}
</script>
<template>
  <main class="editor-area" :class="{ 'focus-mode': ui.focusMode }" :style="{
    background: ui.customColors.editorBgColor || ui.currentTheme.colors.background,
    color: ui.customColors.editorFontColor || ui.currentTheme.colors.text,
    fontFamily: ui.currentTheme.fonts.editor,
  }">
    <aside
      v-show="!ui.focusMode"
      class="chapter-sidebar"
      :class="{ collapsed: sidebarCollapsed }"
      :style="{
        background: ui.currentTheme.glass.panel,
        backdropFilter: ui.currentTheme.glass.blur,
        borderRight: '1px solid ' + ui.currentTheme.colors.borderGlass,
        color: ui.currentTheme.colors.text,
        fontFamily: ui.currentTheme.fonts.ui,
      }"
    >
      <div class="sidebar-header">
        <span v-show="!sidebarCollapsed" class="sidebar-title">📑 章节</span>
        <button class="sidebar-toggle" @click="sidebarCollapsed = !sidebarCollapsed">
          {{ sidebarCollapsed ? '▶' : '◀' }}
        </button>
      </div>

      <div v-show="!sidebarCollapsed" class="volume-list">
        <div v-for="volume in editor.chaptersByVolume" :key="volume.id" class="volume-item">
          <div class="volume-header" @click="editor.toggleVolumeExpansion(volume.id)">
            <span class="volume-arrow" :class="{ expanded: editor.expandedVolumes.has(volume.id) }">▶</span>
            <div v-if="editingVolumeId === volume.id" class="volume-edit">
              <input
                v-model="editingTitle"
                :style="{ color: ui.currentTheme.colors.text }"
                @keyup.enter="confirmRename()"
                @blur="confirmRename()"
                @keyup.esc="editingVolumeId = null"
              />
            </div>
            <template v-else>
              <span class="volume-name">第{{ volume.number }}卷{{ volume.title ? ' · ' + volume.title : '' }}</span>
              <span class="volume-count">({{ volume.chapters.length }} 章)</span>
            </template>
            <div class="volume-actions">
              <button class="chapter-btn" title="重命名" @click.stop="startRenameVolume(volume)">✏️</button>
              <button class="chapter-btn" title="删除" @click.stop="editor.deleteVolume(volume.id)">🗑️</button>
            </div>
          </div>

          <div v-show="editor.expandedVolumes.has(volume.id)" class="chapter-list">
            <div
              v-for="(chapter, index) in volume.chapters"
              :key="chapter.id"
              class="chapter-item"
              :class="{ active: chapter.id === editor.currentChapterId }"
              @dragover.prevent
              @dragenter.prevent
              @drop="handleDrop($event, index, volume.id)"
              @dragend="handleDragEnd()"
              @click="editor.setCurrentChapter(chapter.id)"
            >
              <div
                class="chapter-drag-handle"
                draggable="true"
                @dragstart="handleDragStart(index, volume.id)"
              >⋮⋮</div>
              <div class="chapter-info">
                <div v-if="editingChapterId === chapter.id" class="chapter-edit">
                  <input
                    v-model="editingTitle"
                    :style="{ color: ui.currentTheme.colors.text }"
                    @keyup.enter="confirmRename()"
                    @blur="confirmRename()"
                    @keyup.esc="editingChapterId = null"
                  />
                </div>
                <template v-else>
                  <span class="chapter-name">第{{ chapter.number }}章{{ chapter.title ? ' · ' + chapter.title : '' }}</span>
                  <span class="chapter-wordcount">{{ chapter.wordCount }} 字</span>
                </template>
              </div>
              <div class="chapter-actions">
                <button class="chapter-btn" title="重命名" @click.stop="startRenameChapter(chapter)">✏️</button>
                <button class="chapter-btn" title="删除" @click.stop="editor.deleteChapter(chapter.id)">🗑️</button>
              </div>
            </div>
          </div>
          <button
            v-if="volume.id === editor.volumes[editor.volumes.length - 1]?.id"
            class="new-chapter-btn-inline"
            @click.stop="editor.createChapter()"
          >
            + 新建章节
          </button>
        </div>
        <button class="new-volume-btn" @click="editor.createVolume()">
          + 新建卷
        </button>
      </div>

    </aside>

    <div class="editor-main">
      <!-- 到期伏笔提醒 -->
      <Transition name="fade">
        <div
          v-if="overdueAlert"
          class="overdue-banner"
          :style="{
            background: ui.currentTheme.colors.warning + '22',
            borderBottom: '1px solid ' + ui.currentTheme.colors.warning + '44',
            color: ui.currentTheme.colors.text,
          }"
        >
          <span class="overdue-text">{{ overdueAlert }}</span>
          <button class="overdue-close" :style="{ color: ui.currentTheme.colors.textMuted }" @click="overdueAlert = ''">✕</button>
        </div>
      </Transition>
      <div class="editor-header" :style="{
        borderBottom: '1px solid ' + ui.currentTheme.colors.border,
      }">
        <div class="chapter-info" :style="{ flexDirection: 'row', alignItems: 'center', gap: '8px' }">
          <span class="chapter-label" :style="{ color: ui.currentTheme.colors.textMuted }">第{{ editor.currentChapter?.number || 1 }}章</span>
          <input
            class="chapter-title-input"
            :value="editor.currentChapter?.title || '第一章'"
            placeholder="章节标题"
            :style="{ color: ui.currentTheme.colors.text }"
            @input="editor.renameChapter(editor.currentChapterId, ($event.target as HTMLInputElement).value)"
          />
        </div>
        <div class="editor-actions">
          <button
            class="glass-btn-sm"
            title="生成章节大纲"
            @click="handleGenerateOutline"
            :disabled="aw.isLoadingTool"
          >📋 大纲</button>
          <button
            class="glass-btn-sm"
            title="AI 章节评价"
            @click="handleChapterReview"
            :disabled="aw.isLoadingTool"
          >📝 章评</button>
          <button
            class="glass-btn-sm"
            title="提取章节四要素并更新记忆矩阵"
            @click="handleExtractMemory"
            :disabled="aw.isLoadingTool"
          >🧠 提取记忆</button>
          <button
            class="glass-btn-sm"
            title="查看记忆库"
            @click="showMemoryBoard = true"
          >📖 记忆库</button>
          <div class="copy-btn-wrapper">
            <button
              class="glass-btn-sm"
              title="复制全文"
              @click="handleCopyContent"
            >📋 复制</button>
            <Transition name="copy-toast">
              <span v-if="copySuccess" class="copy-toast">✅ 已复制</span>
            </Transition>
          </div>
          <button
            class="glass-btn-sm"
            :class="{ active: editor.showHistory }"
            title="版本历史"
            @click="editor.toggleHistory()"
          >📋 历史</button>
          <!-- 导入按钮 -->
          <button class="glass-btn-sm" title="导入 Markdown 文件" @click="triggerImport">
            📥 导入
          </button>
          <input
            ref="fileInput"
            type="file"
            accept=".md,.markdown,.txt"
            style="display: none"
            @change="handleImportFile"
          />
          <!-- 导出下拉菜单 -->
          <div class="export-dropdown-wrapper">
            <button class="glass-btn-sm" title="导出" @click="toggleExportDropdown">
              📤 导出 ▾
            </button>
            <div v-if="exportDropdownOpen" class="export-dropdown-menu" :style="exportMenuStyle" @click.stop>
              <button class="export-option" @click="handleExport('manuscript')">
                📄 导出完整手稿
              </button>
              <div class="export-divider" />
              <button class="export-option" @click="handleExport('template')">
                📋 下载导入模板
              </button>
            </div>
          </div>
          <!-- 点击外部关闭导出下拉菜单 -->
          <div v-if="exportDropdownOpen" class="export-backdrop" @click="closeExportDropdown" />
          <button
            class="glass-btn-sm"
            :class="{ active: ui.focusMode }"
            :title="ui.focusMode ? '退出专注模式' : '专注模式'"
            @click="ui.toggleFocusMode()"
          >
            {{ ui.focusMode ? '⊠' : '⊡' }}
          </button>
          <span v-if="editor.isSaving" class="save-indicator">保存中...</span>
          <span v-else-if="editor.lastSaved" class="save-indicator">已保存</span>
          <button class="glass-btn-sm" title="一键排版" @click="formatNovelParagraphs">
            📐 排版
          </button>
          <button class="glass-btn-sm" @click="clearCurrentChapter">
            清空
          </button>
        </div>
      </div>

      <div ref="editorBodyRef" class="editor-body">
        <NovelEditor
          ref="novelEditorRef"
          :modelValue="editor.editorContent"
          @update:modelValue="handleContentChange"
          @contextmenu="onEditorContextMenu"
          @ai-write="onAIWrite"
        />
      </div>

        <div class="scroll-buttons">
          <button class="scroll-btn" :style="scrollBtnStyle" title="滚动到顶部" @click="scrollToTop">▲</button>
          <button class="scroll-btn" :style="scrollBtnStyle" title="滚动到底部" @click="scrollToBottom">▼</button>
        </div>

      <div class="editor-footer" :style="{
        borderTop: '1px solid ' + ui.currentTheme.colors.border,
        color: ui.currentTheme.colors.textMuted,
      }">
        <div class="footer-left">
          <button
            class="nav-btn"
            :disabled="!editor.prevChapter"
            :title="editor.prevChapter ? '上一章：第' + editor.prevChapter.number + '章 ' + editor.prevChapter.title : '没有上一章'"
            @click="editor.setCurrentChapter(editor.prevChapter!.id)"
            :style="navBtnStyle"
          >◂ 上一章</button>
          <button
            class="nav-btn"
            :disabled="!editor.nextChapter"
            :title="editor.nextChapter ? '下一章：第' + editor.nextChapter.number + '章 ' + editor.nextChapter.title : '没有下一章'"
            @click="editor.setCurrentChapter(editor.nextChapter!.id)"
            :style="navBtnStyle"
          >下一章 ▸</button>
          <span class="footer-divider">|</span>
          <span>字数 {{ htmlToText(editor.editorContent).replace(/\s/g, '').length }}</span>
          <span class="footer-divider">|</span>
          <span>中文 {{ countChineseChars(htmlToText(editor.editorContent)) }}</span>
          <span class="footer-divider">|</span>
          <span>段落 {{ countParagraphs(htmlToText(editor.editorContent)) }}</span>
          <!-- Layer 1 校验状态 -->
          <template v-if="layer1Summary.status !== 'disabled' && layer1Summary.total > 0">
            <span class="footer-divider">|</span>
            <span
              class="validation-indicator"
              :class="layer1Summary.status"
              :style="{
                color: layer1Summary.status === 'error' ? ui.currentTheme.colors.error
                     : layer1Summary.status === 'warn' ? ui.currentTheme.colors.warning
                     : ui.currentTheme.colors.textMuted
              }"
              :title="val.layer1Issues.map(i => i.message).join('\n')"
            >
              {{ layer1Summary.errors > 0 ? `✕${layer1Summary.errors}` : '' }}
              {{ layer1Summary.warnings > 0 ? `!${layer1Summary.warnings}` : '' }}
              {{ layer1Summary.infos > 0 ? `ℹ${layer1Summary.infos}` : '' }}
            </span>
          </template>
          <template v-else-if="layer1Summary.status === 'pass'">
            <span class="footer-divider">|</span>
            <span :style="{ color: ui.currentTheme.colors.success }">✓ 校验通过</span>
          </template>
          <!-- Layer 2 后台校验状态 -->
          <template v-if="val.config.layer2.enabled && layer2Summary.total > 0">
            <span class="footer-divider">|</span>
            <span
              class="validation-indicator"
              :class="layer2Summary.errors > 0 ? 'error' : layer2Summary.warnings > 0 ? 'warn' : ''"
              :style="{
                color: layer2Summary.errors > 0 ? ui.currentTheme.colors.error
                     : layer2Summary.warnings > 0 ? ui.currentTheme.colors.warning
                     : ui.currentTheme.colors.textMuted
              }"
              :title="'Layer 2 后台校验\n' + val.layer2Issues.map(i => '[' + i.dimension + '] ' + i.title).join('\n')"
            >
              后台{{ layer2Summary.errors > 0 ? ` ✕${layer2Summary.errors}` : '' }}{{ layer2Summary.warnings > 0 ? ` !${layer2Summary.warnings}` : '' }}{{ layer2Summary.infos > 0 ? ` ℹ${layer2Summary.infos}` : '' }}
            </span>
          </template>
        </div>
        <div class="footer-right">
          <div class="daily-progress" :title="'今日写作：' + editor.todayWordCount + ' / ' + editor.dailyGoal + ' 字'">
            <span class="daily-label">今日</span>
            <div class="daily-bar-bg">
              <div
                class="daily-bar-fill"
                :style="{
                  width: Math.min(100, editor.todayProgressPercent) + '%',
                  background: ui.currentTheme.colors.primary,
                }"
              />
            </div>
            <span class="daily-text">{{ editor.todayWordCount }}/{{ editor.dailyGoal }}</span>
          </div>
          <span class="footer-divider">|</span>
          <span>{{ editor.isSaving ? '保存中...' : editor.lastSaved ? '已保存' : '未保存' }}</span>
        </div>
      </div>
    </div>
    <VersionHistory />
  </main>

  <EditorContextMenu
    :visible="ctxMenu.visible"
    :position="{ x: ctxMenu.x, y: ctxMenu.y }"
    :selectedText="ctxMenu.selectedText"
    :selectionRange="{ from: ctxMenu.from, to: ctxMenu.to }"
    @select="onContextMenuSelect"
    @close="ctxMenu.visible = false"
  />

  <AIWritingPanel
    :visible="aiPanel.visible"
    :position="{ x: aiPanel.x, y: aiPanel.y }"
    :mode="'writing'"
    :selectedText="ctxMenu.selectedText"
    :selectionRange="{ from: ctxMenu.from, to: ctxMenu.to }"
    :editor="novelEditorRef?.editor"
    @close="closeAIPanel"
  />

  <ChapterAITools
    :showOutline="showOutline"
    :showReview="showReview"
    :showExtraction="showExtraction"
    :outlineContent="aw.toolResult"
    :reviewContent="aw.toolResult"
    :extractionReport="aw.extractionReport"
    :extractionProgress="aw.extractionProgress"
    :loading="aw.isLoadingTool"
    @close-outline="showOutline = false"
    @close-review="showReview = false"
    @close-extraction="showExtraction = false"
  />

  <ConfirmDialog
    :visible="showClearConfirm"
    title="清空章节"
    message="确定要清空当前章节的所有内容吗？此操作不可撤销。"
    confirmText="清空"
    cancelText="取消"
    :danger="true"
    @confirm="confirmClear"
    @cancel="showClearConfirm = false"
  />

  <MemoryBoard
    :visible="showMemoryBoard"
    @close="showMemoryBoard = false"
  />
</template>
<style scoped>
.editor-area {
  height: 100%;
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.chapter-sidebar {
  width: 240px;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  padding: 12px 8px;
  transition: width 0.3s ease;
}
.chapter-sidebar.collapsed {
  width: 40px;
  padding: 12px 4px;
}
.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  height: 28px;
}
.sidebar-title {
  font-size: 13px;
  font-weight: 600;
  opacity: 0.8;
}
.sidebar-toggle {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: rgba(255,255,255,0.04);
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.sidebar-toggle:hover {
  background: rgba(255,255,255,0.1);
}
.volume-list {
  flex: 1;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.volume-item {
  display: flex;
  flex-direction: column;
}
.volume-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 6px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
  font-size: 13px;
  font-weight: 600;
  position: relative;
}
.volume-header:hover {
  background: rgba(255,255,255,0.05);
}
.volume-arrow {
  font-size: 9px;
  opacity: 0.5;
  transition: transform 0.2s;
  width: 12px;
}
.volume-arrow.expanded {
  transform: rotate(90deg);
}
.volume-name {
  flex: 1;
}
.volume-count {
  font-size: 11px;
  opacity: 0.5;
  font-weight: 400;
}
.volume-actions {
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.2s;
}
.volume-header:hover .volume-actions {
  opacity: 1;
}
.volume-edit input {
  flex: 1;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid rgba(255,255,255,0.15);
  background: rgba(255,255,255,0.06);
  outline: none;
  font-size: 13px;
  font-family: inherit;
  font-weight: 600;
}
.chapter-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 12px;
  margin-top: 2px;
}
.chapter-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
  font-size: 12px;
  border: 1px solid transparent;
  user-select: none;
  -webkit-user-select: none;
}
.chapter-item:hover {
  background: rgba(255,255,255,0.05);
}
.chapter-item.active {
  background: rgba(196,92,72,0.12);
  border-color: rgba(196,92,72,0.25);
}
.chapter-drag-handle {
  font-size: 10px;
  opacity: 0.2;
  cursor: grab;
  user-select: none;
  line-height: 1;
}
.chapter-item:active .chapter-drag-handle {
  cursor: grabbing;
}
.chapter-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.chapter-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chapter-wordcount {
  font-size: 10px;
  opacity: 0.5;
}
.chapter-edit input {
  width: 100%;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid rgba(255,255,255,0.15);
  background: rgba(255,255,255,0.06);
  outline: none;
  font-size: 12px;
  font-family: inherit;
}
.chapter-actions {
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.2s;
}
.chapter-item:hover .chapter-actions {
  opacity: 1;
}
.chapter-btn {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.chapter-btn:hover {
  background: rgba(255,255,255,0.08);
}
.new-chapter-btn-inline {
  margin-top: 2px;
  padding: 5px 6px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  opacity: 0.5;
  text-align: left;
  transition: all 0.2s;
}
.new-chapter-btn-inline:hover {
  opacity: 1;
  background: rgba(255,255,255,0.05);
}
.new-volume-btn {
  margin-top: 8px;
  padding: 8px;
  border-radius: 8px;
  border: 1px dashed rgba(255,255,255,0.15);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.2s;
}
.new-volume-btn:hover {
  background: rgba(255,255,255,0.05);
  border-color: rgba(196,92,72,0.4);
}
.editor-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  position: relative;
}
.editor-header {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}
.chapter-label {
  font-size: 13px;
  opacity: 0.6;
  font-family: v-bind('ui.currentTheme.fonts.ui');
}
.chapter-title-input {
  background: transparent;
  border: none;
  outline: none;
  font-size: 15px;
  font-weight: 600;
  font-family: inherit;
  width: 200px;
}
.editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.save-indicator {
  font-size: 11px;
  opacity: 0.5;
  margin-right: 8px;
}
.glass-btn-sm {
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.2s ease;
}
.glass-btn-sm:hover {
  background: rgba(255,255,255,0.1);
}
.glass-btn-sm-static {
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04);
  color: inherit;
  font-size: 12px;
  opacity: 0.6;
}
.glass-btn-sm.active {
  background: rgba(196,92,72,0.2);
  border-color: rgba(196,92,72,0.35);
}
.editor-body {
  flex: 1;
  overflow: auto;
  padding: 16px 24px;
  position: relative;
}

.scroll-buttons {
  position: absolute;
  left: 6px;
  top: calc(44px + (100% - 44px - 28px) / 2);
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
  z-index: 10;
}

.scroll-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
  opacity: 0.4;
}

.scroll-btn:hover {
  opacity: 1;
}
.preview-content {
  width: 100%;
  min-height: 100%;
  font-size: 16px;
  line-height: 1.8;
}
.preview-content :deep(h1) {
  font-size: 1.6em;
  font-weight: 700;
  margin: 0.8em 0 0.4em;
}
.preview-content :deep(h2) {
  font-size: 1.3em;
  font-weight: 600;
  margin: 0.6em 0 0.3em;
}
.preview-content :deep(blockquote) {
  border-left: 3px solid rgba(196,92,72,0.4);
  padding-left: 1em;
  margin: 0.5em 0;
  opacity: 0.85;
}
.preview-content :deep(pre) {
  background: rgba(255,255,255,0.05);
  padding: 0.6em 1em;
  border-radius: 6px;
}
.preview-content :deep(code) {
  background: rgba(255,255,255,0.06);
  padding: 0.1em 0.3em;
  border-radius: 3px;
}
.preview-content :deep(hr) {
  border: none;
  border-top: 1px solid rgba(255,255,255,0.1);
  margin: 1em 0;
}
.editor-footer {
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  font-size: 11px;
  flex-shrink: 0;
}
.footer-left {
  display: flex;
  align-items: center;
  gap: 8px;
}
.footer-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.nav-btn {
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  font-family: inherit;
  opacity: 0.5;
  transition: all 0.15s;
  white-space: nowrap;
}
.nav-btn:hover:not(:disabled) {
  opacity: 1;
  background: rgba(255, 255, 255, 0.06);
}
.nav-btn:disabled {
  opacity: 0.2;
  cursor: default;
}
.footer-divider {
  opacity: 0.3;
}
.daily-progress {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: default;
}
.daily-label {
  opacity: 0.6;
  flex-shrink: 0;
}
.daily-bar-bg {
  width: 60px;
  height: 4px;
  border-radius: 2px;
  background: rgba(255,255,255,0.08);
  overflow: hidden;
}
.daily-bar-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.3s ease;
}
.daily-text {
  font-variant-numeric: tabular-nums;
  opacity: 0.6;
  min-width: 70px;
  text-align: right;
}

/* Focus mode */
.editor-area.focus-mode .editor-header {
  padding: 0 48px;
}
.editor-area.focus-mode .editor-body {
  max-width: none;
  margin: 0;
  padding: 32px 24px;
}
.editor-area.focus-mode .editor-footer {
  padding: 0 48px;
}

/* Layer 1 校验指示器 */
.validation-indicator {
  cursor: help;
  font-variant-numeric: tabular-nums;
}
.validation-indicator.error {
  font-weight: 600;
}
.validation-indicator.warn {
  font-weight: 500;
}

/* 导出下拉菜单 */
.export-dropdown-wrapper {
  position: relative;
  display: inline-block;
}
.export-dropdown-menu {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 4px;
  min-width: 180px;
  background: var(--export-bg, rgba(30, 30, 40, 0.95));
  backdrop-filter: blur(12px);
  border: 1px solid var(--export-border, rgba(255, 255, 255, 0.12));
  border-radius: 8px;
  padding: 4px;
  z-index: 1000;
  box-shadow: var(--export-shadow, 0 8px 32px rgba(0, 0, 0, 0.4));
}
.export-option {
  display: block;
  width: 100%;
  padding: 8px 12px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  text-align: left;
  border-radius: 6px;
  transition: background 0.15s;
  white-space: nowrap;
}
.export-option:hover {
  background: var(--export-hover, rgba(255, 255, 255, 0.08));
}
.export-divider {
  height: 1px;
  background: var(--export-divider, rgba(255, 255, 255, 0.08));
  margin: 4px 0;
}
.export-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999;
}

/* ─── 复制全文 ─────────────────────────────── */
.copy-btn-wrapper {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.copy-toast {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 4px;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  background: rgba(76, 175, 80, 0.15);
  border: 1px solid rgba(76, 175, 80, 0.25);
  white-space: nowrap;
  z-index: 10;
  pointer-events: none;
}
.copy-toast-enter-active,
.copy-toast-leave-active {
  transition: opacity 0.2s;
}
.copy-toast-enter-from,
.copy-toast-leave-to {
  opacity: 0;
}

/* ── 到期伏笔提醒横幅 ── */

.overdue-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-line;
}

.overdue-text {
  flex: 1;
}

.overdue-close {
  width: 20px;
  height: 20px;
  border-radius: 4px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s;
}

.overdue-close:hover {
  background: rgba(255, 255, 255, 0.1);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
