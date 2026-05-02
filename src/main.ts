import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import router from "./router";
import { useDatabaseService } from "./api/storage/database-service";

const app = createApp(App);

app.use(createPinia());
app.use(router);

// 初始化 SQLite 数据库（Tauri 桌面环境）
// 浏览器开发模式下会自动降级到 localStorage
useDatabaseService()
  .initialize()
  .then(() => {
    console.log("[DB] SQLite 数据库已就绪");
  })
  .catch((err) => {
    // 浏览器开发模式：SQLite 不可用，使用 localStorage 降级
    console.warn("[DB] SQLite 初始化失败，使用 localStorage 降级模式:", err);
  })
  .finally(() => {
    app.mount("#app");
  });
