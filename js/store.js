/**
 * Cadence Store — Unified state for 12-Week PCL-Safe Training + Daily Cut Nutrition
 * - LocalStorage + IndexedDB mirrored workout/settings state
 * - IndexedDB meal logs & compressed meal photos
 * - Last-Session Weight/Rep Memory (lbs)
 * - Smart daily calorie/macro targets (Lifting/Rest 1,900 | Hard Cycling Tue/Thu/Sat 2,150 | Week 12 Taper 2,500)
 */

import { BASE_PLAN, dayKeyToIndex, getDayByKey, indexToDayKey } from './plan.js';
import { applyDietPatches, applyPatchesToPlan } from './sync.js';
import { db } from './db.js';
import { DEFAULT_GEMINI_MODEL, sumMealTotals } from './nutrition-ai.js';

const STORAGE_KEY = 'cadence_pcl_state_v1';

export const DEFAULT_DIET_TARGETS = {
  liftingRestKcal: 1900,
  hardCyclingKcal: 2150, // Tue / Thu / Sat hard cycling days
  taperKcal: 2500, // Week 12 Taper maintenance reminder
  proteinG: 155,
  carbsG: 195, // Base target; auto-scales carbs on hard cycling & taper days
  fatG: 60,
  taperAutoSwitch: true,
};

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatTime12h(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${ampm}`;
}

export function formatDateShort(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[dt.getDay()]}, ${months[dt.getMonth()]} ${d}`;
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

export function getCalendarDayOfWeek(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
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
    guidance:
      'Knee is quiet. Proceed with today’s full plan and keep cycling cadence smooth (88–95 RPM).',
  };
}

function createDefaultState() {
  const start = todayISO();
  return {
    version: 2,
    planStartDate: start,
    tourDate: addDaysISO(start, 84),
    selectedDayKey: 'W1D1',
    selectedDietDate: start,
    autoRestTimer: true,
    audioEnabled: true,
    dietTargets: { ...DEFAULT_DIET_TARGETS },
    apiKeys: {
      geminiApiKey: '',
      geminiModel: DEFAULT_GEMINI_MODEL,
    },
    logs: {},
    kneeLogs: {},
    appliedPatches: [],
  };
}

function normalizeMealItem(it) {
  // Backwards-compatible normalization for both v2.1 direct items and legacy items
  const kcal = it.kcal ?? it.macros?.kcal ?? 0;
  const protein = it.protein ?? it.macros?.protein ?? 0;
  const carbs = it.carbs ?? it.macros?.carbs ?? 0;
  const fat = it.fat ?? it.macros?.fat ?? 0;
  const portion = it.portion || (it.grams ? `${it.grams}g` : '');
  return {
    id: it.id || `it_${Math.random().toString(36).slice(2, 7)}`,
    name: String(it.name || 'Food item').trim(),
    portion: String(portion).trim(),
    kcal: Math.max(0, Math.round(Number(kcal) || 0)),
    protein: +Math.max(0, Number(protein) || 0).toFixed(1),
    carbs: +Math.max(0, Number(carbs) || 0).toFixed(1),
    fat: +Math.max(0, Number(fat) || 0).toFixed(1),
    confidence: it.confidence || null,
  };
}

class CadenceStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
    this._effectiveDietTargets = applyDietPatches(
      this.state.dietTargets,
      this.state.appliedPatches
    );
    this.meals = [];
    this.photos = new Map();
    this.dbReady = false;
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return {
        ...createDefaultState(),
        ...parsed,
        dietTargets: {
          ...DEFAULT_DIET_TARGETS,
          ...(parsed.dietTargets || {}),
        },
        apiKeys: {
          geminiApiKey: '',
          geminiModel: DEFAULT_GEMINI_MODEL,
          ...(parsed.apiKeys || {}),
        },
        logs: parsed.logs || {},
        kneeLogs: parsed.kneeLogs || {},
        appliedPatches: Array.isArray(parsed.appliedPatches) ? parsed.appliedPatches : [],
      };
    } catch {
      return createDefaultState();
    }
  }

  async initIndexedDB() {
    try {
      const [meals, photosMap, mirroredState] = await Promise.all([
        db.getAllMeals(),
        db.getAllPhotosMap(),
        db.getKV('cadence_state_mirror'),
      ]);

      if (!localStorage.getItem(STORAGE_KEY) && mirroredState) {
        this.state = {
          ...createDefaultState(),
          ...mirroredState,
          dietTargets: {
            ...DEFAULT_DIET_TARGETS,
            ...(mirroredState.dietTargets || {}),
          },
          apiKeys: {
            geminiApiKey: '',
            geminiModel: DEFAULT_GEMINI_MODEL,
            ...(mirroredState.apiKeys || {}),
          },
        };
        this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
        this._effectiveDietTargets = applyDietPatches(
          this.state.dietTargets,
          this.state.appliedPatches
        );
      }

      this.meals = Array.isArray(meals)
        ? meals.map((m) => {
            const items = (m.items || []).map(normalizeMealItem);
            return { ...m, items, totals: sumMealTotals(items) };
          })
        : [];
      this.photos = photosMap instanceof Map ? photosMap : new Map();
      this.dbReady = true;
      this._notify();
    } catch {
      this.dbReady = true;
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors
    }
    db.setKV('cadence_state_mirror', this.state).catch(() => {});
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

  getEffectiveDietTargets() {
    return this._effectiveDietTargets;
  }

  getTodaySuggestedDayKey() {
    const offset = diffDaysISO(this.state.planStartDate, todayISO());
    return indexToDayKey(offset);
  }

  setSelectedDayKey(dayKey) {
    this.state.selectedDayKey = dayKey;
    this._save();
  }

  setSelectedDietDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    this.state.selectedDietDate = isoDate;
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

  updateDietTargets(partial) {
    this.state.dietTargets = {
      ...this.state.dietTargets,
      ...partial,
    };
    this._effectiveDietTargets = applyDietPatches(
      this.state.dietTargets,
      this.state.appliedPatches
    );
    this._save();
  }

  updateApiKeys(partial) {
    this.state.apiKeys = {
      ...this.state.apiKeys,
      ...partial,
    };
    this._save();
  }

  // ---------- WORKOUT LOGGING & LAST-SESSION MEMORY ----------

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

  parseDefaultReps(repsSpec) {
    const m = String(repsSpec || '').match(/\d+/);
    return m ? m[0] : '10';
  }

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

  updateSetValue(dayKey, exercise, setIndex, field, value) {
    const log = this._ensureDayLog(dayKey);
    if (!log.sets[exercise.id]) {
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

    if (nowDone && (row.lbs === '' || row.lbs == null)) {
      const prevLbs = setIndex > 0 ? log.sets[exercise.id][setIndex - 1]?.lbs : '';
      row.lbs = prevLbs !== '' && prevLbs != null ? prevLbs : '0';
    }
    if (nowDone && (row.reps === '' || row.reps == null)) {
      row.reps = this.parseDefaultReps(exercise.reps);
    }

    if (nowDone && row.lbs !== '') {
      for (let i = setIndex + 1; i < log.sets[exercise.id].length; i++) {
        if (!log.sets[exercise.id][i].done && log.sets[exercise.id][i].lbs === '') {
          log.sets[exercise.id][i].lbs = row.lbs;
        }
      }
    }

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

  getDayCompletionSummary(dayKey) {
    const day = getDayByKey(this._effectivePlan, dayKey);
    const log = this.state.logs[dayKey] || {};
    if (day.type === 'strength') {
      let total = 0;
      let done = 0;
      for (const ex of day.exercises) {
        total += ex.sets;
        done += this.getExerciseSets(dayKey, ex).filter((r) => r.done).length;
      }
      return {
        pct: total > 0 ? Math.round((done / total) * 100) : 0,
        label: `${done}/${total} sets`,
        completed: Boolean(log.completed),
      };
    }
    return {
      pct: log.completed ? 100 : 0,
      label: log.completed
        ? `${log.actualMiles ?? day.targetMiles} mi done`
        : `${day.targetMiles} mi target`,
      completed: Boolean(log.completed),
    };
  }

  // ---------- PCL KNEE CHECK-IN ----------

  saveKneeCheckIn({ pain, swelling, timing = 'Pre-Workout', date = todayISO() }) {
    this.state.kneeLogs[date] = {
      date,
      pain: Math.max(0, Math.min(10, Number(pain))),
      swelling,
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

  // ---------- DIET & MEAL LOGGING (INDEXEDDB) ----------

  getDateNutritionTargets(isoDate = todayISO()) {
    const t = this._effectiveDietTargets;
    const offsetDays = diffDaysISO(this.state.planStartDate, isoDate);
    const planWeek = offsetDays >= 0 ? Math.min(12, Math.floor(offsetDays / 7) + 1) : 1;
    const isWeek12Taper = offsetDays >= 77 && offsetDays <= 83;
    const dow = getCalendarDayOfWeek(isoDate);
    const isHardCyclingDay = dow === 2 || dow === 4 || dow === 6; // Tue, Thu, Sat

    if (isWeek12Taper && t.taperAutoSwitch) {
      const extraKcal = Math.max(0, t.taperKcal - t.liftingRestKcal);
      const extraCarbs = Math.round(extraKcal / 4);
      return {
        dayType: 'taper',
        dayTypeLabel: 'Week 12 Taper · Maintenance',
        shortBadge: 'W12 Taper · Maintenance',
        planWeek,
        isWeek12Taper: true,
        isHardCyclingDay,
        kcal: t.taperKcal,
        protein: t.proteinG,
        carbs: t.carbsG + extraCarbs,
        fat: t.fatG,
      };
    }

    if (isHardCyclingDay) {
      const extraKcal = Math.max(0, t.hardCyclingKcal - t.liftingRestKcal);
      const extraCarbs = Math.round(extraKcal / 4);
      return {
        dayType: 'cycling',
        dayTypeLabel: 'Hard Cycling Day (Tue/Thu/Sat)',
        shortBadge: 'Hard Cycling Fuel',
        planWeek,
        isWeek12Taper,
        isHardCyclingDay: true,
        kcal: t.hardCyclingKcal,
        protein: t.proteinG,
        carbs: t.carbsG + extraCarbs,
        fat: t.fatG,
      };
    }

    return {
      dayType: 'lifting',
      dayTypeLabel: 'Lifting / Rest Day',
      shortBadge: 'Lifting / Rest Cut',
      planWeek,
      isWeek12Taper,
      isHardCyclingDay: false,
      kcal: t.liftingRestKcal,
      protein: t.proteinG,
      carbs: t.carbsG,
      fat: t.fatG,
    };
  }

  getMealsForDate(isoDate) {
    return this.meals
      .filter((m) => m.date === isoDate)
      .sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));
  }

  getMealById(mealId) {
    return this.meals.find((m) => m.id === mealId) || null;
  }

  getPhoto(photoId) {
    if (!photoId) return null;
    return this.photos.get(photoId) || null;
  }

  async saveMeal(mealDraft, photoRecord = null) {
    const id = mealDraft.id || `meal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let photoId = mealDraft.photoId || null;

    if (photoRecord && (photoRecord.thumbDataUrl || photoRecord.fullDataUrl)) {
      photoId = photoRecord.id || `photo_${id}`;
      const rec = {
        id: photoId,
        mealId: id,
        thumbDataUrl: photoRecord.thumbDataUrl,
        fullDataUrl: photoRecord.fullDataUrl,
        width: photoRecord.width || 0,
        height: photoRecord.height || 0,
        bytes: photoRecord.bytes || 0,
        createdAt: new Date().toISOString(),
      };
      this.photos.set(photoId, rec);
      await db.putPhoto(rec);
    }

    const cleanItems = (mealDraft.items || []).map(normalizeMealItem);
    const totals = sumMealTotals(cleanItems);

    const mealRecord = {
      id,
      date: mealDraft.date || this.state.selectedDietDate || todayISO(),
      time: mealDraft.time || nowHHMM(),
      mealName: (mealDraft.mealName || 'Logged Meal').trim(),
      source: mealDraft.source || (photoId ? 'photo' : 'text'),
      sourceText: mealDraft.sourceText || '',
      photoId,
      items: cleanItems,
      totals,
      createdAt: mealDraft.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const existingIdx = this.meals.findIndex((m) => m.id === id);
    if (existingIdx >= 0) {
      this.meals[existingIdx] = mealRecord;
    } else {
      this.meals.push(mealRecord);
    }
    this.meals.sort((a, b) => {
      const c = (a.date || '').localeCompare(b.date || '');
      return c !== 0 ? c : (a.time || '').localeCompare(b.time || '');
    });

    await db.putMeal(mealRecord);
    this._notify();
    return mealRecord;
  }

  async deleteMeal(mealId) {
    const existing = this.meals.find((m) => m.id === mealId);
    if (!existing) return;
    this.meals = this.meals.filter((m) => m.id !== mealId);
    if (existing.photoId) {
      this.photos.delete(existing.photoId);
    }
    await db.deleteMeal(mealId, existing.photoId || null);
    this._notify();
  }

  getDayNutritionSummary(isoDate = todayISO()) {
    const targets = this.getDateNutritionTargets(isoDate);
    const meals = this.getMealsForDate(isoDate);
    const eaten = meals.reduce(
      (acc, m) => ({
        kcal: acc.kcal + (m.totals?.kcal || 0),
        protein: +(acc.protein + (m.totals?.protein || 0)).toFixed(1),
        carbs: +(acc.carbs + (m.totals?.carbs || 0)).toFixed(1),
        fat: +(acc.fat + (m.totals?.fat || 0)).toFixed(1),
      }),
      { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    );

    const remaining = {
      kcal: targets.kcal - eaten.kcal,
      protein: +(targets.protein - eaten.protein).toFixed(1),
      carbs: +(targets.carbs - eaten.carbs).toFixed(1),
      fat: +(targets.fat - eaten.fat).toFixed(1),
    };

    const pct = {
      kcal: targets.kcal > 0 ? Math.min(100, Math.round((eaten.kcal / targets.kcal) * 100)) : 0,
      protein:
        targets.protein > 0
          ? Math.min(100, Math.round((eaten.protein / targets.protein) * 100))
          : 0,
      carbs:
        targets.carbs > 0 ? Math.min(100, Math.round((eaten.carbs / targets.carbs) * 100)) : 0,
      fat: targets.fat > 0 ? Math.min(100, Math.round((eaten.fat / targets.fat) * 100)) : 0,
    };

    return {
      date: isoDate,
      targets,
      eaten,
      remaining,
      pct,
      overKcal: eaten.kcal > targets.kcal,
      mealsCount: meals.length,
      meals,
    };
  }

  getNutritionAdherence7d() {
    const today = todayISO();
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDaysISO(today, -i);
      const s = this.getDayNutritionSummary(d);
      if (s.mealsCount > 0) {
        days.push({
          date: d,
          dayType: s.targets.dayType,
          targetKcal: s.targets.kcal,
          eatenKcal: s.eaten.kcal,
          targetProteinG: s.targets.protein,
          eatenProteinG: s.eaten.protein,
          eatenCarbsG: s.eaten.carbs,
          eatenFatG: s.eaten.fat,
          mealsCount: s.mealsCount,
        });
      }
    }

    const daysLogged = days.length;
    const avgKcal =
      daysLogged > 0 ? Math.round(days.reduce((a, b) => a + b.eatenKcal, 0) / daysLogged) : null;
    const avgProteinG =
      daysLogged > 0
        ? +(days.reduce((a, b) => a + b.eatenProteinG, 0) / daysLogged).toFixed(1)
        : null;
    const proteinHitDays = days.filter((d) => d.eatenProteinG >= d.targetProteinG * 0.9).length;
    const kcalWithinTargetDays = days.filter(
      (d) => Math.abs(d.eatenKcal - d.targetKcal) <= 150 || d.eatenKcal <= d.targetKcal + 75
    ).length;

    return {
      daysLogged,
      avgKcal,
      avgProteinG,
      proteinHitDays,
      proteinHitRatePct: daysLogged > 0 ? Math.round((proteinHitDays / daysLogged) * 100) : null,
      kcalWithinTargetDays,
      recentDays: days,
    };
  }

  // ---------- COACH PATCHES ----------

  applyCoachPatch(validatedPatch) {
    const entry = {
      ...validatedPatch,
      appliedAt: new Date().toISOString(),
    };
    const existingIdx = this.state.appliedPatches.findIndex(
      (p) => p.patchId === entry.patchId
    );
    if (existingIdx >= 0) {
      this.state.appliedPatches[existingIdx] = entry;
    } else {
      this.state.appliedPatches.push(entry);
    }

    for (const op of entry.operations || []) {
      if (op.op === 'set_tour_date' && op.tourDate) {
        this.state.tourDate = op.tourDate;
      }
    }

    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
    this._effectiveDietTargets = applyDietPatches(
      this.state.dietTargets,
      this.state.appliedPatches
    );
    this._save();
  }

  revertCoachPatch(patchId) {
    this.state.appliedPatches = this.state.appliedPatches.filter(
      (p) => p.patchId !== patchId
    );
    this._effectivePlan = applyPatchesToPlan(BASE_PLAN, this.state.appliedPatches);
    this._effectiveDietTargets = applyDietPatches(
      this.state.dietTargets,
      this.state.appliedPatches
    );
    this._save();
  }

  // ---------- 12-WEEK PROGRESS STATS ----------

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

    // 4-Stage Tour Journey progress (Base W1-3, Build W4-6, Peak W7-9, Taper W10-12)
    const stageDefs = [
      { id: 1, name: 'Base', weeks: [1, 2, 3] },
      { id: 2, name: 'Build', weeks: [4, 5, 6] },
      { id: 3, name: 'Peak', weeks: [7, 8, 9] },
      { id: 4, name: 'Taper', weeks: [10, 11, 12] },
    ];
    const stages = stageDefs.map((st) => {
      const doneInStage = st.weeks.reduce(
        (acc, wNum) => acc + (weeklyStats[wNum - 1]?.completedDays || 0),
        0
      );
      const totalInStage = st.weeks.length * 7;
      const isCurrent = st.weeks.includes(currentDayObj.week);
      return {
        ...st,
        done: doneInStage,
        total: totalInStage,
        pct: Math.round((doneInStage / totalInStage) * 100),
        isCurrent,
      };
    });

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
      stages,
    };
  }

  /**
   * 1-Tap Recent Meals for fast repeat logging on Diet tab.
   * Uses user's own unique recent meals from IndexedDB; seeds 3 starter cut staples until user logs meals.
   */
  getRecentRepeatMeals(limit = 8) {
    const seen = new Set();
    const userRecent = [];

    for (let i = this.meals.length - 1; i >= 0; i--) {
      const m = this.meals[i];
      const key = (m.mealName || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      userRecent.push({
        key,
        mealName: m.mealName,
        totals: m.totals,
        items: (m.items || []).map((it) => ({ ...it })),
        isStarter: false,
      });
      if (userRecent.length >= limit) return userRecent;
    }

    if (userRecent.length > 0) return userRecent;

    return [
      {
        key: 'starter_whey',
        mealName: 'Whey Protein Shake',
        totals: { kcal: 150, protein: 30, carbs: 4, fat: 2 },
        items: [{ name: 'Whey Protein Isolate', portion: '1 scoop + water', kcal: 150, protein: 30, carbs: 4, fat: 2 }],
        isStarter: true,
      },
      {
        key: 'starter_yogurt',
        mealName: 'Greek Yogurt & Berries',
        totals: { kcal: 230, protein: 24, carbs: 28, fat: 2 },
        items: [
          { name: 'Nonfat Greek Yogurt', portion: '225g', kcal: 140, protein: 23, carbs: 9, fat: 1 },
          { name: 'Mixed Berries & Honey', portion: '1 cup', kcal: 90, protein: 1, carbs: 19, fat: 1 },
        ],
        isStarter: true,
      },
      {
        key: 'starter_eggs',
        mealName: '3 Eggs & Sourdough',
        totals: { kcal: 360, protein: 24, carbs: 28, fat: 16 },
        items: [
          { name: 'Whole Eggs', portion: '3 large', kcal: 210, protein: 18, carbs: 1, fat: 15 },
          { name: 'Sourdough Toast', portion: '1 slice', kcal: 150, protein: 6, carbs: 27, fat: 1 },
        ],
        isStarter: true,
      },
    ];
  }
}

export const store = new CadenceStore();
