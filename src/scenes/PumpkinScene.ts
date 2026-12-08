import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { startTaskScene } from "../taskNavigation";
import { addToBasket, getHudTasksByPlace, isTaskDone, setTaskDone } from "../taskState";
import { audio } from "../audio";

/**
 * PumpkinScene — 蔬菜区：挑南瓜
 * 4 个透明底南瓜并排，点选给反馈。
 * 只有 1 号新鲜（2/3/4 都不选），挑对 1 号即完成「挑选新鲜蔬菜」任务。
 */
export class PumpkinScene extends ExploreScene {
  private hud?: GameHUD;
  private fromScene = "MarketScene";
  private fromView?: "vegetable" | "fruit";
  private marketFrom = "HomeScene";

  private readonly pumpkinKeys = ["pumpkin-1", "pumpkin-2", "pumpkin-3", "pumpkin-4"];
  private readonly pumpkins = [
    { no: 1, feature: "青绿均匀、瓜形饱满、纹路清楚、果蒂干实", good: true, reason: "成熟度适中，外皮硬实，品质较好" },
    { no: 2, feature: "偏黄绿、瓜形较小、纹路不明显", good: false, reason: "偏嫩，口感和储存性较差" },
    { no: 3, feature: "灰绿暗沉、纹路过深、干缩", good: false, reason: "偏老或存放久，品质下降" },
    { no: 4, feature: "有褐斑、伤痕、局部软塌", good: false, reason: "易坏，不建议购买" }
  ];

  private picked = new Set<number>();
  private infoTitle?: Phaser.GameObjects.Text;
  private infoBody?: Phaser.GameObjects.Text;
  private infoCard?: Phaser.GameObjects.Graphics;
  private ticks = new Map<number, Phaser.GameObjects.Text>();
  private images: Phaser.GameObjects.Image[] = [];
  /** 打乱后每张图对应的原始索引（每次进入场景重新洗牌） */
  private order: number[] = [0, 1, 2, 3];

  constructor() {
    super("PumpkinScene");
  }

  init(data: { from?: string; fromView?: "vegetable" | "fruit"; marketFrom?: string }) {
    this.fromScene = data?.from ?? "MarketScene";
    this.fromView = data?.fromView;
    this.marketFrom = data?.marketFrom ?? "HomeScene";
    this.picked = new Set();
    this.ticks = new Map();
    this.images = [];
    this.order = [0, 1, 2, 3];
    for (let k = 3; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [this.order[k], this.order[j]] = [this.order[j], this.order[k]];
    }
  }

  preload() {
    this.pumpkinKeys.forEach((key, i) => {
      if (this.textures.exists(key)) this.textures.remove(key);
      this.load.image(key, `./images/tasks/pumpkin-${i + 1}.png`);
    });
    if (this.textures.exists("pumpkin-place")) this.textures.remove("pumpkin-place");
    this.load.image("pumpkin-place", "./images/tasks/market-vegetable.jpg");
  }

  create() {
    audio.startAmbient("market");
    const w = this.scale.width;
    const h = this.scale.height;

    this.cameras.main.setBackgroundColor("#F8ECDF");

    const bg = this.add.image(w / 2, h / 2, "pumpkin-place");
    bg.setDisplaySize(w, h).setDepth(0);
    this.add.rectangle(w / 2, h / 2, w, h, 0xfff6ea, 0.42).setDepth(1);

    const head = this.add.graphics().setDepth(10);
    head.fillStyle(0xfffaf2, 0.92);
    head.fillRoundedRect(w / 2 - 300, 68, 600, 74, 18);
    head.lineStyle(1.5, 0xffffff, 0.95);
    head.strokeRoundedRect(w / 2 - 300, 68, 600, 74, 18);
    this.add.text(w / 2, 92, "挑 新 鲜 的 南 瓜", {
      fontFamily: "Microsoft YaHei", fontSize: "20px", color: "#6A4A34"
    }).setOrigin(0.5).setDepth(11);
    this.add.text(w / 2, 122, "点一个南瓜看看它新不新鲜 · 挑出新鲜的那个", {
      fontFamily: "Microsoft YaHei", fontSize: "15px", color: "#4A3324", fontStyle: "bold"
    }).setOrigin(0.5).setDepth(11);

    const xs = [190, 430, 670, 910];
    const y = 270;
    this.order.forEach((itemIndex, i) => {
      const x = xs[i];

      const card = this.add.graphics().setDepth(2);
      card.fillStyle(0x000000, 0.06);
      card.fillRoundedRect(x - 104, y - 106, 208, 216, 22);
      card.fillStyle(0xFFFBF3, 0.9);
      card.fillRoundedRect(x - 108, y - 110, 208, 216, 22);
      card.lineStyle(1.5, 0xFFFFFF, 0.95);
      card.strokeRoundedRect(x - 108, y - 110, 208, 216, 22);

      const img = this.add.image(x, y, this.pumpkinKeys[itemIndex]).setDepth(3);
      img.setDisplaySize(188, 188);
      this.images.push(img);


      const hit = this.add.rectangle(x, y, 216, 216, 0xffffff, 0)
        .setDepth(5).setInteractive({ useHandCursor: true });
      hit.on("pointerdown", () => this.onPick(i));

      const ring = this.add.circle(x, y, 100).setDepth(2);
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

    if (isTaskDone(11)) {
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
            view: this.fromView ?? "vegetable",
            from: this.marketFrom,
            reopenChoice: true
          });
        } else {
          this.scene.start(this.fromScene);
        }
      },
      onModalChange: (open) => (open ? this.freezeInput() : this.unfreezeInput()),
      onTaskGo: (_t, index) => {
        if (index === 11) return;
        if (index === 10) {
          this.scene.start("AppleScene", {
            from: this.fromScene,
            fromView: "vegetable",
            marketFrom: this.marketFrom
          });
          return;
        }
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
    const pumpkin = this.pumpkins[itemIndex];
    const x = [190, 430, 670, 910][i];

    this.infoCard?.setVisible(true);
    this.infoTitle?.setVisible(true).setText(
      `${pumpkin.feature}　→　${pumpkin.good ? "✓ 选它" : "✕ 不选"}`
    ).setColor(pumpkin.good ? "#5E8C55" : "#B4644C");
    this.infoBody?.setVisible(true).setText(`原因：${pumpkin.reason}`);

    if (pumpkin.good) {

      audio.play("pick");
      if (!this.picked.has(pumpkin.no)) {
        this.picked.add(pumpkin.no);
        const tick = this.add.text(x, 270, "✓", {
          fontFamily: "Microsoft YaHei", fontSize: "64px",
          color: "#6FAE63", stroke: "#ffffff", strokeThickness: 6
        }).setOrigin(0.5).setDepth(6);
        this.ticks.set(pumpkin.no, tick);
        this.tweens.add({
          targets: tick, scale: { from: 0.4, to: 1 },
          duration: 260, ease: "Back.easeOut"
        });
      }
      // 只有 1 号新鲜：挑对 1 号即完成
      if (this.picked.has(1)) {
        addToBasket("南瓜");
        if (!isTaskDone(11)) {
          audio.play("success");
          setTaskDone(11, true);
          this.hud?.setTasks(getHudTasksByPlace("market"));
          this.hud?.showToast("挑对啦！挑选新鲜蔬菜完成");
        }
        // 挑对后自动跳回来源场景（菜市场分区或主页面），不用再手动点返回
        this.time.delayedCall(1200, () => {
          if (this.fromScene === "MarketScene") {
            this.scene.start("MarketScene", {
              view: this.fromView ?? "vegetable",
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
