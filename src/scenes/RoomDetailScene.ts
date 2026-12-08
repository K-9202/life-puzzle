
import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { PROCESS_TASKS } from "../processTaskData";
import { getHudTasksByPlace, setTaskDone, isTaskDone, type TaskPlace } from "../taskState";
import { startTaskScene } from "../taskNavigation";
import { getPhase, onPhaseChange, type TimePhase } from "../timeState";
import { audio } from "../audio";

/** 一个「撞见麻烦」的触发点：点在受影响的生活物件上，先弹动机独白再决定去不去处理 */
interface MotiveHit {
  taskIndex: number;
  label: string;
  text: string;
  rect: { x: number; y: number; w: number; h: number };
  labelY: number;
  /** true=点物件先进入过程图，由图里的目标点触发独白（如冰箱→变质番茄） */
  discover?: boolean;
  /** 「去处理」时从第几步开始（0 基）：如顶灯已在卧室，跳过「进卧室」那步 */
  startStep?: number;
  /** 自定义选项（替代默认「去处理/稍后再说」）：如花洒分「出水变少/破裂漏水」两条流程 */
  options?: { label: string; taskIndex: number }[];
}

export class RoomDetailScene extends ExploreScene {
  private imageKey: string;
  private imagePath: string;
  private hud?: GameHUD;

  /** 厨房背景随时间阶段变化（与主页面卧室同节奏） */
  private roomImage?: Phaser.GameObjects.Image;
  private roomFadeImage?: Phaser.GameObjects.Image;
  private unsubscribePhase?: () => void;

  private readonly worldWidth = 1650;
  private readonly worldHeight = 930;

  /** 按 1650×930 背景图实测；医院、菜市场及挑选页不在此列 */
  private readonly motiveHits: Record<string, MotiveHit[]> = {
    KitchenScene: [
      { taskIndex: 3, label: "生肉", text: "生肉和熟食放一起了？", rect: { x: 425, y: 393, w: 100, h: 55 }, labelY: 360 },
      // 冰箱整台都可点：旧热区只盖下半截（y530~880），点冷藏室门没反应
      { taskIndex: 4, label: "冰箱", text: "这盒番茄好像坏了。", rect: { x: 15, y: 190, w: 360, h: 720 }, labelY: 165, discover: true },
      { taskIndex: 9, label: "锅", text: "锅冒烟起火了！", rect: { x: 1370, y: 360, w: 180, h: 100 }, labelY: 330 },
      { taskIndex: 2, label: "灶台阀门", text: "有股煤气味……", rect: { x: 1340, y: 510, w: 260, h: 60 }, labelY: 480 },
      { taskIndex: 7, label: "烤箱", text: "哎哟，烫到了！", rect: { x: 1340, y: 580, w: 290, h: 290 }, labelY: 550 }
    ],
    BathroomScene: [
      // 新图（2026-11-28 替换）：水龙头在台盆上方，地漏在柜子右下方地面，花洒喷头在右上角
      { taskIndex: 1, label: "热水龙头", text: "水怎么不热了？", rect: { x: 795, y: 370, w: 62, h: 105 }, labelY: 340 },
      { taskIndex: 5, label: "地漏", text: "水怎么下不去了？", rect: { x: 1150, y: 755, w: 110, h: 75 }, labelY: 725 },
      { taskIndex: 8, label: "花洒", text: "花洒出问题了，是哪种情况？",
        rect: { x: 1180, y: 10, w: 170, h: 420 }, labelY: 450,
        options: [
          { label: "出水变少", taskIndex: 8 },
          { label: "破裂漏水", taskIndex: 13 }
        ] }
    ],
    BedroomDetailScene: [
      // 坏的是天花板顶灯（吸顶灯），不是床头柜台灯；卧室换图后灯移到画面顶部偏左
      // 原图约 (540, 20)，按 1650×930 世界坐标换算后热区落在 x≈500 一带
      { taskIndex: 6, label: "顶灯", text: "灯怎么不亮了？", rect: { x: 470, y: 0, w: 150, h: 100 }, labelY: 120, startStep: 1 }
    ]
  };

  constructor(
    sceneKey: string,
    imageFile: string
  ) {
    super(sceneKey);

    this.imageKey = sceneKey + "-background";
    this.imagePath = imageFile;
  }

  preload() {
    this.load.image(
      this.imageKey,
      "./images/" + this.imagePath
    );
    // 厨房随主页面时间变化：额外加载黄昏/夜晚两张背景
    if (this.scene.key === "KitchenScene") {
      this.load.image("kitchen-dusk", "./images/kitchen-dusk.jpg");
      this.load.image("kitchen-night", "./images/kitchen-night.jpg");
    }
  }

  create() {
    const withTime = this.scene.key === "KitchenScene";
    const phase = getPhase();

    // 当前房间背景（厨房按当前时间阶段选图）
    const room = this.add.image(
      this.worldWidth / 2,
      this.worldHeight / 2,
      withTime ? this.phaseTextureKey(phase) : this.imageKey
    );

    room.setDisplaySize(
      this.worldWidth,
      this.worldHeight
    );

    room.setDepth(0);

    if (withTime) {
      this.roomImage = room;
      // 淡入层：切阶段时替换纹理并从透明淡入，盖住底图
      this.roomFadeImage = this.add.image(
        this.worldWidth / 2,
        this.worldHeight / 2,
        this.phaseTextureKey(phase)
      );
      this.roomFadeImage.setDisplaySize(this.worldWidth, this.worldHeight).setDepth(0.1).setAlpha(0);

      // 订阅主页面的时间阶段变化，自动交叉淡入
      this.unsubscribePhase = onPhaseChange((next, previous) => {
        if (next !== previous) this.crossfadeRoom(next);
      });
    }

    // 镜头和移动控制
    this.setupControls(
      this.worldWidth,
      this.worldHeight
    );

    // 各房间进场即播放对应底噪；离开场景时统一停止
    if (this.scene.key === "BathroomScene") audio.startAmbient("water");
    else if (this.scene.key === "KitchenScene") audio.startAmbient("kitchen");
    else audio.startAmbient("home");

    // 与主页面同一套 HUD：返回钮 + 任务胶囊 + 收起式任务面板
    // 房间内只显示属于该房间的任务（主页面仍显示全部）
    const place: TaskPlace = this.scene.key === "KitchenScene" ? "kitchen"
      : this.scene.key === "BathroomScene" ? "bathroom"
      : this.scene.key === "BedroomDetailScene" ? "bedroom" : "living";
    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace(place),
      onExit: () => this.scene.start("HomeScene"),
      onModalChange: (open) => {
        if (open) this.freezeInput();
        else this.unfreezeInput();
      },
      onTaskGo: (_task, index) => this.openTask(index),
      onTaskComplete: (_task, index) => setTaskDone(index, true)
    });

    // 生活物件的动机触发：和主页面电视同一套节奏
    this.createMotiveHits();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.unsubscribePhase?.();
      this.unsubscribePhase = undefined;
      this.hud?.destroy();
      this.hud = undefined;
    });
  }

  /** 厨房：时间阶段 → 背景纹理 key */
  private phaseTextureKey(phase: TimePhase): string {
    if (phase === "dusk") return "kitchen-dusk";
    if (phase === "night") return "kitchen-night";
    return this.imageKey; // 白天沿用原 kitchen.png
  }

  /** 厨房背景交叉淡入：新图从透明叠上来，淡入完成后换底图并清空淡入层 */
  private crossfadeRoom(phase: TimePhase): void {
    const layer = this.roomFadeImage;
    const base = this.roomImage;
    if (!layer || !base) return;
    const key = this.phaseTextureKey(phase);
    this.tweens.killTweensOf(layer);
    layer.setTexture(key).setAlpha(0).setDepth(0.1);
    this.tweens.add({
      targets: layer,
      alpha: 1,
      duration: 1400,
      ease: "Sine.easeInOut",
      onComplete: () => {
        base.setTexture(key).setDepth(0);
        layer.setAlpha(0).setDepth(0.1);
      }
    });
  }

  /** 任务入口归一：任务面板「去完成」和物件独白「去处理」共用 */
  private openTask(index: number, startStep?: number): void {
    // 破裂漏水是花洒的第二条分支流程（不在 13 项任务列表里），直达过程场景
    if (index === 13 && PROCESS_TASKS[13]) {
      this.scene.start("ProcessTaskScene", { taskIndex: 13, from: this.scene.key });
      return;
    }
    startTaskScene(this.scene, index, this.scene.key, { startStep });
  }

  /** 按房间生成动机触发区：点物件先撞见麻烦，再由独白选项决定去不去处理 */
  private createMotiveHits(): void {
    const hits = this.motiveHits[this.scene.key] ?? [];
    hits.forEach((hit) => {
      const cx = hit.rect.x + hit.rect.w / 2;
      const cy = hit.rect.y + hit.rect.h / 2;
      const zone = this.add.rectangle(cx, cy, hit.rect.w, hit.rect.h, 0xffffff, 0)
        .setDepth(10)
        .setInteractive({ useHandCursor: true });

      const label = this.createHitLabel(hit.label, cx, hit.labelY, 20);
      zone.on("pointerover", () => {
        if (this.inputFrozen) return;
        label.setVisible(true);
        this.game.canvas.style.cursor = "pointer";
      });
      zone.on("pointerout", () => {
        label.setVisible(false);
        this.game.canvas.style.cursor = "default";
      });
      zone.on("pointerdown", () => {
        if (this.inputFrozen) return;
        this.playMotive(hit);
      });
    });
  }

  /** 和主页面物件同款的小悬停标签 */
  private createHitLabel(text: string, x: number, y: number, depth: number): Phaser.GameObjects.Container {
    const label = this.add.container(x, y).setDepth(depth).setVisible(false);
    const labelText = this.add.text(0, 0, text, {
      fontFamily: "Microsoft YaHei",
      fontSize: "22px",
      color: "#FFFFFF",
      align: "center"
    }).setOrigin(0.5);
    const bg = this.add.graphics();
    bg.fillStyle(0x5B5752, 0.95);
    bg.fillRoundedRect(
      -labelText.width / 2 - 14,
      -labelText.height / 2 - 8,
      labelText.width + 28,
      labelText.height + 16,
      20
    );
    label.add([bg, labelText]);
    return label;
  }

  /** 动机独白：没做完先发现麻烦，做完只给完成态台词 */
  private playMotive(hit: MotiveHit): void {
    // 多分支物件（花洒：出水变少 / 破裂漏水）的完成状态要按每条分支单独看，
    // 不能因为主任务 8 完成就把整个物件锁进查看模式，否则另一条分支再也选不到。
    const branches = hit.options;
    const hasPendingBranch = branches
      ? branches.some((o) => !isTaskDone(o.taskIndex))
      : !isTaskDone(hit.taskIndex);
    // 未处理的问题配一点拟真声：仅卫生间涉水物件保留（锅/灶台不再单独发声）
    if (hasPendingBranch && (hit.taskIndex === 5 || hit.taskIndex === 8)) audio.play("water");
    // 已完成且没有分支的物件，仍可点开查看过程，不再只弹「已处理好」就结束
    if (!branches && isTaskDone(hit.taskIndex)) {
      this.openTask(hit.taskIndex, hit.startStep);
      return;
    }
    // 发现式：先进入过程图，由图里的目标点（如变质番茄）触发独白
    if (!branches && hit.discover && PROCESS_TASKS[hit.taskIndex]) {
      this.scene.start("ProcessTaskScene", {
        taskIndex: hit.taskIndex,
        from: this.scene.key,
        discoverText: hit.text
      });
      return;
    }
    // 自定义选项（如花洒分「出水变少/破裂漏水」两条流程）；否则用默认「去处理/稍后再说」
    // 已处理的分支保留入口，文案加「已完成·查看」，方便回看，也不会挡住未处理的分支。
    const choices = branches
      ? branches.map((o) => ({
          label: isTaskDone(o.taskIndex) ? o.label + "（已完成·查看）" : o.label,
          onClick: () => this.openTask(o.taskIndex, hit.startStep)
        }))
      : [{ label: "去处理", onClick: () => this.openTask(hit.taskIndex, hit.startStep) }];
    this.hud?.showDlgbar({
      text: hit.text,
      variant: "living",
      options: [{ label: "稍后再说", onClick: () => {} }, ...choices]
    });
  }
}
