import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { startTaskScene } from "../taskNavigation";
import { addToBasket, getHudTasksByPlace, isTaskDone, setTaskDone } from "../taskState";
import { audio } from "../audio";

/**
 * AppleScene — 水果区：挑苹果
 * 6 个透明底苹果并排，点选给反馈：1、3、6 号新鲜。
 * 挑齐所有新鲜项即完成「挑选新鲜水果」任务（与其它水果共享进度）。
 */
export class AppleScene extends ExploreScene {
  private hud?: GameHUD;
  private fromScene = "MarketScene";
  private fromView?: "vegetable" | "fruit";
  private marketFrom = "HomeScene";

  private readonly fruitKeys = ["apple-1", "apple-2", "apple-3", "apple-4", "apple-5", "apple-6"];
  private readonly fruits = [
    { no: 1, feature: "红黄渐变、果蒂新鲜", good: true, reason: "成熟度较好，外观新鲜" },
    { no: 2, feature: "暗红、果蒂干褐", good: false, reason: "可能存放较久，新鲜度下降" },
    { no: 3, feature: "红黄绿自然相间", good: true, reason: "成熟均匀，风味更协调" },
    { no: 4, feature: "偏绿、红色少", good: false, reason: "偏生，口感可能偏酸偏硬" },
    { no: 5, feature: "有斑点、局部凹陷", good: false, reason: "可能有磕碰伤或内部变质风险" },
    { no: 6, feature: "鲜亮红透、表皮有弹性", good: true, reason: "成熟度好，脆度和甜度更有保障" },
  ];
  private readonly goodNos = [1, 3, 6];

  private picked = new Set<number>();
  private infoTitle?: Phaser.GameObjects.Text;
  private infoBody?: Phaser.GameObjects.Text;
  private infoCard?: Phaser.GameObjects.Graphics;
  private ticks = new Map<number, Phaser.GameObjects.Text>();
  private images: Phaser.GameObjects.Image[] = [];
  /** 打乱后每张图对应的原始索引（每次进入场景重新洗牌） */
  private order: number[] = [0, 1, 2, 3, 4, 5];

  constructor() {
    super("AppleScene");
  }

  init(data: { from?: string; fromView?: "vegetable" | "fruit"; marketFrom?: string }) {
    this.fromScene = data?.from ?? "MarketScene";
    this.fromView = data?.fromView;
    this.marketFrom = data?.marketFrom ?? "HomeScene";
    this.picked = new Set();
    this.ticks = new Map();
    this.images = [];
    this.order = [0, 1, 2, 3, 4, 5];
    for (let k = 5; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [this.order[k], this.order[j]] = [this.order[j], this.order[k]];
    }
  }

  preload() {
    this.fruitKeys.forEach((key, i) => {
      if (this.textures.exists(key)) this.textures.remove(key);
      this.load.image(key, `./images/tasks/apple-${i + 1}.png`);
    });
    const placeKey = "apple-place";
    if (this.textures.exists(placeKey)) this.textures.remove(placeKey);
    this.load.image(placeKey, "./images/tasks/market-fruit.jpg");
  }

  create() {
    audio.startAmbient("market");
    const w = this.scale.width;
    const h = this.scale.height;

    this.cameras.main.setBackgroundColor("#F8ECDF");

    const bg = this.add.image(w / 2, h / 2, "apple-place");
    bg.setDisplaySize(w, h).setDepth(0);
    this.add.rectangle(w / 2, h / 2, w, h, 0xfff6ea, 0.42).setDepth(1);

    const head = this.add.graphics().setDepth(10);
    head.fillStyle(0xfffaf2, 0.92);
    head.fillRoundedRect(w / 2 - 330, 68, 660, 74, 18);
    head.lineStyle(1.5, 0xffffff, 0.95);
    head.strokeRoundedRect(w / 2 - 330, 68, 660, 74, 18);
    this.add.text(w / 2, 92, "挑 新 鲜 的 苹果", {
      fontFamily: "Microsoft YaHei", fontSize: "20px", color: "#6A4A34"
    }).setOrigin(0.5).setDepth(11);
    this.add.text(w / 2, 122, "点一个苹果看看它新不新鲜 · 挑出3个新鲜的", {
      fontFamily: "Microsoft YaHei", fontSize: "15px", color: "#4A3324", fontStyle: "bold"
    }).setOrigin(0.5).setDepth(11);

    const xs = [110, 285, 460, 635, 810, 985];
    const y = 270;
    this.order.forEach((itemIndex, i) => {
      const x = xs[i];

      const card = this.add.graphics().setDepth(2);
      card.fillStyle(0x000000, 0.06);
      card.fillRoundedRect(x - 84, y - 96, 168, 182, 18);
      card.fillStyle(0xFFFBF3, 0.9);
      card.fillRoundedRect(x - 88, y - 100, 168, 182, 18);
      card.lineStyle(1.5, 0xFFFFFF, 0.95);
      card.strokeRoundedRect(x - 88, y - 100, 168, 182, 18);

      const img = this.add.image(x, y, this.fruitKeys[itemIndex]).setDepth(3);
      img.setDisplaySize(150, 150);
      this.images.push(img);

      const hit = this.add.rectangle(x, y, 172, 182, 0xffffff, 0)
        .setDepth(5).setInteractive({ useHandCursor: true });
      hit.on("pointerdown", () => this.onPick(i));

      const ring = this.add.circle(x, y, 82).setDepth(2);
      ring.setFillStyle(0xffffff, 0);
      ring.setStrokeStyle(2, 0xEFA46A, 0.75);
      this.tweens.add({
        targets: ring, alpha: { from: 1, to: 0.45 },
        duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut"
      });
    });

    this.infoCard = this.add.graphics().setDepth(10).setVisible(false);
    this.infoCard.fillStyle(0xfffaf2, 0.95);
    this.infoCard.fillRoundedRect(w / 2 - 360, h - 132, 720, 96, 18);
    this.infoCard.lineStyle(1.5, 0xffffff, 0.95);
    this.infoCard.strokeRoundedRect(w / 2 - 360, h - 132, 720, 96, 18);
    this.infoTitle = this.add.text(w / 2 - 330, h - 118, "", {
      fontFamily: "Microsoft YaHei", fontSize: "16px", color: "#6A4A34"
    }).setOrigin(0, 0).setDepth(11).setVisible(false);
    this.infoBody = this.add.text(w / 2 - 330, h - 90, "", {
      fontFamily: "Microsoft YaHei", fontSize: "14px", color: "#5A3E2A",
      lineSpacing: 4, wordWrap: { width: 660 }
    }).setOrigin(0, 0).setDepth(11).setVisible(false);

    if (isTaskDone(10)) {
      this.add.text(w - 30, 30, "已完成", {
        fontFamily: "Microsoft YaHei", fontSize: "14px", color: "#6A9A62"
      }).setOrigin(1, 0).setDepth(11);
    }

    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace("market"),
      onExit: () => {
        if (this.fromScene === "MarketScene") {
          this.scene.start("MarketScene", {
            view: this.fromView ?? "fruit",
            from: this.marketFrom,
            reopenChoice: true
          });
        } else {
          this.scene.start(this.fromScene);
        }
      },
      onModalChange: (open) => (open ? this.freezeInput() : this.unfreezeInput()),
      onTaskGo: (_t, index) => {
        if (index === 10 || index === 11) return;
        startTaskScene(this.scene, index, this.fromScene);
      }
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.hud?.destroy();
      this.hud = undefined;
    });
  }

  private onPick(i: number): void {
    const itemIndex = this.order[i];
    const fruit = this.fruits[itemIndex];
    const x = [110, 285, 460, 635, 810, 985][i];

    this.infoCard?.setVisible(true);
    this.infoTitle?.setVisible(true).setText(
      `${fruit.feature}　→　${fruit.good ? "✓ 选它" : "✕ 不选"}`
    ).setColor(fruit.good ? "#5E8C55" : "#B4644C");
    this.infoBody?.setVisible(true).setText(`原因：${fruit.reason}`);

    if (fruit.good) {

      audio.play("pick");
      if (!this.picked.has(fruit.no)) {
        this.picked.add(fruit.no);
        const tick = this.add.text(x, 270, "✓", {
          fontFamily: "Microsoft YaHei", fontSize: "56px",
          color: "#6FAE63", stroke: "#ffffff", strokeThickness: 6
        }).setOrigin(0.5).setDepth(6);
        this.ticks.set(fruit.no, tick);
        this.tweens.add({
          targets: tick, scale: { from: 0.4, to: 1 },
          duration: 260, ease: "Back.easeOut"
        });
      }
      if (this.goodNos.every((n) => this.picked.has(n))) {
        addToBasket("苹果");
        if (!isTaskDone(10)) {
          audio.play("success");
          setTaskDone(10, true);
          this.hud?.setTasks(getHudTasksByPlace("market"));
          this.hud?.showToast("挑对啦！挑选新鲜水果完成");
        }
        // 挑对后自动跳回来源场景（菜市场分区或主页面），不用再手动点返回
        this.time.delayedCall(1200, () => {
          if (this.fromScene === "MarketScene") {
            this.scene.start("MarketScene", {
              view: this.fromView ?? "fruit",
              from: this.marketFrom,
              reopenChoice: true
            });
          } else {
            this.scene.start(this.fromScene);
          }
        });
      }
    } else {
      audio.play("error");
      this.hud?.showToast("这个不太新鲜，再想想～");
      this.tweens.add({
        targets: this.images[i],
        x: { from: x - 5, to: x + 5 },
        duration: 60, yoyo: true, repeat: 3,
        onComplete: () => this.images[i]?.setPosition(x, 270)
      });
    }
  }
}
