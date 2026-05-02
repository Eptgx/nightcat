/**
 * 项目核心类型定义
 *
 * 小说项目、项目配置等顶层类型。
 *
 * @see 夜猫开发文档.md 3.2 节
 */

export interface NovelProject {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  wordCountTarget: number;
  currentWordCount: number;
  currentVolume: number;
  currentChapter: number;
  createdAt: string;
  updatedAt: string;
}

export interface VolumeMeta {
  id: string;
  number: number;
  title: string;
  description?: string;
  chapterCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectConfig {
  project: NovelProject;
  volumes: VolumeMeta[];
  editor: {
    fontSize: number;
    themeId: string;
    autoSave: boolean;
    autoSaveInterval: number;
  };
  version: string;
}
