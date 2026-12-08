import { audio } from "./audio";

/**
 * GameHUD.ts — 任务 HUD（DOM 覆盖层 / 真毛玻璃）
 * ============================================================
 * 参考图那种「奶白偏粉 + 重度背景模糊」是 CSS backdrop-filter 效果。
 * Phaser 的 Graphics 没有等价能力，用截图模拟会出现不透明白块，
 * 所以这里用 DOM 覆盖层：效果 100% 一致，且不挑 Phaser 版本。
 *
 * 关键：canvas 用 FIT 模式居中缩放，HUD 必须精确贴合 canvas 的
 * 实际显示矩形（不是铺满 #app），否则窗口缩放时 UI 会和画面错位。
 * 本组件用 ResizeObserver + resize 事件实时同步。
 *
 * 用法（见 HomeScene.createGameUI）：
 *   this.hud = new GameHUD({
 *     canvas: this.game.canvas,
 *     tasks: [{ name: '整理书架', done: false }, ...],
 *     onExit: () => this.showExitConfirm(),
 *     onTaskComplete: (task) => { ...存档... }
 *   });
 *   切场景时 this.hud.destroy();
 */

export interface HudTask {
  name: string;
  done: boolean;
  /** 在全局任务表里的原始索引；按场景过滤列表后仍用它跳转，保证索引不串位 */
  originIndex?: number;
}

export interface ConfirmConfig {
  title?: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  /** 隐藏取消按钮，只留一个确认按钮（如玩法演示的「知道了」） */
  hideCancel?: boolean;
}

/** 右侧工具栏里的一个可点击道具 */
export interface HudToolbarItem {
  id: string;
  label: string;
  /** 图片图标地址（与 emoji 二选一） */
  image?: string;
  /** 文字图标（与 image 二选一） */
  emoji?: string;
  onClick?: () => void;
}

export interface ChoiceConfig {
  title?: string;
  message?: string;
  options: { label: string; icon?: string; onClick?: () => void; disabled?: boolean }[];
}

export interface GameHUDConfig {
  canvas: HTMLCanvasElement;
  questTitle?: string;
  tasks: HudTask[];
  /** 面板初始是否展开，默认 false（收起；点顶部胶囊展开） */
  panelOpen?: boolean;
  /** 模态状态变化：面板展开=true（背景应冻结），收起=false。用于冻结场景输入 */
  onModalChange?: (modal: boolean) => void;
  onExit?: () => void;
  onQuestClick?: () => void;
  /** 点任务行的「去完成」：由场景决定跳转到哪一页（不会自动标记完成） */
  onTaskGo?: (task: HudTask, index: number) => void;
  /** 任务完成后由场景调用（存档 / 同步全局状态） */
  onTaskComplete?: (task: HudTask, index: number, done: number, total: number) => void;
  /** 底部主按钮（任务详情页的「完成任务」）；不传则不显示 */
  actionButton?: { text: string; onClick: () => void };
  /** 右下角「去结账」按钮（菜市场用）；不传则不显示 */
  checkoutButton?: { text: string; onClick: () => void };
  /** 右侧工具栏道具（如医院挂号凭证）；需配合 setToolbarItem 动态增删 */
  toolbarItems?: HudToolbarItem[];
  /** 点右侧工具栏道具 */
  onToolItemClick?: (id: string) => void;
  /** 把工具栏道具拖到画布某处松手：传入相对画布的像素坐标，返回 true 表示场景已接受 */
  onToolItemDrop?: (id: string, x: number, y: number) => boolean;
  /** 拖错位置时提示；不传沿用医院场景的「要拖到药房窗口才行。」 */
  toolDropMissText?: string;
}

const STYLE_ID = "game-hud-styles";

/**
 * 玩家是否点过工具栏道具（模块级，跨场景保留；刷新页面重置）。
 * 没点过时工具栏显示「放大缩小」提醒动画，点过一次后永久不再提醒。
 */
let toolbarEverClicked = false;

/** 调试用：重置首次提醒（下次显示工具栏会重新播放动画） */
export function resetToolbarReminder(): void {
  toolbarEverClicked = false;
}

/* 与参考图逐项对齐后固定下来的值，勿随意改 */
const CSS = `
.ghud{position:absolute;inset:0;container-type:inline-size;pointer-events:none;user-select:none;color:#4A3020;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;z-index:50}
.ghud *{box-sizing:border-box}
.ghud button{font-family:inherit}
.ghud__glass{background:linear-gradient(160deg,rgba(255,248,240,.44),rgba(246,230,214,.48));border:1px solid rgba(255,252,246,.6);box-shadow:0 3px 12px rgba(110,80,55,.10);backdrop-filter:blur(14px) saturate(1.05);-webkit-backdrop-filter:blur(14px) saturate(1.05)}
.ghud__back{position:absolute;top:4.6%;left:1.5%;width:3cqw;height:3cqw;border-radius:50%;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;pointer-events:auto;transition:transform .15s;z-index:24}
.ghud__back svg{width:1.4cqw;height:1.4cqw;stroke:#4A3020;stroke-width:2.6;fill:none;stroke-linecap:round;stroke-linejoin:round}
.ghud__back:hover{transform:scale(1.06)}
/* 右上角音乐开关 */
.ghud__sound{position:absolute;top:4.6%;right:1.5%;width:3cqw;height:3cqw;border-radius:50%;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;pointer-events:auto;transition:transform .15s;z-index:24}
.ghud__sound svg{width:1.5cqw;height:1.5cqw;stroke:#4A3020;stroke-width:2.2;fill:none;stroke-linecap:round;stroke-linejoin:round}
.ghud__sound:hover{transform:scale(1.08)}
.ghud__sound.is-muted{opacity:.55}
/* 音乐按钮弹出的音量面板 */
.ghud__volpanel{position:absolute;top:9%;right:1.5%;width:16cqw;padding:.9cqw 1.1cqw 1.1cqw;border-radius:14px;display:none;flex-direction:column;gap:.7cqw;pointer-events:auto;z-index:26}
.ghud__volpanel.is-open{display:flex}
.ghud__voltitle{font-size:.95cqw;font-weight:600;color:#5A4030;display:flex;align-items:center;justify-content:space-between}
.ghud__voltoggle{border:1px solid rgba(122,92,66,.5);background:rgba(255,251,246,.75);color:#5A4030;border-radius:999px;font-size:.78cqw;padding:.2cqw .7cqw;cursor:pointer}
.ghud__volrow{display:flex;align-items:center;gap:.6cqw}
.ghud__vollabel{font-size:.85cqw;color:#5A4030;min-width:2.4cqw;flex:none}
.ghud__volrange{flex:1;-webkit-appearance:none;appearance:none;height:.45cqw;border-radius:999px;background:rgba(120,90,66,.3);outline:none;cursor:pointer}
.ghud__volrange::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:1.25cqw;height:1.25cqw;border-radius:50%;background:#A8704A;border:2px solid #FFF6EC;box-shadow:0 1px 4px rgba(90,60,40,.3);cursor:pointer}
.ghud__volrange::-moz-range-thumb{width:1.25cqw;height:1.25cqw;border-radius:50%;background:#A8704A;border:2px solid #FFF6EC;box-shadow:0 1px 4px rgba(90,60,40,.3);cursor:pointer;box-sizing:border-box}
.ghud__volnum{font-size:.82cqw;color:#6A4A32;min-width:2.6cqw;text-align:right;font-variant-numeric:tabular-nums}
.ghud__quest{position:absolute;top:3.2%;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:.5cqw;width:15.5cqw;height:3.0cqw;padding:0 .9cqw;border-radius:999px;cursor:pointer;pointer-events:auto;transition:transform .18s;z-index:23}
.ghud__quest:hover{transform:translateX(-50%) translateY(-2px)}
.ghud__quest-title{font-size:1.05cqw;font-weight:500;white-space:nowrap}
.ghud__quest-track{flex:1;min-width:2.5cqw;height:.5cqw;border-radius:999px;background:rgba(120,90,66,.35);overflow:hidden}
.ghud__quest-fill{width:0;height:100%;border-radius:999px;background:#A8704A;transition:width .4s}
.ghud__quest-count{font-size:1.05cqw;font-weight:500;white-space:nowrap}
.ghud__panel{position:absolute;top:10.5%;left:50%;transform:translateX(-50%);width:24.5cqw;padding:.8cqw 1cqw .9cqw;border-radius:12px;background:linear-gradient(170deg,rgba(240,242,242,.58) 0%,rgba(250,234,220,.60) 48%,rgba(236,210,188,.62) 100%);border:1px solid rgba(255,252,246,.72);box-shadow:0 6px 18px rgba(90,70,50,.12);backdrop-filter:blur(18px) saturate(1.05);-webkit-backdrop-filter:blur(18px) saturate(1.05);pointer-events:auto;z-index:23}
.ghud__row{display:flex;align-items:center;gap:.55cqw;height:2.5cqw;font-size:.88cqw;font-weight:400;border-top:1px solid rgba(120,92,66,.28)}
.ghud__row:first-child{border-top:none}
.ghud__tick{width:1.1cqw;height:1.1cqw;border-radius:50%;flex:none;border:1.3px solid rgba(110,80,56,.7);display:flex;align-items:center;justify-content:center;font-size:.85cqw;color:#fff;font-weight:700}
.ghud__row.is-done .ghud__tick{background:#9A6846;border-color:#9A6846}
.ghud__row.is-done .ghud__name{text-decoration:line-through;color:#8A705A;opacity:.8}
.ghud__taskbtn{margin-left:auto;font-size:.8cqw;padding:.18cqw .6cqw;border-radius:999px;border:1px solid rgba(122,92,66,.55);background:rgba(255,251,246,.72);color:#5A4030;cursor:pointer;box-shadow:0 1px 2px rgba(90,60,40,.06);white-space:nowrap}
.ghud__taskbtn:hover{background:rgba(255,255,252,.9)}
.ghud__row.is-done .ghud__taskbtn{opacity:.78}
/* 底部主按钮（任务页「完成任务」） */
.ghud__action{position:absolute;left:50%;bottom:6.5%;transform:translateX(-50%);font-size:1.25cqw;padding:.62cqw 2.4cqw;border-radius:999px;border:1px solid rgba(150,100,68,.8);background:linear-gradient(180deg,rgba(255,250,242,.92),rgba(238,214,192,.92));color:#5A3E2A;cursor:pointer;pointer-events:auto;box-shadow:0 6px 18px rgba(90,60,40,.18);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:transform .15s,filter .15s;white-space:nowrap}
.ghud__action:hover{transform:translateX(-50%) translateY(-2px);filter:brightness(1.04)}
/* 右下角「去结账」按钮（菜市场购物篮有东西时显示） */
.ghud__checkout{position:absolute;right:2%;bottom:8%;font-size:1.2cqw;padding:.7cqw 1.9cqw;border-radius:999px;border:1px solid rgba(150,100,68,.85);background:linear-gradient(180deg,rgba(255,247,232,.96),rgba(240,202,160,.95));color:#5A3E2A;cursor:pointer;pointer-events:auto;box-shadow:0 8px 22px rgba(90,60,40,.26);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:transform .15s,filter .15s;white-space:nowrap;z-index:13;display:none}
.ghud__checkout:hover{transform:translateY(-2px) scale(1.03);filter:brightness(1.05)}
.ghud__toast{position:absolute;left:50%;top:90%;transform:translate(-50%,-12px);background:rgba(88,88,88,.5);color:#FFF8EE;border:1px solid rgba(255,255,255,.14);box-shadow:0 4px 14px rgba(40,40,40,.12);font-size:1.3cqw;padding:.6cqw 1.1cqw;border-radius:999px;opacity:0;transition:opacity .28s,transform .28s;pointer-events:none;white-space:nowrap}
.ghud__toast.is-show{opacity:1;transform:translate(-50%,0)}
/* 右侧工具栏：像解谜游戏的道具栏，放整张挂号凭证缩略图，不放大 */
.ghud__toolbar{position:absolute;right:1.5%;top:30%;display:flex;flex-direction:column;gap:1.15cqw;pointer-events:none;z-index:12}
/* 首次引导：玩家还没点过工具栏时，整个工具栏缓缓放大缩小吸引注意（右缘锚定，不往画面里挤） */
.ghud__toolbar.is-remind{animation:ghud-toolbar-remind 1.6s ease-in-out 1.2s infinite;transform-origin:right center}
@keyframes ghud-toolbar-remind{0%,100%{transform:scale(1)}50%{transform:scale(1.18)}}
.ghud__toolbar.is-compact{display:grid;grid-template-columns:repeat(2,4.6cqw);gap:.55cqw;top:22%;right:1.2%}
.ghud__toolbar.is-compact .ghud__toolitem{width:4.6cqw;padding:.35cqw .25cqw .4cqw;gap:.15cqw;border-radius:10px}
.ghud__toolbar.is-compact .ghud__toolitem-img{width:4.1cqw;height:3.9cqw}
.ghud__toolbar.is-compact .ghud__toolitem-emoji{font-size:3cqw;line-height:3.9cqw;height:3.9cqw}
.ghud__toolbar.is-compact .ghud__toolitem-label{font-size:.85cqw}
/* 空暂存栏：取食/放回步骤一开始就把空工具栏画出来，让玩家知道往哪拖 */
.ghud__toolbar.is-placeholder{width:7cqw;min-height:9cqw;padding:.7cqw .5cqw;border-radius:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.5cqw;background:linear-gradient(160deg,rgba(255,248,240,.55),rgba(246,228,212,.5));border:1.5px dashed rgba(160,120,88,.62);box-shadow:0 4px 14px rgba(110,80,55,.10);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.ghud__toolbar.is-placeholder .ghud__toolbar-ph{display:flex;flex-direction:column;align-items:center;gap:.35cqw;color:#7A604C}
.ghud__toolbar-ph-icon{font-size:2.4cqw;line-height:1;opacity:.62}
.ghud__toolbar-ph-text{font-size:.95cqw;text-align:center;line-height:1.25;white-space:normal}
.ghud__toolbar.is-placeholder.is-compact{width:auto;min-height:auto}
.ghud__toolitem{width:7cqw;padding:.6cqw .6cqw .65cqw;border-radius:14px;display:flex;flex-direction:column;align-items:center;gap:.42cqw;cursor:pointer;pointer-events:auto;color:#5A4058;background:linear-gradient(160deg,rgba(255,248,240,.62),rgba(246,228,212,.60));border:1px solid rgba(255,252,246,.72);box-shadow:0 4px 14px rgba(110,80,55,.14);backdrop-filter:blur(12px) saturate(1.05);-webkit-backdrop-filter:blur(12px) saturate(1.05);transition:transform .16s,box-shadow .16s}
.ghud__toolitem:hover{transform:translateY(-3px) scale(1.04);box-shadow:0 8px 20px rgba(110,80,55,.22)}
.ghud__toolitem.is-pulse{animation:ghud-tool-pulse 1.3s ease-in-out infinite}
@keyframes ghud-tool-pulse{0%,100%{box-shadow:0 4px 14px rgba(110,80,55,.14)}50%{box-shadow:0 0 0 .45cqw rgba(239,164,106,.55),0 6px 18px rgba(110,80,55,.24)}}
.ghud__toolitem-img{width:5.8cqw;height:6.6cqw;object-fit:contain;object-position:center;image-rendering:auto;pointer-events:none}
.ghud__toolitem-emoji{font-size:4.8cqw;line-height:6.6cqw;height:6.6cqw}
.ghud__toolitem-label{font-size:1.1cqw;white-space:nowrap;font-weight:500;pointer-events:none}
.ghud__toolitem.is-dragging{opacity:.35}
/* 拖拽时跟随指针的道具缩略图 */
.ghud__drag{position:absolute;z-index:60;pointer-events:none;display:flex;align-items:center;justify-content:center;width:8cqw;height:9cqw;transform:translate(-50%,-50%) rotate(-5deg) scale(1.06);filter:drop-shadow(0 6px 12px rgba(70,48,30,.28))}
.ghud__drag img{width:100%;height:100%;object-fit:contain}
.ghud__modal{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(46,32,22,.26);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);pointer-events:auto;z-index:20}
.ghud__modal.is-open{display:flex}
.ghud__dialog{position:relative;width:31cqw;padding:2.2cqw 2.4cqw 1.9cqw;border-radius:16px;background:linear-gradient(170deg,rgba(252,248,242,.94) 0%,rgba(250,235,221,.95) 50%,rgba(238,214,192,.96) 100%);border:1px solid rgba(255,253,248,.9);box-shadow:0 14px 44px rgba(70,48,30,.26);text-align:center;transform:translateY(8px) scale(.98);opacity:0;transition:transform .22s ease,opacity .22s ease}
.ghud__modal.is-open .ghud__dialog{transform:translateY(0) scale(1);opacity:1}
/* 弹窗右上角关闭叉号 */
.ghud__dlgclose{position:absolute;top:.7cqw;right:.7cqw;width:1.9cqw;height:1.9cqw;display:flex;align-items:center;justify-content:center;padding:0;border-radius:50%;border:1px solid rgba(122,92,66,.42);background:rgba(255,252,247,.7);color:#7A5A42;cursor:pointer;transition:transform .15s,background .15s}
.ghud__dlgclose svg{width:1cqw;height:1cqw;stroke:#7A5A42;stroke-width:2.4;fill:none;stroke-linecap:round}
.ghud__dlgclose:hover{transform:scale(1.1);background:rgba(255,255,253,.95)}
.ghud__dialog-title{font-size:1.7cqw;font-weight:500;color:#5A3E2A;margin:0 0 .6cqw}
.ghud__dialog-msg{font-size:1.12cqw;color:#8A6A50;margin:0 0 1.9cqw;white-space:pre-line;line-height:1.7}
.ghud__dialog-actions{display:flex;gap:1.1cqw;justify-content:center}
.ghud__dlgbtn{font-size:1.1cqw;padding:.6cqw 1.7cqw;border-radius:999px;cursor:pointer;border:1px solid rgba(122,92,66,.5);background:rgba(255,252,247,.82);color:#6A4A34;transition:transform .15s,background .15s}
.ghud__dlgbtn:hover{transform:translateY(-2px);background:rgba(255,255,253,.96)}
.ghud__dlgbtn--primary{border-color:rgba(122,92,66,.5);background:rgba(255,252,247,.82);font-weight:400}
/* 选项列表对话框（如菜市场选蔬菜） */
.ghud__choices{display:grid;grid-template-columns:repeat(3,1fr);gap:.8cqw;margin:.4cqw 0 .5cqw}
.ghud__choice{font-size:1.05cqw;padding:.85cqw .4cqw;border-radius:12px;cursor:pointer;border:1px solid rgba(122,92,66,.45);background:rgba(255,252,247,.86);color:#6A4A34;transition:transform .15s,background .15s,box-shadow .15s;display:flex;flex-direction:column;align-items:center;gap:.35cqw}
.ghud__choice:hover:not(:disabled){transform:translateY(-2px);background:rgba(255,255,253,.98);box-shadow:0 4px 12px rgba(90,60,40,.12)}
.ghud__choice:disabled{opacity:.42;cursor:not-allowed}
.ghud__choice-icon{font-size:1.9cqw;line-height:1}
.ghud__choice-name{font-size:.95cqw;white-space:nowrap}
.ghud__choice-soon{font-size:.75cqw;color:#A88A70}
/* 底部对话框：奶油白水彩纸感 + 大圆角 + 柔和浮影（绘本风） */
.ghud__dlgbar-veil{position:absolute;inset:0;display:block;z-index:21;pointer-events:none;background:rgba(96,80,56,.06);opacity:0;visibility:hidden;transition:opacity .26s ease,visibility .26s}
.ghud__dlgbar-veil.is-open{opacity:1;visibility:visible;pointer-events:auto}
.ghud__dlgbar{position:absolute;left:6%;bottom:4%;width:88%;min-height:9cqw;padding:1.4cqw 1.8cqw 1.5cqw;border-radius:26px;background:linear-gradient(160deg,rgba(255,253,246,.9),rgba(250,245,232,.87));border:1px solid rgba(164,186,150,.72);box-shadow:0 14px 46px rgba(112,92,64,.2),inset 0 0 0 .3cqw rgba(255,255,255,.42);backdrop-filter:blur(13px);-webkit-backdrop-filter:blur(13px);pointer-events:none;display:flex;gap:1.4cqw;align-items:flex-start;z-index:22;visibility:hidden;opacity:0;transform:translateY(26px) scale(.975);transition:transform .42s cubic-bezier(.22,1,.36,1),opacity .32s ease,visibility .42s}
.ghud__dlgbar.is-open{visibility:visible;pointer-events:auto;transform:translateY(0) scale(1);opacity:1}
/* 名牌→文字→选项依次淡入，避免整块同时跳出 */
.ghud__dlgbar-avatar,.ghud__dlgbar-speaker,.ghud__dlgbar-text,.ghud__dlgbar-options{opacity:0;transition:opacity .3s ease,transform .34s cubic-bezier(.22,1,.36,1)}
.ghud__dlgbar-avatar,.ghud__dlgbar-text,.ghud__dlgbar-options{transform:translateY(9px)}
.ghud__dlgbar.is-open .ghud__dlgbar-avatar{opacity:1;transform:translateY(0);transition-delay:.04s}
.ghud__dlgbar.is-open .ghud__dlgbar-speaker{opacity:1;transition-delay:.10s}
.ghud__dlgbar.is-open .ghud__dlgbar-text{opacity:1;transform:translateY(0);transition-delay:.16s}
.ghud__dlgbar.is-open .ghud__dlgbar-options{opacity:1;transform:translateY(0);transition-delay:.22s}
/* 从挑选页返回：对话框直接固定显示，不重播入场动画 */
.ghud__dlgbar.is-instant,.ghud__dlgbar-veil.is-instant{transition:none!important}
.ghud__dlgbar.is-instant{transform:none!important;opacity:1!important}
.ghud__dlgbar.is-instant .ghud__dlgbar-avatar,.ghud__dlgbar.is-instant .ghud__dlgbar-speaker,.ghud__dlgbar.is-instant .ghud__dlgbar-text,.ghud__dlgbar.is-instant .ghud__dlgbar-options{opacity:1!important;transform:none!important;transition:none!important;transition-delay:0s!important}
/* 左侧圆形头像 */
.ghud__dlgbar-avatar{width:5.4cqw;height:5.4cqw;flex:0 0 auto;border-radius:50%;background-size:cover;background-position:center;background-image:url('../images/auntie-avatar.png');border:.22cqw solid rgba(168,196,150,.92);box-shadow:0 4px 14px rgba(90,70,50,.18)}
.ghud__dlgbar-main{flex:1;min-width:0}
/* 叶子形状名牌 */
.ghud__dlgbar-speaker{display:inline-block;font-size:1cqw;color:#4A6B47;letter-spacing:.08cqw;padding:.25cqw 1.1cqw;margin:0 0 .45cqw;background:rgba(214,233,204,.92);border:1px solid rgba(150,180,138,.8);border-radius:100% 10px 100% 10px;transform:rotate(-2deg);font-family:"Yuanti SC","幼圆","YouYuan","Microsoft YaHei",sans-serif}
.ghud__dlgbar-text{font-size:1.2cqw;color:#5A4632;margin:0 0 1cqw;line-height:1.5;letter-spacing:.02cqw;font-family:"Yuanti SC","幼圆","YouYuan","Microsoft YaHei",sans-serif}
.ghud__dlgbar-options{display:flex;flex-wrap:wrap;gap:.6cqw}
.ghud__dlgbar-opt{font-size:1cqw;padding:.45cqw 1.1cqw;border-radius:999px;cursor:pointer;border:1px solid rgba(143,175,128,.82);background:rgba(236,244,230,.94);color:#3F633F;font-family:"Yuanti SC","幼圆","YouYuan","Microsoft YaHei",sans-serif;transition:transform .16s,background .16s,box-shadow .16s;display:inline-flex;align-items:center;gap:.35cqw}
.ghud__dlgbar-opt:hover:not(:disabled){transform:translateY(-2px) scale(1.06);background:rgba(219,238,208,.98);box-shadow:0 4px 12px rgba(100,130,80,.22)}
.ghud__dlgbar-opt:disabled{opacity:.48;cursor:not-allowed}
.ghud__dlgbar-opt-icon{font-size:1.25cqw;line-height:1}
/* 主页面独白专用变体：奶白暖粉 + 木色描边，和主场景同一套语言。
   只给 variant:"living" 的调用加类，菜市场等场景沿用上面的默认样式，互不影响。 */
/* 尺寸完全沿用默认对话框（left 6% / width 88% / min-height 9cqw / padding 1.4 1.8 1.5 / radius 26），只换配色 */
.ghud__dlgbar--living{padding:1.4cqw 1.8cqw 1.5cqw;border-radius:26px;background:linear-gradient(160deg,rgba(255,251,245,.92),rgba(250,234,218,.88));border:1px solid rgba(186,142,106,.58);box-shadow:0 14px 46px rgba(112,78,50,.18),inset 0 0 0 .3cqw rgba(255,255,255,.5)}
.ghud__dlgbar--living .ghud__dlgbar-text{font-size:1.2cqw;color:#6B4A32;margin:0 0 1cqw;letter-spacing:.02cqw;font-family:"PingFang SC","Microsoft YaHei",sans-serif}
.ghud__dlgbar--living .ghud__dlgbar-opt{font-size:1cqw;padding:.45cqw 1.1cqw;border:1px solid rgba(168,120,84,.6);background:linear-gradient(180deg,rgba(255,252,247,.95),rgba(243,224,207,.95));color:#6A4A34;font-family:"PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 2px 8px rgba(110,80,55,.10)}
.ghud__dlgbar--living .ghud__dlgbar-opt:hover:not(:disabled){background:linear-gradient(180deg,rgba(255,255,252,.98),rgba(248,232,216,.98));border-color:rgba(150,100,68,.8);box-shadow:0 4px 12px rgba(120,84,56,.18)}
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function esc(value: string): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  return value.replace(/[&<>"]/g, (c) => map[c] ?? c);
}

export default class GameHUD {
  private readonly canvas: HTMLCanvasElement;
  private readonly root: HTMLDivElement;
  private readonly el: {
    fill: HTMLElement;
    count: HTMLElement;
    panel: HTMLElement;
    rows: HTMLElement;
    toast: HTMLElement;
    action: HTMLElement;
    checkout: HTMLElement;
    modal: HTMLElement;
    dlgTitle: HTMLElement;
    dlgMsg: HTMLElement;
    dlgActions: HTMLElement;
    choices: HTMLElement;
    dlgCancel: HTMLElement;
    dlgConfirm: HTMLElement;
    dlgbar: HTMLElement;
    dlgbarVeil: HTMLElement;
    dlgbarAvatar: HTMLElement;
    dlgbarSpeaker: HTMLElement;
    dlgbarText: HTMLElement;
    dlgbarOptions: HTMLElement;
    toolbar: HTMLElement;
    volpanel: HTMLElement;
    volrange: HTMLInputElement;
    volnum: HTMLElement;
    sfxrange: HTMLInputElement;
    sfxnum: HTMLElement;
    voltoggle: HTMLElement;
  };
  private volOpen = false;
  private tasks: HudTask[];
  private readonly onExit: () => void;
  private readonly onQuestClick: () => void;
  private readonly onTaskGo: (task: HudTask, index: number) => void;
  private readonly onModalChange: (modal: boolean) => void;
  private readonly onTaskComplete: (task: HudTask, index: number, done: number, total: number) => void;
  private readonly actionButton?: { text: string; onClick: () => void };
  private readonly checkoutButton?: { text: string; onClick: () => void };
  private readonly onToolItemClick: (id: string) => void;
  private readonly onToolItemDrop?: (id: string, x: number, y: number) => boolean;
  private toolDropMissText: string;
  private toolbarItems: HudToolbarItem[];
  /** 空暂存栏：取食/放回步骤即使没有道具也常显一个空容器 */
  private toolbarPlaceholder: string | null = null;
  private dragId: string | null = null;
  private dragEl: HTMLElement | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = false;
  private suppressToolClick = false;
  private toastTimer: number | undefined;
  private panelOpen: boolean;
  private confirmOpen = false;
  private choiceOpen = false;
  private dlgbarOpen = false;
  private dlgOnConfirm: () => void = () => {};
  private dlgOnCancel: () => void = () => {};
  private currentChoices: ChoiceConfig["options"] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly handleResize: () => void;
  private readonly handleDragMove: (e: PointerEvent) => void;
  private readonly handleDragUp: (e: PointerEvent) => void;
  /** 任务面板展开时，点击面板与胶囊以外的地方自动收起 */
  private readonly handleOutsidePanel: (e: MouseEvent) => void;

  constructor(config: GameHUDConfig) {
    ensureStyles();
    this.canvas = config.canvas;
    // 必须保留 originIndex：场景内任务列表按地点过滤后，按钮索引不再是全局任务索引
    this.tasks = config.tasks.map((t) => ({
      name: t.name,
      done: !!t.done,
      originIndex: t.originIndex
    }));
    this.onExit = config.onExit ?? (() => {});
    this.onQuestClick = config.onQuestClick ?? (() => {});
    this.onTaskGo = config.onTaskGo ?? (() => {});
    this.onTaskComplete = config.onTaskComplete ?? (() => {});
    this.onModalChange = config.onModalChange ?? (() => {});
    this.actionButton = config.actionButton;
    this.checkoutButton = config.checkoutButton;
    this.onToolItemClick = config.onToolItemClick ?? (() => {});
    this.onToolItemDrop = config.onToolItemDrop;
    this.toolDropMissText = config.toolDropMissText ?? "要拖到药房窗口才行。";
    this.toolbarItems = (config.toolbarItems ?? []).map((t) => ({ ...t }));
    this.panelOpen = config.panelOpen ?? false;

    /* 挂到 canvas 的父容器（#app），作为覆盖层 */
    const parent = this.canvas.parentElement ?? document.body;
    if (getComputedStyle(parent).position === "static") parent.style.position = "relative";

    const root = document.createElement("div");
    root.className = "ghud";
    root.innerHTML =
      '<button class="ghud__back ghud__glass" type="button" aria-label="返回" data-act="back">' +
        '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>' +
      "</button>" +
      '<button class="ghud__sound ghud__glass" type="button" aria-label="音乐设置" data-act="sound">' +
        '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>' +
      "</button>" +
      '<div class="ghud__volpanel ghud__glass" data-el="volpanel">' +
        '<div class="ghud__voltitle"><span>声音设置</span>' +
          '<button class="ghud__voltoggle" type="button" data-act="voltoggle">关闭</button></div>' +
        '<div class="ghud__volrow">' +
          '<span class="ghud__vollabel">音乐</span>' +
          '<input class="ghud__volrange" type="range" min="0" max="100" value="50" data-el="volrange" aria-label="音乐音量">' +
          '<span class="ghud__volnum" data-el="volnum">50%</span>' +
        '</div>' +
        '<div class="ghud__volrow">' +
          '<span class="ghud__vollabel">音效</span>' +
          '<input class="ghud__volrange" type="range" min="0" max="100" value="100" data-el="sfxrange" aria-label="音效音量">' +
          '<span class="ghud__volnum" data-el="sfxnum">100%</span>' +
        '</div>' +
      '</div>' +
      '<div class="ghud__quest ghud__glass" data-act="quest">' +
        '<span class="ghud__quest-title">' + esc(config.questTitle ?? "整理房间") + "</span>" +
        '<div class="ghud__quest-track"><div class="ghud__quest-fill" data-el="fill"></div></div>' +
        '<span class="ghud__quest-count" data-el="count"></span>' +
      "</div>" +
      '<div class="ghud__panel" data-el="panel">' +
        '<div data-el="rows"></div>' +
      "</div>" +
      '<div class="ghud__toast" data-el="toast"></div>' +
      '<div class="ghud__toolbar" data-el="toolbar"></div>' +
      (config.actionButton
        ? '<button class="ghud__action" type="button" data-act="action">' + esc(config.actionButton.text) + "</button>"
        : "") +
      (config.checkoutButton
        ? '<button class="ghud__checkout" type="button" data-act="checkout">' + esc(config.checkoutButton.text) + "</button>"
        : "") +
      '<div class="ghud__dlgbar-veil" data-el="dlgbarVeil" data-act="dlgbarVeil"></div>' +
      '<div class="ghud__dlgbar" data-el="dlgbar">' +
        '<div class="ghud__dlgbar-avatar" data-el="dlgbarAvatar"></div>' +
        '<div class="ghud__dlgbar-main">' +
          '<div class="ghud__dlgbar-speaker" data-el="dlgbarSpeaker"></div>' +
          '<div class="ghud__dlgbar-text" data-el="dlgbarText"></div>' +
          '<div class="ghud__dlgbar-options" data-el="dlgbarOptions"></div>' +
        "</div>" +
      "</div>" +
      '<div class="ghud__modal" data-el="modal">' +
        '<div class="ghud__dialog">' +
          '<button class="ghud__dlgclose" type="button" aria-label="关闭" data-act="dlgClose">' +
            '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
          "</button>" +
          '<div class="ghud__dialog-title" data-el="dlgTitle"></div>' +
          '<div class="ghud__dialog-msg" data-el="dlgMsg"></div>' +
          '<div class="ghud__choices" data-el="choices"></div>' +
          '<div class="ghud__dialog-actions" data-el="dlgActions">' +
            '<button class="ghud__dlgbtn" type="button" data-act="dlgCancel"></button>' +
            '<button class="ghud__dlgbtn ghud__dlgbtn--primary" type="button" data-act="dlgConfirm"></button>' +
          "</div>" +
        "</div>" +
      "</div>";
    parent.appendChild(root);
    this.root = root;
    this.el = {
      fill: root.querySelector('[data-el="fill"]') as HTMLElement,
      count: root.querySelector('[data-el="count"]') as HTMLElement,
      panel: root.querySelector('[data-el="panel"]') as HTMLElement,
      rows: root.querySelector('[data-el="rows"]') as HTMLElement,
      toast: root.querySelector('[data-el="toast"]') as HTMLElement,
      toolbar: root.querySelector('[data-el="toolbar"]') as HTMLElement,
      action: root.querySelector('[data-act="action"]') as HTMLElement,
      checkout: root.querySelector('[data-act="checkout"]') as HTMLElement,
      modal: root.querySelector('[data-el="modal"]') as HTMLElement,
      dlgTitle: root.querySelector('[data-el="dlgTitle"]') as HTMLElement,
      dlgMsg: root.querySelector('[data-el="dlgMsg"]') as HTMLElement,
      dlgActions: root.querySelector('[data-el="dlgActions"]') as HTMLElement,
      choices: root.querySelector('[data-el="choices"]') as HTMLElement,
      dlgCancel: root.querySelector('[data-act="dlgCancel"]') as HTMLElement,
      dlgConfirm: root.querySelector('[data-act="dlgConfirm"]') as HTMLElement,
      dlgbar: root.querySelector('[data-el="dlgbar"]') as HTMLElement,
      dlgbarVeil: root.querySelector('[data-el="dlgbarVeil"]') as HTMLElement,
      dlgbarAvatar: root.querySelector('[data-el="dlgbarAvatar"]') as HTMLElement,
      dlgbarSpeaker: root.querySelector('[data-el="dlgbarSpeaker"]') as HTMLElement,
      dlgbarText: root.querySelector('[data-el="dlgbarText"]') as HTMLElement,
      dlgbarOptions: root.querySelector('[data-el="dlgbarOptions"]') as HTMLElement,
      volpanel: root.querySelector('[data-el="volpanel"]') as HTMLElement,
      volrange: root.querySelector('[data-el="volrange"]') as HTMLInputElement,
      volnum: root.querySelector('[data-el="volnum"]') as HTMLElement,
      sfxrange: root.querySelector('[data-el="sfxrange"]') as HTMLInputElement,
      sfxnum: root.querySelector('[data-el="sfxnum"]') as HTMLElement,
      voltoggle: root.querySelector('[data-act="voltoggle"]') as HTMLElement
    };
    // 初始收起：面板不显示，点顶部胶囊再展开
    this.el.panel.style.display = this.panelOpen ? "" : "none";

    /* 事件委托：返回 / 胶囊显隐 / 完成任务 */
    /* 工具栏道具：按住小拖一段距离进入拖拽，松手交回场景判定 */
    root.addEventListener("pointerdown", (e) => {
      if (!this.onToolItemDrop) return;
      const btn = (e.target as HTMLElement).closest('[data-act="toolitem"]') as HTMLElement | null;
      if (!btn) return;
      this.markToolbarClicked();
      this.dragId = btn.dataset.id ?? "";
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragMoved = false;
    });

    this.handleDragMove = (e) => {
      if (!this.dragId || !this.onToolItemDrop) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (!this.dragMoved && Math.hypot(dx, dy) < 8) return;
      if (!this.dragMoved) {
        this.dragMoved = true;
        const item = this.toolbarItems.find((t) => t.id === this.dragId);
        if (!item) { this.dragId = null; return; }
        const ghost = document.createElement("div");
        ghost.className = "ghud__drag";
        ghost.innerHTML = item.image
          ? '<img src="' + esc(item.image) + '" alt="">'
          : '<span>' + esc(item.emoji ?? "🧾") + "</span>";
        this.root.appendChild(ghost);
        this.dragEl = ghost;
        const btn = Array.from(this.el.toolbar.querySelectorAll("button")).find(
          (b) => (b as HTMLElement).dataset.id === this.dragId
        ) as HTMLElement | undefined;
        btn?.classList.add("is-dragging");
      }
      const cr = this.canvas.getBoundingClientRect();
      if (this.dragEl) {
        this.dragEl.style.left = e.clientX - cr.left + "px";
        this.dragEl.style.top = e.clientY - cr.top + "px";
      }
    };

    this.handleDragUp = (e) => {
      if (!this.dragId) return;
      const id = this.dragId;
      const moved = this.dragMoved;
      this.dragEl?.remove();
      this.dragEl = null;
      this.dragId = null;
      this.dragMoved = false;
      this.el.toolbar.querySelectorAll(".is-dragging").forEach((el) => el.classList.remove("is-dragging"));
      if (!moved || !this.onToolItemDrop) return;
      // 拖拽结束会紧跟着派发一次 click，先压住它
      this.suppressToolClick = true;
      window.setTimeout(() => (this.suppressToolClick = false), 0);
      const cr = this.canvas.getBoundingClientRect();
      const accepted = this.onToolItemDrop(id, e.clientX - cr.left, e.clientY - cr.top);
      if (!accepted) this.showToast(this.toolDropMissText);
    };
    window.addEventListener("pointermove", this.handleDragMove);
    window.addEventListener("pointerup", this.handleDragUp);
    window.addEventListener("pointercancel", this.handleDragUp);

    // 面板展开后点旁边（含 Phaser 画布）即可收起，不必再点任务列表胶囊
    this.handleOutsidePanel = (e: MouseEvent) => {
      if (!this.panelOpen) return;
      const t = e.target as HTMLElement;
      if (t.closest && (t.closest(".ghud__panel") || t.closest(".ghud__quest"))) return;
      this.setPanelOpen(false);
    };
    window.addEventListener("pointerdown", this.handleOutsidePanel);

    root.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;

      // 刚刚拖拽结束，忽略这一次 click，避免又触发点道具
      if (this.suppressToolClick) { e.stopPropagation(); return; }
      audio.play("click");

      // 底部对话条打开时：对话条自身 + 任务胶囊/任务面板仍可用，其余忽略。
      // （任务面板 z-index 已提到遮罩之上，这里放行事件，否则点「去完成」没反应）
      if (this.dlgbarOpen) {
        const el = target.closest("[data-act]") as HTMLElement | null;
        const act = el?.dataset.act;
        // 点对话框以外的空白处关闭；点选项才触发选择
        if (act === "dlgbarVeil") this.dismissDlgbar();
        else if (act === "dlgbarOpt" && el) {
          const index = parseInt(el.dataset.index ?? "-1", 10);
          const opts = this.currentChoices;
          if (opts[index] && !opts[index].disabled) this.hideDlgbar(index);
        } else if (act === "back") {
          // 对话框打开时返回按钮也要直接生效，不用先点空白关闭弹窗
          e.stopPropagation();
          this.onExit();
        } else if (act === "quest") {
          e.stopPropagation();
          this.togglePanel();
          this.onQuestClick();
        } else if (act === "task" && el) {
          e.stopPropagation();
          const i = parseInt(el.dataset.index ?? "0", 10);
          const t = this.tasks[i];
          if (t) this.onTaskGo(t, t.originIndex ?? i);
        }
        return;
      }

      // 确认框 / 选项框打开时，只响应弹窗内部，其它 HUD 一律忽略
      if (this.confirmOpen || this.choiceOpen) {
        const el = target.closest("[data-act]") as HTMLElement | null;
        const act = el?.dataset.act;
        if (act === "dlgClose") {
          this.confirmOpen ? this.dismissConfirm() : this.dismissChoices();
        } else if (act === "dlgCancel") this.hideConfirm(false);
        else if (act === "dlgConfirm") this.hideConfirm(true);
        else if (act === "choice" && el && this.choiceOpen) {
          const index = parseInt(el.dataset.index ?? "-1", 10);
          const opts = this.currentChoices;
          if (opts[index] && !opts[index].disabled) this.hideChoices(index);
        }
        return;
      }

      const toolBtn = target.closest('[data-act="toolitem"]') as HTMLElement | null;
      if (toolBtn) {
        e.stopPropagation();
        this.markToolbarClicked();
        this.onToolItemClick(toolBtn.dataset.id ?? "");
        return;
      }
      const taskBtn = target.closest('[data-act="task"]') as HTMLElement | null;
      if (taskBtn) {
        e.stopPropagation();
        const i = parseInt(taskBtn.dataset.index ?? "0", 10);
        const t = this.tasks[i];
        if (t) this.onTaskGo(t, t.originIndex ?? i);
        return;
      }
      const actEl = target.closest("[data-act]") as HTMLElement | null;
      if (!actEl) return;
      if (actEl.dataset.act === "action") {
        this.actionButton?.onClick();
        return;
      }
      if (actEl.dataset.act === "checkout") {
        this.checkoutButton?.onClick();
        return;
      }
      if (actEl.dataset.act === "back") this.onExit();
      else if (actEl.dataset.act === "sound") {
        // 点音符按钮：展开/收起音量面板（不再直接开关音乐）
        e.stopPropagation();
        this.setVolOpen(!this.volOpen);
      }
      else if (actEl.dataset.act === "voltoggle") {
        e.stopPropagation();
        const musicOn = audio.toggleMusic();
        this.syncVolControls();
        this.root.querySelector<HTMLElement>('[data-act="sound"]')?.classList.toggle("is-muted", !musicOn);
      }
      else if (actEl.dataset.act === "quest") {
        this.togglePanel();
        this.onQuestClick();
      }
    });

    /* 音乐 / 音效滑块：拖动实时生效 */
    this.el.volrange.addEventListener("input", () => {
      const v = Number(this.el.volrange.value);
      audio.setMusicVolume(v);
      this.el.volnum.textContent = v + "%";
    });
    this.el.sfxrange.addEventListener("input", () => {
      const v = Number(this.el.sfxrange.value);
      audio.setSfxVolume(v);
      this.el.sfxnum.textContent = v + "%";
    });

    /* 点面板外关闭音量面板 */
    this.root.addEventListener("pointerdown", (e) => {
      if (!this.volOpen) return;
      const t = e.target as HTMLElement;
      if (t.closest('[data-el="volpanel"]') || t.closest('[data-act="sound"]')) return;
      this.setVolOpen(false);
    }, true);

    /* 贴合 canvas：监听 canvas 自身尺寸 + 窗口 resize */
    this.handleResize = () => this.sync();
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.canvas);
    window.addEventListener("resize", this.handleResize);
    this.sync();
    requestAnimationFrame(this.handleResize); // FIT 首帧尺寸可能延后确定

    this.render(); // 初次绘制任务行与进度
  }

  /** 把 HUD 层定位到 canvas 的实际显示矩形 */
  private sync(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const cr = this.canvas.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    this.root.style.left = cr.left - pr.left + "px";
    this.root.style.top = cr.top - pr.top + "px";
    this.root.style.width = cr.width + "px";
    this.root.style.height = cr.height + "px";
  }

  /** 依据当前任务重绘面板 + 进度 */
  render(): void {
    // 音乐按钮状态跟随 audio.isMusicOn；开关与音量在面板里调
    const soundBtn = this.root.querySelector<HTMLElement>('[data-act="sound"]');
    if (soundBtn) {
      soundBtn.classList.toggle("is-muted", !audio.isMusicOn);
      soundBtn.setAttribute("aria-label", "音乐设置");
    }
    this.syncVolControls();
    const done = this.tasks.filter((t) => t.done).length;
    const total = this.tasks.length;
    this.el.rows.innerHTML = this.tasks
      .map(
        (t, i) =>
          '<div class="ghud__row' + (t.done ? " is-done" : "") + '">' +
          '<span class="ghud__tick">' + (t.done ? "✓" : "") + "</span>" +
          '<span class="ghud__name">' + esc(t.name) + "</span>" +
          '<button class="ghud__taskbtn" type="button" data-act="task" data-index="' + i + '">' +
          (t.done ? "查看" : "去完成") + "</button>" +
          "</div>"
      )
      .join("");
    this.setProgress(done, total);
    this.renderToolbar();
  }

  /**
   * 标记玩家已经点过工具栏：立刻停掉提醒动画，之后所有场景都不再提醒。
   * 点击道具、拖动道具两种情况都会走这里。
   */
  private markToolbarClicked(): void {
    if (toolbarEverClicked) return;
    toolbarEverClicked = true;
    this.el.toolbar.classList.remove("is-remind");
  }

  /** 重绘右侧工具栏道具 */
  private renderToolbar(): void {
    // 还没点过工具栏：加放大缩小提醒；点过一次后不再加
    if (this.toolbarItems.length && !toolbarEverClicked) {
      this.el.toolbar.classList.add("is-remind");
    } else {
      this.el.toolbar.classList.remove("is-remind");
    }
    // 食物等大量道具时切两列小图标，避免九件道具竖排溢出画面
    this.el.toolbar.classList.toggle("is-compact", this.toolbarItems.length > 4);
    const showPlaceholder = !!this.toolbarPlaceholder && this.toolbarItems.length === 0;
    this.el.toolbar.classList.toggle("is-placeholder", showPlaceholder);
    if (showPlaceholder) {
      this.el.toolbar.innerHTML =
        '<div class="ghud__toolbar-ph"><span class="ghud__toolbar-ph-icon">🧺</span>' +
        '<span class="ghud__toolbar-ph-text">' + esc(this.toolbarPlaceholder!) + "</span></div>";
      return;
    }
    this.el.toolbar.innerHTML = this.toolbarItems
      .map((t) => {
        const icon = t.image
          ? '<img class="ghud__toolitem-img" src="' + esc(t.image) + '" alt="">'
          : '<span class="ghud__toolitem-emoji">' + esc(t.emoji ?? "🧾") + "</span>";
        const pulse = (t as HudToolbarItem & { pulse?: boolean }).pulse ? " is-pulse" : "";
        return (
          '<button class="ghud__toolitem' + pulse +
          '" type="button" data-act="toolitem" data-id="' + esc(t.id) + '">' +
          icon + '<span class="ghud__toolitem-label">' + esc(t.label) + "</span></button>"
        );
      })
      .join("");
  }

  /** 动态改拖错位置的提示文案（不同道具落点不同）；医院不调用则保持构造时的默认 */
  setToolDropMissText(text: string): void {
    this.toolDropMissText = text;
  }

  /** 设置空暂存栏提示：items 为空时仍显示一个空容器；传 null 关闭 */
  /**
   * 判断屏幕坐标是否落在右侧工具栏道具上。
   * 工具栏是覆盖在 Phaser 画布上的 DOM，Phaser 在 window 捕获阶段收 pointerdown，
   * DOM 的 stopPropagation 拦不住，所以画布判定要靠这个查询主动避让工具栏区域。
   */
  isPointOnToolbar(clientX: number, clientY: number): boolean {
    const btn = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    return !!btn && !!btn.closest('[data-act="toolitem"]');
  }

  /**
   * 屏幕坐标是否落在任何 HUD 可交互区（结账按钮、弹窗、任务面板、胶囊、返回/音乐等）。
   * 用于画布热区主动避让：Phaser 在 window 捕获阶段收到 pointerdown，
   * DOM 的 stopPropagation 拦不住，点 HUD 按钮会连带触发底下画布热区。
   */
  isPointOnHud(clientX: number, clientY: number): boolean {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    if (!el) return false;
    return !!el.closest(
      ".ghud__modal, .ghud__checkout, .ghud__panel, .ghud__quest, " +
      ".ghud__toolbar, .ghud__back, .ghud__sound, .ghud__volpanel, " +
      ".ghud__dlgbar, .ghud__dlgbar-veil, .ghud__action, .ghud__toast"
    );
  }

  setToolbarPlaceholder(text: string | null): void {
    this.toolbarPlaceholder = text;
    this.renderToolbar();
  }

  /** 动态设置右侧工具栏道具（传空数组即清空） */
  setToolbarItems(items: HudToolbarItem[], pulseIds: string[] = []): void {
    this.toolbarItems = items.map((t) => ({ ...t }));
    if (pulseIds.length) {
      this.toolbarItems.forEach((t) => {
        if (pulseIds.includes(t.id)) (t as HudToolbarItem & { pulse?: boolean }).pulse = true;
      });
    }
    this.renderToolbar();
  }

  setProgress(done: number, total: number): void {
    this.el.count.textContent = done + " / " + total;
    this.el.fill.style.width = (total ? (done / total) * 100 : 0) + "%";
  }

  setTasks(tasks: HudTask[]): void {
    // 必须保留 originIndex：场景内任务列表是按地点过滤过的，
    // 丢掉原始索引后「去完成/查看」会用过滤后的相对索引跳转（如浴室第一项跳到 Wi-Fi）。
    this.tasks = tasks.map((t) => ({
      name: t.name,
      done: !!t.done,
      originIndex: t.originIndex
    }));
    this.render();
  }

  completeTask(index: number): void {
    const task = this.tasks[index];
    if (!task || task.done) return;
    task.done = true;
    const done = this.tasks.filter((t) => t.done).length;
    this.render();
    this.onTaskComplete(task, index, done, this.tasks.length);
    audio.play("success");
    this.showToast(done === this.tasks.length ? "任务全部完成！" : "任务完成 +1");
  }

  togglePanel(): void {
    this.setPanelOpen(!this.panelOpen);
  }

  /** 显式设置面板展开/收起 */
  setPanelOpen(open: boolean): void {
    if (this.panelOpen === open) return;
    this.panelOpen = open;
    this.el.panel.style.display = open ? "" : "none";
    this.onModalChange(this.panelOpen || this.confirmOpen);
  }

  /** 音量面板展开/收起；展开时用当前设置刷新控件 */
  private setVolOpen(open: boolean): void {
    this.volOpen = open;
    this.el.volpanel.classList.toggle("is-open", open);
    if (open) this.syncVolControls();
  }

  /** 把 audio 的当前开关与音量同步到面板控件 */
  private syncVolControls(): void {
    const on = audio.isMusicOn;
    const vol = audio.getMusicVolume();
    const sfx = audio.getSfxVolume();
    this.el.voltoggle.textContent = on ? "关闭" : "开启";
    this.el.volrange.value = String(vol);
    this.el.volnum.textContent = vol + "%";
    this.el.sfxrange.value = String(sfx);
    this.el.sfxnum.textContent = sfx + "%";
  }

  /** 显示毛玻璃确认框（替代 Phaser Graphics 弹窗） */
  showConfirm(config: ConfirmConfig): void {
    this.el.dlgTitle.textContent = config.title ?? "确定吗？";
    this.el.dlgMsg.textContent = config.message ?? "";
    this.el.dlgCancel.textContent = config.cancelText ?? "取消";
    this.el.dlgCancel.style.display = config.hideCancel ? "none" : "";
    this.el.dlgConfirm.textContent = config.confirmText ?? "确定";
    this.el.dlgActions.style.display = "";
    this.el.choices.innerHTML = "";
    this.dlgOnConfirm = config.onConfirm ?? (() => {});
    this.dlgOnCancel = config.onCancel ?? (() => {});
    this.confirmOpen = true;
    this.choiceOpen = false;
    this.el.modal.classList.add("is-open");
    this.onModalChange(true);
  }

  /** 显示毛玻璃选项框（如「今天买什么菜」），每项可点击，可置灰 */
  showChoices(config: ChoiceConfig): void {
    this.el.dlgTitle.textContent = config.title ?? "选一个吧";
    this.el.dlgMsg.textContent = config.message ?? "";
    this.el.dlgActions.style.display = "none";
    this.currentChoices = config.options;
    this.el.choices.innerHTML = config.options
      .map((o, i) =>
        '<button class="ghud__choice" type="button" data-act="choice" data-index="' + i + '"' +
        (o.disabled ? " disabled" : "") + ">" +
        '<span class="ghud__choice-icon">' + (o.disabled ? "🔒" : "🥬") + "</span>" +
        '<span class="ghud__choice-name">' + esc(o.label) + "</span>" +
        (o.disabled ? '<span class="ghud__choice-soon">待补充</span>' : "") +
        "</button>"
      )
      .join("");
    this.choiceOpen = true;
    this.confirmOpen = false;
    this.el.modal.classList.add("is-open");
    this.onModalChange(true);
  }

  /** 点选项：关闭弹窗并回调对应项 */
  hideChoices(index: number): void {
    if (!this.choiceOpen) return;
    const opt = this.currentChoices[index];
    this.choiceOpen = false;
    this.el.modal.classList.remove("is-open");
    this.onModalChange(this.panelOpen);
    opt?.onClick?.();
  }

  /** 叉号关闭选项框：只关，不触发任何选择 */
  dismissChoices(): void {
    if (!this.choiceOpen) return;
    this.choiceOpen = false;
    this.el.modal.classList.remove("is-open");
    this.onModalChange(this.panelOpen);
  }

  /** 显示底部对话框（绘本风，固定在画面下方；点遮罩空白处关闭） */
  showDlgbar(config: {
    speaker?: string;
    text: string;
    avatar?: string;
    options: ChoiceConfig["options"];
    /** true=直接固定显示，不重播入场动画（从挑选页返回时用） */
    instant?: boolean;
    /** living=主页面独白风格（奶白暖粉/木色），默认=菜市场等场景的原绘本风 */
    variant?: "default" | "living";
  }): void {
    // 从挑选页返回时加 is-instant 让对话框静态呈现；普通进场时移除
    this.el.dlgbar.classList.toggle("is-instant", !!config.instant);
    this.el.dlgbar.classList.toggle("ghud__dlgbar--living", config.variant === "living");
    this.el.dlgbarVeil.classList.toggle("is-instant", !!config.instant);
    this.el.dlgbarSpeaker.textContent = config.speaker ?? "";
    this.el.dlgbarText.textContent = config.text;
    // 无说话人时（如主角的独白「电视怎么没网了？」）不显示空头像和空名牌，
    // 避免露出两个没有内容的装饰圈。菜市场等有头像的对话不受影响。
    this.el.dlgbarSpeaker.style.display = config.speaker ? "" : "none";
    this.el.dlgbarAvatar.style.display = config.avatar ? "" : "none";
    this.el.dlgbarAvatar.style.backgroundImage = config.avatar
      ? 'url("' + config.avatar + '")'
      : "";
    this.currentChoices = config.options;
    this.el.dlgbarOptions.innerHTML = config.options
      .map((o, i) =>
        '<button class="ghud__dlgbar-opt" type="button" data-act="dlgbarOpt" data-index="' + i + '"' +
        (o.disabled ? " disabled" : "") + ">" +
        (o.icon ? '<span class="ghud__dlgbar-opt-icon">' + esc(o.icon) + "</span>" : "") +
        "<span>" + esc(o.label) + "</span></button>"
      )
      .join("");
    this.dlgbarOpen = true;
    this.el.dlgbar.classList.add("is-open");
    this.el.dlgbarVeil.classList.add("is-open");
    this.onModalChange(true);
  }

  /** 点对话条里的选项：关闭并回调 */
  hideDlgbar(index: number): void {
    if (!this.dlgbarOpen) return;
    const opt = this.currentChoices[index];
    this.dlgbarOpen = false;
    this.el.dlgbar.classList.remove("is-open");
    this.el.dlgbarVeil.classList.remove("is-open");
    this.onModalChange(this.panelOpen);
    opt?.onClick?.();
  }

  /** 点空白处关闭对话框：只关，不触发任何选择 */
  dismissDlgbar(): void {
    if (!this.dlgbarOpen) return;
    this.dlgbarOpen = false;
    this.el.dlgbar.classList.remove("is-open");
    this.el.dlgbarVeil.classList.remove("is-open");
    this.onModalChange(this.panelOpen);
  }

  /** 点右上角叉号关闭：只关弹窗，不触发确认/取消任何选择回调 */
  dismissConfirm(): void {
    if (!this.confirmOpen) return;
    this.confirmOpen = false;
    this.el.modal.classList.remove("is-open");
    this.onModalChange(this.panelOpen);
  }

  /** 关闭确认框；confirmed=true 触发确认回调，否则触发取消回调 */
  hideConfirm(confirmed: boolean): void {
    if (!this.confirmOpen) return;
    this.confirmOpen = false;
    this.el.modal.classList.remove("is-open");
    const cb = confirmed ? this.dlgOnConfirm : this.dlgOnCancel;
    // 面板仍展开则保持模态，否则恢复
    this.onModalChange(this.panelOpen);
    cb();
  }

  /** 更新底部主按钮文字（如「完成任务」→「已完成」） */
  setActionText(text: string): void {
    if (this.el.action) this.el.action.textContent = text;
  }

  /** 显示/隐藏右下角「去结账」按钮，并可更新文字（购物篮数量） */
  setCheckoutButton(visible: boolean, text?: string): void {
    if (!this.el.checkout) return;
    this.el.checkout.style.display = visible ? "block" : "none";
    if (text !== undefined) this.el.checkout.textContent = text;
  }

  showToast(msg: string, ms = 2200): void {
    const toast = this.el.toast;
    toast.textContent = msg;
    toast.classList.add("is-show");
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove("is-show"), ms);
  }

  destroy(): void {
    // 场景切走时若面板/对话条正开着，场景处于冻结态；销毁前先解冻，
    // 否则 Phaser 复用该场景实例返回时 inputFrozen 仍为 true，整个页面点不动。
    this.onModalChange(false);
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("pointermove", this.handleDragMove);
    window.removeEventListener("pointerup", this.handleDragUp);
    window.removeEventListener("pointercancel", this.handleDragUp);
    window.removeEventListener("pointerdown", this.handleOutsidePanel);
    this.root.remove();
  }
}
