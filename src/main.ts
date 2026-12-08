
import "./style.css";
import Phaser from "phaser";

import { StartScene } from "./scenes/StartScene";
import { HouseSelectScene } from "./scenes/HouseSelectScene";
import { HomeScene } from "./scenes/HomeScene";
import { RoomDetailScene } from "./scenes/RoomDetailScene";
import { ContractScene } from "./scenes/ContractScene";
import { TaskScene } from "./scenes/TaskScene";
import { MarketScene } from "./scenes/MarketScene";
import { CucumberScene } from "./scenes/CucumberScene";
import { LotusScene } from "./scenes/LotusScene";
import { RadishScene } from "./scenes/RadishScene";
import { PumpkinScene } from "./scenes/PumpkinScene";
import { PotatoScene } from "./scenes/PotatoScene";
import { TomatoScene } from "./scenes/TomatoScene";
import { OrangeScene } from "./scenes/OrangeScene";
import { AppleScene } from "./scenes/AppleScene";
import { PeachScene } from "./scenes/PeachScene";
import { WatermelonScene } from "./scenes/WatermelonScene";
import { BananaScene } from "./scenes/BananaScene";
import { CarrotScene } from "./scenes/CarrotScene";
import { EggplantScene } from "./scenes/EggplantScene";
import { StrawberryScene } from "./scenes/StrawberryScene";
import { PineappleScene } from "./scenes/PineappleScene";
import { BlueberryScene } from "./scenes/BlueberryScene";
import { GrapeScene } from "./scenes/GrapeScene";
import { CabbageScene } from "./scenes/CabbageScene";
import { HospitalScene } from "./scenes/HospitalScene";
import { ProcessTaskScene } from "./scenes/ProcessTaskScene";
import { audio } from "./audio";
import { cutscene } from "./cutscene";
import { onAllTasksDone } from "./taskState";

// 浏览器策略：音频须在用户手势后才能播放，首次交互时解锁并启动背景音乐
const unlockAudio = () => audio.unlock();
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });

// 创建独立房间场景
const kitchenScene = new RoomDetailScene(
  "KitchenScene",
  "kitchen.png"
);

const bathroomScene = new RoomDetailScene(
  "BathroomScene",
  "bathroom.jpg"
);

const bedroomDetailScene = new RoomDetailScene(
  "BedroomDetailScene",
  "bedroom-detail.jpg"
);

// 现实时间流逝改为「首次进入主页面」时才启动：见 HomeScene.create() 的
// beginGameClock()，保证玩家一进屋是白天，不会在开始页/选房页
// 停留期间就把时间走没了。时间此后只按现实流逝连续推进，不再随完成任务加时。

// 启动 Phaser 游戏


const game = new Phaser.Game({
  type: Phaser.AUTO,

  parent: "app",

  width: 1100,
  height: 620,

  backgroundColor: "#fffdf3",

  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    expandParent: false
  },

  dom: {
    createContainer: true
  },

  physics: {
    default: "arcade",
    arcade: {
      debug: false
    }
  },

  scene: [
    new StartScene(),
    new HouseSelectScene(),
    new ContractScene(),
    new HomeScene(),
    kitchenScene,
    bathroomScene,
    bedroomDetailScene,
    new TaskScene(),
    new MarketScene(),
    new CucumberScene(),
    new LotusScene(),
    new RadishScene(),
    new PumpkinScene(),
    new PotatoScene(),
    new TomatoScene(),
    new OrangeScene(),
    new AppleScene(),
    new PeachScene(),
    new WatermelonScene(),
    new BananaScene(),
    new CarrotScene(),
    new EggplantScene(),
    new StrawberryScene(),
    new PineappleScene(),
    new BlueberryScene(),
    new GrapeScene(),
    new CabbageScene(),
    new HospitalScene(),
    new ProcessTaskScene()
  ]
});

// 所有任务完成：回主页面停留片刻 → 黑屏播通关 CG → 播完进结束选择页（退出 / 回主页面）
onAllTasksDone(() => {
  // setTaskDone 是在任务场景内部同步触发本回调的，那一场景此刻仍在运行，
  // 且它自己也排了一个约 1.2 秒后「返回来源页」的定时器。若只 start(HomeScene)
  // 不停掉它，它会继续盖在主页面上、还会把玩家切回来源页，导致根本看不到主页面。
  // 先停掉除 HomeScene 外的所有活动场景（连同它们的定时器一起清理）。
  game.scene.getScenes(true).forEach((scene) => {
    if (scene.scene.key !== "HomeScene") scene.scene.stop();
  });
  game.scene.start("HomeScene");
  // 停留 1.5 秒让玩家看清主页面，再黑屏播结尾 CG；播完定格最后一帧弹窗
  window.setTimeout(() => {
    cutscene.play({
      src: "./video/ending.mp4",
      endDialog: true,
      freezeAt: 10,
      onDone: () => game.scene.start("HomeScene")
    });
  }, 1500);
});

