
import Phaser from "phaser";
import { ExploreScene } from "./ExploreScene";
import GameHUD, { type HudTask } from "../GameHUD";
import { LIFE_TASKS, getHudTasks, setTaskDone, isTaskDone, isTutorialDone, markTutorialDone, getHudTasksByPlace, type TaskPlace } from "../taskState";
import { getPhase, onPhaseChange, beginGameClock, type TimePhase } from "../timeState";
import { startTaskScene } from "../taskNavigation";
import { audio } from "../audio";
import { cutscene } from "../cutscene";

export { LIFE_TASKS };

export class HomeScene extends ExploreScene {

  private readonly worldWidth = 1650;
  private readonly worldHeight = 930;

  // 今日任务（读全局状态，跨场景进度一致）
  private tasks: HudTask[] = getHudTasks();

  private hud?: GameHUD;
  private taskLayer?: Phaser.GameObjects.Container;
  private uiCamera?: Phaser.Cameras.Scene2D.Camera;

  /** 时间流逝：当前显示的背景 + 淡入层 + 阶段变化退订函数 */
  private roomImage?: Phaser.GameObjects.Image;
  private roomFadeImage?: Phaser.GameObjects.Image;
  private unsubscribePhase?: () => void;

  /** 房间标识轮流闪烁：有未完成任务的房间/门/电视标签（places 支持一处关联多个任务地点） */
  private roomLabels: { places: TaskPlace[]; label: Phaser.GameObjects.Container; hovered: boolean }[] = [];
  private roomPulseTimer?: Phaser.Time.TimerEvent;
  private roomPulseIndex = 0;

  /** 电视样板命中区（按 1650×930 背景图实测，覆盖电视+柜面） */
  private readonly tvScreen = { x: 1030, y: 545, width: 140, height: 260 };

  constructor() {
    super("HomeScene");
  }

  // =====================================
  // 资源加载
  // =====================================

  preload() {
    this.load.image("room-day", "./images/bedroom.png");
    this.load.image("room-dusk", "./images/bedroom-dusk.jpg");
    this.load.image("room-night", "./images/bedroom-night.jpg");
  }

  // =====================================
  // 创建场景
  // =====================================

  create() {

    // 首次进入主页面：时钟归零到 08:00 白天并开始流逝；
    // 之后从房间/菜市场返回时 ticker 已启动，不会重置，时间继续走。
    beginGameClock();

    // 房间背景：按当前虚拟时间选白天/黄昏/夜晚
    const phase = getPhase();
    this.roomImage = this.add.image(
      this.worldWidth / 2,
      this.worldHeight / 2,
      this.roomTextureKey(phase)
    );
    this.roomImage.setDisplaySize(this.worldWidth, this.worldHeight).setDepth(0);

    // 淡入层：叠在背景之上，切阶段时替换纹理并从透明淡入
    this.roomFadeImage = this.add.image(
      this.worldWidth / 2,
      this.worldHeight / 2,
      this.roomTextureKey(phase)
    );
    this.roomFadeImage.setDisplaySize(this.worldWidth, this.worldHeight).setDepth(0.1).setAlpha(0);

    // 订阅时间阶段变化：自动交叉淡入下一张背景
    this.unsubscribePhase = onPhaseChange((next, previous) => {
      if (next === previous || !this.roomImage || !this.roomFadeImage) return;
      this.crossfadeRoom(next);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      audio.stopAmbient();
      this.unsubscribePhase?.();
      this.unsubscribePhase = undefined;
      this.roomPulseTimer?.remove();
      this.roomPulseTimer = undefined;
      this.roomLabels = [];
    });

    // 镜头控制
    this.setupControls(
      this.worldWidth,
      this.worldHeight
    );

    // 客厅极轻的环境底音
    audio.startAmbient("home");

    // 房间点击区域
    this.createRoomZones();

    // 固定 UI
    this.createGameUI();

    // 首次进主页面：询问是否看「换热水器电池」玩法演示
    this.maybeOfferTutorial();
  }

  /**
   * 首次进主页面的玩法演示询问：让玩家自己决定看不看，
   * 选看或跳过都写标记，以后不再打扰。演示走完关键步骤后直接回主页面。
   */
  private maybeOfferTutorial(): void {
    if (isTutorialDone()) return;
    // 稍等一拍，让房间背景先呈现，再弹询问对话
    this.time.delayedCall(400, () => {
      if (!this.hud) return;
      // 用同款毛玻璃确认框（和「要暂别游戏啦？」一致），不用底部对话条
      this.hud.showConfirm({
        title: "要不要先看看怎么玩？",
        message: "第一次来？我可以带你做个「换热水器电池」小任务，演示怎么点光圈、怎么用工具栏。",
        cancelText: "我自己试试",
        confirmText: "好，演示一下",
        onCancel: () => markTutorialDone(),
        onConfirm: () => {
          // 标记要等演示真正看完（任务里点「回主页面」）才写：
          // 中途刷新页面时标记还没写，下次进来仍会问，方便继续看演示
          startTaskScene(this.scene, 1, "HomeScene", { tutorial: true });
        }
      });
    });
  }

  /** 阶段 → 预加载的纹理 key */
  private roomTextureKey(phase: TimePhase): string {
    if (phase === "dusk") return "room-dusk";
    if (phase === "night") return "room-night";
    return "room-day";
  }

  /**
   * 背景交叉淡入：新图从透明叠上来，淡入完成后把底图换成新图、淡入层归零。
   * 连续切阶段时停掉上一段 tween，避免两张图叠出残影。
   */
  private crossfadeRoom(phase: TimePhase): void {
    const layer = this.roomFadeImage;
    const base = this.roomImage;
    if (!layer || !base) return;
    const nextKey = this.roomTextureKey(phase);
    this.tweens.killTweensOf(layer);
    layer.setTexture(nextKey).setAlpha(0).setDepth(0.1);
    this.tweens.add({
      targets: layer,
      alpha: 1,
      duration: 1400,
      ease: "Sine.easeInOut",
      onComplete: () => {
        base.setTexture(nextKey).setDepth(0);
        layer.setAlpha(0).setDepth(0.1);
      }
    });
  }

  // =====================================
  // 左上角任务图标 + 右上角叉号
  // =====================================


private createGameUI() {
  const width = this.scale.width;
  const height = this.scale.height;

  // DOM 覆盖层 HUD（真毛玻璃 + 参考图的浅描边按钮），替代原 Graphics 灰卡片。
  // 胶囊点击交给组件自己展开/收起面板（参考图行为）。
  this.hud = new GameHUD({
    canvas: this.game.canvas,
    questTitle: "任务列表",
    tasks: getHudTasks(),
    onExit: () => this.showExitConfirm(),
    // open = 任务面板或确认框任一打开；统一冻结/恢复背景
    onModalChange: (open) => {
      if (open) this.freezeInput();
      else this.unfreezeInput();
    },
    // 点「去完成」→ 跳到对应任务页（不自动打勾）
    // 与场景物件的入口统一走 openTask，避免两条路流程分叉
    onTaskGo: (_task, index) => this.openTask(index),
    onTaskComplete: (_task, index) => {
      setTaskDone(index, true);
      this.tasks = getHudTasks();
    }
  });

  this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    this.hud?.destroy();
    this.hud = undefined;
  });

  // 保留 UI 摄像机分层：退出确认弹窗靠它渲染
  this.uiCamera = this.cameras.add(0, 0, width, height);
  this.uiCamera.setZoom(1).setScroll(0, 0);
  this.uiCamera.ignore(this.children.list.slice());
}

  /** 任务入口归一：任务列表「去完成」和场景物件都走这里 */
  private openTask(index: number): void {
    startTaskScene(this.scene, index, "HomeScene");
  }

  // =====================================
  // 房间点击区域
  // 注意：这是独立方法，不要放进弹窗方法里！
  // =====================================


private createRoomZones() {

  // =====================================
  // 五个交互区域
  // =====================================

  const rooms: {
    name: string; x: number; y: number; width: number; height: number;
    labelX: number; labelY: number; scene?: string; outing?: boolean; place?: TaskPlace;
  }[] = [

    // 厨房（缩小触发区：只覆盖冰箱/餐桌/灶台一带，不再误触客厅）
    {
      name: "厨房",
      x: 700,
      y: 290,
      width: 560,
      height: 400,
      labelX: 700,
      labelY: 110,
      scene: "KitchenScene",
      place: "kitchen"
    },

    // 卫生间
    {
      name: "卫生间",
      x: 1235,
      y: 225,
      width: 405,
      height: 450,
      labelX: 1235,
      labelY: 170,
      scene: "BathroomScene",
      place: "bathroom"
    },

    // 卧室
    {
      name: "卧室",
      x: 1340,
      y: 690,
      width: 620,
      height: 480,
      labelX: 1370,
      labelY: 455,
      scene: "BedroomDetailScene",
      place: "bedroom"
    },

    // 大门：出门去菜市场 / 医院（主入口在任务面板，这里提供另一条路）
    // 注意：顶部让开左上角返回按钮（返回按钮约占游戏坐标 x:0~60, y:20~75），
    // 否则点返回会命中门的 zone，弹出「要去哪里？」而不是退出确认。
    {
      name: "门",
      x: 95,
      y: 365,
      width: 190,
      height: 490,
      labelX: 120,
      labelY: 270,
      outing: true
    },

    // 电闸
    {
  name: "电闸",
  x: 165,
  y: 190,
  width: 75,
  height: 110,
  labelX: 175,
  labelY: 130
},

    // 电视柜不再整块点击：拆成「电视屏幕」和「路由器」两个精确命中区，
    // 见 createTvMotivation()。否则点电视会直接跳任务，显得突兀。

  ];

  // =====================================
  // 创建区域和悬停标签
  // =====================================

  rooms.forEach((room) => {

    // 透明交互区域
    const zone = this.add.rectangle(
      room.x,
      room.y,
      room.width,
      room.height,
      0xffffff,
      0
    );

    zone
      .setDepth(20)
      .setInteractive({
        useHandCursor: true
      });

    // =====================================
    // 创建深棕灰色圆角标签
    // =====================================

    const label = this.add.container(
      room.labelX,
      room.labelY
    );

    label.setDepth(30);
    label.setVisible(false);

    // 标签文字
    const labelText = this.add.text(
      0,
      0,
      room.name,
      {
  fontFamily: "Microsoft YaHei",
  fontSize: "22px",
  color: "#FFFFFF",
  fontStyle: "normal",
  align: "center"
}
    ).setOrigin(0.5);

    // 标签圆角背景
    const labelBg = this.add.graphics();

    labelBg.fillStyle(0x5B5752, 0.95);

    labelBg.fillRoundedRect(
      -labelText.width / 2 - 14,
      -labelText.height / 2 - 8,
      labelText.width + 28,
      labelText.height + 16,
      20
    );

    label.add([
      labelBg,
      labelText
    ]);

    // 有任务的房间标识加入轮流闪烁列表；大门关联菜市场+医院两处任务
    if (room.place || room.outing) {
      const places: TaskPlace[] = room.outing ? ["market", "hospital"] : [room.place!];
      this.roomLabels.push({ places, label, hovered: false });
    }

    // =====================================
    // 鼠标移入：显示文字
    // =====================================

    zone.on("pointerover", () => {
      // 模态（任务面板 / 弹窗）打开时，背景不弹标签
      if (this.inputFrozen) return;

      const entry = this.roomLabels.find((e) => e.label === label);
      if (entry) entry.hovered = true;
      label.setVisible(true);

      this.game.canvas.style.cursor = "pointer";

    });

    // =====================================
    // 鼠标移出：隐藏文字
    // =====================================

    zone.on("pointerout", () => {
      const entry = this.roomLabels.find((e) => e.label === label);
      if (entry) entry.hovered = false;
      // 模态打开时隐藏可能残留的标签、恢复指针
      if (this.inputFrozen) {
        label.setVisible(false);
        this.game.canvas.style.cursor = "default";
        return;
      }

      label.setVisible(false);

      this.game.canvas.style.cursor = "default";

    });

   // =====================================
// 点击区域：与悬停触发区一致，zone 本身就是范围
// =====================================

if (room.scene || room.outing) {

  zone.on(
    "pointerdown",
    (_pointer: Phaser.Input.Pointer) => {

      // 模态打开时，点击背景不跳转场景
      if (this.inputFrozen) return;

      // 大门：弹毛玻璃二选一（菜市场 / 医院）
      if (room.outing) {
        this.showOutingChoice();
        return;
      }

      // 触发区已精确控制在厨房范围，直接跳转
      this.scene.start(room.scene!);

    }
  );

}
  });

  // 门的呼吸光晕：柔和提示这里能点（不遮挡、不抢交互）
  const door = rooms.find((r) => r.outing);
  if (door) {
    const glow = this.add.ellipse(
      door.x, door.y + door.height / 2 - 20,
      door.width * 0.9, 70,
      0xfff1d8, 0.16
    );
    glow.setDepth(18);
    this.tweens.add({
      targets: glow,
      alpha: { from: 0.06, to: 0.26 },
      scaleX: { from: 0.92, to: 1.08 },
      duration: 1600,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut"
    });
  }

  // 电视样板：两个精确命中区 + 动机台词 + 路由器预告
  this.createTvMotivation();

  // 房间标识轮流闪烁：提示卧室/卫生间/厨房哪里有未完成任务
  this.startRoomLabelPulse();
}

/**
 * 房间标识轮流闪烁：每隔一段时间切到下一个房间，让标签淡入放大再淡出。
 * 只闪还有未完成任务的房间；鼠标正悬停的标签不参与自动隐藏。
 */
private startRoomLabelPulse(): void {
  this.roomPulseTimer?.remove();
  this.roomPulseTimer = this.time.addEvent({
    delay: 1900,
    loop: true,
    callback: () => {
      if (this.inputFrozen || this.roomLabels.length === 0) return;
      // 只保留有未完成任务的房间/门/电视（门关联市场+医院两处）
      const active = this.roomLabels.filter((e) =>
        e.places.some((p) => getHudTasksByPlace(p).some((t) => !t.done))
      );
      if (!active.length) return;
      this.roomPulseIndex = this.roomPulseIndex % active.length;
      const entry = active[this.roomPulseIndex];
      this.roomPulseIndex += 1;

      // 先把上一轮自动点亮、且未被悬停的标签收起来
      this.roomLabels.forEach((e) => {
        if (e !== entry && !e.hovered) e.label.setVisible(false).setAlpha(1).setScale(1);
      });

      if (entry.hovered) return;
      const label = entry.label;
      label.setVisible(true).setAlpha(0).setScale(0.9);
      this.tweens.killTweensOf(label);
      this.tweens.add({
        targets: label,
        alpha: { from: 0, to: 1 },
        scale: { from: 0.9, to: 1.02 },
        duration: 420,
        yoyo: true,
        hold: 700,
        ease: "Sine.easeInOut",
        onComplete: () => {
          if (!entry.hovered) label.setVisible(false).setAlpha(1).setScale(1);
        }
      });
    }
  });
  // 进屋稍等一拍就开始第一轮闪烁
  this.roomPulseTimer.paused = false;
}

  // =====================================
  // 电视样板：先撞见麻烦，再找到入口
  // 电视屏幕 = 动机触发；柜面小盒子 = 路由器（真正的任务入口）
  // =====================================

  private createTvMotivation(): void {
    // 电视（含柜面）统一成一个命中区：点它先「发现需求」，再由独白选项决定下一步。
    // 不再单独拆出路由器热区，避免「点小盒子直接跳任务」的突兀旁路。
    const tv = this.add.rectangle(
      this.tvScreen.x,
      this.tvScreen.y,
      this.tvScreen.width,
      this.tvScreen.height,
      0xffffff,
      0
    )
      .setDepth(25)
      .setInteractive({ useHandCursor: true });

    const tvLabel = this.createSmallLabel("电视", this.tvScreen.x, 415, 36);
    this.bindHover(tv, tvLabel);
    // 电视（连接 Wi-Fi，place=living）也加入轮流闪烁提示
    this.roomLabels.push({ places: ["living"], label: tvLabel, hovered: false });

    tv.on("pointerdown", () => {
      if (this.inputFrozen) return;
      // 已完成的任务仍可点开查看过程，不再只弹 toast
      if (isTaskDone(0)) {
        this.openTask(0);
        return;
      }
      this.playWifiMotivation();
    });
  }

  /** 房间物件同款的小悬停标签 */
  private createSmallLabel(text: string, x: number, y: number, depth: number): Phaser.GameObjects.Container {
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

  private bindHover(zone: Phaser.GameObjects.Rectangle, label: Phaser.GameObjects.Container): void {
    zone.on("pointerover", () => {
      if (this.inputFrozen) return;
      const entry = this.roomLabels.find((e) => e.label === label);
      if (entry) entry.hovered = true;
      label.setVisible(true).setAlpha(1).setScale(1);
      this.game.canvas.style.cursor = "pointer";
    });
    zone.on("pointerout", () => {
      const entry = this.roomLabels.find((e) => e.label === label);
      if (entry) entry.hovered = false;
      label.setVisible(false).setAlpha(1).setScale(1);
      this.game.canvas.style.cursor = "default";
    });
  }

  /**
   * 动机触发：每次点电视都先弹独白，让玩家先发现麻烦；
   * 再由独白选项决定是去修、去看任务列表，还是稍后再说。
   */
  private playWifiMotivation(): void {
    this.hud?.showDlgbar({
      text: "电视怎么没网了？",
      variant: "living",
      options: [
        { label: "稍后再说", onClick: () => {} },
        { label: "去修网络", onClick: () => this.openTask(0) }
      ]
    });
  }

  /** 点门：毛玻璃二选一，去菜市场或医院（对应任务页） */
  private showOutingChoice(): void {
    this.hud?.showConfirm({
      title: "要去哪里？",
      message: "出门办点事，选一个地方吧。",
      cancelText: "菜市场",
      confirmText: "医院",
      onCancel: () => cutscene.play({
        src: "./video/transition.mp4",
        onDone: () => this.scene.start("MarketScene", { view: "overview", from: "HomeScene" })
      }),
      onConfirm: () => cutscene.play({
        src: "./video/transition.mp4",
        onDone: () => this.scene.start("HospitalScene", { from: "HomeScene" })
      })
    });
  }

  // =====================================
  // 今日任务弹窗
  // =====================================

  // 保留备用：新 HUD 面板已取代此弹窗；如需改回胶囊弹出此窗，接到 onQuestClick 即可
  public showTaskList() {

    if (this.taskLayer) return;

    const width = this.scale.width;
    const height = this.scale.height;

    const cx = width / 2;
    const cy = height / 2;

    const layer = this.add.container(0, 0);

    layer.setDepth(300).setScrollFactor(0);

    this.taskLayer = layer;

    // 主摄像机忽略弹窗
    this.cameras.main.ignore(layer);

    // UI 摄像机显示弹窗
    if (this.uiCamera) {
      layer.cameraFilter &= ~this.uiCamera.id;
    }

    // 弹窗背景
    const bg = this.add.graphics();

    bg.fillStyle(0x756B5F, 0.58);
    bg.fillRoundedRect(
      cx - 250,
      cy - 205,
      500,
      410,
      8
    );

    layer.add(bg);

    // 标题
    const title = this.add.text(
      cx,
      cy - 145,
      "今日任务",
      {
        fontFamily: "Microsoft YaHei",
        fontSize: "30px",
        color: "#965D43",
        fontStyle: "bold"
      }
    ).setOrigin(0.5);

    layer.add(title);

    // 任务进度
    const progress = this.add.text(
      cx,
      cy + 155,
      "",
      {
        fontFamily: "Microsoft YaHei",
        fontSize: "23px",
        color: "#A56C4D"
      }
    ).setOrigin(0.5);

    layer.add(progress);

    // 更新任务进度
    const updateProgress = () => {

      const count = this.tasks.filter(
        task => task.done
      ).length;

      progress.setText(
        `${count}/${this.tasks.length}`
      );
    };

    // 创建任务列表
    this.tasks.forEach((task, index) => {

      const y = cy - 65 + index * 75;

      const checkbox = this.add.text(
        cx - 145,
        y,
        task.done ? "✓" : "○",
        {
          fontSize: "30px",
          color: "#D69B70",
          fontFamily: "Arial"
        }
      ).setOrigin(0.5);

      const taskText = this.add.text(
        cx - 105,
        y,
        task.name,
        {
          fontFamily: "Microsoft YaHei",
          fontSize: "23px",
          color: "#895B43"
        }
      ).setOrigin(0, 0.5);

      checkbox.setInteractive({
        useHandCursor: true
      });

      taskText.setInteractive({
        useHandCursor: true
      });

      // 点击完成或取消任务
      const toggleTask = () => {

        task.done = !task.done;

        checkbox.setText(
          task.done ? "✓" : "○"
        );

        checkbox.setAlpha(
          task.done ? 0.6 : 1
        );

        taskText.setAlpha(
          task.done ? 0.5 : 1
        );

        updateProgress();
      };

      checkbox.on("pointerdown", toggleTask);
      taskText.on("pointerdown", toggleTask);

      layer.add([
        checkbox,
        taskText
      ]);
    });

    // 关闭按钮
    const close = this.add.image(
      cx + 220,
      cy - 180,
      "popup-close"
    );

    close
      .setDisplaySize(42, 42)
      .setInteractive({ useHandCursor: true });

    close.on("pointerdown", () => {

      layer.destroy();

      this.taskLayer = undefined;
    });

    layer.add(close);

    updateProgress();
  }

  // =====================================
  // 退出游戏确认弹窗
  // =====================================

  private showExitConfirm() {
    // 毛玻璃确认框（DOM 覆盖层），风格与主 HUD 统一。
    // 冻结/恢复背景由 HUD 的 onModalChange 统一处理。
    this.hud?.showConfirm({
      title: "要暂别游戏啦？",
      message: "祝你现实里的每一天，都比游戏里的风景更治愈。",
      cancelText: "继续游戏",
      confirmText: "退出游戏",
      // 继续游戏：回到主页面
      onCancel: () => this.scene.start("HomeScene"),
      // 退出游戏：回到开始界面（网页游戏标准做法，一定生效）
      onConfirm: () => this.scene.start("StartScene")
    });
  }



}
