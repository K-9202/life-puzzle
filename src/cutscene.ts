/**
 * cutscene.ts — 全屏 CG 播放层
 * ============================================================
 * 用一个 DOM 覆盖层播放 public/video 下的 mp4，盖在 Phaser 画布与 HUD 之上。
 * 三段 CG 共用这一套：开场、出门过场、通关，均为有声播放。
 * 播放期间把背景音乐完全静音，只留视频原声；视频结束或点「跳过」都回调 onDone。
 */

import { audio } from "./audio";

export interface CutsceneOptions {
  src: string;
  /** 静音播放（一般不用；仅在无用户手势的自动播放场景才需要） */
  muted?: boolean;
  /** 播放结束 / 跳过后调用 */
  onDone: () => void;
  /** 结尾 CG 专用：播完后定格并弹窗（回到主页面 / 退出游戏） */
  endDialog?: boolean;
  /** 定格的具体时间点（秒），不填则视频播完时定格 */
  freezeAt?: number;
}

class CutscenePlayer {
  private active = false;

  /** 当前是否有 CG 在播放 */
  isPlaying(): boolean {
    return this.active;
  }

  play(opts: CutsceneOptions): void {
    if (this.active) {
      opts.onDone();
      return;
    }
    this.active = true;
    audio.setCinematic(true);

    const overlay = document.createElement("div");
    overlay.className = "cutscene-overlay";

    const video = document.createElement("video");
    video.className = "cutscene-video";
    video.src = opts.src;
    video.muted = !!opts.muted;
    video.volume = 0.9;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute("playsinline", "");
    video.preload = "auto";

    const skip = document.createElement("button");
    skip.className = "cutscene-skip";
    skip.type = "button";
    skip.textContent = "跳过 ›";

    // 定格画布：播放期间持续抓帧，结尾弹窗时显示最后一帧
    // （浏览器在 video ended 后会清成黑屏，直接 pause 定格不到画面）
    const freezeCanvas = document.createElement("canvas");
    freezeCanvas.className = "cutscene-freeze";
    const ctx = freezeCanvas.getContext("2d");
    const captureFrame = () => {
      if (!ctx || video.readyState < 2 || !video.videoWidth) return;
      if (freezeCanvas.width !== video.videoWidth || freezeCanvas.height !== video.videoHeight) {
        freezeCanvas.width = video.videoWidth;
        freezeCanvas.height = video.videoHeight;
      }
      ctx.drawImage(video, 0, 0, freezeCanvas.width, freezeCanvas.height);
    };
    type VideoWithRvfc = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    const v = video as VideoWithRvfc;
    let frameHandle = 0;
    // 到达 freezeAt 时触发定格的实现在下方定义（播放时才回调，届时已赋值）
    let triggerFreeze: () => void = () => {};
    const freezeAtReached = () =>
      opts.freezeAt !== undefined && video.currentTime >= opts.freezeAt;
    if (typeof v.requestVideoFrameCallback === "function") {
      const onFrame = () => {
        captureFrame();
        // 到了指定时间点：画布上已是目标帧，直接定格弹窗（不再等视频播完）
        if (freezeAtReached()) {
          triggerFreeze();
          return;
        }
        frameHandle = v.requestVideoFrameCallback!(onFrame);
      };
      frameHandle = v.requestVideoFrameCallback(onFrame);
    } else {
      const onTimeUpdate = () => {
        captureFrame();
        if (freezeAtReached()) triggerFreeze();
      };
      video.addEventListener("timeupdate", onTimeUpdate);
    }

    // 底部提示：仅在自动播放被拦成静音时淡入，引导玩家轻触恢复声音
    const hint = document.createElement("div");
    hint.className = "cutscene-hint";
    const hintText = document.createElement("span");
    hintText.textContent = "轻触屏幕开启声音";
    hint.appendChild(hintText);

    overlay.appendChild(video);
    overlay.appendChild(freezeCanvas);
    overlay.appendChild(skip);
    overlay.appendChild(hint);
    document.body.appendChild(overlay);

    let finished = false;
    const hideHint = () => {
      hint.classList.remove("is-visible");
    };
    // 若自动播放被浏览器拦成静音，等首次手势再恢复声音
    const restoreSound = () => {
      if (video.muted && !opts.muted) video.muted = false;
      hideHint();
      window.removeEventListener("pointerdown", restoreSound);
      window.removeEventListener("keydown", restoreSound);
    };
    const cleanup = () => {
      this.active = false;
      window.removeEventListener("pointerdown", restoreSound);
      window.removeEventListener("keydown", restoreSound);
      if (frameHandle && typeof v.cancelVideoFrameCallback === "function") {
        v.cancelVideoFrameCallback(frameHandle);
      }
      video.removeEventListener("timeupdate", captureFrame);
      video.pause();
      video.removeAttribute("src");
      video.load();
      overlay.remove();
      audio.setCinematic(false);
      opts.onDone();
    };

    // 结尾 CG：显示抓到的最后一帧，在画面上叠加弹窗，不再跳独立结束页
    const showEndDialog = () => {
      hideHint();
      skip.style.display = "none";
      // 正常播完时 canvas 上已是最后一帧；「跳过」/freezeAt 时视频仍在放，补抓当前帧
      if (!video.ended) captureFrame();
      // 彻底暂停视频（连同原声），只留 canvas 上的定格画面
      video.pause();
      video.style.display = "none";
      freezeCanvas.classList.add("is-frozen");
      audio.setCinematic(false);

      const panel = document.createElement("div");
      panel.className = "cutscene-end-dialog";
      const card = document.createElement("div");
      card.className = "cutscene-end-card";
      const title = document.createElement("div");
      title.className = "cutscene-end-title";
      title.textContent = "所有任务都完成了！";
      const desc = document.createElement("div");
      desc.className = "cutscene-end-desc";
      desc.textContent = "这个家已经被你照顾得很好，接下来就去开启新的生活吧。";
      const actions = document.createElement("div");
      actions.className = "cutscene-end-actions";
      const homeBtn = document.createElement("button");
      homeBtn.className = "cutscene-end-btn";
      homeBtn.type = "button";
      homeBtn.textContent = "回到主页面";
      const exitBtn = document.createElement("button");
      exitBtn.className = "cutscene-end-btn";
      exitBtn.type = "button";
      exitBtn.textContent = "退出游戏";
      const exitHint = document.createElement("div");
      exitHint.className = "cutscene-end-exit-hint";
      exitHint.textContent = "若浏览器没有自动关闭，直接关闭当前标签页即可退出。";

      homeBtn.addEventListener("click", cleanup);
      exitBtn.addEventListener("click", () => {
        exitHint.style.display = "block";
        try {
          window.close();
        } catch {
          /* 浏览器禁止脚本关闭窗口时，保留提示 */
        }
      });

      actions.appendChild(homeBtn);
      actions.appendChild(exitBtn);
      card.appendChild(title);
      card.appendChild(desc);
      card.appendChild(actions);
      card.appendChild(exitHint);
      panel.appendChild(card);
      overlay.appendChild(panel);
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("pointerdown", restoreSound);
      window.removeEventListener("keydown", restoreSound);
      if (opts.endDialog) {
        showEndDialog();
      } else {
        cleanup();
      }
    };

    // 播放到指定时间点就定格：画布已是目标帧，停掉视频后弹窗
    triggerFreeze = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("pointerdown", restoreSound);
      window.removeEventListener("keydown", restoreSound);
      if (frameHandle && typeof v.cancelVideoFrameCallback === "function") {
        v.cancelVideoFrameCallback(frameHandle);
      }
      video.removeEventListener("timeupdate", captureFrame);
      if (opts.endDialog) {
        // showEndDialog 里会 pause 视频；此时 canvas 停在目标帧
        showEndDialog();
      } else {
        cleanup();
      }
    };

    skip.addEventListener("click", finish);
    video.addEventListener("ended", finish);
    // 加载/解码失败时也要放行，避免卡住流程
    video.addEventListener("error", finish);

    // 先尝试有声播放；若被浏览器拦（如开场自动播），退回静音继续播，
    // 并在用户第一次点屏幕/按键时立刻恢复声音。
    video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => {});
      window.addEventListener("pointerdown", restoreSound);
      window.addEventListener("keydown", restoreSound);
      // 被拦成静音时才淡入提示；一直显示到玩家点击屏幕恢复声音
      if (!opts.muted) {
        hint.classList.add("is-visible");
      }
    });
  }
}

export const cutscene = new CutscenePlayer();
