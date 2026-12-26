import type { SurfaceType } from '../types/game';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private enabled = true;
  private started = false;

  public unlock(): void {
    if (this.started || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.started = true;

    // Multi-oscillator engine synth
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.value = 48;
    this.engineOsc2.frequency.value = 96;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.04;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);

    this.engineOsc1.start();
    this.engineOsc2.start();

    // Filtered noise generator for road/tire surface sound (asphalt/concrete/gravel)
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    this.tireFilter = this.ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 500;
    this.tireFilter.Q.value = 0.8;

    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0;

    noise.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.ctx.destination);
    noise.start();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.engineGain && this.tireGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.tireGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  public update(rpm: number, speedKmh: number, surface: SurfaceType, throttle: number): void {
    if (!this.started || !this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const baseFreq = 34 + (rpm / 7200) * 145;
    this.engineOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.06);
    this.engineFilter?.frequency.setTargetAtTime(220 + rpm * 0.08 + throttle * 160, now, 0.06);
    this.engineGain?.gain.setTargetAtTime(0.03 + throttle * 0.055 + (rpm / 7200) * 0.025, now, 0.06);

    // Distinct tire noise profile per surface
    const speedRatio = Math.min(1, speedKmh / 100);
    if (surface === 'gravel') {
      this.tireFilter?.frequency.setTargetAtTime(1450 + speedRatio * 900, now, 0.08);
      this.tireFilter?.Q.setTargetAtTime(1.4, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(speedRatio * 0.095, now, 0.08);
    } else if (surface === 'concrete') {
      this.tireFilter?.frequency.setTargetAtTime(420 + speedRatio * 340, now, 0.08);
      this.tireFilter?.Q.setTargetAtTime(1.1, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(speedRatio * 0.055, now, 0.08);
    } else {
      this.tireFilter?.frequency.setTargetAtTime(640 + speedRatio * 420, now, 0.08);
      this.tireFilter?.Q.setTargetAtTime(0.7, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(speedRatio * 0.04, now, 0.08);
    }
  }

  public playHorn(isNpc = false): void {
    if (!this.started || !this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const freqs = isNpc ? [510, 640] : [415, 520];
    const dur = isNpc ? 0.16 : 0.28;

    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(isNpc ? 0.025 : 0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = f * 2;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur);
    }
  }
}
