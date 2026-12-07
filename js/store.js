/**
 * Cadence Store — LocalStorage persistence, Last-Session Weight/Rep Memory,
 * PCL Knee Check-in evaluator, 12-week progress stats, and patch state.
 */

import { BASE_PLAN, dayKeyToIndex, getDayByKey, indexToDayKey } from './plan.js';
import { applyPatchesToPlan } from './sync.js';

const STORAGE_KEY = 'cadence_pcl_state_v1';

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysISO(fromIso, toIso) {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = new Date(y1, m1 - 1, d1).getTime();
  const t2 = new Date(y2, m2 - 1, d2).getTime();
  return Math.round((t2 - t1) / 86400000);
}

/**
 * PCL Knee Traffic-Light Evaluator
 */
export function evaluateKneeStatus(entry) {
  if (!entry) {
    return {
      level: 'none',
      label: 'Check-In Needed',
      shortLabel: 'Log Knee',
      guidance: 'Log quick 2-tap pain & swelling before starting today’s session.',
    };
  }
  const pain = Number(entry.pain ?? 0);
  const swelling = entry.swelling || 'none';

  if (pain >= 5 || swelling === 'moderate') {
    return {
      level: 'red',
      label: 'Protect Knee',
      shortLabel: `Pain ${pain}/10 · Protect`,
      guidance:
        'Skip lower-body loading & hard intervals today. Gentle ROM/ice only, and export a Coach Snapshot for a PCL deload patch.',
    };
  }
  if (pain >= 3 || swelling === 'mild') {
    return {
      level: 'amber',
      label: 'Caution · Modify',
      shortLabel: `Pain ${pain}/10 · Caution`,
      guidance:
        'Keep cycling strictly Z1–Z2 at ≥90 RPM; reduce lower-body loads ~15% and cap knee flexion ≤60°.',
    };
  }
  return {
    level: 'green',
    label: 'PCL Clear',
    shortLabel: `Pain ${pain}/10 · Clear`,
    guidance: 'Knee is quiet. Proceed with today’s full plan and keep cycling cadence smooth (88–95 RPM).',
  };
}

function createDefaultState() {
  const start = todayISO();
  return {
    version: 1,
    planStartDate: start,
    tourDate: addDaysISO(start, 84),
    selectedDayKey: 'W1D1',
    autoRestTimer: true,
    audioEnabled: true,
    logs: {}, // { [dayKey]: { completed, completedAt, sets: { [exId]: [{ lbs, reps, done, doneAt }] }, actualMiles, rpe } }
    kneeLogs: {}, // { [YYYY-MM-DD]: { date, pain, swelling, timing, updatedAt } }
    appliedPatches: [], // Array of validated CADENCE_PATCH_V1 objects with appliedAt
  };
}

class CadenceStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return {
        ...createDefaultState(),
        ...parsed,
        logs: parsed.logs || {},
        kneeLogs: parsed.kneeLogs || {},
        appliedPatches: Array.isArray(parsed.appliedPatches) ? parsed.appliedPatches : [],
      };
    } catch {
      return createDefaultState();
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors in restricted mode
    }
    this._notify();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    for (const fn of this.listeners) fn(this.state);
  }

  getPlan() {
    return this._effectivePlan;
  }

  getTodaySuggestedDayKey() {
    const offset = diffDaysISO(this.state.planStartDate, todayISO());
    return indexToDayKey(offset);
  }

  setSelectedDayKey(dayKey) {
    this.state.selectedDayKey = dayKey;
    this._save();
  }

  setTourDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    this.state.tourDate = isoDate;
    this._save();
  }

  setPlanStartDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    this.state.planStartDate = isoDate;
    this._save();
  }

  setAutoRestTimer(enabled) {
    this.state.autoRestTimer = Boolean(enabled);
    this._save();
  }

  setAudioEnabled(enabled) {
    this.state.audioEnabled = Boolean(enabled);
    this._save();
  }

  /**
   * Ensure a day log entry exists and return it.
   */
  _ensureDayLog(dayKey) {
    if (!this.state.logs[dayKey]) {
      this.state.logs[dayKey] = {
        completed: false,
        completedAt: null,
        sets: {},
        actualMiles: null,
        rpe: null,
      };
    }
    return this.state.logs[dayKey];
  }

  /**
   * Parse default target reps number (e.g. "10-12" -> "10", "40s" -> "40", "10/leg" -> "10")
   */
  parseDefaultReps(repsSpec) {
    const m = String(repsSpec || '').match(/\d+/);
    return m ? m[0] : '10';
  }

  /**
   * Last-Session Weight/Rep Memory for an exercise (lbs & reps).
   * Excludes the currently active dayKey so "Last:" always shows the prior session.
   */
  getLastSessionMemory(exerciseId, excludeDayKey = null) {
    const targetIdx = excludeDayKey ? dayKeyToIndex(excludeDayKey) : 9999;
    const candidates = [];

    for (const [dayKey, log] of Object.entries(this.state.logs)) {
      if (excludeDayKey && dayKey === excludeDayKey) continue;
      const setsArr = log?.sets?.[exerciseId];
      if (!Array.isArray(setsArr)) continue;
      const doneSets = setsArr.filter((s) => s && s.done);
      if (doneSets.length === 0) continue;

      const idx = dayKeyToIndex(dayKey);
      const lastTs = doneSets.reduce((max, s) => {
        const t = s.doneAt ? new Date(s.doneAt).getTime() : 0;
        return Math.max(max, t);
      }, 0);

      candidates.push({
        dayKey,
        idx,
        isPrior: idx < targetIdx,
        lastTs,
        date: doneSets[doneSets.length - 1]?.doneAt?.slice(0, 10) || todayISO(),
        sets: doneSets.map((s) => ({
          lbs: s.lbs !== '' && s.lbs != null ? Number(s.lbs) : 0,
          reps: s.reps !== '' && s.reps != null ? Number(s.reps) : 0,
        })),
      });
    }

    if (candidates.length === 0) return null;

    // Prefer the most recent session prior to excludeDayKey; otherwise most recent overall
    candidates.sort((a, b) => {
      if (a.isPrior !== b.isPrior) return a.isPrior ? -1 : 1;
      if (b.idx !== a.idx) return b.idx - a.idx;
      return b.lastTs - a.lastTs;
    });

    const best = candidates[0];
    const topLbs = Math.max(...best.sets.map((s) => s.lbs || 0));
    const uniqueWeights = [...new Set(best.sets.map((s) => s.lbs || 0))];
    const repsList = best.sets.map((s) => s.reps || 0).join(', ');
    const summary =
      uniqueWeights.length === 1
        ? `${uniqueWeights[0]} lbs × ${repsList}`
        : best.sets.map((s) => `${s.lbs}×${s.reps}`).join(' · ') + ' lbs';

    const daysAgo = Math.max(0, diffDaysISO(best.date, todayISO()));

    return {
      dayKey: best.dayKey,
      date: best.date,
      daysAgo,
      topLbs,
      sets: best.sets,
      summary,
    };
  }

  /**
   * Read or initialize set rows for a strength exercise on a specific day,
   * automatically seeding empty inputs from Last-Session Memory!
   */
  getExerciseSets(dayKey, exercise) {
    const log = this.state.logs[dayKey];
    const saved = log?.sets?.[exercise.id] || [];
    const memory = this.getLastSessionMemory(exercise.id, dayKey);
    const defaultRep = this.parseDefaultReps(exercise.reps);

    const rows = [];
    for (let i = 0; i < exercise.sets; i++) {
      const existing = saved[i];
      const memSet = memory?.sets?.[i] || memory?.sets?.[memory.sets.length - 1] || null;
      rows.push({
        setIndex: i,
        lbs:
          existing && existing.lbs !== undefined
            ? existing.lbs
            : memSet
            ? String(memSet.lbs)
            : '',
        reps:
          existing && existing.reps !== undefined
            ? existing.reps
            : memSet
            ? String(memSet.reps)
            : defaultRep,
        done: Boolean(existing?.done),
        doneAt: existing?.doneAt || null,
        seededFromMemory: existing === undefined && Boolean(memSet),
      });
    }
    return rows;
  }

  /**
   * Update lbs/reps input for a set without toggling check-off
   */
  updateSetValue(dayKey, exercise, setIndex, field, value) {
    const log = this._ensureDayLog(dayKey);
    if (!log.sets[exercise.id]) {
      // Materialize all rows first so pre-filled memory persists cleanly
      log.sets[exercise.id] = this.getExerciseSets(dayKey, exercise).map((r) => ({
        lbs: r.lbs,
        reps: r.reps,
        done: r.done,
        doneAt: r.doneAt,
      }));
    }
    while (log.sets[exercise.id].length <= setIndex) {
      log.sets[exercise.id].push({
        lbs: '',
        reps: this.parseDefaultReps(exercise.reps),
        done: false,
        doneAt: null,
      });
    }
    log.sets[exercise.id][setIndex][field] = value;
    this._save();
  }

  /**
   * 1-tap check-off toggle for a strength set.
   * Returns { nowDone, allDayDone } so UI can trigger rest timer / celebration cleanly.
   */
  toggleSetDone(dayKey, exercise, setIndex) {
    const log = this._ensureDayLog(dayKey);
    if (!log.sets[exercise.id] || log.sets[exercise.id].length < exercise.sets) {
      const current = this.getExerciseSets(dayKey, exercise);
      log.sets[exercise.id] = current.map((r) => ({
        lbs: r.lbs,
        reps: r.reps,
        done: r.done,
        doneAt: r.doneAt,
      }));
    }

    const row = log.sets[exercise.id][setIndex];
    const nowDone = !row.done;
    row.done = nowDone;
    row.doneAt = nowDone ? new Date().toISOString() : null;

    // If user didn't enter lbs yet, default to 0 for bodyweight or carry previous set's lbs
    if (nowDone && (row.lbs === '' || row.lbs == null)) {
      const prevLbs = setIndex > 0 ? log.sets[exercise.id][setIndex - 1]?.lbs : '';
      row.lbs = prevLbs !== '' && prevLbs != null ? prevLbs : '0';
    }
    if (nowDone && (row.reps === '' || row.reps == null)) {
      row.reps = this.parseDefaultReps(exercise.reps);
    }

    // Auto-propagate weight to remaining unchecked sets in the same exercise for effortless flow
    if (nowDone && row.lbs !== '') {
      for (let i = setIndex + 1; i < log.sets[exercise.id].length; i++) {
        if (!log.sets[exercise.id][i].done && log.sets[exercise.id][i].lbs === '') {
          log.sets[exercise.id][i].lbs = row.lbs;
        }
      }
    }

    // Recompute day completion status
    const dayObj = getDayByKey(this._effectivePlan, dayKey);
    const allSetsDone = dayObj.exercises.every((ex) => {
      const arr = log.sets[ex.id] || [];
      if (arr.length < ex.sets) return false;
      for (let i = 0; i < ex.sets; i++) {
        if (!arr[i]?.done) return false;
      }
      return true;
    });

    log.completed = allSetsDone;
    log.completedAt = allSetsDone ? new Date().toISOString() : null;
    this._save();
    return { nowDone, allDayDone: allSetsDone };
  }

  /**
   * Log & toggle cycling session completion
   */
  toggleRideComplete(dayKey, milesValue, rpeValue = null) {
    const dayObj = getDayByKey(this._effectivePlan, dayKey);
    const log = this._ensureDayLog(dayKey);
    const nextDone = !log.completed;
    const parsedMiles =
      milesValue !== '' && milesValue != null && !Number.isNaN(Number(milesValue))
        ? +Number(milesValue).toFixed(1)
        : dayObj.targetMiles;

    log.actualMiles = parsedMiles;
    if (rpeValue != null) log.rpe = Number(rpeValue);
    log.completed = nextDone;
    log.completedAt = nextDone ? new Date().toISOString() : null;
    this._save();
    return nextDone;
  }

  updateRideField(dayKey, field, value) {
    const log = this._ensureDayLog(dayKey);
    if (field === 'actualMiles') {
      log.actualMiles = value === '' ? null : +Number(value).toFixed(1);
    } else if (field === 'rpe') {
      log.rpe = value === null ? null : Number(value);
    }
    this._save();
  }

  /**
   * PCL Knee Check-In (stored by ISO date, defaults to today)
   */
  saveKneeCheckIn({ pain, swelling, timing = 'Pre-Workout', date = todayISO() }) {
    this.state.kneeLogs[date] = {
      date,
      pain: Math.max(0, Math.min(10, Number(pain))),
      swelling, // 'none' | 'mild' | 'moderate'
      timing,
      updatedAt: new Date().toISOString(),
    };
    this._save();
  }

  getTodayKneeCheckIn() {
    return this.state.kneeLogs[todayISO()] || null;
  }

  getKneeSummary() {
    const today = todayISO();
    const todayEntry = this.state.kneeLogs[today] || null;
    const entries = Object.values(this.state.kneeLogs).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const last14 = entries.slice(-14);
    const last7 = entries.filter((e) => diffDaysISO(e.date, today) <= 6);

    const avgPain7d =
      last7.length > 0
        ? +(last7.reduce((a, b) => a + b.pain, 0) / last7.length).toFixed(1)
        : null;
    const maxPain7d = last7.length > 0 ? Math.max(...last7.map((e) => e.pain)) : null;
    const swellingDays7d = last7.filter((e) => e.swelling !== 'none').length;

    const counts = { green: 0, amber: 0, red: 0 };
    for (const e of entries) {
      const lvl = evaluateKneeStatus(e).level;
      if (counts[lvl] != null) counts[lvl]++;
    }

    return {
      todayEntry,
      todayStatus: evaluateKneeStatus(todayEntry),
      avgPain7d,
      maxPain7d,
      swellingDays7d,
      recent14: last14,
      totalCheckIns: entries.length,
      counts,
    };
  }

  /**
   * Apply a validated CADENCE_PATCH_V1 object
   */
  applyCoachPatch(validatedPatch) {
    const entry = {
      ...validatedPatch,
      appliedAt: new Date().toISOString(),
    };
    // Replace if same patchId existed, else append
    const existingIdx = this.state.appliedPatches.findIndex(
      (p) => p.patchId === entry.patchId
    );
    if (existingIdx >= 0) {
      this.state.appliedPatches[existingIdx] = entry;
    } else {
      this.state.appliedPatches.push(entry);
    }

    // Handle meta operations like set_tour_date
    for (const op of entry.operations || []) {
      if (op.op === 'set_tour_date' && op.tourDate) {
        this.state.tourDate = op.tourDate;
      }
    }

    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
    this._save();
  }

  revertCoachPatch(patchId) {
    this.state.appliedPatches = this.state.appliedPatches.filter(
      (p) => p.patchId !== patchId
    );
    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
    this._save();
  }

  /**
   * 12-week progress metrics & tour countdown
   */
  getProgressStats() {
    const plan = this._effectivePlan;
    let completedDays = 0;
    let totalMilesLogged = 0;
    const weeklyStats = [];

    for (const w of plan.weeks) {
      let wCompleted = 0;
      let wMiles = 0;
      for (const d of w.days) {
        const log = this.state.logs[d.dayKey];
        if (log?.completed) {
          completedDays++;
          wCompleted++;
          if (d.type === 'cycling') {
            const mi = log.actualMiles != null ? Number(log.actualMiles) : d.targetMiles;
            wMiles += mi;
            totalMilesLogged += mi;
          }
        }
      }
      weeklyStats.push({
        week: w.week,
        phaseShort: w.phaseShort,
        isDeload: w.isDeload,
        isTaper: w.isTaper,
        completedDays: wCompleted,
        plannedMiles: w.plannedMiles,
        loggedMiles: +wMiles.toFixed(1),
      });
    }

    // Calculate current streak of consecutive completed plan days ending at latest completed day
    let streak = 0;
    const allDays = plan.weeks.flatMap((w) => w.days);
    let lastDoneIdx = -1;
    for (let i = allDays.length - 1; i >= 0; i--) {
      if (this.state.logs[allDays[i].dayKey]?.completed) {
        lastDoneIdx = i;
        break;
      }
    }
    if (lastDoneIdx >= 0) {
      for (let i = lastDoneIdx; i >= 0; i--) {
        if (this.state.logs[allDays[i].dayKey]?.completed) streak++;
        else break;
      }
    }

    const daysToTour = diffDaysISO(todayISO(), this.state.tourDate);
    const currentDayObj = getDayByKey(plan, this.state.selectedDayKey);

    return {
      completedDays,
      totalDays: 84,
      completionPct: Math.round((completedDays / 84) * 100),
      totalMilesLogged: +totalMilesLogged.toFixed(1),
      totalMilesPlanned: plan.meta.totalPlannedMiles,
      streak,
      daysToTour,
      currentWeek: currentDayObj.week,
      currentDayOfWeek: currentDayObj.dayOfWeek,
      weeklyStats,
    };
  }
}

export const store = new CadenceStore();
