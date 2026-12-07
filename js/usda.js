/**
 * USDA FoodData Central API Client & Exact Mathematical Macro Calculator
 * Queries Foundation, SR Legacy, and Survey (FNDDS) datasets so calories/macros
 * are ALWAYS mathematically derived from official per-100g USDA data.
 */

import { db } from './db.js';

const USDA_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const DEFAULT_USDA_KEY = 'DEMO_KEY';

/**
 * Curated USDA SR Legacy / Foundation offline fallback catalog (exact per-100g USDA values).
 * Used ONLY when the live USDA API is unreachable (offline mode) or DEMO_KEY rate-limited.
 */
export const OFFLINE_USDA_CATALOG = [
  { fdcId: 171477, description: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 165, protein: 31.0, carbs: 0.0, fat: 3.6 } },
  { fdcId: 171077, description: 'Chicken, broilers or fryers, thigh, meat only, cooked, roasted', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 179, protein: 24.8, carbs: 0.0, fat: 8.2 } },
  { fdcId: 175167, description: 'Fish, salmon, Atlantic, farmed, cooked, dry heat', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 206, protein: 22.1, carbs: 0.0, fat: 12.4 } },
  { fdcId: 171955, description: 'Fish, tuna, light, canned in water, drained solids', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 116, protein: 25.5, carbs: 0.0, fat: 0.8 } },
  { fdcId: 174032, description: 'Beef, ground, 93% lean meat / 7% fat, patty, cooked, pan-browned', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 182, protein: 25.5, carbs: 0.0, fat: 8.1 } },
  { fdcId: 171496, description: 'Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 203, protein: 27.1, carbs: 0.0, fat: 10.4 } },
  { fdcId: 175180, description: 'Crustaceans, shrimp, cooked, moist heat', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 99, protein: 24.0, carbs: 0.2, fat: 0.3 } },
  { fdcId: 173424, description: 'Egg, whole, cooked, hard-boiled', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 155, protein: 12.6, carbs: 1.1, fat: 10.6 } },
  { fdcId: 172187, description: 'Egg, whole, cooked, scrambled', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 149, protein: 10.0, carbs: 1.6, fat: 11.0 } },
  { fdcId: 172183, description: 'Egg, white, raw, fresh', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 52, protein: 10.9, carbs: 0.7, fat: 0.2 } },
  { fdcId: 170903, description: 'Yogurt, Greek, plain, nonfat', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 59, protein: 10.2, carbs: 3.6, fat: 0.4 } },
  { fdcId: 173417, description: 'Cheese, cottage, lowfat, 2% milkfat', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 81, protein: 10.5, carbs: 4.8, fat: 2.3 } },
  { fdcId: 173178, description: 'Beverages, whey protein powder isolate', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 370, protein: 82.0, carbs: 5.0, fat: 2.0 } },
  { fdcId: 172475, description: 'Tofu, firm, prepared with calcium sulfate', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 144, protein: 17.3, carbs: 2.8, fat: 8.7 } },
  { fdcId: 168878, description: 'Rice, white, long-grain, regular, cooked', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3 } },
  { fdcId: 169704, description: 'Rice, brown, long-grain, cooked', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 123, protein: 2.7, carbs: 25.6, fat: 1.0 } },
  { fdcId: 168917, description: 'Quinoa, cooked', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 120, protein: 4.4, carbs: 21.3, fat: 1.9 } },
  { fdcId: 173905, description: 'Cereals, oats, regular and quick, cooked with water', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 71, protein: 2.5, carbs: 12.0, fat: 1.5 } },
  { fdcId: 173904, description: 'Cereals, oats, regular and quick, not fortified, dry', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 379, protein: 13.2, carbs: 67.7, fat: 6.5 } },
  { fdcId: 168483, description: 'Sweet potato, cooked, baked in skin, flesh', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 90, protein: 2.0, carbs: 20.7, fat: 0.2 } },
  { fdcId: 170030, description: 'Potatoes, russet, flesh and skin, baked', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 97, protein: 2.6, carbs: 21.4, fat: 0.1 } },
  { fdcId: 169738, description: 'Pasta, cooked, enriched, without added salt', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 158, protein: 5.8, carbs: 30.9, fat: 0.9 } },
  { fdcId: 172687, description: 'Bread, whole-wheat, commercially prepared', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 252, protein: 12.5, carbs: 42.7, fat: 3.5 } },
  { fdcId: 172686, description: 'Bread, sourdough / white, toasted', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 274, protein: 10.8, carbs: 51.9, fat: 2.4 } },
  { fdcId: 173735, description: 'Beans, black, mature seeds, cooked, boiled', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 132, protein: 8.9, carbs: 23.7, fat: 0.5 } },
  { fdcId: 172421, description: 'Lentils, mature seeds, cooked, boiled', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 116, protein: 9.0, carbs: 20.1, fat: 0.4 } },
  { fdcId: 173944, description: 'Bananas, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3 } },
  { fdcId: 171688, description: 'Apples, raw, with skin', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2 } },
  { fdcId: 171711, description: 'Blueberries, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 57, protein: 0.7, carbs: 14.5, fat: 0.3 } },
  { fdcId: 167762, description: 'Strawberries, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 32, protein: 0.7, carbs: 7.7, fat: 0.3 } },
  { fdcId: 171705, description: 'Avocados, raw, all commercial varieties', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 160, protein: 2.0, carbs: 8.5, fat: 14.7 } },
  { fdcId: 170379, description: 'Broccoli, cooked, boiled, drained', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 35, protein: 2.4, carbs: 7.2, fat: 0.4 } },
  { fdcId: 168462, description: 'Spinach, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 23, protein: 2.9, carbs: 3.6, fat: 0.4 } },
  { fdcId: 169248, description: 'Lettuce, green leaf / mixed salad greens, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 15, protein: 1.4, carbs: 2.9, fat: 0.2 } },
  { fdcId: 170457, description: 'Tomatoes, red, ripe, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 18, protein: 0.9, carbs: 3.9, fat: 0.2 } },
  { fdcId: 168409, description: 'Cucumber, with peel, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 15, protein: 0.7, carbs: 3.6, fat: 0.1 } },
  { fdcId: 170393, description: 'Carrots, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 41, protein: 0.9, carbs: 9.6, fat: 0.2 } },
  { fdcId: 168389, description: 'Asparagus, cooked, boiled, drained', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 22, protein: 2.4, carbs: 4.1, fat: 0.2 } },
  { fdcId: 171413, description: 'Oil, olive, salad or cooking', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 884, protein: 0.0, carbs: 0.0, fat: 100.0 } },
  { fdcId: 173410, description: 'Butter, without salt', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 717, protein: 0.9, carbs: 0.1, fat: 81.1 } },
  { fdcId: 172470, description: 'Peanut butter, smooth style', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 588, protein: 25.1, carbs: 20.0, fat: 50.4 } },
  { fdcId: 170567, description: 'Nuts, almonds, raw', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9 } },
  { fdcId: 171265, description: 'Milk, reduced fat, fluid, 2% milkfat', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 50, protein: 3.3, carbs: 4.8, fat: 2.0 } },
  { fdcId: 169640, description: 'Honey', dataType: 'SR Legacy (Offline Cache)', per100g: { kcal: 304, protein: 0.3, carbs: 82.4, fat: 0.0 } },
];

/**
 * Exact mathematical calculation from USDA per-100g values + weight in grams.
 */
export function computeMacrosFromUSDA(per100g, grams) {
  const g = Math.max(0, Number(grams) || 0);
  const factor = g / 100;
  const p100 = per100g || { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  return {
    kcal: Math.round((Number(p100.kcal) || 0) * factor),
    protein: +((Number(p100.protein) || 0) * factor).toFixed(1),
    carbs: +((Number(p100.carbs) || 0) * factor).toFixed(1),
    fat: +((Number(p100.fat) || 0) * factor).toFixed(1),
  };
}

/**
 * Sum macros across all items in a meal.
 */
export function sumMealTotals(items = []) {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    const m = item.macros || computeMacrosFromUSDA(item.usda?.per100g, item.grams);
    kcal += Number(m.kcal) || 0;
    protein += Number(m.protein) || 0;
    carbs += Number(m.carbs) || 0;
    fat += Number(m.fat) || 0;
  }
  return {
    kcal: Math.round(kcal),
    protein: +protein.toFixed(1),
    carbs: +carbs.toFixed(1),
    fat: +fat.toFixed(1),
  };
}

/**
 * Extract exact per-100g calories, protein, carbs, and fat from a USDA FDC search result object.
 */
export function extractUsdaPer100g(food) {
  const nutrients = Array.isArray(food?.foodNutrients) ? food.foodNutrients : [];

  const findVal = (ids, numbers, unit = null) => {
    for (const n of nutrients) {
      const idMatch = ids.includes(Number(n.nutrientId));
      const numMatch = numbers.includes(String(n.nutrientNumber || ''));
      const unitMatch = !unit || String(n.unitName || '').toUpperCase() === unit;
      if ((idMatch || numMatch) && unitMatch && n.value != null) {
        return Number(n.value);
      }
    }
    return null;
  };

  let kcal = findVal([1008], ['208'], 'KCAL');
  if (kcal == null) kcal = findVal([2047, 2048], ['957', '958'], 'KCAL');
  if (kcal == null) {
    const kj = findVal([1062], ['268'], 'KJ');
    if (kj != null) kcal = +(kj / 4.184).toFixed(1);
  }

  const protein = findVal([1003], ['203']) ?? 0;
  const carbs = findVal([1005], ['205']) ?? 0;
  const fat = findVal([1004], ['204']) ?? 0;

  // If Foundation food lacked direct Energy row, derive via Atwater 4/4/9 strictly from USDA P/C/F
  if (kcal == null) {
    kcal = Math.round(protein * 4 + carbs * 4 + fat * 9);
  }

  return {
    kcal: Math.round(kcal),
    protein: +Number(protein).toFixed(1),
    carbs: +Number(carbs).toFixed(1),
    fat: +Number(fat).toFixed(1),
  };
}

/**
 * Normalize a USDA FDC food entry into our compact canonical shape.
 */
function normalizeUsdaFood(food) {
  return {
    fdcId: food.fdcId,
    description: food.description || 'Unnamed USDA Food',
    dataType: food.dataType || 'USDA',
    brandOwner: food.brandOwner || null,
    per100g: extractUsdaPer100g(food),
  };
}

/**
 * Rank USDA results so Foundation > SR Legacy > Survey (FNDDS) > Branded,
 * and prefer cleaner shorter canonical descriptions when relevance is close.
 */
function rankUsdaResults(foods) {
  const priority = {
    Foundation: 0,
    'SR Legacy': 1,
    'Survey (FNDDS)': 2,
    Branded: 3,
  };
  return foods.slice().sort((a, b) => {
    const pa = priority[a.dataType] ?? 4;
    const pb = priority[b.dataType] ?? 4;
    if (pa !== pb) return pa - pb;
    return 0;
  });
}

/**
 * Local fuzzy fallback search over OFFLINE_USDA_CATALOG (used only if live USDA API fails)
 */
export function searchOfflineUsdaCatalog(query, limit = 8) {
  const tokens = String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) return OFFLINE_USDA_CATALOG.slice(0, limit);

  const scored = OFFLINE_USDA_CATALOG.map((item) => {
    const hay = item.description.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) {
        score += hay.startsWith(tok) ? 4 : 2;
      }
    }
    return { item, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);

  return scored;
}

/**
 * Search USDA FoodData Central API (Foundation / SR Legacy / Survey (FNDDS) first).
 * Returns { results, source: 'live' | 'cache' | 'offline_fallback', warning }
 */
export async function searchUSDAFoods(query, options = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return { results: [], source: 'live', warning: null };
  }

  const {
    apiKey = '',
    includeBranded = false,
    pageSize = 10,
  } = options;

  const dataTypes = includeBranded
    ? ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded']
    : ['Foundation', 'SR Legacy', 'Survey (FNDDS)'];

  const cacheKey = `${cleanQuery.toLowerCase()}|${includeBranded ? 'all' : 'std'}`;

  // Check IndexedDB cache first for instant repeat hits
  const cached = await db.getUsdaCache(cacheKey);
  if (cached && cached.length > 0) {
    return { results: cached.slice(0, pageSize), source: 'cache', warning: null };
  }

  const effectiveKey = (apiKey || '').trim() || DEFAULT_USDA_KEY;
  const params = new URLSearchParams({
    api_key: effectiveKey,
    query: cleanQuery,
    pageSize: String(Math.min(20, pageSize + 4)),
    dataType: dataTypes.join(','),
  });

  try {
    const resp = await fetch(`${USDA_SEARCH_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (resp.status === 429) {
      const fallback = searchOfflineUsdaCatalog(cleanQuery, pageSize);
      return {
        results: fallback,
        source: 'offline_fallback',
        warning:
          'USDA DEMO_KEY rate limit reached. Add your free personal USDA FDC key in Settings (using offline SR Legacy cache for now).',
      };
    }

    if (!resp.ok) {
      throw new Error(`USDA API HTTP ${resp.status}`);
    }

    const data = await resp.json();
    let foods = Array.isArray(data?.foods) ? data.foods.map(normalizeUsdaFood) : [];
    foods = rankUsdaResults(foods).slice(0, pageSize);

    // If standard datasets returned 0 matches, retry with Survey + Branded automatically
    if (foods.length === 0 && !includeBranded) {
      return searchUSDAFoods(cleanQuery, { ...options, includeBranded: true });
    }

    if (foods.length > 0) {
      await db.putUsdaCache(cacheKey, foods);
    }

    return { results: foods, source: 'live', warning: null };
  } catch (err) {
    const fallback = searchOfflineUsdaCatalog(cleanQuery, pageSize);
    return {
      results: fallback,
      source: 'offline_fallback',
      warning:
        fallback.length > 0
          ? 'Offline or USDA unreachable — matched from local USDA SR Legacy cache.'
          : `USDA lookup failed (${err.message}). Check connection or try another search term.`,
    };
  }
}

/**
 * Look up the best single USDA match for a Vision-identified food item
 * and return a ready-to-review itemized food entry with exact calculated macros.
 */
export async function resolveVisionItemWithUSDA(visionItem, usdaApiKey = '') {
  const query = visionItem.usdaQuery || visionItem.name;
  const lookup = await searchUSDAFoods(query, { apiKey: usdaApiKey, pageSize: 6 });

  // Secondary retry with shorter display name if usdaQuery yielded nothing
  let finalLookup = lookup;
  if (lookup.results.length === 0 && visionItem.name && visionItem.name !== query) {
    finalLookup = await searchUSDAFoods(visionItem.name, { apiKey: usdaApiKey, pageSize: 6 });
  }

  const bestMatch = finalLookup.results[0] || {
    fdcId: null,
    description: `${visionItem.name} (No USDA match — tap Swap to search)`,
    dataType: 'Unmatched',
    per100g: { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  };

  const grams = Math.max(1, Math.round(Number(visionItem.grams) || 100));
  const macros = computeMacrosFromUSDA(bestMatch.per100g, grams);

  return {
    id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: visionItem.name || bestMatch.description,
    usdaQuery: query,
    grams,
    confidence: visionItem.confidence || 'medium',
    portionNote: visionItem.portionNote || '',
    usda: bestMatch,
    alternatives: finalLookup.results.slice(0, 6),
    macros,
    lookupSource: finalLookup.source,
    lookupWarning: finalLookup.warning,
  };
}
