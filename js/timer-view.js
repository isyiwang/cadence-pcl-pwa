/**
 * In-place DOM renderers for live ticking timers (Floating Rest Timer & Cycling Interval Player).
 *
 * Why this exists:
 * Timers tick at 4-5 Hz (every 200-250ms). Rewriting parent `.innerHTML` on each tick destroys
 * and recreates the animated container node (`.floating-rest` / `.interval-player`), causing
 * CSS entrance animations (`restSlideUp` / `viewFadeSlide`) to restart continuously (flashing,
 * jittering, stuck mid-opacity) and dropping taps on timer buttons mid-click.
 *
 * These functions mount the container ONCE and patch only changed child nodes in place.
 */

import { formatMMSS } from './timers.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildRestActionsHTML(finished, running) {
  if (finished) {
    return `
      <button class="rest-pill-btn" data-rest-action="restart" type="button">Again</button>
      <button class="rest-pill-btn" data-rest-action="dismiss" type="button" aria-label="Dismiss rest timer">✕</button>
    `;
  }
  return `
    <button class="rest-pill-btn mono" data-rest-action="minus15" type="button">-15s</button>
    <button class="rest-pill-btn mono" data-rest-action="plus15" type="button">+15s</button>
    <button class="rest-pill-btn" data-rest-action="pause" type="button">${running ? 'Pause' : 'Play'}</button>
    <button class="rest-pill-btn" data-rest-action="dismiss" type="button" aria-label="Dismiss rest timer">✕</button>
  `;
}

function buildRestPresetsHTML() {
  return `
    <div class="rest-expanded-row">
      <span style="font-size:11px;color:rgba(255,255,255,0.7);font-weight:600;">Presets</span>
      <div style="display:flex;gap:6px;">
        ${[45, 60, 90, 120]
          .map((sec) => `<button class="rest-pill-btn mono" data-rest-preset="${sec}" type="button">${sec}s</button>`)
          .join('')}
      </div>
    </div>
  `;
}

/**
 * Mounts or patches the Floating Rest Timer in place without restarting its entrance animation.
 * @param {Element} rootEl
 * @param {object} rs - RestTimerController state
 * @param {Element|null} [restBtn] - optional header button to toggle `.active`
 * @returns {{ mounted: boolean, reused: boolean }}
 */
export function updateFloatingRestTimerDOM(rootEl, rs, restBtn = null) {
  if (restBtn) restBtn.classList.toggle('active', Boolean(rs.visible));
  if (!rootEl) return { mounted: false, reused: false };

  if (!rs.visible) {
    if (rootEl.innerHTML !== '') rootEl.innerHTML = '';
    return { mounted: false, reused: false };
  }

  let card = rootEl.querySelector('.floating-rest');
  const reused = Boolean(card);

  if (!card) {
    rootEl.innerHTML = `
      <div class="floating-rest" role="region" aria-label="Floating Rest Timer">
        <div class="rest-bar-top">
          <div class="rest-left" data-rest-action="toggle-expand">
            <div class="rest-time" data-rest-time></div>
            <div>
              <div style="font-size:12.5px;font-weight:700;line-height:1.2;" data-rest-label></div>
              <div class="rest-meta" data-rest-meta></div>
            </div>
          </div>
          <div class="rest-quick-actions" data-rest-actions data-mode=""></div>
        </div>
        <div class="rest-progress-thin"><div data-rest-progress></div></div>
        <div data-rest-expanded data-open="false"></div>
      </div>
    `;
    card = rootEl.querySelector('.floating-rest');
  }

  const finished = Boolean(rs.finished);
  const running = Boolean(rs.running);
  const expanded = Boolean(rs.expanded);

  card.classList.toggle('finished', finished);

  const timeEl = card.querySelector('[data-rest-time]');
  const nextTime = finished ? 'GO!' : rs.formatted;
  if (timeEl && timeEl.textContent !== nextTime) {
    timeEl.textContent = nextTime;
  }

  const labelEl = card.querySelector('[data-rest-label]');
  const nextLabel = String(rs.label ?? 'Rest');
  if (labelEl && labelEl.textContent !== nextLabel) {
    labelEl.textContent = nextLabel;
  }

  const metaEl = card.querySelector('[data-rest-meta]');
  const nextMeta = finished
    ? 'Rest complete · tap to close'
    : expanded
    ? 'Tap to collapse'
    : 'Tap for presets';
  if (metaEl && metaEl.textContent !== nextMeta) {
    metaEl.textContent = nextMeta;
  }

  const progressEl = card.querySelector('[data-rest-progress]');
  const nextWidth = `${Number(rs.progressPct || 0).toFixed(1)}%`;
  if (progressEl && progressEl.style.width !== nextWidth) {
    progressEl.style.width = nextWidth;
  }

  const actionsEl = card.querySelector('[data-rest-actions]');
  if (actionsEl) {
    const mode = finished ? 'finished' : 'active';
    if (actionsEl.dataset.mode !== mode) {
      actionsEl.dataset.mode = mode;
      actionsEl.innerHTML = buildRestActionsHTML(finished, running);
    } else if (!finished) {
      const pauseBtn = actionsEl.querySelector('[data-rest-action="pause"]');
      const nextPauseLabel = running ? 'Pause' : 'Play';
      if (pauseBtn && pauseBtn.textContent !== nextPauseLabel) {
        pauseBtn.textContent = nextPauseLabel;
      }
    }
  }

  const expandedEl = card.querySelector('[data-rest-expanded]');
  if (expandedEl) {
    const openFlag = expanded ? 'true' : 'false';
    if (expandedEl.dataset.open !== openFlag) {
      expandedEl.dataset.open = openFlag;
      expandedEl.innerHTML = expanded ? buildRestPresetsHTML() : '';
    }
  }

  return { mounted: true, reused };
}

/**
 * Mounts or patches the Guided Cycling Interval Player in place without restarting animations.
 * @param {Element} mountEl
 * @param {object} day - plan day object (type === 'cycling')
 * @param {object} ts - CyclingIntervalController state
 * @param {boolean} isAudioOn
 * @returns {{ open: boolean, reused: boolean }}
 */
export function updateIntervalPlayerDOM(mountEl, day, ts, isAudioOn) {
  if (!mountEl || !day || day.type !== 'cycling') {
    return { open: false, reused: false };
  }

  if (!ts.open) {
    const existingClosed = mountEl.querySelector('[data-interval-closed]');
    if (existingClosed && existingClosed.dataset.dayKey === day.dayKey) {
      return { open: false, reused: true };
    }
    mountEl.innerHTML = `
      <div class="card card-tight" data-interval-closed data-day-key="${esc(day.dayKey)}">
        <div class="row-between" style="margin-bottom:10px;">
          <div>
            <div class="section-label" style="margin-bottom:2px;">Guided Cycling Timer</div>
            <div class="small muted">${day.intervals.length} blocks · Web Audio transition cues</div>
          </div>
          <span class="meta-chip mono">${day.durationMin}m</span>
        </div>
        <button class="primary-btn cobalt-btn" id="open-interval-timer-btn" data-interval-action="open" type="button">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
          <span>Launch Guided Interval Timer</span>
        </button>
        <div class="interval-timeline" style="margin-top:10px;">
          ${day.intervals
            .map(
              (blk, i) => `
              <div class="timeline-row" style="cursor:default;">
                <div class="timeline-left">
                  <span class="timeline-title">${i + 1}. ${esc(blk.label)}</span>
                  <span class="timeline-meta">${esc(blk.zone)} · ${esc(blk.rpm)} RPM</span>
                </div>
                <span class="timeline-dur">${Math.round(blk.durationSec / 60)}m</span>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `;
    return { open: false, reused: false };
  }

  const cur = ts.currentBlock;
  if (!cur) return { open: true, reused: false };

  let player = mountEl.querySelector('.interval-player');
  const reused = Boolean(player && player.dataset.dayKey === day.dayKey);

  if (!reused) {
    mountEl.innerHTML = `
      <section class="interval-player" data-day-key="${esc(day.dayKey)}" aria-label="Guided Cycling Interval Timer">
        <div class="interval-top">
          <span class="zone-badge" data-interval-zone></span>
          <div style="display:flex;align-items:center;gap:4px;">
            <button class="text-action-btn" data-interval-action="toggle-audio" type="button"></button>
            <button class="text-action-btn" data-interval-action="restart" type="button">Reset</button>
            <button class="text-action-btn" data-interval-action="close" type="button">Hide</button>
          </div>
        </div>

        <div class="interval-clock-wrap">
          <div class="interval-block-name" data-interval-block-name></div>
          <div class="interval-clock" data-interval-clock></div>
          <div class="interval-targets">
            <span>Cadence <strong class="mono" data-interval-rpm></strong></span>
            <span>·</span>
            <span>Left <strong class="mono" data-interval-remaining></strong></span>
          </div>
        </div>

        <div class="ink-progress-track" style="margin:0;">
          <div class="ink-progress-fill" data-interval-progress></div>
        </div>

        <div class="interval-cue-box" data-interval-cue></div>

        <div class="interval-controls">
          <button class="ctrl-square" data-interval-action="prev" type="button" aria-label="Previous Interval">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line></svg>
          </button>
          <button class="primary-btn cobalt-btn" data-interval-action="play-pause" type="button"></button>
          <button class="ctrl-square" data-interval-action="next" type="button" aria-label="Next Interval">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line></svg>
          </button>
        </div>

        <div class="interval-next-hint">
          <span data-interval-block-stats></span>
          <span data-interval-next-label></span>
        </div>

        <div class="interval-timeline" data-interval-timeline>
          ${ts.intervals
            .map(
              (blk, i) => `
                <button class="timeline-row" data-interval-jump="${i}" type="button">
                  <div class="timeline-left">
                    <span class="timeline-title">${i + 1}. ${esc(blk.label)}</span>
                    <span class="timeline-meta">${esc(blk.zone)} · ${esc(blk.rpm)} RPM · RPE ${esc(blk.rpe)}</span>
                  </div>
                  <span class="timeline-dur">${formatMMSS(blk.durationSec)}</span>
                </button>
              `
            )
            .join('')}
        </div>
      </section>
    `;
    player = mountEl.querySelector('.interval-player');
  }

  const finished = Boolean(ts.finished);

  const zoneEl = player.querySelector('[data-interval-zone]');
  if (zoneEl) {
    const nextZoneClass = `zone-badge ${cur.kind || ''}`.trim();
    if (zoneEl.className !== nextZoneClass) zoneEl.className = nextZoneClass;
    const nextZoneText = `${cur.zone} · RPE ${cur.rpe}`;
    if (zoneEl.textContent !== nextZoneText) zoneEl.textContent = nextZoneText;
  }

  const audioBtn = player.querySelector('[data-interval-action="toggle-audio"]');
  const nextAudioText = isAudioOn ? 'Audio On' : 'Muted';
  if (audioBtn && audioBtn.textContent !== nextAudioText) {
    audioBtn.textContent = nextAudioText;
  }

  const blockNameEl = player.querySelector('[data-interval-block-name]');
  const nextBlockName = finished ? 'Ride Complete' : cur.label;
  if (blockNameEl && blockNameEl.textContent !== nextBlockName) {
    blockNameEl.textContent = nextBlockName;
  }

  const clockEl = player.querySelector('[data-interval-clock]');
  const nextClock = finished ? '00:00' : ts.blockFormatted;
  if (clockEl && clockEl.textContent !== nextClock) {
    clockEl.textContent = nextClock;
  }

  const rpmEl = player.querySelector('[data-interval-rpm]');
  const nextRpm = `${cur.rpm} RPM`;
  if (rpmEl && rpmEl.textContent !== nextRpm) {
    rpmEl.textContent = nextRpm;
  }

  const remEl = player.querySelector('[data-interval-remaining]');
  if (remEl && remEl.textContent !== ts.totalRemainingFormatted) {
    remEl.textContent = ts.totalRemainingFormatted;
  }

  const progEl = player.querySelector('[data-interval-progress]');
  const nextProgWidth = `${Number(ts.blockPct || 0).toFixed(1)}%`;
  if (progEl && progEl.style.width !== nextProgWidth) {
    progEl.style.width = nextProgWidth;
  }

  const cueEl = player.querySelector('[data-interval-cue]');
  const nextCue = finished
    ? 'Great spin! Hydrate, stretch quads lightly, and check off your ride below.'
    : cur.cue;
  if (cueEl && cueEl.textContent !== nextCue) {
    cueEl.textContent = nextCue;
  }

  const playBtn = player.querySelector('[data-interval-action="play-pause"]');
  const nextPlayLabel = finished
    ? 'Restart Ride Timer'
    : ts.running
    ? 'Pause Interval'
    : 'Start Interval';
  if (playBtn && playBtn.textContent !== nextPlayLabel) {
    playBtn.textContent = nextPlayLabel;
  }

  const statsEl = player.querySelector('[data-interval-block-stats]');
  const nextStats = `Block ${ts.blockIndex + 1}/${ts.intervals.length} · ${Number(ts.overallPct || 0).toFixed(0)}%`;
  if (statsEl && statsEl.textContent !== nextStats) {
    statsEl.textContent = nextStats;
  }

  const nextLblEl = player.querySelector('[data-interval-next-label]');
  const nextLbl = ts.nextBlock
    ? `Next: ${ts.nextBlock.label} (${Math.round(ts.nextBlock.durationSec / 60)}m)`
    : 'Final Block';
  if (nextLblEl && nextLblEl.textContent !== nextLbl) {
    nextLblEl.textContent = nextLbl;
  }

  const rows = player.querySelectorAll('[data-interval-jump]');
  rows.forEach((row, i) => {
    const isCurrent = i === ts.blockIndex && !finished;
    const isPast = i < ts.blockIndex || finished;
    row.classList.toggle('current', isCurrent);
    row.classList.toggle('past', isPast);
  });

  return { open: true, reused };
}
