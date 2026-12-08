import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { clearBasket, getBasket, getHudTasksByPlace, TASKS } from "../taskState";
import { startTaskScene } from "../taskNavigation";
import { audio } from "../audio";

/**
 * MarketScene — 菜市场：大图 → 分区 → 来回走
 * ============================================================
 * 进门先看到整张菜市场大图，鼠标移到摊位上才显示标签（和主页面房间一致）。
 * 点进分区后是对应场景大图，同样可滚轮缩放 / WASD 拖动。
 * 分区之间用悬停标签切换，不额外放常驻胶囊按钮。
 */
export class MarketScene extends ExploreScene {
  private hud?: GameHUD;
  private fromScene = "HomeScene";

  /** 当前视图：overview 大图 / vegetable 蔬菜区 / fruit 水果区 */
  private view: "overview" | "vegetable" | "fruit" = "overview";

  private bg?: Phaser.GameObjects.Image;
  private overlay?: Phaser.GameObjects.Container;
  private transitioning = false;

  private readonly worldWidth = 1650;
  private readonly worldHeight = 930;
  private readonly marketKeys = ["market-overview", "market-fruit", "market-vegetable"];

  constructor() {
    super("MarketScene");
  }

  init(data: { from?: string; view?: "overview" | "vegetable" | "fruit" }) {
    this.fromScene = data?.from ?? "HomeScene";
    this.view = data?.view ?? "overview";
    this.transitioning = false;
  }

  preload() {
    this.marketKeys.forEach((key) => {
      if (this.textures.exists(key)) this.textures.remove(key);
    });
    this.load.image(this.marketKeys[0], "./images/task-market.png");
    this.load.image(this.marketKeys[1], "./images/tasks/market-fruit.jpg");
    this.load.image(this.marketKeys[2], "./images/tasks/market-vegetable.jpg");
  }

  create() {
    this.cameras.main.setBackgroundColor("#F8ECDF");

    // 背景按世界尺寸铺开，和主页面一样用相机缩放 / 拖动
    this.bg = this.add.image(this.worldWidth / 2, this.worldHeight / 2, this.marketKeys[0]);
    this.bg.setDisplaySize(this.worldWidth, this.worldHeight).setDepth(0);

    this.overlay = this.add.container(0, 0).setDepth(30);

    // 与主页面完全一致的镜头控制（滚轮缩放 + WASD / 方向键拖动）
    this.setupControls(this.worldWidth, this.worldHeight);
    this.resetCamera();

    // 菜市场轻人声底噪
    audio.startAmbient("market");

    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace("market"),
      // 分区图：返回键回菜市场大图；菜市场大图：返回键回主页面
      onExit: () => {
        if (this.view === "overview") this.scene.start(this.fromScene);
        else this.showView("overview");
      },
      onModalChange: (open) => (open ? this.freezeInput() : this.unfreezeInput()),
      // 右下角结账按钮：只有分区视图、购物篮非空时显示
      checkoutButton: {
        text: "🛒 去结账",
        onClick: () => this.openCheckout()
      },
      onTaskGo: (_t, index) => {
        const task = TASKS[index];
        if (task?.place === "market") {
          if (index === 11) {
            this.scene.start("CucumberScene", {
              from: "MarketScene",
              fromView: this.view === "fruit" ? "fruit" : "vegetable",
              marketFrom: this.fromScene
            });
          } else {
            this.showView(index === 10 ? "fruit" : "vegetable");
          }
          return;
        }
        startTaskScene(this.scene, index, "MarketScene");
      }
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.hud?.destroy();
      this.hud = undefined;
    });

    this.renderView();
  }

  /** 相机回到「刚好放下整张图」的状态 */
  private resetCamera(): void {
    const fitZoom = Math.min(
      this.scale.width / this.worldWidth,
      this.scale.height / this.worldHeight
    );
    const camera = this.cameras.main;
    camera.setZoom(fitZoom);
    camera.centerOn(this.worldWidth / 2, this.worldHeight / 2);
  }

  /** 切换视图（带淡入淡出） */
  private showView(view: "overview" | "vegetable" | "fruit"): void {
    if (this.transitioning || view === this.view) return;
    this.transitioning = true;
    this.cameras.main.fadeOut(180, 0, 0, 0);
    this.cameras.main.once("camerafadeoutcomplete", () => {
      this.view = view;
      this.renderView();
      this.cameras.main.fadeIn(220, 0, 0, 0);
      this.transitioning = false;
    });
  }

  /** 按当前视图重建背景 + 透明交互区 + 悬停标签 */
  private renderView(): void {
    // 离开分区时清掉可能残留的对话框
    this.hud?.dismissDlgbar();

    // 背景纹理必须在这里按 view 设置：从任务面板直接进分区时不会走 showView
    this.bg?.setTexture(
      this.view === "overview" ? this.marketKeys[0]
        : this.view === "fruit" ? this.marketKeys[1] : this.marketKeys[2]
    );
    // 换纹理后重新按世界尺寸拉伸，否则三张图比例不同会留出空白边
    this.bg?.setDisplaySize(this.worldWidth, this.worldHeight);
    this.resetCamera();
    this.overlay?.removeAll(true);

    if (this.view === "overview") {
      this.createHotspot({
        name: "去蔬菜区",
        x: 240, y: 400, width: 360, height: 440,
        labelX: 300, labelY: 430,
        target: "vegetable"
      });
      this.createHotspot({
        name: "去水果区",
        x: 540, y: 380, width: 240, height: 260,
        labelX: 560, labelY: 320,
        target: "fruit"
      });
    } else {
      const other = this.view === "fruit" ? "蔬菜区" : "水果区";
      const otherView = this.view === "fruit" ? "vegetable" : "fruit";
      // 返回菜市场改由左上角 HUD 返回键负责，不再放独立标签
      this.createHotspot({
        name: `去${other}`,
        x: 1500, y: 120, width: 300, height: 220,
        labelX: 1490, labelY: 120,
        target: otherView
      });

      // 分区专属：直接点画面里的蔬菜 / 水果进入对应挑选页，不再弹选项对话框
      if (this.view === "vegetable") this.createVegetableInteractions();
      else if (this.view === "fruit") this.createFruitInteractions();
    }

    this.refreshCheckoutButton();
  }

  /** 画面里的某一堆果蔬 → 直接进对应挑选页 */
  private createPickHotspot(cfg: {
    name: string; scene: string; view: "vegetable" | "fruit";
    x: number; y: number; width: number; height: number;
  }): void {
    this.createActionHotspot({
      name: cfg.name,
      x: cfg.x, y: cfg.y, width: cfg.width, height: cfg.height,
      labelX: cfg.x, labelY: cfg.y - cfg.height / 2 - 18,
      action: () => {
        audio.play("pick");
        this.scene.start(cfg.scene, {
          from: "MarketScene",
          fromView: cfg.view,
          marketFrom: this.fromScene
        });
      }
    });
  }

  /** 蔬菜区：货架上每一堆蔬菜都能直接点 */
  private createVegetableInteractions(): void {
    const spots: { name: string; scene: string; x: number; y: number; w: number; h: number }[] = [
      { name: "白菜",   scene: "CabbageScene",  x: 80,   y: 510, w: 150, h: 130 },
      { name: "南瓜",   scene: "PumpkinScene",  x: 235,  y: 550, w: 170, h: 110 },
      { name: "莲藕",   scene: "LotusScene",    x: 410,  y: 550, w: 180, h: 110 },
      { name: "西红柿", scene: "TomatoScene",   x: 580,  y: 550, w: 200, h: 110 },
      { name: "黄瓜",   scene: "CucumberScene", x: 765,  y: 550, w: 190, h: 110 },
      { name: "土豆",   scene: "PotatoScene",   x: 950,  y: 550, w: 180, h: 110 },
      { name: "胡萝卜", scene: "CarrotScene",   x: 1275, y: 550, w: 140, h: 120 },
      { name: "茄子",   scene: "EggplantScene", x: 1430, y: 550, w: 150, h: 120 },
      { name: "白萝卜", scene: "RadishScene",   x: 1570, y: 550, w: 150, h: 120 }
    ];
    spots.forEach((s) => this.createPickHotspot({
      name: s.name, scene: s.scene, view: "vegetable",
      x: s.x, y: s.y, width: s.w, height: s.h
    }));
  }

  /** 水果区：货架上每一堆水果都能直接点（苹果在招牌图案上） */
  private createFruitInteractions(): void {
    const spots: { name: string; scene: string; x: number; y: number; w: number; h: number }[] = [
      { name: "橙子", scene: "OrangeScene",     x: 196,  y: 493, w: 310, h: 100 },
      { name: "桃子", scene: "PeachScene",      x: 508,  y: 493, w: 290, h: 100 },
      { name: "西瓜", scene: "WatermelonScene", x: 833,  y: 493, w: 330, h: 110 },
      { name: "香蕉", scene: "BananaScene",     x: 1144, y: 493, w: 280, h: 110 },
      { name: "苹果", scene: "AppleScene",      x: 1470, y: 493, w: 350, h: 110 },
      { name: "蓝莓", scene: "BlueberryScene",  x: 130,  y: 740, w: 250, h: 110 },
      { name: "草莓", scene: "StrawberryScene", x: 435,  y: 740, w: 290, h: 110 },
      { name: "菠萝", scene: "PineappleScene",  x: 820,  y: 745, w: 420, h: 120 },
      { name: "葡萄", scene: "GrapeScene",      x: 1310, y: 740, w: 450, h: 110 }
    ];
    spots.forEach((s) => this.createPickHotspot({
      name: s.name, scene: s.scene, view: "fruit",
      x: s.x, y: s.y, width: s.w, height: s.h
    }));
  }

  /** 刷新右下角结账按钮：分区视图且购物篮非空时显示，带数量 */
  private refreshCheckoutButton(): void {
    const basket = getBasket();
    const visible = this.view !== "overview" && basket.length > 0;
    this.hud?.setCheckoutButton(visible, `🛒 去结账（${basket.length}）`);
  }

  /** 打开账单小票：列出挑了哪些果蔬，点「完成结账」结束该区回大图 */
  private openCheckout(): void {
    const basket = getBasket();
    if (!basket.length) return;
    audio.play("pick");
    const lines = basket.map((name, i) => `${i + 1}. ${name}`).join("\n");
    this.hud?.showConfirm({
      title: "购物小票",
      message: `挑好的食材：\n${lines}\n————————\n共 ${basket.length} 样`,
      confirmText: "完成结账",
      cancelText: "再逛逛",
      hideCancel: false,
      onConfirm: () => {
        clearBasket();
        this.hud?.setCheckoutButton(false);
        this.hud?.showToast("结账完成，已回到菜市场入口");
        this.showView("overview");
      }
    });
  }

  /** 通用入口：透明区域 + 悬停标签 + 自定义动作 */
  private createActionHotspot(cfg: {
    name: string;
    x: number; y: number; width: number; height: number;
    labelX: number; labelY: number;
    action: () => void;
  }): void {
    const zone = this.add.rectangle(cfg.x, cfg.y, cfg.width, cfg.height, 0xffffff, 0);
    zone.setInteractive({ useHandCursor: true });

    const label = this.add.container(cfg.labelX, cfg.labelY).setVisible(false);
    const text = this.add.text(0, 0, cfg.name, {
      fontFamily: "Microsoft YaHei",
      fontSize: "22px",
      color: "#FFFFFF"
    }).setOrigin(0.5);
    const bg = this.add.graphics();
    bg.fillStyle(0x5B5752, 0.95);
    bg.fillRoundedRect(-text.width / 2 - 14, -text.height / 2 - 8, text.width + 28, text.height + 16, 20);
    label.add([bg, text]);
    label.setDepth(31);

    zone.on("pointerover", () => label.setVisible(true));
    zone.on("pointerout", () => label.setVisible(false));
    zone.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      // 弹窗/面板打开时冻结背景；点 HUD 按钮（结账/弹窗/面板等）时 Phaser 在 window
      // 捕获阶段也会收到 pointerdown，需主动避让，否则会连带触发底下果蔬热区。
      if (this.inputFrozen) return;
      const ev = pointer.event as PointerEvent | undefined;
      if (ev && typeof ev.clientX === "number" && this.hud?.isPointOnHud(ev.clientX, ev.clientY)) return;
      cfg.action();
    });

    this.overlay?.add([zone, label]);
  }

  /** 透明交互区域 + 悬停才出现的深灰圆角标签（和主页面房间一致） */
  private createHotspot(cfg: {
    name: string;
    x: number; y: number; width: number; height: number;
    labelX: number; labelY: number;
    target: "overview" | "vegetable" | "fruit";
  }): void {
    this.createActionHotspot({
      ...cfg,
      action: () => {
        audio.play("pick");
        this.showView(cfg.target);
      }
    });
  }
}
