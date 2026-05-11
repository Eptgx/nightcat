<script setup lang="ts">
import { watch } from "vue";
import { useEditor, EditorContent } from "@tiptap/vue-3";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import { useUIStore } from "../../stores/ui";

const props = defineProps<{
  modelValue: string;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "update:html", value: string): void;
  (e: "contextmenu", payload: { x: number; y: number; selectedText: string; from: number; to: number }): void;
  (e: "ai-write", payload: { x: number; y: number }): void;
}>();

const ui = useUIStore();

const editor = useEditor({
  content: props.modelValue,
  extensions: [
    StarterKit,
    Highlight.configure({
      HTMLAttributes: { class: "ai-generated" },
    }),
    Placeholder.configure({
      placeholder: "在此开始你的创作...",
    }),
  ],
  onUpdate: ({ editor }) => {
    const html = editor.getHTML();
    emit("update:modelValue", html);
    emit("update:html", html);
  },
});

function handleKeydown(event: KeyboardEvent) {
  // Space key triggers AI writing panel at cursor position
  if (event.key === " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (!editor.value) return;
    // Insert space character
    editor.value.chain().focus().insertContent(" ").run();
    // Show AI writing panel near cursor
    const pos = editor.value.state.selection.from;
    const coords = editor.value.view.coordsAtPos(pos);
    if (coords) {
      emit("ai-write", { x: coords.left, y: coords.bottom + 8 });
    }
  }
}

function handleContextMenu(event: MouseEvent) {
  if (!editor.value) return;
  const { selection } = editor.value.state;
  const selectedText = editor.value.state.doc.textBetween(selection.from, selection.to);
  if (!selectedText) return;
  emit("contextmenu", {
    x: event.clientX,
    y: event.clientY,
    selectedText,
    from: selection.from,
    to: selection.to,
  });
}

defineExpose({ editor });

// 暴露编辑器实例供 AIPanel 侧边栏插入内容使用
watch(editor, (val) => {
  if (val) (window as any).__editor = val;
});

watch(
  () => props.modelValue,
  (val) => {
    if (editor.value && editor.value.getHTML() !== val) {
      editor.value.commands.setContent(val, { emitUpdate: false });
    }
  }
);
</script>

<template>
  <div class="novel-editor" @contextmenu.prevent="handleContextMenu" @keydown="handleKeydown">
    <EditorContent
      :editor="editor"
      class="editor-content"
      :style="{
        color: ui.customColors.editorFontColor || ui.currentTheme.colors.text,
        fontFamily: ui.currentTheme.fonts.editor,
      }"
    />
  </div>
</template>

<style>
.novel-editor {
  height: 100%;
}
.editor-content {
  height: 100%;
}
.editor-content .ProseMirror {
  height: 100%;
  outline: none;
  font-size: var(--font-size-editor, 16px);
  line-height: 1.8;
  padding: 0;
  caret-color: var(--cursor-color, #c4533a);
  background: var(--editor-bg, transparent);
}
.editor-content .ProseMirror p.is-editor-empty:first-child::before {
  content: attr(data-placeholder);
  float: left;
  color: inherit;
  pointer-events: none;
  height: 0;
  opacity: 0.3;
}
.editor-content .ProseMirror p {
  margin: 0.6em 0;
}
.editor-content .ProseMirror h1 {
  font-size: 1.6em;
  font-weight: 700;
  margin: 0.8em 0 0.4em;
}
.editor-content .ProseMirror h2 {
  font-size: 1.3em;
  font-weight: 600;
  margin: 0.6em 0 0.3em;
}
.editor-content .ProseMirror h3 {
  font-size: 1.1em;
  font-weight: 600;
  margin: 0.5em 0 0.2em;
}
.editor-content .ProseMirror blockquote {
  border-left: 3px solid rgba(196, 92, 72, 0.4);
  padding-left: 1em;
  margin: 0.5em 0;
  opacity: 0.85;
}
.editor-content .ProseMirror pre {
  background: rgba(255, 255, 255, 0.05);
  padding: 0.6em 1em;
  border-radius: 6px;
  font-family: var(--font-mono);
  font-size: 0.9em;
}
.editor-content .ProseMirror code {
  background: rgba(255, 255, 255, 0.06);
  padding: 0.1em 0.3em;
  border-radius: 3px;
  font-family: var(--font-mono);
  font-size: 0.9em;
}
.editor-content .ProseMirror ul,
.editor-content .ProseMirror ol {
  padding-left: 1.5em;
  margin: 0.4em 0;
}
.editor-content .ProseMirror hr {
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  margin: 1em 0;
}
.editor-content .ProseMirror mark {
  background: rgba(184, 151, 61, 0.3);
  padding: 0 0.1em;
  border-radius: 2px;
}
.editor-content .ProseMirror strong {
  font-weight: 700;
}
.editor-content .ProseMirror em {
  font-style: italic;
}

/* AI generated text highlight with fade-out */
.editor-content .ProseMirror mark.ai-generated {
  border-radius: 2px;
  animation: ai-fade-out 4s ease-out forwards;
}

@keyframes ai-fade-out {
  0% {
    background: rgba(184, 151, 61, 0.3);
    border-bottom: 2px solid rgba(184, 151, 61, 0.45);
  }
  100% {
    background: transparent;
    border-bottom-color: transparent;
  }
}
/* Original text strikethrough for polish */
.editor-content .ProseMirror s.ai-original {
  opacity: 0.45;
  text-decoration: line-through;
  background: rgba(196, 92, 72, 0.06);
  padding: 0 2px;
  border-radius: 2px;
}
</style>
