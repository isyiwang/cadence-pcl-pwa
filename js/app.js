/**
 * Cadence PWA — Main UI Controller & Reactive Renderer
 * Strictly check-off focused, Crisp Minimalist Light, lbs & miles.
 */

import { BASE_PLAN, EXERCISE_CATALOG, dayKeyToIndex, getDayByKey, indexToDayKey } from './plan.js';
import { store, evaluateKneeStatus, todayISO } from './store.js';
import { audioEngine } from './audio.js';
import { RestTimerController, CyclingIntervalController, formatMMSS } from './timers.js';
import {
  EXAMPLE_PATCH_V1,
  buildCoachSnapshot,
  validateAndPreviewPatch,
} from './sync.js';

// ---------- App UI State ----------
const ui = {
  activeTab: 'today', // 'today' | 'plan' | 'progress' | 'coach'
  planSelectedWeek: 1,
  kneeFormExpanded: false,
  kneeDraftPain: 0,
  kneeDraftSwelling: 'none',
  patchDraftText: '',
  toastTimer: null,
};

// DOM References
const mainEl = document.getElementById('main-content');
const floatingRestRoot = document.getElementById('floating-rest-root');
const headerSubEl = document.getElementById('header-subtitle');
const headerDaysLeftEl = document.getElementById('header-days-left');
const offlineIndicatorEl = document.getElementById('offline-indicator');
const toastEl = document.getElementById('toast');

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (ui.toastTimer) window.clearTimeout(ui.toastTimer);
  ui.toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2400);
}

// ---------- Timers Initialization ----------
const restTimer = new RestTimerController((restState) => {
  renderFloatingRestTimer(restState);
});

const intervalTimer = new CyclingIntervalController(
  (timerState) => {
    renderIntervalPlayerInPlace(timerState);
  },
  (completedDayKey) => {
    showToast('Ride intervals complete — tap Check Off Ride!');
    const dayObj = getDayByKey(store.getPlan(), completedDayKey);
    if (dayObj && ui.activeTab === 'today') {
      renderIntervalPlayerInPlace(intervalTimer.getState());
    }
  }
);

// Initialize audio preference from store
audioEngine.setEnabled(store.state.audioEnabled);

// ---------- Service Worker & Online/Offline ----------
function registerSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore in non-HTTPS/file contexts
      });
    });
  }
}

function updateOnlineBadge() {
  const isOffline = !navigator.onLine;
  offlineIndicatorEl.hidden = !isOffline;
}

window.addEventListener('online', () => {
  updateOnlineBadge();
  showToast('Back online');
});
window.addEventListener('offline', () => {
  updateOnlineBadge();
  showToast('Offline mode active — all workouts cached');
});

// ---------- Header Sync ----------
function renderHeader() {
  const plan = store.getPlan();
  const day = getDayByKey(plan, store.state.selectedDayKey);
  const weekObj = plan.weeks[day.week - 1];
  const stats = store.getProgressStats();

  headerSubEl.textContent = `Week ${day.week} · ${weekObj.phaseShort}`;
  const dLeft = stats.daysToTour;
  headerDaysLeftEl.textContent = dLeft > 0 ? `${dLeft}d` : dLeft === 0 ? 'TODAY' : 'LIVE';

  const restBtn = document.getElementById('header-rest-btn');
  restBtn.classList.toggle('active', restTimer.visible);
}

// ---------- Floating Rest Timer Renderer ----------
function renderFloatingRestTimer(rs) {
  const restBtn = document.getElementById('header-rest-btn');
  if (restBtn) restBtn.classList.toggle('active', rs.visible);

  if (!rs.visible) {
    floatingRestRoot.innerHTML = '';
    return;
  }

  floatingRestRoot.innerHTML = `
    <div class="floating-rest ${rs.finished ? 'finished' : ''}" role="region" aria-label="Floating Rest Timer">
      <div class="rest-bar-top">
        <div class="rest-left" data-rest-action="toggle-expand">
          <div class="rest-time">${rs.finished ? 'GO!' : rs.formatted}</div>
          <div>
            <div style="font-size:12.5px;font-weight:700;line-height:1.2;">${esc(rs.label)}</div>
            <div class="rest-meta">${rs.finished ? 'Rest complete · tap to close' : rs.expanded ? 'Tap to collapse' : 'Tap for presets'}</div>
          </div>
        </div>
        <div class="rest-quick-actions">
          ${
            !rs.finished
              ? `<button class="rest-pill-btn mono" data-rest-action="minus15" type="button">-15s</button>
                 <button class="rest-pill-btn mono" data-rest-action="plus15" type="button">+15s</button>
                 <button class="rest-pill-btn" data-rest-action="pause" type="button">${rs.running ? 'Pause' : 'Play'}</button>`
              : `<button class="rest-pill-btn" data-rest-action="restart" type="button">Again</button>`
          }
          <button class="rest-pill-btn" data-rest-action="dismiss" type="button" aria-label="Dismiss rest timer">✕</button>
        </div>
      </div>
      <div class="rest-progress-thin"><div style="width:${rs.progressPct.toFixed(1)}%"></div></div>
      ${
        rs.expanded
          ? `<div class="rest-expanded-row">
               <span style="font-size:11.5px;color:rgba(255,255,255,0.72);font-weight:600;">Presets</span>
               <div style="display:flex;gap:6px;">
                 ${[45, 60, 90, 120]
                   .map(
                     (sec) =>
                       `<button class="rest-pill-btn mono" data-rest-preset="${sec}" type="button">${sec}s</button>`
                   )
                   .join('')}
               </div>
             </div>`
          : ''
      }
    </div>
  `;
}

floatingRestRoot.addEventListener('click', (e) => {
  const presetBtn = e.target.closest('[data-rest-preset]');
  if (presetBtn) {
    restTimer.setPreset(Number(presetBtn.dataset.restPreset));
    return;
  }
  const btn = e.target.closest('[data-rest-action]');
  if (!btn) return;
  const act = btn.dataset.restAction;
  if (act === 'toggle-expand') restTimer.toggleExpanded();
  else if (act === 'minus15') restTimer.adjust(-15);
  else if (act === 'plus15') restTimer.adjust(15);
  else if (act === 'pause') restTimer.togglePause();
  else if (act === 'restart') restTimer.start(restTimer.totalSec, restTimer.label);
  else if (act === 'dismiss') restTimer.dismiss();
});

// ---------- Guided Cycling Interval Player Renderer ----------
function buildIntervalPlayerHTML(dayObj, ts) {
  const cur = ts.currentBlock;
  if (!cur) return '';
  const isAudioOn = store.state.audioEnabled;

  return `
    <section class="interval-player" aria-label="Guided Cycling Interval Timer">
      <div class="interval-top">
        <span class="zone-badge ${esc(cur.kind)}">${esc(cur.zone)} · RPE ${esc(cur.rpe)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button class="text-action-btn" data-interval-action="toggle-audio" type="button">
            ${isAudioOn ? 'Audio On' : 'Audio Muted'}
          </button>
          <button class="text-action-btn" data-interval-action="restart" type="button">Reset</button>
          <button class="text-action-btn" data-interval-action="close" type="button">Hide</button>
        </div>
      </div>

      <div class="interval-clock-wrap">
        <div class="interval-block-name">${ts.finished ? 'Ride Complete' : esc(cur.label)}</div>
        <div class="interval-clock">${ts.finished ? '00:00' : ts.blockFormatted}</div>
        <div class="interval-targets">
          <span>Cadence <strong class="mono">${esc(cur.rpm)} RPM</strong></span>
          <span>·</span>
          <span>Left <strong class="mono">${ts.totalRemainingFormatted}</strong></span>
        </div>
      </div>

      <div class="progress-track" aria-label="Current interval progress">
        <div class="progress-fill ride" style="width:${ts.blockPct.toFixed(1)}%"></div>
      </div>

      <div class="interval-cue-box">
        ${ts.finished ? 'Great spin! Hydrate, stretch quads lightly, and check off your ride below.' : esc(cur.cue)}
      </div>

      <div class="interval-controls">
        <button class="ctrl-square" data-interval-action="prev" type="button" aria-label="Previous Interval">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line></svg>
        </button>
        <button class="primary-btn ride-btn" data-interval-action="play-pause" type="button">
          ${ts.finished ? 'Restart Ride Timer' : ts.running ? 'Pause Interval' : 'Start Interval'}
        </button>
        <button class="ctrl-square" data-interval-action="next" type="button" aria-label="Next Interval">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line></svg>
        </button>
      </div>

      <div class="interval-next-hint">
        <span>Block ${ts.blockIndex + 1} of ${ts.intervals.length} · Total ${ts.overallPct.toFixed(0)}%</span>
        <span>${ts.nextBlock ? `Next: ${esc(ts.nextBlock.label)} (${Math.round(ts.nextBlock.durationSec / 60)}m)` : 'Final Block'}</span>
      </div>

      <div class="interval-timeline">
        ${ts.intervals
          .map((blk, i) => {
            const cls = i === ts.blockIndex && !ts.finished ? 'current' : i < ts.blockIndex || ts.finished ? 'past' : '';
            return `
              <button class="timeline-row ${cls}" data-interval-jump="${i}" type="button">
                <div class="timeline-left">
                  <span class="timeline-title">${i + 1}. ${esc(blk.label)}</span>
                  <span class="timeline-meta">${esc(blk.zone)} · ${esc(blk.rpm)} RPM · RPE ${esc(blk.rpe)}</span>
                </div>
                <span class="timeline-dur">${formatMMSS(blk.durationSec)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

function renderIntervalPlayerInPlace(ts) {
  const mount = document.getElementById('interval-player-root');
  if (!mount) return;
  const day = getDayByKey(store.getPlan(), store.state.selectedDayKey);
  if (day.type !== 'cycling') return;

  if (!ts.open) {
    mount.innerHTML = `
      <div class="card card-tight">
        <div class="row-between" style="margin-bottom:10px;">
          <div>
            <div class="section-label" style="margin-bottom:2px;">Guided Cycling Timer</div>
            <div class="small muted">${day.intervals.length} structured blocks · Web Audio transition cues</div>
          </div>
          <span class="meta-chip mono">${day.durationMin}m</span>
        </div>
        <button class="primary-btn ride-btn" id="open-interval-timer-btn" data-interval-action="open" type="button">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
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
    return;
  }

  mount.innerHTML = buildIntervalPlayerHTML(day, ts);
}

// ---------- TAB 1: TODAY (Strictly Check-Off Focused) ----------
function renderTodayTab() {
  const plan = store.getPlan();
  const dayKey = store.state.selectedDayKey;
  const day = getDayByKey(plan, dayKey);
  const idx = dayKeyToIndex(dayKey);
  const suggestedKey = store.getTodaySuggestedDayKey();
  const log = store.state.logs[dayKey] || {};

  // Knee Check-In status for today
  const kneeEntry = store.getTodayKneeCheckIn();
  const kneeStatus = evaluateKneeStatus(kneeEntry);
  if (kneeEntry && !ui.kneeFormExpanded) {
    ui.kneeDraftPain = kneeEntry.pain;
    ui.kneeDraftSwelling = kneeEntry.swelling;
  }

  // Compute today's progress bar
  let progressPct = 0;
  let progressLabel = '';
  if (day.type === 'strength') {
    let totalSets = 0;
    let doneSets = 0;
    for (const ex of day.exercises) {
      totalSets += ex.sets;
      const rows = store.getExerciseSets(dayKey, ex);
      doneSets += rows.filter((r) => r.done).length;
    }
    progressPct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
    progressLabel = `${doneSets}/${totalSets} sets`;
  } else {
    progressPct = log.completed ? 100 : 0;
    progressLabel = log.completed ? `${log.actualMiles ?? day.targetMiles} mi logged` : `${day.targetMiles} mi target`;
    intervalTimer.load(day);
  }

  const kneeCardHTML = `
    <section class="card card-tight knee-card" aria-label="PCL Knee Pain and Swelling Check-In">
      <div class="knee-header">
        <div class="knee-title-row">
          <span class="status-dot ${kneeStatus.level}"></span>
          <strong style="font-size:13.5px;">PCL Knee Check-In</strong>
          <span class="knee-status-badge ${kneeStatus.level}">${esc(kneeStatus.shortLabel)}</span>
        </div>
        <button class="text-action-btn" id="toggle-knee-form-btn" data-action="toggle-knee-form" type="button">
          ${ui.kneeFormExpanded ? 'Close' : kneeEntry ? 'Update' : 'Log'}
        </button>
      </div>
      <p class="knee-guidance">${esc(kneeStatus.guidance)}</p>
      ${
        ui.kneeFormExpanded || !kneeEntry
          ? `
        <div class="knee-form">
          <div>
            <div class="section-label" style="margin-bottom:6px;">Pain Level (0 = None · 7+ = High)</div>
            <div class="pain-strip">
              ${[0, 1, 2, 3, 4, 5, 6, 7]
                .map((p) => {
                  const isSel = ui.kneeDraftPain === p;
                  const selCls = isSel
                    ? p <= 2
                      ? 'selected-green'
                      : p <= 4
                      ? 'selected-amber'
                      : 'selected-red'
                    : '';
                  return `<button class="pain-btn ${selCls}" data-knee-pain="${p}" type="button">${p === 7 ? '7+' : p}</button>`;
                })
                .join('')}
            </div>
          </div>
          <div>
            <div class="section-label" style="margin-bottom:6px;">Knee Swelling / Effusion</div>
            <div class="swell-row">
              ${[
                { id: 'none', label: 'None' },
                { id: 'mild', label: 'Mild' },
                { id: 'moderate', label: 'Moderate+' },
              ]
                .map(
                  (s) =>
                    `<button class="seg-btn ${ui.kneeDraftSwelling === s.id ? 'active' : ''}" data-knee-swell="${s.id}" type="button">${s.label}</button>`
                )
                .join('')}
            </div>
          </div>
          <button class="primary-btn" id="save-knee-btn" data-action="save-knee" type="button" style="height:42px;">
            Save Today’s PCL Check-In
          </button>
        </div>
      `
          : ''
      }
    </section>
  `;

  const heroHTML = `
    <section class="card workout-hero" aria-label="Today's Workout Summary">
      <div class="workout-meta-row">
        <span class="category-tag ${day.type}">${esc(day.category)}</span>
        <div class="cap-chips">
          <span class="meta-chip mono">${day.durationMin} min cap</span>
          ${
            day.type === 'cycling'
              ? `<span class="meta-chip mono">${day.targetMiles} mi</span>`
              : `<span class="meta-chip mono">${day.exercises.length} lifts</span>`
          }
        </div>
      </div>

      <div>
        <h2 class="workout-title">${esc(day.title)}</h2>
        <p class="workout-sub">${esc(day.subtitle)}</p>
      </div>

      <div class="pcl-cue-bar">
        <span><strong>PCL Note:</strong> ${esc(day.pclCue)}</span>
      </div>

      ${day.coachNote ? `<div class="coach-note-banner">${esc(day.coachNote)}</div>` : ''}

      <div class="workout-progress-wrap">
        <div class="progress-track">
          <div class="progress-fill ${day.type === 'cycling' ? 'ride' : ''}" style="width:${progressPct}%"></div>
        </div>
        <span class="progress-caption mono">${progressLabel}</span>
      </div>
    </section>
  `;

  let bodyHTML = '';

  if (day.type === 'strength') {
    bodyHTML = `
      <div class="exercise-list">
        ${day.exercises
          .map((ex) => {
            const rows = store.getExerciseSets(dayKey, ex);
            const mem = store.getLastSessionMemory(ex.id, dayKey);
            const allDone = rows.every((r) => r.done);

            return `
              <article class="exercise-card ${allDone ? 'all-done' : ''}" data-ex-id="${esc(ex.id)}">
                <div class="exercise-head">
                  <h3 class="exercise-name">${esc(ex.name)}</h3>
                  <span class="exercise-target mono">${ex.sets} × ${esc(ex.reps)}</span>
                </div>
                <p class="exercise-cue">${esc(ex.cue)}</p>

                <div class="memory-chip ${mem ? '' : 'empty'}">
                  <span>${
                    mem
                      ? `Last (${mem.dayKey}): <strong class="mono">${esc(mem.summary)}</strong>`
                      : 'First session — weights will be remembered automatically'
                  }</span>
                </div>

                <div class="sets-table">
                  <div class="sets-header">
                    <span>Set</span>
                    <span>Weight</span>
                    <span></span>
                    <span>Reps</span>
                    <span>Done</span>
                  </div>
                  ${rows
                    .map(
                      (r) => `
                    <div class="set-row ${r.done ? 'done' : ''}">
                      <span class="set-num mono">${r.setIndex + 1}</span>
                      <div class="set-input-wrap">
                        <input
                          class="set-input"
                          type="number"
                          inputmode="decimal"
                          step="2.5"
                          min="0"
                          placeholder="0"
                          value="${esc(r.lbs)}"
                          aria-label="${esc(ex.name)} set ${r.setIndex + 1} pounds"
                          data-set-input="lbs"
                          data-ex-id="${esc(ex.id)}"
                          data-set-index="${r.setIndex}"
                        />
                        <span class="input-unit">lb</span>
                      </div>
                      <span class="set-sep">×</span>
                      <div class="set-input-wrap">
                        <input
                          class="set-input"
                          type="number"
                          inputmode="numeric"
                          min="1"
                          placeholder="${esc(store.parseDefaultReps(ex.reps))}"
                          value="${esc(r.reps)}"
                          aria-label="${esc(ex.name)} set ${r.setIndex + 1} reps"
                          data-set-input="reps"
                          data-ex-id="${esc(ex.id)}"
                          data-set-index="${r.setIndex}"
                        />
                        <span class="input-unit">rp</span>
                      </div>
                      <button
                        class="check-btn ${r.done ? 'checked' : ''}"
                        type="button"
                        aria-label="Check off ${esc(ex.name)} set ${r.setIndex + 1}"
                        aria-pressed="${r.done}"
                        data-toggle-set="${esc(ex.id)}"
                        data-set-index="${r.setIndex}"
                        data-rest-sec="${ex.restSec}"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      </button>
                    </div>
                  `
                    )
                    .join('')}
                </div>

                <div class="exercise-footer-row">
                  <span class="small muted">${esc(ex.muscle)}</span>
                  <button class="rest-trigger-btn mono" data-start-rest="${ex.restSec}" data-rest-label="${esc(ex.name)}" type="button">
                    Rest ${ex.restSec}s
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  } else {
    const milesVal = log.actualMiles != null ? log.actualMiles : day.targetMiles;
    const rpeVal = log.rpe != null ? log.rpe : 6;
    bodyHTML = `
      <div class="ride-stats-grid">
        <div class="stat-tile">
          <div class="stat-tile-label">Target</div>
          <div class="stat-tile-val mono">${day.targetMiles} mi</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">Zone</div>
          <div class="stat-tile-val">${esc(day.zoneFocus.split('·')[0].trim())}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">Cadence</div>
          <div class="stat-tile-val mono">${esc(day.targetRpm.replace(' RPM', ''))}</div>
        </div>
      </div>

      <div id="interval-player-root"></div>

      <section class="card" aria-label="Check Off Ride">
        <div class="section-label">Ride Check-Off</div>
        <div class="ride-log-row">
          <div>
            <label class="field-label" for="ride-miles-input">Actual Miles (mi)</label>
            <input
              id="ride-miles-input"
              class="field-input mono"
              type="number"
              inputmode="decimal"
              step="0.1"
              min="0"
              value="${esc(milesVal)}"
            />
          </div>
          <div>
            <label class="field-label" for="ride-rpe-input">Avg Effort (RPE 1–10)</label>
            <input
              id="ride-rpe-input"
              class="field-input mono"
              type="number"
              inputmode="numeric"
              min="1"
              max="10"
              value="${esc(rpeVal)}"
            />
          </div>
        </div>
        <button
          id="complete-ride-btn"
          class="primary-btn ${log.completed ? 'done-btn' : ''}"
          data-action="toggle-ride-complete"
          type="button"
        >
          ${log.completed ? `✓ Ride Completed (${milesVal} mi) · Tap to Undo` : `Complete Ride (${milesVal} mi)`}
        </button>
      </section>
    `;
  }

  mainEl.innerHTML = `
    <div class="day-nav-bar">
      <div class="day-nav-controls">
        <button class="day-step-btn" data-action="prev-day" type="button" ${idx <= 0 ? 'disabled' : ''} aria-label="Previous Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </button>
        <div class="day-selector-label">
          W${day.week} · Day ${day.dayOfWeek} <span>(${day.dayName})</span>
        </div>
        <button class="day-step-btn" data-action="next-day" type="button" ${idx >= 83 ? 'disabled' : ''} aria-label="Next Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
        </button>
      </div>
      ${
        dayKey !== suggestedKey
          ? `<button class="today-jump-btn" data-action="jump-today" type="button">Today (${suggestedKey})</button>`
          : `<span class="meta-chip">${day.week === 12 ? 'Taper' : day.week === 4 || day.week === 8 ? 'Deload' : 'On Track'}</span>`
      }
    </div>

    ${kneeCardHTML}
    ${heroHTML}
    ${bodyHTML}
  `;

  if (day.type === 'cycling') {
    renderIntervalPlayerInPlace(intervalTimer.getState());
  }
}

// ---------- TAB 2: 12-WEEK PLAN ----------
function renderPlanTab() {
  const plan = store.getPlan();
  const weekObj = plan.weeks[ui.planSelectedWeek - 1] || plan.weeks[0];
  const stats = store.getProgressStats();
  const wStat = stats.weeklyStats[weekObj.week - 1];

  mainEl.innerHTML = `
    <section class="card card-tight">
      <div class="row-between" style="margin-bottom:8px;">
        <div>
          <div class="section-label" style="margin-bottom:2px;">12-Week Roadmap</div>
          <div style="font-size:15px;font-weight:700;">PCL-Safe PPL + 420-Mi Tour</div>
        </div>
        <span class="meta-chip mono">${plan.meta.totalPlannedMiles} mi prep</span>
      </div>
      <div class="week-chips-scroll" role="tablist" aria-label="Select training week">
        ${plan.weeks
          .map((w) => {
            const ws = stats.weeklyStats[w.week - 1];
            const isComplete = ws.completedDays === 7;
            const active = w.week === ui.planSelectedWeek;
            return `
              <button class="week-chip ${active ? 'active' : ''}" data-select-week="${w.week}" type="button">
                ${isComplete ? '<span class="dot-done"></span>' : ''}
                <span>W${w.week}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </section>

    <section class="card card-tight">
      <div class="row-between">
        <div>
          <div class="section-label" style="margin-bottom:2px;">Phase ${weekObj.phaseId} · ${esc(weekObj.phaseName)}</div>
          <div style="font-size:16px;font-weight:700;">Week ${weekObj.week}: ${esc(weekObj.focus)}</div>
        </div>
        <div style="text-align:right;">
          <div class="mono" style="font-size:14px;font-weight:700;color:var(--ride);">${wStat.loggedMiles}/${weekObj.plannedMiles} mi</div>
          <div class="small muted">${wStat.completedDays}/7 done</div>
        </div>
      </div>
    </section>

    <div class="plan-day-list">
      ${weekObj.days
        .map((d) => {
          const log = store.state.logs[d.dayKey];
          const done = Boolean(log?.completed);
          const selected = d.dayKey === store.state.selectedDayKey;
          return `
            <button class="plan-day-item ${selected ? 'selected' : ''}" data-open-day="${d.dayKey}" type="button">
              <div class="plan-day-left">
                <div class="day-badge ${done ? 'completed' : ''}">
                  <span>${done ? '✓' : d.dayName}</span>
                </div>
                <div style="min-width:0;">
                  <div class="plan-day-title">${esc(d.title)}</div>
                  <div class="plan-day-sub">${esc(d.category)}${d.coachNote ? ' · Coach Note' : ''}</div>
                </div>
              </div>
              <div class="plan-day-right">
                <div class="plan-day-metric">${d.type === 'cycling' ? `${d.targetMiles} mi` : `${d.exercises.length} lifts`}</div>
                <div class="plan-day-dur mono">${d.durationMin} min</div>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

// ---------- TAB 3: PROGRESS & TOUR COUNTDOWN ----------
function renderProgressTab() {
  const stats = store.getProgressStats();
  const knee = store.getKneeSummary();
  const maxWeekMiles = Math.max(...stats.weeklyStats.map((w) => Math.max(w.plannedMiles, w.loggedMiles)), 1);

  // Gather key strength memory entries
  const keyLiftIds = [
    'db_bench_press',
    'chest_supported_row',
    'box_goblet_squat',
    'leg_press_pcl',
    'hip_thrust',
    'lat_pulldown',
  ];
  const liftMemoryRows = keyLiftIds
    .map((id) => ({
      name: EXERCISE_CATALOG[id].name,
      mem: store.getLastSessionMemory(id, null),
    }))
    .filter((item) => item.mem);

  mainEl.innerHTML = `
    <section class="countdown-hero" aria-label="420-Mile Bike Tour Countdown">
      <div class="countdown-top">
        <div>
          <div class="countdown-num">${Math.max(0, stats.daysToTour)}<span style="font-size:18px;font-weight:600;margin-left:4px;">days</span></div>
          <div class="countdown-label">Until 420-Mile Bike Tour (${esc(store.state.tourDate)})</div>
        </div>
        <span class="tour-badge-dark mono">7 × 60 mi</span>
      </div>
      <div>
        <div class="row-between" style="font-size:12px;color:rgba(255,255,255,0.78);margin-bottom:6px;">
          <span>12-Week Plan Progress</span>
          <span class="mono">${stats.completedDays}/84 (${stats.completionPct}%)</span>
        </div>
        <div class="progress-track" style="background:rgba(255,255,255,0.16);">
          <div class="progress-fill" style="width:${stats.completionPct}%;background:#8FD3B6;"></div>
        </div>
      </div>
    </section>

    <div class="metrics-2col">
      <div class="metric-card">
        <div class="section-label">Miles Logged</div>
        <div class="metric-val">${stats.totalMilesLogged} <span style="font-size:13px;color:var(--ink-3);">mi</span></div>
        <div class="metric-sub">of ${stats.totalMilesPlanned} mi prep</div>
      </div>
      <div class="metric-card">
        <div class="section-label">Active Streak</div>
        <div class="metric-val">${stats.streak} <span style="font-size:13px;color:var(--ink-3);">days</span></div>
        <div class="metric-sub">Week ${stats.currentWeek} of 12</div>
      </div>
      <div class="metric-card">
        <div class="section-label">PCL 7d Avg Pain</div>
        <div class="metric-val">${knee.avgPain7d != null ? `${knee.avgPain7d}/10` : '—'}</div>
        <div class="metric-sub">${knee.swellingDays7d} swelling day(s)</div>
      </div>
      <div class="metric-card">
        <div class="section-label">Knee Check-Ins</div>
        <div class="metric-val">${knee.totalCheckIns}</div>
        <div class="metric-sub">${knee.counts.green}G · ${knee.counts.amber}A · ${knee.counts.red}R</div>
      </div>
    </div>

    <section class="card">
      <div class="row-between">
        <div class="section-label" style="margin:0;">Weekly Mileage (Planned vs Logged)</div>
        <span class="small muted mono">mi/wk</span>
      </div>
      <div class="bar-chart" aria-label="12 week mileage chart">
        ${stats.weeklyStats
          .map((w) => {
            const planH = Math.max(12, Math.round((w.plannedMiles / maxWeekMiles) * 86));
            const actualPct = w.plannedMiles > 0 ? Math.min(100, Math.round((w.loggedMiles / w.plannedMiles) * 100)) : 0;
            return `
              <div class="bar-col" title="W${w.week}: ${w.loggedMiles}/${w.plannedMiles} mi">
                <div class="bar-stack" style="height:${planH}px;">
                  <div class="bar-actual" style="height:${actualPct}%;"></div>
                </div>
                <span class="bar-lbl">${w.week}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>

    <section class="card">
      <div class="section-label">Recent PCL Knee Log</div>
      ${
        knee.recent14.length > 0
          ? `<div class="knee-history-dots">
              ${knee.recent14
                .slice()
                .reverse()
                .map((e) => {
                  const st = evaluateKneeStatus(e);
                  return `<span class="knee-day-pill ${st.level} mono">${e.date.slice(5)} · ${e.pain}/10${e.swelling !== 'none' ? ` · ${e.swelling}` : ''}</span>`;
                })
                .join('')}
             </div>`
          : `<p class="small muted" style="margin:0;">Log your daily PCL knee pain & swelling on the Today tab to build your readiness trend.</p>`
      }
    </section>

    <section class="card">
      <div class="section-label">Strength Memory (Latest lbs × reps)</div>
      ${
        liftMemoryRows.length > 0
          ? `<div class="memory-list">
              ${liftMemoryRows
                .map(
                  (r) => `
                <div class="memory-row">
                  <span style="font-weight:600;">${esc(r.name)}</span>
                  <span class="mono" style="color:var(--accent);font-weight:600;">${esc(r.mem.summary)}</span>
                </div>
              `
                )
                .join('')}
            </div>`
          : `<p class="small muted" style="margin:0;">Check off strength sets on the Today tab — your latest weights and reps will appear here automatically.</p>`
      }
    </section>

    <section class="card">
      <div class="section-label">Schedule &amp; Timer Preferences</div>
      <div class="settings-grid" style="margin-bottom:10px;">
        <div>
          <label class="field-label" for="plan-start-input">Plan Start Date</label>
          <input id="plan-start-input" class="field-input mono" type="date" value="${esc(store.state.planStartDate)}" />
        </div>
        <div>
          <label class="field-label" for="tour-date-input">420-Mi Tour Date</label>
          <input id="tour-date-input" class="field-input mono" type="date" value="${esc(store.state.tourDate)}" />
        </div>
      </div>
      <div class="toggle-row">
        <div>
          <div style="font-weight:600;">Auto-Start Rest Timer</div>
          <div class="small muted">Launches floating timer when checking off a set</div>
        </div>
        <button class="switch-btn ${store.state.autoRestTimer ? 'on' : ''}" data-action="toggle-auto-rest" type="button" aria-pressed="${store.state.autoRestTimer}" aria-label="Toggle auto rest timer"></button>
      </div>
      <div class="toggle-row">
        <div>
          <div style="font-weight:600;">Interval &amp; Rest Audio Cues</div>
          <div class="small muted">Web Audio chimes for cycling transitions &amp; rest</div>
        </div>
        <button class="switch-btn ${store.state.audioEnabled ? 'on' : ''}" data-action="toggle-audio-pref" type="button" aria-pressed="${store.state.audioEnabled}" aria-label="Toggle audio cues"></button>
      </div>
    </section>
  `;
}

// ---------- TAB 4: TWO-WAY ANTIGRAVITY COACH SYNC ----------
function renderPatchPreviewInPlace() {
  const previewRoot = document.getElementById('patch-preview-root');
  if (!previewRoot) return;

  if (!ui.patchDraftText.trim()) {
    previewRoot.innerHTML = '';
    return;
  }

  const res = validateAndPreviewPatch(
    ui.patchDraftText,
    BASE_PLAN,
    store.state.appliedPatches
  );

  if (!res.ok) {
    previewRoot.innerHTML = `
      <div class="preview-box error" role="alert">
        <div style="font-weight:700;font-size:13px;">Patch Validation Failed</div>
        <ul style="margin:0;padding-left:18px;font-size:12.5px;">
          ${res.errors.map((err) => `<li>${esc(err)}</li>`).join('')}
        </ul>
      </div>
    `;
    return;
  }

  previewRoot.innerHTML = `
    <div class="preview-box" id="valid-patch-preview">
      <div class="row-between">
        <div>
          <div class="section-label" style="margin-bottom:2px;color:var(--accent);">Live Patch Preview · Ready</div>
          <div style="font-size:13.5px;font-weight:700;">${esc(res.patch.patchId)}</div>
        </div>
        <span class="meta-chip mono">${res.diffs.length} change${res.diffs.length === 1 ? '' : 's'}</span>
      </div>
      <p class="small" style="margin:0;color:var(--ink-1);">${esc(res.patch.coachSummary)}</p>
      ${
        res.warnings.length > 0
          ? `<div class="small" style="color:var(--pcl-amber-ink);font-weight:600;">⚠ ${esc(res.warnings.join(' '))}</div>`
          : ''
      }
      <div class="diff-list">
        ${res.diffs
          .map(
            (d) => `
          <div class="diff-item">
            <div class="diff-target">${esc(d.target)}</div>
            <div class="diff-change">
              <span class="diff-before">${esc(d.before)}</span>
              <span>→</span>
              <span class="diff-after">${esc(d.after)}</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
      <button class="primary-btn" id="apply-patch-btn" data-action="apply-patch" type="button" style="height:44px;">
        Apply CADENCE_PATCH_V1 to Plan
      </button>
    </div>
  `;
}

function renderCoachTab() {
  const plan = store.getPlan();
  const stats = store.getProgressStats();
  const knee = store.getKneeSummary();
  const patches = store.state.appliedPatches || [];

  mainEl.innerHTML = `
    <section class="card" aria-label="1-Tap Progress Snapshot Export">
      <div class="section-label">1 · Export to Antigravity Coach</div>
      <h2 style="font-size:17px;font-weight:700;margin:0 0 6px;letter-spacing:-0.015em;">1-Tap Progress Snapshot</h2>
      <p class="small muted" style="margin:0 0 10px;">
        Copies a compact <span class="mono">CADENCE_SNAPSHOT_V1</span> bundle with your adherence (${stats.completedDays}/84), miles (${stats.totalMilesLogged} mi), latest lift weights (lbs), and PCL knee pain/swelling trend (${knee.todayStatus.label}).
      </p>
      <div class="sync-actions">
        <button class="primary-btn" id="copy-snapshot-btn" data-action="copy-snapshot" type="button" style="height:44px;">
          Copy Coach Snapshot
        </button>
        <button class="secondary-btn" id="download-snapshot-btn" data-action="download-snapshot" type="button" style="height:44px;">
          .JSON
        </button>
      </div>
    </section>

    <section class="card" aria-label="CADENCE_PATCH_V1 JSON Patch Applier">
      <div class="row-between" style="margin-bottom:6px;">
        <div class="section-label" style="margin:0;">2 · Apply CADENCE_PATCH_V1</div>
        <div style="display:flex;gap:4px;">
          <button class="text-action-btn" id="load-example-patch-btn" data-action="load-example-patch" type="button">Load Example</button>
          <button class="text-action-btn" id="clear-patch-btn" data-action="clear-patch" type="button">Clear</button>
        </div>
      </div>
      <p class="small muted" style="margin:0 0 10px;">
        Paste a <span class="mono">CADENCE_PATCH_V1</span> JSON reply from Antigravity Coach (markdown fences are auto-parsed). Changes preview live below before touching your plan.
      </p>
      <textarea
        id="patch-json-input"
        class="patch-textarea"
        placeholder='Paste CADENCE_PATCH_V1 JSON here...'
        spellcheck="false"
      >${esc(ui.patchDraftText)}</textarea>
      <div id="patch-preview-root"></div>
    </section>

    <section class="card" aria-label="Applied Coach Patches">
      <div class="row-between" style="margin-bottom:6px;">
        <div class="section-label" style="margin:0;">Applied Patch History (${patches.length})</div>
        <span class="small muted mono">${plan.meta.totalPlannedMiles} mi plan</span>
      </div>
      ${
        patches.length > 0
          ? patches
              .slice()
              .reverse()
              .map(
                (p) => `
            <div class="patch-history-item">
              <div style="min-width:0;">
                <div style="font-weight:700;font-size:13.5px;">${esc(p.patchId)}</div>
                <div class="small muted">${esc(p.coachSummary)}</div>
                <div class="small mono" style="color:var(--ink-3);margin-top:2px;">Applied ${(p.appliedAt || '').slice(0, 10)} · ${(p.operations || []).length} ops</div>
              </div>
              <button class="revert-btn" data-revert-patch="${esc(p.patchId)}" type="button">Undo</button>
            </div>
          `
              )
              .join('')
          : `<p class="small muted" style="margin:0;">No patches applied yet — running baseline 12-week PCL-safe plan.</p>`
      }
    </section>
  `;

  renderPatchPreviewInPlace();
}

// ---------- Main Render Dispatcher ----------
function renderApp() {
  renderHeader();

  // Highlight bottom nav tabs
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ui.activeTab);
  });

  if (ui.activeTab === 'today') renderTodayTab();
  else if (ui.activeTab === 'plan') renderPlanTab();
  else if (ui.activeTab === 'progress') renderProgressTab();
  else if (ui.activeTab === 'coach') renderCoachTab();
}

// ---------- Event Delegation ----------

// Bottom Navigation & Header Controls
document.querySelector('.bottom-nav').addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (!tabBtn) return;
  ui.activeTab = tabBtn.dataset.tab;
  if (ui.activeTab === 'plan') {
    const curDay = getDayByKey(store.getPlan(), store.state.selectedDayKey);
    ui.planSelectedWeek = curDay.week;
  }
  renderApp();
  window.scrollTo({ top: 0, behavior: 'instant' });
});

document.getElementById('header-tour-pill').addEventListener('click', () => {
  ui.activeTab = 'progress';
  renderApp();
});

document.getElementById('header-rest-btn').addEventListener('click', () => {
  if (restTimer.visible) {
    restTimer.toggleExpanded();
  } else {
    restTimer.start(90, 'Rest Timer');
  }
});

// Main Content Click Delegation
mainEl.addEventListener('click', async (e) => {
  // 1) Set check-off toggle
  const toggleSetBtn = e.target.closest('[data-toggle-set]');
  if (toggleSetBtn) {
    const exId = toggleSetBtn.dataset.toggleSet;
    const setIdx = Number(toggleSetBtn.dataset.setIndex);
    const restSec = Number(toggleSetBtn.dataset.restSec) || 90;
    const dayKey = store.state.selectedDayKey;
    const day = getDayByKey(store.getPlan(), dayKey);
    const ex = day.exercises.find((item) => item.id === exId);
    if (!ex) return;

    audioEngine.playCheckPop();
    const { nowDone, allDayDone } = store.toggleSetDone(dayKey, ex, setIdx);

    if (nowDone && store.state.autoRestTimer && !allDayDone) {
      restTimer.start(restSec, ex.name);
    }
    if (allDayDone) {
      restTimer.dismiss();
      showToast(`Workout complete — ${day.dayKey} logged!`);
    }
    renderApp();
    return;
  }

  // 2) Manual rest trigger
  const restBtn = e.target.closest('[data-start-rest]');
  if (restBtn) {
    const sec = Number(restBtn.dataset.startRest) || 90;
    const lbl = restBtn.dataset.restLabel || 'Rest';
    restTimer.start(sec, lbl);
    return;
  }

  // 3) Guided Cycling Interval Controls
  const intervalJump = e.target.closest('[data-interval-jump]');
  if (intervalJump) {
    intervalTimer.jumpToBlock(Number(intervalJump.dataset.intervalJump), true);
    return;
  }
  const intervalAct = e.target.closest('[data-interval-action]');
  if (intervalAct) {
    const act = intervalAct.dataset.intervalAction;
    if (act === 'open') {
      audioEngine.unlock();
      intervalTimer.setOpen(true);
    } else if (act === 'close') {
      intervalTimer.setOpen(false);
    } else if (act === 'play-pause') {
      intervalTimer.togglePlay();
    } else if (act === 'next') {
      intervalTimer.nextBlock();
    } else if (act === 'prev') {
      intervalTimer.prevBlock();
    } else if (act === 'restart') {
      intervalTimer.restart();
    } else if (act === 'toggle-audio') {
      const next = !store.state.audioEnabled;
      store.setAudioEnabled(next);
      audioEngine.setEnabled(next);
      renderIntervalPlayerInPlace(intervalTimer.getState());
      showToast(next ? 'Audio cues enabled' : 'Audio cues muted');
    }
    return;
  }

  // 4) PCL Knee Pain & Swelling selectors
  const painBtn = e.target.closest('[data-knee-pain]');
  if (painBtn) {
    ui.kneeDraftPain = Number(painBtn.dataset.kneePain);
    renderApp();
    return;
  }
  const swellBtn = e.target.closest('[data-knee-swell]');
  if (swellBtn) {
    ui.kneeDraftSwelling = swellBtn.dataset.kneeSwell;
    renderApp();
    return;
  }

  // 5) Plan week / day navigation
  const weekChip = e.target.closest('[data-select-week]');
  if (weekChip) {
    ui.planSelectedWeek = Number(weekChip.dataset.selectWeek);
    renderPlanTab();
    return;
  }
  const openDay = e.target.closest('[data-open-day]');
  if (openDay) {
    store.setSelectedDayKey(openDay.dataset.openDay);
    ui.activeTab = 'today';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }

  // 6) Patch revert
  const revertBtn = e.target.closest('[data-revert-patch]');
  if (revertBtn) {
    const pid = revertBtn.dataset.revertPatch;
    store.revertCoachPatch(pid);
    showToast(`Reverted patch ${pid}`);
    renderApp();
    return;
  }

  // 7) Named data-action buttons
  const actBtn = e.target.closest('[data-action]');
  if (!actBtn) return;
  const action = actBtn.dataset.action;

  if (action === 'prev-day') {
    const idx = dayKeyToIndex(store.state.selectedDayKey);
    if (idx > 0) {
      store.setSelectedDayKey(indexToDayKey(idx - 1));
      renderApp();
    }
  } else if (action === 'next-day') {
    const idx = dayKeyToIndex(store.state.selectedDayKey);
    if (idx < 83) {
      store.setSelectedDayKey(indexToDayKey(idx + 1));
      renderApp();
    }
  } else if (action === 'jump-today') {
    store.setSelectedDayKey(store.getTodaySuggestedDayKey());
    renderApp();
  } else if (action === 'toggle-knee-form') {
    ui.kneeFormExpanded = !ui.kneeFormExpanded;
    renderApp();
  } else if (action === 'save-knee') {
    store.saveKneeCheckIn({
      pain: ui.kneeDraftPain,
      swelling: ui.kneeDraftSwelling,
      date: todayISO(),
    });
    ui.kneeFormExpanded = false;
    showToast('PCL knee check-in saved');
    renderApp();
  } else if (action === 'toggle-ride-complete') {
    const milesInput = document.getElementById('ride-miles-input');
    const rpeInput = document.getElementById('ride-rpe-input');
    const nowDone = store.toggleRideComplete(
      store.state.selectedDayKey,
      milesInput ? milesInput.value : null,
      rpeInput ? rpeInput.value : null
    );
    audioEngine.playCheckPop();
    showToast(nowDone ? 'Ride checked off!' : 'Ride unmarked');
    renderApp();
  } else if (action === 'toggle-auto-rest') {
    store.setAutoRestTimer(!store.state.autoRestTimer);
    renderApp();
  } else if (action === 'toggle-audio-pref') {
    const next = !store.state.audioEnabled;
    store.setAudioEnabled(next);
    audioEngine.setEnabled(next);
    renderApp();
  } else if (action === 'copy-snapshot') {
    const snap = buildCoachSnapshot(store.state, store.getPlan(), {
      getProgressStats: () => store.getProgressStats(),
      getKneeSummary: () => store.getKneeSummary(),
      getLastSessionMemory: (id, exDay) => store.getLastSessionMemory(id, exDay),
    });
    try {
      await navigator.clipboard.writeText(snap.clipboardText);
      showToast('Coach Snapshot copied — paste into Antigravity!');
    } catch {
      // Fallback copy via temporary textarea
      const ta = document.createElement('textarea');
      ta.value = snap.clipboardText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('Coach Snapshot copied!');
    }
  } else if (action === 'download-snapshot') {
    const snap = buildCoachSnapshot(store.state, store.getPlan(), {
      getProgressStats: () => store.getProgressStats(),
      getKneeSummary: () => store.getKneeSummary(),
      getLastSessionMemory: (id, exDay) => store.getLastSessionMemory(id, exDay),
    });
    const blob = new Blob([JSON.stringify(snap.json, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-snapshot-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Snapshot JSON downloaded');
  } else if (action === 'load-example-patch') {
    ui.patchDraftText = JSON.stringify(EXAMPLE_PATCH_V1, null, 2);
    const ta = document.getElementById('patch-json-input');
    if (ta) ta.value = ui.patchDraftText;
    renderPatchPreviewInPlace();
  } else if (action === 'clear-patch') {
    ui.patchDraftText = '';
    const ta = document.getElementById('patch-json-input');
    if (ta) ta.value = '';
    renderPatchPreviewInPlace();
  } else if (action === 'apply-patch') {
    const res = validateAndPreviewPatch(
      ui.patchDraftText,
      BASE_PLAN,
      store.state.appliedPatches
    );
    if (!res.ok) {
      showToast('Fix patch errors before applying');
      return;
    }
    store.applyCoachPatch(res.patch);
    ui.patchDraftText = '';
    showToast(`Applied patch ${res.patch.patchId}`);
    renderApp();
  }
});

// Input Delegation (preserves mobile keyboard focus — never re-renders whole tab!)
mainEl.addEventListener('input', (e) => {
  const setInput = e.target.closest('[data-set-input]');
  if (setInput) {
    const field = setInput.dataset.setInput;
    const exId = setInput.dataset.exId;
    const setIdx = Number(setInput.dataset.setIndex);
    const dayKey = store.state.selectedDayKey;
    const day = getDayByKey(store.getPlan(), dayKey);
    const ex = day.exercises.find((item) => item.id === exId);
    if (ex) {
      store.updateSetValue(dayKey, ex, setIdx, field, setInput.value);
    }
    return;
  }

  if (e.target.id === 'ride-miles-input') {
    store.updateRideField(store.state.selectedDayKey, 'actualMiles', e.target.value);
    const btn = document.getElementById('complete-ride-btn');
    const log = store.state.logs[store.state.selectedDayKey] || {};
    if (btn && e.target.value) {
      btn.textContent = log.completed
        ? `✓ Ride Completed (${e.target.value} mi) · Tap to Undo`
        : `Complete Ride (${e.target.value} mi)`;
    }
    return;
  }

  if (e.target.id === 'ride-rpe-input') {
    store.updateRideField(store.state.selectedDayKey, 'rpe', e.target.value || null);
    return;
  }

  if (e.target.id === 'patch-json-input') {
    ui.patchDraftText = e.target.value;
    renderPatchPreviewInPlace();
    return;
  }
});

mainEl.addEventListener('change', (e) => {
  if (e.target.id === 'plan-start-input') {
    store.setPlanStartDate(e.target.value);
    showToast('Plan start date updated');
    renderApp();
  } else if (e.target.id === 'tour-date-input') {
    store.setTourDate(e.target.value);
    showToast('Tour countdown updated');
    renderApp();
  }
});

// ---------- Boot ----------
updateOnlineBadge();
registerSW();
renderApp();
