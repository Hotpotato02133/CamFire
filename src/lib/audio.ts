import type { WeaponSpec } from './weapons';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const length = Math.floor(this.ctx.sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  public playGunshot(weapon: WeaponSpec): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;
    const { audio } = weapon;

    // Master output with light soft-clip safety
    const master = ctx.createGain();
    master.gain.setValueAtTime(audio.gain * 0.7, now);
    master.connect(ctx.destination);

    // 1. Transient crack (high-pass filtered white noise)
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    crack.playbackRate.setValueAtTime(jitter, now);

    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.setValueAtTime(audio.noiseFreq * jitter, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(1.0, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + audio.noiseDuration);

    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(master);
    crack.start(now);
    crack.stop(now + audio.noiseDuration + 0.02);

    // 2. Low-end punch (pitch-dropping triangle/sine oscillator)
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(audio.thumpStartHz * jitter, now);
    thump.frequency.exponentialRampToValueAtTime(audio.thumpEndHz, now + audio.thumpDuration);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.9, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + audio.thumpDuration);

    thump.connect(thumpGain);
    thumpGain.connect(master);
    thump.start(now);
    thump.stop(now + audio.thumpDuration + 0.02);

    // 3. Indoor room tail (low-pass filtered noise decay)
    const tail = ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    tail.playbackRate.setValueAtTime(0.75 * jitter, now);

    const tailFilter = ctx.createBiquadFilter();
    tailFilter.type = 'lowpass';
    tailFilter.frequency.setValueAtTime(620, now);
    tailFilter.frequency.exponentialRampToValueAtTime(180, now + audio.tailDuration);

    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.28, now);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + audio.tailDuration);

    tail.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(master);
    tail.start(now);
    tail.stop(now + audio.tailDuration + 0.03);
  }

  public playEmptyClick(): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playReloadStart(): void {
    this.playMetallicClick(620, 320, 0.045, 0.18);
  }

  public playReloadComplete(): void {
    this.playMetallicClick(880, 520, 0.035, 0.2);
    window.setTimeout(() => {
      this.playMetallicClick(1280, 680, 0.05, 0.24);
    }, 95);
  }

  public playHitmarker(isCenter: boolean): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isCenter ? 2250 : 1750, now);
    osc.frequency.exponentialRampToValueAtTime(isCenter ? 1320 : 980, now + 0.04);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isCenter ? 0.28 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playBlocked(): void {
    this.playMetallicClick(2400, 900, 0.06, 0.18);
  }

  private playMetallicClick(startHz: number, endHz: number, dur: number, volume: number): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.01);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }
}

export const soundEngine = new SoundEngine();

export function triggerHaptics(pattern: number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore haptics errors on unsupported devices
    }
  }
}
