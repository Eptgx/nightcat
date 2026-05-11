export interface ThemeConfig {
  name: string;
  icon: string;
  desc: string;
  colors: {
    background: string;
    surface: string;
    surfaceGlass: string;
    primary: string;
    secondary: string;
    text: string;
    textMuted: string;
    accent: string;
    success: string;
    warning: string;
    error: string;
    info: string;
    border: string;
    borderGlass: string;
    shadow: string;
    cursorColor: string;
  };
  fonts: {
    editor: string;
    ui: string;
    mono: string;
  };
  glass: {
    panel: string;
    card: string;
    tooltip: string;
    modal: string;
    blur: string;
    blurHeavy: string;
  };
  /** Preview color swatches for theme selection cards */
  swatches: string[];
}

export const PRESET_THEMES: ThemeConfig[] = [
  {
    name: "深夜写作",
    icon: "🌙",
    desc: "深色沉稳，适合夜间专注创作",
    colors: {
      background: "#0b0b10",
      surface: "#14141c",
      surfaceGlass: "rgba(20, 20, 28, 0.72)",
      primary: "#c4533a",
      secondary: "#4a7a9c",
      text: "#e6e2dc",
      textMuted: "#5c5c6a",
      accent: "#b8943d",
      success: "#4a9b7f",
      warning: "#b8943d",
      error: "#c4533a",
      info: "#4a7a9c",
      border: "rgba(255, 255, 255, 0.05)",
      borderGlass: "rgba(255, 255, 255, 0.09)",
      shadow: "rgba(0, 0, 0, 0.5)",
      cursorColor: "#c4533a",
    },
    fonts: {
      editor: "'LXGW WenKai', 'Noto Serif SC', serif",
      ui: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      mono: "'JetBrains Mono', 'Fira Code', monospace",
    },
    glass: {
      panel: "rgba(18, 18, 24, 0.72)",
      card: "rgba(26, 26, 34, 0.60)",
      tooltip: "rgba(30, 30, 40, 0.92)",
      modal: "rgba(14, 14, 20, 0.88)",
      blur: "blur(14px)",
      blurHeavy: "blur(24px)",
    },
    swatches: ["#14141c", "#c4533a", "#4a7a9c", "#e6e2dc", "#b8943d"],
  },
  {
    name: "宣纸白昼",
    icon: "☀️",
    desc: "暖白底色，模拟宣纸质感",
    colors: {
      background: "#f0ebe3",
      surface: "#f7f2ea",
      surfaceGlass: "rgba(247, 242, 234, 0.78)",
      primary: "#aa4030",
      secondary: "#4a6f8a",
      text: "#2a2420",
      textMuted: "#8a7e72",
      accent: "#9a7d30",
      success: "#3d8269",
      warning: "#9a7d30",
      error: "#aa4030",
      info: "#4a6f8a",
      border: "rgba(0, 0, 0, 0.05)",
      borderGlass: "rgba(0, 0, 0, 0.07)",
      shadow: "rgba(0, 0, 0, 0.06)",
      cursorColor: "#aa4030",
    },
    fonts: {
      editor: "'LXGW WenKai', 'Noto Serif SC', serif",
      ui: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      mono: "'JetBrains Mono', 'Fira Code', monospace",
    },
    glass: {
      panel: "rgba(255, 252, 248, 0.72)",
      card: "rgba(255, 252, 248, 0.55)",
      tooltip: "rgba(255, 252, 248, 0.92)",
      modal: "rgba(245, 240, 232, 0.88)",
      blur: "blur(14px)",
      blurHeavy: "blur(24px)",
    },
    swatches: ["#f7f2ea", "#aa4030", "#4a6f8a", "#2a2420", "#9a7d30"],
  },
  {
    name: "青竹墨色",
    icon: "🎋",
    desc: "墨绿基调，清雅宁静",
    colors: {
      background: "#0c120e",
      surface: "#141e18",
      surfaceGlass: "rgba(20, 30, 24, 0.72)",
      primary: "#5a9e6f",
      secondary: "#4a7a6a",
      text: "#d4d6cc",
      textMuted: "#4c5c52",
      accent: "#8a9a5a",
      success: "#5a9e6f",
      warning: "#8a9a5a",
      error: "#c4533a",
      info: "#4a7a6a",
      border: "rgba(255, 255, 255, 0.05)",
      borderGlass: "rgba(255, 255, 255, 0.08)",
      shadow: "rgba(0, 0, 0, 0.45)",
      cursorColor: "#5a9e6f",
    },
    fonts: {
      editor: "'LXGW WenKai', 'Noto Serif SC', serif",
      ui: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      mono: "'JetBrains Mono', 'Fira Code', monospace",
    },
    glass: {
      panel: "rgba(16, 24, 20, 0.72)",
      card: "rgba(22, 32, 26, 0.60)",
      tooltip: "rgba(24, 36, 28, 0.92)",
      modal: "rgba(12, 20, 16, 0.88)",
      blur: "blur(14px)",
      blurHeavy: "blur(24px)",
    },
    swatches: ["#141e18", "#5a9e6f", "#4a7a6a", "#d4d6cc", "#8a9a5a"],
  },
  {
    name: "暖阳米白",
    icon: "🌾",
    desc: "温暖明亮，呵护双眼",
    colors: {
      background: "#f6f0e6",
      surface: "#fcf6ec",
      surfaceGlass: "rgba(252, 246, 236, 0.78)",
      primary: "#c49040",
      secondary: "#6a7a50",
      text: "#2c2418",
      textMuted: "#8a7e6a",
      accent: "#b08030",
      success: "#5a8a6a",
      warning: "#c49040",
      error: "#b84a3a",
      info: "#6a7a50",
      border: "rgba(0, 0, 0, 0.05)",
      borderGlass: "rgba(0, 0, 0, 0.07)",
      shadow: "rgba(0, 0, 0, 0.05)",
      cursorColor: "#c49040",
    },
    fonts: {
      editor: "'LXGW WenKai', 'Noto Serif SC', serif",
      ui: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      mono: "'JetBrains Mono', 'Fira Code', monospace",
    },
    glass: {
      panel: "rgba(255, 252, 246, 0.72)",
      card: "rgba(255, 252, 246, 0.55)",
      tooltip: "rgba(255, 252, 246, 0.92)",
      modal: "rgba(246, 240, 230, 0.88)",
      blur: "blur(14px)",
      blurHeavy: "blur(24px)",
    },
    swatches: ["#fcf6ec", "#c49040", "#6a7a50", "#2c2418", "#b08030"],
  },
  {
    name: "玻璃幻境",
    icon: "❄️",
    desc: "冰晶蓝紫基调，极致玻璃透感",
    colors: {
      background: "#07070d",
      surface: "#0c0c18",
      surfaceGlass: "rgba(10, 10, 18, 0.55)",
      primary: "#58b4be",
      secondary: "#7c8cbc",
      text: "#e4e8f0",
      textMuted: "#5a6080",
      accent: "#a88cdb",
      success: "#5abfa0",
      warning: "#a88cdb",
      error: "#e06060",
      info: "#7c8cbc",
      border: "rgba(255, 255, 255, 0.06)",
      borderGlass: "rgba(200, 210, 255, 0.10)",
      shadow: "rgba(0, 0, 0, 0.55)",
      cursorColor: "#58b4be",
    },
    fonts: {
      editor: "'LXGW WenKai', 'Noto Serif SC', serif",
      ui: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      mono: "'JetBrains Mono', 'Fira Code', monospace",
    },
    glass: {
      panel: "rgba(8, 8, 18, 0.55)",
      card: "rgba(12, 12, 24, 0.45)",
      tooltip: "rgba(14, 14, 28, 0.88)",
      modal: "rgba(6, 6, 14, 0.85)",
      blur: "blur(18px)",
      blurHeavy: "blur(28px)",
    },
    swatches: ["#0c0c18", "#58b4be", "#7c8cbc", "#e4e8f0", "#a88cdb"],
  },
];

export const DEFAULT_THEME = PRESET_THEMES[0];
