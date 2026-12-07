import Phaser from "phaser";

export class ExploreScene extends Phaser.Scene {

  protected cameraTarget!: Phaser.GameObjects.Rectangle;

  protected cursors!: Phaser.Types.Input.Keyboard.CursorKeys;

  protected wasd!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  };

  protected readonly minZoom = 0.67;
  protected readonly maxZoom = 1.8;

  private zoomTween?: Phaser.Tweens.Tween;

  /** 输入冻结：任务面板 / 弹窗打开时，禁止背景场景响应任何操作 */
  protected inputFrozen = false;

  
protected setupControls(
  worldWidth: number,
  worldHeight: number
) {
  // 世界边界
  this.physics.world.setBounds(
    0,
    0,
    worldWidth,
    worldHeight
  );

  // 镜头移动目标
  this.cameraTarget = this.add.rectangle(
    worldWidth / 2,
    worldHeight / 2,
    8,
    8,
    0xffffff,
    0
  );

  this.physics.add.existing(this.cameraTarget);

  const body = this.cameraTarget.body as Phaser.Physics.Arcade.Body;

  body.setCollideWorldBounds(true);
  body.setAllowGravity(false);
  body.setImmovable(true);

  // 镜头设置
  const camera = this.cameras.main;

  camera.setBounds(
    0,
    0,
    worldWidth,
    worldHeight
  );

  // 根据画布和房间比例自动计算初始缩放
  const fitZoom = Math.min(
    this.scale.width / worldWidth,
    this.scale.height / worldHeight
  );

  camera.setZoom(fitZoom);

  camera.centerOn(
    worldWidth / 2,
    worldHeight / 2
  );

  camera.startFollow(
    this.cameraTarget,
    true,
    0.16,
    0.16
  );

// 键盘控制
if (!this.input.keyboard) {
  console.error("键盘输入系统未初始化");
  return;
}

this.input.keyboard.enabled = true;

this.input.keyboard.addCapture([
  "W", "A", "S", "D",
  "UP", "DOWN", "LEFT", "RIGHT"
]);

this.cursors = this.input.keyboard.createCursorKeys();

this.wasd = {
  up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
  down: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
  left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
  right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D)
};

console.log("键盘控制初始化成功");


  // 鼠标滚轮缩放
  this.input.on(
    "wheel",
    (
      _pointer: Phaser.Input.Pointer,
      _gameObjects: Phaser.GameObjects.GameObject[],
      _deltaX: number,
      deltaY: number,
      _deltaZ: number
    ) => {

      // 模态（任务面板 / 弹窗）打开时，背景不响应滚轮
      if (this.inputFrozen) return;

      const currentZoom = camera.zoom;

      const zoomChange = deltaY < 0 ? 0.1 : -0.1;

      const targetZoom = Phaser.Math.Clamp(
        currentZoom + zoomChange,
        fitZoom,
        1.8
      );

      if (this.zoomTween) {
        this.zoomTween.stop();
      }

      this.zoomTween = this.tweens.add({
        targets: camera,
        zoom: targetZoom,
        duration: 180,
        ease: "Sine.easeOut"
      });
    }
  );
}
  /** 冻结背景输入（任务面板 / 弹窗打开时调用）；同时停掉正在进行的镜头缓动 */
  protected freezeInput(): void {
    this.inputFrozen = true;
    if (this.zoomTween) {
      this.zoomTween.stop();
      this.zoomTween = undefined;
    }
    if (this.cameraTarget?.body) {
      (this.cameraTarget.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    }
  }

  /** 恢复背景输入 */
  protected unfreezeInput(): void {
    this.inputFrozen = false;
  }

  /**
   * 设置指引圈（主圈 + 涟漪）的颜色：wrong=true 红色表示点错，false 暖橙表示正常。
   * 红色会一直保持，直到玩家点对进入下一步由各场景的 showStep 恢复暖橙。
   */
  protected setGuideRingColor(
    ring: Phaser.GameObjects.Arc | undefined,
    ripples: Phaser.GameObjects.Arc[] | undefined,
    wrong: boolean
  ): void {
    if (wrong) {
      ring?.setFillStyle(0xFFE0D8, 0.34).setStrokeStyle(3.5, 0xD9483B, 1);
      ripples?.forEach((r) => r.setFillStyle(0xFFE0D8, 0.12).setStrokeStyle(2.5, 0xD9483B, 0.9));
    } else {
      ring?.setFillStyle(0xffffff, 0.16).setStrokeStyle(3, 0xEFA46A, 0.95);
      ripples?.forEach((r) => r.setFillStyle(0xffffff, 0.1).setStrokeStyle(2.5, 0xEFA46A, 0.9));
    }
  }

  /**
   * 点错反馈的画面部分：点击处涟漪 + 指引圈变红（保持到下一步）。
   * 不再缩放整张过程图（点错会突然放大缩小弹一下，很突兀）。
   * 只动传入的对象，台词由调用方自己配；医院、菜市场等场景不调用就不受影响。
   */
  protected playWrongFeedback(
    ring: Phaser.GameObjects.Arc | undefined,
    pointerX: number,
    pointerY: number,
    ripples?: Phaser.GameObjects.Arc[]
  ): void {
    // 点击处涟漪：淡橙描边扩散后消失，明确「这里点了，但不对」
    const ripple = this.add.circle(pointerX, pointerY, 14);
    ripple.setFillStyle(0xffffff, 0.18);
    ripple.setStrokeStyle(2.5, 0xEFA46A, 0.95);
    ripple.setDepth(20);
    this.tweens.add({
      targets: ripple,
      scale: { from: 0.55, to: 2.1 },
      alpha: { from: 1, to: 0 },
      duration: 460,
      ease: "Sine.easeOut",
      onComplete: () => ripple.destroy()
    });

    // 指引圈变红并保持，不自动恢复；玩家点对了进入下一步时由 showStep 恢复暖橙
    this.setGuideRingColor(ring, ripples, true);
  }

update() {
  if (!this.cameraTarget || !this.wasd || !this.cursors) {
    return;
  }

  // 模态打开时，禁止键盘移动镜头
  if (this.inputFrozen) {
    const freezeBody = this.cameraTarget.body as Phaser.Physics.Arcade.Body;
    freezeBody.setVelocity(0, 0);
    return;
  }

  const body = this.cameraTarget.body as Phaser.Physics.Arcade.Body;

  const speed = 400;

  let vx = 0;
  let vy = 0;

  if (this.cursors.left.isDown || this.wasd.left.isDown) vx -= 1;
  if (this.cursors.right.isDown || this.wasd.right.isDown) vx += 1;
  if (this.cursors.up.isDown || this.wasd.up.isDown) vy -= 1;
  if (this.cursors.down.isDown || this.wasd.down.isDown) vy += 1;

  const length = Math.hypot(vx, vy);

  if (length > 0) {
    vx = (vx / length) * speed;
    vy = (vy / length) * speed;
  }

  body.setVelocity(vx, vy);
}

}