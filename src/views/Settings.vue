<script setup lang="ts">
import { ref } from "vue";
import { useUIStore } from "../stores/ui";

const ui = useUIStore();

const settings = ref({
  localCheck: {
    enabled: true,
    punctuationCheck: true,
    wordCountAlert: 80,
    characterNameCheck: true,
    realTimeInterval: 30,
  },
  autoCheck: {
    enabled: true,
    triggers: {
      sceneEnd: true,
      idleTimeout: true,
      manualSave: true,
      chapterSwitch: true,
    },
    idleDelay: 120,
    silentMode: true,
    autoPopupOnIssue: false,
  },
});
</script>

<template>
  <div class="settings" :style="{ color: ui.currentTheme.colors.text, fontFamily: ui.currentTheme.fonts.ui }">
    <h1>⚙️ 设置</h1>

    <div class="settings-section" :style="{
      background: ui.currentTheme.glass.card,
      border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      backdropFilter: ui.currentTheme.glass.blur,
    }">
      <h3>第一层：本地实时校验</h3>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.localCheck.enabled" />
        <span>启用本地实时校验</span>
      </label>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.localCheck.punctuationCheck" />
        <span>标点匹配检查</span>
      </label>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.localCheck.characterNameCheck" />
        <span>角色名拼写检查</span>
      </label>
      <div class="setting-row">
        <span>字数提醒阈值</span>
        <input type="number" v-model="settings.localCheck.wordCountAlert" class="num-input" />
        <span>%</span>
      </div>
    </div>

    <div class="settings-section" :style="{
      background: ui.currentTheme.glass.card,
      border: `1px solid ${ui.currentTheme.colors.borderGlass}`,
      backdropFilter: ui.currentTheme.glass.blur,
    }">
      <h3>第二层：后台自动校验</h3>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.autoCheck.enabled" />
        <span>启用后台自动校验</span>
      </label>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.autoCheck.silentMode" />
        <span>静默模式（只变色不弹窗）</span>
      </label>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.autoCheck.triggers.sceneEnd" />
        <span>场景结束自动校验</span>
      </label>
      <label class="setting-row">
        <input type="checkbox" v-model="settings.autoCheck.triggers.manualSave" />
        <span>手动保存自动校验</span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.settings {
  padding: 24px;
  overflow: auto;
  max-width: 640px;
}

.settings h1 {
  margin: 0 0 24px;
  font-size: 24px;
}

.settings-section {
  padding: 20px;
  border-radius: 16px;
  margin-bottom: 16px;
}

.settings-section h3 {
  margin: 0 0 16px;
  font-size: 15px;
  opacity: 0.9;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  font-size: 13px;
  cursor: pointer;
}

.num-input {
  width: 60px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  font-size: 13px;
  outline: none;
}
</style>
