/**
 * Two-Step Photo-to-Macro Vision Layer (Step 1: Food Identification & Gram Estimation ONLY)
 *
 * CRITICAL DESIGN RULE:
 * The Vision LLM NEVER estimates calories, protein, carbs, or fat.
 * It ONLY identifies visible food items, generates clean USDA FoodData Central
 * search queries, estimates edible portion weights in grams, and reports confidence.
 * Step 2 (js/usda.js) computes all nutrition mathematically from USDA per-100g data.
 */

import { resolveVisionItemWithUSDA } from './usda.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * Compress an uploaded image File/Blob into:
 * - analysisBase64: max 1024px JPEG (for fast Gemini Vision upload)
 * - fullDataUrl: max 900px JPEG (for full preview in IndexedDB)
 * - thumbDataUrl: max 280px JPEG (for crisp chronological meal list thumbnails)
 */
export async function compressMealPhoto(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read photo file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const resize = (maxEdge, quality) => {
    let { width, height } = img;
    if (width > maxEdge || height > maxEdge) {
      if (width >= height) {
        height = Math.round((height * maxEdge) / width);
        width = maxEdge;
      } else {
        width = Math.round((width * maxEdge) / height);
        height = maxEdge;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const outUrl = canvas.toDataURL('image/jpeg', quality);
    return { dataUrl: outUrl, width, height };
  };

  const full = resize(960, 0.78);
  const thumb = resize(280, 0.72);
  const base64 = full.dataUrl.split(',')[1];

  return {
    fullDataUrl: full.dataUrl,
    thumbDataUrl: thumb.dataUrl,
    analysisBase64: base64,
    mimeType: 'image/jpeg',
    width: full.width,
    height: full.height,
    bytes: Math.round((full.dataUrl.length * 3) / 4),
  };
}

/**
 * Step 1: Call Gemini Vision API ONLY to identify individual food items & estimate gram weights.
 * Zero calorie or macro fields are requested or accepted.
 */
export async function identifyFoodsFromPhoto(base64Jpeg, options = {}) {
  const { apiKey = '', model = DEFAULT_GEMINI_MODEL } = options;
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error(
      'Add your Gemini API key in Settings (top-right gear icon) to analyze meal photos.'
    );
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || DEFAULT_GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

  const systemPrompt = [
    'You are a food portion visual identifier for a data-driven nutrition logger.',
    'Analyze the meal photo and identify every distinct visible food item (including visible sauces, oils, dressings, or sides).',
    'STRICT RULE: DO NOT estimate or output calories, protein, carbs, or fat. Nutrition will be computed separately from the USDA FoodData Central database.',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "mealName": "Short descriptive meal title (2-5 words)",',
    '  "items": [',
    '    {',
    '      "name": "Short human-readable food name (e.g. Grilled Chicken Breast)",',
    '      "usdaQuery": "Clean generic USDA FoodData Central search query with prep method (e.g. chicken breast meat only cooked roasted)",',
    '      "grams": 170,',
    '      "confidence": "high" | "medium" | "low",',
    '      "portionNote": "Brief visual cue (e.g. ~6 oz palm-sized fillet)"',
    '    }',
    '  ]',
    '}',
    'Guidelines:',
    '- Estimate realistic edible weight in grams (integer > 0).',
    '- Separate mixed bowls into individual components (e.g. cooked white rice, grilled chicken breast, steamed broccoli, avocado) so USDA lookup is accurate.',
    '- Keep usdaQuery concise (2-6 words), standard whole-food terminology, and include cooked/raw state when visible.',
  ].join('\n');

  const payload = {
    contents: [
      {
        parts: [
          { text: systemPrompt },
          {
            inline_data: {
              mime_type: 'image/jpeg',
              data: base64Jpeg,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
    },
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    let errDetail = `HTTP ${resp.status}`;
    try {
      const errBody = await resp.json();
      if (errBody?.error?.message) errDetail = errBody.error.message;
    } catch {
      // Ignore parse error
    }
    throw new Error(`Gemini Vision API error: ${errDetail}`);
  }

  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawText) {
    throw new Error('Gemini returned an empty response. Try a clearer meal photo.');
  }

  // Safely parse JSON (strip markdown fences if any)
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : rawText.trim();
  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch (e) {
    throw new Error(`Could not parse food identification JSON: ${e.message}`);
  }

  if (!Array.isArray(parsed?.items) || parsed.items.length === 0) {
    throw new Error('No recognizable food items were found in that photo.');
  }

  // Sanitize strictly: keep ONLY identification + gram weight + confidence (discard any accidental macro keys)
  const items = parsed.items.map((it) => ({
    name: String(it.name || it.usdaQuery || 'Food item').trim(),
    usdaQuery: String(it.usdaQuery || it.name || '').trim(),
    grams: Math.max(1, Math.round(Number(it.grams) || 100)),
    confidence: ['high', 'medium', 'low'].includes(String(it.confidence).toLowerCase())
      ? String(it.confidence).toLowerCase()
      : 'medium',
    portionNote: String(it.portionNote || '').trim(),
  }));

  return {
    mealName: String(parsed.mealName || 'Logged Meal').trim(),
    items,
  };
}

/**
 * Complete Two-Step Photo-to-Macro Pipeline:
 * 1) Vision LLM identifies foods + gram weights (no macros!)
 * 2) USDA FoodData Central computes exact per-100g calories, P, C, F mathematically
 */
export async function analyzePhotoToUsdaMeal(compressedPhoto, options = {}, onProgress = null) {
  const { geminiApiKey = '', geminiModel = DEFAULT_GEMINI_MODEL, usdaApiKey = '' } = options;

  if (onProgress) onProgress('Step 1/2 · Identifying foods & gram portions…');
  const visionResult = await identifyFoodsFromPhoto(compressedPhoto.analysisBase64, {
    apiKey: geminiApiKey,
    model: geminiModel,
  });

  if (onProgress) {
    onProgress(`Step 2/2 · Looking up ${visionResult.items.length} item(s) in USDA FoodData Central…`);
  }

  // Resolve each identified item against USDA FoodData Central in parallel
  const resolvedItems = await Promise.all(
    visionResult.items.map((item) => resolveVisionItemWithUSDA(item, usdaApiKey))
  );

  const warnings = [
    ...new Set(resolvedItems.map((i) => i.lookupWarning).filter(Boolean)),
  ];

  return {
    mealName: visionResult.mealName,
    items: resolvedItems,
    warnings,
  };
}
