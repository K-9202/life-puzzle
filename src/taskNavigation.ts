/**
 * taskNavigation.ts — 任务列表「查看 / 去完成」统一跳转入口
 * ============================================================
 * 之前各场景各写一套 if(index===10/11/12)，房间场景还会把过程任务错误地
 * 送进 TaskScene，导致「点不动 / 乱跳」。这里按任务索引统一决定目标场景。
 */
import type Phaser from "phaser";
import { PROCESS_TASKS } from "./processTaskData";

interface StartTaskOptions {
  /** 菜市场来回切换时保留的原始来源（通常是 HomeScene） */
  marketFrom?: string;
  /** 从水果/蔬菜挑选页跳转时，回到菜市场要打开哪个分区 */
  fromView?: "fruit" | "vegetable";
  /** 房间物件触发时跳过的前置步骤（0 基） */
  startStep?: number;
  /** 玩法演示模式：进入电池任务时逐步弹教学对话 */
  tutorial?: boolean;
}

/**
 * 从任意场景打开一个任务。
 * @param scenes 当前场景的 this.scene
 * @param index 任务的全局原始索引（HudTask.originIndex）
 * @param from  返回时应回到的场景 key
 */
export function startTaskScene(
  scenes: Phaser.Scenes.ScenePlugin,
  index: number,
  from: string,
  options: StartTaskOptions = {}
): void {
  if (index === 10) {
    scenes.start("MarketScene", {
      view: "fruit",
      from: options.marketFrom ?? from
    });
    return;
  }
  if (index === 11) {
    scenes.start("CucumberScene", {
      from: "MarketScene",
      fromView: options.fromView,
      marketFrom: options.marketFrom ?? from
    });
    return;
  }
  if (index === 12) {
    scenes.start("HospitalScene", { from });
    return;
  }
  if (PROCESS_TASKS[index]) {
    scenes.start("ProcessTaskScene", {
      taskIndex: index,
      from,
      startStep: options.startStep,
      tutorial: options.tutorial
    });
    return;
  }
  scenes.start("TaskScene", {
    taskIndex: index,
    from,
    startStep: options.startStep
  });
}
