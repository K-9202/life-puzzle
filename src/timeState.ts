/**
 * timeState.ts — 全局虚拟时间 / 时间流逝系统
 * ============================================================
 * · 一个游戏内虚拟时钟（从 08:00 开始）
 * · 唯一推进来源：现实时间每 10 秒 +30 分钟（全局时钟，所有场景都在走，
 *   菜市场 / 医院 / 火情待多久就走多久，没有完成任务额外加时的机制）
 * · 阶段切换：虚拟时间越过阈值（08:00 白天 / 17:00 黄昏 / 22:00 夜晚）
 * · 阶段变化时通知订阅者（HomeScene 用来做背景图交叉淡入）
 *
 * 与 taskState 一样是模块单例：跨场景切换进度不丢，刷新页面重置。
 */

export type TimePhase = "day" | "dusk" | "night";

export interface PhaseDef {
  key: TimePhase;
  label: string;
  /** 该阶段开始的虚拟分钟数（0:00 起算） */
  start: number;
  /** 整屋背景图地址 */
  image: string;
}

/** 三段背景：窗外的天色随时间变化 */
export const TIME_PHASES: PhaseDef[] = [
  { key: "day",   label: "白天", start: 8 * 60,   image: "./images/bedroom.png" },
  { key: "dusk",  label: "黄昏", start: 17 * 60,  image: "./images/bedroom-dusk.jpg" },
  { key: "night", label: "夜晚", start: 22 * 60,  image: "./images/bedroom-night.jpg" }
];

const START_MINUTE = TIME_PHASES[0].start;

/** 昼夜循环：一整天 24 小时，越过「次日 08:00」就回到当天 08:00，重新开始新的一天 */
const DAY_CYCLE = 24 * 60;
const CYCLE_END = START_MINUTE + DAY_CYCLE;

/** 现实时间流逝的节奏：现实 10 秒 = 游戏 30 分钟 */
const REAL_TICK_MS = 10 * 1000;
const MINUTES_PER_REAL_TICK = 30;

let virtualMinute = START_MINUTE;
let currentPhase: TimePhase = "day";
let ticker: number | undefined;

type PhaseListener = (phase: TimePhase, previous: TimePhase) => void;
const listeners = new Set<PhaseListener>();

function phaseOf(minute: number): TimePhase {
  let found: TimePhase = TIME_PHASES[0].key;
  for (const p of TIME_PHASES) {
    if (minute >= p.start) found = p.key;
  }
  return found;
}

function recomputePhase(): void {
  const next = phaseOf(virtualMinute);
  if (next !== currentPhase) {
    const previous = currentPhase;
    currentPhase = next;
    listeners.forEach((fn) => fn(next, previous));
  }
}

/**
 * 昼夜循环：夜晚过后（越过次日 08:00）把时钟卷回到当天 08:00 白天。
 * 用 while 兼容一次性推进跨过多天的情况；卷回后阶段从 night 变回 day，
 * recomputePhase 会通知所有订阅者做交叉淡入，不会停在夜晚。
 */
function wrapDay(): void {
  while (virtualMinute >= CYCLE_END) {
    virtualMinute -= DAY_CYCLE;
  }
}

/** 当前虚拟时间（如 "17:30"） */
export function getVirtualTime(): string {
  const h = Math.floor(virtualMinute / 60);
  const m = virtualMinute % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

export function getVirtualMinute(): number {
  return virtualMinute;
}

/** 当前阶段 */
export function getPhase(): TimePhase {
  return currentPhase;
}

export function getPhaseLabel(): string {
  return TIME_PHASES.find((p) => p.key === currentPhase)?.label ?? "白天";
}

/** 指定阶段对应的整屋背景图 */
export function getPhaseImage(phase: TimePhase = currentPhase): string {
  return TIME_PHASES.find((p) => p.key === phase)?.image ?? TIME_PHASES[0].image;
}

/** 订阅阶段变化，返回取消订阅函数 */
export function onPhaseChange(fn: PhaseListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 现实时间流逝一次 */
export function advanceByRealTime(): void {
  virtualMinute += MINUTES_PER_REAL_TICK;
  wrapDay();
  recomputePhase();
}

/** 启动现实时间推进（全局只调一次，见 main.ts） */
export function startRealTimeTicker(): void {
  if (ticker !== undefined) return;
  ticker = window.setInterval(advanceByRealTime, REAL_TICK_MS);
}

/**
 * 首次进入主页面时调用：把时钟重置到 08:00 白天并开始现实时间流逝。
 * startRealTimeTicker 内部已做单例保护，因此从卧室/厨房等场景返回主页面时
 * 再调用也不会重置时间（ticker 已启动即直接返回），保证时间持续流逝。
 */
export function beginGameClock(): void {
  if (ticker !== undefined) return;
  resetTime();
  startRealTimeTicker();
}

/** 调试用：重置到 08:00 白天 */
export function resetTime(): void {
  virtualMinute = START_MINUTE;
  currentPhase = "day";
  listeners.forEach((fn) => fn(currentPhase, currentPhase));
}
