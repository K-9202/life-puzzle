//房型选择页面//
import Phaser from "phaser";

export class HouseSelectScene extends Phaser.Scene {
  private selectedHouse: string | null = null;
 private cards: Phaser.GameObjects.Image[] = [];
  private outlines: Phaser.GameObjects.Rectangle[] = [];
  private previewLayer?: Phaser.GameObjects.Container;
private messageLayer?: Phaser.GameObjects.Container;

//确认按钮弹窗
private showMessage(message: string, detail?: string) {

  // 关闭之前的弹窗
  this.messageLayer?.destroy(true);

  // 创建弹窗容器
  const layer = this.add.container(0, 0);
  this.messageLayer = layer;
  layer.setDepth(200);

  // 半透明遮罩
  const mask = this.add.rectangle(
    550, 310,
    1100, 620,
    0x000000, 0.38
  );

  mask.setInteractive();
  layer.add(mask);

  
  // 统一手绘纸张弹窗背景
  const panel = this.add.image(
    550, 310,
    "popup-bg"
  );

panel.setDisplaySize(720, 322);
  layer.add(panel);

  // 正文
  const messageText = this.add.text(
    550,
   detail ? 285 : 310,
    message,
    {
      fontFamily: "Microsoft YaHei",
      fontSize: "24px",
      color: "#70452f",
      align: "center",
      wordWrap: {
        width: 520,
        useAdvancedWrap: true
      },
      lineSpacing: 10
    }
  ).setOrigin(0.5);

  layer.add(messageText);

  // 可选信息标签
  if (detail) {

    const pill = this.add.graphics();

    pill.fillStyle(0xf8e2d7, 1);
    pill.fillRoundedRect(
      420, 355, 260, 48, 24
    );

    pill.lineStyle(1, 0xe8b9a2, 1);
    pill.strokeRoundedRect(
      420, 355, 260, 48, 24
    );

    layer.add(pill);

    const detailText = this.add.text(
      550, 379,
      detail,
      {
        fontFamily: "Microsoft YaHei",
        fontSize: "24px",
        color: "#805039",
        align: "center"
      }
    ).setOrigin(0.5);

    layer.add(detailText);
  }

  
  // 统一手绘叉号关闭按钮
  const close = this.add.image(
    890, 170,
    "popup-close"
);

close.setDisplaySize(48, 49);

  close.setInteractive({
    useHandCursor: true
  });

  close.on("pointerdown", () => {
    layer.destroy(true);
    this.messageLayer = undefined;
  });

  layer.add(close);


  // 弹窗淡入
  layer.setAlpha(0);

  this.tweens.add({
    targets: layer,
    alpha: 1,
    duration: 180,
    ease: "Sine.easeOut"
  });
}

 
 private houses = [
  {
    id: "A",
    image: "house-A",
    name: "经济老房",
    rent: "租金：最低",
    description: "六楼无电梯，空间宽敞\n线路、燃气和下水设施较旧"
  },
  {
    id: "B",
    image: "house-S",
    name: "温馨精装房",
    rent: "租金：适中",
    description: "电梯次新住宅，厨卫设施较好\n适合初次独立生活"
  },
  {
    id: "C",
    image: "house-D",
    name: "品质单身公寓",
    rent: "租金：最高",
    description: "家电较新，物业响应较快\n商用电费较高，通风采光一般"
  }
];

  constructor() {
    super("HouseSelectScene");
  }
preload() {
  this.load.image("page-bg", "./images/page-background.png");
  this.load.image("page-title", "./images/page-title.png");
  this.load.image("back-button", "./images/back-button.png");
  // 手绘风弹窗素材
this.load.image(
  "popup-bg",
  "./images/popup-bg.png"
);

this.load.image(
  "popup-close",
  "./images/popup-close.png"
);
// 三套房型大图预览
this.load.image("house-a", "./images/house-a.jpg");
this.load.image("house-b", "./images/house-b.png");
this.load.image("house-c", "./images/house-c.png");
  // 三套房型图片
  this.load.image("house-A", "./images/house-A.png");
this.load.image("house-S", "./images/house-S.png");
this.load.image("house-D", "./images/house-D.png");
  this.load.image("confirm-button", "./images/confirm-button.png");
}

 
create() {
  this.selectedHouse = null;
  this.cards = [];
  this.outlines = [];

  // 背景
  this.add.image(550, 310, "page-bg")
    .setDisplaySize(1100, 620);

  // 标题
// 标题
this.add.image(550, 48, "page-title")
  .setDisplaySize(300, 52);

// 标题说明
this.add.text(
  550,
  105,
  "挑选一间属于自己的小屋，开启新的生活吧。",
  {
    fontFamily: "Microsoft YaHei",
    fontSize: "18px",
    color: "#946b48",
    align: "center"
  }
).setOrigin(0.5);
  // 返回按钮
  const back = this.add.image(100, 42, "back-button")
    .setDisplaySize(110, 43)
    .setInteractive({ useHandCursor: true });

  // 返回按钮动效：与确认按钮一致，悬停上浮、移出恢复
  back.on("pointerover", () => {
    this.tweens.killTweensOf(back);
    this.tweens.add({ targets: back, y: 39, duration: 150, ease: "Sine.easeOut" });
  });
  back.on("pointerout", () => {
    this.tweens.killTweensOf(back);
    this.tweens.add({ targets: back, y: 42, duration: 150, ease: "Sine.easeOut" });
  });
  back.on("pointerdown", () => {
    this.scene.start("StartScene");
  });

  // 确认按钮

// ==========================================
// 确认选择按钮
// ==========================================

const confirm = this.add.image(
  550,
  555,
  "confirm-button"
)
.setDisplaySize(230, 61)
.setDepth(10)
.setInteractive({ useHandCursor: true });

// 按钮文字
const confirmText = this.add.text(
  550,
  555,
  "确认选择",
  {
    fontFamily: "Microsoft YaHei",
    fontSize: "22px",
    fontStyle: "bold",
    color: "#fffaf0",
    stroke: "#a8754c",
    strokeThickness: 2,
    align: "center"
  }
)
.setOrigin(0.5)
.setDepth(11);

// ==========================================
// 鼠标悬停：按钮浮起并放大
// ==========================================


 // 保存按钮原始缩放比例
const confirmBaseScaleX = confirm.scaleX;
const confirmBaseScaleY = confirm.scaleY;

// 鼠标悬停：轻微浮起
confirm.on("pointerover", () => {
  this.tweens.killTweensOf([confirm, confirmText]);

  this.tweens.add({
    targets: confirm,
    y: 552,
    scaleX: confirmBaseScaleX * 1.01,
    scaleY: confirmBaseScaleY * 1.01,
    duration: 150,
    ease: "Sine.easeOut"
  });

  this.tweens.add({
    targets: confirmText,
    y: 552,
    scaleX: 1.01,
    scaleY: 1.01,
    duration: 150,
    ease: "Sine.easeOut"
  });
});

// 鼠标离开：恢复原始尺寸
confirm.on("pointerout", () => {
  this.tweens.killTweensOf([confirm, confirmText]);

  this.tweens.add({
    targets: confirm,
    y: 555,
    scaleX: confirmBaseScaleX,
    scaleY: confirmBaseScaleY,
    duration: 150,
    ease: "Sine.easeOut"
  });

  this.tweens.add({
    targets: confirmText,
    y: 555,
    scaleX: 1,
    scaleY: 1,
    duration: 150,
    ease: "Sine.easeOut"
  });
});


// ==========================================
// 点击确认选择：保留原来的判断逻辑
// ==========================================

confirm.on("pointerdown", () => {
  if (!this.selectedHouse) {
    this.showMessage("请先选择一套房型！");
    return;
  }

  if (this.selectedHouse === "A") {
    this.showMessage("租金虽低，但居住条件可能不太理想。");
    return;
  }

  if (this.selectedHouse === "C") {
    this.showMessage("舒适的居住体验背后，也需要考虑长期的经济压力。");
    return;
  }

  if (this.selectedHouse === "B") {
    this.showMessage("一间温馨的小屋，一份恰到好处的安心，新生活就从这里开始吧！");

    this.time.delayedCall(1200, () => {
      this.scene.start("ContractScene");
    });
  }
});



 
// ==========================================
// 三张房型卡片
// ==========================================

const houseImages = ["house-A", "house-S", "house-D"];

const cardX = [207, 550, 893];
const cardY = 312;

const cardWidth = 321;
const cardHeight = 368;


houseImages.forEach((key, index) => {

  // ==========================================
  // 1. 创建房型卡片图片
  // ==========================================
  const card = this.add.image(
    cardX[index],
    cardY,
    key
  ).setDisplaySize(cardWidth, cardHeight);

  card.setDepth(2);

  // 保存卡片原始尺寸和位置
  card.setData("baseScaleX", card.scaleX);
  card.setData("baseScaleY", card.scaleY);
  card.setData("baseY", card.y);

  // ==========================================
  // 2. 创建选中边框
  // ==========================================
  const outline = this.add.rectangle(
    cardX[index],
    cardY,
    cardWidth,
    cardHeight
  );

  outline.setFillStyle(0xffffff, 0);
  outline.setStrokeStyle(4, 0xc58d5f);
  outline.setVisible(false);
  outline.setDepth(3);

  // ==========================================
  // 3. 创建固定的整张卡片鼠标检测区域
  // 不跟随卡片移动，避免悬停检测反复触发
  // ==========================================
  const hitArea = this.add.rectangle(
    cardX[index],
    cardY,
    cardWidth,
    cardHeight,
    0xffffff,
    0.001
  );

  hitArea.setDepth(4);
  hitArea.setInteractive({
    useHandCursor: true
  });

  // ==========================================
  // 4. 鼠标碰到卡片任何位置：整张卡片浮起
  // ==========================================
  
  // ==========================================
  // 4. 鼠标悬停：只有未选中的卡片才浮起
  // ==========================================

  hitArea.on("pointerover", () => {
    const id = this.houses[index].id;

    // 已选中的卡片不再上浮
    if (this.selectedHouse === id) {
      return;
    }

    this.playCardHover(card, true);
  });

  hitArea.on("pointerout", () => {
    // 鼠标离开时恢复原位
    this.playCardHover(card, false);
  });

  // ==========================================
  // 5. 点击卡片：选中房型
  // 只有点击图片区域才打开大图
  // ==========================================

  hitArea.on(
    "pointerdown",
    (pointer: Phaser.Input.Pointer) => {

      const id = this.houses[index].id;

      // 图片区域固定坐标
      const imageX = cardX[index];
      const imageY = cardY - 87;

      const imageWidth = 280;
      const imageHeight = 145;

      // 判断是否点击图片区域
      const isImageClicked =
        pointer.x >= imageX - imageWidth / 2 &&
        pointer.x <= imageX + imageWidth / 2 &&
        pointer.y >= imageY - imageHeight / 2 &&
        pointer.y <= imageY + imageHeight / 2;

      // 选中当前房型
      this.selectHouse(id);

      // 取消上浮动画，恢复卡片原位
      this.playCardHover(card, false);

      // 只有点击图片才打开预览
      if (isImageClicked) {
        this.showHousePreview(id);
      }
    }
  );


  // 保存卡片和边框
  this.cards.push(card);
  this.outlines.push(outline);

});

}
private selectHouse(id: string) {
  this.selectedHouse = id;

  this.outlines.forEach((outline, index) => {
    outline.setVisible(
      ["A", "B", "C"][index] === id
    );
  });
}

// ==========================================
// 房型卡片悬停浮起动效
// ==========================================


private playCardHover(
  card: Phaser.GameObjects.Image,
  isHover: boolean
) {
  const baseScaleX = card.getData("baseScaleX");
  const baseScaleY = card.getData("baseScaleY");
  const baseY = card.getData("baseY");

  this.tweens.killTweensOf(card);

  this.tweens.add({
    targets: card,

    scaleX: isHover ? baseScaleX * 1.03 : baseScaleX,
    scaleY: isHover ? baseScaleY * 1.03 : baseScaleY,

    y: isHover ? baseY - 12 : baseY,

    duration: isHover ? 100 : 130,

    ease: "Sine.easeOut"
  });
}

// ==========================================
// 房型大图预览
// ==========================================

private showHousePreview(id: string) {

  // 如果已经打开预览，先关闭旧预览
  if (this.previewLayer) {
    this.previewLayer.destroy();
  }

  // 对应房型的大图
  const previewImages: Record<string, string> = {
    A: "house-a",
    B: "house-b",
    C: "house-c"
  };

  const imageKey = previewImages[id];

  // 创建弹窗容器
  this.previewLayer = this.add.container(0, 0);
  this.previewLayer.setDepth(100);

  // 半透明遮罩
  const mask = this.add.rectangle(
    550, 310,
    1100, 620,
    0x000000, 0.50
  );

  mask.setInteractive();
  this.previewLayer.add(mask);

  // 统一手绘纸张背景
  const panel = this.add.image(
    550, 310,
    "popup-bg"
  );

  panel.setDisplaySize(1050, 560);
  this.previewLayer.add(panel);

  // 房型大图
  const source = this.textures
    .get(imageKey)
    .getSourceImage();

  const preview = this.add.image(
    550, 310,
    imageKey
  );

  // 保持图片比例，不拉伸
 const scale = Math.min(
  900 / source.width,
  480 / source.height
);

  preview.setScale(scale);
  this.previewLayer.add(preview);

  // 统一手绘关闭按钮
  const close = this.add.image(
  1020, 65,
  "popup-close"
);

  close.setDisplaySize(64, 64);

  close.setInteractive({
    useHandCursor: true
  });

  close.on("pointerdown", () => {
    this.previewLayer?.destroy();
    this.previewLayer = undefined;
  });

  this.previewLayer.add(close);
}

}

