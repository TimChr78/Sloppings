import type { SimEvent } from '../sim/critter';

export type UiSound = 'click' | 'skill' | 'pause' | 'resume' | 'speed' | 'rewind' | 'nuke-arm' | 'nuke-go' | 'win' | 'lose';

const STORAGE_KEY = 'critter-explorer:muted';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function jitter(span = 0.08): number {
  return 1 + (Math.random() * 2 - 1) * span;
}

/**
 * Procedural Web Audio synthesizer for Critter Explorer: tactile wood/earth/brass Foley
 * for every sim event, spatial stereo panning across the viewport, soft forest ambience
 * with occasional distant birdsong, and safe fallback when Web Audio is unavailable.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private whiteBuf: AudioBuffer | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private muted: boolean;
  private ambienceWanted = false;
  private ambienceRunning = false;
  private birdTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly lastPlayed = new Map<string, number>();
  private levelReleased = false;
  private readonly storage: Storage | null;

  constructor(storage: Storage | null = defaultStorage()) {
    this.storage = storage;
    this.muted = readMuted(storage);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called on a user gesture (pointerdown/keydown) to unlock browser audio. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => this.syncAmbience());
    } else {
      this.syncAmbience();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      this.storage?.setItem(STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.02);
    }
    this.syncAmbience();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.playUi('click');
    }
    return this.muted;
  }

  /** Reset per-level state (e.g. first entrance hatch drop plays a deeper creak). */
  resetLevel(): void {
    this.levelReleased = false;
  }

  /** Enable/disable the soft forest breeze + distant bird bed (off when paused or in menu). */
  setAmbienceActive(active: boolean): void {
    this.ambienceWanted = active;
    this.syncAmbience();
  }

  /** Play spatialized SFX for a simulation event. `pan` is in [-1, 1] across the viewport. */
  playEvent(e: SimEvent, pan = 0, nearRock = false): void {
    if (this.muted) return;
    const ctx = this.readyContext();
    if (!ctx) return;
    const p = clamp(pan, -0.75, 0.75);
    switch (e.type) {
      case 'carve':
        if (!this.allow('carve', 62)) return;
        if (nearRock) this.playCarveRock(ctx, p, e.amount);
        else this.playCarveSoil(ctx, p, e.amount);
        return;
      case 'explode':
        if (!this.allow('explode', 65)) return;
        this.playExplode(ctx, p);
        return;
      case 'trap':
        if (!this.allow('trap', 90)) return;
        this.playTrap(ctx, p);
        return;
      case 'sound':
        this.playSoundEvent(ctx, e.name, p);
        return;
    }
  }

  /** Play non-spatial UI and level outcome cues. */
  playUi(kind: UiSound): void {
    if (this.muted) return;
    const ctx = this.readyContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const out = this.sfxBus!;
    switch (kind) {
      case 'click':
        this.tone(ctx, out, 'triangle', 460 * jitter(0.04), 270, t, 0.045, 0.12);
        break;
      case 'skill':
        this.tone(ctx, out, 'triangle', 560 * jitter(0.03), 420, t, 0.055, 0.13);
        this.tone(ctx, out, 'sine', 840, 740, t + 0.01, 0.04, 0.05);
        break;
      case 'pause':
        this.tone(ctx, out, 'triangle', 440, 310, t, 0.08, 0.14);
        break;
      case 'resume':
        this.tone(ctx, out, 'triangle', 330, 480, t, 0.08, 0.14);
        break;
      case 'speed':
        this.tone(ctx, out, 'triangle', 680 * jitter(0.04), 520, t, 0.04, 0.11);
        break;
      case 'rewind':
        // Crisp reverse-winding brass chime (two quick descending-then-bright notes).
        this.tone(ctx, out, 'triangle', 740, 520, t, 0.065, 0.13);
        this.tone(ctx, out, 'triangle', 560, 390, t + 0.05, 0.08, 0.13);
        this.tone(ctx, out, 'sine', 980, 780, t + 0.02, 0.05, 0.05);
        break;
      case 'nuke-arm':
        this.tone(ctx, out, 'triangle', 740, 700, t, 0.05, 0.15);
        this.tone(ctx, out, 'triangle', 880, 820, t + 0.07, 0.06, 0.15);
        break;
      case 'nuke-go':
        this.tone(ctx, out, 'sine', 160, 62, t, 0.42, 0.28);
        this.tone(ctx, out, 'triangle', 520, 390, t, 0.16, 0.14);
        this.tone(ctx, out, 'triangle', 440, 310, t + 0.11, 0.18, 0.14);
        break;
      case 'win': {
        // Warm forest harp/marimba victory arpeggio (C5-E5-G5-B5-C6).
        const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
        notes.forEach((f, i) => {
          const at = t + i * 0.085;
          const dur = i === notes.length - 1 ? 0.55 : 0.26;
          this.tone(ctx, out, 'triangle', f, f * 1.003, at, dur, 0.15);
          this.tone(ctx, out, 'sine', f * 2, f * 2, at, dur * 0.65, 0.045);
        });
        break;
      }
      case 'lose': {
        // Gentle descending woodwind cadence (A4-G4-E4-D4).
        const notes = [440, 392, 329.63, 293.66];
        notes.forEach((f, i) => {
          const at = t + i * 0.14;
          const dur = i === notes.length - 1 ? 0.48 : 0.2;
          this.tone(ctx, out, 'triangle', f, f * 0.985, at, dur, 0.13);
        });
        break;
      }
    }
  }

  destroy(): void {
    if (this.birdTimer !== null) {
      clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }
    this.ambienceWanted = false;
    this.ambienceRunning = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  // ---- sim event voices -----------------------------------------------------

  private playSoundEvent(ctx: AudioContext, name: string, pan: number): void {
    switch (name) {
      case 'assign':
        if (!this.allow('assign', 35)) return;
        this.playAssign(ctx, pan);
        break;
      case 'reject':
        if (!this.allow('reject', 55)) return;
        this.playReject(ctx, pan);
        break;
      case 'release':
        if (!this.allow('release', 75)) return;
        this.playRelease(ctx, pan);
        break;
      case 'plank':
        if (!this.allow('plank', 55)) return;
        this.playPlank(ctx, pan, false);
        break;
      case 'planks-low':
        if (!this.allow('planks-low', 90)) return;
        this.playPlank(ctx, pan, true);
        break;
      case 'saved':
        if (!this.allow('saved', 55)) return;
        this.playSaved(ctx, pan);
        break;
      case 'ohno':
        if (!this.allow('ohno', 70)) return;
        this.playOhNo(ctx, pan);
        break;
      case 'drown':
        if (!this.allow('drown', 70)) return;
        this.playDrown(ctx, pan);
        break;
      case 'burn':
        if (!this.allow('burn', 70)) return;
        this.playBurn(ctx, pan);
        break;
      case 'splat':
        if (!this.allow('splat', 65)) return;
        this.playSplat(ctx, pan);
        break;
      case 'fell-out':
        if (!this.allow('fell-out', 90)) return;
        this.playFellOut(ctx, pan);
        break;
      case 'float':
        if (!this.allow('float', 80)) return;
        this.playFloatOpen(ctx, pan);
        break;
      case 'shrug':
        if (!this.allow('shrug', 90)) return;
        this.playShrug(ctx, pan);
        break;
      // Note: 'explode' and 'trap' already have dedicated non-'sound' SimEvents so we skip duplicates here.
      default:
        break;
    }
  }

  private playAssign(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.03);
    this.tone(ctx, out, 'triangle', 523.25 * j, 540 * j, t, 0.08, 0.16);
    this.tone(ctx, out, 'triangle', 783.99 * j, 800 * j, t + 0.045, 0.13, 0.15);
    this.tone(ctx, out, 'sine', 1568 * j, 1568 * j, t + 0.045, 0.09, 0.045);
  }

  private playReject(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.06);
    // Dull wood/steel clink — unmistakable "can't dig here / can't assign".
    this.tone(ctx, out, 'triangle', 260 * j, 165 * j, t, 0.085, 0.15);
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 2100 * j, 4.0, t, 0.045, 0.09);
  }

  private playRelease(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const first = !this.levelReleased;
    this.levelReleased = true;
    const j = jitter(0.05);
    if (first) {
      // Wooden trapdoor creak + chain clink when the bucket first opens.
      this.tone(ctx, out, 'sawtooth', 190, 108, t, 0.18, 0.07, 460);
      this.tone(ctx, out, 'triangle', 145, 68, t + 0.05, 0.11, 0.18);
      this.tone(ctx, out, 'sine', 1980, 1920, t + 0.06, 0.09, 0.04);
      this.tone(ctx, out, 'sine', 2740, 2680, t + 0.09, 0.08, 0.035);
    } else {
      // Light hatch thump + playful hop pop as each critter drops out.
      this.tone(ctx, out, 'triangle', 180 * j, 105 * j, t, 0.065, 0.085);
      this.tone(ctx, out, 'sine', 340 * j, 470 * j, t + 0.01, 0.05, 0.05);
    }
  }

  private playCarveSoil(ctx: AudioContext, pan: number, amount: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.11);
    const amp = clamp(0.75 + amount / 140, 0.75, 1.25);
    this.noise(ctx, out, this.pinkBuf!, 'bandpass', 620 * j, 1.2, t, 0.095, 0.17 * amp);
    this.tone(ctx, out, 'sine', 135 * j, 62 * j, t, 0.07, 0.11 * amp);
  }

  private playCarveRock(ctx: AudioContext, pan: number, amount: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.11);
    const amp = clamp(0.75 + amount / 140, 0.75, 1.25);
    // Crisp stony chip + metallic pickaxe ring.
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 2500 * j, 2.4, t, 0.065, 0.13 * amp);
    this.tone(ctx, out, 'triangle', 1480 * j, 1040 * j, t, 0.045, 0.075 * amp);
    this.tone(ctx, out, 'sine', 270 * j, 120 * j, t, 0.05, 0.09 * amp);
  }

  private playPlank(ctx: AudioContext, pan: number, low: boolean): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.05);
    // Wooden hammer tap on plank.
    this.tone(ctx, out, 'triangle', (low ? 520 : 370) * j, (low ? 380 : 210) * j, t, 0.055, 0.16);
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 1650 * j, 2.2, t, 0.032, 0.09);
    if (low) {
      // Bright warning woodblock overtone for the final 3 planks.
      this.tone(ctx, out, 'sine', 920, 1140, t + 0.015, 0.11, 0.12);
    }
  }

  private playSaved(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.025);
    // Cheerful ascending pentatonic portal sparkle.
    this.tone(ctx, out, 'triangle', 784 * j, 790 * j, t, 0.14, 0.14);
    this.tone(ctx, out, 'triangle', 988 * j, 995 * j, t + 0.055, 0.16, 0.14);
    this.tone(ctx, out, 'sine', 1175 * j, 1185 * j, t + 0.11, 0.22, 0.12);
  }

  private playOhNo(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.05);
    this.tone(ctx, out, 'sine', 640 * j, 520 * j, t, 0.1, 0.14);
    this.tone(ctx, out, 'sine', 470 * j, 300 * j, t + 0.1, 0.18, 0.15);
  }

  private playExplode(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.08);
    // Punchy sub boom + warm lowpass rumble + debris crackle.
    this.tone(ctx, out, 'sine', 128 * j, 28, t, 0.38, 0.36);
    this.noise(ctx, out, this.pinkBuf!, 'lowpass', 720 * j, 0.7, t, 0.45, 0.32, 130);
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 1850 * j, 1.5, t + 0.02, 0.16, 0.12);
  }

  private playDrown(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.07);
    // Splash spray + plop + rising bubbles.
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 1150 * j, 1.2, t, 0.28, 0.18, 480);
    this.tone(ctx, out, 'sine', 340 * j, 150 * j, t, 0.09, 0.14);
    this.tone(ctx, out, 'sine', 360 * j, 740 * j, t + 0.09, 0.085, 0.1);
    this.tone(ctx, out, 'sine', 460 * j, 890 * j, t + 0.2, 0.09, 0.08);
  }

  private playBurn(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.08);
    this.noise(ctx, out, this.pinkBuf!, 'bandpass', 580 * j, 1.0, t, 0.32, 0.22, 1150);
    this.noise(ctx, out, this.whiteBuf!, 'highpass', 3000 * j, 0.8, t + 0.02, 0.24, 0.12);
  }

  private playSplat(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.07);
    this.tone(ctx, out, 'sine', 165 * j, 46, t, 0.17, 0.26);
    this.noise(ctx, out, this.pinkBuf!, 'lowpass', 520, 0.7, t, 0.14, 0.18);
    // Tiny comical dizzy star twinkles.
    this.tone(ctx, out, 'sine', 1320 * j, 1380 * j, t + 0.08, 0.09, 0.05);
    this.tone(ctx, out, 'sine', 1580 * j, 1650 * j, t + 0.16, 0.1, 0.045);
  }

  private playTrap(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.06);
    // Sharp organic jaw snap + chomp.
    this.noise(ctx, out, this.whiteBuf!, 'bandpass', 1800 * j, 1.8, t, 0.055, 0.22);
    this.tone(ctx, out, 'sawtooth', 235 * j, 72, t, 0.13, 0.14, 880);
    this.noise(ctx, out, this.pinkBuf!, 'bandpass', 900 * j, 1.5, t + 0.14, 0.08, 0.12);
  }

  private playFellOut(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    this.tone(ctx, out, 'sine', 560, 185, t, 0.3, 0.09);
  }

  private playFloatOpen(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.06);
    // Soft canopy fwoop.
    this.noise(ctx, out, this.pinkBuf!, 'bandpass', 480 * j, 1.2, t, 0.12, 0.12, 980);
    this.tone(ctx, out, 'sine', 240 * j, 390 * j, t, 0.09, 0.08);
  }

  private playShrug(ctx: AudioContext, pan: number): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, pan);
    const j = jitter(0.05);
    this.tone(ctx, out, 'triangle', 510 * j, 370 * j, t, 0.13, 0.09);
  }

  // ---- ambience -------------------------------------------------------------

  private syncAmbience(): void {
    const shouldRun = this.ambienceWanted && !this.muted && !!this.ctx && this.ctx.state === 'running';
    if (shouldRun && !this.ambienceRunning) this.startAmbienceBed();
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(shouldRun ? 0.055 : 0, this.ctx.currentTime, 0.35);
    }
    if (shouldRun && this.birdTimer === null) {
      this.scheduleBird();
    } else if (!shouldRun && this.birdTimer !== null) {
      clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }
  }

  private startAmbienceBed(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambienceGain || !this.pinkBuf || this.ambienceRunning) return;
    this.ambienceRunning = true;

    // Gentle breathing canopy breeze.
    const breeze = ctx.createBufferSource();
    breeze.buffer = this.pinkBuf;
    breeze.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 390;
    bp.Q.value = 0.85;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 145;
    lfo.connect(lfoGain).connect(bp.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 880;

    breeze.connect(bp).connect(lp).connect(this.ambienceGain);
    breeze.start();
    lfo.start();

    // Subtle deep woodland air bed.
    const air = ctx.createBufferSource();
    air.buffer = this.pinkBuf;
    air.loop = true;
    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 195;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.42;
    air.connect(airLp).connect(airGain).connect(this.ambienceGain);
    air.start();
  }

  private scheduleBird(): void {
    const delayMs = 4800 + Math.random() * 6800;
    this.birdTimer = setTimeout(() => {
      this.birdTimer = null;
      if (!this.ambienceWanted || this.muted || !this.ctx || this.ctx.state !== 'running') return;
      if (typeof document === 'undefined' || !document.hidden) {
        this.playDistantBird(this.ctx);
      }
      this.scheduleBird();
    }, delayMs);
  }

  private playDistantBird(ctx: AudioContext): void {
    const t = ctx.currentTime;
    const out = this.panned(ctx, (Math.random() * 2 - 1) * 0.7);
    const base = 1900 + Math.random() * 750;
    const chirps = Math.random() < 0.55 ? 2 : 3;
    for (let i = 0; i < chirps; i++) {
      const at = t + i * (0.12 + Math.random() * 0.05);
      const peak = base * (1 + (i % 2 === 0 ? 0.16 : -0.08));
      this.tone(ctx, out, 'sine', base, peak, at, 0.085, 0.02);
    }
  }

  // ---- synthesis primitives -------------------------------------------------

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    start: number,
    dur: number,
    gain: number,
    lowpassHz?: number,
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), start);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.008, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    let head: AudioNode = osc;
    if (lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(lowpassHz, start);
      head.connect(lp);
      head = lp;
    }
    head.connect(g).connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  private noise(
    ctx: AudioContext,
    dest: AudioNode,
    buf: AudioBuffer,
    filterType: BiquadFilterType,
    f0: number,
    q: number,
    start: number,
    dur: number,
    gain: number,
    f1?: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - dur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.Q.setValueAtTime(q, start);
    flt.frequency.setValueAtTime(Math.max(40, f0), start);
    if (f1 !== undefined && f1 !== f0) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), start + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.006, dur * 0.15));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(flt).connect(g).connect(dest);
    src.start(start, offset, dur + 0.02);
  }

  private panned(ctx: AudioContext, pan: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(this.sfxBus!);
      return p;
    }
    return this.sfxBus!;
  }

  private allow(key: string, cooldownMs: number): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastPlayed.get(key) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private readyContext(): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    return ctx;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      typeof window !== 'undefined'
        ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.85;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 1;
      const ambienceGain = ctx.createGain();
      ambienceGain.gain.value = 0;

      sfxBus.connect(master);
      ambienceGain.connect(master);
      master.connect(comp).connect(ctx.destination);

      this.ctx = ctx;
      this.master = master;
      this.sfxBus = sfxBus;
      this.ambienceGain = ambienceGain;
      this.whiteBuf = makeWhiteNoise(ctx, 2.0);
      this.pinkBuf = makePinkNoise(ctx, 4.0);
      return ctx;
    } catch {
      return null;
    }
  }
}

function makeWhiteNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function makePinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // Paul Kellet's refined pink-noise filter — smooth, warm, non-fatiguing.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
    b6 = w * 0.115926;
  }
  return buf;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readMuted(storage: Storage | null): boolean {
  try {
    return storage?.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
