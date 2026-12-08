import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { PROCESS_TASKS } from "../processTaskData";
import {
  TASKS,
  getHudTasksByPlace,
  isTaskDone,
  setTaskDone,
  placeBackground,
  placeLabel
} from "../taskState";
import { startTaskScene } from "../taskNavigation";
import { audio } from "../audio";

/**
 * TaskScene — 通用任务详情页
 * ============================================================
 * 所有「去完成」都跳到这里，通过 scene data 传入 taskIndex / from。
 * - 连接 Wi-Fi：图片放大铺满，左上说明弹窗，点图中亮处推进步骤
 * - 其它任务：优先加载 public/images/tasks/<image>（你做的拆分图）
 * - 图还没放时用地点背景 + 暖色卡片占位，流程照样完整
 */
export class TaskScene extends ExploreScene {
  private hud?: GameHUD;
  private taskIndex = 0;
  private fromScene = "HomeScene";
  private detailKey = "task-detail";
  private placeKey = "task-place";
  /** 完成态已安排自动返回，避免连点重复触发 */
  private autoReturnScheduled = false;
  /** 进入时已完成：查看模式，不重复完成、不自动退回 */
  private viewOnly = false;
  private readonly worldWidth = 1650;
  private readonly worldHeight = 930;

  /** 6 张原图，6 个步骤依次对应；已去掉原第 5 步的箭头流程 */
  private readonly wifiImageKeys = [
    "wifi-img-1",
    "wifi-img-2",
    "wifi-img-3",
    "wifi-img-4",
    "wifi-img-5",
    "wifi-img-6"
  ];

  /** 6 个步骤对应的图片 key */
  private readonly wifiStepKeys = [
    "wifi-img-1",
    "wifi-img-2",
    "wifi-img-3",
    "wifi-img-4",
    "wifi-img-5",
    "wifi-img-6"
  ];

  /**
   * target / radius 都使用「过程图原图像素」坐标，显示时再按当前图片的缩放换算，
   * 这样不同尺寸的过程图（如第 4 张 1920×1080）也能把呼吸圈套准。
   */
  private readonly wifiSteps: {
    text: string;
    hint: string;
    wrong?: string;
    target: { x: number; y: number };
    radius: number;
  }[] = [
    {
      text: "先看看客厅电视柜上的路由器：红灯亮着，说明网络还没连上。",
      wrong: "这里按了没反应，路由器亮红灯说明网络还没连上，得找对位置。",
      hint: "点一下路由器中间亮红灯的位置。",
      target: { x: 770, y: 565 },
      radius: 90
    },
    {
      text: "先看电源这边：黑色电源线插在最左边的圆口上，点它确认接好了。",
      wrong: "先别急着动网线，电源还没排查呢，点一下左边那根黑色电源线。",
      hint: "黑色电源线插在路由器最左边的圆口上，点它。",
      target: { x: 630, y: 640 },
      radius: 90
    },
    {
      text: "先拔掉电源线，等几秒，排除电源接触不良的问题。",
      wrong: "还没拔掉电源呢，得先把插头从插座上取下来。",
      hint: "桌上那个黑色小插头就是电源插头，点一下。",
      target: { x: 575, y: 755 },
      radius: 95
    },
    {
      text: "把电源线插回去，红灯还亮着。把网线从蓝色口挪到黄色 WAN 口。",
      wrong: "红灯还亮着，网线得插到黄色 WAN 口才会恢复。",
      hint: "点黄色 WAN 口，把网线换过去。",
      target: { x: 870, y: 738 },
      radius: 100
    },
    {
      text: "网线换到黄色 WAN 口，指示灯终于变绿了！",
      wrong: "灯还没变绿，点黄色 WAN 口确认连接成功。",
      hint: "点一下插着网线的黄色 WAN 口确认。",
      target: { x: 775, y: 640 },
      radius: 90
    },
    {
      text: "手机显示「已连接 Wi-Fi」，网络恢复啦。",
      wrong: "手机还没连上，得在屏幕上确认「已连接 Wi-Fi」。",
      hint: "点一下手机屏幕上的「已连接 Wi-Fi」。",
      target: { x: 1354, y: 834 },
      radius: 150
    }
  ];

  private wifiStep = 0;
  private wifiTransitioning = false;
  private wifiImage?: Phaser.GameObjects.Image;
  private wifiRing?: Phaser.GameObjects.Arc;
  /** 外扩涟漪：两个错相位环持续向外扩散，比明暗呼吸更抓眼 */
  private wifiRipples: Phaser.GameObjects.Arc[] = [];
  private wifiCounter?: Phaser.GameObjects.Text;
  private wifiText?: Phaser.GameObjects.Text;
  private wifiPrevBg?: Phaser.GameObjects.Graphics;
  private wifiPrevText?: Phaser.GameObjects.Text;
  private wifiDots: Phaser.GameObjects.Arc[] = [];

  constructor() {
    super("TaskScene");
  }

  private startStep = 0;

  init(data: { taskIndex?: number; from?: string; startStep?: number }) {
    this.taskIndex = data.taskIndex ?? 0;
    this.fromScene = data.from ?? "HomeScene";
    this.startStep = data.startStep ?? 0;
    this.wifiStep = 0;
    this.wifiTransitioning = false;
    this.autoReturnScheduled = false;
    this.viewOnly = isTaskDone(this.taskIndex);
    this.wifiDots = [];
  }

  preload() {
    const task = TASKS[this.taskIndex];
    if (!task) return;

    // 贴图 key 必须带任务索引，且先移除旧 key：
    // Phaser 的贴图管理器不会覆盖同名 key，否则切任务时会显示上一张图。
    this.detailKey = "task-detail-" + this.taskIndex;
    this.placeKey = "task-place-" + this.taskIndex;
    if (this.textures.exists(this.detailKey)) this.textures.remove(this.detailKey);
    if (this.textures.exists(this.placeKey)) this.textures.remove(this.placeKey);

    // 拆分图：放一张就显示一张；没放也不影响（load 失败不会崩）
    this.load.image(this.detailKey, "./images/tasks/" + task.image);
    this.load.image(this.placeKey, placeBackground(task.place));

    // Wi-Fi 任务：6 张过程图单独加载，避免和通用详情图共用 key
    if (this.taskIndex === 0) {
      this.wifiImageKeys.forEach((key, i) => {
        if (this.textures.exists(key)) this.textures.remove(key);
        this.load.image(key, "./images/tasks/wifi-step-0" + (i + 1) + ".jpg");
      });
    }
  }

  create() {
    const task = TASKS[this.taskIndex];
    if (!task) {
      this.scene.start(this.fromScene);
      return;
    }

    // 1~9 号家庭任务：转到通用过程图流程（和 Wi-Fi 同款交互）
    if (PROCESS_TASKS[this.taskIndex]) {
      this.scene.start("ProcessTaskScene", {
        taskIndex: this.taskIndex,
        from: this.fromScene,
        startStep: this.startStep
      });
      return;
    }

    const w = this.worldWidth;
    const h = this.worldHeight;

    // 任务页沿用家中极轻底噪
    audio.startAmbient("home");

    // HUD 先建好，Wi-Fi 流程最后一步要更新进度 / 弹提示
    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace(TASKS[this.taskIndex]?.place ?? "living"),
      onExit: () => this.scene.start(this.fromScene),
      onModalChange: (open) => {
        if (open) this.freezeInput();
        else this.unfreezeInput();
      },
      // 任务页里再点其它任务的「去完成」→ 继续跳对应任务页
      onTaskGo: (_t, index) => {
        if (index === this.taskIndex) return;
        startTaskScene(this.scene, index, this.fromScene);
      }
    });

    if (this.taskIndex === 0) {
      // 连接 Wi-Fi：放大图片 + 说明弹窗 + 点击图中目标推进
      this.createWifiFlow(this.scale.width, this.scale.height);
    } else {
      // 其它任务：拆分图优先，其次是地点场景图
      const bgKey = this.textures.exists(this.detailKey)
        ? this.detailKey
        : this.textures.exists(this.placeKey)
          ? this.placeKey
          : undefined;

      if (bgKey) {
        const bg = this.add.image(w / 2, h / 2, bgKey);
        // 拆分图按原始比例居中铺满；场景图按世界尺寸拉伸
        if (bgKey === this.detailKey) {
          const scale = Math.max(w / bg.width, h / bg.height);
          bg.setScale(scale);
        } else {
          bg.setDisplaySize(w, h);
        }
        bg.setDepth(0);
        // 叠一层柔和奶白，保证文字/按钮可读、风格统一
        const veil = this.add.rectangle(w / 2, h / 2, w, h, 0xfff5e8, 0.22);
        veil.setDepth(1);
      } else {
        this.cameras.main.setBackgroundColor("#F6E7D6");
      }

      // 任务信息卡（居中偏上）
      this.createInfoCard(task.name, task.tip, placeLabel(task.place), isTaskDone(this.taskIndex));

      // 简易镜头控制（有世界背景时可轻微平移）
      this.setupControls(w, h);
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.hud?.destroy();
      this.hud = undefined;
    });
  }

  /** 连接 Wi-Fi：放大过程图 + 左上说明弹窗 + 点击图中亮处推进 */
  private createWifiFlow(w: number, h: number): void {
    this.cameras.main.setBackgroundColor("#F8ECDF");

    // 图片放大铺满画布（两张图比例接近 16:9，铺满后几乎不裁切）
    this.wifiImage = this.add.image(w / 2, h / 2, this.wifiStepKeys[0]);
    const coverScale = Math.max(w / this.wifiImage.width, h / this.wifiImage.height);
    this.wifiImage.setScale(coverScale).setDepth(0);
    this.wifiImage.setInteractive({ useHandCursor: true });
    this.wifiImage.on("pointerdown", (pointer: Phaser.Input.Pointer) => this.handleWifiTap(pointer));

    // 极淡奶白罩层，让画面和 HUD 风格更统一
    const veil = this.add.rectangle(w / 2, h / 2, w, h, 0xfff3e4, 0.06);
    veil.setDepth(1);

    // 闪烁灯效全部去掉：过程图里本身已有红灯/绿灯，不再叠加合成灯。
    // 呼吸圈坐标直接用 1100×620 的游戏内坐标（Wi-Fi 流程按画布尺寸铺图）。

    // 呼吸提示圈：指出这一步该点哪里
    this.wifiRing = this.add.circle(0, 0, 28);
    this.wifiRing.setFillStyle(0xffffff, 0.16);
    this.wifiRing.setStrokeStyle(3, 0xEFA46A, 0.95);
    this.wifiRing.setDepth(4);
    this.tweens.add({
      targets: this.wifiRing,
      alpha: { from: 1, to: 0.42 },
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut"
    });

    // 外扩涟漪：两个错相位环从小扩大到 1.9 倍并淡出，持续向外招呼
    this.wifiRipples = [0, 1].map((i) => {
      const ripple = this.add.circle(0, 0, 28);
      ripple.setFillStyle(0xffffff, 0.1);
      ripple.setStrokeStyle(2.5, 0xEFA46A, 0.9);
      ripple.setDepth(3);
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

    // 左上角说明弹窗（缩小版奶白圆角卡片）
    const card = this.add.graphics();
    card.fillStyle(0xfffaf2, 0.92);
    card.fillRoundedRect(70, 68, 440, 150, 18);
    card.lineStyle(1.5, 0xffffff, 0.95);
    card.strokeRoundedRect(70, 68, 440, 150, 18);
    card.setDepth(10);

    this.wifiCounter = this.add.text(96, 92, "", {
      fontFamily: "Microsoft YaHei",
      fontSize: "14px",
      color: "#9A6846"
    }).setOrigin(0, 0.5).setDepth(11);

    this.wifiText = this.add.text(96, 114, "", {
      fontFamily: "Microsoft YaHei",
      fontSize: "14px",
      color: "#5A3E2A",
      lineSpacing: 3,
      // 中文没有空格，必须开高级换行才能按字断行，否则文字冲出说明卡
      wordWrap: { width: 390, useAdvancedWrap: true }
    }).setOrigin(0, 0).setDepth(11);

    // 步骤小圆点
    for (let i = 0; i < this.wifiSteps.length; i++) {
      const dot = this.add.circle(330 + i * 14, 92, 3.5, 0xffffff, 0.35);
      dot.setDepth(11);
      this.wifiDots.push(dot);
    }

    // 上一步按钮
    this.wifiPrevBg = this.add.graphics();
    this.wifiPrevBg.fillStyle(0xfff4e6, 0.95);
    this.wifiPrevBg.fillRoundedRect(96, 174, 88, 36, 18);
    this.wifiPrevBg.lineStyle(1, 0xd9b899, 0.9);
    this.wifiPrevBg.strokeRoundedRect(96, 174, 88, 36, 18);
    this.wifiPrevBg.setDepth(12);

    this.wifiPrevText = this.add.text(140, 192, "← 上一步", {
      fontFamily: "Microsoft YaHei",
      fontSize: "13px",
      color: "#6A4A34"
    }).setOrigin(0.5).setDepth(13);

    const prevHit = this.add.rectangle(140, 192, 88, 36, 0xffffff, 0);
    prevHit.setDepth(14).setInteractive({ useHandCursor: true });
    prevHit.on("pointerdown", () => {
      if (!this.wifiTransitioning) this.showWifiStep(this.wifiStep - 1);
    });

    this.showWifiStep(0);
  }

  private handleWifiTap(pointer: Phaser.Input.Pointer): void {
    if (this.inputFrozen || this.wifiTransitioning) return;

    const step = this.wifiSteps[this.wifiStep];
    const img = this.wifiImage;
    if (!img) return;
    // target/radius 都是「过程图原图像素」，先把点击点换算回图片像素再判定
    const s = img.scaleX;
    const ox = img.x - (img.width * s) / 2;
    const oy = img.y - (img.height * s) / 2;
    const dist = Phaser.Math.Distance.Between(
      (pointer.x - ox) / s,
      (pointer.y - oy) / s,
      step.target.x,
      step.target.y
    );

    if (dist <= step.radius) {
      this.onWifiTargetHit();
    } else {
      this.showWifiHint(pointer);
    }
  }

  private onWifiTargetHit(): void {
    audio.play("step");
    const last = this.wifiSteps.length - 1;

    if (this.wifiStep === last) {
      if (this.viewOnly) {
        // 查看模式：停在当前页，可用「← 上一步」回看
        this.hud?.showToast("已看完全部步骤，可用「← 上一步」回看。");
        return;
      }
      if (!isTaskDone(0)) {
        setTaskDone(0, true);
        this.hud?.setTasks(getHudTasksByPlace(TASKS[this.taskIndex]?.place ?? "living"));
        this.hud?.showToast("连接 Wi-Fi 完成！");
      }
      // 完成后短暂停留即自动退回来源页面（2026-11-29 试玩反馈：2.5 秒太久）
      if (!this.autoReturnScheduled) {
        this.autoReturnScheduled = true;
        this.time.delayedCall(1200, () => this.scene.start(this.fromScene));
      }
      return;
    }

    // 轻微淡出淡入切到下一张图
    this.wifiTransitioning = true;
    this.tweens.add({
      targets: this.wifiImage,
      alpha: 0.18,
      duration: 200,
      ease: "Sine.easeIn",
      onComplete: () => {
        this.showWifiStep(this.wifiStep + 1);
        this.tweens.add({
          targets: this.wifiImage,
          alpha: 1,
          duration: 260,
          ease: "Sine.easeOut",
          onComplete: () => {
            this.wifiTransitioning = false;
          }
        });
      }
    });
  }

  private showWifiStep(index: number): void {
    const last = this.wifiSteps.length - 1;
    this.wifiStep = Phaser.Math.Clamp(index, 0, last);
    const step = this.wifiSteps[this.wifiStep];

    // 每张过程图尺寸可能不同（如第 4 张为 1920×1080），逐张重新按画布铺满，
    // 呼吸圈再按「图片像素 → 画布坐标」换算，保证永远套在图上物体上。
    const img = this.wifiImage;
    if (img) {
      img.setTexture(this.wifiStepKeys[this.wifiStep]);
      const s = Math.max(this.scale.width / img.width, this.scale.height / img.height);
      img.setScale(s).setPosition(this.scale.width / 2, this.scale.height / 2);
      const ox = img.x - (img.width * s) / 2;
      const oy = img.y - (img.height * s) / 2;
      const rx = ox + step.target.x * s;
      const ry = oy + step.target.y * s;
      // 进入新步骤：呼吸圈恢复暖橙（上一步点错变红的颜色在这里清掉）
      this.setGuideRingColor(this.wifiRing, this.wifiRipples, false);
      this.wifiRing?.setPosition(rx, ry).setVisible(true);
      this.wifiRipples.forEach((r) => r.setPosition(rx, ry).setVisible(true));
    }
    this.wifiCounter?.setText("第 " + (this.wifiStep + 1) + " / " + this.wifiSteps.length + " 步");
    this.wifiText?.setText(step.text);

    // 上一步在第 1 步时变淡
    const prevAlpha = this.wifiStep === 0 ? 0.4 : 1;
    this.wifiPrevBg?.setAlpha(prevAlpha);
    this.wifiPrevText?.setAlpha(prevAlpha);

    this.wifiDots.forEach((dot, i) => {
      dot.setFillStyle(i <= this.wifiStep ? 0xB57A52 : 0xffffff, i <= this.wifiStep ? 0.95 : 0.35);
    });
  }

  private showWifiHint(pointer: Phaser.Input.Pointer): void {
    audio.play("error");
    const step = this.wifiSteps[this.wifiStep];
    this.hud?.showToast(step.wrong ?? step.hint);
    if (this.wifiImage) {
      this.playWrongFeedback(this.wifiRing, pointer.x, pointer.y, this.wifiRipples);
    }
  }

  /** 居中信息卡：任务名 + 提示 + 地点，没有拆分图时也好看 */
  private createInfoCard(name: string, tip: string, place: string, done: boolean): void {
    const cx = this.scale.width / 2;
    const cy = this.scale.height / 2;

    const card = this.add.container(cx, cy - 40);
    card.setDepth(10).setScrollFactor(0);

    const g = this.add.graphics();
    g.fillStyle(0xfffaf2, 0.82);
    g.fillRoundedRect(-300, -110, 600, 220, 24);
    g.lineStyle(1.5, 0xffffff, 0.9);
    g.strokeRoundedRect(-300, -110, 600, 220, 24);
    card.add(g);

    const placeText = this.add.text(0, -78, place + (done ? "  ·  已完成" : ""), {
      fontFamily: "Microsoft YaHei",
      fontSize: "20px",
      color: "#9A6846"
    }).setOrigin(0.5);
    card.add(placeText);

    const title = this.add.text(0, -30, name, {
      fontFamily: "Microsoft YaHei",
      fontSize: "40px",
      fontStyle: "bold",
      color: "#5A3E2A"
    }).setOrigin(0.5);
    card.add(title);

    const tipText = this.add.text(0, 38, tip, {
      fontFamily: "Microsoft YaHei",
      fontSize: "22px",
      color: "#8A6A50",
      align: "center",
      wordWrap: { width: 540 }
    }).setOrigin(0.5);
    card.add(tipText);
  }
}
