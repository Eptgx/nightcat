/**
 * 时间轴记忆 — 虚构历法、时间轴事件、时间跳跃
 *
 * @see 开发执行计划.md 4.1 — types/timeline.ts
 */

import type { EventType } from "./memory";

/**
 * 虚构历法中的坐标点
 */
export interface DateCoordinate {
  era: string;
  year: number;
  month: string;
  day: number;
}

/**
 * 虚构历法配置
 */
export interface FictionalCalendar {
  era: string;
  yearStart: number;
  months: string[];
  daysPerMonth: number;
}

/**
 * 时间轴上的一个事件
 */
export interface TimelineEvent {
  id: string;
  date: DateCoordinate;
  chapter: number;
  narrativeTime: number;
  readingTime: number;
  description: string;
  type: EventType;
  involvedCharacters: string[];
  location: string;
}

/**
 * 时间跳跃记录
 */
export interface TimeJump {
  from: DateCoordinate;
  to: DateCoordinate;
  chapter: number;
  narrativeGap: string;
}

/**
 * 时间轴管理器
 */
export interface TimelineManager {
  calendar: FictionalCalendar;
  events: TimelineEvent[];
  chapterMapping: Array<{ chapterNumber: number; date: DateCoordinate }>;
  timeJumps: TimeJump[];
}
