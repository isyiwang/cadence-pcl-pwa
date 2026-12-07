/**
 * Timestamp-anchored timers for Cadence PWA:
 * 1) Floating Rest Timer (auto-triggered on set check-off, survives screen lock)
 * 2) Guided Cycling Interval Timer (audio cues, zone/RPM prompts, Wake Lock)
 */

import { audioEngine } from './audio.js';

export function formatMMSS(totalSec) {
  const s = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Floating Rest Timer Controller
 */
export class RestTimerController {
  constructor(onChange) {
    this.onChange = onChange;
    this.visible = false;
    this.expanded = false;
    this.running = false;
    this.finished = false;
    this.totalSec = 90;
    this.remainingMs = 90000;
    this.endAt = null;
    this.label = 'Rest';
    this._raf = null;
  }

  getState() {
    const remMs = this.running && this.endAt ? Math.max(0, this.endAt - Date.now()) : this.remainingMs;
    const remSec = Math.ceil(remMs / 1000);
    const pct = this.totalSec > 0 ? Math.min(100, Math.max(0, ((this.totalSec * 1000 - remMs) / (this.totalSec * 1000)) * 100)) : 100;
    return {
      visible: this.visible,
      expanded: this.expanded,
      running: this.running,
      finished: this.finished,
      totalSec: this.totalSec,
      remainingSec: remSec,
      formatted: formatMMSS(remSec),
      progressPct: pct,
      label: this.label,
    };
  }

  start(seconds = 90, label = 'Rest') {
    audioEngine.unlock();
    this.totalSec = Math.max(15, Math.round(seconds));
    this.remainingMs = this.totalSec * 1000;
    this.endAt = Date.now() + this.remainingMs;
    this.label = label;
    this.visible = true;
    this.running = true;
    this.finished = false;
    this._scheduleTick();
    this._emit();
  }

  togglePause() {
    if (!this.visible) return;
    if (this.finished) {
      this.start(this.totalSec, this.label);
      return;
    }
    if (this.running) {
      this.remainingMs = Math.max(0, this.endAt - Date.now());
      this.running = false;
      this.endAt = null;
      this._clearTick();
    } else {
      audioEngine.unlock();
      this.endAt = Date.now() + this.remainingMs;
      this.running = true;
      this._scheduleTick();
    }
    this._emit();
  }

  adjust(deltaSec) {
    if (!this.visible) return;
    const currentMs = this.running && this.endAt ? Math.max(0, this.endAt - Date.now()) : this.remainingMs;
    const nextMs = Math.max(5000, currentMs + deltaSec * 1000);
    this.remainingMs = nextMs;
    this.totalSec = Math.max(this.totalSec, Math.ceil(nextMs / 1000));
    if (this.running) {
      this.endAt = Date.now() + nextMs;
    }
    this.finished = false;
    this._emit();
  }

  setPreset(seconds) {
    this.start(seconds, this.label);
  }

  toggleExpanded() {
    this.expanded = !this.expanded;
    this._emit();
  }

  dismiss() {
    this.running = false;
    this.visible = false;
    this.expanded = false;
    this.finished = false;
    this.endAt = null;
    this._clearTick();
    this._emit();
  }

  _scheduleTick() {
    this._clearTick();
    this._raf = window.setInterval(() => {
      if (!this.running || !this.endAt) return;
      const rem = this.endAt - Date.now();
      if (rem <= 0) {
        this.remainingMs = 0;
        this.running = false;
        this.finished = true;
        this.endAt = null;
        this._clearTick();
        audioEngine.playRestComplete();
      }
      this._emit();
    }, 200);
  }

  _clearTick() {
    if (this._raf) {
      window.clearInterval(this._raf);
      this._raf = null;
    }
  }

  _emit() {
    this.onChange(this.getState());
  }
}

/**
 * Guided Cycling Interval Timer Controller
 */
export class CyclingIntervalController {
  constructor(onChange, onComplete) {
    this.onChange = onChange;
    this.onComplete = onComplete;
    this.dayKey = null;
    this.intervals = [];
    this.blockIndex = 0;
    this.blockRemainingMs = 0;
    this.blockEndAt = null;
    this.running = false;
    this.finished = false;
    this.open = false;
    this._lastCountdownPipSec = null;
    this._timerId = null;
    this._wakeLock = null;
  }

  load(dayObj) {
    if (!dayObj || dayObj.type !== 'cycling') return;
    if (this.dayKey === dayObj.dayKey && this.intervals.length === dayObj.intervals.length) {
      return;
    }
    this.stopAndReset(dayObj);
  }

  stopAndReset(dayObj) {
    this._clearTick();
    this._releaseWakeLock();
    this.dayKey = dayObj.dayKey;
    this.intervals = dayObj.intervals || [];
    this.blockIndex = 0;
    this.blockRemainingMs = (this.intervals[0]?.durationSec || 60) * 1000;
    this.blockEndAt = null;
    this.running = false;
    this.finished = false;
    this._lastCountdownPipSec = null;
    this._emit();
  }

  setOpen(isOpen) {
    this.open = Boolean(isOpen);
    this._emit();
  }

  getState() {
    const totalSec = this.intervals.reduce((a, b) => a + b.durationSec, 0);
    const currentBlock = this.intervals[this.blockIndex] || null;
    const nextBlock = this.intervals[this.blockIndex + 1] || null;

    const remMs =
      this.running && this.blockEndAt
        ? Math.max(0, this.blockEndAt - Date.now())
        : this.blockRemainingMs;
    const remSec = Math.ceil(remMs / 1000);

    const priorSec = this.intervals
      .slice(0, this.blockIndex)
      .reduce((a, b) => a + b.durationSec, 0);
    const currentElapsedSec = currentBlock
      ? Math.max(0, currentBlock.durationSec - remMs / 1000)
      : 0;
    const totalElapsedSec = this.finished ? totalSec : priorSec + currentElapsedSec;
    const totalRemainingSec = Math.max(0, totalSec - totalElapsedSec);

    const blockPct = currentBlock
      ? Math.min(100, Math.max(0, (currentElapsedSec / currentBlock.durationSec) * 100))
      : 100;
    const overallPct =
      totalSec > 0 ? Math.min(100, Math.max(0, (totalElapsedSec / totalSec) * 100)) : 0;

    return {
      open: this.open,
      dayKey: this.dayKey,
      running: this.running,
      finished: this.finished,
      intervals: this.intervals,
      blockIndex: this.blockIndex,
      currentBlock,
      nextBlock,
      blockRemainingSec: remSec,
      blockFormatted: formatMMSS(remSec),
      totalRemainingFormatted: formatMMSS(totalRemainingSec),
      totalElapsedFormatted: formatMMSS(totalElapsedSec),
      blockPct,
      overallPct,
    };
  }

  togglePlay() {
    if (!this.intervals.length) return;
    if (this.finished) {
      this.restart();
      this.togglePlay();
      return;
    }

    if (this.running) {
      this.blockRemainingMs = Math.max(0, this.blockEndAt - Date.now());
      this.blockEndAt = null;
      this.running = false;
      this._clearTick();
      this._releaseWakeLock();
    } else {
      audioEngine.unlock();
      // Cue start if beginning at full first block
      if (
        this.blockIndex === 0 &&
        this.blockRemainingMs === this.intervals[0].durationSec * 1000
      ) {
        audioEngine.playIntervalUp();
      }
      this.blockEndAt = Date.now() + this.blockRemainingMs;
      this.running = true;
      this._requestWakeLock();
      this._scheduleTick();
    }
    this._emit();
  }

  jumpToBlock(index, playCue = true) {
    if (!this.intervals.length) return;
    const clamped = Math.max(0, Math.min(this.intervals.length - 1, index));
    this.blockIndex = clamped;
    this.blockRemainingMs = this.intervals[clamped].durationSec * 1000;
    this.finished = false;
    this._lastCountdownPipSec = null;
    if (this.running) {
      this.blockEndAt = Date.now() + this.blockRemainingMs;
      if (playCue) this._playBlockCue(this.intervals[clamped]);
    }
    this._emit();
  }

  nextBlock() {
    if (this.blockIndex < this.intervals.length - 1) {
      this.jumpToBlock(this.blockIndex + 1, true);
    }
  }

  prevBlock() {
    // If more than 5s into block, restart current block; else go previous
    const cur = this.intervals[this.blockIndex];
    const remMs = this.running && this.blockEndAt ? this.blockEndAt - Date.now() : this.blockRemainingMs;
    if (cur && cur.durationSec * 1000 - remMs > 5000) {
      this.jumpToBlock(this.blockIndex, false);
    } else if (this.blockIndex > 0) {
      this.jumpToBlock(this.blockIndex - 1, false);
    }
  }

  restart() {
    this._clearTick();
    this._releaseWakeLock();
    this.running = false;
    this.finished = false;
    this.blockIndex = 0;
    this.blockRemainingMs = (this.intervals[0]?.durationSec || 60) * 1000;
    this.blockEndAt = null;
    this._lastCountdownPipSec = null;
    this._emit();
  }

  _playBlockCue(block) {
    if (!block) return;
    if (block.kind === 'work') {
      audioEngine.playIntervalUp();
    } else {
      audioEngine.playIntervalDown();
    }
  }

  _scheduleTick() {
    this._clearTick();
    this._timerId = window.setInterval(() => {
      if (!this.running || !this.blockEndAt) return;
      const now = Date.now();
      let rem = this.blockEndAt - now;

      // 3-2-1 countdown audio pips before transition
      const remCeil = Math.ceil(rem / 1000);
      if (remCeil >= 1 && remCeil <= 3 && this._lastCountdownPipSec !== remCeil) {
        this._lastCountdownPipSec = remCeil;
        audioEngine.playCountdownPip();
      }

      // Advance block(s) accurately even if app was backgrounded
      while (rem <= 0) {
        if (this.blockIndex < this.intervals.length - 1) {
          this.blockIndex++;
          const next = this.intervals[this.blockIndex];
          this.blockEndAt += next.durationSec * 1000;
          rem = this.blockEndAt - now;
          this._lastCountdownPipSec = null;
          this._playBlockCue(next);
        } else {
          // Ride complete!
          this.running = false;
          this.finished = true;
          this.blockRemainingMs = 0;
          this.blockEndAt = null;
          this._clearTick();
          this._releaseWakeLock();
          audioEngine.playWorkoutComplete();
          if (this.onComplete) this.onComplete(this.dayKey);
          break;
        }
      }

      this._emit();
    }, 200);
  }

  _clearTick() {
    if (this._timerId) {
      window.clearInterval(this._timerId);
      this._timerId = null;
    }
  }

  async _requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !this._wakeLock) {
        this._wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Wake lock optional
    }
  }

  async _releaseWakeLock() {
    try {
      if (this._wakeLock) {
        await this._wakeLock.release();
        this._wakeLock = null;
      }
    } catch {
      this._wakeLock = null;
    }
  }

  _emit() {
    this.onChange(this.getState());
  }
}
