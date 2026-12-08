/**
 * audio.ts — 背景音乐 + Web Audio API 程序化合成交互音效/环境音。
 * 背景音乐播放 public/audio/bgm.mp3；菜市场/医院环境音播放各自的 mp3，
 * 经 ambientGain 接入统一音量链路；其他环境音与交互音效仍是程序合成。
 * 浏览器要求用户手势后才能播放音频，首次点击/按键时调用 unlock()。
 */

export type SfxName =
  | "click" | "success" | "step" | "error" | "pick" | "spray" | "wipe"
  | "water" | "smoke" | "gas" | "fire" | "chop" | "pour" | "brush" | "pot";

/** 可循环环境音：进场景即响、离场停止的低音量底噪 */
export type AmbientName =
  | "water" | "gas" | "home" | "kitchen" | "market" | "hospital" | "fire" | "drain";

interface AmbientProfile {
  type: "lowpass" | "bandpass" | "highpass";
  freq: number;
  q: number;
  /** 峰值音量（独立 ambientGain 下，比原先提高数倍，确保能被听见） */
  peak: number;
  lfoFreq: number;
  lfoDepth: number;
}

class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  /** 环境音独立增益：不再受音效滑块影响，避免被音效/音乐一起压掉 */
  private ambientGain: GainNode | null = null;
  /** 当前循环环境音（卫生间水流等），同一时刻只允许一路 */
  private ambient?: {
    src: AudioBufferSourceNode;
    gain: GainNode;
    filter: BiquadFilterNode;
    lfo?: OscillatorNode;
    lfoGain?: GainNode;
  };
  /** 首次点击进场景时 create() 可能早于 unlock()，先记住要播哪路环境音 */
  private pendingAmbient?: AmbientName;
  /** 背景音乐音频元素（public/audio/bgm.mp3），走 musicGain 统一音量链路 */
  private bgmAudio?: HTMLAudioElement;
  /** 菜市场/医院真实环境音 mp3，元素与 source 只建一次，循环复用 */
  private ambientFileNodes = new Map<"market" | "hospital", { el: HTMLAudioElement; gain: GainNode }>();
  /** 当前正在播放的文件环境音 */
  private ambientFile?: { el: HTMLAudioElement; gain: GainNode };
  /** 当前场景请求的环境音（离开时用来判断是否要恢复音乐） */
  private currentAmbient?: AmbientName;
  /** 菜市场/医院/厨房/卫生间等有独立环境音的场景里，背景音乐自动压低 */
  private musicDucked = false;
  /** CG 播放中：背景音乐压得更低，给视频原声让路 */
  private cinematic = false;
  private muted = false;
  /** 背景音乐默认开启；新 storage 键，旧默认关闭的记录不再生效 */
  private musicOn = true;
  /** 背景音乐音量百分比 0~100（50% 对应之前的 0.26 增益） */
  private musicVolume = 50;
  /** 音效音量百分比 0~100（100% 对应 4.0 增益，用户觉得 2.2 仍不够响） */
  private sfxVolume = 100;
  /** 音效 100% 时的底增益 */
  private static readonly SFX_BASE = 4.0;
  /** 环境音固定底增益（独立一路，不跟音效滑块走） */
  private static readonly AMBIENT_BASE = 0.9;
  /** 菜市场/医院 mp3 环境音各自音量（医院文件听感偏小，单独提高） */
  private static readonly AMBIENT_FILE_VOLUMES: Record<"market" | "hospital", number> = {
    market: 0.4,
    hospital: 0.9
  };
  /** 有独立环境音的场景：背景音乐自动压低，避免和场景音互相打架 */
  private static readonly DUCK_AMBIENTS: ReadonlySet<AmbientName> = new Set<AmbientName>([
    "market", "hospital", "kitchen", "water", "drain"
  ]);
  /** 有独立环境音时背景音乐的压低系数 */
  private static readonly MUSIC_DUCK_FACTOR = 0.35;

  constructor() {
    try {
      this.muted = localStorage.getItem("life-puzzle-muted") === "1";
      this.musicOn = localStorage.getItem("life-puzzle-music-mp3") !== "0";
      const savedVol = parseInt(localStorage.getItem("life-puzzle-music-volume") ?? "", 10);
      if (!Number.isNaN(savedVol)) this.musicVolume = Math.max(0, Math.min(100, savedVol));
      const savedSfx = parseInt(localStorage.getItem("life-puzzle-sfx-volume") ?? "", 10);
      if (!Number.isNaN(savedSfx)) this.sfxVolume = Math.max(0, Math.min(100, savedSfx));
    } catch {
      this.muted = false;
      this.musicOn = true;
      this.musicVolume = 50;
      this.sfxVolume = 100;
    }
  }

  /** 当前背景音乐音量百分比 0~100 */
  getMusicVolume(): number {
    return this.musicVolume;
  }

  /** 设置背景音乐音量（0~100），实时生效并持久化 */
  setMusicVolume(percent: number): void {
    this.musicVolume = Math.max(0, Math.min(100, Math.round(percent)));
    try {
      localStorage.setItem("life-puzzle-music-volume", String(this.musicVolume));
    } catch {
      /* 隐私模式下忽略 */
    }
    this.applyMusicGain();
  }

  /** CG 播放期间压低 / 结束后恢复背景音乐 */
  setCinematic(on: boolean): void {
    this.cinematic = on;
    this.applyMusicGain();
  }

  /** 按当前开关、音量与场景 duck 状态刷新 musicGain 的目标增益 */
  private applyMusicGain(): void {
    if (!this.musicGain || !this.ctx) return;
    // CG 播放期间背景音乐完全静音，只留视频原声
    if (this.cinematic) {
      this.musicGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      return;
    }
    // 50% → 0.26（与之前一致）；100% → 0.52；有环境音时乘压低系数
    const duck = this.musicDucked ? AudioManager.MUSIC_DUCK_FACTOR : 1;
    const target = this.musicOn && this.musicVolume > 0
      ? (this.musicVolume / 100) * 0.52 * duck
      : 0.0001;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  /** 该场景是否需要压低背景音乐（菜市场/医院/厨房/卫生间） */
  private static shouldDuckMusic(name: AmbientName): boolean {
    return AudioManager.DUCK_AMBIENTS.has(name);
  }

  /** 进入/离开有独立环境音的场景时压低或恢复背景音乐 */
  private setMusicDucked(ducked: boolean): void {
    if (this.musicDucked === ducked) return;
    this.musicDucked = ducked;
    this.applyMusicGain();
  }

  /** 当前音效音量百分比 0~100 */
  getSfxVolume(): number {
    return this.sfxVolume;
  }

  /** 设置音效音量（0~100），实时生效并持久化 */
  setSfxVolume(percent: number): void {
    this.sfxVolume = Math.max(0, Math.min(100, Math.round(percent)));
    try {
      localStorage.setItem("life-puzzle-sfx-volume", String(this.sfxVolume));
    } catch {
      /* 隐私模式下忽略 */
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        (this.sfxVolume / 100) * AudioManager.SFX_BASE,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** 首次用户手势时调用：创建音频上下文并启动背景音乐（幂等） */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicOn && this.musicVolume > 0
      ? (this.musicVolume / 100) * 0.52
      : 0.0001;
    this.musicGain.connect(this.master);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = (this.sfxVolume / 100) * AudioManager.SFX_BASE;
    this.sfxGain.connect(this.master);

    // 环境音单独接 master，不受音效滑块影响，也不会被音乐盖住
    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = AudioManager.AMBIENT_BASE;
    this.ambientGain.connect(this.master);

    if (this.musicOn) this.startMusic();
    // 首次手势前进入的场景可能已经请求过环境音，解锁后补播，避免场景静音
    if (this.pendingAmbient) {
      const name = this.pendingAmbient;
      this.pendingAmbient = undefined;
      this.startAmbient(name);
    }
    // 解锁发生在 CG 期间时（如玩家点屏幕恢复 CG 声音），上面按 musicOn 设的
    // 初值会盖掉 CG 静音；这里按当前 cinematic/duck 状态统一刷新一次增益。
    this.applyMusicGain();
  }

  /** 背景音乐是否开启 */
  get isMusicOn(): boolean {
    return this.musicOn;
  }

  /** 切换背景音乐，返回切换后的状态 */
  toggleMusic(): boolean {
    this.musicOn = !this.musicOn;
    try {
      localStorage.setItem("life-puzzle-music-mp3", this.musicOn ? "1" : "0");
    } catch {
      /* 隐私模式下忽略 */
    }
    if (this.musicOn) {
      this.startMusic();
      void this.bgmAudio?.play().catch(() => {});
    } else {
      this.bgmAudio?.pause();
    }
    this.applyMusicGain();
    return this.musicOn;
  }

  /** 切换静音，返回切换后的静音状态 */
  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem("life-puzzle-muted", this.muted ? "1" : "0");
    } catch {
      /* 隐私模式下忽略 */
    }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  /** 一个带柔和起止包络的音符；八音盒质感用 sine + triangle 叠加 */
  private tone(
    freq: number,
    at: number,
    dur: number,
    vol: number,
    type: OscillatorType,
    dest: GainNode
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  /**
   * 背景音乐：循环播放 public/audio/bgm.mp3。
   * 用 createMediaElementSource 把音频元素接到 musicGain，
   * 这样静音、音乐开关、音量都走统一链路；只建一次 source（浏览器限制同一元素只能建一次）。
   */
  private musicStarted = false;
  private startMusic(): void {
    if (this.musicStarted || !this.ctx || !this.musicGain) return;
    this.musicStarted = true;
    const el = new Audio("./audio/bgm.mp3");
    el.loop = true;
    el.preload = "auto";
    try {
      const source = this.ctx.createMediaElementSource(el);
      source.connect(this.musicGain);
    } catch {
      // 极端情况下建 source 失败：退回音频元素自己的音量播放
      el.volume = this.muted ? 0 : (this.musicVolume / 100) * 0.52;
    }
    this.bgmAudio = el;
    if (this.musicOn) void el.play().catch(() => {});
  }

  /**
   * 菜市场/医院真实环境音：音频元素 + MediaElementSource 只建一次，
   * 之后反复进出场景只是 pause/play，不会重复建 source。
   */
  private getAmbientFileNode(name: "market" | "hospital"): { el: HTMLAudioElement; gain: GainNode } {
    const existing = this.ambientFileNodes.get(name);
    if (existing) return existing;
    const ctx = this.ctx!;
    const el = new Audio(`./audio/${name}-ambient.mp3`);
    el.loop = true;
    el.preload = "auto";
    const gain = ctx.createGain();
    gain.gain.value = AudioManager.AMBIENT_FILE_VOLUMES[name];
    try {
      const source = ctx.createMediaElementSource(el);
      source.connect(gain);
      gain.connect(this.ambientGain!);
    } catch {
      // 极端情况：退回音频元素自己的音量播放
      el.volume = AudioManager.AMBIENT_FILE_VOLUMES[name];
    }
    const node = { el, gain };
    this.ambientFileNodes.set(name, node);
    return node;
  }

  /** 播放某个文件环境音（淡入，避免爆音） */
  private startFileAmbient(name: "market" | "hospital"): void {
    const node = this.getAmbientFileNode(name);
    const now = this.ctx!.currentTime;
    node.gain.gain.cancelScheduledValues(now);
    node.gain.gain.setTargetAtTime(AudioManager.AMBIENT_FILE_VOLUMES[name], now, 0.12);
    this.ambientFile = node;
    void node.el.play().catch(() => {});
  }

  /** 短促噪声：用于喷雾/擦拭这类气声，经过带通滤波后更柔和 */
  private noise(dur: number, vol: number, freq: number, q: number, at: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.05, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(at);
    src.stop(at + dur + 0.02);
  }

  /**
   * 循环环境音：用循环噪声 + 低通/带通滤波合成，走独立 ambientGain，
   * 作为场景底色但清楚可闻，不受音效滑块影响。不同场景用不同 profile。
   */
  private static readonly AMBIENT_PROFILES: Record<AmbientName, AmbientProfile> = {
    // 水流：专用 buffer 合成中频哗啦 + 气泡，低通只削掉最刺耳的高频
    water:   { type: "lowpass",  freq: 4200, q: 0.5,  peak: 0.140, lfoFreq: 0.19, lfoDepth: 0.006 },
    gas:     { type: "bandpass", freq: 3200, q: 0.7,  peak: 0.040, lfoFreq: 0,     lfoDepth: 0 },
    home:    { type: "lowpass",  freq: 280,  q: 0.4,  peak: 0.045, lfoFreq: 0.07, lfoDepth: 0.002 },
    // 这三个场景是「有内容的音景」：音色差异做在专属 buffer 里，
    // 滤波只做温和高频平滑（不削掉人声/滴声等细节），保留慢速起伏。
    kitchen: { type: "lowpass", freq: 15000, q: 0.4, peak: 2.000, lfoFreq: 0.13, lfoDepth: 0.006 },
    market:  { type: "lowpass", freq: 15000, q: 0.4, peak: 0.140, lfoFreq: 0.29, lfoDepth: 0.008 },
    hospital:{ type: "lowpass", freq: 15000, q: 0.4, peak: 0.110, lfoFreq: 0.10, lfoDepth: 0.006 },
    fire:    { type: "bandpass", freq: 640,  q: 0.45, peak: 0.040, lfoFreq: 0.32, lfoDepth: 0.005 },
    drain:   { type: "bandpass", freq: 260,  q: 0.5,  peak: 0.035, lfoFreq: 0.16, lfoDepth: 0.003 }
  };

  /** 通用环境底噪：一阶平滑白噪声，柔和的粉噪底色 */
  private buildPlainBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let smooth = 0;
    for (let i = 0; i < len; i++) {
      smooth = smooth * 0.72 + (Math.random() * 2 - 1) * 0.28;
      data[i] = smooth;
    }
    return buffer;
  }

  /**
   * 场景音景：菜市场 / 医院 / 厨房 各自合成一段可循环的「有内容」底噪，
   * 不再只是滤波白噪声（那种听感是电流嗡嗡声，且三个场景难以区分）。
   * - 菜市场：人群低语 + 远处叫卖的起伏人声 + 偶尔的轻响
   * - 医院：极轻低频通风 + 规律的监护仪「滴」声（每隔约 2 秒）
   * - 厨房：极轻空气底噪 + 连续低沉的炖煮咕嘟声（无水滴、无滋啦、无碰撞、无嗡鸣）
   */
  private buildSceneBuffer(ctx: AudioContext, name: "market" | "hospital" | "kitchen", seconds = 8): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(1, len, sr);
    const d = buffer.getChannelData(0);

    // 监护仪「滴」：干净的正弦短音 + 快速包络
    const addBeep = (at: number, freq: number, dur: number, amp: number) => {
      const start = Math.floor(at * sr);
      const n = Math.floor(dur * sr);
      for (let j = 0; j < n && start + j < len; j++) {
        const p = j / n;
        const env = Math.min(1, p * 24) * Math.pow(1 - p, 1.6);
        d[start + j] += Math.sin((2 * Math.PI * freq * j) / sr) * env * amp;
      }
    };
    // 远处人声：带谐波的基频缓慢滑动 + 颤音 + 柔和包络，像隔着一段距离的说话/叫卖
    const addVoice = (at: number, dur: number, base: number, amp: number) => {
      const start = Math.floor(at * sr);
      const n = Math.floor(dur * sr);
      let phase = 0;
      for (let j = 0; j < n && start + j < len; j++) {
        const p = j / n;
        const env = Math.min(1, p * 10) * Math.min(1, (1 - p) * 8);
        const wobble = 1 + 0.16 * Math.sin(2 * Math.PI * 4.5 * p);
        const f = base * (1 + 0.28 * Math.sin(2 * Math.PI * p)) * wobble;
        phase += (2 * Math.PI * f) / sr;
        const s =
          Math.sin(phase) * 0.6 +
          Math.sin(phase * 2) * 0.25 +
          Math.sin(phase * 3) * 0.1;
        d[start + j] += s * env * amp;
      }
    };

    if (name === "market") {
      // 人群低语：带通式噪声，用多个慢速起伏叠加模拟嘈杂但柔和的人声团
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const white = Math.random() * 2 - 1;
        lp = lp * 0.86 + white * 0.14;
        const band = (white - lp) * 0.55 + lp * 0.45;
        const env =
          0.55 +
          0.18 * Math.sin(2 * Math.PI * 0.7 * t) +
          0.1 * Math.sin(2 * Math.PI * 1.9 * t + 1.1) +
          0.06 * Math.sin(2 * Math.PI * 3.3 * t + 2.2);
        d[i] = band * 0.30 * env;
      }
      // 三四处远处叫卖/说话声，错开分布；音量高于人群底噪，能听出「人声」
      addVoice(0.5, 1.1, 196, 0.52);
      addVoice(2.3, 0.8, 224, 0.46);
      addVoice(4.6, 1.3, 175, 0.5);
      addVoice(6.7, 0.9, 210, 0.44);
      // 摊位上偶尔的轻响（盘子/硬币）
      addBeep(1.9, 1560, 0.05, 0.14);
      addBeep(5.6, 1720, 0.05, 0.12);
    } else if (name === "hospital") {
      // 极轻的低频通风底噪
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lp = lp * 0.985 + white * 0.015;
        d[i] = lp * 0.5;
      }
      // 监护仪：规律「滴」，间隔约 2 秒，避开循环首尾
      for (let t = 0.4; t < seconds - 0.4; t += 2) {
        addBeep(t, 880, 0.09, 0.62);
        addBeep(t + 0.14, 880, 0.07, 0.36);
      }
      // 走廊远处一声轻铃
      addBeep(3.2, 1320, 0.16, 0.1);
    } else {
      // 厨房：极轻空气底噪只做托底，主角是连续低沉的炖煮咕嘟声。
      // 没有水滴、滋啦、金属碰撞或 62Hz 嗡鸣；响度靠 kitchen profile 的 peak 提上去。
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const white = Math.random() * 2 - 1;
        lp = lp * 0.96 + white * 0.04;
        const breath =
          0.6 +
          0.2 * Math.sin(2 * Math.PI * 0.11 * t) +
          0.08 * Math.sin(2 * Math.PI * 0.27 * t + 1.2);
        d[i] = lp * 0.10 * breath;
      }
      // 轻微炖煮：许多低沉小气泡连续叠在一起，不是一颗颗「嗒」的水滴
      for (let b = 0; b < seconds * 18; b++) {
        const start = Math.floor(Math.random() * (len - 1));
        const dur = Math.floor((0.025 + Math.random() * 0.045) * sr);
        const f0 = 180 + Math.random() * 260;
        const f1 = f0 * (1.25 + Math.random() * 0.55);
        const amp = 0.035 + Math.random() * 0.055;
        let phase = 0;
        for (let j = 0; j < dur && start + j < len; j++) {
          const p = j / dur;
          phase += (2 * Math.PI * (f0 + (f1 - f0) * p)) / sr;
          d[start + j] += Math.sin(phase) * Math.pow(1 - p, 2.5) * amp;
        }
      }
    }

    // 首尾淡入淡出，避免循环点爆音
    const fade = Math.floor(sr * 0.03);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
    return buffer;
  }

  /**
   * 水流专用缓冲：中频「哗啦」底噪 + 随机上扬气泡音。
   * 之前 820Hz 低通 + 强平滑把水声压成了低频嗡嗡，这里保留中高频颗粒，
   * 让耳朵能听出是流水，同时靠低 peak 维持背景底色感。
   */
  private buildWaterBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(1, len, sr);
    const d = buffer.getChannelData(0);

    // 1) 哗啦底色：轻度平滑的白噪声，保留中频颗粒，不做强平滑
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp = lp * 0.35 + (Math.random() * 2 - 1) * 0.65;
      d[i] = lp * 0.45;
    }

    // 2) 气泡：短促上扬扫频正弦 + 快速衰减包络，随机散布模拟「咕噜咕噜」
    const bubbles = Math.floor(seconds * 22);
    for (let b = 0; b < bubbles; b++) {
      const start = Math.floor(Math.random() * (len - 1));
      const dur = Math.floor((0.012 + Math.random() * 0.045) * sr);
      const f0 = 420 + Math.random() * 1500;
      const f1 = f0 * (1.25 + Math.random() * 0.9);
      const amp = 0.12 + Math.random() * 0.22;
      let phase = 0;
      for (let j = 0; j < dur && start + j < len; j++) {
        const p = j / dur;
        phase += (2 * Math.PI * (f0 + (f1 - f0) * p)) / sr;
        d[start + j] += Math.sin(phase) * Math.pow(1 - p, 2.2) * amp;
      }
    }

    // 3) 首尾淡入淡出 20ms，循环播放时没有咔哒声
    const fade = Math.floor(sr * 0.02);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
    return buffer;
  }

  /** 单个上扬水滴音，用于一次性水流音效里的气泡颗粒 */
  private bubble(at: number, dur: number, f0: number, vol: number, dest: GainNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.8, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  startAmbient(name: AmbientName): void {
    // 首次手势前 ctx 还没建好：先记住场景请求，unlock() 里补播
    if (!this.ctx || !this.ambientGain) {
      this.pendingAmbient = name;
      return;
    }
    if (this.muted) return;
    this.stopAmbient();
    this.currentAmbient = name;
    // 菜市场/医院换成用户提供的真实 mp3 环境音；其余场景仍用程序合成
    // 无论文件还是合成环境音，都按场景压低背景音乐（厨房/卫生间同样处理）
    this.setMusicDucked(AudioManager.shouldDuckMusic(name));
    if (name === "market" || name === "hospital") {
      this.startFileAmbient(name);
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const profile = AudioManager.AMBIENT_PROFILES[name];
    // 水流 / 厨房 有专属合成缓冲，其余场景沿用柔和粉噪
    const buffer =
      name === "water"
        ? this.buildWaterBuffer(ctx, 3)
        : name === "kitchen"
          ? this.buildSceneBuffer(ctx, name)
          : this.buildPlainBuffer(ctx);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = profile.type;
    filter.frequency.value = profile.freq;
    filter.Q.value = profile.q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(profile.peak, now + 0.8);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientGain);
    src.start(now);

    // 很慢的轻微起伏，让底噪像环境而不是固定电流声
    let lfo: OscillatorNode | undefined;
    let lfoGain: GainNode | undefined;
    if (profile.lfoFreq > 0 && profile.lfoDepth > 0) {
      lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = profile.lfoFreq;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = profile.lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      lfo.start(now);
    }

    this.ambient = { src, gain, filter, lfo, lfoGain };
  }

  /** 停止当前循环环境音（淡出，避免爆音） */
  stopAmbient(): void {
    this.pendingAmbient = undefined;
    // 离开有独立环境音的场景：恢复背景音乐音量
    const wasDuckingAmbient = this.currentAmbient
      ? AudioManager.shouldDuckMusic(this.currentAmbient)
      : false;
    this.currentAmbient = undefined;
    if (wasDuckingAmbient) this.setMusicDucked(false);
    const ctx = this.ctx;

    // 文件环境音：淡出后暂停；若期间又切回同一路，则取消暂停
    const file = this.ambientFile;
    if (file && ctx) {
      this.ambientFile = undefined;
      const now = ctx.currentTime;
      file.gain.gain.cancelScheduledValues(now);
      file.gain.gain.setTargetAtTime(0.0001, now, 0.08);
      const el = file.el;
      window.setTimeout(() => {
        if (this.ambientFile?.el !== el) el.pause();
      }, 320);
    }

    const a = this.ambient;
    if (!a || !ctx) return;
    this.ambient = undefined;
    const now = ctx.currentTime;
    a.gain.gain.cancelScheduledValues(now);
    a.gain.gain.setValueAtTime(Math.max(0.0001, a.gain.gain.value), now);
    a.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    try {
      a.src.stop(now + 0.32);
      a.lfo?.stop(now + 0.32);
    } catch {
      /* 已停止则忽略 */
    }
  }

  /** 播放交互音效 */
  play(name: SfxName): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime + 0.01;
    const dest = this.sfxGain;
    switch (name) {
      case "click":
        this.tone(880, t, 0.08, 0.2, "sine", dest);
        this.tone(1320, t + 0.02, 0.06, 0.08, "sine", dest);
        break;
      case "step":
        this.tone(659.25, t, 0.12, 0.18, "sine", dest);
        this.tone(880, t + 0.07, 0.12, 0.14, "sine", dest);
        break;
      case "pick":
        this.tone(523.25, t, 0.09, 0.16, "triangle", dest);
        this.tone(784, t + 0.06, 0.1, 0.14, "sine", dest);
        break;
      case "success":
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.tone(f, t + i * 0.1, 0.34, 0.2, "sine", dest)
        );
        break;
      case "error":
        this.tone(311.13, t, 0.16, 0.16, "triangle", dest);
        this.tone(261.63, t + 0.12, 0.22, 0.14, "triangle", dest);
        break;
      case "spray":
        // 喷雾：高频气声 + 一点颗粒感，模拟喷壶「嘶——」
        this.noise(0.42, 0.28, 5200, 0.7, t);
        this.noise(0.3, 0.16, 2400, 1.1, t + 0.05);
        break;
      case "wipe":
        // 擦拭：低频柔和摩擦声
        this.noise(0.18, 0.12, 900, 0.6, t);
        break;
      case "water":
        // 水流：中频哗啦 + 几颗气泡，能听出是流水但音量克制
        this.noise(0.5, 0.09, 1600, 0.5, t);
        this.noise(0.4, 0.05, 650, 0.7, t + 0.06);
        this.bubble(t + 0.05, 0.07, 700, 0.05, dest);
        this.bubble(t + 0.22, 0.06, 900, 0.045, dest);
        this.bubble(t + 0.36, 0.05, 620, 0.04, dest);
        break;
      case "smoke":
        // 冒烟：细密的滋滋声，音量克制
        this.noise(0.55, 0.16, 1900, 0.55, t);
        this.noise(0.4, 0.08, 600, 0.7, t + 0.05);
        break;
      case "gas":
        // 煤气泄漏：较高频的嘶嘶声
        this.noise(0.7, 0.15, 3400, 0.8, t);
        this.noise(0.5, 0.07, 1800, 0.9, t + 0.1);
        break;
      case "fire":
        // 火焰：低频呼一声 + 细碎爆裂
        this.noise(0.5, 0.22, 520, 0.45, t);
        this.noise(0.35, 0.12, 1600, 0.6, t + 0.06);
        break;
      case "chop":
        // 切菜：短促「哒」+ 木质低频
        this.noise(0.08, 0.22, 2400, 1.6, t);
        this.tone(180, t, 0.09, 0.1, "triangle", dest);
        break;
      case "pour":
        // 倾倒液体：连续细流 + 落入液体的轻响
        this.noise(0.65, 0.18, 1050, 0.6, t);
        this.tone(320, t + 0.18, 0.2, 0.07, "sine", dest);
        break;
      case "brush":
        // 刷洗：来回摩擦的「唰唰」声
        this.noise(0.22, 0.16, 2600, 0.9, t);
        this.noise(0.18, 0.12, 1700, 1.1, t + 0.14);
        break;
      case "pot":
        // 敲锅：金属哐一声 + 两次递减的回响（非谐波泛音更像锅，不是琴）
        {
          const partials = [523, 786, 1180, 1570, 2110];
          partials.forEach((f, i) => {
            const decay = 0.42 - i * 0.045;
            const amp = 0.18 / (i + 1);
            this.tone(f, t, decay, amp, "sine", dest);
            this.tone(f, t + 0.13, decay * 0.75, amp * 0.45, "sine", dest);
            this.tone(f, t + 0.28, decay * 0.55, amp * 0.2, "sine", dest);
          });
          this.noise(0.05, 0.14, 2800, 1.2, t);
        }
        break;
    }
  }
}

export const audio = new AudioManager();
