# 夜猫 (NightCat) — 项目维护文档

## 概述

夜猫是一款基于 **Tauri 2 + Vue 3 + TypeScript** 的跨平台桌面小说写作工具，深度集成多种 AI 模型，提供编辑器、角色管理、世界构建、伏笔追踪、五维记忆系统等核心功能。

详细功能与技术栈请参考根目录 [README.md](../README.md)。

## 项目结构速览

```
nightcat/
├── src/                      # 前端源码 (Vue 3 + TypeScript)
│   ├── main.ts               # 应用入口
│   ├── views/                # 页面视图（仪表盘、编辑器、设置等）
│   ├── components/           # 组件（布局 / 编辑器 / 面板 / 设置）
│   ├── stores/               # Pinia 状态管理
│   ├── api/                  # API 层（AI / 记忆 / 存储 / 导出 / 校验）
│   ├── engine/               # 引擎层（崩溃恢复 / 校验触发）
│   ├── types/                # TypeScript 类型定义
│   └── themes/               # 主题样式
├── src-tauri/                # Tauri Rust 后端
│   └── src/
│       ├── main.rs           # 入口
│       └── lib.rs            # 插件注册与 Tauri 命令
└── docs/                     # 本文档目录
```

## 关键模块

| 模块 | 路径 | 职责 |
|------|------|------|
| 项目管理 | `src/stores/project.ts` | 多书籍/多项目切换 |
| 编辑器 | `src/stores/editor.ts` + `src/components/editor/` | Tiptap 编辑器与写作状态 |
| AI 配置 | `src/stores/ai.ts` | 多模型接入与配置 |
| AI 写作 | `src/stores/aiWriting.ts` | 续写/润色/大纲/审阅流程 |
| 五维记忆 | `src/stores/memory.ts` | 时间轴/因果图/角色/伏笔/世界观 |
| 校验系统 | `src/stores/validation.ts` + `src/engine/` | 三层校验（实时/后台/深度） |
| 导出 | `src/api/export/export-engine.ts` | Markdown/CSV/JSON 导入导出 |
| 数据存储 | `src/api/storage/` | SQLite + 本地文件系统 |

## 开发流程

### 环境要求
- Node.js >= 18
- Rust（最新稳定版）
- Tauri 系统依赖

### 常用命令
```bash
npm install              # 安装依赖
npm run tauri dev        # 桌面开发模式
npm run dev              # 仅前端（浏览器预览）
npm run tauri build      # 打包构建
```

### 分支策略
- `master` — 主分支，保持稳定
- 新功能请从 `master` 拉取独立分支，完成后合并

## 数据与存储

- **SQLite**：结构化数据通过 Tauri SQLite 插件存储
- **本地文件**：章节内容等以文件形式持久化
- **自动保存**：编辑器具备自动保存与崩溃恢复机制

## 注意事项

- 修改 `src/stores/` 下的状态管理文件时，注意与其他 store 的依赖关系
- AI 相关改动需同步关注 `src/api/ai/`（客户端）与 `src/api/ai/prompt-templates/`（Prompt 模板）
- 导出格式扩展请在 `src/api/export/export-engine.ts` 中追加
- Tauri 命令在 `src-tauri/src/lib.rs` 中注册，前后端命令名需一致
