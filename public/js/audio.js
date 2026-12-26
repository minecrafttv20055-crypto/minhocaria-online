// Minhocaria Online — efeitos sonoros sintetizados via WebAudio (sem arquivos).
// Começa após gesto do usuário (unlock). Mudo persistido em localStorage.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    try { this.muted = localStorage.getItem('minhocaria.muted') === '1'; } catch (e) { /* sem storage */ }
    this._last = Object.create(null);
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      // compressor leve para explosões simultâneas não estourarem
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 6;
      this.master.connect(comp); comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = !!m;
    try { localStorage.setItem('minhocaria.muted', this.muted ? '1' : '0'); } catch (e) { /* ok */ }
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  _noiseBuf() {
    if (!this._nb) {
      const len = this.ctx.sampleRate * 1.2;
      this._nb = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._nb.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._nb;
  }

  _noise(dur, { type = 'lowpass', f0 = 1200, f1 = 120, q = 0.7, gain = 0.8, delay = 0 } = {}) {
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuf();
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t0);
    flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t0, Math.random() * 0.4); src.stop(t0 + dur + 0.05);
  }

  _tone(freq, dur, { type = 'sine', f1 = null, gain = 0.3, delay = 0, attack = 0.008 } = {}) {
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  play(name) {
    if (!this.ctx || this.muted || !name) return;
    // limita repetição do mesmo som (evita metralhadora de nós)
    const now = performance.now();
    const minGap = name === 'shoot' ? 70 : 45;
    if (this._last[name] && now - this._last[name] < minGap) return;
    this._last[name] = now;
    const n = String(name).toLowerCase();
    try {
      if (n.includes('boom') || n.includes('explos') || n.includes('banana') || n.includes('holy')) {
        this._noise(0.75, { f0: 2400, f1: 55, gain: 1.0 });
        this._tone(95, 0.6, { type: 'sine', f1: 34, gain: 0.85 });
        this._noise(0.28, { type: 'highpass', f0: 1800, f1: 4000, gain: 0.22 });
      } else if (n.includes('splash') || n.includes('water') || n.includes('agua')) {
        this._noise(0.55, { type: 'bandpass', f0: 500, f1: 1600, q: 1.1, gain: 0.6 });
        this._noise(0.4, { type: 'lowpass', f0: 900, f1: 220, gain: 0.4, delay: 0.05 });
      } else if (n.includes('shoot') || n.includes('shot') || n.includes('fire') || n.includes('tiro')) {
        this._noise(0.16, { type: 'highpass', f0: 900, f1: 2600, gain: 0.55 });
        this._tone(220, 0.13, { type: 'square', f1: 70, gain: 0.22 });
      } else if (n.includes('bazooka') || n.includes('rocket') || n.includes('launch')) {
        this._noise(0.5, { type: 'bandpass', f0: 400, f1: 2400, q: 1.4, gain: 0.55 });
      } else if (n.includes('jump') || n.includes('pulo')) {
        this._tone(300, 0.22, { type: 'sine', f1: 720, gain: 0.3 });
      } else if (n.includes('pickup') || n.includes('crate') || n.includes('coleta') || n.includes('craft')) {
        [660, 880, 1320].forEach((f, i) => this._tone(f, 0.16, { type: 'triangle', gain: 0.32, delay: i * 0.07 }));
      } else if (n.includes('turn') || n.includes('turno')) {
        this._tone(880, 0.16, { type: 'triangle', gain: 0.34 });
        this._tone(1174, 0.24, { type: 'triangle', gain: 0.34, delay: 0.11 });
      } else if (n.includes('hurt') || n.includes('damage') || n.includes('dano') || n.includes('ouch')) {
        this._tone(620, 0.2, { type: 'sawtooth', f1: 240, gain: 0.26 });
        this._tone(930, 0.16, { type: 'square', f1: 420, gain: 0.14, delay: 0.02 });
      } else if (n.includes('die') || n.includes('death') || n.includes('morte')) {
        this._tone(520, 0.7, { type: 'triangle', f1: 110, gain: 0.34 });
      } else if (n.includes('victory') || n.includes('win') || n.includes('vitoria')) {
        [523, 659, 784, 1046, 784, 1046].forEach((f, i) =>
          this._tone(f, 0.34, { type: 'triangle', gain: 0.36, delay: i * 0.15 }));
      } else if (n.includes('alert') || n.includes('tick') || n.includes('time')) {
        this._tone(1180, 0.1, { type: 'square', gain: 0.18 });
      } else if (n.includes('sheep') || n.includes('carneiro')) {
        // "béé" com vibrato
        const ctx = this.ctx, t0 = ctx.currentTime;
        const osc = ctx.createOscillator(); osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(340, t0);
        const lfo = ctx.createOscillator(); lfo.frequency.value = 26;
        const lg = ctx.createGain(); lg.gain.value = 42;
        lfo.connect(lg); lg.connect(osc.frequency);
        const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = 900; flt.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
        osc.connect(flt); flt.connect(g); g.connect(this.master);
        osc.start(t0); lfo.start(t0); osc.stop(t0 + 0.46); lfo.stop(t0 + 0.46);
      } else if (n.includes('lacaio')) {
        // guinchinhos das criaturinhas (soltar e pular)
        this._tone(880 + Math.random() * 420, 0.14, { type: 'triangle', f1: 1500, gain: 0.16 });
        if (n === 'lacaios') [0.09, 0.18, 0.27].forEach((d, i) =>
          this._tone(760 + i * 190, 0.13, { type: 'triangle', f1: 1400, gain: 0.14, delay: d }));
      } else if (n.includes('teleport')) {
        this._tone(240, 0.42, { type: 'sine', f1: 1900, gain: 0.3 });
        this._tone(1900, 0.3, { type: 'sine', f1: 480, gain: 0.18, delay: 0.16 });
      } else if (n.includes('splat') || n.includes('pie') || n.includes('torta')) {
        this._noise(0.2, { type: 'lowpass', f0: 700, f1: 140, gain: 0.6 });
      } else if (n.includes('select') || n.includes('click')) {
        this._tone(740, 0.07, { type: 'triangle', gain: 0.2 });
      } else if (n.includes('error') || n.includes('denied')) {
        this._tone(196, 0.22, { type: 'square', gain: 0.2 });
        this._tone(165, 0.3, { type: 'square', gain: 0.2, delay: 0.13 });
      }
    } catch (e) { /* áudio nunca pode quebrar o jogo */ }
  }
}
