/**
 * Cadence v3 — Neo-Ink Light Mobile PWA Controller
 * Simplified 3-Tab Layout (Home | Exercise | Diet)
 * - Sliding spring bottom nav + sculpted duotone icons
 * - Unified inline Photo/Text -> Gemini composer bar
 * - 1-tap PCL knee traffic-light strip
 * - Quiet check-off strength checklist + Floating Rest Timer + Guided Cycling Interval Timer
 * - Two-Way Antigravity Coach Sync
 */

import { BASE_PLAN, dayKeyToIndex, getDayByKey, indexToDayKey } from './plan.js';
import {
  store,
  evaluateKneeStatus,
  todayISO,
  addDaysISO,
  nowHHMM,
  formatTime12h,
  formatDateShort,
} from './store.js';
import { audioEngine } from './audio.js';
import { RestTimerController, CyclingIntervalController, formatMMSS } from './timers.js';
import {
  EXAMPLE_PATCH_V1,
  buildCoachSnapshot,
  validateAndPreviewPatch,
} from './sync.js';
import {
  compressMealPhoto,
  analyzePhotoWithGemini,
  analyzeTextWithGemini,
  sumMealTotals,
} from './nutrition-ai.js';

// ---------- App UI State ----------
const ui = {
  activeTab: 'home', // 'home' | 'exercise' | 'diet'
  exerciseView: 'today', // 'today' | 'plan'
  planSelectedWeek: 1,
  kneeDetailOpen: false,
  kneeDraftPain: 0,
  kneeDraftSwelling: 'none',
  patchDraftText: '',
  composerText: '',
  toastTimer: null,

  // Active modal: null | 'ai_loading' | 'meal_review' | 'coach_sync' | 'settings' | 'photo_viewer'
  modal: null,
  aiStatusText: '',
  aiPreviewUrl: null,
  aiSourceText: '',
  aiError: null,
  mealDraft: null,
  viewerPhotoUrl: null,
  viewerPhotoTitle: '',
};

const TAB_INDEX = { home: 0, exercise: 1, diet: 2 };

// DOM References
const mainEl = document.getElementById('main-content');
const floatingRestRoot = document.getElementById('floating-rest-root');
const modalRoot = document.getElementById('modal-root');
const headerSubEl = document.getElementById('header-subtitle');
const offlineIndicatorEl = document.getElementById('offline-indicator');
const navSliderEl = document.getElementById('nav-slider');
const toastEl = document.getElementById('toast');
const cameraInput = document.getElementById('camera-file-input');
const galleryInput = document.getElementById('gallery-file-input');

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
  () => {
    showToast('Ride intervals complete — tap Check Off Ride!');
    if (ui.activeTab === 'exercise' && ui.exerciseView === 'today') {
      renderIntervalPlayerInPlace(intervalTimer.getState());
    }
  }
);

audioEngine.setEnabled(store.state.audioEnabled);

// ---------- Service Worker & Online/Offline ----------
function registerSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

function updateOnlineBadge() {
  offlineIndicatorEl.hidden = navigator.onLine;
}

window.addEventListener('online', () => {
  updateOnlineBadge();
  showToast('Back online');
});
window.addEventListener('offline', () => {
  updateOnlineBadge();
  showToast('Offline mode — workouts cached');
});

// ---------- Header & Bottom Nav Slider ----------
function renderHeader() {
  const plan = store.getPlan();
  const day = getDayByKey(plan, store.state.selectedDayKey);
  const stats = store.getProgressStats();
  const dLeft = Math.max(0, stats.daysToTour);
  const wPad = String(day.week).padStart(2, '0');
  const dPad = String(day.dayOfWeek).padStart(2, '0');

  headerSubEl.textContent = `W${wPad} · D${dPad} · ${dLeft}D LEFT`;

  const restBtn = document.getElementById('header-rest-btn');
  restBtn.classList.toggle('active', restTimer.visible);
}

function updateNavBar() {
  const idx = TAB_INDEX[ui.activeTab] ?? 0;
  if (navSliderEl) {
    navSliderEl.style.transform = `translateX(${idx * 100}%)`;
  }
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ui.activeTab);
  });
}

// ---------- Floating Rest Timer ----------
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
            <div style="font-size:12.5px;font-weight:800;line-height:1.2;">${esc(rs.label)}</div>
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
               <span style="font-size:11px;color:rgba(255,255,255,0.72);font-weight:700;">PRESETS</span>
               <div style="display:flex;gap:6px;">
                 ${[45, 60, 90, 120]
                   .map((sec) => `<button class="rest-pill-btn mono" data-rest-preset="${sec}" type="button">${sec}s</button>`)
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

// ---------- 1-Tap PCL Knee Traffic-Light Strip (Simplified!) ----------
function buildKneeStripHTML() {
  const entry = store.getTodayKneeCheckIn();
  const status = evaluateKneeStatus(entry);
  if (entry && !ui.kneeDetailOpen) {
    ui.kneeDraftPain = entry.pain;
    ui.kneeDraftSwelling = entry.swelling;
  }

  return `
    <div class="knee-strip-wrap" aria-label="PCL Knee Status">
      <div class="knee-strip-row">
        <div style="min-width:0;">
          <div class="section-label" style="margin:0;">PCL Knee</div>
          <div class="small muted mono" style="font-size:11px;white-space:nowrap;">${entry ? `${entry.pain}/10 · ${entry.swelling}` : 'Tap to log'}</div>
        </div>
        <div class="knee-pills">
          <button class="knee-quick-pill ${status.level === 'green' ? 'active-green' : ''}" data-knee-quick="green" type="button">
            <span class="dot-mini green"></span>Clear
          </button>
          <button class="knee-quick-pill ${status.level === 'amber' ? 'active-amber' : ''}" data-knee-quick="amber" type="button">
            <span class="dot-mini amber"></span>Mild
          </button>
          <button class="knee-quick-pill ${status.level === 'red' ? 'active-red' : ''}" data-knee-quick="red" type="button">
            <span class="dot-mini red"></span>Flare
          </button>
          <button class="text-action-btn mono" data-action="toggle-knee-detail" type="button" title="Exact 0-10 score">
            ${ui.kneeDetailOpen ? '✕' : '0–10'}
          </button>
        </div>
      </div>

      ${
        entry && status.level !== 'green'
          ? `<div class="pcl-cue-line" style="font-size:12px;">${esc(status.guidance)}</div>`
          : ''
      }

      ${
        ui.kneeDetailOpen
          ? `
        <div class="knee-detail-box">
          <div>
            <div class="section-label" style="margin-bottom:6px;">Exact Pain (0–7+)</div>
            <div class="pain-strip">
              ${[0, 1, 2, 3, 4, 5, 6, 7]
                .map((p) => {
                  const isSel = ui.kneeDraftPain === p;
                  const cls = isSel ? (p <= 2 ? 'selected-green' : p <= 4 ? 'selected-amber' : 'selected-red') : '';
                  return `<button class="pain-btn ${cls}" data-knee-pain="${p}" type="button">${p === 7 ? '7+' : p}</button>`;
                })
                .join('')}
            </div>
          </div>
          <div>
            <div class="section-label" style="margin-bottom:6px;">Swelling</div>
            <div class="swell-row">
              ${[
                { id: 'none', label: 'None' },
                { id: 'mild', label: 'Mild' },
                { id: 'moderate', label: 'Moderate+' },
              ]
                .map((s) => `<button class="seg-btn ${ui.kneeDraftSwelling === s.id ? 'active' : ''}" data-knee-swell="${s.id}" type="button">${s.label}</button>`)
                .join('')}
            </div>
          </div>
          <button class="primary-btn" data-action="save-knee" type="button" style="height:40px;">Save Check-In</button>
        </div>
      `
          : ''
      }
    </div>
  `;
}

// ---------- Unified Inline Photo + Text Meal Composer ----------
function buildMealComposerHTML(placeholder = 'Type meal or snap photo…') {
  return `
    <div class="meal-composer" role="form" aria-label="Log meal by photo or text">
      <button class="composer-icon-btn cam" data-action="snap-photo" type="button" title="Snap meal photo" aria-label="Snap meal photo">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
      </button>
      <button class="composer-icon-btn" data-action="pick-gallery" type="button" title="Upload from gallery" aria-label="Upload from gallery">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
      </button>
      <input
        id="inline-meal-composer-input"
        class="composer-input"
        type="text"
        placeholder="${esc(placeholder)}"
        value="${esc(ui.composerText)}"
        autocomplete="off"
      />
      <button class="composer-send-btn mono" id="inline-meal-send-btn" data-action="submit-inline-meal" type="button">LOG</button>
    </div>
  `;
}

// ---------- TAB 1: HOME (Simplified 2-Second Neo-Ink Glance) ----------
function renderHomeTab() {
  const plan = store.getPlan();
  const stats = store.getProgressStats();
  const dayKey = store.state.selectedDayKey;
  const day = getDayByKey(plan, dayKey);
  const workoutDone = store.getDayCompletionSummary(dayKey);
  const diet = store.getDayNutritionSummary(todayISO());
  const dLeft = Math.max(0, stats.daysToTour);

  mainEl.innerHTML = `
    <!-- 1. Single Bold Hyper Cobalt Hero (Tour Countdown + Today's Workout) -->
    <section class="neo-hero" aria-label="Tour Countdown and Today's Workout">
      <div class="neo-hero-top">
        <span class="spark-pill mono">${dLeft}D TO 420 MI</span>
        <span class="hero-tag-ghost mono">${day.dayKey} · ${day.durationMin}M CAP</span>
      </div>

      <div>
        <h2 class="neo-hero-title">${esc(day.title)}</h2>
        <p class="neo-hero-sub">${esc(day.category)} · ${stats.completedDays}/84 done · ${stats.totalMilesLogged} mi logged</p>
      </div>

      <div class="neo-hero-footer">
        <div class="hero-track-wrap">
          <div class="row-between mono" style="font-size:11.5px;color:rgba(255,255,255,0.88);font-weight:700;">
            <span>${esc(workoutDone.label)}</span>
            <span>${workoutDone.pct}%</span>
          </div>
          <div class="hero-track">
            <div class="hero-track-fill" style="width:${workoutDone.pct}%"></div>
          </div>
        </div>
        <button class="btn-ink yellow" id="home-open-workout-btn" data-action="go-exercise" type="button">
          ${workoutDone.completed ? 'REVIEW' : 'START →'}
        </button>
      </div>
    </section>

    <!-- 2. Flat Hairline Fuel Remaining Section (One Hero Number + Protein + Inline Composer) -->
    <section class="flat-section" aria-label="Today's Fuel Remaining">
      <div class="row-between" style="margin-bottom:4px;">
        <span class="section-label" style="margin:0;">Fuel Remaining</span>
        <button class="text-action-btn mono" data-action="go-diet" type="button" style="color:var(--cobalt);">
          ${esc(diet.targets.shortBadge)} →
        </button>
      </div>

      <div class="editorial-kcal-row">
        <div class="editorial-big ${diet.remaining.kcal < 0 ? 'over' : ''}">
          ${Math.abs(diet.remaining.kcal).toLocaleString()}<span class="editorial-unit">${diet.remaining.kcal < 0 ? 'over' : 'kcal left'}</span>
        </div>
        <div class="mono small muted" style="font-weight:700;">${diet.eaten.kcal.toLocaleString()} / ${diet.targets.kcal.toLocaleString()}</div>
      </div>

      <div class="ink-progress-track">
        <div class="ink-progress-fill ${diet.overKcal ? 'over' : ''}" style="width:${diet.pct.kcal}%"></div>
      </div>

      <div class="macro-inline-strip mono" style="margin-bottom:14px;">
        <span><span class="macro-dot p"></span>P ${Math.round(diet.eaten.protein)}/${diet.targets.protein}g</span>
        <span class="muted"><span class="macro-dot c"></span>C ${Math.round(diet.eaten.carbs)}/${diet.targets.carbs}g</span>
        <span class="muted"><span class="macro-dot f"></span>F ${Math.round(diet.eaten.fat)}/${diet.targets.fat}g</span>
      </div>

      ${buildMealComposerHTML('Log a meal…')}
    </section>

    <!-- 3. Compact 1-Tap PCL Knee Strip -->
    <section class="flat-section">
      ${buildKneeStripHTML()}
    </section>

    <!-- 4. Quiet Coach Sync & 12-Week Cut Footer -->
    <section class="flat-section" style="padding-bottom:6px;">
      <div class="row-between">
        <div>
          <div class="section-label" style="margin:0;">Antigravity Coach</div>
          <div class="small muted mono" style="font-size:11.5px;white-space:nowrap;">172→160 lbs · ${stats.streak}d streak</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="secondary-btn" style="height:36px;padding:0 12px;font-size:12px;white-space:nowrap;" data-action="copy-snapshot" type="button">Snapshot</button>
          <button class="btn-ink white" style="height:36px;padding:0 12px;font-size:12px;white-space:nowrap;" data-action="open-coach-modal" type="button">Patch</button>
        </div>
      </div>
    </section>
  `;
}

// ---------- Guided Cycling Interval Player ----------
function buildIntervalPlayerHTML(dayObj, ts) {
  const cur = ts.currentBlock;
  if (!cur) return '';
  const isAudioOn = store.state.audioEnabled;

  return `
    <section class="interval-player" aria-label="Guided Cycling Interval Timer">
      <div class="interval-top">
        <span class="zone-badge ${esc(cur.kind)}">${esc(cur.zone)} · RPE ${esc(cur.rpe)}</span>
        <div style="display:flex;align-items:center;gap:4px;">
          <button class="text-action-btn" data-interval-action="toggle-audio" type="button">
            ${isAudioOn ? 'Audio On' : 'Muted'}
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

      <div class="ink-progress-track" style="margin:0;">
        <div class="ink-progress-fill" style="width:${ts.blockPct.toFixed(1)}%"></div>
      </div>

      <div class="interval-cue-box">
        ${ts.finished ? 'Great spin! Hydrate, stretch quads lightly, and check off your ride below.' : esc(cur.cue)}
      </div>

      <div class="interval-controls">
        <button class="ctrl-square" data-interval-action="prev" type="button" aria-label="Previous Interval">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line></svg>
        </button>
        <button class="primary-btn cobalt-btn" data-interval-action="play-pause" type="button">
          ${ts.finished ? 'Restart Ride Timer' : ts.running ? 'Pause Interval' : 'Start Interval'}
        </button>
        <button class="ctrl-square" data-interval-action="next" type="button" aria-label="Next Interval">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line></svg>
        </button>
      </div>

      <div class="interval-next-hint">
        <span>Block ${ts.blockIndex + 1}/${ts.intervals.length} · ${ts.overallPct.toFixed(0)}%</span>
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
    return;
  }

  mount.innerHTML = buildIntervalPlayerHTML(day, ts);
}

// ---------- TAB 2: EXERCISE (Quiet Checklist + 12-Week Plan) ----------
function renderExerciseTab() {
  const isPlan = ui.exerciseView === 'plan';
  const switcherHTML = `
    <div class="segmented-tabs" role="tablist" aria-label="Exercise View">
      <div class="segmented-slider" style="transform:translateX(${isPlan ? '100%' : '0%'})"></div>
      <button class="segmented-tab ${!isPlan ? 'active' : ''}" data-ex-view="today" type="button">Workout</button>
      <button class="segmented-tab ${isPlan ? 'active' : ''}" data-ex-view="plan" type="button">12-Week Plan</button>
    </div>
  `;

  if (isPlan) {
    renderExercisePlanView(switcherHTML);
    return;
  }

  const plan = store.getPlan();
  const dayKey = store.state.selectedDayKey;
  const day = getDayByKey(plan, dayKey);
  const idx = dayKeyToIndex(dayKey);
  const suggestedKey = store.getTodaySuggestedDayKey();
  const log = store.state.logs[dayKey] || {};
  const completion = store.getDayCompletionSummary(dayKey);

  if (day.type === 'cycling') {
    intervalTimer.load(day);
  }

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
                      : 'First session — weights remembered automatically'
                  }</span>
                </div>

                <div class="sets-table">
                  ${rows
                    .map(
                      (r) => `
                    <div class="set-row ${r.done ? 'done' : ''}">
                      <span class="set-num mono">${String(r.setIndex + 1).padStart(2, '0')}</span>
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
            <input id="ride-miles-input" class="field-input mono" type="number" inputmode="decimal" step="0.1" min="0" value="${esc(milesVal)}" />
          </div>
          <div>
            <label class="field-label" for="ride-rpe-input">Avg Effort (RPE)</label>
            <input id="ride-rpe-input" class="field-input mono" type="number" inputmode="numeric" min="1" max="10" value="${esc(rpeVal)}" />
          </div>
        </div>
        <button id="complete-ride-btn" class="primary-btn ${log.completed ? 'done-btn' : ''}" data-action="toggle-ride-complete" type="button">
          ${log.completed ? `✓ Ride Completed (${milesVal} mi) · Undo` : `Complete Ride (${milesVal} mi)`}
        </button>
      </section>
    `;
  }

  mainEl.innerHTML = `
    ${switcherHTML}

    <div class="day-nav-bar">
      <div class="day-nav-controls">
        <button class="day-step-btn" data-action="prev-day" type="button" ${idx <= 0 ? 'disabled' : ''} aria-label="Previous Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </button>
        <div class="day-selector-label mono">
          W${day.week} · D${day.dayOfWeek} <span>(${day.dayName})</span>
        </div>
        <button class="day-step-btn" data-action="next-day" type="button" ${idx >= 83 ? 'disabled' : ''} aria-label="Next Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
        </button>
      </div>
      ${
        dayKey !== suggestedKey
          ? `<button class="today-jump-btn mono" data-action="jump-today" type="button">TODAY</button>`
          : `<span class="meta-chip mono">${day.durationMin}m cap</span>`
      }
    </div>

    <!-- Compact 1-Tap Knee Strip -->
    <div class="flat-section no-top" style="padding-bottom:12px;">
      ${buildKneeStripHTML()}
    </div>

    <!-- Clean Hairline Workout Title Block -->
    <section class="workout-header-block">
      <div class="row-between">
        <span class="category-tag ${day.type}">${esc(day.category)}</span>
        <span class="mono small" style="font-weight:800;">${esc(completion.label)}</span>
      </div>
      <h2 class="workout-title">${esc(day.title)}</h2>
      <div class="pcl-cue-line"><strong>PCL:</strong> ${esc(day.pclCue)}</div>
      ${day.coachNote ? `<div class="coach-note-banner">${esc(day.coachNote)}</div>` : ''}
      <div class="ink-progress-track" style="margin:4px 0 0;height:7px;">
        <div class="ink-progress-fill ${day.type === 'strength' ? 'emerald' : ''}" style="width:${completion.pct}%"></div>
      </div>
    </section>

    ${bodyHTML}
  `;

  if (day.type === 'cycling') {
    renderIntervalPlayerInPlace(intervalTimer.getState());
  }
}

function renderExercisePlanView(switcherHTML) {
  const plan = store.getPlan();
  const weekObj = plan.weeks[ui.planSelectedWeek - 1] || plan.weeks[0];
  const stats = store.getProgressStats();
  const wStat = stats.weeklyStats[weekObj.week - 1];
  const maxWeekMiles = Math.max(...stats.weeklyStats.map((w) => Math.max(w.plannedMiles, w.loggedMiles)), 1);

  mainEl.innerHTML = `
    ${switcherHTML}

    <div class="flat-section no-top" style="padding-bottom:14px;">
      <div class="row-between" style="margin-bottom:8px;">
        <div class="section-label" style="margin:0;">12-Week Mileage (${stats.totalMilesLogged}/${plan.meta.totalPlannedMiles} mi)</div>
        <span class="mono small" style="font-weight:800;">${stats.completedDays}/84</span>
      </div>
      <div class="bar-chart" aria-label="12 week mileage chart">
        ${stats.weeklyStats
          .map((w) => {
            const planH = Math.max(10, Math.round((w.plannedMiles / maxWeekMiles) * 58));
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
    </div>

    <div class="week-chips-scroll" role="tablist" aria-label="Select training week">
      ${plan.weeks
        .map((w) => {
          const ws = stats.weeklyStats[w.week - 1];
          const isComplete = ws.completedDays === 7;
          const active = w.week === ui.planSelectedWeek;
          return `
            <button class="week-chip mono ${active ? 'active' : ''}" data-select-week="${w.week}" type="button">
              ${isComplete ? '<span class="dot-done"></span>' : ''}
              <span>W${w.week}</span>
            </button>
          `;
        })
        .join('')}
    </div>

    <div class="row-between" style="padding:2px 2px;">
      <div>
        <div class="section-label" style="margin:0;">Phase ${weekObj.phaseId} · ${esc(weekObj.phaseName)}</div>
        <div style="font-size:16px;font-weight:800;">Week ${weekObj.week}: ${esc(weekObj.focus)}</div>
      </div>
      <div style="text-align:right;flex-shrink:0;">
        <div class="mono" style="font-size:13px;font-weight:800;color:var(--cobalt);white-space:nowrap;">${wStat.loggedMiles}/${weekObj.plannedMiles} mi</div>
        <div class="small muted">${wStat.completedDays}/7 done</div>
      </div>
    </div>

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
                <div class="plan-day-dur mono">${d.durationMin}m</div>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

// ---------- TAB 3: DIET (Editorial Fuel Remaining + Unified Inline Composer) ----------
function renderDietTab() {
  const date = store.state.selectedDietDate || todayISO();
  const isToday = date === todayISO();
  const summary = store.getDayNutritionSummary(date);
  const { targets, eaten, remaining, pct, meals } = summary;
  const effTargets = store.getEffectiveDietTargets();

  mainEl.innerHTML = `
    <!-- Diet Day Switcher -->
    <div class="day-nav-bar">
      <div class="day-nav-controls">
        <button class="day-step-btn" data-action="prev-diet-day" type="button" aria-label="Previous Nutrition Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </button>
        <div class="day-selector-label">
          ${isToday ? 'Today' : formatDateShort(date)} <span class="mono">(${date.slice(5)})</span>
        </div>
        <button class="day-step-btn" data-action="next-diet-day" type="button" aria-label="Next Nutrition Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
        </button>
      </div>
      ${
        !isToday
          ? `<button class="today-jump-btn mono" data-action="jump-diet-today" type="button">TODAY</button>`
          : `<span class="diet-type-badge ${targets.dayType}">${esc(targets.shortBadge)}</span>`
      }
    </div>

    ${
      targets.isWeek12Taper
        ? `
      <div class="taper-banner">
        <strong>Week 12 Taper:</strong> Switch to <strong>~${effTargets.taperKcal.toLocaleString()} kcal maintenance</strong> to top off glycogen before Day 1 of your 7×60 mi tour!
      </div>
    `
        : ''
    }

    <!-- Editorial Remaining Hero (Zero Clutter) -->
    <section class="flat-section no-top" aria-label="Daily Calories and Macros">
      <div class="row-between" style="margin-bottom:4px;">
        <span class="section-label" style="margin:0;">Remaining Today · Cut 172→160</span>
        <button class="text-action-btn" data-action="open-settings-modal" type="button">Targets</button>
      </div>

      <div class="editorial-kcal-row">
        <div class="editorial-big ${remaining.kcal < 0 ? 'over' : ''}">
          ${Math.abs(remaining.kcal).toLocaleString()}<span class="editorial-unit">${remaining.kcal < 0 ? 'kcal over' : 'kcal left'}</span>
        </div>
        <div class="mono small muted" style="font-weight:700;">${eaten.kcal.toLocaleString()} / ${targets.kcal.toLocaleString()}</div>
      </div>

      <div class="ink-progress-track">
        <div class="ink-progress-fill ${summary.overKcal ? 'over' : ''}" style="width:${pct.kcal}%"></div>
      </div>

      <div class="macro-inline-strip mono">
        <span><span class="macro-dot p"></span>P ${Math.round(remaining.protein) >= 0 ? `${Math.round(remaining.protein)}g left` : `${Math.abs(Math.round(remaining.protein))}g over`}</span>
        <span class="muted"><span class="macro-dot c"></span>C ${Math.round(eaten.carbs)}/${targets.carbs}g</span>
        <span class="muted"><span class="macro-dot f"></span>F ${Math.round(eaten.fat)}/${targets.fat}g</span>
      </div>
    </section>

    <!-- Unified Single Photo + Text Composer Bar -->
    ${buildMealComposerHTML('Log a meal…')}

    ${
      !store.state.apiKeys.geminiApiKey
        ? `
      <div class="card-flat" style="background:var(--yellow-soft);display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <div class="small" style="font-weight:600;">Add your Gemini API key in Settings to analyze photos &amp; text.</div>
        <button class="btn-ink" style="height:34px;padding:0 12px;font-size:12px;" data-action="open-settings-modal" type="button">Setup</button>
      </div>
    `
        : ''
    }

    <!-- Chronological Hairline Meal Log -->
    <div>
      <div class="row-between" style="margin-bottom:4px;">
        <span class="section-label" style="margin:0;">Logged Meals (${meals.length})</span>
        <button class="text-action-btn mono" id="diet-manual-btn" data-action="open-blank-manual-meal" type="button">+ Manual</button>
      </div>

      ${
        meals.length === 0
          ? `
        <div class="flat-section" style="text-align:center;padding:24px 8px;">
          <div style="font-size:14.5px;font-weight:800;margin-bottom:4px;">Nothing logged yet</div>
          <div class="small muted">Snap a photo or type what you ate in the bar above.</div>
        </div>
      `
          : `
        <div class="meal-list-flat">
          ${meals
            .map((m) => {
              const photo = store.getPhoto(m.photoId);
              return `
                <article class="meal-row-item" data-meal-id="${esc(m.id)}">
                  <div class="meal-top">
                    ${
                      photo?.thumbDataUrl
                        ? `<img class="meal-thumb" src="${photo.thumbDataUrl}" alt="${esc(m.mealName)}" data-view-photo="${esc(m.photoId)}" data-photo-title="${esc(m.mealName)}" />`
                        : `<div class="meal-thumb-placeholder" aria-hidden="true">
                             <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12H20.5C20.5 16.56 16.7 20.25 12 20.25C7.3 20.25 3.5 16.56 3.5 12Z"></path></svg>
                           </div>`
                    }
                    <div class="meal-info">
                      <div class="meal-title">${esc(m.mealName)}</div>
                      <div class="meal-sub-meta mono">
                        ${esc(formatTime12h(m.time))} · <strong style="color:var(--ink);">${m.totals.protein}P</strong> · ${m.totals.carbs}C · ${m.totals.fat}F
                      </div>
                    </div>
                    <div class="meal-kcal-right">
                      ${m.totals.kcal}
                      <div style="font-size:10px;color:var(--ink-3);font-weight:700;">KCAL</div>
                    </div>
                  </div>

                  <div class="meal-items-compact">
                    ${(m.items || [])
                      .map(
                        (it) => `
                      <div class="meal-item-line">
                        <span>${esc(it.name)}${it.portion ? ` <span class="muted">(${esc(it.portion)})</span>` : ''}</span>
                        <span class="mono muted" style="font-size:11.5px;white-space:nowrap;">${it.kcal} · ${it.protein}P</span>
                      </div>
                    `
                      )
                      .join('')}
                  </div>

                  <div class="meal-footer-actions">
                    <span>${m.source === 'photo' ? 'Photo → Gemini' : m.source === 'manual' ? 'Manual' : 'Text → Gemini'}</span>
                    <div style="display:flex;gap:4px;">
                      <button class="text-action-btn" data-edit-meal="${esc(m.id)}" type="button">Edit</button>
                      <button class="text-action-btn danger" data-delete-meal="${esc(m.id)}" type="button">Delete</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
      }
    </div>
  `;
}

// ---------- MODALS: AI Loading, Editable Review, Coach Sync, Settings, Photo Lightbox ----------
function renderModal() {
  if (!ui.modal) {
    modalRoot.innerHTML = '';
    return;
  }

  if (ui.modal === 'ai_loading') {
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-sheet">
          <div class="modal-header">
            <h2 class="modal-title">Analyzing with Gemini</h2>
            <button class="text-action-btn" data-modal-action="close" type="button">Cancel</button>
          </div>
          <div class="modal-body">
            ${ui.aiPreviewUrl ? `<img class="review-photo-banner" src="${ui.aiPreviewUrl}" alt="Meal preview" />` : ''}
            ${
              ui.aiSourceText && !ui.aiPreviewUrl
                ? `<div class="card-flat" style="font-size:13.5px;color:var(--ink-2);">“${esc(ui.aiSourceText)}”</div>`
                : ''
            }
            ${
              ui.aiError
                ? `
              <div class="preview-box error">
                <div style="font-weight:800;">Could not analyze meal</div>
                <div class="small">${esc(ui.aiError)}</div>
                <div style="display:flex;gap:8px;margin-top:6px;">
                  <button class="secondary-btn" data-action="open-settings-modal" type="button">API Key</button>
                  <button class="primary-btn cobalt-btn" style="height:42px;" data-action="open-blank-manual-meal" type="button">Enter Manually</button>
                </div>
              </div>
            `
                : `
              <div class="loading-box">
                <div class="spinner"></div>
                <div style="font-weight:800;font-size:14.5px;">${esc(ui.aiStatusText)}</div>
                <div class="small muted">Direct HTTPS call from your device to Gemini…</div>
              </div>
            `
            }
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (ui.modal === 'meal_review' && ui.mealDraft) {
    renderMealReviewModal();
    return;
  }

  if (ui.modal === 'coach_sync') {
    renderCoachSyncModal();
    return;
  }

  if (ui.modal === 'settings') {
    renderSettingsModal();
    return;
  }

  if (ui.modal === 'photo_viewer') {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-modal-action="close">
        <div class="modal-sheet" style="background:#111111;color:#FFFFFF;" onclick="event.stopPropagation()">
          <div class="modal-header" style="background:#111111;border-color:rgba(255,255,255,0.16);color:#FFFFFF;">
            <h2 class="modal-title">${esc(ui.viewerPhotoTitle)}</h2>
            <button class="text-action-btn" style="color:#FFE600;" data-modal-action="close" type="button">Close</button>
          </div>
          <div class="modal-body" style="padding:12px;">
            <img src="${ui.viewerPhotoUrl}" alt="${esc(ui.viewerPhotoTitle)}" style="width:100%;border-radius:12px;object-fit:contain;max-height:70dvh;" />
          </div>
        </div>
      </div>
    `;
  }
}

function renderMealReviewModal() {
  const draft = ui.mealDraft;
  const totals = sumMealTotals(draft.items);
  const photoUrl = draft.photoRecord?.fullDataUrl || store.getPhoto(draft.photoId)?.fullDataUrl || null;

  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">${draft.id ? 'Edit Meal' : 'Review & Save'}</h2>
          <button class="text-action-btn" data-modal-action="close" type="button">Cancel</button>
        </div>

        <div class="modal-body">
          ${photoUrl ? `<img class="review-photo-banner" src="${photoUrl}" alt="Meal photo" />` : ''}

          <div class="review-totals-strip" id="review-totals-strip">
            <div><div class="review-tot-val">${totals.kcal}</div><div class="review-tot-lbl">kcal</div></div>
            <div><div class="review-tot-val" style="color:#FF8FA3;">${totals.protein}g</div><div class="review-tot-lbl">Protein</div></div>
            <div><div class="review-tot-val" style="color:#93B4FF;">${totals.carbs}g</div><div class="review-tot-lbl">Carbs</div></div>
            <div><div class="review-tot-val" style="color:#FFE600;">${totals.fat}g</div><div class="review-tot-lbl">Fat</div></div>
          </div>

          <div class="settings-grid">
            <div>
              <label class="field-label" for="review-meal-name">Meal Name</label>
              <input id="review-meal-name" class="field-input" type="text" value="${esc(draft.mealName)}" />
            </div>
            <div>
              <label class="field-label" for="review-meal-time">Time</label>
              <input id="review-meal-time" class="field-input mono" type="time" value="${esc(draft.time)}" />
            </div>
          </div>

          ${
            draft.items.length === 0
              ? `<div class="card-flat" style="text-align:center;"><div class="small muted">No items yet — tap "+ Add Item".</div></div>`
              : draft.items
                  .map(
                    (it) => `
                <div class="review-item-card" data-review-item="${esc(it.id)}">
                  <div class="row-between">
                    <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
                      <input class="field-input" style="height:34px;font-size:13.5px;font-weight:700;" type="text" value="${esc(it.name)}" placeholder="Food item" data-item-field="name" data-item-id="${esc(it.id)}" />
                      ${it.confidence ? `<span class="conf-pill ${esc(it.confidence)}">${esc(it.confidence)}</span>` : ''}
                    </div>
                    <button class="text-action-btn danger" data-remove-review-item="${esc(it.id)}" type="button">✕</button>
                  </div>

                  <input class="field-input" style="height:32px;font-size:12.5px;color:var(--ink-2);border-color:var(--hairline);" type="text" value="${esc(it.portion)}" placeholder="Portion (e.g. 6 oz, 1 bowl)" data-item-field="portion" data-item-id="${esc(it.id)}" />

                  <div class="macro-edit-grid">
                    <div class="macro-edit-cell">
                      <label>kcal</label>
                      <input class="macro-mini-input" type="number" inputmode="numeric" min="0" value="${it.kcal}" data-item-field="kcal" data-item-id="${esc(it.id)}" />
                    </div>
                    <div class="macro-edit-cell">
                      <label style="color:var(--coral);">Pro (g)</label>
                      <input class="macro-mini-input" type="number" inputmode="decimal" step="0.5" min="0" value="${it.protein}" data-item-field="protein" data-item-id="${esc(it.id)}" />
                    </div>
                    <div class="macro-edit-cell">
                      <label style="color:var(--cobalt);">Carb (g)</label>
                      <input class="macro-mini-input" type="number" inputmode="decimal" step="0.5" min="0" value="${it.carbs}" data-item-field="carbs" data-item-id="${esc(it.id)}" />
                    </div>
                    <div class="macro-edit-cell">
                      <label style="color:var(--amber);">Fat (g)</label>
                      <input class="macro-mini-input" type="number" inputmode="decimal" step="0.5" min="0" value="${it.fat}" data-item-field="fat" data-item-id="${esc(it.id)}" />
                    </div>
                  </div>
                </div>
              `
                  )
                  .join('')
          }

          <button class="secondary-btn" style="width:100%;" data-action="add-blank-item" type="button">+ Add Item</button>
        </div>

        <div class="modal-footer">
          <button class="primary-btn cobalt-btn" id="save-reviewed-meal-btn" data-action="save-meal-draft" type="button" ${draft.items.length === 0 ? 'disabled' : ''}>
            Save Meal (${totals.kcal} kcal · ${totals.protein}g P)
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderCoachSyncModal() {
  const plan = store.getPlan();
  const stats = store.getProgressStats();
  const knee = store.getKneeSummary();
  const adherence = store.getNutritionAdherence7d();
  const patches = store.state.appliedPatches || [];

  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">Antigravity Coach Sync</h2>
          <button class="text-action-btn" data-modal-action="close" type="button">Close</button>
        </div>

        <div class="modal-body">
          <section class="card-flat">
            <div class="section-label">1 · Export Progress Snapshot</div>
            <p class="small muted" style="margin:0 0 10px;">
              Training (${stats.completedDays}/84, ${stats.totalMilesLogged} mi), latest lift lbs, PCL knee (${knee.todayStatus.label}), and 7d diet (${adherence.daysLogged}d${adherence.avgKcal != null ? ` · avg ${adherence.avgKcal} kcal / ${adherence.avgProteinG}g P` : ''}). API key is never included.
            </p>
            <div class="sync-actions">
              <button class="primary-btn cobalt-btn" id="copy-snapshot-btn" data-action="copy-snapshot" type="button" style="height:42px;">Copy Coach Snapshot</button>
              <button class="secondary-btn" id="download-snapshot-btn" data-action="download-snapshot" type="button" style="height:42px;">.JSON</button>
            </div>
          </section>

          <section class="card-flat">
            <div class="row-between" style="margin-bottom:6px;">
              <div class="section-label" style="margin:0;">2 · Apply CADENCE_PATCH_V1</div>
              <div style="display:flex;gap:4px;">
                <button class="text-action-btn" id="load-example-patch-btn" data-action="load-example-patch" type="button">Example</button>
                <button class="text-action-btn" id="clear-patch-btn" data-action="clear-patch" type="button">Clear</button>
              </div>
            </div>
            <textarea id="patch-json-input" class="patch-textarea" placeholder="Paste CADENCE_PATCH_V1 JSON here..." spellcheck="false">${esc(ui.patchDraftText)}</textarea>
            <div id="patch-preview-root"></div>
          </section>

          <section class="card-flat">
            <div class="row-between" style="margin-bottom:6px;">
              <div class="section-label" style="margin:0;">Applied Patches (${patches.length})</div>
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
                      <div style="font-weight:800;font-size:13px;">${esc(p.patchId)}</div>
                      <div class="small muted">${esc(p.coachSummary)}</div>
                      <div class="small mono" style="color:var(--ink-3);margin-top:2px;">${(p.appliedAt || '').slice(0, 10)} · ${(p.operations || []).length} ops</div>
                    </div>
                    <button class="revert-btn" data-revert-patch="${esc(p.patchId)}" type="button">Undo</button>
                  </div>
                `
                    )
                    .join('')
                : `<p class="small muted" style="margin:0;">No patches applied yet.</p>`
            }
          </section>
        </div>
      </div>
    </div>
  `;

  renderPatchPreviewInPlace();
}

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
    store.state.appliedPatches,
    store.getEffectiveDietTargets()
  );

  if (!res.ok) {
    previewRoot.innerHTML = `
      <div class="preview-box error" role="alert">
        <div style="font-weight:800;font-size:13px;">Patch Validation Failed</div>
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
          <div class="section-label" style="margin-bottom:2px;color:var(--ink);">Live Preview · Ready</div>
          <div style="font-size:13.5px;font-weight:800;">${esc(res.patch.patchId)}</div>
        </div>
        <span class="meta-chip mono">${res.diffs.length} change${res.diffs.length === 1 ? '' : 's'}</span>
      </div>
      <p class="small" style="margin:0;">${esc(res.patch.coachSummary)}</p>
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
      <button class="primary-btn" id="apply-patch-btn" data-action="apply-patch" type="button" style="height:42px;">
        Apply CADENCE_PATCH_V1
      </button>
    </div>
  `;
}

function renderSettingsModal() {
  const dt = store.state.dietTargets;
  const keys = store.state.apiKeys;

  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">Settings</h2>
          <button class="text-action-btn" data-modal-action="close" type="button">Done</button>
        </div>

        <div class="modal-body">
          <section class="card-flat">
            <div class="section-label">Gemini AI Meal Logging (Device-Only)</div>
            <div style="display:flex;flex-direction:column;gap:10px;">
              <div>
                <label class="field-label" for="set-gemini-key">Gemini API Key</label>
                <input id="set-gemini-key" class="field-input mono" type="password" autocomplete="off" placeholder="AIza..." value="${esc(keys.geminiApiKey)}" />
              </div>
              <div>
                <label class="field-label" for="set-gemini-model">Model</label>
                <select id="set-gemini-model" class="field-input">
                  <option value="gemini-2.5-flash" ${keys.geminiModel === 'gemini-2.5-flash' ? 'selected' : ''}>gemini-2.5-flash (Recommended)</option>
                  <option value="gemini-2.0-flash" ${keys.geminiModel === 'gemini-2.0-flash' ? 'selected' : ''}>gemini-2.0-flash</option>
                </select>
              </div>
              <div class="small muted">
                Get a key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--cobalt);font-weight:700;">aistudio.google.com/apikey</a>. Saved locally only, sent via <span class="mono">x-goog-api-key</span> header, never exported.
              </div>
            </div>
          </section>

          <section class="card-flat">
            <div class="section-label">12-Week Cut Targets (172 → 160 lbs)</div>
            <div class="settings-grid-3" style="margin-bottom:10px;">
              <div>
                <label class="field-label" for="set-lift-kcal">Lift / Rest</label>
                <input id="set-lift-kcal" class="field-input mono" type="number" step="25" value="${dt.liftingRestKcal}" />
              </div>
              <div>
                <label class="field-label" for="set-cycle-kcal">Tue/Thu/Sat</label>
                <input id="set-cycle-kcal" class="field-input mono" type="number" step="25" value="${dt.hardCyclingKcal}" />
              </div>
              <div>
                <label class="field-label" for="set-taper-kcal">W12 Taper</label>
                <input id="set-taper-kcal" class="field-input mono" type="number" step="25" value="${dt.taperKcal}" />
              </div>
            </div>
            <div class="settings-grid-3" style="margin-bottom:8px;">
              <div>
                <label class="field-label" for="set-protein">Protein (g)</label>
                <input id="set-protein" class="field-input mono" type="number" step="5" value="${dt.proteinG}" />
              </div>
              <div>
                <label class="field-label" for="set-carbs">Carbs (g)</label>
                <input id="set-carbs" class="field-input mono" type="number" step="5" value="${dt.carbsG}" />
              </div>
              <div>
                <label class="field-label" for="set-fat">Fat (g)</label>
                <input id="set-fat" class="field-input mono" type="number" step="5" value="${dt.fatG}" />
              </div>
            </div>
            <div class="toggle-row">
              <div>
                <div style="font-weight:700;">Auto-Switch Week 12 Maintenance</div>
                <div class="small muted">Switches to ~${dt.taperKcal} kcal in Week 12</div>
              </div>
              <button class="switch-btn ${dt.taperAutoSwitch ? 'on' : ''}" data-action="toggle-taper-auto" type="button"></button>
            </div>
          </section>

          <section class="card-flat">
            <div class="section-label">Tour Dates &amp; Timers</div>
            <div class="settings-grid" style="margin-bottom:8px;">
              <div>
                <label class="field-label" for="plan-start-input">Plan Start</label>
                <input id="plan-start-input" class="field-input mono" type="date" value="${esc(store.state.planStartDate)}" />
              </div>
              <div>
                <label class="field-label" for="tour-date-input">420-Mi Tour</label>
                <input id="tour-date-input" class="field-input mono" type="date" value="${esc(store.state.tourDate)}" />
              </div>
            </div>
            <div class="toggle-row">
              <div>
                <div style="font-weight:700;">Auto-Start Rest Timer</div>
                <div class="small muted">Starts rest countdown on set check-off</div>
              </div>
              <button class="switch-btn ${store.state.autoRestTimer ? 'on' : ''}" data-action="toggle-auto-rest" type="button"></button>
            </div>
            <div class="toggle-row">
              <div>
                <div style="font-weight:700;">Audio Cues</div>
                <div class="small muted">Web Audio chimes for intervals &amp; rest</div>
              </div>
              <button class="switch-btn ${store.state.audioEnabled ? 'on' : ''}" data-action="toggle-audio-pref" type="button"></button>
            </div>
          </section>
        </div>

        <div class="modal-footer">
          <button class="primary-btn cobalt-btn" id="save-settings-btn" data-action="save-settings" type="button">
            Save Settings
          </button>
        </div>
      </div>
    </div>
  `;
}

// ---------- Photo & Inline Text Analysis Handlers ----------
async function handleSelectedPhotoFile(file) {
  if (!file) return;
  ui.modal = 'ai_loading';
  ui.aiError = null;
  ui.aiPreviewUrl = null;
  ui.aiSourceText = '';
  ui.aiStatusText = 'Compressing meal photo…';
  renderModal();

  try {
    const compressed = await compressMealPhoto(file);
    ui.aiPreviewUrl = compressed.fullDataUrl;
    ui.aiStatusText = 'Analyzing meal photo with Gemini…';
    renderModal();

    const result = await analyzePhotoWithGemini(compressed, {
      apiKey: store.state.apiKeys.geminiApiKey,
      model: store.state.apiKeys.geminiModel,
    });

    ui.mealDraft = {
      id: null,
      date: store.state.selectedDietDate || todayISO(),
      time: nowHHMM(),
      mealName: result.mealName,
      source: 'photo',
      sourceText: '',
      photoId: null,
      photoRecord: compressed,
      items: result.items,
    };
    ui.modal = 'meal_review';
    renderModal();
  } catch (err) {
    ui.aiError = err?.message || 'Unexpected error analyzing meal photo.';
    renderModal();
  }
}

async function handleInlineTextMealSubmit() {
  const text = ui.composerText.trim();
  if (!text) {
    document.getElementById('inline-meal-composer-input')?.focus();
    showToast('Type what you ate, or tap the camera icon');
    return;
  }

  ui.modal = 'ai_loading';
  ui.aiError = null;
  ui.aiPreviewUrl = null;
  ui.aiSourceText = text;
  ui.aiStatusText = 'Estimating calories & macros with Gemini…';
  renderModal();

  try {
    const result = await analyzeTextWithGemini(text, {
      apiKey: store.state.apiKeys.geminiApiKey,
      model: store.state.apiKeys.geminiModel,
    });

    ui.mealDraft = {
      id: null,
      date: store.state.selectedDietDate || todayISO(),
      time: nowHHMM(),
      mealName: result.mealName,
      source: 'text',
      sourceText: text,
      photoId: null,
      photoRecord: null,
      items: result.items,
    };
    ui.composerText = '';
    ui.modal = 'meal_review';
    renderModal();
  } catch (err) {
    ui.aiError = err?.message || 'Unexpected error analyzing meal description.';
    renderModal();
  }
}

cameraInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  handleSelectedPhotoFile(file);
});

galleryInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  handleSelectedPhotoFile(file);
});

// ---------- Main Render Dispatcher (Animate ONLY on Tab/View Switch!) ----------
function renderApp({ animate = false } = {}) {
  renderHeader();
  updateNavBar();

  if (animate) {
    mainEl.classList.remove('view-enter');
    void mainEl.offsetWidth; // Reflow to re-trigger smooth animation
    mainEl.classList.add('view-enter');
  } else {
    mainEl.classList.remove('view-enter');
  }

  if (ui.activeTab === 'home') renderHomeTab();
  else if (ui.activeTab === 'exercise') renderExerciseTab();
  else if (ui.activeTab === 'diet') renderDietTab();

  renderModal();
}

// ---------- Header & Bottom Nav Listeners ----------
document.querySelector('.bottom-nav').addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (!tabBtn) return;
  const nextTab = tabBtn.dataset.tab;
  const changed = nextTab !== ui.activeTab;
  ui.activeTab = nextTab;
  if (ui.activeTab === 'exercise') {
    ui.planSelectedWeek = getDayByKey(store.getPlan(), store.state.selectedDayKey).week;
  }
  renderApp({ animate: changed });
  window.scrollTo({ top: 0, behavior: 'instant' });
});

document.getElementById('header-rest-btn').addEventListener('click', () => {
  if (restTimer.visible) restTimer.toggleExpanded();
  else restTimer.start(90, 'Rest Timer');
});

document.getElementById('header-coach-btn').addEventListener('click', () => {
  ui.modal = 'coach_sync';
  renderModal();
});

document.getElementById('header-settings-btn').addEventListener('click', () => {
  ui.modal = 'settings';
  renderModal();
});

// ---------- Coach Snapshot Helpers ----------
async function copyCoachSnapshot() {
  const snap = buildCoachSnapshot(store.state, store.getPlan(), {
    getProgressStats: () => store.getProgressStats(),
    getKneeSummary: () => store.getKneeSummary(),
    getLastSessionMemory: (id, exDay) => store.getLastSessionMemory(id, exDay),
    getNutritionAdherence7d: () => store.getNutritionAdherence7d(),
    getTodayNutritionSummary: () => store.getDayNutritionSummary(todayISO()),
    getEffectiveDietTargets: () => store.getEffectiveDietTargets(),
  });
  try {
    await navigator.clipboard.writeText(snap.clipboardText);
    showToast('Coach Snapshot copied!');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = snap.clipboardText;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('Coach Snapshot copied!');
  }
}

function downloadCoachSnapshot() {
  const snap = buildCoachSnapshot(store.state, store.getPlan(), {
    getProgressStats: () => store.getProgressStats(),
    getKneeSummary: () => store.getKneeSummary(),
    getLastSessionMemory: (id, exDay) => store.getLastSessionMemory(id, exDay),
    getNutritionAdherence7d: () => store.getNutritionAdherence7d(),
    getTodayNutritionSummary: () => store.getDayNutritionSummary(todayISO()),
    getEffectiveDietTargets: () => store.getEffectiveDietTargets(),
  });
  const blob = new Blob([JSON.stringify(snap.json, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cadence-snapshot-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Snapshot JSON downloaded');
}

function openBlankManualMeal() {
  ui.mealDraft = {
    id: null,
    date: store.state.selectedDietDate || todayISO(),
    time: nowHHMM(),
    mealName: 'Logged Meal',
    source: 'manual',
    sourceText: '',
    photoId: null,
    photoRecord: null,
    items: [
      {
        id: `item_${Date.now()}`,
        name: '',
        portion: '',
        kcal: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        confidence: null,
      },
    ],
  };
  ui.modal = 'meal_review';
  renderModal();
}

// ---------- Main Content Click Delegation ----------
mainEl.addEventListener('click', async (e) => {
  // Exercise Workout | 12-Week Plan switcher
  const exViewBtn = e.target.closest('[data-ex-view]');
  if (exViewBtn) {
    const next = exViewBtn.dataset.exView;
    const changed = next !== ui.exerciseView;
    ui.exerciseView = next;
    if (ui.exerciseView === 'plan') {
      ui.planSelectedWeek = getDayByKey(store.getPlan(), store.state.selectedDayKey).week;
    }
    renderApp({ animate: changed });
    return;
  }

  // 1-Tap PCL Knee Quick Pills
  const kneeQuick = e.target.closest('[data-knee-quick]');
  if (kneeQuick) {
    const lvl = kneeQuick.dataset.kneeQuick;
    const preset =
      lvl === 'green'
        ? { pain: 0, swelling: 'none', msg: 'PCL Knee: Clear (0/10)' }
        : lvl === 'amber'
        ? { pain: 3, swelling: 'mild', msg: 'PCL Knee: Mild — ease load 15%' }
        : { pain: 6, swelling: 'moderate', msg: 'PCL Knee: Flare — protect knee today' };
    store.saveKneeCheckIn({ pain: preset.pain, swelling: preset.swelling, date: todayISO() });
    audioEngine.playCheckPop();
    ui.kneeDetailOpen = false;
    showToast(preset.msg);
    renderApp();
    return;
  }

  // Strength Set Check-off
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

  const restBtn = e.target.closest('[data-start-rest]');
  if (restBtn) {
    restTimer.start(Number(restBtn.dataset.startRest) || 90, restBtn.dataset.restLabel || 'Rest');
    return;
  }

  // Cycling Interval Controls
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
    } else if (act === 'close') intervalTimer.setOpen(false);
    else if (act === 'play-pause') intervalTimer.togglePlay();
    else if (act === 'next') intervalTimer.nextBlock();
    else if (act === 'prev') intervalTimer.prevBlock();
    else if (act === 'restart') intervalTimer.restart();
    else if (act === 'toggle-audio') {
      const next = !store.state.audioEnabled;
      store.setAudioEnabled(next);
      audioEngine.setEnabled(next);
      renderIntervalPlayerInPlace(intervalTimer.getState());
      showToast(next ? 'Audio cues enabled' : 'Audio cues muted');
    }
    return;
  }

  // Knee 0-10 detail selectors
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

  // Plan Week / Day selection
  const weekChip = e.target.closest('[data-select-week]');
  if (weekChip) {
    ui.planSelectedWeek = Number(weekChip.dataset.selectWeek);
    renderApp();
    return;
  }
  const openDay = e.target.closest('[data-open-day]');
  if (openDay) {
    store.setSelectedDayKey(openDay.dataset.openDay);
    ui.exerciseView = 'today';
    renderApp({ animate: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }

  // Diet photo viewer / edit / delete
  const viewPhoto = e.target.closest('[data-view-photo]');
  if (viewPhoto) {
    const photoRec = store.getPhoto(viewPhoto.dataset.viewPhoto);
    if (photoRec?.fullDataUrl) {
      ui.viewerPhotoUrl = photoRec.fullDataUrl;
      ui.viewerPhotoTitle = viewPhoto.dataset.photoTitle || 'Meal Photo';
      ui.modal = 'photo_viewer';
      renderModal();
    }
    return;
  }
  const editMealBtn = e.target.closest('[data-edit-meal]');
  if (editMealBtn) {
    const meal = store.getMealById(editMealBtn.dataset.editMeal);
    if (meal) {
      ui.mealDraft = JSON.parse(JSON.stringify(meal));
      ui.modal = 'meal_review';
      renderModal();
    }
    return;
  }
  const deleteMealBtn = e.target.closest('[data-delete-meal]');
  if (deleteMealBtn) {
    await store.deleteMeal(deleteMealBtn.dataset.deleteMeal);
    showToast('Meal deleted');
    renderApp();
    return;
  }

  const actBtn = e.target.closest('[data-action]');
  if (!actBtn) return;
  const action = actBtn.dataset.action;

  if (action === 'go-exercise') {
    ui.activeTab = 'exercise';
    ui.exerciseView = 'today';
    renderApp({ animate: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  } else if (action === 'go-diet') {
    ui.activeTab = 'diet';
    store.setSelectedDietDate(todayISO());
    renderApp({ animate: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  } else if (action === 'prev-day') {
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
  } else if (action === 'prev-diet-day') {
    store.setSelectedDietDate(addDaysISO(store.state.selectedDietDate || todayISO(), -1));
    renderApp();
  } else if (action === 'next-diet-day') {
    store.setSelectedDietDate(addDaysISO(store.state.selectedDietDate || todayISO(), 1));
    renderApp();
  } else if (action === 'jump-diet-today') {
    store.setSelectedDietDate(todayISO());
    renderApp();
  } else if (action === 'toggle-knee-detail') {
    ui.kneeDetailOpen = !ui.kneeDetailOpen;
    renderApp();
  } else if (action === 'save-knee') {
    store.saveKneeCheckIn({
      pain: ui.kneeDraftPain,
      swelling: ui.kneeDraftSwelling,
      date: todayISO(),
    });
    ui.kneeDetailOpen = false;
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
  } else if (action === 'snap-photo') {
    cameraInput.click();
  } else if (action === 'pick-gallery') {
    galleryInput.click();
  } else if (action === 'submit-inline-meal') {
    await handleInlineTextMealSubmit();
  } else if (action === 'open-blank-manual-meal') {
    openBlankManualMeal();
  } else if (action === 'open-coach-modal') {
    ui.modal = 'coach_sync';
    renderModal();
  } else if (action === 'open-settings-modal') {
    ui.modal = 'settings';
    renderModal();
  } else if (action === 'copy-snapshot') {
    await copyCoachSnapshot();
  }
});

// Main Content Input & Enter Delegation (zero keyboard focus loss!)
mainEl.addEventListener('input', (e) => {
  if (e.target.id === 'inline-meal-composer-input') {
    ui.composerText = e.target.value;
    return;
  }

  const setInput = e.target.closest('[data-set-input]');
  if (setInput) {
    const dayKey = store.state.selectedDayKey;
    const day = getDayByKey(store.getPlan(), dayKey);
    const ex = day.exercises.find((item) => item.id === setInput.dataset.exId);
    if (ex) {
      store.updateSetValue(dayKey, ex, Number(setInput.dataset.setIndex), setInput.dataset.setInput, setInput.value);
    }
    return;
  }

  if (e.target.id === 'ride-miles-input') {
    store.updateRideField(store.state.selectedDayKey, 'actualMiles', e.target.value);
    const btn = document.getElementById('complete-ride-btn');
    const log = store.state.logs[store.state.selectedDayKey] || {};
    if (btn && e.target.value) {
      btn.textContent = log.completed
        ? `✓ Ride Completed (${e.target.value} mi) · Undo`
        : `Complete Ride (${e.target.value} mi)`;
    }
    return;
  }

  if (e.target.id === 'ride-rpe-input') {
    store.updateRideField(store.state.selectedDayKey, 'rpe', e.target.value || null);
  }
});

mainEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'inline-meal-composer-input') {
    e.preventDefault();
    handleInlineTextMealSubmit();
  }
});

// ---------- Modal Event Delegation ----------
modalRoot.addEventListener('click', async (e) => {
  const closeAct = e.target.closest('[data-modal-action]');
  if (closeAct) {
    ui.modal = null;
    renderModal();
    return;
  }

  const remItem = e.target.closest('[data-remove-review-item]');
  if (remItem && ui.mealDraft) {
    ui.mealDraft.items = ui.mealDraft.items.filter((i) => i.id !== remItem.dataset.removeReviewItem);
    renderModal();
    return;
  }

  const revertBtn = e.target.closest('[data-revert-patch]');
  if (revertBtn) {
    const pid = revertBtn.dataset.revertPatch;
    store.revertCoachPatch(pid);
    showToast(`Reverted patch ${pid}`);
    renderApp();
    return;
  }

  const actBtn = e.target.closest('[data-action]');
  if (!actBtn) return;
  const action = actBtn.dataset.action;

  if (action === 'open-blank-manual-meal') {
    openBlankManualMeal();
  } else if (action === 'add-blank-item' && ui.mealDraft) {
    ui.mealDraft.items.push({
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: '',
      portion: '',
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      confidence: null,
    });
    renderModal();
  } else if (action === 'save-meal-draft' && ui.mealDraft) {
    await store.saveMeal(ui.mealDraft, ui.mealDraft.photoRecord || null);
    ui.modal = null;
    ui.mealDraft = null;
    ui.activeTab = 'diet';
    showToast('Meal saved!');
    renderApp({ animate: true });
  } else if (action === 'open-settings-modal') {
    ui.modal = 'settings';
    renderModal();
  } else if (action === 'copy-snapshot') {
    await copyCoachSnapshot();
  } else if (action === 'download-snapshot') {
    downloadCoachSnapshot();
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
      store.state.appliedPatches,
      store.getEffectiveDietTargets()
    );
    if (!res.ok) {
      showToast('Fix patch errors before applying');
      return;
    }
    store.applyCoachPatch(res.patch);
    ui.patchDraftText = '';
    showToast(`Applied patch ${res.patch.patchId}`);
    renderApp();
  } else if (action === 'toggle-taper-auto') {
    store.updateDietTargets({ taperAutoSwitch: !store.state.dietTargets.taperAutoSwitch });
    renderModal();
  } else if (action === 'toggle-auto-rest') {
    store.setAutoRestTimer(!store.state.autoRestTimer);
    renderModal();
  } else if (action === 'toggle-audio-pref') {
    const next = !store.state.audioEnabled;
    store.setAudioEnabled(next);
    audioEngine.setEnabled(next);
    renderModal();
  } else if (action === 'save-settings') {
    const gKey = document.getElementById('set-gemini-key')?.value?.trim() ?? '';
    const gModel = document.getElementById('set-gemini-model')?.value || 'gemini-2.5-flash';

    const liftKcal = Math.max(1200, Number(document.getElementById('set-lift-kcal')?.value) || 1900);
    const cycleKcal = Math.max(1400, Number(document.getElementById('set-cycle-kcal')?.value) || 2150);
    const taperKcal = Math.max(1600, Number(document.getElementById('set-taper-kcal')?.value) || 2500);
    const proteinG = Math.max(80, Number(document.getElementById('set-protein')?.value) || 155);
    const carbsG = Math.max(50, Number(document.getElementById('set-carbs')?.value) || 195);
    const fatG = Math.max(25, Number(document.getElementById('set-fat')?.value) || 60);

    const planStart = document.getElementById('plan-start-input')?.value;
    const tourDate = document.getElementById('tour-date-input')?.value;

    store.updateApiKeys({ geminiApiKey: gKey, geminiModel: gModel });
    store.updateDietTargets({
      liftingRestKcal: Math.round(liftKcal),
      hardCyclingKcal: Math.round(cycleKcal),
      taperKcal: Math.round(taperKcal),
      proteinG: Math.round(proteinG),
      carbsG: Math.round(carbsG),
      fatG: Math.round(fatG),
    });
    if (planStart) store.setPlanStartDate(planStart);
    if (tourDate) store.setTourDate(tourDate);

    ui.modal = null;
    showToast('Settings saved');
    renderApp();
  }
});

modalRoot.addEventListener('input', (e) => {
  if (e.target.id === 'patch-json-input') {
    ui.patchDraftText = e.target.value;
    renderPatchPreviewInPlace();
    return;
  }
  if (e.target.id === 'review-meal-name' && ui.mealDraft) {
    ui.mealDraft.mealName = e.target.value;
    return;
  }
  if (e.target.id === 'review-meal-time' && ui.mealDraft) {
    ui.mealDraft.time = e.target.value;
    return;
  }

  const itemInp = e.target.closest('[data-item-field]');
  if (itemInp && ui.mealDraft) {
    const field = itemInp.dataset.itemField;
    const itemId = itemInp.dataset.itemId;
    const item = ui.mealDraft.items.find((i) => i.id === itemId);
    if (!item) return;

    if (field === 'name' || field === 'portion') {
      item[field] = itemInp.value;
    } else {
      item[field] = Math.max(0, Number(itemInp.value) || 0);
      const totals = sumMealTotals(ui.mealDraft.items);
      const strip = document.getElementById('review-totals-strip');
      if (strip) {
        strip.innerHTML = `
          <div><div class="review-tot-val">${totals.kcal}</div><div class="review-tot-lbl">kcal</div></div>
          <div><div class="review-tot-val" style="color:#FF8FA3;">${totals.protein}g</div><div class="review-tot-lbl">Protein</div></div>
          <div><div class="review-tot-val" style="color:#93B4FF;">${totals.carbs}g</div><div class="review-tot-lbl">Carbs</div></div>
          <div><div class="review-tot-val" style="color:#FFE600;">${totals.fat}g</div><div class="review-tot-lbl">Fat</div></div>
        `;
      }
      const saveBtn = document.getElementById('save-reviewed-meal-btn');
      if (saveBtn) {
        saveBtn.textContent = `Save Meal (${totals.kcal} kcal · ${totals.protein}g P)`;
      }
    }
  }
});

// ---------- Boot & Hydrate IndexedDB ----------
updateOnlineBadge();
registerSW();
renderApp({ animate: true });

store.initIndexedDB().then(() => {
  renderApp();
});
