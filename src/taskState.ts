/**
 * taskState.ts — 全局任务清单与完成状态
 * ============================================================
 * HomeScene / RoomDetailScene / TaskScene 共用同一份数据，
 * 在任一场景完成任务后，返回其它场景进度依旧正确。
 *
 * 拆分图约定：把每个任务的详情图放到 public/images/tasks/ 目录，
 * 文件名按下面 image 字段。
 * 没有图片时 TaskScene 会用漂亮的占位卡片代替，不影响流程。
 */

import type { HudTask } from "./GameHUD";

export type TaskPlace = "living" | "kitchen" | "bathroom" | "bedroom" | "market" | "hospital";

export interface TaskInfo {
  /** 任务面板上显示的名字 */
  name: string;
  /** 归属地点，决定「去完成」跳到哪个场景背景 */
  place: TaskPlace;
  /** 拆分图文件名（放 public/images/tasks/ 下） */
  image: string;
  /** 任务页上的一句提示 */
  tip: string;
}

export const TASKS: TaskInfo[] = [
  { name: "连接 Wi-Fi",       place: "living",   image: "wifi-step-01.jpg", tip: "沿着过程图排查路由器，让网络重新连上。" },
  { name: "更换热水器电池",   place: "bathroom", image: "task-02.png", tip: "关掉电源，打开电池盖，换上新电池。" },
  { name: "排查煤气泄漏",     place: "kitchen",  image: "task-03.png", tip: "闻到异味先开窗，检查阀门是否拧紧。" },
  { name: "生熟分区收纳",     place: "kitchen",  image: "task-04.png", tip: "生食放下层、熟食放上层，避免交叉污染。" },
  { name: "清理变质食物",     place: "kitchen",  image: "task-05.png", tip: "翻一翻冰箱，把过期的食物挑出来丢掉。" },
  { name: "疏通下水道",       place: "bathroom", image: "task-06.png", tip: "倒一壶热水，再检查下水口是否被杂物堵住。" },
  { name: "更换损坏灯泡",     place: "bedroom",  image: "task-07.png", tip: "踩稳凳子，拧下坏灯泡，换上同规格的新灯泡。" },
  { name: "处理意外烫伤",     place: "kitchen",  image: "task-09.png", tip: "立刻用流动的冷水冲 15 分钟，别涂偏方。" },
  { name: "检修浴室花洒",     place: "bathroom", image: "task-10.png", tip: "拆下花洒滤网，冲掉水垢再装回去。" },
  { name: "扑灭做饭火情",     place: "kitchen",  image: "task-11.png", tip: "关火盖锅盖隔绝空气，千万别用水浇油锅。" },
  { name: "挑选新鲜水果",     place: "market",   image: "task-12.jpg", tip: "看色泽、闻香气、轻轻按压，挑出最甜的那一个。" },
  { name: "挑选新鲜蔬菜",     place: "market",   image: "task-13.jpg", tip: "叶片挺括、根部湿润的更新鲜。" },
  { name: "医院挂号缴费",     place: "hospital", image: "task-14.png", tip: "带好医保卡，在自助机挂号后按指引缴费。" }
];

/**
 * 完成状态：按任务索引存，模块只加载一次，跨场景切换不会丢。
 * 索引 13 预留给花洒的第二条分支「检修花洒漏水」：它不在 13 项主清单里，
 * 但同样要记完成状态，回到花洒物件时才能把它标成「已完成·查看」，
 * 同时保证另一条分支仍然可选。
 */
const doneFlags: boolean[] = Array.from({ length: TASKS.length + 1 }, () => false);

/** 供旧代码兼容：任务名数组 */
export const LIFE_TASKS: string[] = TASKS.map((t) => t.name);

/** 传给 HUD 的任务快照（副本，避免 HUD 直接改全局状态）；带原始索引供跳转用 */
export function getHudTasks(): HudTask[] {
  return TASKS.map((t, i) => ({ name: t.name, done: doneFlags[i], originIndex: i }));
}

/** 按地点过滤的任务快照：房间/场景内只显示属于该场景的任务，索引仍是全局原始索引 */
export function getHudTasksByPlace(place: TaskPlace): HudTask[] {
  return TASKS
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.place === place)
    .map(({ t, i }) => ({ name: t.name, done: doneFlags[i], originIndex: i }));
}

export function isTaskDone(index: number): boolean {
  return !!doneFlags[index];
}

/** 全部主任务完成后的一次性回调（由 main.ts 注册，用来播通关 CG） */
let allTasksDoneHandler: (() => void) | undefined;
let allTasksDoneFired = false;

export function onAllTasksDone(handler: () => void): void {
  allTasksDoneHandler = handler;
}

export function setTaskDone(index: number, done: boolean): void {
  if (index < 0 || index >= doneFlags.length) return;
  // 时间不再随任务完成推进，只按现实时间连续流逝（见 timeState.ts）
  doneFlags[index] = done;
  // 13 个主任务全部完成（不含索引13的花洒备用分支）时，触发一次通关 CG
  if (!allTasksDoneFired && TASKS.every((_, i) => doneFlags[i])) {
    allTasksDoneFired = true;
    allTasksDoneHandler?.();
  }
}

export function getDoneCount(): number {
  return doneFlags.filter(Boolean).length;
}

/** 地点对应的现成场景背景（拆分图没放时的兜底） */
export function placeBackground(place: TaskPlace): string {
  switch (place) {
    case "kitchen": return "./images/kitchen.png";
    case "bathroom": return "./images/bathroom.jpg";
    case "bedroom": return "./images/bedroom-detail.jpg";
    case "market": return "./images/task-market.png";
    case "hospital": return "./images/task-hospital.png";
    default: return "./images/bedroom.png";
  }
}

/** 地点的中文名，用于占位卡片 */
export function placeLabel(place: TaskPlace): string {
  switch (place) {
    case "kitchen": return "厨房";
    case "bathroom": return "卫生间";
    case "bedroom": return "卧室";
    case "market": return "菜市场";
    case "hospital": return "医院";
    default: return "客厅";
  }
}

/**
 * 菜市场购物篮：记住本次会话挑过哪些果蔬，用于结账时列小票。
 * 模块级状态，跨场景切换不丢；刷新页面重置。
 */
const marketBasket: string[] = [];

/** 把挑中的果蔬记入购物篮（同名去重） */
export function addToBasket(name: string): void {
  if (name && !marketBasket.includes(name)) marketBasket.push(name);
}

/** 购物篮快照（副本，避免外部直接改） */
export function getBasket(): string[] {
  return marketBasket.slice();
}

/** 清空购物篮（结账完成后调用） */
export function clearBasket(): void {
  marketBasket.length = 0;
}

/**
 * 玩法演示标记：进主页面询问是否看「换热水器电池」演示。
 * 用内存标记而非 localStorage：本次页面会话内看过/跳过就不重复弹，
 * 但页面一刷新即重置——所以每次刷新进来都会再问一遍。
 */
let tutorialDone = false;

export function isTutorialDone(): boolean {
  return tutorialDone;
}

export function markTutorialDone(): void {
  tutorialDone = true;
}
