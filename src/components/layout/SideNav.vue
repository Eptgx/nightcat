<script setup lang="ts">
import { useUIStore } from "../../stores/ui";
import { useRoute } from "vue-router";

const ui = useUIStore();
const route = useRoute();

const navItems = [
  { id: "dashboard", label: "总览", icon: "📊", path: "/" },
  { id: "editor", label: "正文", icon: "📝", path: "/editor" },
  { id: "world", label: "世界", icon: "🌍", path: "/world" },
  { id: "characters", label: "人物", icon: "👥", path: "/characters" },
  { id: "models", label: "模型", icon: "🤖", path: "/models" },
  { id: "profile", label: "用户", icon: "👤", path: "/profile" },
];
</script>

<template>
  <nav class="side-nav" :class="{ collapsed: ui.sideNavCollapsed }" :style="{
    background: ui.currentTheme.glass.panel,
    backdropFilter: ui.currentTheme.glass.blur,
    borderRight: `1px solid ${ui.currentTheme.colors.borderGlass}`,
    color: ui.currentTheme.colors.text,
    fontFamily: ui.currentTheme.fonts.ui,
  }">
    <div class="nav-items">
      <template v-for="item in navItems" :key="item.id">
        <router-link
          v-if="item.id !== 'world' && item.id !== 'characters'"
          :to="item.path"
          class="nav-item"
          :class="{ active: route.path === item.path }"
          :title="item.label"
        >
          <span class="nav-icon">{{ item.icon }}</span>
          <span v-show="!ui.sideNavCollapsed" class="nav-label">{{ item.label }}</span>
        </router-link>
        <button
          v-else
          class="nav-item"
          :class="{ active: ui.isFullscreen && ui.currentFullscreenPanel === item.id }"
          :title="item.label"
          @click="ui.enterFullscreen(item.id)"
        >
          <span class="nav-icon">{{ item.icon }}</span>
          <span v-show="!ui.sideNavCollapsed" class="nav-label">{{ item.label }}</span>
        </button>
      </template>
    </div>

    <button class="collapse-btn" @click="ui.toggleSideNav()" :title="ui.sideNavCollapsed ? '展开' : '收起'">
      {{ ui.sideNavCollapsed ? '▶' : '◀' }}
    </button>
  </nav>
</template>

<style scoped>
.side-nav {
  width: 180px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 12px 8px;
  flex-shrink: 0;
  transition: width 0.3s ease;
  position: relative;
}

.side-nav.collapsed {
  width: 56px;
}

.nav-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  text-decoration: none;
  color: inherit;
  opacity: 0.7;
  transition: all 0.2s ease;
  cursor: pointer;
  border: 1px solid transparent;
  background: transparent;
  font-family: inherit;
  font-size: inherit;
}

.nav-item:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.05);
}

.nav-item.active {
  opacity: 1;
  background: rgba(196, 92, 72, 0.12);
  border-color: rgba(196, 92, 72, 0.25);
}

.nav-icon {
  font-size: 18px;
  width: 24px;
  text-align: center;
  flex-shrink: 0;
}

.nav-label {
  font-size: var(--font-size-ui, 14px);
  white-space: nowrap;
  overflow: hidden;
}

.collapse-btn {
  width: 100%;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.03);
  color: inherit;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.2s ease;
}

.collapse-btn:hover {
  background: rgba(255, 255, 255, 0.08);
}
</style>
