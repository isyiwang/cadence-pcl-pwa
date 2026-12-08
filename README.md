# Cadence · PCL-Safe Training & Cut Nutrition PWA

A **Crisp Minimalist Light** (Apple Health / Strava-inspired) mobile-first Progressive Web App pre-loaded with your **12-week PCL-safe PPL + 420-mile (7×60 mi) bike tour** plan and **Gemini-powered photo & text meal logger** (`172 lbs → 160 lbs, 5'9", ~25% → 17% BF`).

**Live App (GitHub Pages):** https://isyiwang.github.io/cadence-pcl-pwa/

---

## 3-Tab Navigation

1. **Home** — Clean daily overview:
   - Days left to the 7-day, 420-mile bike tour + overall 12-week progress & mileage chart.
   - Today's workout summary card with completion ring and 1-tap jump into **Exercise**.
   - Today's nutrition summary card (Calories & P/C/F eaten vs. remaining) with 1-tap **Snap Photo** or **Type Meal**.
   - Today's PCL knee check-in status & quick Antigravity Coach Sync.
2. **Exercise** — Complete 12-week PCL-safe PPL + cycling tracker (`Workout` / `12-Week Plan` switcher):
   - Strictly check-off focused, **≤ 60 min/day**, `lbs` & `miles`, zero open-chain hamstring curls.
   - **Last-Session Weight/Rep Memory**, **Floating Rest Timer**, **Guided Cycling Interval Timer with Web Audio cues**, and **PCL Knee Pain/Swelling Check-In**.
3. **Diet** — Simple photo-or-text nutrition tracker (`172 → 160 lbs`):
   - Smart daily targets: **~1,900 kcal** on Lifting/Rest days, **~2,150 kcal** on hard Cycling days (Tue/Thu/Sat), targeting **155g Protein / ~195g Carbs / ~60g Fat** (editable in Settings, with **Week 12 Taper** switch to **~2,500 kcal maintenance**).
   - Dual **Eaten vs. Remaining** summary for Calories, Protein, Carbs, and Fat with day switcher.
   - **2 simple ways to log**: snap/upload a **Meal Photo** (`capture="environment"` or gallery) OR **Type a Meal Description** — sent directly to **Gemini** (via `x-goog-api-key` header using your locally stored API key) to break down items, calories, and macros, with a clean editable review screen before saving.
   - Chronological daily meal list with compressed photo thumbnails, itemized macros, and Edit/Delete.

## Storage, Offline & Coach Sync

- **IndexedDB (`js/db.js`)**: Stores compressed meal photos, daily meal logs, and mirrored workout state.
- **Offline Service Worker (`sw.js`, `cadence-pcl-v2.1.0`)**: Precaches the full app shell for instant offline access.
- **Two-Way Antigravity Coach Sync (`js/sync.js`)**: 1-tap `CADENCE_SNAPSHOT_V1` export (including 7-day calorie & protein adherence) + `CADENCE_PATCH_V1` live diff preview applier with 1-tap undo.
