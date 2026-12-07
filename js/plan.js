/**
 * Cadence — 12-Week PCL-Safe PPL + 420-Mile (7x60 mi) Bike Tour Plan
 * Strict invariants:
 * - Every single session <= 60 minutes
 * - Units strictly lbs & miles
 * - PCL-safe lower body: quad-dominant, controlled flexion (0-75 deg), zero open-chain hamstring curls
 * - Guided cycling intervals sum strictly to durationMin * 60 seconds
 */

export const PLAN_META = {
  id: 'cadence-pcl-12w-v1',
  name: '12-Week PCL-Safe PPL + 420-Mi Tour',
  tourMilesTotal: 420,
  tourDays: 7,
  tourMilesPerDay: 60,
  maxDailyMinutes: 60,
  weightUnit: 'lbs',
  distanceUnit: 'mi',
};

export const PHASES = [
  {
    id: 1,
    name: 'PCL Armor & Cadence Base',
    shortName: 'Foundation',
    weeks: [1, 2, 3],
    summary: 'Build quad protection (0–75°), lock in 88–95 RPM spin, bullet-proof upper posture.',
  },
  {
    id: 2,
    name: 'Aerobic Build & Tempo',
    shortName: 'Build',
    weeks: [4, 5, 6],
    summary: 'Week 4 deload, then expand Z2/Z3 sustained output inside the 60-min daily cap.',
  },
  {
    id: 3,
    name: 'Tour Durability & Back-to-Back',
    shortName: 'Durability',
    weeks: [7, 8, 9],
    summary: 'Consecutive Sat/Sun 60-min tour-pace rides + Week 8 recovery to mirror 7-day load.',
  },
  {
    id: 4,
    name: 'Peak Simulation & Taper',
    shortName: 'Peak & Taper',
    weeks: [10, 11, 12],
    summary: 'Week 10 peak fueling rehearsal, Week 11 sharpen, Week 12 fresh-legs taper for 7×60 mi.',
  },
];

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Canonical exercise catalog (PCL-safe, lbs-based)
 * Used for both pre-loaded workouts and last-session weight/rep memory.
 */
export const EXERCISE_CATALOG = {
  // PUSH (Upper strength + handlebar endurance)
  db_bench_press: {
    id: 'db_bench_press',
    name: 'Dumbbell Flat Bench Press',
    muscle: 'Chest / Triceps',
    cue: 'Feet planted, 2-sec lower, crisp lockout. Keep shoulders packed.',
    defaultRestSec: 90,
  },
  incline_db_press: {
    id: 'incline_db_press',
    name: 'Incline Dumbbell Press (30°)',
    muscle: 'Upper Chest / Front Delt',
    cue: '30° bench, elbows ~45° from torso. Smooth tempo, no shoulder shrug.',
    defaultRestSec: 90,
  },
  seated_db_ohp: {
    id: 'seated_db_ohp',
    name: 'Seated DB Overhead Press',
    muscle: 'Shoulders',
    cue: 'Neutral grip, ribs braced down. Builds posture stamina for long rides.',
    defaultRestSec: 90,
  },
  db_lateral_raise: {
    id: 'db_lateral_raise',
    name: 'Dumbbell Lateral Raise',
    muscle: 'Side Delts',
    cue: 'Slight lean forward, raise to shoulder height with soft elbows.',
    defaultRestSec: 60,
  },
  cable_tricep_pressdown: {
    id: 'cable_tricep_pressdown',
    name: 'Rope Tricep Pressdown',
    muscle: 'Triceps',
    cue: 'Elbows pinned to ribs. Protects wrists & elbows on 60-mi handlebar days.',
    defaultRestSec: 60,
  },
  dead_bug: {
    id: 'dead_bug',
    name: 'Weighted / Slow Dead Bug',
    muscle: 'Deep Core',
    cue: 'Low back glued to floor, exhale on extension. Enter 0 lbs if bodyweight.',
    defaultRestSec: 45,
  },

  // PULL (Upper back, neck endurance, anti-slouch for 7-day tour)
  chest_supported_row: {
    id: 'chest_supported_row',
    name: 'Chest-Supported DB Row',
    muscle: 'Mid-Back / Rhomboids',
    cue: 'Zero low-back strain. Pause 1 sec at top, squeeze shoulder blades.',
    defaultRestSec: 90,
  },
  lat_pulldown: {
    id: 'lat_pulldown',
    name: 'Neutral-Grip Lat Pulldown',
    muscle: 'Lats / Upper Back',
    cue: 'Pull elbows to hips, chest tall. No momentum lean-back.',
    defaultRestSec: 90,
  },
  seated_cable_row: {
    id: 'seated_cable_row',
    name: 'Seated Cable Row',
    muscle: 'Upper / Mid-Back',
    cue: 'Tall torso, draw shoulder blades back before elbows. Great cycling posture work.',
    defaultRestSec: 75,
  },
  face_pull: {
    id: 'face_pull',
    name: 'Cable Face Pull',
    muscle: 'Rear Delts / Rotator Cuff',
    cue: 'Pull rope toward forehead with external rotation. Prevents neck fatigue in drops.',
    defaultRestSec: 60,
  },
  db_hammer_curl: {
    id: 'db_hammer_curl',
    name: 'Dumbbell Hammer Curl',
    muscle: 'Biceps / Forearms',
    cue: 'Neutral thumbs-up grip, controlled lower. Builds braking & grip endurance.',
    defaultRestSec: 60,
  },
  pallof_press: {
    id: 'pallof_press',
    name: 'Cable Pallof Press (Per Side)',
    muscle: 'Anti-Rotation Core',
    cue: 'Press straight out, hold 2 sec resisting twist. Stabilizes pelvis on climbs.',
    defaultRestSec: 45,
  },

  // PCL-SAFE LEGS (Quad-dominant, controlled knee flexion <= 75 deg, NO hamstring curls)
  tke_band: {
    id: 'tke_band',
    name: 'Terminal Knee Extension (TKE)',
    muscle: 'VMO / Quad Activation',
    cue: 'PCL primer: drive heel down & lock quad smoothly. Zero posterior shear.',
    defaultRestSec: 45,
  },
  iso_spanish_squat: {
    id: 'iso_spanish_squat',
    name: 'Isometric Wall Sit / Spanish Squat',
    muscle: 'Quad Isometric (PCL Safe)',
    cue: 'Hold 35–45 sec at 50–60° knee bend. Analgesic quad armor—enter seconds in reps.',
    defaultRestSec: 60,
  },
  box_goblet_squat: {
    id: 'box_goblet_squat',
    name: 'Box Goblet Squat (≤75° Depth)',
    muscle: 'Quads / Glutes (PCL Safe)',
    cue: 'Touch box just above parallel (0–75°). Quad-led drive, no bottom bounce.',
    defaultRestSec: 90,
  },
  leg_press_pcl: {
    id: 'leg_press_pcl',
    name: 'PCL-Safe Leg Press (0–70°)',
    muscle: 'Quads (PCL Safe)',
    cue: 'Mid-high foot stance, stop strictly at 70° flexion. Press smoothly through mid-foot.',
    defaultRestSec: 90,
  },
  step_up_low: {
    id: 'step_up_low',
    name: 'Controlled Box Step-Up (Per Leg)',
    muscle: 'Quads / Single-Leg Stability',
    cue: '12–16" box. Drive through top heel, 3-sec slow lower. Mimics pedal stroke power.',
    defaultRestSec: 75,
  },
  split_squat_pcl: {
    id: 'split_squat_pcl',
    name: 'Static DB Split Squat (Per Leg)',
    muscle: 'Quads / Hip Stability',
    cue: 'Vertical front shin, stop at ~70° knee flexion. Keep weight mid-foot, upright torso.',
    defaultRestSec: 75,
  },
  hip_thrust: {
    id: 'hip_thrust',
    name: 'Barbell / DB Glute Bridge',
    muscle: 'Glutes (Vertical Shin)',
    cue: 'Shins vertical at top to protect PCL while loading glutes for climbing power.',
    defaultRestSec: 75,
  },
  standing_calf_raise: {
    id: 'standing_calf_raise',
    name: 'Standing Calf Raise',
    muscle: 'Calves / Ankle Stiffness',
    cue: 'Full 2-sec pause at top & bottom. Transfers power cleanly into cycling cleats.',
    defaultRestSec: 60,
  },
};

function makeExercise(id, sets, reps, restSecOverride = null, cueOverride = null) {
  const base = EXERCISE_CATALOG[id];
  if (!base) throw new Error(`Unknown exercise id: ${id}`);
  return {
    id: base.id,
    name: base.name,
    muscle: base.muscle,
    sets,
    reps,
    restSec: restSecOverride ?? base.defaultRestSec,
    cue: cueOverride ?? base.cue,
  };
}

/**
 * Helper to build validated cycling intervals where total duration === targetMinutes * 60
 */
function buildIntervals(blocks) {
  return blocks.map((b, idx) => ({
    id: `blk_${idx + 1}`,
    label: b.label,
    zone: b.zone,
    rpe: b.rpe,
    rpm: b.rpm,
    durationSec: Math.round(b.min * 60),
    kind: b.kind, // 'warmup' | 'work' | 'recovery' | 'cooldown'
    cue: b.cue,
  }));
}

function sumIntervalMin(intervals) {
  return Math.round(intervals.reduce((acc, b) => acc + b.durationSec, 0) / 60);
}

// ---------- STRENGTH TEMPLATES BY PHASE / DELOAD / TAPER ----------

function buildPushDay(week) {
  const isDeload = week === 4 || week === 8;
  const isTaper = week === 12;
  const isSharpen = week === 11;

  const mainSets = isTaper ? 2 : isDeload || isSharpen ? 3 : week >= 7 ? 4 : 3;
  const accSets = isTaper ? 2 : isDeload ? 2 : 3;
  const mainReps = week <= 3 ? '10-12' : week <= 6 ? '8-10' : week <= 10 ? '6-8' : '8-10';
  const durationMin = isTaper ? 35 : isDeload ? 40 : 48;

  return {
    type: 'strength',
    category: 'Push',
    title: isTaper
      ? 'Push · Taper Activation'
      : isDeload
      ? 'Push · Deload Technique'
      : 'Push · Upper Strength & Handlebar Endurance',
    subtitle: 'Chest, shoulders, triceps & deep core',
    durationMin,
    pclCue: 'Upper body focus — keep feet stable & avoid heavy leg drive on bench if knee feels stiff.',
    exercises: [
      makeExercise('db_bench_press', mainSets, mainReps, 90),
      makeExercise('incline_db_press', accSets, week <= 3 ? '10-12' : '8-10', 90),
      makeExercise('seated_db_ohp', accSets, '8-10', 75),
      makeExercise('db_lateral_raise', accSets, '12-15', 60),
      makeExercise('cable_tricep_pressdown', accSets, '12-15', 60),
      makeExercise('dead_bug', isTaper ? 2 : 3, '10/side', 45),
    ],
  };
}

function buildPullDay(week) {
  const isDeload = week === 4 || week === 8;
  const isTaper = week === 12;
  const isSharpen = week === 11;

  const mainSets = isTaper ? 2 : isDeload || isSharpen ? 3 : week >= 7 ? 4 : 3;
  const accSets = isTaper ? 2 : isDeload ? 2 : 3;
  const mainReps = week <= 3 ? '10-12' : week <= 6 ? '8-10' : week <= 10 ? '8-10' : '10';
  const durationMin = isTaper ? 35 : isDeload ? 40 : 48;

  return {
    type: 'strength',
    category: 'Pull',
    title: isTaper
      ? 'Pull · Posture Primer'
      : isDeload
      ? 'Pull · Deload & Posture'
      : 'Pull · Riding Posture, Back & Grip',
    subtitle: 'Upper back, lats, rotator cuff & anti-rotation core',
    durationMin,
    pclCue: 'Chest-supported & seated pulls keep zero shear on the PCL while preventing 60-mi neck ache.',
    exercises: [
      makeExercise('chest_supported_row', mainSets, mainReps, 90),
      makeExercise('lat_pulldown', mainSets, mainReps, 90),
      makeExercise('seated_cable_row', accSets, '10-12', 75),
      makeExercise('face_pull', accSets, '15', 60),
      makeExercise('db_hammer_curl', accSets, '10-12', 60),
      makeExercise('pallof_press', isTaper ? 2 : 3, '10/side', 45),
    ],
  };
}

function buildLegsDay(week) {
  const isDeload = week === 4 || week === 8;
  const isTaper = week === 12;
  const isSharpen = week === 11;

  if (isTaper) {
    // Week 12: Zero soreness quad wake-up & mobility only
    return {
      type: 'strength',
      category: 'PCL Legs',
      title: 'PCL Legs · Pre-Tour Quad Flush',
      subtitle: 'Light isometric activation & zero fatigue',
      durationMin: 30,
      pclCue: 'Tour taper: crisp blood flow only, leave 5+ reps in reserve. Legs stay springy.',
      exercises: [
        makeExercise('tke_band', 2, '15/leg', 45),
        makeExercise('iso_spanish_squat', 2, '30s', 60),
        makeExercise('step_up_low', 2, '8/leg', 60, 'Bodyweight or light DB — crisp knee tracking.'),
        makeExercise('standing_calf_raise', 2, '12', 45),
      ],
    };
  }

  const mainSets = isDeload || isSharpen ? 3 : week >= 7 ? 4 : 3;
  const accSets = isDeload || isSharpen ? 2 : 3;
  const squatReps = week <= 3 ? '10-12' : week <= 6 ? '8-10' : '8';
  const durationMin = isDeload || isSharpen ? 42 : 50;

  // Alternate Split Squat vs Step-Up across odd/even weeks for balanced quad & hip loading
  const unilateral = week % 2 === 1
    ? makeExercise('step_up_low', accSets, '10/leg', 75)
    : makeExercise('split_squat_pcl', accSets, '8-10/leg', 75);

  const primer = week <= 4
    ? makeExercise('tke_band', 2, '15/leg', 45)
    : makeExercise('iso_spanish_squat', 2, '40s', 60);

  return {
    type: 'strength',
    category: 'PCL Legs',
    title: isDeload
      ? 'PCL Legs · Deload Quad Control'
      : isSharpen
      ? 'PCL Legs · Sharpen (-30% Vol)'
      : 'PCL-Safe Legs · Quad Armor & Climbing Power',
    subtitle: 'Quad-dominant 0–75° range · zero hamstring curls',
    durationMin,
    pclCue: 'PCL Rule: Stop strictly at 70–75° knee flexion, lead with quads, zero open-chain leg curls.',
    exercises: [
      primer,
      makeExercise('box_goblet_squat', mainSets, squatReps, 90),
      makeExercise('leg_press_pcl', mainSets, '10-12', 90),
      unilateral,
      makeExercise('hip_thrust', accSets, '10-12', 75),
      makeExercise('standing_calf_raise', accSets, '12-15', 60),
    ],
  };
}

// ---------- CYCLING INTERVAL TEMPLATES (ALL <= 60 MIN) ----------

function buildTuesdayRide(week) {
  // Day 2: Cadence Efficiency & Aerobic Tempo (45-60 min)
  if (week === 12) {
    const intervals = buildIntervals([
      { label: 'Easy Spin Warmup', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Loosen hips & knees, light gear, zero torque.' },
      { label: 'Tour Cadence Opener 1', zone: 'Z2', rpe: '5/10', rpm: '90–94', min: 8, kind: 'work', cue: 'Smooth circles, practice sipping water every 5 min.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '88–90', min: 4, kind: 'recovery', cue: 'Shake out shoulders and wrists.' },
      { label: 'Tour Cadence Opener 2', zone: 'Z2', rpe: '5/10', rpm: '90–94', min: 8, kind: 'work', cue: 'Relaxed grip, feel fresh springy legs.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 5, kind: 'cooldown', cue: 'Easy spin down, stretch quads lightly after.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Openers',
      title: 'Taper Cadence Openers',
      subtitle: 'Keep legs snappy, zero fatigue before tour',
      durationMin: sumIntervalMin(intervals),
      targetMiles: 10.5,
      zoneFocus: 'Z1–Z2',
      targetRpm: '90–94 RPM',
      pclCue: 'Light gears only — prioritize high cadence & knee freshness.',
      intervals,
    };
  }

  if (week === 4 || week === 8) {
    const intervals = buildIntervals([
      { label: 'Easy Warmup', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Gentle spin, check knee comfort.' },
      { label: 'Aerobic Cadence Block 1', zone: 'Z2', rpe: '4–5/10', rpm: '90–95', min: 12, kind: 'work', cue: 'Conversational pace, silky high cadence.' },
      { label: 'Spin Recovery', zone: 'Z1', rpe: '3/10', rpm: '88–90', min: 4, kind: 'recovery', cue: 'Hydrate, roll shoulders back.' },
      { label: 'Aerobic Cadence Block 2', zone: 'Z2', rpe: '4–5/10', rpm: '90–95', min: 12, kind: 'work', cue: 'Stay seated, light pedal pressure.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 7, kind: 'cooldown', cue: 'Easy flushing spin.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Deload',
      title: 'Deload Aerobic Cadence Spin',
      subtitle: 'Recovery week flush · 90+ RPM focus',
      durationMin: sumIntervalMin(intervals),
      targetMiles: 13.0,
      zoneFocus: 'Z2',
      targetRpm: '90–95 RPM',
      pclCue: 'Deload week: never mash heavy gears; let tendons and PCL recover stronger.',
      intervals,
    };
  }

  if (week <= 3) {
    // Phase 1: 45-50 min Aerobic Cadence Drills
    const blockMin = week === 1 ? 8 : week === 2 ? 9 : 10;
    const intervals = buildIntervals([
      { label: 'Progressive Warmup', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 8, kind: 'warmup', cue: 'Warm synovial fluid in knee with light gear.' },
      { label: 'High-Cadence Aerobic 1', zone: 'Z2', rpe: '5/10', rpm: '90–95', min: blockMin, kind: 'work', cue: 'Keep hips quiet, no bouncing in saddle.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '85–90', min: 3, kind: 'recovery', cue: 'Drink 4 oz water, switch hand position.' },
      { label: 'High-Cadence Aerobic 2', zone: 'Z2–Z3', rpe: '6/10', rpm: '90–95', min: blockMin, kind: 'work', cue: 'Smooth pull-through, zero knee pinch.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '85–90', min: 3, kind: 'recovery', cue: 'Reset posture, tall spine.' },
      { label: 'High-Cadence Aerobic 3', zone: 'Z2', rpe: '5/10', rpm: '90–95', min: blockMin, kind: 'work', cue: 'Lock in effortless touring rhythm.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 6, kind: 'cooldown', cue: 'Gradually bring HR down.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Cadence',
      title: 'Aerobic Cadence Intervals',
      subtitle: `3 × ${blockMin}m Z2–Z3 high-RPM efficiency`,
      durationMin: sumIntervalMin(intervals),
      targetMiles: +(12.5 + (week - 1) * 1.1).toFixed(1),
      zoneFocus: 'Z2–Z3',
      targetRpm: '90–95 RPM',
      pclCue: 'Stay ≥90 RPM on work blocks to minimize posterior tibial shear on the PCL.',
      intervals,
    };
  }

  if (week <= 6) {
    // Phase 2: 55-58 min Tempo Cruise
    const blockMin = week === 5 ? 11 : 12;
    const intervals = buildIntervals([
      { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 9, kind: 'warmup', cue: 'Ease into rhythm, check saddle height & knee track.' },
      { label: 'Seated Tempo 1', zone: 'Z3', rpe: '6–7/10', rpm: '88–93', min: blockMin, kind: 'work', cue: 'Firm steady pressure, nose-to-mouth breathing.' },
      { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 4, kind: 'recovery', cue: 'Sip electrolytes, relax jaw & shoulders.' },
      { label: 'Seated Tempo 2', zone: 'Z3', rpe: '6–7/10', rpm: '88–93', min: blockMin, kind: 'work', cue: 'Maintain cadence — downshift before grinding.' },
      { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 4, kind: 'recovery', cue: 'Hydrate and shake out hands.' },
      { label: 'Seated Tempo 3', zone: 'Z3', rpe: '6–7/10', rpm: '88–93', min: blockMin, kind: 'work', cue: 'Strong, controlled finish; knees tracking straight.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 6, kind: 'cooldown', cue: 'Flush legs gently.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Tempo',
      title: 'Seated Aerobic Tempo',
      subtitle: `3 × ${blockMin}m Z3 touring cruise`,
      durationMin: sumIntervalMin(intervals),
      targetMiles: week === 5 ? 16.0 : 17.0,
      zoneFocus: 'Z3 · Tempo',
      targetRpm: '88–93 RPM',
      pclCue: 'Stay seated through tempo — avoid heavy out-of-saddle stomping.',
      intervals,
    };
  }

  // Phase 3 & 4 (Weeks 7, 9, 10, 11): 58-60 min Sustained Tempo / Tour Pace
  const isW11 = week === 11;
  const intervals = isW11
    ? buildIntervals([
        { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Smooth easy build.' },
        { label: 'Sharp Tempo 1', zone: 'Z3', rpe: '6–7/10', rpm: '90–94', min: 12, kind: 'work', cue: 'Crisp touring speed, effortless spin.' },
        { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 5, kind: 'recovery', cue: 'Hydrate and stretch neck gently.' },
        { label: 'Sharp Tempo 2', zone: 'Z3', rpe: '6–7/10', rpm: '90–94', min: 12, kind: 'work', cue: 'Hold cadence steady, finish feeling strong.' },
        { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 8, kind: 'cooldown', cue: 'Easy flush.' },
      ])
    : buildIntervals([
        { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 8, kind: 'warmup', cue: 'Build cadence to 90 RPM smoothly.' },
        { label: 'Tour-Pace Tempo 1', zone: 'Z3', rpe: '7/10', rpm: '88–93', min: 18, kind: 'work', cue: 'Simulate steady 60-mi touring headwind; drink every 10 min.' },
        { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 5, kind: 'recovery', cue: 'Take carbs/water, swap hand grip.' },
        { label: 'Tour-Pace Tempo 2', zone: 'Z3', rpe: '7/10', rpm: '88–93', min: 18, kind: 'work', cue: 'Keep core engaged, knees aligned over 2nd toe.' },
        { label: 'Endurance Cruise', zone: 'Z2', rpe: '5/10', rpm: '90–94', min: 6, kind: 'work', cue: 'Settle right into all-day Z2 feel.' },
        { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 5, kind: 'cooldown', cue: 'Easy gear spin down.' },
      ]);

  return {
    type: 'cycling',
    category: 'Ride · Tempo',
    title: isW11 ? 'Sharpen Tempo Cruise' : 'Sustained Tour-Pace Tempo',
    subtitle: isW11 ? '2 × 12m crisp Z3 · reduced volume' : '2 × 18m Z3 sustained efficiency',
    durationMin: sumIntervalMin(intervals),
    targetMiles: isW11 ? 14.5 : week === 10 ? 18.5 : 17.8,
    zoneFocus: 'Z3 · Tempo',
    targetRpm: '88–93 RPM',
    pclCue: 'High-efficiency Z3 raises your Z2 ceiling so 60 mi/day feels conversational.',
    intervals,
  };
}

function buildThursdayRide(week) {
  // Day 4: Sweet-Spot / Seated Climbing Cadence Intervals (45-60 min)
  if (week === 12) {
    const intervals = buildIntervals([
      { label: 'Easy Spin Warmup', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Super light legs, check bike fit & saddle.' },
      { label: 'Crisp Z3 Surge 1', zone: 'Z3', rpe: '6/10', rpm: '92–95', min: 3, kind: 'work', cue: 'Quick smooth turnover — open aerobic pipes.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 4, kind: 'recovery', cue: 'Full recovery.' },
      { label: 'Crisp Z3 Surge 2', zone: 'Z3', rpe: '6/10', rpm: '92–95', min: 3, kind: 'work', cue: 'Effortless speed, stop fresh.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 10, kind: 'cooldown', cue: 'Relaxed easy spin, hydrate well.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Taper',
      title: 'Pre-Tour Leg Wake-Up',
      subtitle: 'Short 3m Z3 openers · zero residual fatigue',
      durationMin: sumIntervalMin(intervals),
      targetMiles: 9.0,
      zoneFocus: 'Z1–Z3',
      targetRpm: '90–95 RPM',
      pclCue: 'Keep intensity light; your fitness is locked in.',
      intervals,
    };
  }

  if (week === 4 || week === 8) {
    const intervals = buildIntervals([
      { label: 'Warmup Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Easy circulation spin.' },
      { label: 'Smooth Z2 Cruise', zone: 'Z2', rpe: '4–5/10', rpm: '90–94', min: 25, kind: 'work', cue: 'Relaxed aerobic cruise, zero strain.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 10, kind: 'cooldown', cue: 'Easy flush.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Deload',
      title: 'Deload Zone 2 Flush',
      subtitle: 'Steady aerobic maintenance · zero threshold',
      durationMin: sumIntervalMin(intervals),
      targetMiles: 12.5,
      zoneFocus: 'Z2',
      targetRpm: '90–94 RPM',
      pclCue: 'Absorption week — let knees feel 100% quiet.',
      intervals,
    };
  }

  if (week <= 3) {
    // Phase 1: Seated Hill-Cadence Sweet Spot (4 × 5m or 4 × 6m)
    const workMin = week === 1 ? 5 : 6;
    const intervals = buildIntervals([
      { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Progress smoothly into Z2.' },
      { label: 'Seated Climb 1', zone: 'Z3', rpe: '6–7/10', rpm: '85–90', min: workMin, kind: 'work', cue: 'Add mild resistance while keeping ≥85 RPM.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 3, kind: 'recovery', cue: 'Drop gear immediately, spin light.' },
      { label: 'Seated Climb 2', zone: 'Z3', rpe: '6–7/10', rpm: '85–90', min: workMin, kind: 'work', cue: 'Engage glutes & quads, soft grip on bars.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 3, kind: 'recovery', cue: 'Sip water, check knee feels 0–2/10.' },
      { label: 'Seated Climb 3', zone: 'Z3', rpe: '6–7/10', rpm: '85–90', min: workMin, kind: 'work', cue: 'Smooth circles — no mashing.' },
      { label: 'Easy Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 3, kind: 'recovery', cue: 'Breathe deep.' },
      { label: 'Seated Climb 4', zone: 'Z3', rpe: '7/10', rpm: '85–90', min: workMin, kind: 'work', cue: 'Final seated effort — stay tall and smooth.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 6, kind: 'cooldown', cue: 'Easy spin to flush legs.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Climbing',
      title: 'Seated Climbing Cadence',
      subtitle: `4 × ${workMin}m Z3 seated climbs (≥85 RPM)`,
      durationMin: sumIntervalMin(intervals),
      targetMiles: +(13.0 + (week - 1) * 1.0).toFixed(1),
      zoneFocus: 'Z3 · Seated Climb',
      targetRpm: '85–90 RPM',
      pclCue: 'Keep cadence ≥85 RPM on climbs — low-RPM grinding spikes knee load.',
      intervals,
    };
  }

  // Weeks 5, 6, 7, 9, 10, 11: Sweet-Spot Intervals (88–93% FTP / Z3-Z4)
  const workMin = week <= 6 ? 10 : week === 11 ? 8 : 12;
  const intervals = buildIntervals([
    { label: 'Warmup + 2 Spin-Ups', zone: 'Z1–Z2', rpe: '4/10', rpm: '88–94', min: 10, kind: 'warmup', cue: 'Warm knees & hips before sweet-spot.' },
    { label: 'Sweet-Spot Block 1', zone: 'Z3–Z4', rpe: '7–8/10', rpm: '88–92', min: workMin, kind: 'work', cue: 'Strong controlled rhythm, seated & smooth.' },
    { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 4, kind: 'recovery', cue: 'Sip drink mix, reset shoulders.' },
    { label: 'Sweet-Spot Block 2', zone: 'Z3–Z4', rpe: '7–8/10', rpm: '88–92', min: workMin, kind: 'work', cue: 'Drive smoothly over top of pedal stroke.' },
    { label: 'Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '86–90', min: 4, kind: 'recovery', cue: 'Quick knee check — dial back 10% if >2/10.' },
    { label: 'Sweet-Spot Block 3', zone: 'Z3–Z4', rpe: '7–8/10', rpm: '88–92', min: workMin, kind: 'work', cue: 'Hold form & high cadence all the way to bell.' },
    { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 6, kind: 'cooldown', cue: 'Easy spin down.' },
  ]);

  return {
    type: 'cycling',
    category: 'Ride · Sweet-Spot',
    title: 'Sweet-Spot Aerobic Ceiling',
    subtitle: `3 × ${workMin}m Z3–Z4 seated power`,
    durationMin: sumIntervalMin(intervals),
    targetMiles: week === 11 ? 14.0 : week >= 9 ? 18.2 : 16.5,
    zoneFocus: 'Z3–Z4 · Sweet Spot',
    targetRpm: '88–92 RPM',
    pclCue: 'Seated sweet-spot maximizes aerobic return inside 60 min without joint shock.',
    intervals,
  };
}

function buildSaturdayRide(week) {
  // Day 6: Tour Simulation Endurance (55-60 min cap — steady Z2 + fueling/posture practice)
  if (week === 12) {
    const intervals = buildIntervals([
      { label: 'Easy Tour Rollout', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 15, kind: 'warmup', cue: 'Final gear & tire check — feel calm & ready.' },
      { label: 'Smooth Z2 Cruise', zone: 'Z2', rpe: '4–5/10', rpm: '90–94', min: 15, kind: 'work', cue: 'Enjoy the spin, save matches for Tour Day 1.' },
      { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 5, kind: 'cooldown', cue: 'Stretch & hydrate for the 420-mile tour!' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Tour Eve',
      title: 'Final Pre-Tour Shakeout',
      subtitle: '35m easy Z2 · bike & fueling check',
      durationMin: sumIntervalMin(intervals),
      targetMiles: 10.0,
      zoneFocus: 'Z1–Z2',
      targetRpm: '88–94 RPM',
      pclCue: 'Zero strain — arrive at Day 1 of 7×60 mi completely fresh.',
      intervals,
    };
  }

  const totalMin = week <= 2 ? 55 : week === 4 || week === 8 ? 50 : 60;
  const isDeload = week === 4 || week === 8;

  // Structured 15-min touring blocks with built-in hydration & posture rotation cues
  const intervals = isDeload
    ? buildIntervals([
        { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Easy spin into aerobic rhythm.' },
        { label: 'Tour Rhythm Block 1', zone: 'Z2', rpe: '4–5/10', rpm: '88–94', min: 15, kind: 'work', cue: 'Hoods grip · drink 6 oz water.' },
        { label: 'Tour Rhythm Block 2', zone: 'Z2', rpe: '4–5/10', rpm: '88–94', min: 15, kind: 'work', cue: 'Tops grip · check knees feel effortless.' },
        { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 10, kind: 'cooldown', cue: 'Easy flush.' },
      ])
    : totalMin === 55
    ? buildIntervals([
        { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 10, kind: 'warmup', cue: 'Ease in, check knee comfort.' },
        { label: 'Tour Block 1 · Hoods', zone: 'Z2', rpe: '5/10', rpm: '88–94', min: 15, kind: 'work', cue: 'Steady 60-mi pace · drink at 15 min.' },
        { label: 'Tour Block 2 · Fuel & Posture', zone: 'Z2', rpe: '5/10', rpm: '88–94', min: 15, kind: 'work', cue: 'Practice eating 20–30g carbs on the bike.' },
        { label: 'Tour Block 3 · Rolling Hills', zone: 'Z2–Z3', rpe: '5–6/10', rpm: '86–92', min: 10, kind: 'work', cue: 'Seated steady pressure over rollers.' },
        { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 5, kind: 'cooldown', cue: 'Smooth easy spin.' },
      ])
    : buildIntervals([
        { label: 'Warmup Spin', zone: 'Z1–Z2', rpe: '3–4/10', rpm: '88–92', min: 8, kind: 'warmup', cue: 'Settle right into 90 RPM.' },
        { label: 'Tour Sim 1 · Steady Z2', zone: 'Z2', rpe: '5/10', rpm: '88–94', min: 15, kind: 'work', cue: '60-mi touring cadence · sip water every 10 min.' },
        { label: 'Tour Sim 2 · Fueling Cue', zone: 'Z2', rpe: '5/10', rpm: '88–94', min: 15, kind: 'work', cue: 'Take tour nutrition (30g carbs) + rotate hand grip.' },
        { label: 'Tour Sim 3 · Headwind Tempo', zone: 'Z2–Z3', rpe: '6/10', rpm: '88–92', min: 15, kind: 'work', cue: 'Hold aero/relaxed shoulders, smooth pedal circles.' },
        { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 7, kind: 'cooldown', cue: 'Easy flush spin — prep legs for tomorrow.' },
      ]);

  const milesMap = {
    1: 15.0, 2: 15.5, 3: 17.0, 4: 14.0,
    5: 17.5, 6: 18.0, 7: 18.5, 8: 14.5,
    9: 19.0, 10: 19.5, 11: 17.5,
  };

  return {
    type: 'cycling',
    category: 'Ride · Tour Sim',
    title: isDeload ? 'Deload Tour Rhythm Ride' : 'Tour Simulation Endurance',
    subtitle: `${totalMin}m Z2 touring pace · fueling & posture rehearsal`,
    durationMin: sumIntervalMin(intervals),
    targetMiles: milesMap[week] ?? 17.0,
    zoneFocus: 'Z2 · Endurance',
    targetRpm: '88–94 RPM',
    pclCue: '60-mi tour rehearsal: consistent Z2 effort, drink on schedule, zero knee grinding.',
    intervals,
  };
}

function buildSundayRide(week) {
  // Day 7: Back-to-Back Saddle Durability (builds 7-consecutive-day tolerance inside <=60 min!)
  if (week === 12) {
    const intervals = buildIntervals([
      { label: 'Mobility & Gentle Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 20, kind: 'warmup', cue: 'Optional super-light spin + quad/hip stretch. Tour ready!' },
    ]);
    return {
      type: 'cycling',
      category: 'Rest / Mobility',
      title: 'Tour Eve Rest & Mobility',
      subtitle: '20m optional spin or full rest · pack kit',
      durationMin: 20,
      targetMiles: 5.0,
      zoneFocus: 'Z1 · Recovery',
      targetRpm: '85–90 RPM',
      pclCue: '12 weeks complete! Hydrate, elevate legs, enjoy the 420-mile tour.',
      intervals,
    };
  }

  const isDeload = week === 4 || week === 8;
  if (isDeload || week === 1 || week === 11) {
    const dur = isDeload ? 35 : 40;
    const intervals = buildIntervals([
      { label: 'Easy Recovery Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: dur - 5, kind: 'work', cue: 'Spin legs lightly on tired saddle feel; zero strain.' },
      { label: 'Cooldown & Stretch', zone: 'Z1', rpe: '2/10', rpm: '85–88', min: 5, kind: 'cooldown', cue: 'Gentle quad, hip flexor, and calf mobility off the bike.' },
    ]);
    return {
      type: 'cycling',
      category: 'Ride · Recovery',
      title: 'Back-to-Back Recovery Spin',
      subtitle: `${dur}m light Z1 flush + hip/quad mobility`,
      durationMin: sumIntervalMin(intervals),
      targetMiles: isDeload ? 9.5 : 11.0,
      zoneFocus: 'Z1 · Active Recovery',
      targetRpm: '88–92 RPM',
      pclCue: 'Keep effort strictly easy (Z1) — builds consecutive-day saddle comfort safely.',
      intervals,
    };
  }

  // Weeks 2, 3, 5, 6, 7, 9, 10: Back-to-Back Saddle Durability (45-60 min)
  const mainMin = week <= 3 ? 35 : week <= 6 ? 40 : 45;
  const intervals = buildIntervals([
    { label: 'Gentle Wake-Up Spin', zone: 'Z1', rpe: '3/10', rpm: '88–92', min: 8, kind: 'warmup', cue: 'Shake out yesterday’s legs gently.' },
    { label: 'Back-to-Back Z2 Block 1', zone: 'Z2', rpe: '4–5/10', rpm: '88–94', min: Math.floor(mainMin / 2), kind: 'work', cue: 'Stay relaxed in saddle, focus on smooth circular stroke.' },
    { label: 'Back-to-Back Z2 Block 2', zone: 'Z2', rpe: '5/10', rpm: '88–94', min: Math.ceil(mainMin / 2), kind: 'work', cue: 'Consecutive-day durability for Days 2–7 of the 420-mi tour.' },
    { label: 'Cooldown Spin', zone: 'Z1', rpe: '2/10', rpm: '85–90', min: 7, kind: 'cooldown', cue: 'Easy flush + 5 min off-bike hip/quad stretch.' },
  ]);

  const milesMap = {
    2: 13.0, 3: 14.0, 5: 15.0, 6: 16.0, 7: 17.5, 9: 18.0, 10: 18.5,
  };

  return {
    type: 'cycling',
    category: 'Ride · Back-to-Back',
    title: 'Back-to-Back Saddle Endurance',
    subtitle: `${sumIntervalMin(intervals)}m Z2 on Day-2 legs · tour durability`,
    durationMin: sumIntervalMin(intervals),
    targetMiles: milesMap[week] ?? 15.0,
    zoneFocus: 'Z2 · Back-to-Back',
    targetRpm: '88–94 RPM',
    pclCue: 'Check knee at minute 10 — if >2/10 stiffness, shift 2 gears easier and spin Z1.',
    intervals,
  };
}

/**
 * Generates the complete immutable 12-week (84-day) baseline plan.
 */
export function generateBasePlan() {
  const weeks = [];
  let totalPlannedMiles = 0;

  for (let w = 1; w <= 12; w++) {
    const phase = PHASES.find((p) => p.weeks.includes(w));
    const isDeload = w === 4 || w === 8;
    const isTaper = w === 12;

    const rawDays = [
      buildPushDay(w),
      buildTuesdayRide(w),
      buildPullDay(w),
      buildThursdayRide(w),
      buildLegsDay(w),
      buildSaturdayRide(w),
      buildSundayRide(w),
    ];

    const days = rawDays.map((d, idx) => {
      const dayNum = idx + 1;
      const dayKey = `W${w}D${dayNum}`;
      // Enforce <= 60 min invariant strictly
      if (d.durationMin > PLAN_META.maxDailyMinutes) {
        throw new Error(`Day ${dayKey} exceeds 60 min cap: ${d.durationMin}`);
      }
      if (d.type === 'cycling') {
        totalPlannedMiles += d.targetMiles;
      }
      return {
        dayKey,
        week: w,
        dayOfWeek: dayNum,
        dayName: DAY_NAMES[idx],
        coachNote: null,
        ...d,
      };
    });

    const weekMiles = +days
      .filter((d) => d.type === 'cycling')
      .reduce((acc, d) => acc + d.targetMiles, 0)
      .toFixed(1);

    weeks.push({
      week: w,
      phaseId: phase.id,
      phaseName: phase.name,
      phaseShort: phase.shortName,
      isDeload,
      isTaper,
      focus: isTaper
        ? 'Fresh-Legs Taper'
        : isDeload
        ? 'Recovery & PCL Absorption'
        : phase.shortName,
      plannedMiles: weekMiles,
      days,
    });
  }

  return {
    meta: {
      ...PLAN_META,
      totalWeeks: 12,
      totalDays: 84,
      totalPlannedMiles: +totalPlannedMiles.toFixed(1),
    },
    phases: PHASES,
    weeks,
  };
}

export const BASE_PLAN = generateBasePlan();

/**
 * Helper to look up any day by key (e.g. "W1D1") from a plan object
 */
export function getDayByKey(plan, dayKey) {
  for (const w of plan.weeks) {
    const found = w.days.find((d) => d.dayKey === dayKey);
    if (found) return found;
  }
  return plan.weeks[0].days[0];
}

/**
 * Compute dayKey from 0-based index (0..83)
 */
export function indexToDayKey(idx) {
  const clamped = Math.max(0, Math.min(83, idx));
  const w = Math.floor(clamped / 7) + 1;
  const d = (clamped % 7) + 1;
  return `W${w}D${d}`;
}

export function dayKeyToIndex(dayKey) {
  const m = /^W(\d+)D(\d+)$/.exec(dayKey);
  if (!m) return 0;
  return (parseInt(m[1], 10) - 1) * 7 + (parseInt(m[2], 10) - 1);
}
