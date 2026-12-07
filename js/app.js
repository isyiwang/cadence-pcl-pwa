/**
 * Cadence v2 — Main UI Controller & Reactive Renderer
 * 3-Tab Mobile PWA: Home | Exercise | Diet
 * Plus Photo-to-Macro (Gemini Vision -> USDA FDC), IndexedDB storage,
 * Floating Rest Timer, Guided Cycling Interval Timer, and Two-Way Coach Sync.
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
  computeMacrosFromUSDA,
  searchUSDAFoods,
  sumMealTotals,
} from './usda.js';
import {
  compressMealPhoto,
  analyzePhotoToUsdaMeal,
} from './nutrition-ai.js';

// ---------- App UI State ----------
const ui = {
  activeTab: 'home', // 'home' | 'exercise' | 'diet'
  exerciseView: 'today', // 'today' | 'plan'
  planSelectedWeek: 1,
  kneeFormExpanded: false,
  kneeDraftPain: 0,
  kneeDraftSwelling: 'none',
  patchDraftText: '',
  toastTimer: null,

  // Active modal state: null | 'photo_loading' | 'meal_review' | 'usda_search' | 'coach_sync' | 'settings' | 'photo_viewer'
  modal: null,
  photoStatusText: '',
  photoPreviewUrl: null,
  photoError: null,

  // Meal draft for Photo-to-Macro review or editing an existing meal
  mealDraft: null,
  swapOpenItemId: null,
  swapQuery: '',
  swapResults: [],
  swapLoading: false,
  swapWarning: null,

  // Manual USDA Search modal state
  usdaSearchQuery: '',
  usdaIncludeBranded: false,
  usdaResults: [],
  usdaLoading: false,
  usdaWarning: null,
  usdaSelectedFood: null,
  usdaSelectedGrams: 150,
  usdaAppendToReview: false,

  // Photo lightbox
  viewerPhotoUrl: null,
  viewerPhotoTitle: '',
};

// DOM References
const mainEl = document.getElementById('main-content');
const floatingRestRoot = document.getElementById('floating-rest-root');
const modalRoot = document.getElementById('modal-root');
const headerSubEl = document.getElementById('header-subtitle');
const offlineIndicatorEl = document.getElementById('offline-indicator');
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
  }, 2600);
}

function buildRingSVG(pct, color = '#059669') {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 23;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - clamped / 100);
  return `
    <div class="ring-wrap">
      <svg viewBox="0 0 58 58" aria-hidden="true">
        <circle cx="29" cy="29" r="${r}" fill="none" stroke="#E5E8EE" stroke-width="5.5"></circle>
        <circle cx="29" cy="29" r="${r}" fill="none" stroke="${color}" stroke-width="5.5"
          stroke-linecap="round"
          stroke-dasharray="${circ.toFixed(1)}"
          stroke-dashoffset="${dashOffset.toFixed(1)}"></circle>
      </svg>
      <span class="ring-center">${clamped}%</span>
    </div>
  `;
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
  showToast('Offline mode active — workouts & local USDA cache ready');
});

// ---------- Header Sync ----------
function renderHeader() {
  const plan = store.getPlan();
  const day = getDayByKey(plan, store.state.selectedDayKey);
  const weekObj = plan.weeks[day.week - 1];
  const stats = store.getProgressStats();
  const dLeft = Math.max(0, stats.daysToTour);

  headerSubEl.textContent = `W${day.week} · ${weekObj.phaseShort} · ${dLeft}d left`;

  const restBtn = document.getElementById('header-rest-btn');
  restBtn.classList.toggle('active', restTimer.visible);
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

// ---------- Shared PCL Knee Check-In Card Builder ----------
function buildKneeCardHTML() {
  const kneeEntry = store.getTodayKneeCheckIn();
  const kneeStatus = evaluateKneeStatus(kneeEntry);
  if (kneeEntry && !ui.kneeFormExpanded) {
    ui.kneeDraftPain = kneeEntry.pain;
    ui.kneeDraftSwelling = kneeEntry.swelling;
  }

  return `
    <section class="card card-tight knee-card" aria-label="PCL Knee Pain and Swelling Check-In">
      <div class="knee-header">
        <div class="knee-title-row">
          <span class="status-dot ${kneeStatus.level}"></span>
          <strong style="font-size:13.5px;">PCL Knee Check-In</strong>
          <span class="knee-status-badge ${kneeStatus.level}">${esc(kneeStatus.shortLabel)}</span>
        </div>
        <button class="text-action-btn" data-action="toggle-knee-form" type="button">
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
          <button class="primary-btn" data-action="save-knee" type="button" style="height:42px;">
            Save Today’s PCL Check-In
          </button>
        </div>
      `
          : ''
      }
    </section>
  `;
}

// ---------- TAB 1: HOME (Daily Overview) ----------
function renderHomeTab() {
  const plan = store.getPlan();
  const stats = store.getProgressStats();
  const dayKey = store.state.selectedDayKey;
  const day = getDayByKey(plan, dayKey);
  const workoutDone = store.getDayCompletionSummary(dayKey);
  const diet = store.getDayNutritionSummary(todayISO());
  const adherence7d = store.getNutritionAdherence7d();
  const maxWeekMiles = Math.max(
    ...stats.weeklyStats.map((w) => Math.max(w.plannedMiles, w.loggedMiles)),
    1
  );

  const kcalRingColor = diet.overKcal ? '#DC2626' : '#2563EB';
  const workoutRingColor = day.type === 'cycling' ? '#2563EB' : '#059669';

  mainEl.innerHTML = `
    <!-- 1. Tour Countdown + 12-Week Progress Hero -->
    <section class="countdown-hero" aria-label="420-Mile Bike Tour Countdown">
      <div class="countdown-top">
        <div>
          <div class="countdown-num">${Math.max(0, stats.daysToTour)}<span style="font-size:18px;font-weight:600;margin-left:5px;">days</span></div>
          <div class="countdown-label">To 7-Day, 420-Mile Bike Tour (${esc(store.state.tourDate)})</div>
        </div>
        <span class="tour-badge-dark mono">7 × 60 mi</span>
      </div>

      <div>
        <div class="row-between" style="font-size:12px;color:rgba(255,255,255,0.8);margin-bottom:6px;">
          <span>12-Week Plan Progress</span>
          <span class="mono">${stats.completedDays}/84 (${stats.completionPct}%)</span>
        </div>
        <div class="progress-track" style="background:rgba(255,255,255,0.16);">
          <div class="progress-fill" style="width:${stats.completionPct}%;background:#34D399;"></div>
        </div>
      </div>

      <div class="hero-mini-stats">
        <div>
          <div class="hero-mini-val">${stats.totalMilesLogged} mi</div>
          <div class="hero-mini-lbl">of ${stats.totalMilesPlanned} mi</div>
        </div>
        <div>
          <div class="hero-mini-val">${stats.streak}d</div>
          <div class="hero-mini-lbl">Active streak</div>
        </div>
        <div>
          <div class="hero-mini-val">172→160</div>
          <div class="hero-mini-lbl">Cut target lbs</div>
        </div>
      </div>
    </section>

    <!-- 2. Today's Workout Summary Card -->
    <section class="card overview-card" aria-label="Today's Workout Summary">
      <div class="row-between">
        <div class="section-label" style="margin:0;">Today’s Workout · ${day.dayKey} (${day.dayName})</div>
        <span class="meta-chip mono">${day.durationMin} min cap</span>
      </div>
      <div class="overview-head">
        <div class="overview-left">
          ${buildRingSVG(workoutDone.pct, workoutRingColor)}
          <div style="min-width:0;">
            <div class="overview-title">${esc(day.title)}</div>
            <div class="overview-sub">${esc(day.category)} · <span class="mono">${esc(workoutDone.label)}</span></div>
          </div>
        </div>
        <button class="pill-cta ${day.type === 'cycling' ? 'solid-cobalt' : 'solid-emerald'}" id="home-open-workout-btn" data-action="go-exercise" type="button">
          ${workoutDone.completed ? 'Review' : 'Start →'}
        </button>
      </div>
    </section>

    <!-- 3. Today's Nutrition Summary Card -->
    <section class="card overview-card" aria-label="Today's Nutrition Summary">
      <div class="row-between">
        <div class="section-label" style="margin:0;">Today’s Nutrition</div>
        <span class="diet-type-badge ${diet.targets.dayType}">${esc(diet.targets.shortBadge)}</span>
      </div>
      <div class="overview-head">
        <div class="overview-left">
          ${buildRingSVG(diet.pct.kcal, kcalRingColor)}
          <div style="min-width:0;">
            <div class="overview-title mono" style="font-size:14.5px;white-space:nowrap;">${diet.eaten.kcal.toLocaleString()} / ${diet.targets.kcal.toLocaleString()} kcal</div>
            <div class="overview-sub">
              ${
                diet.remaining.kcal >= 0
                  ? `<strong class="mono" style="color:var(--cobalt);">${diet.remaining.kcal.toLocaleString()} kcal</strong> left · ${diet.mealsCount} meal${diet.mealsCount === 1 ? '' : 's'}`
                  : `<strong class="mono" style="color:var(--macro-over);">${Math.abs(diet.remaining.kcal).toLocaleString()} kcal over</strong> · ${diet.mealsCount} meal${diet.mealsCount === 1 ? '' : 's'}`
              }
            </div>
          </div>
        </div>
        <button class="pill-cta cobalt" id="home-log-meal-btn" data-action="go-diet" type="button">
          Log Meal
        </button>
      </div>

      <div class="macro-grid-3">
        ${buildMacroMiniHTML('Protein', diet.eaten.protein, diet.targets.protein, diet.remaining.protein, diet.pct.protein, 'p')}
        ${buildMacroMiniHTML('Carbs', diet.eaten.carbs, diet.targets.carbs, diet.remaining.carbs, diet.pct.carbs, 'c')}
        ${buildMacroMiniHTML('Fat', diet.eaten.fat, diet.targets.fat, diet.remaining.fat, diet.pct.fat, 'f')}
      </div>

      <div style="display:flex;gap:8px;">
        <button class="capture-btn primary" style="flex:1;height:40px;" data-action="snap-photo" type="button">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
          <span>Snap Meal Photo</span>
        </button>
        <button class="capture-btn secondary" style="height:40px;padding:0 12px;" data-action="open-usda-search" type="button">
          Search USDA
        </button>
      </div>
    </section>

    <!-- 4. Today's PCL Knee Check-In Status -->
    ${buildKneeCardHTML()}

    <!-- 5. 12-Week Mileage Mini Chart & Antigravity Coach Sync -->
    <section class="card card-tight">
      <div class="row-between">
        <div class="section-label" style="margin:0;">12-Week Prep Mileage</div>
        <span class="small muted mono">${stats.totalMilesLogged}/${stats.totalMilesPlanned} mi</span>
      </div>
      <div class="bar-chart" aria-label="12 week mileage chart">
        ${stats.weeklyStats
          .map((w) => {
            const planH = Math.max(10, Math.round((w.plannedMiles / maxWeekMiles) * 68));
            const actualPct =
              w.plannedMiles > 0
                ? Math.min(100, Math.round((w.loggedMiles / w.plannedMiles) * 100))
                : 0;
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

    <section class="card card-tight">
      <div class="row-between" style="margin-bottom:6px;">
        <div>
          <div class="section-label" style="margin-bottom:2px;">Antigravity Coach Sync</div>
          <div class="small muted">
            Training + PCL + Diet (${adherence7d.daysLogged}d logged${adherence7d.avgProteinG != null ? ` · avg ${adherence7d.avgProteinG}g P` : ''})
          </div>
        </div>
        <button class="pill-cta emerald" data-action="open-coach-modal" type="button">Sync / Patch</button>
      </div>
      <button class="secondary-btn" style="width:100%;height:40px;" data-action="copy-snapshot" type="button">
        1-Tap Copy Coach Snapshot
      </button>
    </section>
  `;
}

function buildMacroMiniHTML(label, eaten, target, rem, pct, cls) {
  const isOver = rem < 0;
  return `
    <div class="macro-mini-box">
      <div class="macro-mini-top">
        <span>${label}</span>
        <span class="mono">${Math.round(target)}g</span>
      </div>
      <div class="macro-mini-nums">${Math.round(eaten)}g</div>
      <div class="mini-bar-track">
        <div class="mini-bar-fill ${isOver ? 'over' : cls}" style="width:${pct}%"></div>
      </div>
      <div class="macro-mini-rem mono">${isOver ? `${Math.abs(Math.round(rem))}g over` : `${Math.round(rem)}g left`}</div>
    </div>
  `;
}

// ---------- Guided Cycling Interval Player Renderer ----------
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

      <div class="progress-track">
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
        <span>Block ${ts.blockIndex + 1} of ${ts.intervals.length} · ${ts.overallPct.toFixed(0)}%</span>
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
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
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

// ---------- TAB 2: EXERCISE (Today Check-Off + 12-Week Plan Switcher) ----------
function renderExerciseTab() {
  const switcherHTML = `
    <div class="segmented-tabs" role="tablist" aria-label="Exercise View">
      <button class="segmented-tab ${ui.exerciseView === 'today' ? 'active' : ''}" data-ex-view="today" type="button">Workout</button>
      <button class="segmented-tab ${ui.exerciseView === 'plan' ? 'active' : ''}" data-ex-view="plan" type="button">12-Week Plan</button>
    </div>
  `;

  if (ui.exerciseView === 'plan') {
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

  const heroHTML = `
    <section class="card workout-hero" aria-label="Workout Summary">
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
          <div class="progress-fill ${day.type === 'cycling' ? 'ride' : ''}" style="width:${completion.pct}%"></div>
        </div>
        <span class="progress-caption mono">${esc(completion.label)}</span>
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
                      : 'First session — weights remembered automatically in lbs'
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
            <input id="ride-miles-input" class="field-input mono" type="number" inputmode="decimal" step="0.1" min="0" value="${esc(milesVal)}" />
          </div>
          <div>
            <label class="field-label" for="ride-rpe-input">Avg Effort (RPE 1–10)</label>
            <input id="ride-rpe-input" class="field-input mono" type="number" inputmode="numeric" min="1" max="10" value="${esc(rpeVal)}" />
          </div>
        </div>
        <button id="complete-ride-btn" class="primary-btn ${log.completed ? 'done-btn' : ''}" data-action="toggle-ride-complete" type="button">
          ${log.completed ? `✓ Ride Completed (${milesVal} mi) · Tap to Undo` : `Complete Ride (${milesVal} mi)`}
        </button>
      </section>
    `;
  }

  mainEl.innerHTML = `
    ${switcherHTML}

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

    ${buildKneeCardHTML()}
    ${heroHTML}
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

  mainEl.innerHTML = `
    ${switcherHTML}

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
        <div style="text-align:right;flex-shrink:0;">
          <div class="mono" style="font-size:13.5px;font-weight:700;color:var(--cobalt);white-space:nowrap;">${wStat.loggedMiles}/${weekObj.plannedMiles} mi</div>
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

// ---------- TAB 3: DIET (Cut Tracker + Photo-to-Macro + Chronological Log) ----------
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
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </button>
        <div class="day-selector-label">
          ${isToday ? 'Today' : formatDateShort(date)} <span>(${date.slice(5)})</span>
        </div>
        <button class="day-step-btn" data-action="next-diet-day" type="button" aria-label="Next Nutrition Day">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
        </button>
      </div>
      ${
        !isToday
          ? `<button class="today-jump-btn" data-action="jump-diet-today" type="button">Today</button>`
          : `<span class="diet-type-badge ${targets.dayType}">${esc(targets.shortBadge)}</span>`
      }
    </div>

    ${
      targets.isWeek12Taper
        ? `
      <div class="taper-banner">
        <strong>Week 12 Taper Reminder:</strong> Switch to <strong>~${effTargets.taperKcal.toLocaleString()} kcal maintenance</strong> to top off muscle glycogen before Day 1 of your 7×60 mi bike tour!
      </div>
    `
        : ''
    }

    <!-- Eaten vs Remaining Hero Card -->
    <section class="card" aria-label="Daily Calories and Macros Summary">
      <div class="row-between" style="margin-bottom:4px;">
        <div class="section-label" style="margin:0;">12-Week Cut · 172 → 160 lbs</div>
        <button class="text-action-btn" data-action="open-settings-modal" type="button">Edit Targets</button>
      </div>

      <div class="kcal-dual-row">
        <div class="kcal-stat-block">
          <div class="kcal-big emerald">${eaten.kcal.toLocaleString()}</div>
          <div class="kcal-sub">Eaten of ${targets.kcal.toLocaleString()} kcal</div>
        </div>
        <div class="kcal-divider"></div>
        <div class="kcal-stat-block right">
          <div class="kcal-big ${remaining.kcal < 0 ? 'over' : 'cobalt'}">${Math.abs(remaining.kcal).toLocaleString()}</div>
          <div class="kcal-sub">${remaining.kcal < 0 ? 'kcal over target' : 'kcal remaining'}</div>
        </div>
      </div>

      <div class="progress-track" style="margin-bottom:12px;">
        <div class="progress-fill ${summary.overKcal ? 'over' : 'ride'}" style="width:${pct.kcal}%"></div>
      </div>

      <div class="macro-grid-3">
        ${buildMacroMiniHTML('Protein', eaten.protein, targets.protein, remaining.protein, pct.protein, 'p')}
        ${buildMacroMiniHTML('Carbs', eaten.carbs, targets.carbs, remaining.carbs, pct.carbs, 'c')}
        ${buildMacroMiniHTML('Fat', eaten.fat, targets.fat, remaining.fat, pct.fat, 'f')}
      </div>

      <div class="small muted" style="margin-top:10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span>${esc(targets.dayTypeLabel)}</span>
        <span class="mono">W12 Taper: ~${effTargets.taperKcal} kcal</span>
      </div>
    </section>

    <!-- 3-Way Quick Log Bar (Camera / Gallery / Manual USDA) -->
    <div class="diet-action-bar">
      <button class="capture-btn primary" id="diet-snap-photo-btn" data-action="snap-photo" type="button">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
        <span>Snap Photo</span>
      </button>
      <button class="capture-btn secondary" id="diet-gallery-btn" data-action="pick-gallery" type="button">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
        <span>Gallery</span>
      </button>
      <button class="capture-btn emerald-soft" id="diet-search-usda-btn" data-action="open-usda-search" type="button">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <span>USDA</span>
      </button>
    </div>

    ${
      !store.state.apiKeys.geminiApiKey
        ? `
      <div class="card card-tight" style="background:var(--cobalt-soft);border-color:var(--cobalt-border);">
        <div class="row-between">
          <div class="small" style="color:var(--ink-1);">
            <strong>Photo-to-Macro Setup:</strong> Add your Gemini API key in Settings to snap photos (Vision identifies foods/grams → USDA FDC computes exact macros). Manual USDA search works right now!
          </div>
          <button class="pill-cta solid-cobalt" data-action="open-settings-modal" type="button">Setup</button>
        </div>
      </div>
    `
        : ''
    }

    <!-- Chronological Meal Log -->
    <div class="row-between" style="margin-top:2px;">
      <div class="section-label" style="margin:0;">Meals Logged (${meals.length})</div>
      <span class="small muted">USDA FoodData Central · IndexedDB</span>
    </div>

    ${
      meals.length === 0
        ? `
      <section class="card" style="text-align:center;padding:24px 16px;">
        <div style="font-size:15px;font-weight:700;margin-bottom:4px;">No meals logged for ${isToday ? 'today' : formatDateShort(date)}</div>
        <p class="small muted" style="margin:0 0 14px;">
          Snap a meal photo or search USDA FoodData Central to calculate exact per-100g macros.
        </p>
        <button class="secondary-btn" data-action="open-usda-search" type="button">Search USDA Foods</button>
      </section>
    `
        : `
      <div class="meal-list">
        ${meals
          .map((m) => {
            const photo = store.getPhoto(m.photoId);
            return `
              <article class="meal-card" data-meal-id="${esc(m.id)}">
                <div class="meal-top">
                  ${
                    photo?.thumbDataUrl
                      ? `<img class="meal-thumb" src="${photo.thumbDataUrl}" alt="${esc(m.mealName)}" data-view-photo="${esc(m.photoId)}" data-photo-title="${esc(m.mealName)}" />`
                      : `<div class="meal-thumb-placeholder" aria-hidden="true">
                           <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3v18"></path><path d="M7 3v5a4 4 0 0 0 8 0V3"></path><path d="M19 3v7a2 2 0 0 1-2 2h-1"></path><path d="M19 12v9"></path></svg>
                         </div>`
                  }
                  <div class="meal-info">
                    <div class="meal-title-row">
                      <span class="meal-title">${esc(m.mealName)}</span>
                      <span class="meal-time mono">${esc(formatTime12h(m.time))}</span>
                    </div>
                    <div class="meal-macros-line">
                      <span class="m-pill kcal">${m.totals.kcal} kcal</span>
                      <span class="m-pill p">${m.totals.protein}g P</span>
                      <span class="m-pill c">${m.totals.carbs}g C</span>
                      <span class="m-pill f">${m.totals.fat}g F</span>
                    </div>
                  </div>
                </div>

                <div class="meal-items-list">
                  ${(m.items || [])
                    .map(
                      (it) => `
                    <div class="meal-item-line">
                      <div class="meal-item-name">
                        <span>${esc(it.name)} <strong class="mono">(${it.grams}g)</strong></span>
                        <span class="meal-item-usda">USDA: ${esc(it.usda?.description || '')}</span>
                      </div>
                      <div class="meal-item-right">${it.macros.kcal} kcal · ${it.macros.protein}P</div>
                    </div>
                  `
                    )
                    .join('')}
                </div>

                <div class="meal-footer-actions">
                  <span class="small muted">${m.source === 'photo' ? 'Photo → USDA' : 'USDA Manual'} · ${(m.items || []).length} item${(m.items || []).length === 1 ? '' : 's'}</span>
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
  `;
}

// ---------- MODALS: Photo Loading, Meal Review/Swap, USDA Search, Coach Sync, Settings ----------
function renderModal() {
  if (!ui.modal) {
    modalRoot.innerHTML = '';
    return;
  }

  if (ui.modal === 'photo_loading') {
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-sheet">
          <div class="modal-header">
            <h2 class="modal-title">Photo → USDA Pipeline</h2>
            <button class="text-action-btn" data-modal-action="close" type="button">Cancel</button>
          </div>
          <div class="modal-body">
            ${ui.photoPreviewUrl ? `<img class="review-photo-banner" src="${ui.photoPreviewUrl}" alt="Meal preview" />` : ''}
            ${
              ui.photoError
                ? `
              <div class="preview-box error">
                <div style="font-weight:700;">Could not analyze photo</div>
                <div class="small">${esc(ui.photoError)}</div>
                <div style="display:flex;gap:8px;margin-top:6px;">
                  <button class="secondary-btn" data-action="open-settings-modal" type="button">Check API Key</button>
                  <button class="primary-btn cobalt-btn" style="height:42px;" data-action="open-usda-search" type="button">Log via USDA Search</button>
                </div>
              </div>
            `
                : `
              <div class="loading-box">
                <div class="spinner"></div>
                <div style="font-weight:700;font-size:14.5px;">${esc(ui.photoStatusText)}</div>
                <div class="small muted">Vision identifies items &amp; grams only · Exact calories &amp; macros computed mathematically from USDA FoodData Central.</div>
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

  if (ui.modal === 'usda_search') {
    renderUsdaSearchModal();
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
        <div class="modal-sheet" style="background:#0F172A;color:#FFFFFF;" onclick="event.stopPropagation()">
          <div class="modal-header" style="background:#0F172A;border-color:rgba(255,255,255,0.12);color:#FFFFFF;">
            <h2 class="modal-title">${esc(ui.viewerPhotoTitle)}</h2>
            <button class="text-action-btn" style="color:#FFFFFF;" data-modal-action="close" type="button">Close</button>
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
          <h2 class="modal-title">${draft.id ? 'Edit Meal (USDA)' : 'Review Meal · USDA Exact'}</h2>
          <button class="text-action-btn" data-modal-action="close" type="button">Cancel</button>
        </div>

        <div class="modal-body">
          ${photoUrl ? `<img class="review-photo-banner" src="${photoUrl}" alt="Meal photo" />` : ''}

          <div class="review-totals-strip" id="review-totals-strip">
            <div><div class="review-tot-val">${totals.kcal}</div><div class="review-tot-lbl">kcal</div></div>
            <div><div class="review-tot-val" style="color:#6EE7B7;">${totals.protein}g</div><div class="review-tot-lbl">Protein</div></div>
            <div><div class="review-tot-val" style="color:#93C5FD;">${totals.carbs}g</div><div class="review-tot-lbl">Carbs</div></div>
            <div><div class="review-tot-val" style="color:#FCD34D;">${totals.fat}g</div><div class="review-tot-lbl">Fat</div></div>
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
            draft.warnings?.length
              ? `<div class="taper-banner">${esc(draft.warnings.join(' '))}</div>`
              : ''
          }

          ${
            draft.items.length === 0
              ? `<div class="card card-tight" style="text-align:center;">
                   <div class="small muted">No items yet — tap below to add from USDA FoodData Central.</div>
                 </div>`
              : draft.items
                  .map((it) => {
                    const isSwapOpen = ui.swapOpenItemId === it.id;
                    const p100 = it.usda?.per100g || { kcal: 0, protein: 0, carbs: 0, fat: 0 };
                    return `
                      <div class="review-item-card" data-review-item="${esc(it.id)}">
                        <div class="row-between">
                          <div style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;">
                            <strong style="font-size:14px;">${esc(it.name)}</strong>
                            ${it.confidence ? `<span class="conf-pill ${esc(it.confidence)}">${esc(it.confidence)}</span>` : ''}
                          </div>
                          <button class="text-action-btn danger" data-remove-review-item="${esc(it.id)}" type="button">Remove</button>
                        </div>

                        ${it.portionNote ? `<div class="small muted" style="font-size:11.5px;">Visual cue: ${esc(it.portionNote)}</div>` : ''}

                        <div class="usda-match-box">
                          <div class="row-between" style="align-items:flex-start;">
                            <div style="min-width:0;">
                              <div class="usda-match-title">${esc(it.usda?.description || 'Unmatched')}</div>
                              <div class="usda-match-meta mono">
                                ${esc(it.usda?.dataType || 'USDA')}${it.usda?.fdcId ? ` #${it.usda.fdcId}` : ''} · /100g: ${p100.kcal} kcal · ${p100.protein}P · ${p100.carbs}C · ${p100.fat}F
                              </div>
                            </div>
                            <button class="text-action-btn" style="color:var(--cobalt);" data-toggle-swap="${esc(it.id)}" type="button">
                              ${isSwapOpen ? 'Done' : 'Swap'}
                            </button>
                          </div>
                        </div>

                        <div class="gram-stepper-row">
                          <div class="gram-stepper">
                            <button class="gram-step-btn" data-gram-delta="${esc(it.id)}" data-delta="-25" type="button">-25g</button>
                            <input
                              class="gram-input"
                              type="number"
                              inputmode="numeric"
                              min="1"
                              value="${it.grams}"
                              data-gram-input="${esc(it.id)}"
                              aria-label="Grams for ${esc(it.name)}"
                            />
                            <button class="gram-step-btn" data-gram-delta="${esc(it.id)}" data-delta="25" type="button">+25g</button>
                          </div>
                          <div class="mono" style="font-size:12px;font-weight:700;text-align:right;" id="item-macros-${esc(it.id)}">
                            ${it.macros.kcal} kcal<br/>
                            <span style="color:var(--accent);">${it.macros.protein}P</span> · <span style="color:var(--cobalt);">${it.macros.carbs}C</span> · <span style="color:var(--macro-f);">${it.macros.fat}F</span>
                          </div>
                        </div>

                        ${
                          isSwapOpen
                            ? `
                          <div class="swap-panel">
                            <div style="display:flex;gap:6px;">
                              <input id="swap-search-input" class="field-input" style="height:36px;font-size:13px;" type="text" placeholder="Search USDA FoodData Central..." value="${esc(ui.swapQuery)}" />
                              <button class="secondary-btn" style="height:36px;padding:0 12px;" data-action="run-swap-search" type="button">Search</button>
                            </div>
                            ${ui.swapLoading ? `<div class="small muted">Searching USDA FDC…</div>` : ''}
                            ${ui.swapWarning ? `<div class="small" style="color:var(--pcl-amber-ink);">${esc(ui.swapWarning)}</div>` : ''}
                            <div style="display:flex;flex-direction:column;gap:5px;max-height:200px;overflow-y:auto;">
                              ${(ui.swapResults.length > 0 ? ui.swapResults : it.alternatives || [])
                                .map(
                                  (cand, cIdx) => `
                                <button class="usda-result-btn ${cand.fdcId && cand.fdcId === it.usda?.fdcId ? 'active' : ''}" data-pick-swap-idx="${cIdx}" data-swap-item-id="${esc(it.id)}" type="button">
                                  <div style="font-size:12.5px;font-weight:700;line-height:1.3;">${esc(cand.description)}</div>
                                  <div class="small mono muted" style="font-size:11px;margin-top:2px;">
                                    ${esc(cand.dataType)} · /100g: ${cand.per100g.kcal} kcal · ${cand.per100g.protein}P · ${cand.per100g.carbs}C · ${cand.per100g.fat}F
                                  </div>
                                </button>
                              `
                                )
                                .join('')}
                            </div>
                          </div>
                        `
                            : ''
                        }
                      </div>
                    `;
                  })
                  .join('')
          }

          <button class="secondary-btn" style="width:100%;" data-action="add-usda-to-review" type="button">
            + Add Another USDA Food Item
          </button>
        </div>

        <div class="modal-footer">
          <button class="primary-btn" id="save-reviewed-meal-btn" data-action="save-meal-draft" type="button" ${draft.items.length === 0 ? 'disabled' : ''}>
            Save Meal (${totals.kcal} kcal · ${totals.protein}g P)
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderUsdaSearchModal() {
  const recent = store.getRecentUsdaFoods(8);
  const sel = ui.usdaSelectedFood;
  const selMacros = sel ? computeMacrosFromUSDA(sel.per100g, ui.usdaSelectedGrams) : null;

  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">${ui.usdaAppendToReview ? 'Add USDA Food to Meal' : 'USDA FoodData Central Search'}</h2>
          <button class="text-action-btn" data-modal-action="close-usda" type="button">${ui.usdaAppendToReview ? 'Back' : 'Close'}</button>
        </div>

        <div class="modal-body">
          <div style="display:flex;gap:7px;">
            <input id="usda-manual-input" class="field-input" type="search" placeholder="e.g. grilled chicken breast, jasmine rice, greek yogurt..." value="${esc(ui.usdaSearchQuery)}" />
            <button class="primary-btn cobalt-btn" id="usda-manual-search-btn" style="width:auto;padding:0 16px;height:40px;" data-action="run-usda-search" type="button">Search</button>
          </div>

          <div class="row-between">
            <span class="small muted">Foundation · SR Legacy · Survey (FNDDS)</span>
            <label class="small" style="display:flex;align-items:center;gap:5px;cursor:pointer;">
              <input id="usda-branded-toggle" type="checkbox" ${ui.usdaIncludeBranded ? 'checked' : ''} />
              <span>Include Branded</span>
            </label>
          </div>

          ${
            sel
              ? `
            <div class="card card-tight" style="border-color:var(--cobalt-border);background:var(--cobalt-soft);">
              <div class="section-label" style="color:var(--cobalt);margin-bottom:3px;">Selected USDA Food</div>
              <div style="font-weight:700;font-size:13.5px;margin-bottom:4px;">${esc(sel.description)}</div>
              <div class="small mono muted" style="margin-bottom:10px;">
                ${esc(sel.dataType)}${sel.fdcId ? ` #${sel.fdcId}` : ''} · /100g: ${sel.per100g.kcal} kcal · ${sel.per100g.protein}P · ${sel.per100g.carbs}C · ${sel.per100g.fat}F
              </div>

              <div class="gram-stepper-row" style="margin-bottom:10px;">
                <div class="gram-stepper">
                  ${[50, 100, 150, 200]
                    .map(
                      (g) =>
                        `<button class="gram-step-btn" data-usda-gram-preset="${g}" type="button">${g}g</button>`
                    )
                    .join('')}
                </div>
                <div style="display:flex;align-items:center;gap:4px;">
                  <input id="usda-selected-grams" class="gram-input" type="number" inputmode="numeric" min="1" value="${ui.usdaSelectedGrams}" />
                  <span class="small mono">g</span>
                </div>
              </div>

              <div class="row-between" style="margin-bottom:10px;">
                <span class="mono" style="font-weight:700;font-size:13.5px;" id="usda-selected-preview">
                  ${selMacros.kcal} kcal · ${selMacros.protein}g P · ${selMacros.carbs}g C · ${selMacros.fat}g F
                </span>
              </div>

              <button class="primary-btn" id="confirm-usda-add-btn" data-action="confirm-usda-food" type="button" style="height:42px;">
                ${ui.usdaAppendToReview ? 'Add to Current Meal' : 'Add & Review Meal'}
              </button>
            </div>
          `
              : ''
          }

          ${ui.usdaLoading ? `<div class="loading-box" style="padding:18px;"><div class="spinner"></div><div class="small muted">Querying USDA FoodData Central…</div></div>` : ''}
          ${ui.usdaWarning ? `<div class="taper-banner">${esc(ui.usdaWarning)}</div>` : ''}

          ${
            !ui.usdaLoading && ui.usdaResults.length > 0
              ? `
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${ui.usdaResults
                .map(
                  (f, idx) => `
                <button class="usda-result-btn ${sel && sel.fdcId === f.fdcId && sel.description === f.description ? 'active' : ''}" data-select-usda-idx="${idx}" type="button">
                  <div style="font-size:13px;font-weight:700;line-height:1.3;">${esc(f.description)}</div>
                  <div class="small mono muted" style="font-size:11px;margin-top:2px;">
                    ${esc(f.dataType)}${f.fdcId ? ` #${f.fdcId}` : ''} · /100g: ${f.per100g.kcal} kcal · ${f.per100g.protein}P · ${f.per100g.carbs}C · ${f.per100g.fat}F
                  </div>
                </button>
              `
                )
                .join('')}
            </div>
          `
              : ''
          }

          ${
            !ui.usdaLoading && ui.usdaResults.length === 0 && recent.length > 0
              ? `
            <div>
              <div class="section-label">Recently Logged USDA Foods</div>
              <div class="recent-chips">
                ${recent
                  .map(
                    (rf, idx) =>
                      `<button class="recent-food-chip" data-select-recent-idx="${idx}" type="button">${esc(rf.description.split(',')[0])} (${rf.lastGrams}g)</button>`
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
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
          <section class="card card-tight">
            <div class="section-label">1 · Export Progress Snapshot</div>
            <p class="small muted" style="margin:0 0 10px;">
              Bundles training (${stats.completedDays}/84, ${stats.totalMilesLogged} mi), latest lift lbs, PCL knee trend (${knee.todayStatus.label}), and 7-day calorie &amp; protein cut adherence (${adherence.daysLogged}d logged${adherence.avgKcal != null ? ` · avg ${adherence.avgKcal} kcal / ${adherence.avgProteinG}g P` : ''}).
            </p>
            <div class="sync-actions">
              <button class="primary-btn" id="copy-snapshot-btn" data-action="copy-snapshot" type="button" style="height:42px;">
                Copy Coach Snapshot
              </button>
              <button class="secondary-btn" id="download-snapshot-btn" data-action="download-snapshot" type="button" style="height:42px;">
                .JSON
              </button>
            </div>
          </section>

          <section class="card card-tight">
            <div class="row-between" style="margin-bottom:6px;">
              <div class="section-label" style="margin:0;">2 · Apply CADENCE_PATCH_V1</div>
              <div style="display:flex;gap:4px;">
                <button class="text-action-btn" id="load-example-patch-btn" data-action="load-example-patch" type="button">Load Example</button>
                <button class="text-action-btn" id="clear-patch-btn" data-action="clear-patch" type="button">Clear</button>
              </div>
            </div>
            <p class="small muted" style="margin:0 0 8px;">
              Paste a <span class="mono">CADENCE_PATCH_V1</span> JSON block (training &amp; diet ops). Live diff previews below before applying.
            </p>
            <textarea id="patch-json-input" class="patch-textarea" placeholder="Paste CADENCE_PATCH_V1 JSON here..." spellcheck="false">${esc(ui.patchDraftText)}</textarea>
            <div id="patch-preview-root"></div>
          </section>

          <section class="card card-tight">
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
                      <div style="font-weight:700;font-size:13px;">${esc(p.patchId)}</div>
                      <div class="small muted">${esc(p.coachSummary)}</div>
                      <div class="small mono" style="color:var(--ink-3);margin-top:2px;">Applied ${(p.appliedAt || '').slice(0, 10)} · ${(p.operations || []).length} ops</div>
                    </div>
                    <button class="revert-btn" data-revert-patch="${esc(p.patchId)}" type="button">Undo</button>
                  </div>
                `
                    )
                    .join('')
                : `<p class="small muted" style="margin:0;">No patches applied yet — running baseline 12-week plan.</p>`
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
      <button class="primary-btn" id="apply-patch-btn" data-action="apply-patch" type="button" style="height:42px;">
        Apply CADENCE_PATCH_V1 to Plan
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
          <h2 class="modal-title">Settings &amp; Nutrition Targets</h2>
          <button class="text-action-btn" data-modal-action="close" type="button">Done</button>
        </div>

        <div class="modal-body">
          <section class="card card-tight">
            <div class="section-label">Photo-to-Macro API Keys (Stored Locally Only)</div>
            <div style="display:flex;flex-direction:column;gap:10px;">
              <div>
                <label class="field-label" for="set-gemini-key">Gemini API Key (Food &amp; Gram ID only)</label>
                <input id="set-gemini-key" class="field-input mono" type="password" autocomplete="off" placeholder="AIza..." value="${esc(keys.geminiApiKey)}" />
              </div>
              <div class="settings-grid">
                <div>
                  <label class="field-label" for="set-gemini-model">Gemini Vision Model</label>
                  <select id="set-gemini-model" class="field-input" style="font-size:12.5px;padding:0 8px;">
                    <option value="gemini-2.5-flash" ${keys.geminiModel === 'gemini-2.5-flash' ? 'selected' : ''}>gemini-2.5-flash</option>
                    <option value="gemini-2.0-flash" ${keys.geminiModel === 'gemini-2.0-flash' ? 'selected' : ''}>gemini-2.0-flash</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="set-usda-key">USDA FDC Key (Optional)</label>
                  <input id="set-usda-key" class="field-input mono" type="password" autocomplete="off" placeholder="DEMO_KEY" value="${esc(keys.usdaApiKey)}" />
                </div>
              </div>
              <div class="small muted">
                Keys stay strictly on your device. USDA defaults to <span class="mono">DEMO_KEY</span>; get a free high-limit key at <a href="https://fdc.nal.usda.gov/api-key-signup/" target="_blank" rel="noopener" style="color:var(--cobalt);">fdc.nal.usda.gov</a>.
              </div>
            </div>
          </section>

          <section class="card card-tight">
            <div class="section-label">12-Week Cut Targets (172 → 160 lbs · 5'9")</div>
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
                <label class="field-label" for="set-carbs">Base Carbs (g)</label>
                <input id="set-carbs" class="field-input mono" type="number" step="5" value="${dt.carbsG}" />
              </div>
              <div>
                <label class="field-label" for="set-fat">Fat (g)</label>
                <input id="set-fat" class="field-input mono" type="number" step="5" value="${dt.fatG}" />
              </div>
            </div>
            <div class="toggle-row">
              <div>
                <div style="font-weight:600;">Auto-Switch Week 12 Maintenance</div>
                <div class="small muted">Switches to ~${dt.taperKcal} kcal during Week 12 taper</div>
              </div>
              <button class="switch-btn ${dt.taperAutoSwitch ? 'on' : ''}" data-action="toggle-taper-auto" type="button"></button>
            </div>
          </section>

          <section class="card card-tight">
            <div class="section-label">Tour Dates &amp; Timer Preferences</div>
            <div class="settings-grid" style="margin-bottom:8px;">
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
                <div class="small muted">Launches floating rest timer on set check-off</div>
              </div>
              <button class="switch-btn ${store.state.autoRestTimer ? 'on' : ''}" data-action="toggle-auto-rest" type="button"></button>
            </div>
            <div class="toggle-row">
              <div>
                <div style="font-weight:600;">Interval &amp; Rest Audio Cues</div>
                <div class="small muted">Web Audio chimes for cycling transitions &amp; rest</div>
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

// ---------- Photo Capture & Two-Step Analysis Handler ----------
async function handleSelectedPhotoFile(file) {
  if (!file) return;
  ui.modal = 'photo_loading';
  ui.photoError = null;
  ui.photoPreviewUrl = null;
  ui.photoStatusText = 'Compressing meal photo…';
  renderModal();

  try {
    const compressed = await compressMealPhoto(file);
    ui.photoPreviewUrl = compressed.fullDataUrl;
    renderModal();

    const analysis = await analyzePhotoToUsdaMeal(
      compressed,
      {
        geminiApiKey: store.state.apiKeys.geminiApiKey,
        geminiModel: store.state.apiKeys.geminiModel,
        usdaApiKey: store.state.apiKeys.usdaApiKey,
      },
      (statusMsg) => {
        ui.photoStatusText = statusMsg;
        renderModal();
      }
    );

    ui.mealDraft = {
      id: null,
      date: store.state.selectedDietDate || todayISO(),
      time: nowHHMM(),
      mealName: analysis.mealName,
      source: 'photo',
      photoId: null,
      photoRecord: compressed,
      items: analysis.items,
      warnings: analysis.warnings,
    };
    ui.swapOpenItemId = null;
    ui.modal = 'meal_review';
    renderModal();
  } catch (err) {
    ui.photoError = err?.message || 'Unexpected error analyzing meal photo.';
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

// ---------- USDA Live Search Helpers ----------
async function runManualUsdaSearch() {
  const q = ui.usdaSearchQuery.trim();
  if (!q) return;
  ui.usdaLoading = true;
  ui.usdaWarning = null;
  renderModal();

  const res = await searchUSDAFoods(q, {
    apiKey: store.state.apiKeys.usdaApiKey,
    includeBranded: ui.usdaIncludeBranded,
    pageSize: 12,
  });

  ui.usdaLoading = false;
  ui.usdaResults = res.results;
  ui.usdaWarning = res.warning;
  if (res.results.length === 0 && !res.warning) {
    ui.usdaWarning = 'No USDA matches found. Try simpler food terms (e.g. "chicken breast cooked").';
  }
  renderModal();
}

async function runSwapUsdaSearch() {
  const q = ui.swapQuery.trim();
  if (!q) return;
  ui.swapLoading = true;
  ui.swapWarning = null;
  renderModal();

  const res = await searchUSDAFoods(q, {
    apiKey: store.state.apiKeys.usdaApiKey,
    includeBranded: false,
    pageSize: 8,
  });
  ui.swapLoading = false;
  ui.swapResults = res.results;
  ui.swapWarning = res.warning;
  renderModal();
}

// ---------- Main Render Dispatcher ----------
function renderApp() {
  renderHeader();

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ui.activeTab);
  });

  if (ui.activeTab === 'home') renderHomeTab();
  else if (ui.activeTab === 'exercise') renderExerciseTab();
  else if (ui.activeTab === 'diet') renderDietTab();

  renderModal();
}

// ---------- Header & Bottom Nav Listeners ----------
document.querySelector('.bottom-nav').addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (!tabBtn) return;
  ui.activeTab = tabBtn.dataset.tab;
  if (ui.activeTab === 'exercise') {
    const curDay = getDayByKey(store.getPlan(), store.state.selectedDayKey);
    ui.planSelectedWeek = curDay.week;
  }
  renderApp();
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

// ---------- Shared Action Dispatcher (Main + Modals) ----------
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
    showToast('Coach Snapshot copied (Training + Diet)!');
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

// Main Content Click Delegation
mainEl.addEventListener('click', async (e) => {
  // Exercise sub-view toggle (Workout | 12-Week Plan)
  const exViewBtn = e.target.closest('[data-ex-view]');
  if (exViewBtn) {
    ui.exerciseView = exViewBtn.dataset.exView;
    if (ui.exerciseView === 'plan') {
      ui.planSelectedWeek = getDayByKey(store.getPlan(), store.state.selectedDayKey).week;
    }
    renderExerciseTab();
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

  // Manual Rest Trigger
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

  // PCL Knee Selectors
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
    renderExerciseTab();
    return;
  }
  const openDay = e.target.closest('[data-open-day]');
  if (openDay) {
    store.setSelectedDayKey(openDay.dataset.openDay);
    ui.exerciseView = 'today';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }

  // Diet meal edit / delete / view photo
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
      ui.swapOpenItemId = null;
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

  // Named Actions
  const actBtn = e.target.closest('[data-action]');
  if (!actBtn) return;
  const action = actBtn.dataset.action;

  if (action === 'go-exercise') {
    ui.activeTab = 'exercise';
    ui.exerciseView = 'today';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
  } else if (action === 'go-diet') {
    ui.activeTab = 'diet';
    store.setSelectedDietDate(todayISO());
    renderApp();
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
  } else if (action === 'snap-photo') {
    cameraInput.click();
  } else if (action === 'pick-gallery') {
    galleryInput.click();
  } else if (action === 'open-usda-search') {
    ui.usdaAppendToReview = false;
    ui.usdaSelectedFood = null;
    ui.usdaSelectedGrams = 150;
    ui.usdaWarning = null;
    ui.modal = 'usda_search';
    renderModal();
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

// Main Content Input Delegation (preserves mobile keyboard focus!)
mainEl.addEventListener('input', (e) => {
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
        ? `✓ Ride Completed (${e.target.value} mi) · Tap to Undo`
        : `Complete Ride (${e.target.value} mi)`;
    }
    return;
  }

  if (e.target.id === 'ride-rpe-input') {
    store.updateRideField(store.state.selectedDayKey, 'rpe', e.target.value || null);
  }
});

// ---------- Modal Event Delegation ----------
modalRoot.addEventListener('click', async (e) => {
  const closeAct = e.target.closest('[data-modal-action]');
  if (closeAct) {
    const act = closeAct.dataset.modalAction;
    if (act === 'close-usda' && ui.usdaAppendToReview) {
      ui.usdaAppendToReview = false;
      ui.modal = 'meal_review';
      renderModal();
    } else {
      ui.modal = null;
      renderModal();
    }
    return;
  }

  // Review screen: remove item
  const remItem = e.target.closest('[data-remove-review-item]');
  if (remItem && ui.mealDraft) {
    ui.mealDraft.items = ui.mealDraft.items.filter((i) => i.id !== remItem.dataset.removeReviewItem);
    renderModal();
    return;
  }

  // Review screen: gram delta (-25g / +25g)
  const gramDeltaBtn = e.target.closest('[data-gram-delta]');
  if (gramDeltaBtn && ui.mealDraft) {
    const itemId = gramDeltaBtn.dataset.gramDelta;
    const delta = Number(gramDeltaBtn.dataset.delta);
    const item = ui.mealDraft.items.find((i) => i.id === itemId);
    if (item) {
      item.grams = Math.max(5, Math.round((Number(item.grams) || 0) + delta));
      item.macros = computeMacrosFromUSDA(item.usda?.per100g, item.grams);
      renderModal();
    }
    return;
  }

  // Review screen: toggle USDA swap panel
  const swapToggle = e.target.closest('[data-toggle-swap]');
  if (swapToggle && ui.mealDraft) {
    const itemId = swapToggle.dataset.toggleSwap;
    if (ui.swapOpenItemId === itemId) {
      ui.swapOpenItemId = null;
    } else {
      ui.swapOpenItemId = itemId;
      const item = ui.mealDraft.items.find((i) => i.id === itemId);
      ui.swapQuery = item?.usdaQuery || item?.name || '';
      ui.swapResults = item?.alternatives || [];
      ui.swapWarning = null;
    }
    renderModal();
    return;
  }

  // Review screen: pick swapped USDA match
  const pickSwap = e.target.closest('[data-pick-swap-idx]');
  if (pickSwap && ui.mealDraft) {
    const itemId = pickSwap.dataset.swapItemId;
    const idx = Number(pickSwap.dataset.pickSwapIdx);
    const item = ui.mealDraft.items.find((i) => i.id === itemId);
    const pool = ui.swapResults.length > 0 ? ui.swapResults : item?.alternatives || [];
    const chosen = pool[idx];
    if (item && chosen) {
      item.usda = {
        fdcId: chosen.fdcId,
        description: chosen.description,
        dataType: chosen.dataType,
        per100g: chosen.per100g,
      };
      item.macros = computeMacrosFromUSDA(chosen.per100g, item.grams);
      ui.swapOpenItemId = null;
      showToast('Swapped USDA match & recalculated macros');
      renderModal();
    }
    return;
  }

  // Manual USDA Search: select result
  const selUsda = e.target.closest('[data-select-usda-idx]');
  if (selUsda) {
    const chosen = ui.usdaResults[Number(selUsda.dataset.selectUsdaIdx)];
    if (chosen) {
      ui.usdaSelectedFood = chosen;
      ui.usdaSelectedGrams = 150;
      renderModal();
    }
    return;
  }

  // Manual USDA Search: select recent food
  const selRecent = e.target.closest('[data-select-recent-idx]');
  if (selRecent) {
    const recent = store.getRecentUsdaFoods(8);
    const chosen = recent[Number(selRecent.dataset.selectRecentIdx)];
    if (chosen) {
      ui.usdaSelectedFood = chosen;
      ui.usdaSelectedGrams = chosen.lastGrams || 150;
      renderModal();
    }
    return;
  }

  // Manual USDA Search: gram preset
  const gramPreset = e.target.closest('[data-usda-gram-preset]');
  if (gramPreset) {
    ui.usdaSelectedGrams = Number(gramPreset.dataset.usdaGramPreset);
    renderModal();
    return;
  }

  // Coach Sync: revert patch
  const revertBtn = e.target.closest('[data-revert-patch]');
  if (revertBtn) {
    const pid = revertBtn.dataset.revertPatch;
    store.revertCoachPatch(pid);
    showToast(`Reverted patch ${pid}`);
    renderApp();
    return;
  }

  // Named Modal Actions
  const actBtn = e.target.closest('[data-action]');
  if (!actBtn) return;
  const action = actBtn.dataset.action;

  if (action === 'run-swap-search') {
    await runSwapUsdaSearch();
  } else if (action === 'run-usda-search') {
    await runManualUsdaSearch();
  } else if (action === 'add-usda-to-review') {
    ui.usdaAppendToReview = true;
    ui.usdaSelectedFood = null;
    ui.usdaSelectedGrams = 100;
    ui.usdaSearchQuery = '';
    ui.usdaResults = [];
    ui.usdaWarning = null;
    ui.modal = 'usda_search';
    renderModal();
  } else if (action === 'confirm-usda-food' && ui.usdaSelectedFood) {
    const food = ui.usdaSelectedFood;
    const grams = Math.max(1, Math.round(Number(ui.usdaSelectedGrams) || 100));
    const newItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: food.description.split(',')[0].trim() || food.description,
      usdaQuery: food.description,
      grams,
      confidence: null,
      portionNote: '',
      usda: {
        fdcId: food.fdcId,
        description: food.description,
        dataType: food.dataType,
        per100g: food.per100g,
      },
      alternatives: ui.usdaResults.slice(0, 6),
      macros: computeMacrosFromUSDA(food.per100g, grams),
    };

    if (ui.usdaAppendToReview && ui.mealDraft) {
      ui.mealDraft.items.push(newItem);
    } else {
      ui.mealDraft = {
        id: null,
        date: store.state.selectedDietDate || todayISO(),
        time: nowHHMM(),
        mealName: newItem.name,
        source: 'manual',
        photoId: null,
        photoRecord: null,
        items: [newItem],
        warnings: [],
      };
    }
    ui.usdaAppendToReview = false;
    ui.usdaSelectedFood = null;
    ui.modal = 'meal_review';
    renderModal();
  } else if (action === 'save-meal-draft' && ui.mealDraft) {
    await store.saveMeal(ui.mealDraft, ui.mealDraft.photoRecord || null);
    ui.modal = null;
    ui.mealDraft = null;
    ui.activeTab = 'diet';
    showToast('Meal saved to IndexedDB!');
    renderApp();
  } else if (action === 'open-settings-modal') {
    ui.modal = 'settings';
    renderModal();
  } else if (action === 'open-usda-search') {
    ui.usdaAppendToReview = false;
    ui.modal = 'usda_search';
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
    const uKey = document.getElementById('set-usda-key')?.value?.trim() ?? '';

    const liftKcal = Math.max(1200, Number(document.getElementById('set-lift-kcal')?.value) || 1900);
    const cycleKcal = Math.max(1400, Number(document.getElementById('set-cycle-kcal')?.value) || 2150);
    const taperKcal = Math.max(1600, Number(document.getElementById('set-taper-kcal')?.value) || 2500);
    const proteinG = Math.max(80, Number(document.getElementById('set-protein')?.value) || 155);
    const carbsG = Math.max(50, Number(document.getElementById('set-carbs')?.value) || 195);
    const fatG = Math.max(25, Number(document.getElementById('set-fat')?.value) || 60);

    const planStart = document.getElementById('plan-start-input')?.value;
    const tourDate = document.getElementById('tour-date-input')?.value;

    store.updateApiKeys({ geminiApiKey: gKey, geminiModel: gModel, usdaApiKey: uKey });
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

// Modal Input Delegation (zero focus loss while typing!)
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

  if (e.target.id === 'swap-search-input') {
    ui.swapQuery = e.target.value;
    return;
  }

  if (e.target.id === 'usda-manual-input') {
    ui.usdaSearchQuery = e.target.value;
    return;
  }

  if (e.target.id === 'usda-selected-grams' && ui.usdaSelectedFood) {
    ui.usdaSelectedGrams = Math.max(1, Number(e.target.value) || 1);
    const m = computeMacrosFromUSDA(ui.usdaSelectedFood.per100g, ui.usdaSelectedGrams);
    const prevEl = document.getElementById('usda-selected-preview');
    if (prevEl) {
      prevEl.textContent = `${m.kcal} kcal · ${m.protein}g P · ${m.carbs}g C · ${m.fat}g F`;
    }
    return;
  }

  const gramInp = e.target.closest('[data-gram-input]');
  if (gramInp && ui.mealDraft) {
    const itemId = gramInp.dataset.gramInput;
    const item = ui.mealDraft.items.find((i) => i.id === itemId);
    if (item) {
      item.grams = Math.max(1, Math.round(Number(gramInp.value) || 0));
      item.macros = computeMacrosFromUSDA(item.usda?.per100g, item.grams);
      // Update per-item readout + sticky meal totals strip without losing input focus!
      const itemEl = document.getElementById(`item-macros-${itemId}`);
      if (itemEl) {
        itemEl.innerHTML = `${item.macros.kcal} kcal<br/><span style="color:var(--accent);">${item.macros.protein}P</span> · <span style="color:var(--cobalt);">${item.macros.carbs}C</span> · <span style="color:var(--macro-f);">${item.macros.fat}F</span>`;
      }
      const totals = sumMealTotals(ui.mealDraft.items);
      const strip = document.getElementById('review-totals-strip');
      if (strip) {
        strip.innerHTML = `
          <div><div class="review-tot-val">${totals.kcal}</div><div class="review-tot-lbl">kcal</div></div>
          <div><div class="review-tot-val" style="color:#6EE7B7;">${totals.protein}g</div><div class="review-tot-lbl">Protein</div></div>
          <div><div class="review-tot-val" style="color:#93C5FD;">${totals.carbs}g</div><div class="review-tot-lbl">Carbs</div></div>
          <div><div class="review-tot-val" style="color:#FCD34D;">${totals.fat}g</div><div class="review-tot-lbl">Fat</div></div>
        `;
      }
      const saveBtn = document.getElementById('save-reviewed-meal-btn');
      if (saveBtn) {
        saveBtn.textContent = `Save Meal (${totals.kcal} kcal · ${totals.protein}g P)`;
      }
    }
  }
});

modalRoot.addEventListener('change', (e) => {
  if (e.target.id === 'usda-branded-toggle') {
    ui.usdaIncludeBranded = e.target.checked;
    if (ui.usdaSearchQuery.trim()) runManualUsdaSearch();
  }
});

modalRoot.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'usda-manual-input') {
    e.preventDefault();
    runManualUsdaSearch();
  } else if (e.key === 'Enter' && e.target.id === 'swap-search-input') {
    e.preventDefault();
    runSwapUsdaSearch();
  }
});

// ---------- Boot & Hydrate IndexedDB ----------
updateOnlineBadge();
registerSW();
renderApp();

store.initIndexedDB().then(() => {
  renderApp();
});
