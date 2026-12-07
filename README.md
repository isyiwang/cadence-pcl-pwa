# Cadence · PCL-Safe Training & Cut Nutrition PWA

A **Crisp Minimalist Light** (Apple Health / Strava-inspired) mobile-first Progressive Web App pre-loaded with your **12-week PCL-safe PPL + 420-mile (7×60 mi) bike tour** plan and **data-driven USDA FoodData Central cut nutrition tracker** (`172 lbs → 160 lbs, 5'9", ~25% → 17% BF`).

**Live App (GitHub Pages):** https://isyiwang.github.io/cadence-pcl-pwa/

---

## 3-Tab Navigation

1. **Home** — Clean daily overview:
   - Days left to the 7-day, 420-mile bike tour + overall 12-week progress & mileage chart.
   - Today's workout summary card with completion ring and 1-tap jump into **Exercise**.
   - Today's nutrition summary card (Calories & P/C/F eaten vs. remaining) with 1-tap photo snap or USDA log.
   - Today's PCL knee check-in status & quick Antigravity Coach Sync.
2. **Exercise** — Complete 12-week PCL-safe PPL + cycling tracker (`Workout` / `12-Week Plan` switcher):
   - Strictly check-off focused, **≤ 60 min/day**, `lbs` & `miles`, zero open-chain hamstring curls.
   - **Last-Session Weight/Rep Memory**, **Floating Rest Timer**, **Guided Cycling Interval Timer with Web Audio cues**, and **PCL Knee Pain/Swelling Check-In**.
3. **Diet** — Daily cut nutrition tracker (`172 → 160 lbs`):
   - Smart daily targets: **~1,900 kcal** on Lifting/Rest days, **~2,150 kcal** on hard Cycling days (Tue/Thu/Sat), targeting **155g Protein / ~195g Carbs / ~60g Fat** (fully editable in Settings, with **Week 12 Taper** reminder & switch to **~2,500 kcal maintenance**).
   - Dual **Eaten vs. Remaining** summary for Calories, Protein, Carbs, and Fat with day switcher.
   - Chronological daily meal list with compressed photo thumbnails, itemized USDA macros, and Edit/Delete.

## Two-Step Photo-to-Macro Pipeline (No Hallucinated Macros)

1. **Step 1 — Vision Identification Only (`js/nutrition-ai.js`)**: Snap a meal photo (`capture="environment"`) or pick from your gallery. Gemini Vision (using your locally stored API key in Settings) **only** identifies each visible food item, generates clean USDA queries, and estimates edible gram weights + confidence. It never estimates calories or macros.
2. **Step 2 — Exact USDA FoodData Central Math (`js/usda.js`)**: Each item is looked up against **USDA FoodData Central** (`Foundation`, `SR Legacy`, `Survey (FNDDS)`), computing exact calories, protein, carbs, and fat mathematically from official per-100g data.
3. **Step 3 — Editable Review & Swap Screen**: Adjust gram weights with live recalculation, swap any USDA match from live FDC search, or add/remove items before saving.
4. **Quick Manual USDA Search**: Search USDA FoodData Central directly anytime without a photo, plus 1-tap recent USDA food repeat logging.

## Storage, Offline & Coach Sync

- **IndexedDB (`js/db.js`)**: Stores compressed meal photos, full chronological meal logs, USDA search cache, and mirrored workout state (avoiding `localStorage` quota limits).
- **Offline Service Worker (`sw.js`, `cadence-pcl-v2.0.0`)**: Precaches the entire app shell and includes an offline USDA SR Legacy staple fallback cache.
- **Two-Way Antigravity Coach Sync (`js/sync.js`)**:
  - **1-Tap Snapshot (`CADENCE_SNAPSHOT_V1`)** includes training adherence, lift memory, PCL knee trend, AND 7-day calorie & protein adherence.
  - **`CADENCE_PATCH_V1` Applier** supports live diff previews and 1-tap undo for both training ops and `update_diet_targets`.
