import Phaser from "phaser";
import { cutscene } from "../cutscene";

export class StartScene extends Phaser.Scene {
// ==========================================
// 启动页面：Life Puzzle
// ==========================================
  private button!: Phaser.GameObjects.Image;
  private hitArea!: Phaser.GameObjects.Zone;
  private isTransitioning = false;


  constructor() {
    super("StartScene");
  }

  preload() {
    // 背景图：已清理原按钮位置，避免按钮移动时出现重影
    this.load.image("start-background", "./images/start-screen-clean.png");

    // 从原始启动图中分离出来的按钮，保留原来的颜色、文字和形状
    this.load.image("start-button", "./images/start-button.png");
   
  }

  create() {
     // 每次重新进入启动页面，都重置按钮状态
  this.isTransitioning = false;
    // 1. 启动背景
    const bg = this.add.image(550, 310, "start-background");
    bg.setDisplaySize(1100, 620);
    bg.setDepth(0);
    // 进入游戏按钮位置
     // 原图尺寸 1920×1080；按钮在原图中的区域约为
    // x=645..1002，y=650..734。按 1100×620 画布等比例换算。
   const buttonX = 550;
const buttonY = 461;

// 实际按钮的点击区域
const buttonWidth = 330;
const buttonHeight = 90;

    // 2. 显示从原图分离出的按钮（没有重新绘制按钮）
    this.button = this.add.image(buttonX, buttonY, "start-button");

// 按照背景画布尺寸显示透明按钮素材
this.button.setDisplaySize(550, 310);

this.button.setDepth(2);

    // 3. 透明交互区域严格限制在按钮范围内
    this.hitArea = this.add.zone(
  buttonX,
  buttonY,
  buttonWidth,
  buttonHeight
);
 this.hitArea.setDepth(3);
    this.hitArea.setInteractive({
      useHandCursor: true
    });

    // 鼠标悬停：按钮轻微上浮
    this.hitArea.on("pointerover", () => {
      if (this.isTransitioning) return;
      this.game.canvas.style.cursor = "pointer";

      this.tweens.killTweensOf(this.button);
      this.tweens.add({
        targets: this.button,
        y: buttonY - 4,
        duration: 130,
        ease: "Sine.easeOut"
      });
    });

    // 鼠标离开：按钮回到原位
    this.hitArea.on("pointerout", () => {
      if (this.isTransitioning) return;
      this.game.canvas.style.cursor = "default";
      this.tweens.killTweensOf(this.button);

      this.tweens.add({
        targets: this.button,
        y: buttonY,
        duration: 130,
        ease: "Sine.easeOut"
      });
    });

    // 按下：按钮下沉，产生按压反馈
    this.hitArea.on("pointerdown", () => {
      if (this.isTransitioning) return;
      this.tweens.killTweensOf(this.button);

      this.tweens.add({
        targets: this.button,
        y: buttonY + 4,
        duration: 70,
        ease: "Quad.easeOut"
      });
    });

    // 按钮出现后：按下并在区域内松开才进入选房页
    this.hitArea.on("pointerup", () => {
      if (this.isTransitioning) return;
      this.isTransitioning = true;
      this.game.canvas.style.cursor = "default";

      this.tweens.add({
        targets: this.button,
        y: buttonY + 2,
        duration: 65,
        yoyo: true,
        ease: "Sine.easeInOut",
        onComplete: () => {
          // 房型选择场景尚未创建，先进入现有房屋场景以保证可运行。
          this.scene.start("HouseSelectScene");
        }
      });
    });

    // 如果按下后拖出按钮区域再松开，不进入游戏
    this.hitArea.on("pointerupoutside", () => {
      if (this.isTransitioning) return;
      this.tweens.killTweensOf(this.button);
      this.button.setY(buttonY);
      this.game.canvas.style.cursor = "default";
    });

    // 开场 CG：进页面立刻自动播放，播完才显示「进入游戏」按钮
    this.button.setVisible(false);
    this.hitArea.disableInteractive();

    cutscene.play({
      src: "./video/intro.mp4",
      onDone: () => {
        this.button.setVisible(true);
        this.hitArea.setInteractive({ useHandCursor: true });
      }
    });
  }

}
