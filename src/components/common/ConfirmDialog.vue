<script setup lang="ts">
import { useUIStore } from "../../stores/ui";

withDefaults(defineProps<{
  visible: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}>(), {
  title: "确认操作",
  confirmText: "确认",
  cancelText: "取消",
  danger: false,
});

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();

const ui = useUIStore();
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="visible" class="confirm-overlay" @click.self="emit('cancel')">
        <div
          class="confirm-content"
          :style="{
            background: ui.currentTheme.glass.modal,
            backdropFilter: ui.currentTheme.glass.blurHeavy,
            border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
            color: ui.currentTheme.colors.text,
            fontFamily: ui.currentTheme.fonts.ui,
          }"
        >
          <h3>{{ title }}</h3>
          <p class="confirm-message">{{ message }}</p>
          <div class="confirm-actions">
            <button class="modal-btn secondary" @click="emit('cancel')">{{ cancelText }}</button>
            <button
              class="modal-btn"
              :class="danger ? 'danger' : 'primary'"
              @click="emit('confirm')"
            >{{ confirmText }}</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}

.confirm-content {
  width: 380px;
  padding: 24px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.confirm-content h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.confirm-message {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  opacity: 0.8;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 8px;
}

.modal-btn {
  padding: 8px 18px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-family: inherit;
  transition: all 0.2s;
}

.modal-btn.secondary {
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
}

.modal-btn.secondary:hover {
  background: rgba(255, 255, 255, 0.1);
}

.modal-btn.primary {
  background: rgba(196, 92, 72, 0.25);
  color: inherit;
}

.modal-btn.primary:hover {
  background: rgba(196, 92, 72, 0.4);
}

.modal-btn.danger {
  background: rgba(196, 92, 72, 0.25);
  color: inherit;
}

.modal-btn.danger:hover {
  background: rgba(196, 92, 72, 0.5);
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
