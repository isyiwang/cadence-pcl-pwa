/**
 * Web Audio API cue engine for Guided Cycling Intervals & Floating Rest Timer.
 * 100% offline, zero external audio assets, iOS Safari safe unlock.
 */

class CadenceAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  unlock() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    } catch {
      // Audio unavailable in headless or restricted context
    }
  }

  _tone(freq, startOffset, duration, gainPeak = 0.16, type = 'sine') {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime + startOffset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore audio schedule errors
    }
  }

  /** Soft countdown pip (3, 2, 1 seconds before transition) */
  playCountdownPip() {
    this._tone(660, 0, 0.09, 0.11, 'sine');
  }

  /** Rising double chime when entering a Work / Tempo / Climb block */
  playIntervalUp() {
    this._tone(587.33, 0, 0.13, 0.16, 'triangle'); // D5
    this._tone(880.0, 0.14, 0.22, 0.18, 'triangle'); // A5
    this._vibrate([25, 40, 25]);
  }

  /** Warm falling double chime when entering a Recovery / Cooldown block */
  playIntervalDown() {
    this._tone(659.25, 0, 0.14, 0.14, 'sine'); // E5
    this._tone(440.0, 0.16, 0.24, 0.15, 'sine'); // A4
    this._vibrate([30]);
  }

  /** Clean crisp chime when floating rest timer hits 00:00 */
  playRestComplete() {
    this._tone(783.99, 0, 0.12, 0.16, 'sine'); // G5
    this._tone(1046.5, 0.13, 0.26, 0.18, 'sine'); // C6
    this._vibrate([40, 60, 40]);
  }

  /** Celebratory chord when a cycling workout finishes */
  playWorkoutComplete() {
    this._tone(523.25, 0, 0.18, 0.15, 'triangle'); // C5
    this._tone(659.25, 0.12, 0.22, 0.15, 'triangle'); // E5
    this._tone(783.99, 0.24, 0.26, 0.16, 'triangle'); // G5
    this._tone(1046.5, 0.36, 0.42, 0.18, 'triangle'); // C6
    this._vibrate([30, 50, 30, 50, 60]);
  }

  /** Subtle tactile click for set check-off */
  playCheckPop() {
    this._vibrate([12]);
  }

  _vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported browsers
    }
  }
}

export const audioEngine = new CadenceAudio();
