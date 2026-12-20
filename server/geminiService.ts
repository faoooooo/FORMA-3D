import { GoogleGenAI } from '@google/genai';
import type {
  ColorPalette,
  ColorSwatch,
  DiscoveredProduct,
  ProceduralBlueprint,
  ProductMetadata,
} from '../shared/types.js';
import { buildCategoryBlueprint, sanitizeAndNormalizeBlueprint } from './blueprintTemplates.js';
import {
  extractDimensionsFromText,
  extractRetailerFromUrl,
  fetchImageAsBase64,
  scrapeProductUrl,
} from './scraper.js';
import { findFallbackInfoForBlockedUrl, searchLiveProductPages } from './webSearch.js';
import { generateReal3DMesh, type MeshEngineName, type MeshGenKeys } from './meshGenerator.js';

const DEFAULT_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
];

function resolveApiKey(overrideKey?: string): string | undefined {
  const k = (overrideKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  return k.length > 0 ? k : undefined;
}

function buildModelChain(preferredModel?: string): string[] {
  if (!preferredModel || preferredModel === 'auto') return DEFAULT_MODEL_CHAIN;
  return [preferredModel, ...DEFAULT_MODEL_CHAIN.filter((m) => m !== preferredModel)];
}

function formatApiError(err: unknown): { status?: number; message: string } {
  const e = err as Record<string, unknown> | null;
  const status =
    typeof e?.status === 'number'
      ? e.status
      : typeof e?.statusCode === 'number'
        ? e.statusCode
        : undefined;
  const rawMsg =
    (e?.error as Record<string, unknown> | undefined)?.message ||
    e?.message ||
    String(err);
  const msgStr = String(rawMsg);

  if (status === 429 || msgStr.includes('429') || msgStr.toLowerCase().includes('quota')) {
    return {
      status: 429,
      message: 'Rate limit / quota reached (429) on Gemini API key. Wait a few seconds or switch models in Settings.',
    };
  }
  if (status === 503 || msgStr.includes('503') || msgStr.toLowerCase().includes('overloaded')) {
    return {
      status: 503,
      message: 'Gemini servers temporarily busy (503). Please retry in a moment.',
    };
  }
  if (status === 401 || status === 403 || msgStr.toLowerCase().includes('api key')) {
    return {
      status: status || 401,
      message: 'Invalid or unauthorized Gemini API key. Check your key in Settings.',
    };
  }
  return { status, message: msgStr.slice(0, 220) };
}

async function callGeminiFast(options: {
  apiKey: string;
  input: unknown;
  preferredModel?: string;
  responseFormat?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ text: string | null; modelUsed?: string; error?: string }> {
  const ai = new GoogleGenAI({ apiKey: options.apiKey });
  const models = buildModelChain(options.preferredModel);
  let lastError = 'Gemini API call failed.';

  for (const model of models) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          input: options.input as never,
          store: false,
          ...(options.responseFormat ? { response_format: options.responseFormat as never } : {}),
        },
        {
          retries: { strategy: 'none' },
          timeout_ms: options.timeoutMs ?? 25000,
        }
      );

      const text = interaction.output_text || '';
      if (text.trim().length > 0) {
        return { text, modelUsed: model };
      }
      lastError = `${model} returned empty output.`;
    } catch (err) {
      const parsed = formatApiError(err);
      lastError = `[${model}] ${parsed.message}`;
      console.warn(`Gemini call failed on ${model} (${parsed.status ?? 'err'}): ${parsed.message}`);
      // If auth error (401/403), don't waste time trying other models
      if (parsed.status === 401 || parsed.status === 403) {
        return { text: null, error: parsed.message };
      }
      // On 429 or 503 or 404, immediately fail over to the next model in the chain!
    }
  }

  return { text: null, error: lastError };
}

export async function testGeminiApiKey(apiKey?: string, preferredModel?: string) {
  const key = resolveApiKey(apiKey);
  if (!key) {
    return { ok: false, error: 'No Gemini API key provided.' };
  }
  const start = Date.now();
  const res = await callGeminiFast({
    apiKey: key,
    preferredModel,
    input: 'Reply with ONLY the word OK.',
    timeoutMs: 12000,
  });
  const ms = Date.now() - start;
  if (res.text) {
    return { ok: true, modelUsed: res.modelUsed, latencyMs: ms };
  }
  return { ok: false, error: res.error || 'Could not reach Gemini API.', latencyMs: ms };
}

function extractJsonObject(text: string): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      } catch {
        // continue
      }
    }
  }
  return null;
}

function guessCategoryFromText(text: string): string {
  const s = text.toLowerCase();
  if (s.includes('sectional')) return 'sectional';
  if (s.includes('sofa') || s.includes('couch') || s.includes('loveseat')) return 'sofa';
  if (s.includes('armchair') || s.includes('lounge chair') || s.includes('accent chair') || s.includes('recliner') || s.includes('club chair')) return 'armchair';
  if (s.includes('bar stool') || s.includes('counter stool') || s.includes('stool')) return 'bar_stool';
  if (s.includes('chair')) return 'dining_chair';
  if (s.includes('coffee table')) return 'coffee_table';
  if (s.includes('dining table')) return 'dining_table';
  if (s.includes('side table') || s.includes('end table') || s.includes('nightstand')) return 'nightstand';
  if (s.includes('desk')) return 'desk';
  if (s.includes('console') || s.includes('table')) return 'table';
  if (s.includes('bed')) return 'bed';
  if (s.includes('bookshelf') || s.includes('bookcase') || s.includes('shelving')) return 'bookshelf';
  if (s.includes('dresser')) return 'dresser';
  if (s.includes('sideboard') || s.includes('credenza') || s.includes('media console') || s.includes('tv stand')) return 'sideboard';
  if (s.includes('floor lamp')) return 'floor_lamp';
  if (s.includes('lamp') || s.includes('lighting')) return 'table_lamp';
  if (s.includes('ottoman') || s.includes('pouf')) return 'ottoman';
  if (s.includes('bench')) return 'bench';
  if (s.includes('plant') || s.includes('fiddle') || s.includes('olive tree')) return 'plant';
  if (s.includes('rug')) return 'rug';
  return 'furniture';
}

function defaultDimsForCategory(category: string): { width: number; depth: number; height: number } {
  const c = category.toLowerCase();
  if (c.includes('sectional')) return { width: 2.75, depth: 1.65, height: 0.84 };
  if (c.includes('sofa') || c.includes('couch')) return { width: 2.18, depth: 0.94, height: 0.84 };
  if (c.includes('armchair') || c.includes('lounge')) return { width: 0.86, depth: 0.88, height: 0.82 };
  if (c.includes('stool')) return { width: 0.45, depth: 0.45, height: 0.72 };
  if (c.includes('chair')) return { width: 0.54, depth: 0.56, height: 0.84 };
  if (c.includes('coffee')) return { width: 1.22, depth: 0.68, height: 0.42 };
  if (c.includes('dining')) return { width: 1.85, depth: 0.95, height: 0.76 };
  if (c.includes('desk')) return { width: 1.4, depth: 0.7, height: 0.76 };
  if (c.includes('nightstand')) return { width: 0.55, depth: 0.44, height: 0.58 };
  if (c.includes('table')) return { width: 1.2, depth: 0.65, height: 0.74 };
  if (c.includes('bed')) return { width: 1.65, depth: 2.15, height: 1.15 };
  if (c.includes('bookshelf') || c.includes('bookcase')) return { width: 0.92, depth: 0.36, height: 1.85 };
  if (c.includes('dresser')) return { width: 1.35, depth: 0.48, height: 0.86 };
  if (c.includes('sideboard') || c.includes('credenza')) return { width: 1.65, depth: 0.45, height: 0.74 };
  if (c.includes('floor_lamp')) return { width: 0.42, depth: 0.42, height: 1.62 };
  if (c.includes('lamp')) return { width: 0.34, depth: 0.34, height: 0.56 };
  if (c.includes('ottoman')) return { width: 0.8, depth: 0.6, height: 0.44 };
  if (c.includes('bench')) return { width: 1.3, depth: 0.42, height: 0.46 };
  if (c.includes('plant')) return { width: 0.65, depth: 0.65, height: 1.55 };
  if (c.includes('rug')) return { width: 2.44, depth: 1.68, height: 0.015 };
  return { width: 0.9, depth: 0.6, height: 0.8 };
}

function guessColorFromText(text: string): { primary: string; secondary: string } {
  const s = text.toLowerCase();
  if (s.includes('emerald') || s.includes('forest green')) return { primary: '#2d5a47', secondary: '#b89456' };
  if (s.includes('olive') || s.includes('sage')) return { primary: '#6b7b5e', secondary: '#5c4632' };
  if (s.includes('navy') || s.includes('indigo') || s.includes('blue')) return { primary: '#2b425e', secondary: '#8c6b4a' };
  if (s.includes('terracotta') || s.includes('rust') || s.includes('cognac')) return { primary: '#a85a3a', secondary: '#3b2c26' };
  if (s.includes('camel') || s.includes('tan') || s.includes('saddle')) return { primary: '#b57b4a', secondary: '#3d2b1f' };
  if (s.includes('boucle') || s.includes('bouclé') || s.includes('ivory') || s.includes('cream') || s.includes('white')) return { primary: '#eae4d8', secondary: '#6e523a' };
  if (s.includes('charcoal') || s.includes('graphite') || s.includes('black')) return { primary: '#2c2f36', secondary: '#1a1a1d' };
  if (s.includes('walnut') || s.includes('espresso')) return { primary: '#5e402c', secondary: '#2a221d' };
  if (s.includes('oak') || s.includes('natural wood') || s.includes('ash')) return { primary: '#c59d70', secondary: '#8a6945' };
  if (s.includes('blush') || s.includes('rose') || s.includes('pink')) return { primary: '#cfa09c', secondary: '#b89456' };
  if (s.includes('mustard') || s.includes('ochre') || s.includes('gold')) return { primary: '#c4933f', secondary: '#3d2f24' };
  if (s.includes('gray') || s.includes('grey') || s.includes('slate')) return { primary: '#757a82', secondary: '#3b3733' };
  return { primary: '#b9aa96', secondary: '#5c4738' };
}

function hexToColorName(hex: string): string {
  const [h, s, l] = hexToHsl(hex);
  if (l > 88) return 'white cream';
  if (l < 18) return 'black charcoal';
  if (s < 14) return l > 58 ? 'light beige gray' : 'gray';
  if (h < 20 || h >= 340) return l < 45 ? 'terracotta rust' : 'blush terracotta';
  if (h < 45) return l < 45 ? 'walnut brown' : 'warm oak tan';
  if (h < 70) return 'mustard ochre';
  if (h < 160) return l < 45 ? 'forest olive green' : 'sage green';
  if (h < 250) return l < 45 ? 'navy blue' : 'slate blue';
  return 'muted neutral';
}

export interface AnalyzeProductInput {
  url?: string;
  imageUrl?: string;
  manualName?: string;
  manualDescription?: string;
  manualImageBase64?: string;
  manualImageMime?: string;
  apiKey?: string;
  preferredModel?: string;
  meshKeys?: MeshGenKeys;
  generateGlb?: boolean;
}

export interface AnalyzedProductResult {
  name: string;
  category: string;
  dimensions: { width: number; depth: number; height: number };
  primaryColor: string;
  secondaryColor: string;
  material: string;
  mountType: 'floor' | 'wall' | 'ceiling';
  modelUrl?: string;
  meshEngine?: MeshEngineName;
  meshSpaceId?: string;
  meshDurationMs?: number;
  productMeta: ProductMetadata;
  blueprint?: ProceduralBlueprint;
  usedAI: boolean;
  modelUsed?: string;
  imagesAnalyzed: number;
  aiNote?: string;
  aiError?: string;
  glbError?: string;
  glbNeedsToken?: boolean;
}

export async function analyzeProductLink(input: AnalyzeProductInput): Promise<AnalyzedProductResult> {
  const apiKey = resolveApiKey(input.apiKey);
  const url = (input.url || '').trim();
  const scraped = url ? await scrapeProductUrl(url, { fetchImages: true, maxImages: 3 }) : null;

  // If the product site blocked direct HTML scraping, look up fallback snippet/image via web search
  let blockedInfo: { title?: string; snippet?: string; imageUrl?: string } = {};
  if (url && (!scraped || (scraped.scrapeBlocked && !scraped.title && scraped.images.length === 0))) {
    blockedInfo = await findFallbackInfoForBlockedUrl(url);
  }

  // Collect ALL real image URLs (from page scrape, passed imageUrl from Shop AI, or fallback)
  const imageUrls = Array.from(
    new Set(
      [
        ...(input.imageUrl ? [input.imageUrl] : []),
        ...(scraped?.images || []),
        ...(blockedInfo.imageUrl ? [blockedInfo.imageUrl] : []),
      ].filter(Boolean)
    )
  ).slice(0, 6);

  // Ensure we have base64 product images ready for Gemini Vision!
  const visionImages: Array<{ data: string; mimeType: string }> = [];
  if (input.manualImageBase64 && input.manualImageMime) {
    visionImages.push({ data: input.manualImageBase64, mimeType: input.manualImageMime });
  }
  if (scraped?.fetchedImagesBase64?.length) {
    for (const im of scraped.fetchedImagesBase64) {
      if (visionImages.length < 3) {
        visionImages.push({ data: im.data, mimeType: im.mimeType });
      }
    }
  }
  // If we got an explicit imageUrl (e.g. from Shop AI) and still need images, fetch it!
  if (visionImages.length === 0 && imageUrls.length > 0) {
    const fetched = await fetchImageAsBase64(imageUrls[0], 5000);
    if (fetched) {
      visionImages.push({ data: fetched.data, mimeType: fetched.mimeType });
    }
  }

  const combinedText = [
    input.manualName,
    scraped?.title,
    blockedInfo.title,
    input.manualDescription,
    scraped?.description,
    blockedInfo.snippet,
    url,
  ]
    .filter(Boolean)
    .join(' ');

  const fallbackCategory = guessCategoryFromText(combinedText);
  const fallbackDims = defaultDimsForCategory(fallbackCategory);
  const manualTextDims = input.manualDescription
    ? extractDimensionsFromText(input.manualDescription)
    : undefined;
  const scrapedDims = scraped?.extractedDimensions;
  const mergedDims = {
    width: manualTextDims?.width ?? scrapedDims?.width ?? fallbackDims.width,
    depth: manualTextDims?.depth ?? scrapedDims?.depth ?? fallbackDims.depth,
    height: manualTextDims?.height ?? scrapedDims?.height ?? fallbackDims.height,
  };
  const fallbackColors = guessColorFromText(combinedText);
  const hostRetailer = url ? extractRetailerFromUrl(url) : '';

  // ALWAYS generate a real .GLB mesh directly via Gradio (NO BS procedural fallback models!)
  const glbPromise =
    visionImages.length > 0
      ? generateReal3DMesh(visionImages[0].data, visionImages[0].mimeType, input.meshKeys || {})
      : Promise.resolve({
          ok: false as const,
          error:
            'No product image could be scraped from this URL. Upload a product photo to generate a real .GLB mesh.',
          needsToken: false,
        });

  let aiError: string | undefined;

  // Lightweight fast Gemini metadata & real-world dimension extractor (runs in parallel with .GLB!)
  if (apiKey) {
    const prompt = `Extract accurate real-world furniture metadata and overall dimensions from the product data and photo(s).
PRODUCT DATA:
${url ? `URL: ${url}` : ''}
${input.manualName ? `User Name: ${input.manualName}` : ''}
${scraped?.title || blockedInfo.title ? `Page Title: ${scraped?.title || blockedInfo.title}` : ''}
${scraped?.brand ? `Brand: ${scraped.brand}` : ''}
${scraped?.price ? `Price: ${scraped.price}` : ''}
${input.manualDescription ? `User Notes: ${input.manualDescription}` : ''}
${scraped?.description || blockedInfo.snippet ? `Description: ${scraped?.description || blockedInfo.snippet}` : ''}
${scraped?.rawTextSnippet ? `Page Text Excerpt:\n${scraped.rawTextSnippet.slice(0, 3200)}` : ''}

Convert overall dimensions accurately to METERS (inches * 0.0254, cm / 100). Set "dimensionsSource": "exact" if explicit measurements appear in the text, else "estimated".
Return ONLY valid JSON:
{
  "name": "Clean Product Name",
  "brand": "Brand",
  "retailer": "Retailer",
  "price": "$...",
  "category": "sofa | sectional | armchair | dining_chair | coffee_table | dining_table | desk | bed | bookshelf | sideboard | nightstand | dresser | floor_lamp | table_lamp | ottoman | bar_stool | plant | rug | mirror | wall_art | other",
  "visualSummary": "1 concise sentence describing silhouette, trim, and materials",
  "description": "1-2 sentence accurate summary",
  "mountType": "floor | wall | ceiling",
  "dimensions": { "width": 0.85, "depth": 0.82, "height": 0.78 },
  "dimensionsSource": "exact | estimated",
  "primaryColor": "#hex6",
  "secondaryColor": "#hex6",
  "material": "e.g. Ivory Bouclé & Walnut"
}`;

    const inputParts: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
    for (const img of visionImages.slice(0, 2)) {
      inputParts.push({
        type: 'image',
        data: img.data,
        mime_type: img.mimeType,
      });
    }

    const [aiRes, glbRes] = await Promise.all([
      callGeminiFast({
        apiKey,
        preferredModel: input.preferredModel,
        input: inputParts,
        timeoutMs: 22000,
      }),
      glbPromise,
    ]);

    if (aiRes.text) {
      const parsed = extractJsonObject(aiRes.text) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        const dimsObj = (parsed.dimensions || {}) as Record<string, unknown>;
        const width = Math.max(0.12, Math.min(6, Number(dimsObj.width) || mergedDims.width));
        const depth = Math.max(0.05, Math.min(6, Number(dimsObj.depth) || mergedDims.depth));
        const height = Math.max(0.02, Math.min(4, Number(dimsObj.height) || mergedDims.height));

        const primaryColor =
          typeof parsed.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.primaryColor.trim())
            ? parsed.primaryColor.trim()
            : fallbackColors.primary;
        const secondaryColor =
          typeof parsed.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.secondaryColor.trim())
            ? parsed.secondaryColor.trim()
            : fallbackColors.secondary;
        const category = typeof parsed.category === 'string' ? parsed.category : fallbackCategory;
        const material = typeof parsed.material === 'string' ? parsed.material : 'fabric';
        const mountType =
          parsed.mountType === 'wall' || parsed.mountType === 'ceiling' ? parsed.mountType : 'floor';

        const modelUrl = glbRes?.ok ? glbRes.modelUrl : undefined;
        const meshEngine = glbRes?.ok ? glbRes.engine : undefined;

        return {
          name:
            (typeof parsed.name === 'string' && parsed.name.trim()) ||
            input.manualName ||
            scraped?.title ||
            `Imported ${category.replace('_', ' ')}`,
          category,
          dimensions: {
            width: Number(width.toFixed(3)),
            depth: Number(depth.toFixed(3)),
            height: Number(height.toFixed(3)),
          },
          primaryColor,
          secondaryColor,
          material,
          mountType,
          modelUrl,
          meshEngine,
          meshSpaceId: glbRes?.ok ? glbRes.spaceId : undefined,
          meshDurationMs: glbRes?.ok ? glbRes.durationMs : undefined,
          productMeta: {
            url,
            brand: typeof parsed.brand === 'string' ? parsed.brand : scraped?.brand,
            retailer: typeof parsed.retailer === 'string' ? parsed.retailer : hostRetailer,
            price: typeof parsed.price === 'string' ? parsed.price : scraped?.price,
            imageUrl: imageUrls[0],
            images: imageUrls,
            description:
              typeof parsed.description === 'string' ? parsed.description : scraped?.description,
            visualSummary:
              typeof parsed.visualSummary === 'string' ? parsed.visualSummary : undefined,
            imagesAnalyzed: visionImages.length,
            modelUsed: aiRes.modelUsed,
            meshEngine,
            dimensionsSource: parsed.dimensionsSource === 'exact' ? 'exact' : 'estimated',
            category,
          },
          usedAI: Boolean(modelUrl),
          modelUsed: aiRes.modelUsed,
          imagesAnalyzed: visionImages.length,
          glbError: glbRes && !glbRes.ok ? glbRes.error : undefined,
          glbNeedsToken: glbRes && !glbRes.ok ? glbRes.needsToken : false,
          glbColorWarning: glbRes?.ok ? glbRes.colorWarning : undefined,
          glbHasColor: glbRes?.ok ? glbRes.hasColor : undefined,
        };
      } else {
        aiError = 'Metadata parse failed; using scraped product specs.';
      }
    } else {
      aiError = aiRes.error;
    }
  }

  const glbResFallback = await glbPromise;

  const cleanTitle =
    input.manualName?.trim() ||
    scraped?.title?.split('|')[0]?.split(' - ')[0]?.trim() ||
    blockedInfo.title?.split('|')[0]?.trim() ||
    (url ? url.split('/').filter(Boolean).pop()?.replace(/[-_]/g, ' ').slice(0, 48) : '') ||
    `Imported ${fallbackCategory.replace('_', ' ')}`;

  const hasExact = Boolean(
    (manualTextDims?.width && manualTextDims?.depth) || (scrapedDims?.width && scrapedDims?.depth)
  );

  const modelUrl = glbResFallback?.ok ? glbResFallback.modelUrl : undefined;
  const meshEngine = glbResFallback?.ok ? glbResFallback.engine : undefined;

  return {
    name: cleanTitle,
    category: fallbackCategory,
    dimensions: {
      width: Number(mergedDims.width.toFixed(3)),
      depth: Number(mergedDims.depth.toFixed(3)),
      height: Number(mergedDims.height.toFixed(3)),
    },
    primaryColor: fallbackColors.primary,
    secondaryColor: fallbackColors.secondary,
    material: 'fabric',
    mountType: fallbackCategory === 'wall_art' || fallbackCategory === 'mirror' ? 'wall' : 'floor',
    modelUrl,
    meshEngine,
    meshSpaceId: glbResFallback?.ok ? glbResFallback.spaceId : undefined,
    meshDurationMs: glbResFallback?.ok ? glbResFallback.durationMs : undefined,
    productMeta: {
      url,
      brand: scraped?.brand,
      retailer: hostRetailer,
      price: scraped?.price,
      imageUrl: imageUrls[0],
      images: imageUrls,
      description:
        input.manualDescription ||
        scraped?.description ||
        blockedInfo.snippet ||
        'Imported from product listing.',
      imagesAnalyzed: visionImages.length,
      meshEngine,
      dimensionsSource: hasExact ? 'exact' : 'estimated',
      category: fallbackCategory,
    },
    usedAI: Boolean(modelUrl),
    imagesAnalyzed: visionImages.length,
    aiError,
    glbError: glbResFallback && !glbResFallback.ok ? glbResFallback.error : undefined,
    glbNeedsToken: glbResFallback && !glbResFallback.ok ? glbResFallback.needsToken : false,
  };
}

// ============================================================
// AI COLOR PALETTE GENERATOR
// ============================================================

function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const DEFAULT_ROLES = ['Primary Wall', 'Furniture', 'Accent', 'Secondary / Trim', 'Floor / Ground'];

function buildHarmonicFallbackPalette(
  count: number,
  lockedColors: Array<{ index: number; hex: string }>,
  vibe?: string
): ColorPalette {
  const lockedMap = new Map(lockedColors.map((c) => [c.index, c.hex]));
  const randHue = Math.floor(Math.random() * 360);
  const anchorHex = lockedColors[0]?.hex || hslToHex(randHue, 24 + Math.random() * 26, 46 + Math.random() * 16);
  const [baseH, baseS] = hexToHsl(anchorHex);
  const h0 = baseH;

  const generatedSpecs: Array<{ hex: string; name: string; role: string }> = [
    { hex: hslToHex(h0, Math.min(16, baseS * 0.4 + 6), 88), name: 'Warm Plaster', role: 'Primary Wall' },
    { hex: hslToHex((h0 + 22) % 360, Math.max(18, Math.min(48, baseS + 8)), 42), name: 'Tailored Linen', role: 'Furniture' },
    { hex: hslToHex((h0 + 160) % 360, Math.max(28, Math.min(58, baseS + 14)), 44), name: 'Studio Accent', role: 'Accent' },
    { hex: hslToHex((h0 + 35) % 360, 14, 22), name: 'Architectural Trim', role: 'Secondary / Trim' },
    { hex: hslToHex((h0 + 14) % 360, 26, 60), name: 'Natural Timber', role: 'Floor / Ground' },
  ];

  const colors: ColorSwatch[] = [];
  for (let i = 0; i < count; i++) {
    const lockedHex = lockedMap.get(i);
    if (lockedHex) {
      colors.push({
        hex: lockedHex,
        name: 'Locked Swatch',
        role: DEFAULT_ROLES[i] || 'Accent',
        locked: true,
      });
    } else {
      const spec = generatedSpecs[i % generatedSpecs.length];
      colors.push({
        hex: spec.hex,
        name: spec.name,
        role: spec.role,
        locked: false,
      });
    }
  }

  return {
    id: `pal-${Date.now()}`,
    name: vibe ? `${vibe} Palette` : 'Curated Interior Harmony',
    style: vibe || 'Contemporary Warm',
    description:
      lockedColors.length > 0
        ? 'Harmonically balanced around your pinned swatches.'
        : 'Balanced architectural wall, upholstery, trim, and accent palette.',
    colors,
  };
}

export interface GeneratePaletteInput {
  count: number;
  lockedColors: Array<{ index: number; hex: string; name?: string; role?: string }>;
  style?: string;
  prompt?: string;
  roomContext?: {
    wallColor?: string;
    floorColor?: string;
    ceilingColor?: string;
  };
  apiKey?: string;
  preferredModel?: string;
}

export async function generateColorPalette(
  input: GeneratePaletteInput
): Promise<{ palette: ColorPalette; usedAI: boolean; modelUsed?: string; aiError?: string }> {
  const count = Math.max(3, Math.min(5, Math.round(input.count || 4)));
  const apiKey = resolveApiKey(input.apiKey);
  const vibe = (input.prompt || input.style || '').trim();
  let aiError: string | undefined;

  if (apiKey) {
    const lockedDesc =
      input.lockedColors.length > 0
        ? `LOCKED COLORS (KEEP THESE EXACT HEX CODES AT THEIR EXACT 0-BASED INDICES):
${input.lockedColors.map((c) => `- Index ${c.index}: ${c.hex}${c.role ? ` (${c.role})` : ''}`).join('\n')}
Complete the remaining ${count - input.lockedColors.length} slots to harmonize beautifully with these locked colors.`
        : `Generate a fresh, distinctive, cohesive ${count}-color interior room palette (seed: ${Math.floor(Math.random() * 9999)}).`;

    const promptText = `You are a world-class interior color designer.
Create a cohesive ${count}-color interior room palette.
User vibe / aesthetic direction: ${vibe || 'Surprise me with a tasteful designer interior aesthetic'}
${input.roomContext ? `Current room surfaces: wall=${input.roomContext.wallColor}, floor=${input.roomContext.floorColor}, ceiling=${input.roomContext.ceilingColor}` : ''}

${lockedDesc}

Return ONLY valid JSON:
{
  "name": "Evocative Palette Name",
  "style": "Short Style Tag",
  "description": "1 concise sentence explaining why these colors work together.",
  "colors": [
    { "hex": "#RRGGBB", "name": "Designer Paint Name", "role": "Primary Wall | Furniture | Accent | Secondary / Trim | Floor / Ground" }
  ]
}`;

    const aiRes = await callGeminiFast({
      apiKey,
      preferredModel: input.preferredModel,
      input: promptText,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            style: { type: 'string' },
            description: { type: 'string' },
            colors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  hex: { type: 'string' },
                  name: { type: 'string' },
                  role: { type: 'string' },
                },
                required: ['hex', 'name', 'role'],
              },
            },
          },
          required: ['name', 'style', 'description', 'colors'],
        },
      },
      timeoutMs: 18000,
    });

    if (aiRes.text) {
      const parsed = extractJsonObject(aiRes.text) as {
        name?: string;
        style?: string;
        description?: string;
        colors?: Array<{ hex: string; name: string; role: string }>;
      } | null;

      if (parsed && Array.isArray(parsed.colors) && parsed.colors.length >= count) {
        const lockedMap = new Map(input.lockedColors.map((c) => [c.index, c]));
        const swatches: ColorSwatch[] = parsed.colors.slice(0, count).map((c, idx) => {
          const locked = lockedMap.get(idx);
          const safeHex = /^#[0-9a-fA-F]{6}$/.test(c.hex?.trim() || '') ? c.hex.trim() : '#c8bfb2';
          return {
            hex: locked ? locked.hex : safeHex,
            name: c.name || `Swatch ${idx + 1}`,
            role: c.role || DEFAULT_ROLES[idx] || 'Accent',
            locked: Boolean(locked),
          };
        });

        return {
          palette: {
            id: `pal-${Date.now()}`,
            name: parsed.name || 'AI Interior Palette',
            style: parsed.style || vibe || 'Designer Interior',
            description: parsed.description || 'AI-composed interior color palette.',
            colors: swatches,
          },
          usedAI: true,
          modelUsed: aiRes.modelUsed,
        };
      }
      aiError = 'AI returned invalid palette JSON.';
    } else {
      aiError = aiRes.error;
    }
  }

  return {
    palette: buildHarmonicFallbackPalette(count, input.lockedColors, vibe),
    usedAI: false,
    aiError,
  };
}

// ============================================================
// REAL LIVE WEB PRODUCT SEARCH + AI PALETTE RANKING
// ============================================================

export interface SearchProductsInput {
  productType: string;
  style?: string;
  paletteColors?: Array<{ hex: string; name?: string; role?: string }>;
  budgetMin?: number;
  budgetMax?: number;
  material?: string;
  retailer?: string;
  sizeNote?: string;
  roomDimensions?: { width: number; depth: number; height: number };
  apiKey?: string;
  preferredModel?: string;
}

function parsePriceNumber(priceStr?: string): number | undefined {
  if (!priceStr) return undefined;
  const m = priceStr.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : undefined;
}

export async function searchRealProducts(
  input: SearchProductsInput
): Promise<{
  products: DiscoveredProduct[];
  usedAI: boolean;
  modelUsed?: string;
  note?: string;
  aiError?: string;
}> {
  const apiKey = resolveApiKey(input.apiKey);
  const productType = (input.productType || 'chair').trim();

  // Derive a clean searchable color word from the active palette (prefer Furniture/Accent swatch!)
  const targetSwatch =
    input.paletteColors?.find((c) => /furniture|accent/i.test(c.role || '')) ||
    input.paletteColors?.[1] ||
    input.paletteColors?.[0];
  const colorHint = targetSwatch ? hexToColorName(targetSwatch.hex) : undefined;

  // Step 1: REAL Live Web Product Search (direct product page URLs + real product photos + real prices/dims!)
  const liveCandidates = await searchLiveProductPages({
    productType,
    style: input.style,
    material: input.material,
    retailer: input.retailer,
    colorHint,
    budgetMax: input.budgetMax,
  });

  if (liveCandidates.length === 0) {
    return {
      products: [],
      usedAI: false,
      note: 'No live direct product listings matched those exact filters. Try broadening the material, retailer, or product wording.',
    };
  }

  // Convert raw scraped candidates into structured records
  const candidateRecords = liveCandidates.map((c, idx) => {
    const title = (c.scraped?.title || c.hit.title || productType)
      .split('|')[0]
      .replace(/\s+-\s+(IKEA|Wayfair|Target|West Elm|CB2|Amazon\.com).*$/i, '')
      .trim();
    const price = c.scraped?.price || c.hit.price || 'Check retailer';
    const priceNum = parsePriceNumber(price);
    const imageUrl = c.scraped?.images[0] || c.hit.imageUrl;
    const cat = guessCategoryFromText(`${title} ${productType}`);
    const fallbackDims = defaultDimsForCategory(cat);
    const dims = {
      width: Number((c.scraped?.extractedDimensions?.width || fallbackDims.width).toFixed(3)),
      depth: Number((c.scraped?.extractedDimensions?.depth || fallbackDims.depth).toFixed(3)),
      height: Number((c.scraped?.extractedDimensions?.height || fallbackDims.height).toFixed(3)),
    };
    const wIn = Math.round(dims.width * 39.37);
    const dIn = Math.round(dims.depth * 39.37);
    const hIn = Math.round(dims.height * 39.37);
    const cols = guessColorFromText(`${title} ${c.scraped?.description || ''} ${c.hit.snippet}`);

    return {
      idx,
      url: c.scraped?.finalUrl || c.hit.url,
      name: title,
      brand: c.scraped?.brand || c.hit.retailer,
      retailer: c.hit.retailer,
      price,
      priceNumeric: priceNum,
      imageUrl,
      category: cat,
      dimensions: dims,
      dimensionsText:
        c.hit.dimensionsText || `${wIn}" W × ${dIn}" D × ${hIn}" H`,
      primaryColor: cols.primary,
      secondaryColor: cols.secondary,
      material: input.material?.trim() || 'Mixed Materials',
      style: input.style?.trim() || 'Modern',
      description: c.scraped?.description || c.hit.snippet || `${title} from ${c.hit.retailer}.`,
    };
  });

  // Apply budget filter softly if prices are known
  const budgetFiltered = candidateRecords.filter((rec) => {
    if (!rec.priceNumeric) return true;
    if (input.budgetMin && rec.priceNumeric < input.budgetMin * 0.85) return false;
    if (input.budgetMax && rec.priceNumeric > input.budgetMax * 1.15) return false;
    return true;
  });
  const pool = budgetFiltered.length >= 2 ? budgetFiltered : candidateRecords;

  // Step 2: If Gemini API key is connected, use fast Free-Tier Gemini to rank & enrich these REAL products!
  let aiError: string | undefined;
  if (apiKey) {
    const paletteDesc =
      input.paletteColors && input.paletteColors.length > 0
        ? input.paletteColors.map((c) => `${c.hex} (${c.name || c.role || 'swatch'})`).join(', ')
        : 'Room neutral tones';

    const prompt = `You are an interior design shopping curator.
Below are REAL live furniture product listings fetched from the web.
Select and rank the best 5 products (or all if fewer) that fit the user's request, style, budget, and room color palette.
CRITICAL: You MUST preserve each product's EXACT "idx" and NEVER invent fake URLs.

USER CRITERIA:
- Looking for: ${productType}
- Style: ${input.style || 'Any'}
- Material: ${input.material || 'Any'}
- Budget: ${input.budgetMin ? `$${input.budgetMin}` : '$0'} to ${input.budgetMax ? `$${input.budgetMax}` : 'Any'}
- Size note: ${input.sizeNote || 'Any'}
- Active Room Palette: ${paletteDesc}

REAL CANDIDATES:
${pool
  .map(
    (p) =>
      `[${p.idx}] "${p.name}" | Retailer: ${p.retailer} | Price: ${p.price} | Dims: ${p.dimensionsText} | Desc: ${p.description.slice(0, 220)}`
  )
  .join('\n')}

Return ONLY valid JSON:
{
  "ranked": [
    {
      "idx": 0,
      "cleanName": "Clean concise product title",
      "category": "sofa | armchair | dining_chair | coffee_table | dining_table | desk | bed | bookshelf | sideboard | nightstand | dresser | floor_lamp | table_lamp | ottoman | bar_stool | plant | rug | other",
      "primaryColor": "#hex6 matching this actual product",
      "secondaryColor": "#hex6",
      "material": "Concise material label",
      "dimensions": { "width": 0.85, "depth": 0.82, "height": 0.78 },
      "dimensionsText": "33\\" W × 32\\" D × 31\\" H",
      "paletteMatchReason": "Specific 1-sentence reason why this exact product fits the user's room & palette"
    }
  ]
}`;

    const aiRes = await callGeminiFast({
      apiKey,
      preferredModel: input.preferredModel,
      input: prompt,
      timeoutMs: 18000,
    });

    if (aiRes.text) {
      const parsed = extractJsonObject(aiRes.text) as {
        ranked?: Array<Record<string, unknown>>;
      } | null;

      if (parsed && Array.isArray(parsed.ranked) && parsed.ranked.length > 0) {
        const byIdx = new Map(pool.map((p) => [p.idx, p]));
        const out: DiscoveredProduct[] = [];
        const used = new Set<number>();

        for (const r of parsed.ranked) {
          const idx = Number(r.idx);
          const orig = byIdx.get(idx);
          if (!orig || used.has(idx)) continue;
          used.add(idx);

          const dimsObj = (r.dimensions || {}) as Record<string, unknown>;
          const w = Math.max(0.15, Math.min(5, Number(dimsObj.width) || orig.dimensions.width));
          const d = Math.max(0.05, Math.min(5, Number(dimsObj.depth) || orig.dimensions.depth));
          const h = Math.max(0.02, Math.min(3.5, Number(dimsObj.height) || orig.dimensions.height));

          out.push({
            id: `live-${Date.now()}-${idx}`,
            name: typeof r.cleanName === 'string' && r.cleanName.trim() ? r.cleanName.trim() : orig.name,
            brand: orig.brand,
            retailer: orig.retailer,
            price: orig.price,
            priceNumeric: orig.priceNumeric,
            url: orig.url, // GUARANTEED real direct product URL!
            imageUrl: orig.imageUrl, // GUARANTEED real product photo!
            category: typeof r.category === 'string' ? r.category : orig.category,
            dimensions: {
              width: Number(w.toFixed(3)),
              depth: Number(d.toFixed(3)),
              height: Number(h.toFixed(3)),
            },
            dimensionsText:
              typeof r.dimensionsText === 'string' && r.dimensionsText.trim()
                ? r.dimensionsText
                : orig.dimensionsText,
            primaryColor:
              typeof r.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.primaryColor)
                ? r.primaryColor
                : orig.primaryColor,
            secondaryColor:
              typeof r.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.secondaryColor)
                ? r.secondaryColor
                : orig.secondaryColor,
            material: typeof r.material === 'string' ? r.material : orig.material,
            style: orig.style,
            paletteMatchReason:
              typeof r.paletteMatchReason === 'string' && r.paletteMatchReason.trim()
                ? r.paletteMatchReason
                : `Curated from ${orig.retailer} to match your room palette`,
            description: orig.description,
          });
        }

        if (out.length > 0) {
          return { products: out, usedAI: true, modelUsed: aiRes.modelUsed };
        }
      }
      aiError = 'AI ranking returned invalid format; showing live scraped products directly.';
    } else {
      aiError = aiRes.error;
    }
  }

  // Even without AI ranking, return the REAL scraped direct product URLs + REAL product photos!
  const directProducts: DiscoveredProduct[] = pool.slice(0, 6).map((orig) => ({
    id: `live-${Date.now()}-${orig.idx}`,
    name: orig.name,
    brand: orig.brand,
    retailer: orig.retailer,
    price: orig.price,
    priceNumeric: orig.priceNumeric,
    url: orig.url,
    imageUrl: orig.imageUrl,
    category: orig.category,
    dimensions: orig.dimensions,
    dimensionsText: orig.dimensionsText,
    primaryColor: orig.primaryColor,
    secondaryColor: orig.secondaryColor,
    material: orig.material,
    style: orig.style,
    paletteMatchReason: targetSwatch
      ? `Found live on ${orig.retailer} matching your ${targetSwatch.name || targetSwatch.hex} palette tone`
      : `Live listing found on ${orig.retailer}`,
    description: orig.description,
  }));

  return {
    products: directProducts,
    usedAI: false,
    aiError,
    note: !apiKey
      ? 'Showing real live product listings. Connect a Gemini key in Settings for AI palette matching & photo-to-3D sculpting.'
      : undefined,
  };
}
