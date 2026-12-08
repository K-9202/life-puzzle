/**
 * processTaskData.ts — 家庭任务过程图流程配置
 * ============================================================
 * 参照「连接 Wi-Fi」的做法：一张张过程图放大铺满，浮动箭头指出该点哪里，
 * 点中目标推进到下一步，点错给提示，左上角返回键回到上一步。
 *
 * 每个 target 坐标都是【原图像素】，场景会按 cover 缩放换算到画布坐标。
 */

import type { SfxName } from "./audio";

/** 清理冰箱时可取放的一件食物 */
export interface FridgeFoodItem {
  id: string;
  label: string;
  /** 右侧工具栏缩略图地址 */
  image: string;
  /** Phaser 纹理键（与 image 对应，预加载时统一生成） */
  key: string;
  /** 冰箱中的初始中心与显示尺寸，均为原图像素 */
  x: number; y: number; w: number; h: number;
}

export interface ProcessStep {
  /** public/images/process/ 下的文件名 */
  file: string;
  /** 原图尺寸，用于 cover 缩放 */
  iw: number;
  ih: number;
  /** 点错时的操作提示（也作为这一屏的语义说明） */
  hint: string;
  /** 点错时的拟真台词：解释「为什么这里不行」；不填则回退用 hint */
  wrong?: string;
  /** 说明弹窗里的文字；不填则沿用 hint */
  text?: string;
  /** 进入该步骤时播放的环境/拟真音效（不填则只有通用 step 音） */
  sfx?: SfxName;
  /** 该点哪里（原图像素） */
  target: { x: number; y: number };
  /** 命中半径（原图像素） */
  radius: number;
  /** 可选的矩形命中区（原图像素）：大物件（如整台冰箱）用矩形比圆形更符合直觉 */
  hitRect?: { x: number; y: number; w: number; h: number };
  /** 需要从右侧工具栏拖入的道具 id；配置后本步只能靠拖拽完成，点击不推进 */
  requireTool?: string;
  /** 需要按顺序拖入多件工具（如先戴绝缘手套、再用螺丝刀） */
  toolSequence?: string[];
  /** 拖入道具后先播放倾倒动效（瓶子倾斜+液体流下）再切到下一步 */
  pourEffect?: boolean;
  /** 手势步骤：swipe=按住来回左右滑动；circle=按住绕目标画圈。配置后单击不推进 */
  gesture?: "swipe" | "circle";
  /** 旋转步骤：按住手柄绕中心从 fromAngle 拧到 toAngle（角度为屏幕度数，0=右、90=下） */
  rotate?: {
    center: { x: number; y: number };
    handle: { x: number; y: number; radius: number };
    fromAngle: number;
    toAngle: number;
    tolerance?: number;
  };
  /** 画面内可拖动的透明物件：拖到 dropRect 后播放清洁效果并消失，全部放好才算完成 */
  dragItems?: {
    key: string;
    /** 初始中心 / 尺寸，均为原图像素 */
    x: number; y: number; w: number; h: number;
    label: string;
  }[];
  /** dragItems 的投放目标区（原图像素），例如冰箱主体 */
  dropRect?: { x: number; y: number; w: number; h: number };
  /** 画面内可拖动的物件 + 倾倒动效（如把小苏打倒进水盆） */
  pourDrag?: {
    key: string;
    /** 初始中心 / 尺寸，均为原图像素 */
    x: number; y: number; w: number; h: number;
    dropRect: { x: number; y: number; w: number; h: number };
    label: string;
  };
  /** 手势步骤跟随手指的精灵（如牙刷跟着左右刷），尺寸为画布像素 */
  gestureSprite?: { key: string; w: number; h: number };
  /**
   * 切菜互动：画面内摆着整块食材和一把刀，按住刀划过食材即切成小块，
   * 三种食材都切完才算完成（生熟分区任务用）。
   */
  cutting?: {
    items: {
      key: string;
      cutKey: string;
      x: number; y: number; w: number; h: number;
      label: string;
    }[];
    knife: { key: string; x: number; y: number; w: number; h: number };
  };
  /**
   * 生熟分区切菜：先把食材拖到对应砧板（生肉→粉板、蔬菜→绿板），
   * 再从右侧工具栏拖对应的刀到砧板上切（生食刀/熟食刀）。
   */
  sortCutting?: {
    items: {
      key: string; cutKey: string; label: string;
      /** 木砧板上的初始中心与尺寸（原图像素） */
      x: number; y: number; w: number; h: number;
      /** 目标砧板：raw=粉色板(生食)，cooked=绿色板(熟食) */
      board: "raw" | "cooked";
      /** 放到砧板上的中心位置（原图像素） */
      boardX: number; boardY: number;
    }[];
    knives: {
      id: string; label: string; key: string; image: string;
      /** 这把刀负责哪个砧板 */
      board: "raw" | "cooked";
    }[];
    /** 砧板命中区（原图像素） */
    boards: {
      raw: { x: number; y: number; w: number; h: number };
      cooked: { x: number; y: number; w: number; h: number };
    };
  };
  /** 把冰箱里的食物逐件拖到右侧工具栏（腾空冰箱再清洁） */
  fridgeUnload?: { items: FridgeFoodItem[] };
  /** 清洁完成后把工具栏里的食物逐件拖回冰箱 */
  fridgeLoad?: {
    items: FridgeFoodItem[];
    /** 冰箱投放区（原图像素） */
    dropRect: { x: number; y: number; w: number; h: number };
  };
}

export interface ProcessTask {
  name: string;
  steps: ProcessStep[];
  /** true=整段流程不显示呼吸圈（如排查煤气泄漏：靠闻和看判断，不需要圈） */
  noRing?: boolean;
  /** 说明弹窗相对左上角(70,68)的偏移，用于避开画面主体 */
  cardOffset?: { x: number; y: number };
  /** 从首次需要该工具的步骤起常驻工具栏（如疏通器从插入那一步起一直在） */
  persistentTools?: string[];
  /**
   * 玩法演示：指定步骤弹一次教学对话（键为 0 基步骤号）。
   * 用「可选演示」引导新手，不写这里就完全没有教学打扰。
   */
  tutorial?: {
    steps: Record<number, {
      /** 教学台词 */
      text: string;
      /** 关闭按钮文字 */
      button: string;
      /** true=点按钮后结束演示直接回来源页（回主页面），不再继续任务 */
      end?: boolean;
    }>;
  };
}

/**
 * 带外景（窗户）的步骤图：这些图有黄昏 / 夜晚版本，会跟随主页面时间切换窗外天色。
 * 文件名对应 public/images/process/ 下的 <文件名去扩展名>-dusk.png / -night.png。
 * 画面主体与热区坐标保持和白天图一致，切换时只换窗外天色。
 */
export const TIME_AWARE_STEP_FILES = new Set<string>([
  // 更换热水器电池
  "heater-1.png",
  // 排查煤气泄漏（开柜门查阀门 / 开窗通风）
  "gas-1.png", "gas-4.png", "gas-5.png",
  // 生熟分区收纳（厨房外景）
  "rawcooked-2.png", "rawcooked-3.png", "rawcooked-4.png", "rawcooked-5.png",
  "rawcooked-6.png", "rawcooked-7.png", "rawcooked-8.png", "rawcooked-9.png",
  "rawcooked-cut.png",
  // 清理变质食物
  "spoiled-1.png", "spoiled-2.png", "spoiled-3.png", "spoiled-4-clean.png", "spoiled-4-loaded.png",
  // 处理意外烫伤
  "burn-1.png", "burn-2.png", "burn-3.png", "burn-4.png", "burn-5.png",
  // 扑灭做饭火情
  "fire-1.png", "fire-2.png", "fire-5.png", "fire-6.png"
]);

/**
 * 右侧工具栏道具目录：requireTool 用 id 引用这里，决定道具的图标、标签与拖错提示。
 * 医院等其它场景不走这张表，行为不受影响。
 */
export const TOOL_ITEMS: Record<string, {
  label: string;
  image: string;
  missText: string;
  successText: string;
}> = {
  battery: {
    label: "新电池",
    image: "./images/tools/battery.png",
    missText: "要把电池拖进空槽里。",
    successText: "电池装进去了。"
  },
  "drain-cleaner": {
    label: "管道疏通剂",
    image: "./images/tools/drain-cleaner.jpg",
    missText: "要把疏通剂倒进地漏口。",
    successText: "疏通剂倒进去了。"
  },
  "drain-snake": {
    label: "管道疏通器",
    image: "./images/tools/drain-snake.png",
    missText: "要把疏通器伸进管道口。",
    successText: "疏通器伸进去了。"
  },
  ladder: {
    label: "梯子",
    image: "./images/tools/ladder.png",
    missText: "要把梯子架到灯下面。",
    successText: "梯子架好了。"
  },
  screwdriver: {
    label: "螺丝刀",
    image: "./images/tools/screwdriver.png",
    missText: "要用螺丝刀拧开。",
    successText: "拧开了。"
  },
  gloves: {
    label: "绝缘手套",
    image: "./images/tools/gloves.png",
    missText: "要先戴好绝缘手套。",
    successText: "手套戴好了。"
  },
  knife: {
    label: "菜刀",
    image: "./images/process/cut-knife.png",
    missText: "要按住菜刀划过食材。",
    successText: "切好了。"
  }
};

/**
 * 冰箱食物素材位置（保留备用）：原本用于「取出/放回食物」两步，
 * 2026-12-03 按用户要求删除这两步后已不再启用，仅留数据备查。
 * x/y 是【中心点】、w/h 是显示尺寸，均为 1534×866 原图像素，由图像差分测得。
 */
export const FRIDGE_FOODS: FridgeFoodItem[] = [
  { id: "jam", label: "果酱", image: "./images/process/fridge-jam.png", key: "fridge-jam", x: 68, y: 234, w: 120, h: 252 },
  { id: "drink", label: "饮料", image: "./images/process/fridge-drink.png", key: "fridge-drink", x: 75, y: 450, w: 117, h: 220 },
  { id: "milk-bottle", label: "牛奶", image: "./images/process/fridge-milk-bottle.png", key: "fridge-milk-bottle", x: 60, y: 654, w: 105, h: 228 },
  { id: "salad", label: "蔬菜盒", image: "./images/process/fridge-salad.png", key: "fridge-salad", x: 430, y: 340, w: 190, h: 105 },
  { id: "honey", label: "蜂蜜", image: "./images/process/fridge-honey.png", key: "fridge-honey", x: 670, y: 330, w: 105, h: 180 },
  { id: "milk-carton", label: "牛奶盒", image: "./images/process/fridge-milk-carton.png", key: "fridge-milk-carton", x: 830, y: 330, w: 105, h: 165 },
  { id: "grapes", label: "葡萄", image: "./images/process/fridge-grapes.png", key: "fridge-grapes", x: 700, y: 570, w: 175, h: 109 },
  { id: "eggs", label: "鸡蛋", image: "./images/process/fridge-eggs.png", key: "fridge-eggs", x: 900, y: 580, w: 153, h: 105 },
  { id: "meat", label: "生肉", image: "./images/process/fridge-meat.png", key: "fridge-meat", x: 450, y: 700, w: 235, h: 118 }
];

/** 任务索引 → 流程配置（索引对应 taskState.ts 的 TASKS） */
export const PROCESS_TASKS: Record<number, ProcessTask> = {
  // 1 更换热水器电池
  1: {
    name: "更换热水器电池",
    steps: [
      { file: "heater-1.png", iw: 1672, ih: 941,
        text: "热水器打不着火，多半是电池没电了。先找到机身上的电池盒。",
        wrong: "点火这里没反应，热水器是靠电池打火，得先找电池盒。", hint: "点热水器右下角的白色小电池盒。", target: { x: 1080, y: 625 }, radius: 130 },
      { file: "heater-2.png", iw: 2364, ih: 1773,
        text: "找到电池盒了，先把盒盖掀开。",
        wrong: "盒盖还关着，里面的电池根本碰不到。", hint: "点打开的白色电池盒盖。", target: { x: 1250, y: 600 }, radius: 340 },
      { file: "heater-3.png", iw: 1448, ih: 1086,
        text: "盒里是两节旧电池，红圈标的是负极那一节。",
        wrong: "红圈那节就是没电的旧电池，先把它取出来。", hint: "点带红圈的旧电池，把它取出来。", target: { x: 700, y: 420 }, radius: 240 },
      { file: "heater-4.png", iw: 1671, ih: 941,
        text: "旧电池取出来了，看清两个空电池槽的位置。",
        wrong: "槽还空着，得把新电池按正负极装进去。", hint: "点空出来的电池槽。", target: { x: 900, y: 380 }, radius: 250 },
      { file: "heater-5.png", iw: 1448, ih: 1086,
        text: "电池盒盖上画着正负极标记，带弹簧的这端是负极。",
        wrong: "带弹簧的那端是负极，装反了可是接触不良。", hint: "点盒盖上的弹簧标记。", target: { x: 600, y: 600 }, radius: 210 },
      { file: "heater-4.png", iw: 1671, ih: 941,
        text: "两个空槽就在眼前。把右侧工具栏的新电池拖进去，注意正负极方向。",
        wrong: "正负极反了装不进去，弹簧那头要对准电池负极。", hint: "把右边的电池拖进空电池槽。",
        target: { x: 880, y: 360 }, radius: 260,
        hitRect: { x: 620, y: 190, w: 560, h: 360 },
        requireTool: "battery" },
      { file: "heater-7.png", iw: 1671, ih: 941,
        text: "新电池按正负极装好了，盖上盒盖就大功告成。",
        wrong: "电池还没装稳妥，先确认两节都卡进槽里。", hint: "点装好的电池确认。", target: { x: 900, y: 400 }, radius: 270 }
    ],
    // 可选玩法演示：第 1 步教呼吸圈点击，第 6 步教工具栏拖拽，电池放进去后（第 7 步）才结束
    tutorial: {
      steps: {
        0: {
          text: "看这个暖橙色光圈——跟着它点就行，点错我会告诉你哪里不对。",
          button: "知道了"
        },
        5: {
          text: "这一回要用右边工具栏的「新电池」，按住它拖进空槽里——这就是道具的用法。",
          button: "知道了"
        },
        6: {
          text: "电池装好了！演示到这里就结束啦，回去试试别的任务吧～",
          button: "回主页面",
          end: true
        }
      }
    }
  },

  // 2 排查煤气泄漏
  2: {
    name: "排查煤气泄漏",
    noRing: true,
    steps: [
      { file: "gas-1.png", iw: 1672, ih: 941, sfx: "gas",
        text: "灶台下面的柜门已经打开，露出煤气管道。先点一下橙色的阀门手柄，检查有没有漏气。",
        wrong: "要点柜子里煤气管道上那个橙色的阀门手柄。", hint: "点管道上橙色的阀门手柄。",
        target: { x: 890, y: 640 }, radius: 190 },
      { file: "gas-2.png", iw: 1672, ih: 941,
        text: "手柄现在横着，是开着的状态。按住橙色手柄，绕阀门往下拧成竖直。",
        wrong: "手柄横着就是开着，要把它转成竖直才关得紧。", hint: "按住手柄往下拧。", target: { x: 920, y: 540 }, radius: 150,
        rotate: { center: { x: 795, y: 530 }, handle: { x: 910, y: 530, radius: 110 }, fromAngle: 0, toAngle: 90, tolerance: 20 } },
      { file: "gas-3.png", iw: 1671, ih: 941, wrong: "手柄还没转到位，竖直朝下才算关掉。", hint: "把手柄转成竖直朝下（关闭），点一下确认关紧。", target: { x: 810, y: 590 }, radius: 150 },
      { file: "gas-4.png", iw: 1671, ih: 941, wrong: "光关阀门不够，屋里还有味道，得开窗散味。", hint: "接着开窗通风，点中间的窗户。", target: { x: 1000, y: 400 }, radius: 340 },
      { file: "gas-5.png", iw: 1671, ih: 941, wrong: "窗扇还没推开，得让风真正灌进来。", hint: "窗户打开散味，点开着的窗扇。", target: { x: 1000, y: 400 }, radius: 360 },
      { file: "gas-6.png", iw: 1672, ih: 941, wrong: "煤气味这么重，开电器会打火，得先出去。", hint: "闻到煤气不要开关电器，先离开房间，点房门出去。", target: { x: 260, y: 430 }, radius: 340 },
      { file: "gas-7.png", iw: 1920, ih: 1080,
        text: "到室外安全的地方，拨燃气抢修电话求救。点绿色通话键完成报修。",
        wrong: "在屋里打电话也有危险，到室外再报修。", hint: "点绿色通话键拨号。", target: { x: 965, y: 957 }, radius: 110 }
    ]
  },

  // 3 生熟分区收纳
  3: {
    name: "生熟分区收纳",
    // 立起的砧板在左上，说明卡改放右上，避免挡住画面主体
    cardOffset: { x: 520, y: 0 },
    steps: [
      { file: "rawcooked-2.png", iw: 1672, ih: 941,
        text: "生肉和生菜都放在同一块砧板上，容易串味。先把它们分开。",
        wrong: "砧板上的生肉生菜还混在一起，得分开。", hint: "生肉和生菜都放在砧板上，点这块砧板。", target: { x: 750, y: 400 }, radius: 270 },
      { file: "rawcooked-3.png", iw: 1672, ih: 941,
        text: "生食和熟食要用不同的砧板。先从柜子里拿出两块干净的砧板。",
        wrong: "砧板还收在柜子里没拿出来，生熟没法分开处理。", hint: "点柜子里那两块砧板，把它们取出来。",
        target: { x: 850, y: 790 }, radius: 250 },
      { file: "rawcooked-4.png", iw: 1671, ih: 941, wrong: "粉色砧板是切生食的，别拿切熟食的绿色砧板。", hint: "准备两块砧板，粉色的切生食。点粉色砧板。", target: { x: 1300, y: 545 }, radius: 190 },
      { file: "rawcooked-5.png", iw: 1672, ih: 941, wrong: "绿色砧板是切熟食用的，别拿切过生肉的粉色砧板。", hint: "生熟砧板要分开：粉色砧板切生食，绿色砧板切熟食。点绿色砧板。", target: { x: 990, y: 545 }, radius: 200 },
      // 生熟分区切菜：先把食材拖到对应砧板（生肉→粉板、蔬菜→绿板），再从工具栏拖对应的刀切
      { file: "rawcooked-cut.png", iw: 1672, ih: 941,
        text: "生熟分开处理：先把生肉拖到粉色砧板，蔬菜拖到绿色砧板；再用生食刀切生肉、熟食刀切蔬菜。",
        wrong: "食材和砧板、刀具要对应：生肉用粉板+生食刀，蔬菜用绿板+熟食刀。",
        hint: "生肉拖到粉板、蔬菜拖到绿板，再用对应的刀切。",
        target: { x: 430, y: 500 }, radius: 420,
        sortCutting: {
          items: [
            { key: "cut-lettuce", cutKey: "cut-lettuce-done", x: 300, y: 420, w: 240, h: 200,
              label: "生菜", board: "cooked", boardX: 920, boardY: 470 },
            { key: "cut-tomato", cutKey: "cut-tomato-done", x: 600, y: 400, w: 200, h: 120,
              label: "番茄", board: "cooked", boardX: 1060, boardY: 560 },
            { key: "cut-meat", cutKey: "cut-meat-done", x: 440, y: 590, w: 250, h: 200,
              label: "生肉", board: "raw", boardX: 1310, boardY: 510 }
          ],
          knives: [
            { id: "knife-raw", label: "生食刀", key: "cut-knife", image: "./images/tools/cut-knife.png", board: "raw" },
            { id: "knife-cooked", label: "熟食刀", key: "cut-knife-green", image: "./images/tools/knife-green.png", board: "cooked" }
          ],
          boards: {
            raw:   { x: 1140, y: 320, w: 340, h: 390 },
            cooked:{ x: 800,  y: 320, w: 320, h: 390 }
          }
        } },
      { file: "rawcooked-6.png", iw: 1672, ih: 941,
        text: "切好的生肉单独装盘。点粉板上的生肉，把它放到旁边空着的粉边盘子里。",
        wrong: "要单独装盘：点粉板上的生肉，放到空的粉边盘子里，别跟熟食混在一起。",
        hint: "点粉板上的生肉，装进旁边空着的粉边盘子。",
        target: { x: 1280, y: 470 }, radius: 240 },
      { file: "rawcooked-7.png", iw: 1671, ih: 941, wrong: "两份还摞在一起，得分盘摆开。", hint: "生食和熟食分盘摆放，点装好的盘子。", target: { x: 400, y: 500 }, radius: 270 },
      { file: "rawcooked-8.png", iw: 1672, ih: 941, wrong: "砧板沾了生肉汁，直接收起来会发霉。", hint: "用完的砧板要洗干净，点水龙头下冲洗的砧板。", target: { x: 1100, y: 500 }, radius: 250 },
      { file: "rawcooked-9.png", iw: 1670, ih: 941, wrong: "砧板还平放着，容易积水发霉，得立起来晾。", hint: "把砧板立起来收纳晾干，分区完成！点收纳好的砧板。", target: { x: 700, y: 500 }, radius: 270 }
    ]
  },

  // 4 清理变质食物
  4: {
    name: "清理变质食物",
    // 说明卡从左上挪到右上空白台面：左上会压住门架果酱/蔬菜盒/蜂蜜，
    // 右上台面无食物，且不与右侧暂存栏（x≈990+）重叠
    cardOffset: { x: 560, y: 0 },
    steps: [
      { file: "spoiled-1.png", iw: 1670, ih: 941, wrong: "番茄都发霉了，这块不能吃，得挑出来。", hint: "打开冰箱检查食物，点盘子里发霉的番茄。", target: { x: 850, y: 520 }, radius: 270 },
      { file: "spoiled-2.png", iw: 1670, ih: 941,
        text: "先把它装进密封盒，别让霉菌污染别的食物。",
        wrong: "这盒番茄刚从冰箱拿出来就发霉了，要先密封起来再处理。", hint: "点台面上装变质番茄的密封盒。",
        target: { x: 1420, y: 560 }, radius: 230 },
      { file: "spoiled-3.png", iw: 1670, ih: 942, wrong: "变质食物直接丢会招虫，先密封好再扔。", hint: "把变质食物密封好丢进垃圾桶，点垃圾桶。", target: { x: 750, y: 600 }, radius: 310 },
      {
        file: "spoiled-4-clean.png", iw: 1534, ih: 866,
        text: "最后把冰箱擦干净：把旁边的喷壶和抹布拖到冰箱上。",
        wrong: "擦干净才不会留下细菌，要把抹布和喷壶拖到冰箱上。",
        hint: "把喷壶和抹布分别拖到冰箱上。",
        target: { x: 1400, y: 650 }, radius: 200,
        // 喷洒/擦拭集中在冰箱内部，范围收窄避免水雾铺满整台冰箱
        dropRect: { x: 170, y: 120, w: 590, h: 660 },
        dragItems: [
          { key: "spoiled-spray", x: 1391, y: 585, w: 124, h: 280, label: "喷壶" },
          { key: "spoiled-rag", x: 1240, y: 669, w: 218, h: 112, label: "抹布" }
        ]
      }
    ]
  },

  // 5 疏通下水道
  5: {
    name: "疏通下水道",
    steps: [
      { file: "drain-2.png", iw: 1671, ih: 941, wrong: "格栅盖还盖着，下面的堵塞根本看不见。", hint: "点地漏上的格栅盖。", target: { x: 820, y: 450 }, radius: 210 },
      { file: "drain-3.png", iw: 1671, ih: 941, wrong: "盖子还扣在上面，先揭开才能掏。", hint: "把盖子揭开，点打开的地漏盖。", target: { x: 820, y: 450 }, radius: 210 },
      { file: "drain-4.png", iw: 1671, ih: 941, wrong: "地漏盖已经取下了，先看看下面的管道口。", hint: "点打开的地漏口看看里面。", target: { x: 820, y: 480 }, radius: 260 },
      { file: "drain-5.png", iw: 1670, ih: 941, wrong: "滤网上全是头发，不清理掉水还是下不去。", hint: "滤网上缠了很多头发，点滤网清理。", target: { x: 700, y: 500 }, radius: 210 },
      { file: "drain-6.png", iw: 1671, ih: 941, wrong: "脏东西还堵在口子上，光清滤网不够。", hint: "清理干净后把滤网放到一边，点地漏口。", target: { x: 820, y: 450 }, radius: 210 },
      { file: "drain-6.png", iw: 1671, ih: 941,
        text: "头发清掉了，管壁的油垢还得靠疏通剂。把右侧工具栏的疏通剂拖到地漏口倒进去。",
        wrong: "头发掏掉了，管壁的油垢还得靠疏通剂。", hint: "把疏通剂拖到地漏口倒进去。", target: { x: 820, y: 480 }, radius: 210, requireTool: "drain-cleaner", pourEffect: true },
      { file: "drain-8.png", iw: 1671, ih: 941, sfx: "water", wrong: "疏通剂要流下去才起作用，光倒在上面没用。", hint: "让疏通剂流进去，点地漏口。", target: { x: 820, y: 480 }, radius: 210 },
      { file: "drain-9.png", iw: 1670, ih: 942,
        text: "头发和油垢清掉了，管壁上还有残留堵塞。按住地漏里的疏通器画圈搅动，把堵塞搅开。",
        wrong: "还有残留堵着，按住疏通器画圈搅动。", hint: "按住疏通器画圈搅动，把堵塞搅开。", target: { x: 880, y: 460 }, radius: 300, gesture: "circle" },
      { file: "drain-10.png", iw: 1670, ih: 942,
        text: "脏东西被搅松挂在钩上了，把堵塞抽出来，管道就通了。",
        wrong: "脏东西还堵着，点搅过的地方把堵塞带出来。", hint: "点地漏口，把搅松的堵塞抽出来。", target: { x: 880, y: 470 }, radius: 300 },
      { file: "drain-11.png", iw: 1670, ih: 942, wrong: "滤网还没放回去，脏东西又会掉进去。", hint: "把滤网放回，点滤网。", target: { x: 530, y: 590 }, radius: 230 },
      { file: "drain-12.png", iw: 1672, ih: 941, wrong: "格栅盖没盖回去会有异味，最后这一步别漏。", hint: "盖回格栅，下水通畅啦！点地漏完成。", target: { x: 820, y: 450 }, radius: 210 }
    ]
  },

  // 6 更换损坏灯泡
  6: {
    name: "更换损坏灯泡",
    steps: [
      { file: "bulb-1.png", iw: 1672, ih: 941, wrong: "灯不亮先别急着换，得进卧室检查。", hint: "卧室的灯不亮了，先进卧室看看。", target: { x: 850, y: 400 }, radius: 380 },
      { file: "bulb-2.png", iw: 1672, ih: 941, wrong: "天花板那盏才是坏的，得抬头看吸顶灯。", hint: "天花板上的吸顶灯坏了，点这盏灯。", target: { x: 800, y: 180 }, radius: 240 },
      { file: "bulb-3.png", iw: 1671, ih: 941, wrong: "带电换灯会触电，先去拉电闸断电。", hint: "换灯前先断电，点墙上的电闸箱。", target: { x: 820, y: 450 }, radius: 300 },
      { file: "bulb-4.png", iw: 1672, ih: 941, wrong: "总闸还合着，没断电不能上手。", hint: "把总闸拉下来断电，点断开的电闸。", target: { x: 700, y: 380 }, radius: 270 },
      { file: "bulb-5-no-ladder.png", iw: 1920, ih: 1080,
        text: "天花板够不着，站在地上够危险。把右侧工具栏的梯子拖到灯下面架好。",
        wrong: "天花板够不着，得搬梯子，站不稳更危险。", hint: "把梯子拖到灯下面架好。", target: { x: 960, y: 300 }, radius: 300, requireTool: "ladder" },
      { file: "bulb-5.png", iw: 1671, ih: 941,
        text: "梯子架稳了，站上去才够得着灯罩。",
        wrong: "梯子还没架稳，先确认梯子架好。", hint: "点架好的梯子确认。", target: { x: 820, y: 620 }, radius: 380 },
      { file: "bulb-6.png", iw: 1448, ih: 1086,
        text: "灯罩用螺丝固定着。先戴绝缘手套，再用螺丝刀拧开螺丝，别直接上手。",
        wrong: "灯罩还用螺丝固定着，得先戴手套再用螺丝刀拧开。", hint: "先拖绝缘手套，再拖螺丝刀到灯罩上。", target: { x: 724, y: 500 }, radius: 420, toolSequence: ["gloves", "screwdriver"] },
      { file: "bulb-7.png", iw: 1448, ih: 1086,
        text: "带电的灯芯不能徒手拧，先戴绝缘手套。把手套拖到灯芯上。",
        wrong: "徒手拧灯芯不安全，要先戴绝缘手套。", hint: "把绝缘手套拖到灯芯上。", target: { x: 500, y: 480 }, radius: 320, requireTool: "gloves" },
      { file: "bulb-8.png", iw: 1671, ih: 941, wrong: "新灯芯还没装上去，灯当然还是黑的。", hint: "换上同规格的新灯芯，点新灯芯。", target: { x: 950, y: 400 }, radius: 320 },
      { file: "bulb-9.png", iw: 1672, ih: 941, wrong: "电闸还断着、灯罩也没装回，灯亮不起来。", hint: "装回灯罩、合上电闸，灯亮了！点这盏灯完成。", target: { x: 750, y: 350 }, radius: 320 }
    ]
  },

  // 7 处理意外烫伤
  7: {
    name: "处理意外烫伤",
    steps: [
      { file: "burn-1.png", iw: 1672, ih: 941, sfx: "smoke", wrong: "蒸汽烫手，别直接碰锅，先关火。", hint: "锅在灶上，小心别被蒸汽烫到，点灶台。", target: { x: 1000, y: 550 }, radius: 280 },
      { file: "burn-2.png", iw: 1672, ih: 941, wrong: "热源还没断，不关火会被继续烫。", hint: "先关火远离热源，点关火的手。", target: { x: 800, y: 560 }, radius: 320,
        hitRect: { x: 250, y: 380, w: 800, h: 340 } },
      { file: "burn-3.png", iw: 1672, ih: 941, sfx: "water", wrong: "烫伤得用流动的冷水冲够时间，不是随便沾一下。", hint: "烫伤处立刻用流动冷水冲 15 分钟，点水龙头下的手。", target: { x: 850, y: 550 }, radius: 320 },
      { file: "burn-4.png", iw: 1672, ih: 941, wrong: "烫伤处不能乱涂东西，先轻轻擦干再上药。", hint: "轻轻擦干后涂上烫伤药、包扎好，点包着纱布的手。", target: { x: 1100, y: 650 }, radius: 320 },
      { file: "burn-5.png", iw: 1672, ih: 941,
        text: "别涂牙膏酱油！起了水疱别自己挑，情况严重的话要就医。",
        wrong: "牙膏酱油会感染，起了水疱别自己挑，情况严重的话要就医。", hint: "点包着纱布的手确认处理完成。", target: { x: 850, y: 540 }, radius: 320 }
    ]
  },

  // 8 检修浴室花洒
  8: {
    name: "检修浴室花洒",
    steps: [
      // 呼吸圈坐标按各过程图原图像素实测（cover 缩放换算见 ProcessTaskScene）
      { file: "shower-1.png", iw: 1671, ih: 941, wrong: "光看外表查不出毛病，得把花洒头拆下来检查。", hint: "花洒出水越来越少，点杆上的小花洒看看。", target: { x: 800, y: 255 }, radius: 150 },
      { file: "shower-2.png", iw: 2046, ih: 1152, wrong: "水垢堵在出水孔里，光冲外面没用。", hint: "出水孔被水垢堵住了，点杆上的小花洒头。", target: { x: 1000, y: 300 }, radius: 190 },
      { file: "shower-3.png", iw: 1672, ih: 941, wrong: "不关水阀就拆管子，会喷一屋子水。", hint: "检修前先关水阀，点墙上的水阀开关。", target: { x: 615, y: 550 }, radius: 200 },
      { file: "shower-4.png", iw: 1672, ih: 941, wrong: "软管还拧在墙上，接口得先拧开。", hint: "把花洒软管拧下来，点软管接口。", target: { x: 760, y: 470 }, radius: 180 },
      { file: "shower-basin-only.png", iw: 1671, ih: 941,
        text: "光用水冲不掉水垢，得先准备一盆温水加小苏打。把左边的小苏打盒拖到水盆上倒进去。",
        wrong: "光用水冲不掉水垢，得用小苏打泡。", hint: "把小苏打盒拖到水盆上倒进去。",
        target: { x: 1120, y: 500 }, radius: 320,
        pourDrag: {
          key: "shower-soda", x: 360, y: 420, w: 420, h: 440,
          // 投放区只对准图二：画面右上角、水盆右上边缘上方（原图约 x1300~1671 / y20~440）。
          // 图一「盒子竖直立在水盆中央」不再判定成功。
          dropRect: { x: 1300, y: 20, w: 371, h: 420 }, label: "小苏打"
        } },
      { file: "shower-head-in-basin.png", iw: 1920, ih: 1080,
        text: "小苏打水配好了，把花洒头泡进溶液里，水垢才会慢慢软化。点泡在水里的花洒头。",
        wrong: "花洒头没泡进溶液里，水垢软不下来。", hint: "点泡着的花洒头。", target: { x: 1100, y: 480 }, radius: 340 },
      { file: "shower-head-in-basin.png", iw: 1920, ih: 1080,
        text: "水垢泡软了，按住牙刷在出水孔上来回刷几下。",
        wrong: "泡软了还得刷，不然孔还是堵的。", hint: "按住牙刷左右来回刷。", target: { x: 1100, y: 450 }, radius: 300,
        gesture: "swipe", gestureSprite: { key: "shower-brush", w: 460, h: 184 } },
      { file: "shower-8.png", iw: 1672, ih: 941, sfx: "water", wrong: "刷完要冲干净，残留水垢又会堵回去。", hint: "用清水冲干净花洒头，点冲洗的水流。", target: { x: 920, y: 130 }, radius: 220 },
      { file: "shower-9.png", iw: 1672, ih: 941, wrong: "还没装回去开水试，出没出水得验证一下。", hint: "装回去开水试试，出水恢复啦！点花洒完成。", target: { x: 830, y: 280 }, radius: 200 }
    ]
  },

  // 13 花洒内部管破裂漏水（与「出水变少」是两回事，从花洒弹窗第二选项进入）
  13: {
    name: "检修花洒漏水",
    steps: [
      { file: "leak-1.png", iw: 1671, ih: 941,
        text: "花洒软管接口在往外渗水，得拆开检查。点渗水的软管看看。",
        wrong: "光看外表找不到漏点，得顺着软管找渗水的地方。", hint: "点渗水的花洒软管。", target: { x: 830, y: 700 }, radius: 320 },
      { file: "leak-2.png", iw: 1671, ih: 941,
        text: "检修前先断水，不然一拆就喷一屋子水。点墙上的水阀把手关掉。",
        wrong: "水阀还开着，现在拆会喷水。", hint: "点水阀把手关掉。", target: { x: 700, y: 545 }, radius: 220 },
      { file: "leak-3.png", iw: 1672, ih: 941,
        text: "水阀已经关好，可以把花洒头拧下来了。点花洒头和软管的接口。",
        wrong: "水阀关好了，接着要拆花洒头。", hint: "点花洒头与软管的接口。", target: { x: 860, y: 320 }, radius: 280 },
      { file: "leak-4.png", iw: 1672, ih: 941,
        text: "接口拧开了，里面有一圈黑色密封垫圈。点垫圈把它取下来。",
        wrong: "得先把旧垫圈取下来才能看到里面。", hint: "点黑色密封垫圈。", target: { x: 920, y: 605 }, radius: 200 },
      { file: "leak-5.png", iw: 1672, ih: 941,
        text: "垫圈取下来了，再看软管口里面——点露出来的黑色内管。",
        wrong: "垫圈后面才是关键，点露出的内管。", hint: "点黑色内管。", target: { x: 830, y: 275 }, radius: 220 },
      { file: "leak-6.png", iw: 2047, ih: 1152,
        text: "内管接口处还有一圈白色垫圈，也取下来，点这圈白色垫圈。",
        wrong: "白色垫圈还卡在接口上，得一起取下。", hint: "点白色垫圈。", target: { x: 1010, y: 610 }, radius: 200 },
      { file: "leak-7.png", iw: 1672, ih: 941,
        text: "找到漏点了：内管裂了一道口子，水就是从这里渗出来的。点裂口确认。",
        wrong: "裂口就在这段黑色内管上，点它。", hint: "点内管上的裂口。", target: { x: 760, y: 465 }, radius: 200 },
      { file: "leak-8.jpg", iw: 1672, ih: 941,
        text: "接头螺母、金色垫圈、白色垫圈都拆开了。点金色垫圈收好备用。",
        wrong: "先把金色垫圈取下来放好。", hint: "点金色垫圈。", target: { x: 1190, y: 475 }, radius: 170 },
      { file: "leak-9.jpg", iw: 1672, ih: 941,
        text: "这段内管已经剪断，把裂口那段去掉。点剪断的内管确认。",
        wrong: "裂口那段要剪掉，点断开的内管。", hint: "点剪断的内管。", target: { x: 940, y: 480 }, radius: 220 },
      { file: "leak-10.jpg", iw: 1672, ih: 941,
        text: "内管换新接好了，把螺母拧回去固定。点银色螺母。",
        wrong: "螺母还没拧回去，接头会松。", hint: "点银色螺母拧紧。", target: { x: 920, y: 480 }, radius: 200 },
      { file: "leak-11.png", iw: 1672, ih: 941,
        text: "接头装好了，把花洒头拧回软管。点接口装回去。",
        wrong: "花洒头还没装回去，点接口。", hint: "点接口把花洒头装回。", target: { x: 880, y: 585 }, radius: 220 },
      { file: "leak-12.png", iw: 1672, ih: 941, sfx: "water",
        text: "都装回去了，打开水阀试试还漏不漏。点墙上的水阀把手。",
        wrong: "要开水验证一下修没修好，点水阀。", hint: "点水阀把手开水。", target: { x: 1070, y: 800 }, radius: 260 },
      { file: "leak-13.png", iw: 1672, ih: 941,
        text: "水阀开了，花洒正常出水、接口也不渗水了，修好啦！点花洒完成。",
        wrong: "出水正常、不漏水了，点花洒完成。", hint: "点花洒完成。", target: { x: 830, y: 300 }, radius: 300 }
    ]
  },

  // 9 扑灭做饭火情
  9: {
    name: "扑灭做饭火情",
    steps: [
      { file: "fire-1.png", iw: 1672, ih: 941, sfx: "smoke", wrong: "锅冒烟了，得先看清是什么情况。", hint: "厨房灶台上锅子冒烟了，点灶台查看。", target: { x: 1440, y: 450 }, radius: 300 },
      { file: "fire-2.png", iw: 1672, ih: 941, sfx: "fire", wrong: "油锅起火千万不能泼水，会炸得更厉害！", hint: "油锅起火了！千万别用水浇，点起火的锅。", target: { x: 1300, y: 500 }, radius: 320 },
      { file: "fire-3.png", iw: 1671, ih: 941, wrong: "先关旋钮切断火源，不然盖了锅盖还会复燃。", hint: "先关掉燃气灶旋钮切断火源，点旋钮。", target: { x: 900, y: 620 }, radius: 240 },
      { file: "fire-4.png", iw: 1670, ih: 941, wrong: "火源断了，接着要隔绝空气才灭得掉。", hint: "火源已切断，点灶台继续。", target: { x: 900, y: 620 }, radius: 240 },
      { file: "fire-5.png", iw: 2047, ih: 1152, wrong: "锅盖要从侧面滑过去盖住，直接扣上去会掀翻油。", hint: "拿起锅盖从侧面盖住油锅隔绝空气，点锅盖。", target: { x: 1560, y: 330 }, radius: 380 },
      { file: "fire-6.png", iw: 1670, ih: 942, wrong: "火刚灭锅还烫，别马上掀盖，等它冷却。", hint: "锅盖盖好、火灭了，等锅冷却。点盖好的锅完成！", target: { x: 1050, y: 550 }, radius: 340 }
    ]
  }
};
