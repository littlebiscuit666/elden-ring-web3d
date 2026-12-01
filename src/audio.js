// Procedural Web Audio API sound synthesizer for Souls-like combat feedback

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _playNoise({ duration = 0.2, filterFreq = 800, filterType = 'bandpass', q = 1.5, gain = 0.25, endFreq = null }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);
    if (endFreq !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);
    }
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + duration);
  }

  _playTone({ freq = 220, endFreq = 110, type = 'sine', duration = 0.2, gain = 0.2, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playRoll() {
    this._playNoise({ duration: 0.26, filterFreq: 520, endFreq: 180, filterType: 'lowpass', q: 1.0, gain: 0.28 });
    this._playTone({ freq: 130, endFreq: 70, type: 'triangle', duration: 0.14, gain: 0.12 });
  }

  playSlash(heavy = false) {
    if (heavy) {
      this._playNoise({ duration: 0.34, filterFreq: 900, endFreq: 240, filterType: 'bandpass', q: 1.2, gain: 0.35 });
      this._playTone({ freq: 180, endFreq: 65, type: 'sawtooth', duration: 0.22, gain: 0.12 });
    } else {
      this._playNoise({ duration: 0.18, filterFreq: 1600, endFreq: 420, filterType: 'bandpass', q: 1.4, gain: 0.25 });
    }
  }

  playHit(heavy = false) {
    this._playNoise({ duration: heavy ? 0.28 : 0.15, filterFreq: 1200, endFreq: 200, filterType: 'lowpass', gain: heavy ? 0.45 : 0.3 });
    this._playTone({ freq: heavy ? 140 : 190, endFreq: 45, type: 'triangle', duration: heavy ? 0.24 : 0.14, gain: heavy ? 0.35 : 0.22 });
    // Metallic ring
    this._playTone({ freq: heavy ? 880 : 1120, endFreq: 620, type: 'sine', duration: 0.16, gain: 0.08 });
  }

  playIframeDodge() {
    // Subtle airy crystalline chime when dodging cleanly through a hitbox
    this._playTone({ freq: 740, endFreq: 1180, type: 'sine', duration: 0.18, gain: 0.12 });
    this._playTone({ freq: 1110, endFreq: 1480, type: 'sine', duration: 0.22, gain: 0.08, delay: 0.03 });
  }

  playPlayerHurt() {
    this._playNoise({ duration: 0.25, filterFreq: 600, endFreq: 120, filterType: 'lowpass', gain: 0.45 });
    this._playTone({ freq: 110, endFreq: 38, type: 'sawtooth', duration: 0.28, gain: 0.28 });
  }

  playBossTelegraph() {
    // Ominous metallic glint warning
    this._playTone({ freq: 520, endFreq: 780, type: 'sine', duration: 0.25, gain: 0.1 });
    this._playTone({ freq: 260, endFreq: 220, type: 'triangle', duration: 0.3, gain: 0.09 });
  }

  playBossSlam() {
    this._playNoise({ duration: 0.55, filterFreq: 360, endFreq: 60, filterType: 'lowpass', gain: 0.55 });
    this._playTone({ freq: 85, endFreq: 28, type: 'sine', duration: 0.5, gain: 0.45 });
  }

  playStagger() {
    // Deep poise-break resonance
    this._playTone({ freq: 220, endFreq: 110, type: 'sawtooth', duration: 0.45, gain: 0.22 });
    this._playTone({ freq: 660, endFreq: 330, type: 'sine', duration: 0.55, gain: 0.18 });
  }

  playHeal() {
    this._playTone({ freq: 440, endFreq: 660, type: 'sine', duration: 0.22, gain: 0.14 });
    this._playTone({ freq: 554, endFreq: 880, type: 'sine', duration: 0.28, gain: 0.12, delay: 0.08 });
  }

  playPhase2Roar() {
    this._playNoise({ duration: 0.9, filterFreq: 480, endFreq: 140, filterType: 'bandpass', q: 0.9, gain: 0.45 });
    this._playTone({ freq: 120, endFreq: 55, type: 'sawtooth', duration: 0.85, gain: 0.26 });
  }

  playPhase2Charge() {
    this._playNoise({ duration: 0.8, filterFreq: 160, endFreq: 950, filterType: 'bandpass', q: 2.0, gain: 0.28 });
    this._playTone({ freq: 65, endFreq: 195, type: 'sine', duration: 0.78, gain: 0.24 });
    this._playTone({ freq: 130, endFreq: 390, type: 'triangle', duration: 0.75, gain: 0.14, delay: 0.05 });
  }

  playTridentThrust() {
    this._playNoise({ duration: 0.16, filterFreq: 2100, endFreq: 600, filterType: 'bandpass', q: 1.8, gain: 0.3 });
    this._playTone({ freq: 340, endFreq: 120, type: 'sawtooth', duration: 0.14, gain: 0.14 });
  }

  playAbyssWave() {
    this._playNoise({ duration: 0.65, filterFreq: 680, endFreq: 220, filterType: 'lowpass', q: 1.4, gain: 0.42 });
    this._playTone({ freq: 160, endFreq: 52, type: 'sine', duration: 0.6, gain: 0.32 });
    this._playTone({ freq: 320, endFreq: 110, type: 'triangle', duration: 0.5, gain: 0.16, delay: 0.04 });
  }

  playTidalLeap() {
    this._playNoise({ duration: 0.32, filterFreq: 420, endFreq: 1200, filterType: 'bandpass', q: 1.2, gain: 0.32 });
    this._playTone({ freq: 110, endFreq: 260, type: 'triangle', duration: 0.28, gain: 0.2 });
  }

  playDeath() {
    this._playTone({ freq: 130, endFreq: 48, type: 'sine', duration: 1.4, gain: 0.35 });
    this._playTone({ freq: 195, endFreq: 65, type: 'triangle', duration: 1.2, gain: 0.2, delay: 0.1 });
  }

  playVictory() {
    this._playTone({ freq: 220, endFreq: 220, type: 'sine', duration: 1.2, gain: 0.2 });
    this._playTone({ freq: 330, endFreq: 330, type: 'sine', duration: 1.4, gain: 0.18, delay: 0.15 });
    this._playTone({ freq: 440, endFreq: 440, type: 'sine', duration: 1.6, gain: 0.18, delay: 0.3 });
  }
}

export const sound = new SoundEngine();
