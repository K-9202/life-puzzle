import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD from "../GameHUD";
import { getHudTasksByPlace, isTaskDone, setTaskDone } from "../taskState";
import { getPlayerName } from "../playerState";
import { startTaskScene } from "../taskNavigation";
import { audio } from "../audio";

/**
 * HospitalScene — 医院：挂号缴费 → 候诊 → 拿药缴费 全流程
 * ============================================================
 * 22 张过程图放大铺满，浮动箭头指目标，点中推进；
 * 每张图各自记录按钮在原图中的位置，按 cover 缩放换算到画布坐标。
 * 支持「上一步」，最后一步完成「医院挂号缴费」任务。
 */
export class HospitalScene extends ExploreScene {
  private hud?: GameHUD;
  private fromScene = "HomeScene";

  private step = 0;
  private viewOnly = false;
  private transitioning = false;
  private image?: Phaser.GameObjects.Image;
  private arrow?: Phaser.GameObjects.Container;
  /** 身份验证/支付/挂号成功页：把玩家签名显示在「就诊人」右侧 */
  private nameText?: Phaser.GameObjects.Text;
  /** 取药凭条是否已放入右侧工具栏 */
  private receiptInToolbar = false;
  /** 取药凭条递给药师的交互是否已经完成 */
  private receiptHanded = false;
  /** 完成后的自动回跳是否已排定，避免重复触发 */
  private autoReturnScheduled = false;

  private readonly keys = Array.from({ length: 22 }, (_, i) => "hospital-img-" + (i + 1));

  /** 每一步：图片路径、说明、提示、原图里要点的目标（原始像素坐标）+ 半径 */
  private readonly steps: {
    file: string;
    text: string;
    hint: string;
    iw: number; ih: number;
    target: { x: number; y: number };
    radius: number;
    phase: string;
    /** 是否在目标上方显示指引箭头（默认显示） */
    noArrow?: boolean;
    /** 箭头单独位置（点击区域不变、只挪箭头时用），整图像素坐标 */
    arrowAt?: { x: number; y: number };
    /** 是否在此页显示玩家姓名，值为「就诊人」姓名栏的整图坐标 */
    nameAt?: { x: number; y: number };
    /** 姓名文字样式（部分页面需匹配图中印刷字体） */
    nameStyle?: { font: string; color: string; size: number };
    /** 此页必须点右侧工具栏里的某道具才能推进（点画面只给提示） */
    requireTool?: string;
  }[] = [
    // ── 挂号缴费（13 张）──
    { file: "reg-1.jpg", iw: 1670, ih: 941, phase: "挂号 · 进院",
      text: "来到市人民医院大厅：左边是自助服务区，右边是缴费处。先去自助机挂号。",
      hint: "点自助机挂号。", target: { x: 310, y: 128 }, radius: 150 },
    { file: "reg-2.jpg", iw: 1280, ih: 720, phase: "挂号 · 自助机",
      text: "自助服务区有三台机器，选一台空闲的开始办理。",
      hint: "点自助机挂号。", target: { x: 940, y: 320 }, radius: 150, arrowAt: { x: 940, y: 190 } },
    { file: "reg-3.png", iw: 1672, ih: 941, phase: "挂号 · 选业务",
      text: "屏幕列出办理业务，橙色的「挂号」就是我们要办的。",
      hint: "点右上方的「挂号」按钮。", target: { x: 1005, y: 265 }, radius: 95 },
    { file: "reg-4.png", iw: 1672, ih: 941, phase: "挂号 · 身份验证",
      text: "挂号要先验证身份，用就诊卡最方便。",
      hint: "点左上角「就诊卡」。", target: { x: 610, y: 355 }, radius: 85, arrowAt: { x: 610, y: 265 } },
    { file: "reg-5.png", iw: 1672, ih: 941, phase: "挂号 · 扫码",
      text: "屏幕提示扫描电子医保凭证二维码，把手机对准扫描框。",
      hint: "点左边的扫描框区域。", target: { x: 735, y: 455 }, radius: 120, noArrow: true },
    { file: "reg-6.png", iw: 1672, ih: 941, phase: "挂号 · 确认信息",
      text: "身份验证成功，核对姓名和就诊卡号没问题，点确认继续。",
      hint: "点屏幕下方蓝色的「确认」。", target: { x: 838, y: 680 }, radius: 85, nameAt: { x: 875, y: 487 },
      arrowAt: { x: 838, y: 620 } },
    { file: "reg-7.png", iw: 1672, ih: 941, phase: "挂号 · 选科室",
      text: "选择就诊科室，这次要看内科。",
      hint: "点第一个「内科」图标。", target: { x: 588, y: 360 }, radius: 85, arrowAt: { x: 588, y: 275 } },
    { file: "reg-8.png", iw: 1672, ih: 941, phase: "挂号 · 选医生",
      text: "内科有多位医生，选一位合适的（比如张医生）。",
      hint: "点「张医生」那一行的「选择」按钮。", target: { x: 1100, y: 340 }, radius: 75,
      arrowAt: { x: 1100, y: 300 } },
    { file: "reg-9.png", iw: 1672, ih: 941, phase: "挂号 · 选日期",
      text: "挑好号源和就诊日期，这里选今天 15:00-16:00，然后确认。",
      hint: "点右下角蓝色的「确认」。", target: { x: 1040, y: 705 }, radius: 95,
      arrowAt: { x: 1040, y: 660 } },
    { file: "reg-10.png", iw: 2048, ih: 1152, phase: "挂号 · 支付成功",
      text: "核对挂号信息，选择微信支付完成挂号费。",
      hint: "点「微信支付」。", target: { x: 1237, y: 649 }, radius: 135, nameAt: { x: 913, y: 343 },
      arrowAt: { x: 1237, y: 594 } },
    { file: "reg-11.png", iw: 1672, ih: 941, phase: "挂号 · 支付完成",
      text: "支付成功页，这次挂号费用已经付清。",
      hint: "点下方「返回首页」。", target: { x: 838, y: 712 }, radius: 95, nameAt: { x: 745, y: 465 },
      arrowAt: { x: 838, y: 650 } },
    { file: "reg-12.png", iw: 1672, ih: 941, phase: "挂号 · 打印凭条",
      text: "挂号成功！点「打印挂号凭条」，拿着凭证去找内科诊室。",
      hint: "点「打印挂号凭条」。", target: { x: 690, y: 610 }, radius: 95, nameAt: { x: 745, y: 370 },
      arrowAt: { x: 690, y: 550 } },
    // ── 候诊（3 张）──
    { file: "wait-1.jpg", iw: 1920, ih: 1280, phase: "候诊 · 找诊区",
      text: "来到候诊区，根据挂号凭证上的科室找内科诊室。",
      hint: "点导诊牌上的「内科」。", target: { x: 1660, y: 470 }, radius: 120 },
    { file: "wait-3.jpg", iw: 1920, ih: 1280, phase: "候诊 · 叫号",
      text: "叫号屏显示当前 A032，你的号码快到了，留意屏幕。",
      hint: "点屏幕上的当前叫号 A032。", target: { x: 670, y: 680 }, radius: 150, arrowAt: { x: 670, y: 600 } },
    { file: "wait-2.jpg", iw: 1536, ih: 1024, phase: "候诊 · 诊室",
      text: "找到内科诊室，在门口安静等候叫号。",
      hint: "点内科诊室的门。", target: { x: 445, y: 310 }, radius: 150 },
    // ── 缴费 → 取药凭条 → 取药（7 张）──
    { file: "pay-1.jpg", iw: 1920, ih: 1280, phase: "取药 · 找药房",
      text: "看完诊先顺着「药房 →」指示牌走，取药和缴费都在那边。",
      hint: "点上方药房指示牌的白色箭头。", target: { x: 1270, y: 190 }, radius: 180 },
    { file: "pay-2.jpg", iw: 1920, ih: 1280, phase: "取药 · 药房窗口",
      text: "药房窗口旁边有自助缴费机，先去把药费缴了。",
      hint: "点药房窗口确认位置。", target: { x: 1000, y: 540 }, radius: 260 },
    { file: "pay-3.png", iw: 1536, ih: 1024, phase: "取药 · 自助缴费",
      text: "到自助缴费机前，准备缴药费。",
      hint: "点自助缴费机的屏幕。", target: { x: 1120, y: 380 }, radius: 220 },
    { file: "pay-4.png", iw: 1920, ih: 1280, phase: "取药 · 核对支付",
      text: "核对就诊信息和药品费用，选好支付方式后确认支付。",
      hint: "点蓝色「确认支付」按钮。", target: { x: 950, y: 945 }, radius: 150,
      nameAt: { x: 945, y: 412 },
      nameStyle: { font: "Microsoft YaHei", color: "#2E6FA8", size: 42 } },
    { file: "pay-5.jpg", iw: 1920, ih: 1280, phase: "取药 · 支付成功",
      text: "支付成功，屏幕上提示「请取药」。",
      hint: "点下方蓝色的「返回首页」按钮继续。", target: { x: 960, y: 900 }, radius: 200 },
    { file: "pay-6.png", iw: 1920, ih: 1196, phase: "取药 · 打印凭条",
      text: "缴费机吐出取药凭条，凭条会放进右侧工具栏。",
      hint: "点出纸口刚打印出来的取药凭条。", target: { x: 900, y: 830 }, radius: 200 },
    { file: "pay-8.jpg", iw: 1920, ih: 1280, phase: "取药 · 完成",
      text: "把取药凭条递给药师，接过药品，整个就医流程完成啦！",
      hint: "把右侧工具栏的取药凭条递给药师。", target: { x: 940, y: 650 }, radius: 260,
      requireTool: "receipt" }
  ];

  constructor() {
    super("HospitalScene");
  }

  init(data: { from?: string }) {
    this.fromScene = data?.from ?? "HomeScene";
    this.autoReturnScheduled = false;
    this.step = 0;
    this.viewOnly = isTaskDone(12);
    this.transitioning = false;
    this.receiptInToolbar = false;
    this.receiptHanded = false;
  }

  preload() {
    this.keys.forEach((key, i) => {
      if (this.textures.exists(key)) this.textures.remove(key);
      this.load.image(key, "./images/hospital/" + this.steps[i].file);
    });
  }

  create() {
    const w = this.scale.width;
    const h = this.scale.height;
    this.cameras.main.setBackgroundColor("#F8ECDF");

    // 医院大厅极轻环境底噪
    audio.startAmbient("hospital");

    this.hud = new GameHUD({
      canvas: this.game.canvas,
      questTitle: "任务列表",
      tasks: getHudTasksByPlace("hospital"),
      onExit: () => {
        // 查看模式：无论翻到第几页，点返回都直接回来源场景
        if (!this.viewOnly && this.step > 0) this.showStep(this.step - 1);
        else this.scene.start(this.fromScene);
      },
        onModalChange: (open) => (open ? this.freezeInput() : this.unfreezeInput()),
        onToolItemClick: (id) => this.onToolClick(id),
        onToolItemDrop: (id, x, y) => this.onToolDrop(id, x, y),
        onTaskGo: (_t, index) => {
        if (index === 12) return;
        startTaskScene(this.scene, index, this.fromScene);
      }
    });

    this.createFlow(w, h);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.hud?.destroy();
      this.hud = undefined;
    });
  }

  private createFlow(w: number, h: number): void {
    this.image = this.add.image(w / 2, h / 2, this.keys[0]);
    this.image.setInteractive({ useHandCursor: true });
    this.image.on("pointerdown", (p: Phaser.Input.Pointer) => this.handleTap(p));

    // 向下三角指引：只保留三角，尖端指向目标，整体轻轻上下浮动
    // 外层 container 负责定位，内层 graphics 做浮动，避免与定位冲突
    this.arrow = this.add.container(0, 0).setDepth(4);
    const ag = this.add.graphics();
    ag.fillStyle(0xEFA46A, 0.98);
    ag.fillTriangle(-17, -30, 17, -30, 0, -4);
    ag.lineStyle(2, 0xffffff, 0.92);
    ag.strokeTriangle(-17, -30, 17, -30, 0, -4);
    this.arrow.add(ag);
    this.tweens.add({
      targets: ag,
      y: 10,
      duration: 820, yoyo: true, repeat: -1, ease: "Sine.easeInOut"
    });

    // 玩家姓名：身份验证/支付/挂号成功页都显示，位置随 cover 缩放换算
    this.nameText = this.add.text(0, 0, getPlayerName() || "玩家", {
      fontFamily: "Microsoft YaHei",
      fontSize: "26px",
      color: "#3D6FA8",
      fontStyle: "bold"
    }).setOrigin(0, 0.5).setDepth(3).setVisible(false);

    // 每次进入都从医院入口第一页开始；已完成任务则处于查看模式，可逐页回看整个过程
    this.showStep(0);
  }

  private handleTap(p: Phaser.Input.Pointer): void {
    if (this.inputFrozen || this.transitioning) return;
    const s = this.steps[this.step];
    // 查看模式：点画面逐页往后翻看，不再完成任务、不显示箭头；最后一页再点提示已看完
    if (this.viewOnly) {
      if (this.step >= this.steps.length - 1) {
        this.hud?.showToast("已经看到最后一步啦。");
      } else {
        audio.play("step");
        this.showStep(this.step + 1);
      }
      return;
    }
    const img = this.image;
    if (!img) return;
    // 药房这一步必须在工具栏点小票递给药师，点画面只弹提示
    if (s.requireTool === "receipt") {
      this.showHint();
      return;
    }
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const tx = originX + s.target.x * scale;
    const ty = originY + s.target.y * scale;
    const dist = Phaser.Math.Distance.Between(p.x, p.y, tx, ty);

    if (dist <= s.radius * scale) this.onTargetHit();
    else this.showHint();
  }

  /** 点右侧工具栏道具：取药凭条递给药师 */
  private onToolClick(id: string): void {
    const s = this.steps[this.step];
    if (s.requireTool === id && !this.receiptHanded) {
      this.handOverReceipt();
      return;
    }
    this.hud?.showToast("现在还用不到这个。");
  }

  /** 把工具栏凭证拖到药房窗口松手：命中窗口则递出，否则交回 HUD 提示 */
  private onToolDrop(id: string, x: number, y: number): boolean {
    const s = this.steps[this.step];
    if (s.requireTool !== id || this.receiptHanded || this.inputFrozen) return false;
    // x/y 是相对画布的 CSS 像素，换算成游戏坐标
    const rect = this.game.canvas.getBoundingClientRect();
    const gx = (x / rect.width) * this.scale.width;
    const gy = (y / rect.height) * this.scale.height;
    const scale = Math.max(this.scale.width / s.iw, this.scale.height / s.ih);
    const originX = this.scale.width / 2 - (s.iw * scale) / 2;
    const originY = this.scale.height / 2 - (s.ih * scale) / 2;
    const tx = originX + s.target.x * scale;
    const ty = originY + s.target.y * scale;
    if (Phaser.Math.Distance.Between(gx, gy, tx, ty) > s.radius * scale * 1.5) return false;
    this.handOverReceipt();
    return true;
  }

  /** 递出取药凭条：清掉工具栏道具并推进到下一步 */
  private handOverReceipt(): void {
    this.receiptHanded = true;
    this.receiptInToolbar = false;
    this.hud?.setToolbarItems([]);
    this.hud?.showToast("已把取药凭条递给药师。");
    this.onTargetHit();
  }

  private onTargetHit(): void {
    audio.play("step");
    const last = this.steps.length - 1;
    if (this.step === last) {
      if (!this.viewOnly && !this.autoReturnScheduled) {
        this.autoReturnScheduled = true;
        setTaskDone(12, true);
        this.hud?.setTasks(getHudTasksByPlace("hospital"));
        this.hud?.showToast("医院挂号缴费完成！");
        // 短暂停留后原地回到医院入口第一页，切换为查看模式回看整个流程。
        // 不用 restart，避免丢失来源场景导致返回按钮回不去主页面。
        this.time.delayedCall(1200, () => {
          this.viewOnly = true;
          this.receiptInToolbar = false;
          this.receiptHanded = false;
          this.hud?.setToolbarItems([]);
          this.showStep(0);
          this.hud?.showToast("已回到医院入口，点画面可逐页回看。");
        });
      }
      return;
    }
    // 缴费后打印取药凭条：把凭条放进右侧工具栏
    if (this.steps[this.step].file === "pay-6.png" && !this.receiptInToolbar) {
      this.receiptInToolbar = true;
      this.receiptHanded = false;
      this.hud?.setToolbarItems([
        { id: "receipt", label: "取药凭条", image: "./images/hospital/receipt.png" }
      ]);
      this.hud?.showToast("取药凭条已放入右侧工具栏。");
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

  private showStep(index: number): void {
    const last = this.steps.length - 1;
    this.step = Phaser.Math.Clamp(index, 0, last);
    const s = this.steps[this.step];
    const w = this.scale.width;
    const h = this.scale.height;

    this.image?.setTexture(this.keys[this.step]);
    const scale = Math.max(w / s.iw, h / s.ih);
    this.image?.setScale(scale);

    const originX = w / 2 - (s.iw * scale) / 2;
    const originY = h / 2 - (s.ih * scale) / 2;

    // 箭头默认隐藏，按步骤决定是否显示；arrowAt 可让箭头和点击区域分离
    this.arrow?.setVisible(false);
    if (!s.noArrow && !this.viewOnly) {
      const a = s.arrowAt ?? s.target;
      this.arrow?.setPosition(originX + a.x * scale, originY + a.y * scale).setVisible(true);
    }

    // 走到取药窗口时若凭条还没递出（含从下一步返回），确保工具栏里有凭条
    if (s.requireTool === "receipt" && !this.receiptInToolbar) {
      this.receiptInToolbar = true;
      this.receiptHanded = false;
    }
    // 需要递小票的步骤，让工具栏里的凭证轻微呼吸提示
    if (this.receiptInToolbar) {
      this.hud?.setToolbarItems(
        [{ id: "receipt", label: "取药凭条", image: "./images/hospital/receipt.png" }],
        s.requireTool === "receipt" && !this.receiptHanded ? ["receipt"] : []
      );
    }

    // 身份验证 / 支付 / 挂号成功页：姓名显示在「就诊人」标签右侧
    if (this.nameText) {
      const showName = !!s.nameAt;
      this.nameText.setVisible(showName);
      if (showName && s.nameAt) {
        this.nameText.setText(getPlayerName() || "玩家");
        this.nameText.setPosition(originX + s.nameAt.x * scale, originY + s.nameAt.y * scale);
        if (s.nameStyle) {
          this.nameText.setFontFamily(s.nameStyle.font);
          this.nameText.setColor(s.nameStyle.color);
          this.nameText.setFontSize(Math.max(12, Math.round(s.nameStyle.size * scale)));
          this.nameText.setFontStyle("bold");
        } else {
          this.nameText.setFontFamily("Microsoft YaHei");
          this.nameText.setColor("#3D6FA8");
          this.nameText.setFontSize(Math.max(12, Math.round(26 * scale)));
          this.nameText.setFontStyle("bold");
        }
      }
    }

    if (isTaskDone(12) && this.step === last) {
      this.hud?.showToast("医院挂号缴费完成！");
    }
  }

  private showHint(): void {
    audio.play("error");
    this.hud?.showToast(this.steps[this.step].hint);
    this.tweens.add({
      targets: this.arrow,
      scale: { from: 1, to: 1.35 },
      duration: 300, yoyo: true, repeat: 1, ease: "Sine.easeInOut"
    });
  }
}
