<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import { useUIStore } from "../../stores/ui";

defineProps<{
  visible: boolean;
  position: { x: number; y: number };
  selectedText: string;
  selectionRange: { from: number; to: number } | null;
}>();

const emit = defineEmits<{
  (e: "select", action: "writing" | "polish"): void;
  (e: "close"): void;
}>();

const ui = useUIStore();

function handleClickOutside(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (!target.closest(".editor-context-menu")) {
    emit("close");
  }
}

onMounted(() => {
  document.addEventListener("mousedown", handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener("mousedown", handleClickOutside);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="menu-fade">
      <div
        v-if="visible"
        class="editor-context-menu"
        :style="{
          left: position.x + 'px',
          top: position.y + 'px',
          color: ui.currentTheme.colors.text,
          fontFamily: ui.currentTheme.fonts.ui,
          background: ui.currentTheme.colors.surface,
          border: `1px solid ${ui.currentTheme.colors.border}`,
        }"
      >
        <button
          class="ctx-item"
          @click="emit('select', 'writing')"
        >
          <span class="ctx-icon">✍️</span>
          <span class="ctx-label">续写</span>
        </button>
        <button
          class="ctx-item"
          @click="emit('select', 'polish')"
        >
          <span class="ctx-icon">✨</span>
          <span class="ctx-label">润色</span>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.editor-context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 130px;
  border-radius: 10px;
  padding: 4px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  transition: background 0.1s;
}

.ctx-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.ctx-icon {
  font-size: 15px;
  width: 20px;
  text-align: center;
}

.ctx-label {
  font-weight: 500;
}

.menu-fade-enter-active,
.menu-fade-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.menu-fade-enter-from,
.menu-fade-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
</style>
