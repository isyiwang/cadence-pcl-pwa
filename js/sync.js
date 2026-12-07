/**
 * Two-Way Antigravity Coach Sync
 * 1) 1-Tap Progress Snapshot Export (CADENCE_SNAPSHOT_V1)
 * 2) CADENCE_PATCH_V1 JSON Patch Validator, Live Diff Preview & Deterministic Plan Applier
 */

import { EXERCISE_CATALOG, PLAN_META, dayKeyToIndex } from './plan.js';

export const SNAPSHOT_SCHEMA = 'CADENCE_SNAPSHOT_V1';
export const PATCH_SCHEMA = 'CADENCE_PATCH_V1';

/**
 * Sample valid patch users can load in 1 tap to preview how Coach Sync works
 */
export const EXAMPLE_PATCH_V1 = {
  schema: PATCH_SCHEMA,
  patchId: 'coach-pcl-tune-01',
  createdAt: new Date().toISOString().slice(0, 10),
  coachSummary:
    'Mild PCL stiffness detected: reduce Week 2 Leg Press sets (3→2) with +30s rest, ease Week 2 Sat Tour Sim ride by 15% miles, and add a cadence check reminder.',
  operations: [
    {
      op: 'update_exercise',
      scope: { dayKey: 'W2D5' },
      exerciseId: 'leg_press_pcl',
      changes: {
        sets: 2,
        restSec: 120,
        cue: 'PCL Caution: cap range at 0–60° flexion, pause 1 sec at bottom, zero bounce.',
      },
    },
    {
      op: 'update_ride',
      scope: { dayKey: 'W2D6' },
      changes: {
        scaleMiles: 0.85,
        pclCue: 'Stay strictly Z1–Z2 at 90–95 RPM today. Keep knees completely quiet.',
      },
    },
    {
      op: 'set_day_note',
      scope: { dayKey: 'W2D5' },
      note: 'Coach Note: Knee caution active — prioritize crisp quad tension over max weight today.',
    },
  ],
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getTargetDays(plan, scope = {}) {
  const days = [];
  for (const w of plan.weeks) {
    for (const d of w.days) {
      if (scope.dayKey && d.dayKey === scope.dayKey) {
        days.push(d);
      } else if (!scope.dayKey && scope.week && d.week === scope.week) {
        days.push(d);
      } else if (!scope.dayKey && !scope.week && scope.fromWeek) {
        if (d.week >= scope.fromWeek && (!scope.toWeek || d.week <= scope.toWeek)) {
          days.push(d);
        }
      } else if (!scope.dayKey && !scope.week && !scope.fromWeek && scope.all) {
        days.push(d);
      }
    }
  }
  return days;
}

/**
 * Recompute weekly & total planned miles after mutations
 */
function recomputePlanTotals(plan) {
  let total = 0;
  for (const w of plan.weeks) {
    const wMiles = +w.days
      .filter((d) => d.type === 'cycling')
      .reduce((acc, d) => acc + (Number(d.targetMiles) || 0), 0)
      .toFixed(1);
    w.plannedMiles = wMiles;
    total += wMiles;
  }
  plan.meta.totalPlannedMiles = +total.toFixed(1);
  return plan;
}

/**
 * Apply a single validated operation onto a mutable cloned plan, returning human-readable diff entries.
 */
function applyOperationToPlan(plan, op) {
  const diffs = [];

  if (op.op === 'update_exercise') {
    const targetDays = getTargetDays(plan, op.scope || { all: true });
    let matchedCount = 0;
    for (const day of targetDays) {
      if (day.type !== 'strength') continue;
      for (const ex of day.exercises) {
        if (ex.id !== op.exerciseId) continue;
        matchedCount++;
        const changes = op.changes || {};
        const beforeParts = [];
        const afterParts = [];

        if (changes.sets != null && changes.sets !== ex.sets) {
          beforeParts.push(`${ex.sets} sets`);
          afterParts.push(`${changes.sets} sets`);
          ex.sets = changes.sets;
        }
        if (changes.reps != null && String(changes.reps) !== String(ex.reps)) {
          beforeParts.push(`${ex.reps} reps`);
          afterParts.push(`${changes.reps} reps`);
          ex.reps = String(changes.reps);
        }
        if (changes.restSec != null && changes.restSec !== ex.restSec) {
          beforeParts.push(`${ex.restSec}s rest`);
          afterParts.push(`${changes.restSec}s rest`);
          ex.restSec = changes.restSec;
        }
        if (changes.cue != null && changes.cue !== ex.cue) {
          beforeParts.push('Previous cue');
          afterParts.push(`Cue: "${changes.cue}"`);
          ex.cue = changes.cue;
        }

        if (afterParts.length > 0) {
          diffs.push({
            kind: 'strength',
            target: `${day.dayKey} · ${ex.name}`,
            before: beforeParts.join(' · '),
            after: afterParts.join(' · '),
          });
        }
      }
    }
    if (matchedCount === 0) {
      diffs.push({
        kind: 'warn',
        target: `${op.exerciseId}`,
        before: 'No matching strength day in scope',
        after: 'No changes applied',
      });
    }
  } else if (op.op === 'replace_exercise') {
    const targetDays = getTargetDays(plan, op.scope || { all: true });
    const replacement = op.replacement || {};
    const catalogBase = EXERCISE_CATALOG[replacement.id];
    let matchedCount = 0;

    for (const day of targetDays) {
      if (day.type !== 'strength') continue;
      const idx = day.exercises.findIndex((e) => e.id === op.exerciseId);
      if (idx === -1) continue;
      matchedCount++;
      const prev = day.exercises[idx];
      const nextEx = {
        id: replacement.id || prev.id,
        name: replacement.name || (catalogBase ? catalogBase.name : replacement.id),
        muscle: replacement.muscle || (catalogBase ? catalogBase.muscle : prev.muscle),
        sets: replacement.sets ?? prev.sets,
        reps: replacement.reps != null ? String(replacement.reps) : prev.reps,
        restSec: replacement.restSec ?? (catalogBase ? catalogBase.defaultRestSec : prev.restSec),
        cue: replacement.cue || (catalogBase ? catalogBase.cue : prev.cue),
      };
      day.exercises[idx] = nextEx;
      diffs.push({
        kind: 'strength',
        target: `${day.dayKey} · Swap Exercise`,
        before: `${prev.name} (${prev.sets}×${prev.reps})`,
        after: `${nextEx.name} (${nextEx.sets}×${nextEx.reps})`,
      });
    }
    if (matchedCount === 0) {
      diffs.push({
        kind: 'warn',
        target: `${op.exerciseId}`,
        before: 'Not found in specified scope',
        after: 'Skipped',
      });
    }
  } else if (op.op === 'update_ride') {
    const targetDays = getTargetDays(plan, op.scope || {});
    const changes = op.changes || {};
    for (const day of targetDays) {
      if (day.type !== 'cycling') continue;
      const beforeParts = [];
      const afterParts = [];

      if (changes.title && changes.title !== day.title) {
        beforeParts.push(day.title);
        afterParts.push(changes.title);
        day.title = changes.title;
      }
      if (changes.targetMiles != null && changes.targetMiles !== day.targetMiles) {
        beforeParts.push(`${day.targetMiles} mi`);
        afterParts.push(`${Number(changes.targetMiles).toFixed(1)} mi`);
        day.targetMiles = +Number(changes.targetMiles).toFixed(1);
      } else if (changes.scaleMiles != null && changes.scaleMiles !== 1) {
        const nextMiles = +(day.targetMiles * changes.scaleMiles).toFixed(1);
        beforeParts.push(`${day.targetMiles} mi`);
        afterParts.push(`${nextMiles} mi (${Math.round(changes.scaleMiles * 100)}%)`);
        day.targetMiles = nextMiles;
      }
      if (changes.zoneFocus && changes.zoneFocus !== day.zoneFocus) {
        beforeParts.push(day.zoneFocus);
        afterParts.push(changes.zoneFocus);
        day.zoneFocus = changes.zoneFocus;
      }
      if (changes.targetRpm && changes.targetRpm !== day.targetRpm) {
        beforeParts.push(day.targetRpm);
        afterParts.push(changes.targetRpm);
        day.targetRpm = changes.targetRpm;
      }
      if (changes.pclCue && changes.pclCue !== day.pclCue) {
        beforeParts.push('Previous PCL cue');
        afterParts.push(`PCL Cue: "${changes.pclCue}"`);
        day.pclCue = changes.pclCue;
      }
      if (Array.isArray(changes.intervals) && changes.intervals.length > 0) {
        const nextDurMin = Math.round(
          changes.intervals.reduce((a, b) => a + b.durationSec, 0) / 60
        );
        beforeParts.push(`${day.intervals.length} intervals (${day.durationMin}m)`);
        afterParts.push(`${changes.intervals.length} intervals (${nextDurMin}m)`);
        day.intervals = changes.intervals.map((b, i) => ({
          id: b.id || `blk_${i + 1}`,
          label: b.label,
          zone: b.zone || 'Z2',
          rpe: b.rpe || '5/10',
          rpm: b.rpm || '88–94',
          durationSec: Math.round(b.durationSec),
          kind: b.kind || 'work',
          cue: b.cue || '',
        }));
        day.durationMin = nextDurMin;
      }

      if (afterParts.length > 0) {
        diffs.push({
          kind: 'cycling',
          target: `${day.dayKey} · ${day.title}`,
          before: beforeParts.join(' · '),
          after: afterParts.join(' · '),
        });
      }
    }
  } else if (op.op === 'scale_week_load') {
    const weekObj = plan.weeks.find((w) => w.week === op.week);
    if (weekObj) {
      const rideFactor = op.rideMilesFactor ?? 1;
      const setsDelta = op.strengthSetsDelta ?? 0;
      const beforeMiles = weekObj.plannedMiles;

      for (const day of weekObj.days) {
        if (day.type === 'cycling' && rideFactor !== 1) {
          day.targetMiles = +Math.max(3, day.targetMiles * rideFactor).toFixed(1);
        }
        if (day.type === 'strength' && setsDelta !== 0) {
          for (const ex of day.exercises) {
            ex.sets = Math.max(1, Math.min(6, ex.sets + setsDelta));
          }
        }
        if (op.note) {
          day.coachNote = op.note;
        }
      }
      recomputePlanTotals(plan);
      const changes = [];
      if (rideFactor !== 1) {
        changes.push(`Miles ${beforeMiles} → ${weekObj.plannedMiles} mi`);
      }
      if (setsDelta !== 0) {
        changes.push(`Strength sets ${setsDelta > 0 ? '+' : ''}${setsDelta}`);
      }
      if (op.note) {
        changes.push(`Note added`);
      }
      diffs.push({
        kind: 'week',
        target: `Week ${op.week} Load Adjustment`,
        before: `${beforeMiles} mi planned`,
        after: changes.join(' · '),
      });
    }
  } else if (op.op === 'set_day_note') {
    const targetDays = getTargetDays(plan, op.scope || {});
    for (const day of targetDays) {
      const prevNote = day.coachNote ? `"${day.coachNote}"` : 'None';
      day.coachNote = op.note || null;
      diffs.push({
        kind: 'note',
        target: `${day.dayKey} · Coach Directive`,
        before: prevNote,
        after: op.note ? `"${op.note}"` : 'Cleared',
      });
    }
  } else if (op.op === 'set_tour_date') {
    diffs.push({
      kind: 'meta',
      target: '420-Mile Tour Start Date',
      before: 'Current setting',
      after: op.tourDate,
    });
  }

  return diffs;
}

/**
 * Replays all applied patches onto a fresh clone of basePlan.
 */
export function applyPatchesToPlan(basePlan, appliedPatches = []) {
  const plan = deepClone(basePlan);
  for (const patch of appliedPatches) {
    if (!patch || !Array.isArray(patch.operations)) continue;
    for (const op of patch.operations) {
      applyOperationToPlan(plan, op);
    }
  }
  return recomputePlanTotals(plan);
}

/**
 * Extract JSON cleanly even if the user pastes an entire markdown reply from Antigravity Coach.
 */
export function parsePatchInput(rawText) {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'Paste a CADENCE_PATCH_V1 JSON payload to preview changes.' };
  }

  const trimmed = rawText.trim();
  // Try fenced ```json block first
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  // Fallback: locate outermost { ... }
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;

  try {
    const parsed = JSON.parse(jsonSlice);
    return { ok: true, data: parsed };
  } catch (err) {
    return { ok: false, error: `Invalid JSON syntax: ${err.message}` };
  }
}

/**
 * Validate a CADENCE_PATCH_V1 payload and build a Live Diff Preview without mutating state.
 */
export function validateAndPreviewPatch(rawInput, basePlan, existingPatches = []) {
  const parsedRes = typeof rawInput === 'string' ? parsePatchInput(rawInput) : { ok: true, data: rawInput };
  if (!parsedRes.ok) {
    return { ok: false, errors: [parsedRes.error], warnings: [], diffs: [] };
  }

  const patch = parsedRes.data;
  const errors = [];
  const warnings = [];

  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, errors: ['Patch must be a JSON object.'], warnings: [], diffs: [] };
  }

  if (patch.schema !== PATCH_SCHEMA) {
    errors.push(`Expected schema "${PATCH_SCHEMA}", got "${patch.schema ?? 'missing'}".`);
  }

  if (!patch.patchId || typeof patch.patchId !== 'string') {
    errors.push('Missing required string field "patchId".');
  } else if (existingPatches.some((p) => p.patchId === patch.patchId)) {
    warnings.push(`Patch "${patch.patchId}" was already applied — re-applying will overwrite it.`);
  }

  if (!Array.isArray(patch.operations) || patch.operations.length === 0) {
    errors.push('"operations" must be a non-empty array.');
  }

  const supportedOps = new Set([
    'update_exercise',
    'replace_exercise',
    'update_ride',
    'scale_week_load',
    'set_day_note',
    'set_tour_date',
  ]);

  if (Array.isArray(patch.operations)) {
    patch.operations.forEach((op, idx) => {
      if (!op || !supportedOps.has(op.op)) {
        errors.push(`Operation #${idx + 1}: unsupported op "${op?.op}".`);
        return;
      }

      if (op.op === 'update_exercise') {
        if (!op.exerciseId) errors.push(`Operation #${idx + 1}: missing "exerciseId".`);
        if (op.changes?.sets != null && (op.changes.sets < 1 || op.changes.sets > 6)) {
          errors.push(`Operation #${idx + 1}: sets must be between 1 and 6.`);
        }
        if (op.changes?.restSec != null && (op.changes.restSec < 15 || op.changes.restSec > 300)) {
          errors.push(`Operation #${idx + 1}: restSec must be between 15 and 300.`);
        }
      }

      if (op.op === 'replace_exercise') {
        if (!op.exerciseId) errors.push(`Operation #${idx + 1}: missing "exerciseId".`);
        if (!op.replacement || !op.replacement.id) {
          errors.push(`Operation #${idx + 1}: missing "replacement.id".`);
        }
        const badName = `${op.replacement?.id || ''} ${op.replacement?.name || ''}`.toLowerCase();
        if (badName.includes('hamstring_curl') || badName.includes('leg_curl') || badName.includes('leg curl')) {
          errors.push(`Operation #${idx + 1}: PCL Safety Block — open-chain hamstring curls are forbidden.`);
        }
      }

      if (op.op === 'update_ride') {
        if (!op.scope || (!op.scope.dayKey && !op.scope.week && !op.scope.fromWeek && !op.scope.all)) {
          errors.push(`Operation #${idx + 1}: update_ride requires a "scope" (e.g. { "dayKey": "W2D6" }).`);
        }
        if (op.changes?.scaleMiles != null && (op.changes.scaleMiles <= 0 || op.changes.scaleMiles > 1.5)) {
          errors.push(`Operation #${idx + 1}: scaleMiles must be between 0.1 and 1.5.`);
        }
        if (Array.isArray(op.changes?.intervals)) {
          const totalSec = op.changes.intervals.reduce((a, b) => a + (Number(b.durationSec) || 0), 0);
          if (totalSec > PLAN_META.maxDailyMinutes * 60) {
            errors.push(
              `Operation #${idx + 1}: intervals total ${Math.round(totalSec / 60)} min, exceeding strict 60-min/day cap.`
            );
          }
          if (totalSec <= 0) {
            errors.push(`Operation #${idx + 1}: intervals must have positive durationSec.`);
          }
        }
      }

      if (op.op === 'scale_week_load') {
        if (!Number.isInteger(op.week) || op.week < 1 || op.week > 12) {
          errors.push(`Operation #${idx + 1}: "week" must be an integer 1–12.`);
        }
      }

      if (op.op === 'set_tour_date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(op.tourDate || '')) {
          errors.push(`Operation #${idx + 1}: "tourDate" must be YYYY-MM-DD.`);
        }
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, diffs: [] };
  }

  // Dry-run against current effective plan to produce accurate live diff preview
  const currentPlan = applyPatchesToPlan(basePlan, existingPatches);
  const allDiffs = [];
  for (const op of patch.operations) {
    const opDiffs = applyOperationToPlan(currentPlan, op);
    allDiffs.push(...opDiffs);
  }
  recomputePlanTotals(currentPlan);

  return {
    ok: true,
    errors: [],
    warnings,
    patch: {
      schema: PATCH_SCHEMA,
      patchId: patch.patchId,
      createdAt: patch.createdAt || new Date().toISOString().slice(0, 10),
      coachSummary: patch.coachSummary || 'Antigravity Coach adjustment',
      operations: patch.operations,
    },
    diffs: allDiffs,
    previewTotalMiles: currentPlan.meta.totalPlannedMiles,
  };
}

/**
 * Build a 1-tap Coach Progress Snapshot (CADENCE_SNAPSHOT_V1) ready to paste to Antigravity Coach.
 */
export function buildCoachSnapshot(state, effectivePlan, helpers) {
  const stats = helpers.getProgressStats();
  const kneeTrend = helpers.getKneeSummary();
  const memoryMap = {};

  for (const exId of Object.keys(EXERCISE_CATALOG)) {
    const mem = helpers.getLastSessionMemory(exId, null);
    if (mem) {
      memoryMap[exId] = {
        name: EXERCISE_CATALOG[exId].name,
        lastDayKey: mem.dayKey,
        lastDate: mem.date,
        sets: mem.sets.map((s) => `${s.lbs || 0}lbs x ${s.reps || 0}`),
      };
    }
  }

  // Gather recent 10 logged days sorted chronologically
  const recentSessions = Object.entries(state.logs || {})
    .filter(([, log]) => log && (log.completed || log.actualMiles != null || Object.keys(log.sets || {}).length > 0))
    .sort((a, b) => dayKeyToIndex(b[0]) - dayKeyToIndex(a[0]))
    .slice(0, 10)
    .map(([dayKey, log]) => ({
      dayKey,
      completed: Boolean(log.completed),
      completedAt: log.completedAt ? log.completedAt.slice(0, 10) : null,
      actualMiles: log.actualMiles ?? null,
      rpe: log.rpe ?? null,
    }));

  const snapshotObj = {
    schema: SNAPSHOT_SCHEMA,
    exportedAt: new Date().toISOString(),
    units: { weight: 'lbs', distance: 'mi', maxDailyMinutes: 60 },
    tour: {
      goal: '420 miles (7x60 mi)',
      planStartDate: state.planStartDate,
      tourDate: state.tourDate,
      daysToTour: stats.daysToTour,
    },
    progress: {
      selectedDayKey: state.selectedDayKey,
      workoutsCompleted: stats.completedDays,
      totalWorkouts: 84,
      adherencePct: stats.completionPct,
      streakDays: stats.streak,
      milesLogged: stats.totalMilesLogged,
      milesPlanned12W: effectivePlan.meta.totalPlannedMiles,
    },
    pclKnee: {
      todayStatus: kneeTrend.todayStatus,
      avgPain7d: kneeTrend.avgPain7d,
      maxPain7d: kneeTrend.maxPain7d,
      swellingDays7d: kneeTrend.swellingDays7d,
      recentCheckIns: kneeTrend.recent14,
    },
    strengthMemoryLbs: memoryMap,
    recentSessions,
    appliedPatchIds: (state.appliedPatches || []).map((p) => p.patchId),
  };

  const clipboardText = [
    'Antigravity Coach — Here is my Cadence PCL-Safe Training Snapshot.',
    'Review my adherence, lbs/miles progression, and PCL knee pain/swelling trend.',
    'If any plan adjustments are needed (max 60 min/day, PCL-safe, lbs & miles), reply with a `CADENCE_PATCH_V1` JSON block using ops: `update_exercise`, `replace_exercise`, `update_ride`, `scale_week_load`, `set_day_note`, or `set_tour_date`.',
    '',
    '```json',
    JSON.stringify(snapshotObj, null, 2),
    '```',
  ].join('\n');

  return {
    json: snapshotObj,
    clipboardText,
  };
}
