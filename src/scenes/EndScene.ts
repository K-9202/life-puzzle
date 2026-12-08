import Phaser from "phaser";

/**
 * EndScene — 通关后的结束选择页
 * 结尾 CG 播完后进入：玩家可以选择「退出游戏」或「回到主页面」。
 */
export class EndScene extends Phaser.Scene {
  private exitHint?: Phaser.GameObjects.Text;

  constructor() {
    super("EndScene");
  }

  preload() {
    this.load.image("end-bg", "./images/page-background.png");
    this.load.image("end-btn", "./images/confirm-button.png");
  }

  create() {
    this.add.image(550, 310, "end-bg").setDisplaySize(1100, 620).setDepth(0);

    this.add.text(550, 168, "所有任务都完成了！", {
      fontFamily: "Microsoft YaHei",
      fontSize: "44px",
      fontStyle: "bold",
      color: "#70452f",
      stroke: "#fffaf0",
      strokeThickness: 6,
      align: "center"
    }).setOrigin(0.5).setDepth(2);

    this.add.text(550, 236, "这个家已经被你照顾得很好，接下来就去开启新的生活吧。", {
      fontFamily: "Microsoft YaHei",
      fontSize: "20px",
      color: "#946b48",
      align: "center"
    }).setOrigin(0.5).setDepth(2);

    // 回到主页面
    this.makeButton(385, 420, "回到主页面", () => {
      this.scene.start("HomeScene");
    });

    // 退出游戏
    this.makeButton(715, 420, "退出游戏", () => {
      if (this.exitHint) this.exitHint.setVisible(true);
      try {
        window.close();
      } catch {
        /* 浏览器禁止脚本关闭窗口时，保留下方提示 */
      }
    });

    this.exitHint = this.add.text(550, 520, "若浏览器没有自动关闭，直接关闭当前标签页即可退出。", {
      fontFamily: "Microsoft YaHei",
      fontSize: "16px",
      color: "#946b48",
      align: "center"
    }).setOrigin(0.5).setDepth(2).setVisible(false);
  }

  /** 手绘风格按钮：悬停轻微上浮，按下切场景 */
  private makeButton(x: number, y: number, label: string, onClick: () => void): void {
    const btn = this.add.image(x, y, "end-btn")
      .setDisplaySize(230, 61)
      .setDepth(2)
      .setInteractive({ useHandCursor: true });
    const txt = this.add.text(x, y, label, {
      fontFamily: "Microsoft YaHei",
      fontSize: "22px",
      fontStyle: "bold",
      color: "#fffaf0",
      stroke: "#a8754c",
      strokeThickness: 2,
      align: "center"
    }).setOrigin(0.5).setDepth(3);

    btn.on("pointerover", () => {
      this.tweens.killTweensOf([btn, txt]);
      this.tweens.add({ targets: [btn, txt], y: y - 3, duration: 150, ease: "Sine.easeOut" });
    });
    btn.on("pointerout", () => {
      this.tweens.killTweensOf([btn, txt]);
      this.tweens.add({ targets: [btn, txt], y, duration: 150, ease: "Sine.easeOut" });
    });
    btn.on("pointerdown", onClick);
  }
}
