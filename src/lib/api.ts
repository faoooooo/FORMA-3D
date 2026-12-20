import type {
  ColorPalette,
  DiscoveredProduct,
  ProceduralBlueprint,
  ProductMetadata,
} from '../../shared/types';
import { loadMeshKeys, loadPreferredModel, loadUserApiKey, type MeshSpeedMode } from './storage';

function buildHeaders(overrideKey?: string, overrideModel?: string): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const userKey = overrideKey !== undefined ? overrideKey : loadUserApiKey();
  const model = overrideModel !== undefined ? overrideModel : loadPreferredModel();
  const meshKeys = loadMeshKeys();
  if (userKey) {
    headers['x-gemini-api-key'] = userKey;
  }
  if (model && model !== 'auto') {
    headers['x-gemini-model'] = model;
  }
  if (meshKeys.hfToken) headers['x-hf-token'] = meshKeys.hfToken;
  if (meshKeys.preferredSpace) headers['x-hf-space'] = meshKeys.preferredSpace;
  if (meshKeys.speedMode) headers['x-mesh-speed'] = meshKeys.speedMode;
  return headers;
}

export function proxyImageUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || !rawUrl.trim()) return undefined;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('data:') || trimmed.startsWith('/api/image-proxy')) {
    return trimmed;
  }
  return `/api/image-proxy?url=${encodeURIComponent(trimmed)}`;
}

export async function checkApiHealth(): Promise<{ ok: boolean; hasServerKey: boolean }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, hasServerKey: false };
    return await res.json();
  } catch {
    return { ok: false, hasServerKey: false };
  }
}

export async function apiTestKey(
  apiKey?: string,
  preferredModel?: string
): Promise<{ ok: boolean; modelUsed?: string; latencyMs?: number; error?: string }> {
  const res = await fetch('/api/test-key', {
    method: 'POST',
    headers: buildHeaders(apiKey, preferredModel),
    body: JSON.stringify({ apiKey, preferredModel }),
  });
  return await res.json();
}

export interface AnalyzeProductResponse {
  name: string;
  category: string;
  dimensions: { width: number; depth: number; height: number };
  primaryColor: string;
  secondaryColor: string;
  material: string;
  mountType: 'floor' | 'wall' | 'ceiling';
  modelUrl?: string;
  meshEngine?:
    | 'hunyuan3d-3.1'
    | 'hunyuan3d-2.1'
    | 'hunyuan3d-2'
    | 'sam3d'
    | 'step1x-3d'
    | 'trellis2'
    | 'triposg'
    | 'custom_gradio';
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
  glbColorWarning?: string;
  glbHasColor?: boolean;
}

export async function apiAnalyzeProduct(payload: {
  url?: string;
  imageUrl?: string;
  manualName?: string;
  manualDescription?: string;
  manualImageBase64?: string;
  manualImageMime?: string;
  preferredSpace?: string;
  speedMode?: MeshSpeedMode;
}): Promise<AnalyzeProductResponse> {
  const res = await fetch('/api/analyze-product', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || 'Product analysis failed');
  }
  return await res.json();
}

export async function apiGenerateGlb(payload: {
  imageUrl?: string;
  imageBase64?: string;
  imageMime?: string;
  preferredSpace?: string;
  speedMode?: MeshSpeedMode;
}): Promise<{
  ok: boolean;
  modelUrl?: string;
  engine?:
    | 'hunyuan3d-3.1'
    | 'hunyuan3d-2.1'
    | 'hunyuan3d-2'
    | 'sam3d'
    | 'step1x-3d'
    | 'trellis2'
    | 'triposg'
    | 'custom_gradio';
  spaceId?: string;
  durationMs?: number;
  hasColor?: boolean;
  untexturedFallback?: boolean;
  colorWarning?: string;
  error?: string;
  needsToken?: boolean;
}> {
  const res = await fetch('/api/generate-glb', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return await res.json();
}

export async function apiUploadGlb(glbBase64: string): Promise<{
  ok: boolean;
  modelUrl?: string;
  useBrowserStorage?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/upload-glb', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ glbBase64 }),
  });
  return await res.json();
}

export async function apiGeneratePalette(payload: {
  count: number;
  lockedColors: Array<{ index: number; hex: string; name?: string; role?: string }>;
  style?: string;
  prompt?: string;
  roomContext?: {
    wallColor?: string;
    floorColor?: string;
    ceilingColor?: string;
  };
}): Promise<{
  palette: ColorPalette;
  usedAI: boolean;
  modelUsed?: string;
  aiError?: string;
}> {
  const res = await fetch('/api/generate-palette', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error('Failed to generate color palette');
  }
  return await res.json();
}

export async function apiSearchProducts(payload: {
  productType: string;
  style?: string;
  paletteColors?: Array<{ hex: string; name?: string; role?: string }>;
  budgetMin?: number;
  budgetMax?: number;
  material?: string;
  retailer?: string;
  sizeNote?: string;
  roomDimensions?: { width: number; depth: number; height: number };
}): Promise<{
  products: DiscoveredProduct[];
  usedAI: boolean;
  modelUsed?: string;
  note?: string;
  aiError?: string;
}> {
  const res = await fetch('/api/search-products', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error('Product search failed');
  }
  return await res.json();
}

export async function apiQuickBlueprint(payload: {
  category: string;
  width: number;
  depth: number;
  height: number;
  primaryColor: string;
  secondaryColor?: string;
  material?: string;
}): Promise<{ blueprint: ProceduralBlueprint }> {
  const res = await fetch('/api/quick-blueprint', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error('Blueprint generation failed');
  }
  return await res.json();
}
