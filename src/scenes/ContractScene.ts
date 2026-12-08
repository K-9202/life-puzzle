
import Phaser from "phaser";
import { setPlayerName } from "../playerState";
import { cutscene } from "../cutscene";

export class ContractScene extends Phaser.Scene {

  // 是否已经签名
  private tenantSigned: boolean = false;

  // 防止重复创建按钮
  private signButton?: Phaser.GameObjects.Image;

  constructor() {
    super("ContractScene");
  }

  preload() {

    // 合同背景（包含全部合同文字）
    this.load.image(
      "contract-bg",
      "./images/contract-bg.png"
    );

    // 按钮素材
    this.load.image(
      "confirm-button",
      "./images/confirm-button.png"
    );

    this.load.image(
      "back-button",
      "./images/back-button.png"
    );
    this.load.image(
  "popup-bg",
  "./images/popup-bg.png"
);
  this.load.image(
  "popup-close",
  "./images/popup-close.png"
);
  }

  create() {

    this.tenantSigned = false;
    this.signButton = undefined;

    // ==============================
    // 合同背景
    // ==============================

    this.add.image(
      550,
      310,
      "contract-bg"
    ).setDisplaySize(1100, 620);
    


    // ==============================
    // 返回按钮
    // ==============================

    const backButton = this.add.image(
      100,
      42,
      "back-button"
    )
    .setDisplaySize(110, 43)
    .setDepth(10)
    .setInteractive({ useHandCursor: true });

    // 返回按钮动效：与确认按钮一致，悬停上浮、移出恢复
    backButton.on("pointerover", () => {
      this.tweens.killTweensOf(backButton);
      this.tweens.add({
        targets: backButton,
        y: 39,
        duration: 150,
        ease: "Sine.easeOut"
      });
    });
    backButton.on("pointerout", () => {
      this.tweens.killTweensOf(backButton);
      this.tweens.add({
        targets: backButton,
        y: 42,
        duration: 150,
        ease: "Sine.easeOut"
      });
    });

    backButton.on("pointerdown", () => {
      this.scene.start("HouseSelectScene");
    });


    // ==============================
    // 租客签名文字
    // ==============================


    // ==============================
    // 租客签名区域
    // ==============================

    const tenantArea = this.add.zone(
      405,
      535,
      290,
      90
    )
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true })
    .setDepth(6);

    // 租客签名提示文字
const tenantText = this.add.text(
  385,
  535,
  "点击此处签名",
  {
    fontFamily: "KaiTi",
    fontSize: "18px",
    color: "#b58b70",
    align: "center"
  }
)
.setOrigin(0.5)
.setDepth(7);


    // ==============================
    // 签名完成后显示确认按钮
    // ==============================

   
const checkSigned = () => {

  if (this.tenantSigned && !this.signButton) {

    // 按钮底图
    this.signButton = this.add.image(
      550,
      555,
      "confirm-button"
    )
    .setDisplaySize(230, 61)
    .setDepth(10)
    .setInteractive({ useHandCursor: true });

    // 按钮文字
    const buttonText = this.add.text(
      550,
      555,
      "确认签订合同",
      {
        fontFamily: "Microsoft YaHei",
        fontSize: "21px",
        color: "#fff8ed",
        align: "center"
      }
    )
    .setOrigin(0.5)
    .setDepth(11);

    // 保存按钮原始尺寸和位置
    const signButton = this.signButton;
    const baseScaleX = signButton.scaleX;
    const baseScaleY = signButton.scaleY;

    // 鼠标移入：轻微浮起 3px
    signButton.on("pointerover", () => {

      this.tweens.killTweensOf([signButton, buttonText]);

      this.tweens.add({
        targets: signButton,
        y: 552,
        scaleX: baseScaleX,
        scaleY: baseScaleY,
        duration: 150,
        ease: "Sine.easeOut"
      });

      this.tweens.add({
        targets: buttonText,
        y: 552,
        duration: 150,
        ease: "Sine.easeOut"
      });

    });

    // 鼠标移出：恢复原位
    signButton.on("pointerout", () => {

      this.tweens.killTweensOf([signButton, buttonText]);

      this.tweens.add({
        targets: signButton,
        y: 555,
        scaleX: baseScaleX,
        scaleY: baseScaleY,
        duration: 150,
        ease: "Sine.easeOut"
      });

      this.tweens.add({
        targets: buttonText,
        y: 555,
        duration: 150,
        ease: "Sine.easeOut"
      });

    });

    // 点击签订按钮
    signButton.on("pointerdown", () => {

      this.showSuccess();

    });
  }
};



    // ==============================
    // 点击租客签名区域
    // ==============================

    tenantArea.on("pointerdown", () => {

      // 已经签过名，不允许重复签名
      if (this.tenantSigned) return;

      const name = window.prompt("请输入租客签名：");

      if (!name || !name.trim()) return;

      // 显示签名
      tenantText.setText(name.trim());
      setPlayerName(name.trim());

      this.tenantSigned = true;

      // 显示确认按钮
      checkSigned();

    });

  }


  // ==============================
  // 签订成功弹窗
  // ==============================

  
private showSuccess() {

  // 创建弹窗容器
  const layer = this.add.container(0, 0);
  layer.setDepth(100);

  // ==============================
  // 半透明黑色遮罩
  // ==============================

  const mask = this.add.rectangle(
    550,
    310,
    1100,
    620,
    0x000000,
    0.45
  );

  mask.setInteractive();
  layer.add(mask);


  // ==============================
  // 弹窗背景
  // ==============================

  const popup = this.add.image(
    550,
    310,
    "popup-bg"
  )
 .setDisplaySize(610, 350)
  .setOrigin(0.5);

  layer.add(popup);


  // ==============================
  // 成功提示文字
  // ==============================

  const message = this.add.text(
  550,
  255,
  "恭喜你！合同签订成功！\n\n新生活正式开始啦！",
  {
    fontFamily: "Microsoft YaHei",
    fontSize: "23px",
    color: "#805039",
    align: "center",
    lineSpacing: 12
  }
).setOrigin(0.5);

layer.add(message);


  // ==============================
  // 开启新生活按钮
  // ==============================

  const button = this.add.image(
  550,
  390,
  "confirm-button"
)
.setDisplaySize(200, 53)
.setInteractive({ useHandCursor: true });

layer.add(button);

const buttonText = this.add.text(
  550,
  390,
  "开启新生活",
  {
    fontFamily: "Microsoft YaHei",
    fontSize: "19px",
    color: "#fff8ed"
  }
).setOrigin(0.5);

layer.add(buttonText);


  // 点击开启新生活：先播入住 CG，播完再进主页面（点击手势内播放，保证有声）
  button.on("pointerdown", () => {
    cutscene.play({
      src: "./video/move-in.mp4",
      onDone: () => this.scene.start("HomeScene")
    });
  });


 
  // ==============================
  // 右上角关闭按钮
  // ==============================

  const closeButton = this.add.image(
    820,
    160,
    "popup-close"
  )
  .setDisplaySize(42, 42)
  .setDepth(101)
  .setInteractive({ useHandCursor: true });

  layer.add(closeButton);

  // 点击关闭弹窗
  closeButton.on("pointerdown", () => {
    layer.destroy();
  });

  
}


}
