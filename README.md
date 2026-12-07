# Cadence · PCL-Safe PPL & 420-Mile Tour PWA

A **Crisp Minimalist Light** mobile-first Progressive Web App pre-loaded with a **12-week PCL-safe Push/Pull/Legs + 420-mile (7×60 mi) bike tour** training plan.

**Live App (GitHub Pages):** https://isyiwang.github.io/cadence-pcl-pwa/

---

## Core Features

- **Strictly Check-Off Focused (No Editing Clutter)** — Fast 1-tap set check-offs and ride logging with lbs & miles, capped at **≤ 60 min/day** across all 84 days.
- **PCL-Safe Programming** — Quad-dominant lower-body strength (0–75° controlled flexion, TKEs, isometric Spanish squats, box goblet squats, controlled leg press, vertical-shin hip thrusts) with **zero open-chain hamstring curls**, paired with high-cadence (88–95 RPM) seated cycling.
- **Last-Session Weight/Rep Memory** — Automatically remembers your previous session's `lbs × reps` per exercise and pre-fills the next session.
- **Floating Rest Timer** — Auto-launches on set check-off (with presets `45s / 60s / 90s / 120s`, `-15s / +15s`, pause, and Web Audio chime), timestamp-anchored so it stays accurate even if the phone screen locks.
- **Guided Cycling Interval Timer with Audio Cues** — Step-by-step zone/RPM/RPE interval player with offline Web Audio countdown pips & transition chimes, clickable block timeline, and Screen Wake Lock.
- **PCL Knee Pain & Swelling Check-In** — 2-tap daily pain (0–10) & swelling check-in with automatic Green / Amber / Red PCL traffic-light guidance and trend history.
- **12-Week Progress & 420-Mile Tour Countdown** — Tour countdown hero card, cumulative miles vs. plan chart, adherence & streak tracking, PCL trend, and strength memory summary.
- **Offline Service Worker** — Precaches the complete app shell, plan data, icons, and styles for 100% offline gym and trail use.
- **Two-Way Antigravity Coach Sync**:
  - **1-Tap Progress Snapshot (`CADENCE_SNAPSHOT_V1`)** — Copies a compact JSON + prompt summary of adherence, miles, latest lifts (lbs), and PCL knee trends.
  - **`CADENCE_PATCH_V1` JSON Patch Applier with Live Preview** — Paste coach JSON (or full markdown replies), inspect every Before → After diff live (with automatic 60-min cap & PCL safety validation), apply cleanly, and undo any patch in 1 tap.

## Install on iOS / Android

1. Open https://isyiwang.github.io/cadence-pcl-pwa/ in Safari (iOS) or Chrome (Android).
2. Tap **Share → Add to Home Screen** (iOS) or **Menu → Install App** (Android).
3. Launch from your Home Screen for full-screen offline use.

## `CADENCE_PATCH_V1` Schema Reference

Supported operations in `operations[]`:
- `update_exercise` — adjust `sets`, `reps`, `restSec`, or `cue` for an `exerciseId` in `scope` (`dayKey`, `week`, `fromWeek`, or `all`).
- `replace_exercise` — swap an exercise for a PCL-safe alternative (open-chain hamstring curls are blocked automatically).
- `update_ride` — adjust `targetMiles`, `scaleMiles`, `title`, `zoneFocus`, `targetRpm`, `pclCue`, or `intervals` (enforces ≤ 60 min/day).
- `scale_week_load` — scale an entire week's ride miles and/or strength sets (`week`, `rideMilesFactor`, `strengthSetsDelta`, `note`).
- `set_day_note` — attach a Coach Directive banner to a specific day or week.
- `set_tour_date` — update the 420-mile tour departure date (`YYYY-MM-DD`).
