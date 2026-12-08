# Cadence · PCL-Safe Training & Cut Nutrition PWA

A pure **Flat Editorial Light** mobile-first Progressive Web App pre-loaded with your **12-week PCL-safe PPL + 420-mile (7×60 mi) bike tour** plan and **Gemini-powered photo & text meal logger** (`172 lbs → 160 lbs, 5'9", ~25% → 17% BF`).

**Live App (GitHub Pages):** https://isyiwang.github.io/cadence-pcl-pwa/

---

## 3-Tab Navigation

1. **Home** — Clean daily overview:
   - Days left to the 7-day, 420-mile bike tour with a **4-Stage Tour Journey Bar** (`Base · Build · Peak · Taper`).
   - **Strava-style 7-Day Activity Bubble Strip** (`M T W T F S S` — Emerald for PPL lifts, Cobalt for Cycling, clickable to switch active day).
   - Today's workout summary card with completion ring and 1-tap jump into **Exercise**.
   - Today's nutrition summary card (**Calories**, **Protein**, **Carbs**, **Fats** eaten vs. remaining) with 1-tap jump to **Diet** and quick Antigravity Coach Sync.
2. **Exercise** — Complete 12-week PCL-safe PPL + cycling tracker (`Focus` / `List View` + `12-Week Plan` switcher):
   - Strictly check-off focused, **≤ 60 min/day**, `lbs` & `miles`, zero open-chain hamstring curls.
   - **Nike-style Active Workout Focus Mode** (1 exercise at a time, auto-advances on set completion) plus a dark **Session Complete Receipt** summarizing Sets/Volume or Miles/Duration and streak.
   - **Sweaty-Thumb Quick Steppers** (`−5 / +5 lb` & `−1 / +1 rep`) for fast one-handed adjustments on strength sets.
   - **Last-Session Weight/Rep Memory**, **Floating Rest Timer**, and **Guided Cycling Interval Timer with Web Audio cues**.
3. **Diet** — Simple photo-or-text nutrition tracker (`172 → 160 lbs`):
   - **7-Day Horizontal Calendar Ribbon** with mini calorie-ring progress badges and week switcher.
   - Smart daily targets: **~1,900 kcal** on Lifting/Rest days, **~2,150 kcal** on hard Cycling days (Tue/Thu/Sat), targeting **155g Protein / ~195g Carbs / ~60g Fats** (editable in Settings, with **Week 12 Taper** switch to **~2,500 kcal maintenance**).
   - Dual **Eaten vs. Remaining** summary for **Calories**, **Protein**, **Carbs**, and **Fats**.
   - **1-Tap Recent Meals Strip** (clean hidden-scrollbar horizontal chip strip) for instant offline repeat logging.
   - **2 simple ways to log**: snap/upload a **Meal Photo** (`capture="environment"` or gallery) OR **Type a Meal Description** — sent directly to **Gemini** (via `x-goog-api-key` header using your locally stored API key), followed by **Smart Plate Review** (`0.5× / 1× / 1.5× / 2×` portion multipliers + 1-tap `+ Cooking Oil / Sauce (+100 kcal · +11g Fats)` toggle).
   - Chronological daily meal list with compressed photo thumbnails, itemized macros, and Edit/Delete.

## Storage, Offline & Coach Sync

- **IndexedDB (`js/db.js`)**: Stores compressed meal photos, daily meal logs, and mirrored workout state.
- **Offline Service Worker (`sw.js`, `cadence-pcl-v4.0.0`)**: Precaches the full app shell for instant offline access.
- **Two-Way Antigravity Coach Sync (`js/sync.js`)**: 1-tap `CADENCE_SNAPSHOT_V1` export (including 7-day calorie & protein adherence) + `CADENCE_PATCH_V1` live diff preview applier with 1-tap undo.
