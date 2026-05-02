/**
 * 崩溃恢复缓存机制 (7.4)
 *
 * 在 localStorage 中维护一个轻量级的恢复快照，
 * 用于在应用异常关闭后恢复未保存的编辑内容。
 */

const RECOVERY_KEY = "nightcat-recovery-cache";

export interface RecoverySnapshot {
  content: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  volumeId: string;
  wordCount: number;
  savedAt: string;
}

/**
 * 保存恢复快照到 localStorage。
 * 每次编辑器内容变更时调用（已在外层防抖）。
 */
export function saveRecoverySnapshot(data: RecoverySnapshot): void {
  try {
    localStorage.setItem(RECOVERY_KEY, JSON.stringify(data));
  } catch {
    // localStorage 满时静默忽略
  }
}

/**
 * 读取恢复快照。
 */
export function getRecoverySnapshot(): RecoverySnapshot | null {
  try {
    const raw = localStorage.getItem(RECOVERY_KEY);
    return raw ? (JSON.parse(raw) as RecoverySnapshot) : null;
  } catch {
    return null;
  }
}

/**
 * 清除恢复快照（成功保存后调用）。
 */
export function clearRecoverySnapshot(): void {
  localStorage.removeItem(RECOVERY_KEY);
}

/**
 * 检查是否存在未恢复的快照数据。
 */
export function hasRecoveryData(): boolean {
  return localStorage.getItem(RECOVERY_KEY) !== null;
}

/**
 * 获取快照的保存时间与当前时间的差值（分钟）。
 * 用于判断恢复数据是否仍有效（超过 30 分钟视为过期）。
 */
export function getRecoveryAgeMinutes(): number {
  const snap = getRecoverySnapshot();
  if (!snap) return -1;
  const saved = new Date(snap.savedAt).getTime();
  const now = Date.now();
  return (now - saved) / 60000;
}

/**
 * 检查恢复数据是否仍然有效（30 分钟内）。
 */
export function isRecoveryValid(): boolean {
  const age = getRecoveryAgeMinutes();
  return age >= 0 && age < 30;
}
