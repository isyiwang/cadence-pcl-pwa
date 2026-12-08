/**
 * Cadence Nutrition AI — Simple Photo OR Text -> Gemini Macro Analyzer
 * Sends either a compressed meal photo or a plain-English meal description
 * directly to the Gemini API (key passed via x-goog-api-key header, never in URL).
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * Sum calories & macros across all items in a meal.
 */
export function sumMealTotals(items = []) {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    kcal += Number(item.kcal) || 0;
    protein += Number(item.protein) || 0;
    carbs += Number(item.carbs) || 0;
    fat += Number(item.fat) || 0;
  }
  return {
    kcal: Math.round(kcal),
    protein: +protein.toFixed(1),
    carbs: +carbs.toFixed(1),
    fat: +fat.toFixed(1),
  };
}

/**
 * Compress an uploaded image File/Blob into:
 * - analysisBase64: max 960px JPEG (for fast Gemini upload)
 * - fullDataUrl: max 960px JPEG (for full preview in IndexedDB)
 * - thumbDataUrl: max 280px JPEG (for crisp chronological meal thumbnails)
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
        width = maxEdge;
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

const NUTRITION_PROMPT = [
  'You are an accurate sports nutrition logger.',
  'Break the meal down into each distinct food item (including cooking oils, sauces, dressings, or drinks if mentioned or visible).',
  'Estimate realistic calories (kcal), protein (g), carbs (g), and fat (g) for each item using standard USDA reference nutrition values.',
  'Return ONLY a valid JSON object matching this exact schema:',
  '{',
  '  "mealName": "Short descriptive meal title (2-5 words)",',
  '  "items": [',
  '    {',
  '      "name": "Food item name (e.g. Grilled Chicken Breast)",',
  '      "portion": "Estimated portion (e.g. 6 oz / 170g)",',
  '      "kcal": 280,',
  '      "protein": 52.0,',
  '      "carbs": 0.0,',
  '      "fat": 6.0,',
  '      "confidence": "high" | "medium" | "low"',
  '    }',
  '  ]',
  '}',
  'Guidelines:',
  '- Keep numbers realistic and internally consistent (kcal roughly matches 4*P + 4*C + 9*F).',
  '- Separate bowls/plates into individual items so the user can easily tweak any line before saving.',
].join('\n');

async function callGeminiNutrition(parts, options = {}) {
  const { apiKey = '', model = DEFAULT_GEMINI_MODEL } = options;
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error(
      'Add your Gemini API key in Settings (top-right gear icon) to analyze meals.'
    );
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || DEFAULT_GEMINI_MODEL
  )}:generateContent`;

  const payload = {
    contents: [{ parts }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
    },
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': trimmedKey,
    },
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
    throw new Error(`Gemini API error: ${errDetail}`);
  }

  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawText) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }

  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : rawText.trim();

  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch (e) {
    throw new Error(`Could not parse Gemini nutrition JSON: ${e.message}`);
  }

  if (!Array.isArray(parsed?.items) || parsed.items.length === 0) {
    throw new Error('No food items were detected. Try a clearer photo or description.');
  }

  const items = parsed.items.map((it, idx) => ({
    id: `item_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    name: String(it.name || 'Food item').trim(),
    portion: String(it.portion || '').trim(),
    kcal: Math.max(0, Math.round(Number(it.kcal) || 0)),
    protein: +Math.max(0, Number(it.protein) || 0).toFixed(1),
    carbs: +Math.max(0, Number(it.carbs) || 0).toFixed(1),
    fat: +Math.max(0, Number(it.fat) || 0).toFixed(1),
    confidence: ['high', 'medium', 'low'].includes(String(it.confidence).toLowerCase())
      ? String(it.confidence).toLowerCase()
      : 'medium',
  }));

  return {
    mealName: String(parsed.mealName || 'Logged Meal').trim(),
    items,
  };
}

/**
 * Analyze a compressed meal photo with Gemini Vision
 */
export async function analyzePhotoWithGemini(compressedPhoto, options = {}) {
  return callGeminiNutrition(
    [
      { text: `${NUTRITION_PROMPT}\n\nAnalyze this meal photo:` },
      {
        inline_data: {
          mime_type: 'image/jpeg',
          data: compressedPhoto.analysisBase64,
        },
      },
    ],
    options
  );
}

/**
 * Analyze a typed meal description with Gemini
 */
export async function analyzeTextWithGemini(descriptionText, options = {}) {
  const clean = String(descriptionText || '').trim();
  if (!clean) {
    throw new Error('Describe what you ate first (e.g. "6 oz grilled chicken, 1 cup white rice, broccoli").');
  }
  return callGeminiNutrition(
    [
      { text: `${NUTRITION_PROMPT}\n\nMeal description from user:\n"${clean}"` },
    ],
    options
  );
}
