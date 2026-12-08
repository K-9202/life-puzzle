import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { getHudTasksByPlace, isTaskDone, setTaskDone, markTutorialDone, TASKS } from "../taskState";
import { PROCESS_TASKS, TOOL_ITEMS, TIME_AWARE_STEP_FILES, type ProcessStep, type FridgeFoodItem } from "../processTaskData";
import { startTaskScene } from "../taskNavigation";
import { audio } from "../audio";
import { getPhase, onPhaseChange, type TimePhase } from "../timeState";

/** 生熟分区切菜：一件食材的运行时状态 */
interface SortCutItem {
  obj: Phaser.GameObjects.Image;
  key: string; cutKey: string; label: string;
  board: "raw" | "cooked"; boardX: number; boardY: number;
  placed: boolean; cut: boolean;
  homeX: number; homeY: number;
}

/** 手势进行中的临时状态（每步开始清空） */
interface GestureState {
  kind: "swipe" | "circle";
  centerX: number;
  centerY: number;
  radius: number;
  lastX: number;
  lastY: number;
  /** swipe：累计横向行程 */
  travel: number;
  /** swipe：完成来回次数（方向反转计数） */
  strokes: number;
  dir: number;
  /** circle：累计转过的弧度（取绝对值） */
  angleSum: number;
  lastAngle: number;
  lastTrailX: number;
  lastTrailY: number;
}

/** 旋转步骤进行中的状态 */
interface RotateState {
  s: ProcessStep;
  cx: number;
  cy: number;
  scale: number;
  startAngle: number;
  progress: number;
  knob: Phaser.GameObjects.Arc;
  line: Phaser.GameObjects.Graphics;
}

/**
 * ProcessTaskScene — 家庭任务通用过程图流程
 * ============================================================
 * 和「连接 Wi-Fi」同款：过程图放大铺满，左上角说明弹窗（第 N 步 / 文字 / 进度点），
 * 呼吸圈指出该点哪里（三角箭头只在医院场景用），点中目标推进下一步、点错给提示；
 * 步骤回退只用弹窗内的「← 上一步」，HUD 返回键直接退回来源场景。
 * 具体步骤（图片、坐标、提示）来自 processTaskData.ts。
 */
export class ProcessTaskScene extends ExploreScene {
  private hud?: GameHUD;
  private fromScene = "HomeScene";
  private taskIndex = 1;
  /** 发现式入口：点房间物件先进入过程图，命中第一个目标后才弹独白 */
  private discoverText = "";
  private discovered = false;
  /** 完成态已安排自动返回，避免连点重复触发 */
  private autoReturnScheduled = false;
  /** 进入时任务已完成：只作为查看模式，不再重复完成/自动退回 */
  private viewOnly = false;
  /** 玩法演示模式：在指定步骤弹一次教学对话 */
  private tutorial = false;
  /** 已弹过的教学步骤，避免「上一步」来回切时重复弹 */
  private tutorialShown = new Set<number>();
  /** 多工具步骤中已按顺序拖入的工具 */
  private sequenceDone: string[] = [];

  private step = 0;
  private transitioning = false;
  private image?: Phaser.GameObjects.Image;
  /** 时段切换用的淡入层：新天色从透明叠上来，淡入完成后落到主图 */
  private phaseFadeImage?: Phaser.GameObjects.Image;
  /** 呼吸指引圈（和 Wi-Fi 同款；三角箭头只在医院场景用） */
  private ring?: Phaser.GameObjects.Arc;
  /** 外扩涟漪：两个错相位环持续向外扩散，比明暗呼吸更抓眼 */
  private ringRipples: Phaser.GameObjects.Arc[] = [];
  private keys: string[] = [];
  /** 步骤图按时段区分的纹理键：同一 baseKey 加 -dusk / -night 后缀 */
  private phaseKeys: Record<"dusk" | "night", string[]> = { dusk: [], night: [] };
  /** 当前时段子（用于按当前阶段取图） */
  private currentPhase: TimePhase = "day";
  /** 时间阶段变化订阅 */
  private unsubscribePhase?: () => void;
  /** 左上角说明弹窗（和 Wi-Fi 流程同款） */
  private stepCard?: Phaser.GameObjects.Graphics;
  private stepCounter?: Phaser.GameObjects.Text;
  private stepText?: Phaser.GameObjects.Text;
  private stepDots: Phaser.GameObjects.Arc[] = [];
  /** 说明弹窗内的「上一步」按钮（和 Wi-Fi 同款；医院/菜市场不用） */
  private prevBg?: Phaser.GameObjects.Graphics;
  private prevText?: Phaser.GameObjects.Text;
  private prevHit?: Phaser.GameObjects.Rectangle;
  /** 手势步骤的进度提示（在说明卡下方） */
  private gestureHint?: Phaser.GameObjects.Text;
  private gesture?: GestureState;
  /** 旋转步骤状态 */
  private rotateState?: RotateState;
  /** 画面内可拖动物件（清理变质食物末步：喷壶 / 抹布） */
  private dragObjects: {
    obj: Phaser.GameObjects.Image;
    label: string;
    homeX: number; homeY: number;
    placed: boolean;
    scale: number; originX: number; originY: number;
    /** 清理冰箱时正在取出的食物（区别于喷壶/抹布） */
    food?: FridgeFoodItem;
    /** 生熟分区切菜时正在摆放的食材 */
    sortItem?: SortCutItem;
  }[] = [];
  /** 当前正拖动的物件 */
  private activeDrag?: typeof this.dragObjects[number];
  /** 清理冰箱：已取到工具栏 / 已放回冰箱的食物 id */
  private fridgeUnloaded = new Set<string>();
  private fridgePlaced = new Set<string>();
  /** 放回冰箱后的食物精灵（不参与拖动，仅展示） */
  private fridgePlacedSprites = new Map<string, Phaser.GameObjects.Image>();
  /** 手势步骤跟随手指的精灵（牙刷） */
  private gestureSprite?: Phaser.GameObjects.Image;
  /** 切菜互动：整块食材 + 菜刀精灵 */
  private cutItems: {
    obj: Phaser.GameObjects.Image;
    key: string; cutKey: string; label: string; cut: boolean;
    x: number; y: number; w: number; h: number;
  }[] = [];
  private knifeObj?: Phaser.GameObjects.Image;
  private cuttingKnife = false;
  private cutDone = 0;
  /** 生熟分区切菜：0=把食材拖到对应砧板，1=用工具栏对应的刀切 */
  private sortStage = 0;
  private sortItems: SortCutItem[] = [];
  /** 擦冰箱阶段：0=等喷壶喷出污渍，1=等抹布擦掉，2=完成 */
  private cleanStage = 0;
  /** 冰箱上的水雾：每片由一组小水珠粒子组成（抹布擦掉时整片淡出） */
  private stains: Phaser.GameObjects.Container[] = [];
  /** 刮刮卡式可擦除水雾层 */
  private mistTexture?: Phaser.Textures.CanvasTexture;
  private mistImage?: Phaser.GameObjects.Image;
  private mistKey?: string;
  private lastErase?: { x: number; y: number };
  private eraseSamples = 0;
  /** 擦冰箱剩余水汽比例（用文字提示显示，不额外画进度条） */
  private wipeRemaining = 1;
  /** 小苏打连续点错次数：第 2 次还没点时加大缩放幅度 */
  private sodaMissCount = 0;

  constructor() {
    super("ProcessTaskScene");
  }

  init(data: { taskIndex?: number; from?: string; discoverText?: string; startStep?: number; tutorial?: boolean }) {
    this.taskIndex = data.taskIndex ?? 1;
    this.fromScene = data.from ?? "HomeScene";
    this.discoverText = data.discoverText ?? "";
    this.discovered = false;
    this.autoReturnScheduled = false;
    this.tutorial = !!data.tutorial;
    this.tutorialShown.clear();
    this.viewOnly = isTaskDone(this.taskIndex);
    this.step = data.startStep ?? 0;
    this.transitioning = false;
    this.fridgeUnloaded.clear();
    this.fridgePlaced.clear();
    this.fridgePlacedSprites.clear();
    const config = PROCESS_TASKS[this.taskIndex];
    this.keys = config ? config.steps.map((_, i) => "process-img-" + this.taskIndex + "-" + i) : [];
    this.phaseKeys = {
      dusk: this.keys.map((k) => k + "-dusk"),
      night: this.keys.map((k) => k + "-night")
    };
    this.currentPhase = getPhase();
  }

  /** 按当前时段取步骤图纹理键（有黄昏/夜景版才切，否则用白天版） */
  private textureKeyFor(step: number): string {
    const config = PROCESS_TASKS[this.taskIndex];
    const file = config?.steps[step]?.file;
    if (file && TIME_AWARE_STEP_FILES.has(file)) {
      if (this.currentPhase === "night") return this.phaseKeys.night[step];
      if (this.currentPhase === "dusk") return this.phaseKeys.dusk[step];
    }
    return this.keys[step];
  }

  preload() {
    const config = PROCESS_TASKS[this.taskIndex];
    if (!config) return;
    config.steps.forEach((s, i) => {
      const key = this.keys[i];
      if (this.textures.exists(key)) this.textures.remove(key);
      this.load.image(key, "./images/process/" + s.file);
      // 带外景的步骤图：额外加载黄昏 / 夜晚版本，按主页面时间切换窗外天色
      if (TIME_AWARE_STEP_FILES.has(s.file)) {
        const base = s.file.replace(/\.[^.]+$/, "");
        const ext = s.file.slice(s.file.lastIndexOf("."));
        const dk = this.phaseKeys.dusk[i];
        const nk = this.phaseKeys.night[i];
        if (this.textures.exists(dk)) this.textures.remove(dk);
        if (this.textures.exists(nk)) this.textures.remove(nk);
        this.load.image(dk, "./images/process/" + base + "-dusk" + ext);
        this.load.image(nk, "./images/process/" + base + "-night" + ext);
      }
    });
    // 倾倒动效素材：用户自己抠好的透明瓶子 PNG
    if (!this.textures.exists("pour-bottle")) {
      this.load.image("pour-bottle", "./images/tools/drain-cleaner-bottle.png");
    }
    // 擦拭素材：清理变质食物末步可拖动的喷壶 / 抹布
    if (!this.textures.exists("spoiled-rag")) {
      this.load.image("spoiled-rag", "./images/process/spoiled-rag.png");
    }
    if (!this.textures.exists("spoiled-spray")) {
      this.load.image("spoiled-spray", "./images/process/spoiled-spray.png");
    }
    if (!this.textures.exists("spoiled-mist")) {
      this.load.image("spoiled-mist", "./images/process/spoiled-mist.png");
    }
    // 洗花洒：透明小苏打盒 / 牙刷，用于拖入倾倒与手势跟随动效
    if (!this.textures.exists("shower-soda")) {
      this.load.image("shower-soda", "./images/process/shower-baking-soda-cut.png");
    }
    if (!this.textures.exists("shower-brush")) {
      this.load.image("shower-brush", "./images/process/shower-brush-cut.png");
    }
    // 切菜互动素材：生菜/番茄/肉 整块与切好的透明 PNG + 菜刀
    ["cut-lettuce", "cut-lettuce-done", "cut-tomato", "cut-tomato-done",
     "cut-meat", "cut-meat-done", "cut-knife", "cut-knife-green"].forEach((key) => {
      if (!this.textures.exists(key)) this.load.image(key, "./images/process/" + key + ".png");
    });
    // 清理冰箱：九样可拖食物的透明素材
    config.steps.forEach((s) => {
      [...(s.fridgeUnload?.items ?? []), ...(s.fridgeLoad?.items ?? [])].forEach((food) => {
        if (!this.textures.exists(food.key)) this.load.image(food.key, food.image);
      });
    });
  }

  create() {
    const config = PROCESS_TASKS[this.taskIndex];
    if (!config) {
      this.scene.start(this.fromScene);
      return;
    }

    this.cameras.main.setBackgroundColor("#F8ECDF");

    // 按任务类型播放很轻的环境底噪：煤气/下水/涉水/火情，其他任务用家中底噪
    const ambient =
      this.taskIndex === 2 ? "gas"
      : this.taskIndex === 5 ? "drain"
      : (this.taskIndex === 7 || this.taskIndex === 8 || this.taskIndex === 13) ? "water"
      : this.taskIndex === 9 ? "fire"
      : "home";
    audio.startAmbient(ambient);

    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace(TASKS[this.taskIndex]?.place ?? "kitchen"),
      // 顶部返回键只负责退出任务；回退步骤走说明弹窗内的「← 上一步」
      onExit: () => this.scene.start(this.fromScene),
      onModalChange: (open) => (open ? this.freezeInput() : this.unfreezeInput()),
      // 右侧工具栏拖拽：把电池道具拖进空槽
      onToolItemDrop: (id, x, y) => this.onToolDrop(id, x, y),
      toolDropMissText: "要把电池拖进空槽里。",
      onTaskGo: (_t, index) => {
        if (index === this.taskIndex) return;
        startTaskScene(this.scene, index, this.fromScene);
      }
    });

    this.createFlow(this.scale.width, this.scale.height);

    // 主页面时间阶段变化时，当前步骤图交叉淡入切换窗外天色（白天/黄昏/夜晚）
    this.unsubscribePhase = onPhaseChange((phase) => {
      this.currentPhase = phase;
      if (this.image && !this.transitioning) this.crossfadePhase();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribePhase?.();
      this.unsubscribePhase = undefined;
      audio.stopAmbient();
      this.hud?.destroy();
      this.hud = undefined;
    });
  }

  /**
   * 时段切换：新天色图从透明叠上来淡入，完成后落到主图、淡入层归零。
   * 与主页面 crossfadeRoom 同款；连续切阶段时停掉上一段 tween 避免残影。
   */
  private crossfadePhase(): void {
    const layer = this.phaseFadeImage;
    const base = this.image;
    if (!layer || !base) return;
    const nextKey = this.textureKeyFor(this.step);
    if (!nextKey || nextKey === base.texture.key) return;
    this.tweens.killTweensOf(layer);
    layer.setTexture(nextKey)
      .setPosition(base.x, base.y)
      .setScale(base.scaleX, base.scaleY)
      .setAlpha(0)
      .setDepth(0.1);
    this.tweens.add({
      targets: layer,
      alpha: 1,
      duration: 1400,
      ease: "Sine.easeInOut",
      onComplete: () => {
        base.setTexture(nextKey).setDepth(0);
        layer.setAlpha(0).setDepth(0.1);
      }
    });
  }

  private createFlow(w: number, h: number): void {
    this.image = this.add.image(w / 2, h / 2, this.textureKeyFor(this.step) ?? this.keys[0]);
    this.image.setInteractive({ useHandCursor: true });
    this.image.on("pointerdown", (p: Phaser.Input.Pointer) => this.handleTap(p));
    // 时段切换的淡入层：与主图同规格、初始透明，仅时段切换时显示
    this.phaseFadeImage = this.add.image(w / 2, h / 2, this.image.texture.key)
      .setAlpha(0)
      .setDepth(0.1);

    // 呼吸提示圈：和「连接 Wi-Fi」同款，淡橙描边 + 奶白半透明填充，缓缓明暗呼吸
    this.ring = this.add.circle(0, 0, 28);
    this.ring.setFillStyle(0xffffff, 0.16);
    this.ring.setStrokeStyle(3, 0xEFA46A, 0.95);
    this.ring.setDepth(12);
    this.tweens.add({
      targets: this.ring,
      alpha: { from: 1, to: 0.42 },
      duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut"
    });

    // 外扩涟漪：两个错相位环从小扩大到 1.9 倍并淡出，持续向外招呼
    this.ringRipples = [0, 1].map((i) => {
      const ripple = this.add.circle(0, 0, 28);
      ripple.setFillStyle(0xffffff, 0.1);
      ripple.setStrokeStyle(2.5, 0xEFA46A, 0.9);
      ripple.setDepth(11);
      ripple.setAlpha(0);
      this.tweens.add({
        targets: ripple,
        scale: { from: 1, to: 1.9 },
        alpha: { from: 0.85, to: 0 },
        duration: 1700,
        delay: i * 850,
        repeat: -1,
        ease: "Sine.easeOut"
      });
      return ripple;
    });

    // 左上角说明弹窗：和连接 Wi-Fi 那一步的说明卡同款。
    // cardOffset 可把整块卡片挪开，避免挡住画面主体（如生熟分区任务）。
    const cfgCard = PROCESS_TASKS[this.taskIndex];
    const cardX = 70 + (cfgCard.cardOffset?.x ?? 0);
    const cardY = 68 + (cfgCard.cardOffset?.y ?? 0);
    this.stepCard = this.add.graphics();
    this.stepCard.fillStyle(0xfffaf2, 0.92);
    this.stepCard.fillRoundedRect(cardX, cardY, 440, 150, 18);
    this.stepCard.lineStyle(1.5, 0xffffff, 0.95);
    this.stepCard.strokeRoundedRect(cardX, cardY, 440, 150, 18);
    this.stepCard.setDepth(10);

    this.stepCounter = this.add.text(cardX + 26, cardY + 24, "", {
      fontFamily: "Microsoft YaHei",
      fontSize: "14px",
      color: "#9A6846"
    }).setOrigin(0, 0.5).setDepth(11);

    this.stepText = this.add.text(cardX + 26, cardY + 46, "", {
      fontFamily: "Microsoft YaHei",
      fontSize: "14px",
      color: "#5A3E2A",
      lineSpacing: 3,
      // 中文没有空格，必须开高级换行才能按字断行，否则文字冲出说明卡
      wordWrap: { width: 390, useAdvancedWrap: true }
    }).setOrigin(0, 0).setDepth(11);

    this.stepDots = cfgCard.steps.map((_, i) => {
      const dot = this.add.circle(cardX + 260 + i * 14, cardY + 24, 3.5, 0xffffff, 0.35);
      dot.setDepth(11);
      return dot;
    });

    // 「上一步」按钮：嵌在说明弹窗里，和 Wi-Fi 同款
    this.prevBg = this.add.graphics();
    this.prevBg.fillStyle(0xfff4e6, 0.95);
    this.prevBg.fillRoundedRect(cardX + 26, cardY + 106, 88, 36, 18);
    this.prevBg.lineStyle(1, 0xd9b899, 0.9);
    this.prevBg.strokeRoundedRect(cardX + 26, cardY + 106, 88, 36, 18);
    this.prevBg.setDepth(13);

    this.prevText = this.add.text(cardX + 70, cardY + 124, "← 上一步", {
      fontFamily: "Microsoft YaHei",
      fontSize: "13px",
      color: "#6A4A34"
    }).setOrigin(0.5).setDepth(14);

    this.prevHit = this.add.rectangle(cardX + 70, cardY + 124, 88, 36, 0xffffff, 0);
    this.prevHit.setDepth(15).setInteractive({ useHandCursor: true });
    this.prevHit.on("pointerdown", () => {
      if (!this.inputFrozen && !this.transitioning) this.showStep(this.step - 1);
    });

    // 手势进度提示：只在 swipe / circle 步骤显示
    this.gestureHint = this.add.text(cardX + 26, cardY + 158, "", {
      fontFamily: "Microsoft YaHei",
      fontSize: "13px",
      color: "#B57A52",
      backgroundColor: "#FFF7EC",
      padding: { x: 8, y: 4 }
    }).setOrigin(0, 0).setDepth(11).setVisible(false);

    // 手势追踪：滑过/转过多少由 move 累计，松手时判定是否完成
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.rotateState) this.updateRotate(p);
      else if (this.activeDrag) this.updateDrag(p);
      else if (this.cuttingKnife) this.updateCutting(p);
      else this.handleGestureMove(p);
    });
    this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      if (this.rotateState) this.endRotate(p);
      else if (this.activeDrag) this.endDrag(p);
      else if (this.cuttingKnife) this.endCutting(p);
      else this.handleGestureEnd(p);
    });
    this.input.on("pointerupoutside", (p: Phaser.Input.Pointer) => {
      if (this.rotateState) this.endRotate(p);
      else if (this.activeDrag) this.endDrag(p);
      else if (this.cuttingKnife) this.endCutting(p);
      else this.handleGestureEnd(p);
    });

    this.showStep(this.step);
  }

  private handleTap(p: Phaser.Input.Pointer): void {
    if (this.inputFrozen || this.transitioning) return;
    // 工具栏 DOM 覆盖在画布上，点道具时 Phaser 仍会收到 pointerdown；
    // 若落点在工具栏按钮上，忽略这次画布判定，避免「点道具却爆红」。
    const ev = p.event as PointerEvent | undefined;
    if (ev && typeof ev.clientX === "number" && this.hud?.isPointOnToolbar(ev.clientX, ev.clientY)) return;
    const config = PROCESS_TASKS[this.taskIndex];
    const s = config.steps[this.step];
    const img = this.image;
    if (!img) return;

    // 生熟分区切菜·阶段0：按在食材上开始拖到对应砧板
    if (s.sortCutting && this.sortStage === 0) {
      const hit = this.dragObjects.find((d) => d.sortItem && !d.sortItem.placed &&
        Math.abs(p.x - d.obj.x) <= d.obj.displayWidth / 2 + 12 &&
        Math.abs(p.y - d.obj.y) <= d.obj.displayHeight / 2 + 12);
      if (hit) {
        this.tweens.killTweensOf(hit.obj);
        this.activeDrag = hit;
        hit.obj.setDepth(20);
      } else {
        this.hud?.showToast("先把食材拖到对应砧板：生肉→粉板，蔬菜→绿板。");
      }
      return;
    }
    // 生熟分区切菜·阶段1：只能用工具栏的刀切，点画面不推进
    if (s.sortCutting && this.sortStage === 1) {
      this.hud?.showToast("把对应的刀从工具栏拖到砧板上切。");
      return;
    }

    // 切菜步骤：按在菜刀上开始拖动；点其它地方只给提示
    if (s.cutting) {
      const kn = this.knifeObj;
      if (kn && Math.abs(p.x - kn.x) <= kn.displayWidth / 2 + 20 &&
          Math.abs(p.y - kn.y) <= kn.displayHeight / 2 + 20) {
        this.tweens.killTweensOf(kn);
        this.cuttingKnife = true;
        kn.setDepth(20);
        return;
      }
      this.hud?.showToast("按住菜刀，划过砧板上的食材。");
      return;
    }

    // 拖拽步骤：点画面不推进，只提示去拖工具栏道具
    if (s.requireTool || s.toolSequence?.length) {
      this.showHint(p);
      return;
    }

    // 画面内物件拖拽步骤（擦冰箱 / 倒小苏打 / 取冰箱食物）：先判定是否按在可拖物件上
    if (s.dragItems?.length || s.pourDrag || s.fridgeUnload) {
      // 用显示尺寸算出命中矩形，避免只按中心点、边缘点不到
      const hit = this.dragObjects.find((d) => !d.placed &&
        Math.abs(p.x - d.obj.x) <= d.obj.displayWidth / 2 + 12 &&
        Math.abs(p.y - d.obj.y) <= d.obj.displayHeight / 2 + 12);
      if (hit) {
        // 关键：先杀掉浮动补间，否则它会持续改写 y，导致第一次只能水平移动
        this.tweens.killTweensOf(hit.obj);
        this.activeDrag = hit;
        hit.obj.setDepth(20).setScale(hit.obj.scaleX, hit.obj.scaleY);
      } else {
        this.showHint(p);
      }
      return;
    }

    // 放回食物这步只能从右侧工具栏拖，点画面不推进
    if (s.fridgeLoad) {
      this.showHint(p);
      return;
    }

    // 手势步骤：按下只开始记录轨迹，完成判定在松手时
    if (s.gesture) {
      this.beginGesture(s, p);
      return;
    }

    // 旋转步骤：按住手柄开始拧，松手判定
    if (s.rotate) {
      this.beginRotate(s, p);
      return;
    }

    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const tx = originX + s.target.x * scale;
    const ty = originY + s.target.y * scale;
    const dist = Phaser.Math.Distance.Between(p.x, p.y, tx, ty);

    // 大物件（如整台冰箱）用矩形命中区，避免玩家点了物件却没反应
    let inRect = false;
    if (s.hitRect) {
      const ix = (p.x - originX) / scale;
      const iy = (p.y - originY) / scale;
      inRect = ix >= s.hitRect.x && ix <= s.hitRect.x + s.hitRect.w &&
               iy >= s.hitRect.y && iy <= s.hitRect.y + s.hitRect.h;
    }

    if (inRect || dist <= s.radius * scale) {
      // 发现式入口：点中目标先弹独白，玩家选「去处理」才真正推进步骤
      if (this.discoverText && !this.discovered) this.showDiscoverDlg();
      else this.onTargetHit();
    } else this.showHint(p);
  }

  /** 发现式入口的独白：由过程图里的目标点触发，和房间物件的动机弹窗同款 */
  private showDiscoverDlg(): void {
    this.hud?.showDlgbar({
      text: this.discoverText,
      variant: "living",
      options: [
        { label: "稍后再说", onClick: () => this.scene.start(this.fromScene) },
        {
          label: "去处理",
          onClick: () => {
            this.discovered = true;
            this.onTargetHit();
          }
        }
      ]
    });
  }

  private onTargetHit(): void {
    const config = PROCESS_TASKS[this.taskIndex];
    const last = config.steps.length - 1;
    audio.play("step");
    if (this.step === last) {
      if (this.viewOnly) {
        // 查看模式：停在当前页，可用「← 上一步」回看，不重复完成也不自动退出
        this.hud?.showToast("已看完全部步骤，可用「← 上一步」回看。");
        return;
      }
      if (!isTaskDone(this.taskIndex)) {
        setTaskDone(this.taskIndex, true);
        this.hud?.setTasks(getHudTasksByPlace(TASKS[this.taskIndex]?.place ?? "kitchen"));
        this.hud?.showToast(config.name + "完成！");
      }
      // 完成后短暂停留即自动退回来源页面（2026-11-29 试玩反馈：2.5 秒太久）
      if (!this.autoReturnScheduled) {
        this.autoReturnScheduled = true;
        this.time.delayedCall(1200, () => this.scene.start(this.fromScene));
      }
      return;
    }
    this.transitioning = true;
    this.tweens.add({
      targets: this.image,
      alpha: 0.18, duration: 200, ease: "Sine.easeIn",
      onComplete: () => {
        this.showStep(this.step + 1);
        this.tweens.add({
          targets: this.image, alpha: 1, duration: 260, ease: "Sine.easeOut",
          onComplete: () => { this.transitioning = false; }
        });
      }
    });
  }

  /**
   * 刷新右侧工具栏：当前待拖工具脉冲，任务常驻工具保持可见。
   * 换灯泡从搬梯子那步起三件工具常驻；疏通下水道从用疏通器那步起保留疏通器。
   */
  private refreshToolbar(s: ProcessStep, config: (typeof PROCESS_TASKS)[number]): void {
    // 生熟分区切菜阶段1：摆好食材后显示两把刀（生食刀/熟食刀）
    if (s.sortCutting && this.sortStage === 1) {
      this.hud?.setToolbarPlaceholder(null);
      this.hud?.setToolbarItems(s.sortCutting.knives.map((k) => ({
        id: k.id, label: k.label, image: k.image
      })));
      this.hud?.setToolDropMissText("把刀拖到对应的砧板上切食材。");
      return;
    }
    // 清理冰箱：取出的食物暂存在工具栏，擦完再逐件拖回冰箱
    const foodDefs = Array.from(new Map(config.steps.flatMap((step) => [
      ...(step.fridgeUnload?.items ?? []),
      ...(step.fridgeLoad?.items ?? [])
    ]).map((f) => [f.id, f])).values());
    if (s.fridgeUnload || s.fridgeLoad || (s.dragItems && foodDefs.length)) {
      const visible = s.fridgeUnload
        ? foodDefs.filter((f) => this.fridgeUnloaded.has(f.id))
        : s.fridgeLoad
          ? foodDefs.filter((f) => !this.fridgePlaced.has(f.id))
          : foodDefs.filter((f) => this.fridgeUnloaded.has(f.id));
      // 取食/放回步骤一开始就把空暂存栏画出来，不用等拖过去才出现
      this.hud?.setToolbarPlaceholder(s.fridgeUnload ? "食物暂存区\n把食物拖到这里" : "把食物拖回冰箱");
      this.hud?.setToolbarItems(visible.map((f) => ({
        id: f.id, label: f.label, image: f.image
      })));
      this.hud?.setToolDropMissText(
        s.fridgeLoad ? "把食物拖回冰箱里。" : "把食物拖到右侧工具栏暂存。"
      );
      return;
    }
    this.hud?.setToolbarPlaceholder(null);
    const firstToolStep = config.steps.findIndex(
      (step) => !!step.requireTool || !!step.toolSequence?.length
    );
    const requiredNow = s.requireTool
      ? [s.requireTool]
      : (s.toolSequence ?? []).filter((id) => !this.sequenceDone.includes(id));
    const persistentIds = (config.persistentTools ?? []).filter((id) => {
      const first = config.steps.findIndex(
        (step) => step.requireTool === id || !!step.toolSequence?.includes(id)
      );
      return first >= 0 && this.step >= first;
    });
    const ids = Array.from(new Set([
      ...persistentIds,
      ...requiredNow,
      ...(this.taskIndex === 6 && firstToolStep >= 0 && this.step >= firstToolStep
        ? ["ladder", "screwdriver", "gloves"]
        : [])
    ]));
    if (ids.length) {
      this.hud?.setToolbarItems(ids.map((id) => {
        const tool = TOOL_ITEMS[id];
        return { id, label: tool?.label ?? id, image: tool?.image };
      }), requiredNow);
      this.hud?.setToolDropMissText(
        requiredNow.length
          ? (TOOL_ITEMS[requiredNow[0]]?.missText ?? "拖到画面里的目标位置。")
          : "这一步还用不到工具。"
      );
    } else {
      this.hud?.setToolbarItems([]);
    }
  }

  private showStep(index: number): void {
    const config = PROCESS_TASKS[this.taskIndex];
    const last = config.steps.length - 1;
    this.step = Phaser.Math.Clamp(index, 0, last);
    const s = config.steps[this.step];
    // 切步时清空上一步的手势/旋转进度与拖拽物件
    this.gesture = undefined;
    this.rotateState = undefined;
    this.activeDrag = undefined;
    this.sequenceDone = [];
    // 生熟分区切菜：重新进入该步从头开始
    this.sortStage = 0;
    this.sortItems = [];
    this.sodaMissCount = 0;
    this.wipeRemaining = 1;
    this.clearDragObjects();
    this.fridgePlacedSprites.forEach((obj) => obj.destroy());
    this.fridgePlacedSprites.clear();
    // 重新进入取物/擦冰箱步骤时重置取放进度，保证「上一步」能从头再玩
    if (s.fridgeUnload) this.fridgeUnloaded.clear();
    if (s.dragItems) this.fridgePlaced.clear();
    this.updateGestureHint();
    const w = this.scale.width;
    const h = this.scale.height;

    const stepKey = this.textureKeyFor(this.step);
    this.image?.setTexture(stepKey);
    const scale = Math.max(w / s.iw, h / s.ih);
    this.image?.setScale(scale);
    // 切步骤时停掉时段淡入动画，淡入层同步到当前步骤图并保持透明
    if (this.phaseFadeImage) {
      this.tweens.killTweensOf(this.phaseFadeImage);
      this.phaseFadeImage.setTexture(stepKey).setScale(scale).setAlpha(0).setDepth(0.1);
    }

    // 发现式探索态：点房间物件进图、还没点中目标前，整张说明卡/圆点/圈都藏起来，
    // 让玩家自己看图找（例如冰箱里找变质番茄），点中了才弹独白、才开始给提示
    const exploring = !!this.discoverText && !this.discovered;
    this.stepCard?.setVisible(!exploring);
    this.stepCounter?.setVisible(!exploring);
    this.stepText?.setVisible(!exploring);
    this.prevBg?.setVisible(!exploring);
    this.prevText?.setVisible(!exploring);
    if (this.prevHit) {
      if (exploring) this.prevHit.disableInteractive();
      else this.prevHit.setInteractive({ useHandCursor: true });
    }
    this.stepDots.forEach((dot, i) => {
      dot.setVisible(!exploring);
      dot.setFillStyle(
        i <= this.step ? 0xB57A52 : 0xffffff,
        i <= this.step ? 0.95 : 0.35
      );
    });

    // 弹窗内容随步骤更新
    this.stepCounter?.setText("第 " + (this.step + 1) + " / " + config.steps.length + " 步");
    this.stepText?.setText(s.text ?? s.hint);
    // 步骤自带的环境/拟真音（冒烟、水流、煤气味等），不打断通用推进音
    if (s.sfx && !exploring) audio.play(s.sfx);

    this.refreshToolbar(s, config);

    // 上一步在第 1 步时变淡
    const prevAlpha = this.step === 0 ? 0.4 : 1;
    this.prevBg?.setAlpha(prevAlpha);
    this.prevText?.setAlpha(prevAlpha);

    const originX = w / 2 - (s.iw * scale) / 2;
    const originY = h / 2 - (s.ih * scale) / 2;
    // noRing 的任务（排查煤气泄漏）全程不显示呼吸圈；拖动物件步骤也不显示圈，
    // 改由「把喷壶和抹布拖到冰箱上」文字提示引导
    const hasPour = !!s.pourDrag;
    const ringVisible = !exploring && !config.noRing && !s.dragItems?.length && !hasPour && !s.cutting &&
      !s.sortCutting && !s.fridgeUnload && !s.fridgeLoad;
    const rx = originX + s.target.x * scale;
    const ry = originY + s.target.y * scale;
    // 进入新步骤：呼吸圈恢复暖橙（上一步点错变红的颜色在这里清掉）
    this.setGuideRingColor(this.ring, this.ringRipples, false);
    this.ring?.setPosition(rx, ry).setVisible(ringVisible);
    this.ringRipples.forEach((r) => r.setPosition(rx, ry).setVisible(ringVisible));

    // 画面内可拖动物件：铺在干净背景上的透明精灵，初始位置对齐原过程图物件位置。
    // pourDrag（小苏打盒）复用同一套拖拽机制，投放后播放倾倒动效。
    const dragDefs = hasPour
      ? [{ key: s.pourDrag!.key, x: s.pourDrag!.x, y: s.pourDrag!.y, w: s.pourDrag!.w, h: s.pourDrag!.h, label: s.pourDrag!.label }]
      : (s.dragItems ?? []);
    if (dragDefs.length && !exploring) {
      this.cleanStage = 0;
      this.stains = [];
      dragDefs.forEach((item) => {
        const obj = this.add.image(originX + item.x * scale, originY + item.y * scale, item.key)
          .setDisplaySize(item.w * scale, item.h * scale)
          .setDepth(8);
        this.dragObjects.push({
          obj, label: item.label,
          homeX: obj.x, homeY: obj.y, placed: false,
          scale, originX, originY
        });
        // 提示可拖动：只改缩放（原地呼吸），绝不改 x/y，避免干扰拖动
        // 小苏打连续点错后由 boostSodaPulse 加大幅度，这里先按基础幅度
        this.startDragPulse(obj);
      });
      this.updateDragHint();
    }

    // 清理冰箱：把还没取出的食物铺在冰箱里（可逐件拖到右侧工具栏）
    if (s.fridgeUnload && !exploring) {
      s.fridgeUnload.items.forEach((food) => {
        if (this.fridgeUnloaded.has(food.id)) return;
        const obj = this.add.image(
          originX + food.x * scale, originY + food.y * scale, food.key
        ).setDisplaySize(food.w * scale, food.h * scale).setDepth(8);
        this.dragObjects.push({
          obj, label: food.label, food,
          homeX: obj.x, homeY: obj.y, placed: false,
          scale, originX, originY
        });
        this.tweens.add({
          targets: obj, scaleX: obj.scaleX * 1.06, scaleY: obj.scaleY * 1.06,
          duration: 1200, yoyo: true, repeat: -1, ease: "Sine.easeInOut"
        });
      });
      this.updateFridgeHint(s);
    }

    // 清洁完成后：已放回的食物留在冰箱里展示
    if (s.fridgeLoad && !exploring) {
      s.fridgeLoad.items.forEach((food) => {
        if (!this.fridgePlaced.has(food.id)) return;
        const obj = this.add.image(
          originX + food.x * scale, originY + food.y * scale, food.key
        ).setDisplaySize(food.w * scale, food.h * scale).setDepth(7);
        this.fridgePlacedSprites.set(food.id, obj);
      });
      this.updateFridgeHint(s);
    }

    // 牙刷：手势步骤里跟随手指动，初始摆在出水孔旁，手势进行中跟着指针左右刷
    if (s.gestureSprite && s.gesture && !exploring) {
      this.gestureSprite = this.add.image(
        originX + s.target.x * scale + 150,
        originY + s.target.y * scale,
        s.gestureSprite.key
      ).setDisplaySize(s.gestureSprite.w, s.gestureSprite.h).setDepth(9);
    }

    // 切菜互动：整块食材摆在砧板上，菜刀可拖着划过食材
    if (s.cutting && !exploring) {
      this.cutDone = 0;
      s.cutting.items.forEach((item) => {
        const obj = this.add.image(
          originX + item.x * scale, originY + item.y * scale, item.key
        ).setDisplaySize(item.w * scale, item.h * scale).setDepth(8);
        this.cutItems.push({
          obj, key: item.key, cutKey: item.cutKey, label: item.label, cut: false,
          x: originX + item.x * scale, y: originY + item.y * scale,
          w: item.w * scale, h: item.h * scale
        });
      });
      const kn = s.cutting.knife;
      this.knifeObj = this.add.image(
        originX + kn.x * scale, originY + kn.y * scale, kn.key
      ).setDisplaySize(kn.w * scale, kn.h * scale).setDepth(12);
      this.updateCutHint();
    }

    // 生熟分区切菜：食材摆到木砧板上，可拖到对应砧板
    if (s.sortCutting && !exploring) {
      s.sortCutting.items.forEach((item) => {
        const obj = this.add.image(
          originX + item.x * scale, originY + item.y * scale, item.key
        ).setDisplaySize(item.w * scale, item.h * scale).setDepth(8);
        const sortItem = {
          obj, key: item.key, cutKey: item.cutKey, label: item.label,
          board: item.board, boardX: item.boardX, boardY: item.boardY,
          placed: false, cut: false,
          homeX: originX + item.x * scale, homeY: originY + item.y * scale
        };
        this.sortItems.push(sortItem);
        this.dragObjects.push({
          obj, label: item.label, homeX: sortItem.homeX, homeY: sortItem.homeY,
          placed: false, scale, originX, originY, sortItem
        });
      });
      this.updateSortHint();
    }

    if (!this.viewOnly && isTaskDone(this.taskIndex) && this.step === last) {
      this.hud?.showToast(config.name + "完成！");
    }

    // 玩法演示：在配置的教学步骤弹一次对话（看完关键步骤即回主页面）
    this.showTutorialDlg(config);
  }

  /**
   * 玩法演示：仅演示模式且该任务配置了 tutorial 时，对指定步骤弹一次教学弹窗。
   * 弹窗沿用主页面「要暂别游戏啦？」同款毛玻璃确认框（showConfirm），
   * 只是叠加提示，不改动原来的点击/拖拽推进逻辑；
   * end=true 的步骤点确认后结束演示回主页面，并把演示的任务标记为已完成
   * （任务列表显示「已完成」，和真正做完任务效果一致），不强制做完整个任务。
   */
  private showTutorialDlg(config: (typeof PROCESS_TASKS)[number]): void {
    if (!this.tutorial) return;
    const t = config.tutorial?.steps[this.step];
    if (!t || this.tutorialShown.has(this.step)) return;
    this.tutorialShown.add(this.step);
    const isEnd = !!t.end;
    this.hud?.showConfirm({
      title: isEnd ? "演示结束啦！" : "玩法演示",
      message: t.text,
      cancelText: isEnd ? "再来一次试试" : "跳过演示",
      // 教学步骤只留「知道了」一个按钮，不再提供「跳过演示」（end 步骤保留两个按钮）
      hideCancel: !isEnd,
      confirmText: t.button,
      onCancel: () => {
        if (isEnd) {
          // 「再来一次试试」：从第 0 步重新播放演示（init 会清空 tutorialShown）
          this.scene.restart({
            taskIndex: this.taskIndex,
            from: this.fromScene,
            tutorial: true,
            startStep: 0
          });
          return;
        }
        markTutorialDone();
        this.scene.start(this.fromScene);
      },
      onConfirm: () => {
        if (isEnd) {
          // 演示看完才写标记：中途刷新不会记，下次进来还能再演示
          markTutorialDone();
          // 演示的任务在任务列表里显示「已完成」（走正常完成态，不再重复推进时间）
          if (!isTaskDone(this.taskIndex)) {
            setTaskDone(this.taskIndex, true);
            this.hud?.setTasks(getHudTasksByPlace(TASKS[this.taskIndex]?.place ?? "kitchen"));
          }
          this.scene.start(this.fromScene);
        }
      }
    });
  }

  /**
   * 倒小苏打动效：盒子移到盆上方并倾斜，白色粉末撒入水中，水面泛起涟漪，
   * 随后盒子回位，进入「花洒头泡进溶液」那一步。
   */
  private playPourSoda(d: typeof this.dragObjects[number]): void {
    audio.play("pour");
    this.transitioning = true;
    const obj = d.obj;
    this.tweens.killTweensOf(obj);
    // 盒子就在玩家松手的位置倾倒（不再飞去固定水面中心），倒完停在该处，不回原位
    const targetX = obj.x;
    const targetY = obj.y - 40;

    // 1) 盒子飞到盆上方并倾倒
    this.tweens.add({
      targets: obj,
      x: targetX, y: targetY,
      duration: 460, ease: "Sine.easeOut",
      onComplete: () => {
        this.tweens.add({
          targets: obj,
          angle: -58,
          duration: 340, ease: "Sine.easeInOut",
          onComplete: () => {
            // 2) 白色小苏打粉末从盒口洒落，水面涟漪
            for (let i = 0; i < 46; i++) {
              const powder = this.add.circle(
                targetX + Phaser.Math.Between(-26, 26),
                targetY + Phaser.Math.Between(10, 40),
                Phaser.Math.Between(2, 5), 0xffffff, 0.95
              ).setDepth(9);
              this.tweens.add({
                targets: powder,
                x: powder.x + Phaser.Math.Between(-40, 40),
                y: powder.y + Phaser.Math.Between(40, 110),
                alpha: 0, scale: 0.4,
                duration: Phaser.Math.Between(500, 900),
                delay: i * 14,
                ease: "Sine.easeIn",
                onComplete: () => powder.destroy()
              });
            }
            for (let i = 0; i < 3; i++) {
              const ripple = this.add.ellipse(targetX, targetY + 96, 40, 14, 0xffffff, 0.55).setDepth(8);
              this.tweens.add({
                targets: ripple,
                scaleX: 2.6, scaleY: 2.6, alpha: 0,
                duration: 900, delay: i * 220, ease: "Sine.easeOut",
                onComplete: () => ripple.destroy()
              });
            }
            this.hud?.showToast("小苏打倒进水盆了，水面泛起一圈涟漪。");
            // 3) 盒子留在松手的位置，短暂展示后推进下一步（不再飞回原位）
            this.time.delayedCall(900, () => {
              this.tweens.add({
                targets: obj,
                angle: 0,
                duration: 260, ease: "Sine.easeInOut",
                onComplete: () => {
                  this.transitioning = false;
                  this.onTargetHit();
                }
              });
            });
          }
        });
      }
    });
  }

  /** 清理本步创建的拖拽精灵与补间 */
  private clearDragObjects(): void {
    this.dragObjects.forEach((d) => {
      this.tweens.killTweensOf(d.obj);
      d.obj.destroy();
    });
    this.dragObjects = [];
    this.stains.forEach((s) => {
      this.tweens.killTweensOf(s);
      s.destroy();
    });
    this.stains = [];
    this.mistImage?.destroy();
    this.mistImage = undefined;
    this.mistTexture = undefined;
    if (this.mistKey && this.textures.exists(this.mistKey)) {
      this.textures.remove(this.mistKey);
    }
    this.mistKey = undefined;
    this.lastErase = undefined;
    this.eraseSamples = 0;
    if (this.gestureSprite) {
      this.tweens.killTweensOf(this.gestureSprite);
      this.gestureSprite.destroy();
      this.gestureSprite = undefined;
    }
    this.cutItems.forEach((c) => {
      this.tweens.killTweensOf(c.obj);
      c.obj.destroy();
    });
    this.cutItems = [];
    if (this.knifeObj) {
      this.tweens.killTweensOf(this.knifeObj);
      this.knifeObj.destroy();
      this.knifeObj = undefined;
    }
    this.cuttingKnife = false;
    this.cutDone = 0;
  }

  /** 拖动中：精灵跟随指针 */
  private updateDrag(p: Phaser.Input.Pointer): void {
    const d = this.activeDrag;
    if (!d || !p.isDown || this.inputFrozen || this.transitioning) return;
    d.obj.setPosition(p.x, p.y);
    // 抹布按住拖动时实时擦除冰箱上的水雾，像刮刮卡一样留下真实轨迹
    if (d.label === "抹布" && this.cleanStage >= 1 && this.mistTexture) {
      this.eraseMistAt(p.x, p.y);
      // 进度节流更新：每 3 次采样算一次，把剩余比例写进原有提示文字
      if (this.eraseSamples % 3 === 0) {
        this.updateWipeText(this.mistRemainingRatio());
      }
    }
  }

  /** 松手：判定是否落在冰箱区域；按「喷壶喷污渍 → 抹布擦掉」的因果流程推进 */
  private endDrag(p: Phaser.Input.Pointer): void {
    const d = this.activeDrag;
    if (!d) return;
    this.activeDrag = undefined;
    d.obj.setDepth(8);
    if (this.inputFrozen || this.transitioning) {
      this.returnDrag(d);
      return;
    }
    const config = PROCESS_TASKS[this.taskIndex];
    const s = config.steps[this.step];
    const drop = s.pourDrag ? s.pourDrag.dropRect : s.dropRect;
    const ix = (p.x - d.originX) / d.scale;
    const iy = (p.y - d.originY) / d.scale;
    const inDrop = !!drop && ix >= drop.x && ix <= drop.x + drop.w &&
      iy >= drop.y && iy <= drop.y + drop.h;
    const isSpray = d.label === "喷壶";

    // 生熟分区切菜阶段0：把食材拖到对应砧板（生肉→粉板，蔬菜→绿板）
    if (s.sortCutting && this.sortStage === 0 && d.sortItem) {
      const item = d.sortItem;
      const board = s.sortCutting.boards[item.board];
      const inBoard = ix >= board.x && ix <= board.x + board.w &&
        iy >= board.y && iy <= board.y + board.h;
      if (!inBoard) {
        this.returnDrag(d);
        const want = item.board === "raw" ? "粉色砧板" : "绿色砧板";
        this.hud?.showToast("「" + item.label + "」要放到" + want + "上。");
        return;
      }
      // 放对：吸附到砧板上的摆放位置
      this.tweens.killTweensOf(d.obj);
      item.placed = true;
      d.placed = true;
      d.homeX = d.originX + item.boardX * d.scale;
      d.homeY = d.originY + item.boardY * d.scale;
      d.obj.setPosition(d.homeX, d.homeY).setDepth(8);
      audio.play("pick");
      this.updateSortHint();
      const left = this.sortItems.filter((it) => !it.placed);
      if (left.length) {
        this.hud?.showToast("「" + item.label + "」放好了，还有 " + left.length + " 样。");
      } else {
        this.sortStage = 1;
        this.hud?.showToast("食材分开放好了，现在用工具栏里的刀切。");
        this.refreshToolbar(s, config);
      }
      return;
    }

    // 清理冰箱第一步：把食物拖到画面右侧（工具栏区域）即暂存到工具栏
    if (s.fridgeUnload && d.food) {
      const food = d.food;
      if (p.x < this.scale.width * 0.76) {
        this.returnDrag(d);
        this.hud?.showToast("把「" + food.label + "」拖到右侧工具栏里。");
        return;
      }
      this.tweens.killTweensOf(d.obj);
      d.obj.destroy();
      this.dragObjects = this.dragObjects.filter((item) => item !== d);
      this.fridgeUnloaded.add(food.id);
      audio.play("pick");
      this.refreshToolbar(s, config);
      this.updateFridgeHint(s);
      const left = s.fridgeUnload.items.filter((f) => !this.fridgeUnloaded.has(f.id));
      if (left.length) {
        this.hud?.showToast("「" + food.label + "」放好了，还有 " + left.length + " 样。");
      } else {
        this.hud?.showToast("食物都拿出来了，现在可以清洁冰箱了。");
        this.transitioning = true;
        this.time.delayedCall(650, () => this.onTargetHit());
      }
      return;
    }

    if (!inDrop) {
      this.returnDrag(d);
      this.hud?.showToast(s.pourDrag ? "要把小苏打倒进水盆里。" : "要拖到冰箱上才有效。");
      // 小苏打拖错位置也算一次没点中，累计 2 次加大盒子呼吸幅度
      if (s.pourDrag) {
        this.sodaMissCount++;
        if (this.sodaMissCount === 2) this.boostSodaPulse();
      }
      return;
    }

    // 小苏打：拖到盆上方后播放「倾倒 + 白色粉末撒入水中」动效，再进入下一步
    if (s.pourDrag) {
      this.playPourSoda(d);
      return;
    }

    // 顺序判定：还没喷时抹布不起作用，只能先用喷壶
    if (this.cleanStage === 0 && !isSpray) {
      this.returnDrag(d);
      this.hud?.showToast("先用喷壶喷一下，再用抹布擦。");
      return;
    }
    if (this.cleanStage >= 1 && isSpray) {
      this.returnDrag(d);
      this.hud?.showToast("已经喷过了，现在用抹布擦干净。");
      return;
    }

    // 用完立刻回原位、保持可见，玩家可以反复拿起继续玩
    d.placed = false;
    this.returnDrag(d);
    if (this.cleanStage === 0) {
      this.cleanStage = 1;
      this.wipeRemaining = 1;
      this.playSprayEffect(p.x, p.y, s);
      this.hud?.showToast("喷壶喷出一片水雾，按住抹布拖动把它擦掉。");
    } else {
      audio.play("wipe");
      this.playWipeEffect(p.x, p.y);
      // 水雾擦到几乎看不见才算干净
      if (this.mistRemainingRatio() < 0.12) {
        this.clearMistLayer();
        this.cleanStage = 2;
        this.gestureHint?.setText("擦干净了！").setVisible(true);
        this.hud?.showToast(config.name + "完成！");
        this.time.delayedCall(900, () => this.onTargetHit());
      } else {
        this.updateWipeText(this.mistRemainingRatio());
        this.hud?.showToast("还有水雾，按住抹布继续擦。");
      }
    }
    this.updateDragHint();
  }

  /** 拖拽物件的原地呼吸提示：小苏打错 2 次后幅度加大 */
  private startDragPulse(obj: Phaser.GameObjects.Image): void {
    this.tweens.killTweensOf(obj);
    const base = obj.displayWidth / (obj.texture.getSourceImage().width || 1);
    const boost = obj.texture.key === "shower-soda" && this.sodaMissCount >= 2;
    const amp = boost ? 1.26 : 1.07;
    this.tweens.add({
      targets: obj,
      scaleX: base * amp, scaleY: base * amp,
      duration: boost ? 620 : 1100, yoyo: true, repeat: -1,
      ease: "Sine.easeInOut"
    });
  }

  /** 小苏打连续点错 2 次后，把盒子的呼吸缩放幅度明显加大 */
  private boostSodaPulse(): void {
    this.dragObjects.forEach((d) => {
      if (d.obj.texture.key === "shower-soda") this.startDragPulse(d.obj);
    });
  }

  /** 弹回原位并恢复呼吸提示，不消失、可在任意时刻再次拿起 */
  private returnDrag(d: typeof this.dragObjects[number]): void {
    this.tweens.killTweensOf(d.obj);
    d.obj.setAlpha(1).setDepth(8);
    this.tweens.add({
      targets: d.obj, x: d.homeX, y: d.homeY,
      duration: 420, ease: "Back.easeOut",
      onComplete: () => {
        if (d.placed) return;
        this.startDragPulse(d.obj);
      }
    });
  }

  /**
   * 喷壶喷洒：在冰箱玻璃区域生成一张可擦除的水雾纹理。
   * 不用飘在空中的圆点，而是一层紧贴玻璃的半透明白/浅灰水汽，
   * 边缘带不规则飞溅水珠；抹布滑过时用 destination-out 真实擦掉。
   */
  private playSprayEffect(x: number, y: number, s: ProcessStep): void {
    audio.play("spray");
    // 一两滴飞出的清洁剂水珠，只作为喷洒瞬间反馈
    for (let i = 0; i < 7; i++) {
      const dot = this.add.circle(
        x + Phaser.Math.Between(-12, 12),
        y + Phaser.Math.Between(-10, 10),
        Phaser.Math.Between(2, 4), 0xf4fafd, 0.75
      ).setDepth(9);
      this.tweens.add({
        targets: dot,
        x: dot.x + Phaser.Math.Between(-50, 50),
        y: dot.y + Phaser.Math.Between(-40, 20),
        alpha: 0, scale: 0.4,
        duration: Phaser.Math.Between(360, 620),
        ease: "Sine.easeOut",
        onComplete: () => dot.destroy()
      });
    }
    this.createMistLayer(s);
  }

  /** 生成贴着冰箱玻璃的可擦除水汽纹理 */
  private createMistLayer(s: ProcessStep): void {
    const drop = s.dropRect ?? { x: 0, y: 0, w: s.iw, h: s.ih };
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const w = Math.max(1, Math.round(drop.w * scale));
    const h = Math.max(1, Math.round(drop.h * scale));
    const key = "mist-erase-" + this.taskIndex + "-" + this.step;
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, w, h);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, w, h);

    // 底雾：整片径向渐变，中心灰白、边缘完全透明。绝不用 fillRect 铺满，否则出现矩形硬边
    const base = ctx.createRadialGradient(
      w / 2, h / 2, Math.min(w, h) * 0.06,
      w / 2, h / 2, Math.max(w, h) * 0.46
    );
    base.addColorStop(0, "rgba(178,201,218,0.48)");
    base.addColorStop(0.55, "rgba(196,216,230,0.28)");
    base.addColorStop(1, "rgba(214,231,241,0)");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    // 柔和水汽团：范围收在冰箱中部，边缘径向渐隐但浓度提高，一眼能看出蒙了水汽
    for (let i = 0; i < 12; i++) {
      const cx = Phaser.Math.Between(Math.round(w * 0.26), Math.round(w * 0.74));
      const cy = Phaser.Math.Between(Math.round(h * 0.22), Math.round(h * 0.78));
      const r = Phaser.Math.Between(Math.round(w * 0.07), Math.round(w * 0.14));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, "rgba(168,196,215,0.72)");
      g.addColorStop(0.5, "rgba(192,214,229,0.42)");
      g.addColorStop(1, "rgba(214,231,241,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * Phaser.Math.FloatBetween(0.6, 0.9), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 不规则飞溅水珠：散布范围收窄、颗粒更细，避免大颗圆点
    for (let i = 0; i < 70; i++) {
      const cx = Phaser.Math.Between(Math.round(w * 0.22), Math.round(w * 0.78));
      const cy = Phaser.Math.Between(Math.round(h * 0.2), Math.round(h * 0.8));
      const r = Phaser.Math.FloatBetween(1.4, 4.4);
      ctx.fillStyle = "rgba(160,190,210," + Phaser.Math.FloatBetween(0.38, 0.66).toFixed(2) + ")";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.refresh();

    this.mistTexture = tex;
    this.mistKey = key;
    this.mistImage = this.add.image(originX + drop.x * scale, originY + drop.y * scale, key)
      .setOrigin(0, 0).setDepth(7);
    this.lastErase = undefined;
    this.eraseSamples = 0;
    this.tweens.add({
      targets: this.mistImage, alpha: { from: 0, to: 1 },
      duration: 420, ease: "Sine.easeOut"
    });
  }

  /** 抹布滑过：按手指轨迹擦掉水雾（刮刮卡式） */
  private eraseMistAt(x: number, y: number): void {
    if (!this.mistTexture || !this.mistImage) return;
    const lx = x - this.mistImage.x;
    const ly = y - this.mistImage.y;
    const ctx = this.mistTexture.getContext();
    const radius = 30;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = radius * 2;
    ctx.strokeStyle = "rgba(0,0,0,1)";
    ctx.fillStyle = "rgba(0,0,0,1)";
    if (this.lastErase) {
      ctx.beginPath();
      ctx.moveTo(this.lastErase.x, this.lastErase.y);
      ctx.lineTo(lx, ly);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(lx, ly, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    this.mistTexture.refresh();
    this.lastErase = { x: lx, y: ly };
    this.eraseSamples++;
  }

  /** 采样剩余水汽比例，用来判断擦干净没有 */
  private mistRemainingRatio(): number {
    if (!this.mistTexture) return 0;
    const w = this.mistTexture.width;
    const h = this.mistTexture.height;
    const ctx = this.mistTexture.getContext();
    const data = ctx.getImageData(0, 0, w, h).data;
    let total = 0;
    let visible = 0;
    for (let yy = 0; yy < h; yy += 12) {
      for (let xx = 0; xx < w; xx += 12) {
        total++;
        if (data[(yy * w + xx) * 4 + 3] > 16) visible++;
      }
    }
    return total ? visible / total : 0;
  }

  /** 清除可擦除水雾层 */
  private clearMistLayer(): void {
    this.mistImage?.destroy();
    this.mistImage = undefined;
    this.mistTexture = undefined;
    if (this.mistKey && this.textures.exists(this.mistKey)) this.textures.remove(this.mistKey);
    this.mistKey = undefined;
    this.lastErase = undefined;
  }

  /** 抹布擦拭：擦掉附近一片水雾 + 擦拭光斑；可反复擦直到全净 */
  private playWipeEffect(x: number, y: number): void {
    // 擦过的光斑反馈；真正的水雾擦除在 updateDrag 里按轨迹完成
    for (let i = 0; i < 3; i++) {
      const shine = this.add.ellipse(
        x + Phaser.Math.Between(-50, 50),
        y + Phaser.Math.Between(-40, 40),
        Phaser.Math.Between(36, 60), 9, 0xffffff, 0.75
      ).setDepth(9);
      this.tweens.add({
        targets: shine, alpha: 0, scaleX: 1.5, x: shine.x + Phaser.Math.Between(-40, 40),
        duration: 560, delay: i * 100, ease: "Sine.easeOut",
        onComplete: () => shine.destroy()
      });
    }
  }

  /** 把擦除进度写进原有提示文字（不额外画进度条，避免文字溢出） */
  private updateWipeText(remaining: number): void {
    this.wipeRemaining = remaining;
    if (!this.gestureHint || this.cleanStage !== 1) return;
    const cleared = Math.round((1 - remaining) * 100);
    this.gestureHint.setText("用抹布把水雾擦掉（可反复擦）· 已擦 " + cleared + "%");
  }

  /** 拖拽提示：按阶段给操作指引，不显示「还差 N 件」 */
  private updateDragHint(): void {
    if (!this.gestureHint) return;
    const s = PROCESS_TASKS[this.taskIndex]?.steps[this.step];
    if (!s?.dragItems?.length) return;
    const msg = this.cleanStage === 0 ? "先把喷壶拖到冰箱上喷一喷"
      : this.cleanStage === 1
        ? "用抹布把水雾擦掉（可反复擦）· 已擦 " + Math.round((1 - this.wipeRemaining) * 100) + "%"
      : "擦干净了！";
    this.gestureHint.setText(msg).setVisible(true);
  }

  /** 清理冰箱提示：取出 / 放回的剩余数量 */
  private updateFridgeHint(s: ProcessStep): void {
    if (!this.gestureHint) return;
    if (s.fridgeUnload) {
      const left = s.fridgeUnload.items.filter((f) => !this.fridgeUnloaded.has(f.id)).length;
      this.gestureHint.setText(left ? "还剩 " + left + " 样食物没拿出来" : "都拿出来了，可以擦冰箱了")
        .setVisible(true);
    } else if (s.fridgeLoad) {
      const left = s.fridgeLoad.items.filter((f) => !this.fridgePlaced.has(f.id)).length;
      this.gestureHint.setText(left ? "还剩 " + left + " 样食物没放回" : "都放好了！").setVisible(true);
    } else if (s.dragItems) {
      this.gestureHint.setText("擦干净后，把工具栏里的食物放回冰箱").setVisible(true);
    }
  }

  /** 切菜提示：显示还剩哪几样没切 */
  private updateCutHint(): void {
    if (!this.gestureHint) return;
    const left = this.cutItems.filter((c) => !c.cut).map((c) => c.label);
    const msg = left.length ? "按住菜刀划过：" + left.join("、") : "都切好了！";
    this.gestureHint.setText(msg).setVisible(true);
  }

  /** 生熟分区切菜提示：按阶段显示「摆放」还是「切」 */
  private updateSortHint(): void {
    if (!this.gestureHint) return;
    if (this.sortStage === 0) {
      const left = this.sortItems.filter((it) => !it.placed).map((it) => it.label);
      this.gestureHint.setText(left.length
        ? "拖到砧板：生肉→粉板，蔬菜→绿板（还差 " + left.join("、") + "）"
        : "食材分好啦，接着用刀切").setVisible(true);
    } else {
      const left = this.sortItems.filter((it) => !it.cut).map((it) => it.label);
      this.gestureHint.setText(left.length
        ? "拖对应的刀切：生食刀→粉板，熟食刀→绿板（还差 " + left.join("、") + "）"
        : "都切好了！").setVisible(true);
    }
  }

  /** 菜刀跟随指针，划过未切的食材即切成小块 */
  private updateCutting(p: Phaser.Input.Pointer): void {
    if (!this.knifeObj || this.inputFrozen || this.transitioning) return;
    this.knifeObj.setPosition(p.x, p.y).setAngle(Phaser.Math.Between(-12, 4));
    this.cutItems.forEach((c) => {
      if (c.cut) return;
      if (Math.abs(p.x - c.x) <= c.w / 2 && Math.abs(p.y - c.y) <= c.h / 2) {
        c.cut = true;
        this.tweens.killTweensOf(c.obj);
        c.obj.setTexture(c.cutKey);
        // 切碎图是竖版构图，按原始比例缩进食材框，避免被拉扁
        const src = this.textures.get(c.cutKey).getSourceImage() as HTMLImageElement;
        const fit = Math.min(c.w / src.width, c.h / src.height);
        c.obj.setDisplaySize(src.width * fit, src.height * fit).setDepth(9);
        this.cutDone += 1;
        audio.play("chop");
        this.hud?.showToast("「" + c.label + "」切好了。");
        this.updateCutHint();
      }
    });
  }

  /** 松手：菜刀回到砧板右下；三种都切完才推进到下一步 */
  private endCutting(_p: Phaser.Input.Pointer): void {
    this.cuttingKnife = false;
    const kn = this.knifeObj;
    if (!kn) return;
    kn.setAngle(0).setDepth(12);
    if (this.cutDone >= this.cutItems.length && this.cutItems.length > 0) {
      this.transitioning = true;
      this.hud?.showToast(PROCESS_TASKS[this.taskIndex].name + "切好了！");
      this.time.delayedCall(700, () => this.onTargetHit());
    }
  }

  private showHint(pointer: Phaser.Input.Pointer): void {
    audio.play("error");
    const config = PROCESS_TASKS[this.taskIndex];
    const s = config.steps[this.step];
    // 发现式探索态：只给中性台词，不说出「哪坏了、点哪里」，让玩家自己找
    if (this.discoverText && !this.discovered) {
      this.hud?.showToast("再仔细看看，有什么不对劲的地方吗？");
      this.playWrongFeedback(undefined, pointer.x, pointer.y);
      return;
    }
    // 拟真台词优先，没配的回退到操作提示
    this.hud?.showToast(s.wrong ?? s.hint);
    // 小苏打：连续点错 2 次还没拖中，就把盒子呼吸幅度明显加大，作为二次提示
    if (s.pourDrag) {
      this.sodaMissCount++;
      if (this.sodaMissCount === 2) this.boostSodaPulse();
    }
    // 画面反应：点击处涟漪 + 指引圈红闪（noRing 任务不传圈，只留涟漪）
    this.playWrongFeedback(config.noRing ? undefined : this.ring, pointer.x, pointer.y, config.noRing ? undefined : this.ringRipples);
  }

  // ===================== 旋转：拧阀门 =====================

  /** 旋转步骤：按住手柄开始拧，松开时判定是否拧到位 */
  private beginRotate(s: ProcessStep, p: Phaser.Input.Pointer): void {
    if (this.inputFrozen || this.transitioning || !s.rotate) return;
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const hx = originX + s.rotate.handle.x * scale;
    const hy = originY + s.rotate.handle.y * scale;
    // 起点必须在手柄上
    if (Phaser.Math.Distance.Between(p.x, p.y, hx, hy) > s.rotate.handle.radius * scale) {
      this.showHint(p);
      return;
    }
    const cx = originX + s.rotate.center.x * scale;
    const cy = originY + s.rotate.center.y * scale;
    const startAngle = Phaser.Math.RadToDeg(Math.atan2(p.y - cy, p.x - cx));

    const knob = this.add.circle(hx, hy, 22, 0xEFA46A, 0.95).setDepth(14);
    const line = this.add.graphics().setDepth(13);
    line.lineStyle(5, 0xEFA46A, 0.85);
    line.beginPath();
    line.moveTo(cx, cy);
    line.lineTo(hx, hy);
    line.strokePath();
    this.rotateState = { s, cx, cy, scale, startAngle, progress: 0, knob, line };
    if (this.taskIndex === 2) audio.play("gas");
    this.updateGestureHint();
  }

  /** 旋转过程：把手柄位置按指针角度更新，累计转过的角度 */
  private updateRotate(p: Phaser.Input.Pointer): void {
    const r = this.rotateState;
    if (!r || !p.isDown || this.inputFrozen || this.transitioning) return;
    const cfg = r.s.rotate!;
    const angle = Phaser.Math.RadToDeg(Math.atan2(p.y - r.cy, p.x - r.cx));
    // 只累计从起始角朝目标方向（正向）转过的部分，反向不计
    let delta = angle - r.startAngle;
    const dir = Math.sign(cfg.toAngle - cfg.fromAngle) || 1;
    delta *= dir;
    if (delta < 0) delta = 0;
    if (delta > 360) delta = 360;
    r.progress = delta;

    // 手柄跟着指针走到当前角度（半径固定为起始时的距离）
    const radius = Phaser.Math.Distance.Between(r.knob.x, r.knob.y, r.cx, r.cy);
    const curRad = (r.startAngle + delta * dir) * Math.PI / 180;
    const kx = r.cx + Math.cos(curRad) * radius;
    const ky = r.cy + Math.sin(curRad) * radius;
    r.knob.setPosition(kx, ky);
    r.line.clear();
    r.line.lineStyle(5, 0xEFA46A, 0.85);
    r.line.beginPath();
    r.line.moveTo(r.cx, r.cy);
    r.line.lineTo(kx, ky);
    r.line.strokePath();
    this.updateGestureHint();
  }

  private endRotate(p: Phaser.Input.Pointer): void {
    const r = this.rotateState;
    if (!r) return;
    this.rotateState = undefined;
    r.knob.destroy();
    r.line.destroy();
    if (this.inputFrozen || this.transitioning) return;

    const cfg = r.s.rotate!;
    const need = Math.abs(cfg.toAngle - cfg.fromAngle) - (cfg.tolerance ?? 20);
    if (r.progress >= need) {
      this.updateGestureHint();
      this.onTargetHit();
    } else {
      this.showHint(p);
      this.updateGestureHint();
    }
  }

  /** 手势步骤：按下时确认起点落在目标附近，然后开始记录轨迹 */
  private beginGesture(s: ProcessStep, p: Phaser.Input.Pointer): void {
    if (this.inputFrozen || this.transitioning || !s.gesture) return;
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const cx = originX + s.target.x * scale;
    const cy = originY + s.target.y * scale;
    // 起点必须在目标圈内（放宽 15%），否则算点错
    if (Phaser.Math.Distance.Between(p.x, p.y, cx, cy) > s.radius * scale * 1.15) {
      this.showHint(p);
      return;
    }
    this.gesture = {
      kind: s.gesture,
      centerX: cx, centerY: cy, radius: s.radius * scale,
      lastX: p.x, lastY: p.y,
      travel: 0, strokes: 0, dir: 0,
      angleSum: 0, lastAngle: Math.atan2(p.y - cy, p.x - cx),
      lastTrailX: p.x, lastTrailY: p.y
    };
    // 牙刷精灵按到哪儿就从哪儿开始刷
    if (this.gestureSprite) this.gestureSprite.setPosition(p.x, p.y);
    this.updateGestureHint();
  }

  private handleGestureMove(p: Phaser.Input.Pointer): void {
    const g = this.gesture;
    if (!g || !p.isDown || this.inputFrozen || this.transitioning) return;
    // 拖出目标太远时不累计，避免绕大圈刷进度
    if (Phaser.Math.Distance.Between(p.x, p.y, g.centerX, g.centerY) > g.radius * 1.6) {
      g.lastX = p.x;
      g.lastY = p.y;
      return;
    }

    if (g.kind === "swipe") {
      const dx = p.x - g.lastX;
      if (Math.abs(dx) > 1.5) {
        g.travel += Math.abs(dx);
        const dir = Math.sign(dx);
        if (g.dir !== 0 && dir !== g.dir) g.strokes++;
        g.dir = dir;
        this.spawnTrail(p.x, p.y);
      }
    } else {
      const angle = Math.atan2(p.y - g.centerY, p.x - g.centerX);
      let delta = angle - g.lastAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      g.angleSum += Math.abs(delta);
      g.lastAngle = angle;
      if (Math.abs(delta) > 0.02) this.spawnTrail(p.x, p.y);
    }

    // 牙刷刷洗步骤：让牙刷精灵跟随手指，压在出水孔上左右移动
    if (this.gestureSprite) {
      this.gestureSprite.setPosition(p.x, p.y);
      this.gestureSprite.setAngle(Phaser.Math.Between(-8, 8));
    }

    g.lastX = p.x;
    g.lastY = p.y;
    this.updateGestureHint();
  }

  private handleGestureEnd(p: Phaser.Input.Pointer): void {
    const g = this.gesture;
    if (!g) return;
    this.gesture = undefined;
    if (this.inputFrozen || this.transitioning) return;

    // swipe：横向来回 3 次；circle：绕满 1.2 圈
    const done = g.kind === "swipe"
      ? g.strokes >= 3 && g.travel >= 400
      : g.angleSum >= Math.PI * 2 * 1.2;

    if (done) {
      this.updateGestureHint();
      this.onTargetHit();
    } else {
      this.showHint(p);
      this.updateGestureHint();
    }
  }

  /** 手势进度提示：未开始时给操作指引，进行中显示进度 */
  private updateGestureHint(): void {
    if (!this.gestureHint) return;
    const config = PROCESS_TASKS[this.taskIndex];
    const s = config?.steps[this.step];
    let msg = "";

    // 旋转步骤
    if (s?.rotate) {
      const cfg = s.rotate;
      const need = Math.abs(cfg.toAngle - cfg.fromAngle) - (cfg.tolerance ?? 20);
      const r = this.rotateState;
      msg = r
        ? "拧动中… " + Math.min(100, Math.round((r.progress / need) * 100)) + "%"
        : "按住橙色手柄，往下拧成竖直";
    } else if (s?.gesture) {
      const g = this.gesture;
      if (!g) {
        msg = s.gesture === "swipe"
          ? (this.gestureSprite ? "按住牙刷，左右来回刷 3 次" : "按住刷子，左右来回刷 3 次")
          : "按住疏通器，画圈搅动 1 圈";
      } else if (g.kind === "swipe") {
        msg = "来回刷洗中… " + Math.min(3, g.strokes) + "/3";
      } else {
        const pct = Math.min(100, Math.round((g.angleSum / (Math.PI * 2 * 1.2)) * 100));
        msg = "画圈搅动中… " + pct + "%";
      }
    }

    // 没有手势/旋转步骤时彻底隐藏，避免空文字仍渲染出底色白块
    this.gestureHint.setText(msg).setVisible(!!msg);
  }

  /** 手势轨迹：沿路径留下淡橙色小点，自动淡出 */
  private spawnTrail(x: number, y: number): void {
    const g = this.gesture;
    if (!g) return;
    if (Phaser.Math.Distance.Between(x, y, g.lastTrailX, g.lastTrailY) < 26) return;
    g.lastTrailX = x;
    g.lastTrailY = y;
    // 牙刷刷洗时给出轻脆的「唰唰」反馈；管道画圈不加声音，避免持续吵闹
    if (this.gestureSprite) audio.play("brush");
    const dot = this.add.circle(x, y, 7, 0xEFA46A, 0.7).setDepth(11);
    this.tweens.add({
      targets: dot,
      alpha: 0, scale: 0.3, duration: 520, ease: "Sine.easeOut",
      onComplete: () => dot.destroy()
    });
  }

  /** 工具栏道具拖到画布上松手：判定是否落在当前步骤的目标区域 */
  private onToolDrop(id: string, x: number, y: number): boolean {
    const config = PROCESS_TASKS[this.taskIndex];
    const s = config.steps[this.step];

    // 生熟分区切菜阶段1：把对应的刀拖到砧板上，切该砧板上的食材
    if (s.sortCutting && this.sortStage === 1) {
      const knife = s.sortCutting.knives.find((k) => k.id === id);
      if (!knife || this.inputFrozen || this.transitioning) return false;
      const rect = this.game.canvas.getBoundingClientRect();
      const gx = (x / rect.width) * this.scale.width;
      const gy = (y / rect.height) * this.scale.height;
      const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
      const originX = this.scale.width / 2 - (s.iw * scale) / 2;
      const originY = this.scale.height / 2 - (s.ih * scale) / 2;
      const ix = (gx - originX) / scale;
      const iy = (gy - originY) / scale;
      const board = s.sortCutting.boards[knife.board];
      const inBoard = ix >= board.x && ix <= board.x + board.w &&
        iy >= board.y && iy <= board.y + board.h;
      if (!inBoard) {
        const want = knife.board === "raw" ? "粉色砧板" : "绿色砧板";
        this.hud?.showToast("「" + knife.label + "」要拖到" + want + "上。");
        return false;
      }
      const targets = this.sortItems.filter((it) => it.board === knife.board && !it.cut);
      if (!targets.length) {
        this.hud?.showToast("这块砧板上的食材已经切好了。");
        return false;
      }
      targets.forEach((it) => {
        it.cut = true;
        this.tweens.killTweensOf(it.obj);
        it.obj.setTexture(it.cutKey);
        const src = this.textures.get(it.cutKey).getSourceImage() as HTMLImageElement;
        const fit = Math.min(it.obj.displayWidth / src.width, it.obj.displayHeight / src.height);
        it.obj.setDisplaySize(src.width * fit, src.height * fit).setDepth(9);
      });
      audio.play("chop");
      this.updateSortHint();
      const left = this.sortItems.filter((it) => !it.cut);
      if (left.length) {
        this.hud?.showToast("「" + knife.label + "」切好了，还有 " + left.length + " 样。");
      } else {
        this.hud?.setToolbarItems([]);
        this.hud?.showToast(PROCESS_TASKS[this.taskIndex].name + "切好了！");
        this.transitioning = true;
        this.time.delayedCall(700, () => this.onTargetHit());
      }
      return true;
    }

    // 清洁完成：把工具栏里的食物逐件拖回冰箱的对应位置
    if (s.fridgeLoad) {
      const food = s.fridgeLoad.items.find((f) => f.id === id && !this.fridgePlaced.has(f.id));
      if (!food || this.inputFrozen || this.transitioning) return false;
      const rect = this.game.canvas.getBoundingClientRect();
      const gx = (x / rect.width) * this.scale.width;
      const gy = (y / rect.height) * this.scale.height;
      const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
      const originX = this.scale.width / 2 - (s.iw * scale) / 2;
      const originY = this.scale.height / 2 - (s.ih * scale) / 2;
      const ix = (gx - originX) / scale;
      const iy = (gy - originY) / scale;
      const drop = s.fridgeLoad.dropRect;
      if (ix < drop.x || ix > drop.x + drop.w || iy < drop.y || iy > drop.y + drop.h) return false;
      this.fridgePlaced.add(food.id);
      const obj = this.add.image(
        originX + food.x * scale, originY + food.y * scale, food.key
      ).setDisplaySize(food.w * scale, food.h * scale).setDepth(7);
      this.fridgePlacedSprites.set(food.id, obj);
      audio.play("pick");
      this.refreshToolbar(s, config);
      this.updateFridgeHint(s);
      const left = s.fridgeLoad.items.filter((f) => !this.fridgePlaced.has(f.id));
      if (left.length) {
        this.hud?.showToast("「" + food.label + "」放回去了，还有 " + left.length + " 样。");
      } else {
        this.hud?.showToast("冰箱整理好啦！");
        this.transitioning = true;
        this.time.delayedCall(700, () => this.onTargetHit());
      }
      return true;
    }

    const required = s.requireTool ? [s.requireTool] : (s.toolSequence ?? []);
    if (!required.length || this.inputFrozen || this.transitioning) return false;
    const pending = required.filter((toolId) => !this.sequenceDone.includes(toolId));
    if (pending[0] !== id) {
      const first = TOOL_ITEMS[pending[0]]?.label ?? pending[0];
      this.hud?.showToast(`先拖「${first}」。`);
      return false;
    }

    // x/y 是相对画布的 CSS 像素，换算成游戏坐标
    const rect = this.game.canvas.getBoundingClientRect();
    const gx = (x / rect.width) * this.scale.width;
    const gy = (y / rect.height) * this.scale.height;
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const ix = (gx - originX) / scale;
    const iy = (gy - originY) / scale;

    const inRect = !!s.hitRect &&
      ix >= s.hitRect.x && ix <= s.hitRect.x + s.hitRect.w &&
      iy >= s.hitRect.y && iy <= s.hitRect.y + s.hitRect.h;
    const dist = Phaser.Math.Distance.Between(ix, iy, s.target.x, s.target.y);
    if (!inRect && dist > s.radius) return false;

    // 多工具步骤：先收第一件，保留工具栏并提示下一件，全部放好才推进
    if (pending.length > 1) {
      this.sequenceDone.push(id);
      const next = pending[1];
      this.hud?.showToast(`${TOOL_ITEMS[id]?.label ?? id}放好了，接着拖「${TOOL_ITEMS[next]?.label ?? next}」。`);
      this.refreshToolbar(s, config);
      return true;
    }

    // 放对了：常驻工具保留，其余清掉，给反馈
    if (!config.persistentTools?.includes(id)) this.hud?.setToolbarItems([]);
    else this.refreshToolbar(s, config);
    this.hud?.showToast(TOOL_ITEMS[id]?.successText ?? "放好了。");

    // 倒疏通剂：先播倾倒动效，动效结束再切到下一步（8.png）
    if (s.pourEffect) {
      this.playPourEffect(s, ix, iy, () => this.onTargetHit());
    } else {
      this.onTargetHit();
    }
    return true;
  }

  /**
   * 倾倒动效：瓶子从右上飞入，转到瓶口朝左下对准地漏，液体流进地漏口，
   * 瓶子与液体淡出后直接推进下一步。瓶子是用户抠好的透明 PNG，无需混合处理。
   * 整段动效放慢到约 3.4 秒，让玩家看清倒的过程。动效期间锁住输入。
   */
  private playPourEffect(s: ProcessStep, ix: number, iy: number, done: () => void): void {
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const tx = originX + ix * scale;   // 地漏口（游戏坐标）
    const ty = originY + iy * scale;

    audio.play("pour");
    this.transitioning = true;
    const bh = 240;                          // 瓶子显示高度
    const bw = bh * (122 / 269);             // 用户抠图的宽高比（透明边已裁掉）
    // 瓶口在图片顶部中心，旋转 -135° 后瓶口落在瓶身左下方，正对地漏
    const endAngle = -135;
    const rad = Phaser.Math.DegToRad(endAngle);
    const capDX = (bh / 2) * Math.sin(rad);   // 瓶口相对瓶身中心的偏移
    const capDY = -(bh / 2) * Math.cos(rad);
    const endX = tx + 95;
    const endY = ty - bh * 0.55;

    const bottle = this.add.image(endX + 115, endY - 175, "pour-bottle")
      .setDisplaySize(bw, bh)
      .setOrigin(0.5, 0.5)
      .setAngle(-50)
      .setAlpha(0)
      .setDepth(20);

    // 液体：从瓶口流进地漏；落点水花单独画在世界坐标，不跟着液柱旋转
    const stream = this.add.graphics().setDepth(19);
    const splash = this.add.graphics().setDepth(19);
    const drawStream = (alpha: number) => {
      stream.clear();
      splash.clear();
      if (alpha <= 0) return;
      const sx = endX + capDX;
      const sy = endY + capDY;
      const ex = tx;
      const ey = ty;
      const len = Phaser.Math.Distance.Between(sx, sy, ex, ey);
      const ang = Math.atan2(ey - sy, ex - sx);
      stream.fillStyle(0xd9ecf5, alpha * 0.85);
      stream.fillRoundedRect(-5, 0, 10, len, 5);
      stream.setPosition(sx, sy).setRotation(ang);
      splash.fillStyle(0xcfe6f2, alpha * 0.7);
      splash.fillEllipse(ex, ey, 42, 16);
    };

    // 飞入并翻转到正确方向（放慢到 900ms）
    this.tweens.add({
      targets: bottle,
      x: endX,
      y: endY,
      angle: endAngle,
      alpha: 1,
      duration: 900,
      ease: "Sine.easeOut",
      onComplete: () => {
        // 液体流下 + 瓶子轻微晃动，然后一起淡出（放慢到 2200ms）
        this.tweens.addCounter({
          from: 0, to: 1, duration: 2200, ease: "Sine.easeInOut",
          onUpdate: (tw) => {
            const t = tw.getValue() ?? 0;
            const alpha = t < 0.75 ? Math.min(1, t / 0.12) : Math.max(0, 1 - (t - 0.75) / 0.25);
            drawStream(alpha);
            bottle.setAlpha(Math.max(0, 1 - Math.max(0, (t - 0.8) / 0.2)));
          },
          onComplete: () => {
            stream.destroy();
            splash.destroy();
            bottle.destroy();
            done();
          }
        });
      }
    });
  }
}
