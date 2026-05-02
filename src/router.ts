import { createRouter, createWebHistory } from "vue-router";

const routes = [
  { path: "/", name: "Dashboard", component: () => import("./views/Dashboard.vue") },
  { path: "/editor", name: "ChapterEditor", component: () => import("./views/ChapterEditor.vue") },
  { path: "/models", name: "ModelManager", component: () => import("./views/ModelManager.vue") },
  { path: "/characters", name: "CharacterManager", component: () => import("./views/CharacterManager.vue") },
  { path: "/world", name: "WorldBuilder", component: () => import("./views/WorldBuilder.vue") },
  { path: "/settings", name: "Settings", component: () => import("./views/Settings.vue") },
  { path: "/profile", name: "Profile", component: () => import("./views/Profile.vue") },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

export default router;
