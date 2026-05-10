# 夜猫 (NightCat) — AI 小说写作助手

![Tech Stack](https://img.shields.io/badge/Stack-Tauri%202%20%7C%20Vue%203%20%7C%20TypeScript-blue)
![Version](https://img.shields.io/badge/Version-0.2.5--alpha-orange)

**夜猫** 是一款基于 Tauri 2 构建的跨平台桌面小说写作工具，深度集成多种 AI 模型。核心解决 300 万字级别超长文本的记忆幻觉问题，通过五维记忆矩阵与阶梯式记忆压缩实现零遗忘、零矛盾的创作体验。

## 特性

### 📝 专业编辑器
- 基于 Tiptap 的富文本编辑器，支持标题、列表、引用等常见排版
- 多卷多章结构管理，章节自由排序
- 字数统计与每日写作目标追踪
- 自动保存与崩溃恢复保障数据安全

### 🤖 AI 写作辅助
- **多模型路由**：同时接入 美团 (LongCat)、DeepSeek、OpenAI、Claude、月之暗面、硅基流动、阿里百炼、字节火山、百度千帆等 10 大主流模型
- **写作模式**：续写、润色、生成大纲、全文审阅
- **流式输出**：实时显示 AI 生成内容
- **任务绑定**：为不同写作任务指定不同的模型与备用模型
- **智能体工具调用**：自然语言查询时间轴、因果图、伏笔等数据，可视化进度展示
- **工作区沙盒**：AI 可读写指定本地文件夹中的文件（读取/修改/搜索/目录浏览），路径沙盒隔离
- **参考文件**：写作模式可指定工作区文件作为参考数据，与提示词模板一并发送给 AI
- **AI Tool Calling**：对话和写作模式均支持 AI 自主调用文件工具，多轮交互
- **双模式面板**：AI 助手侧栏支持对话/写作双模式切换，互不干扰
- **多会话管理**：支持创建/切换/批量删除历史对话，数据持久化

### 🧠 五维记忆系统
- 章节四要素自动提取（角色动态、事件脉络、章节摘要、伏笔追踪）
- 五维记忆矩阵：时间轴 + 因果图 + 角色状态机 + 伏笔生命周期 + 世界观
- 伏笔追踪与回收调度面板
- 因果图谱可视化（@antv/g6 有向图）
- 阶梯式记忆压缩：每 10 章打包 AI 浓缩 + 卷级 AI 再浓缩，基于提取记忆而非原文
- 自动/手动双模式压缩，可视化进度条
- 压缩结果注入 AI 上下文，保证超长篇故事一致性
- **三层校验系统**：本地实时校验 + 后台自动校验 + AI 深度校验
- 校验异常列表分组展示，支持定位跳转与历史导出

### 🌍 世界构建
- 世界设定维基，支持硬规则与软规则
- 设定一致性校验
- 世界观揭示日志

### 👥 角色管理
- 角色状态机与关系网络
- 基于 @antv/g6 的交互式关系图谱

### 📊 数据仪表盘
- 多项目/多书籍管理
- 写作进度可视化
- ECharts 数据统计图表
- 记忆压缩管理面板，支持手动触发与历史查看

### 🎨 视觉与体验
- 毛玻璃 UI 设计，多主题切换
- 专注模式沉浸式写作
- 全屏写作支持（F11）
- 中文字体优先排版

## 技术栈

| 层级 | 技术 |
|------|------|
| 桌面框架 | [Tauri 2](https://v2.tauri.app/) (Rust) |
| 前端框架 | [Vue 3](https://vuejs.org/) + [TypeScript](https://www.typescriptlang.org/) |
| 构建工具 | [Vite 6](https://vite.dev/) |
| 状态管理 | [Pinia](https://pinia.vuejs.org/) |
| 路由 | [Vue Router 4](https://router.vuejs.org/) |
| UI 组件 | [Naive UI](https://www.naiveui.com/) |
| 文本编辑器 | [Tiptap](https://tiptap.dev/) |
| 图表 | [ECharts](https://echarts.apache.org/) / [vue-echarts](https://github.com/ecomfe/vue-echarts) |
| 关系图谱 | [@antv/g6](https://g6.antv.antgroup.com/) |
| 后端插件 | Tauri SQLite / FS / Dialog / Opener / HTTP |
| 日期处理 | [dayjs](https://day.js.org/) |

## 快速开始

### 环境要求

- [Node.js](https://nodejs.org/) >= 18
- [Rust](https://www.rust-lang.org/) 最新稳定版
- [Tauri 系统依赖](https://v2.tauri.app/start/prerequisites/)

### 安装与运行

```bash
# 安装前端依赖
npm install

# 启动开发模式（桌面应用）
npm run tauri dev

# 仅启动 Web 前端（浏览器预览）
npm run dev
```

### 构建

```bash
npm run tauri build
```

## 项目结构

```
nightcat/
├── src/                      # 前端源码
│   ├── main.ts               # 应用入口
│   ├── App.vue               # 根组件
│   ├── router.ts             # 路由配置
│   ├── views/                # 页面视图
│   │   ├── Dashboard.vue     # 仪表盘
│   │   ├── ChapterEditor.vue # 章节编辑器
│   │   ├── ModelManager.vue  # AI 模型管理
│   │   ├── CharacterManager.vue # 角色管理
│   │   ├── WorldBuilder.vue  # 世界构建
│   │   └── Settings.vue      # 设置
│   ├── components/           # 组件
│   │   ├── layout/           # 布局组件（顶栏、侧栏、AI 面板等）
│   │   ├── editor/           # 编辑器组件（编辑器、AI 写作面板、版本历史）
│   │   ├── panels/           # 功能面板（因果图、角色网络、伏笔板、记忆压缩等）
│   │   └── settings/         # 设置面板
│   ├── stores/               # Pinia 状态管理
│   │   ├── project.ts        # 项目管理
│   │   ├── editor.ts         # 编辑器状态
│   │   ├── ai.ts             # AI 配置
│   │   ├── aiWriting.ts      # AI 写作流程
│   │   ├── chat.ts           # 对话管理（含智能体工具调用）
│   │   ├── memory.ts         # 五维记忆矩阵
│   │   ├── modelRouter.ts    # 模型路由
│   │   ├── validation.ts     # 三层校验系统
│   │   └── ui.ts             # UI 状态（主题/布局）
│   ├── api/                  # API 层
│   │   ├── ai/               # AI 模型客户端 & Prompt 模板
│   │   ├── compression/      # 阶梯式记忆压缩引擎
│   │   ├── memory/           # 记忆管理（提取/写入/校验）
│   │   ├── storage/          # SQLite 数据库 & 本地文件系统
│   │   ├── export/           # 导入导出引擎
│   │   └── validation/       # AI 深度校验
│   ├── engine/               # 引擎层
│   │   ├── recovery.ts       # 崩溃恢复
│   │   ├── validation-trigger.ts  # Layer 1 实时校验
│   │   └── validation-layer2.ts   # Layer 2 后台校验
│   └── types/                # TypeScript 类型定义
│       ├── novel.ts          # 小说项目类型
│       ├── model.ts          # AI 模型类型
│       ├── character.ts      # 角色类型
│       ├── world.ts          # 世界观类型
│       ├── timeline.ts       # 时间轴类型
│       ├── causality.ts      # 因果图类型
│       ├── foreshadowing.ts  # 伏笔类型
│       ├── compression.ts    # 压缩引擎类型
│       ├── memory.ts         # 记忆矩阵类型
│       └── validation.ts     # 校验结果类型
├── src-tauri/                # Tauri Rust 后端
│   ├── src/
│   │   ├── main.rs           # 入口
│   │   └── lib.rs            # 插件注册与命令
│   └── Cargo.toml            # Rust 依赖
└── package.json
```

## 开发规划

项目处于早期开发阶段（v0.2.3-alpha），以下功能正在逐步完善中：

- [x] 多项目/多书籍管理
- [x] 章节编辑器（TipTap）
- [x] AI 多模型接入与路由
- [x] AI 续写/润色/大纲/审阅
- [x] 角色关系网络图
- [x] 世界设定维基
- [x] 记忆提取与管理系统
- [x] 伏笔追踪面板
- [x] 因果图谱
- [x] 时间线管理
- [x] 设定一致性校验
- [x] 版本历史与回滚
- [x] 崩溃恢复
- [x] 毛玻璃主题系统
- [x] 五维记忆矩阵提取
- [x] 分层压缩（L0-L3）
- [x] 三层校验系统（实时/后台/深度）
- [x] 导入导出（Markdown 手稿/模板）
- [x] AI 智能体工具调用
- [x] 工作区沙盒（AI 读写本地文件夹）
- [x] AI Tool Calling（对话/写作模式）
- [x] 阶梯式记忆压缩（Batch/卷级）
- [x] SQLite 主存储 + localStorage 降级备份
- [x] 本地文件系统导出（Markdown/JSON）
- [ ] 导出 EPUB/PDF 格式
- [ ] 云端同步
- [ ] 协作写作
- [ ] 移动端适配

## 协议

MIT License
