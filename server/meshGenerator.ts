import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client, handle_file } from '@gradio/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = Boolean(process.env.VERCEL);
export const MODELS_DIR = IS_VERCEL ? '/tmp/forma3d_models' : path.resolve(__dirname, 'models');
try {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
} catch {
  // ignore in read-only edge envs
}

export type MeshEngineName =
  | 'hunyuan3d-3.1'
  | 'hunyuan3d-2.1'
  | 'hunyuan3d-2'
  | 'sam3d'
  | 'step1x-3d'
  | 'trellis2'
  | 'triposg'
  | 'custom_gradio';

export type MeshSpeedMode = 'turbo' | 'fast_shape' | 'balanced' | 'hd';

export interface MeshGenKeys {
  hfToken?: string;
  preferredSpace?: string;
  speedMode?: MeshSpeedMode;
}

export interface GeneratedGlbResult {
  ok: boolean;
  modelUrl?: string;
  remoteGlbUrl?: string;
  engine?: MeshEngineName;
  spaceId?: string;
  durationMs?: number;
  hasColor?: boolean;
  untexturedFallback?: boolean;
  colorWarning?: string;
  error?: string;
  needsToken?: boolean;
}

// Inspects the binary GLB JSON chunk to determine if the model actually contains textures or vertex colors
function detectGlbHasColor(buf: Buffer): boolean {
  try {
    if (buf.byteLength < 20) return true;
    const magic = buf.readUInt32LE(0);
    if (magic !== 0x46546c67) return true; // not glTF binary
    const chunkLen = buf.readUInt32LE(12);
    const chunkType = buf.readUInt32LE(16);
    if (chunkType !== 0x4e4f534a || 20 + chunkLen > buf.byteLength) return true;
    const jsonStr = buf.subarray(20, 20 + chunkLen).toString('utf8');
    return (
      jsonStr.includes('"baseColorTexture"') ||
      jsonStr.includes('"textures"') ||
      jsonStr.includes('"images"') ||
      jsonStr.includes('"COLOR_0"')
    );
  } catch {
    return true;
  }
}

function saveOrProxyGlb(buf: Buffer, remoteUrl: string, prefix: string): string {
  // On Vercel stateless serverless, return a streaming proxy URL so the browser caches it permanently in IndexedDB!
  if (IS_VERCEL) {
    return `/api/model-proxy?url=${encodeURIComponent(remoteUrl)}`;
  }
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 14);
  const fileName = `${prefix}_${hash}.glb`;
  const fullPath = path.join(MODELS_DIR, fileName);
  fs.writeFileSync(fullPath, buf);
  return `/api/models/${fileName}`;
}

async function downloadBinary(url: string, headers: Record<string, string> = {}): Promise<Buffer> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 45000);
  const res = await fetch(url, { signal: ctrl.signal, headers });
  clearTimeout(t);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

function extractGlbUrlFromGradioData(data: unknown[]): string | undefined {
  const urls: string[] = [];
  const walk = (node: unknown) => {
    if (!node) return;
    if (typeof node === 'string') {
      if (node.startsWith('http') && /\.(?:glb|gltf)(?:\?|$)/i.test(node)) {
        urls.push(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if (typeof obj.url === 'string' && obj.url.startsWith('http')) {
        if (/\.(?:glb|gltf)(?:\?|$)/i.test(obj.url) || String(obj.path || '').endsWith('.glb')) {
          urls.push(obj.url);
        }
      }
      if (obj.value) walk(obj.value);
    }
  };
  walk(data);
  const nonWhite = urls.filter((u) => !/white_mesh|untextured|shape_only|geometry_only/i.test(u));
  const textured = nonWhite.find((u) => /textured|paint|color|pbr/i.test(u));
  return textured || nonWhite[0] || urls[urls.length - 1];
}

function extractErrorMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null) {
    const o = err as Record<string, unknown>;
    if (typeof o.message === 'string') return o.message;
    if (typeof o.error === 'string') return o.error;
  }
  return String(err);
}

function isQuotaError(msg: string): boolean {
  const low = msg.toLowerCase();
  return (
    low.includes('zerogpu') ||
    low.includes('quota') ||
    low.includes('gpu duration') ||
    low.includes('exceeded') ||
    low.includes('authenticate with a hugging face')
  );
}

function getHunyuanSpeedParams(speedMode: MeshSpeedMode) {
  switch (speedMode) {
    case 'fast_shape':
      return { steps: 10, octree: 192, chunks: 16000, shapeOnly: true };
    case 'balanced':
      return { steps: 16, octree: 256, chunks: 12000, shapeOnly: false };
    case 'hd':
      return { steps: 26, octree: 320, chunks: 12000, shapeOnly: false };
    case 'turbo':
    default:
      // 2.5x-3x faster than 20 steps / 256 octree while keeping crisp shape & full PBR texture!
      return { steps: 10, octree: 192, chunks: 16000, shapeOnly: false };
  }
}

// =========================================================================
// 1. HUNYUAN3D (v3.1 / v2.1 / v2) VIA OFFICIAL @gradio/client
// =========================================================================
async function generateWithHunyuanSpace(
  spaceId: string,
  imageBuf: Buffer,
  mimeType: string,
  speedMode: MeshSpeedMode,
  hfToken?: string
): Promise<GeneratedGlbResult> {
  const t0 = Date.now();
  const low = spaceId.toLowerCase();
  const engine: MeshEngineName = low.includes('3.1')
    ? 'hunyuan3d-3.1'
    : low.includes('2.1')
      ? 'hunyuan3d-2.1'
      : low.includes('hunyuan')
        ? 'hunyuan3d-2'
        : 'custom_gradio';

  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  let client: Client | null = null;
  try {
    client = await Client.connect(
      spaceId,
      hfToken ? { token: hfToken as `hf_${string}` } : undefined
    );

    const blob = new Blob([new Uint8Array(imageBuf)], { type: mimeType });
    const fileInput = handle_file(blob);
    const api = await client.view_api();
    const named = api.named_endpoints || {};
    const cfg = getHunyuanSpeedParams(speedMode);

    const buildArgs = (epKey: string): unknown[] => {
      const params = named[epKey]?.parameters || [];
      if (params.length === 13) {
        return [
          null,
          fileInput,
          null,
          null,
          null,
          null,
          cfg.steps,
          5.0,
          1234,
          cfg.octree,
          true, // check_box_rembg
          cfg.chunks,
          true, // randomize_seed
        ];
      }
      return params.map((p) => {
        const name = String(p.parameter_name || p.label || '').toLowerCase();
        if (name === 'image' || name === 'input_image' || p.component === 'Image') {
          return fileInput;
        }
        if (name.includes('step')) return cfg.steps;
        if (name.includes('octree')) return cfg.octree;
        if (name.includes('chunk')) return cfg.chunks;
        return p.parameter_default ?? null;
      });
    };

    let resultData: unknown[] = [];
    let shapeOnlyFallback = false;
    let colorWarning: string | undefined;

    if (cfg.shapeOnly && named['/shape_generation']) {
      // Fast Shape-Only (~15-20s! Skips 60s texture baking; user can Paint Bucket it!)
      const res = await client.predict('/shape_generation', buildArgs('/shape_generation'));
      resultData = Array.isArray(res.data) ? res.data : [res.data];
      shapeOnlyFallback = true;
      colorWarning =
        'Shape Fast mode skips texture baking to finish faster — switch to Turbo or Balanced mode for full product colors.';
    } else if (named['/generation_all']) {
      try {
        const res = await client.predict('/generation_all', buildArgs('/generation_all'));
        resultData = Array.isArray(res.data) ? res.data : [res.data];
      } catch (genAllErr) {
        const m = extractErrorMsg(genAllErr);
        if (named['/shape_generation'] && !isQuotaError(m)) {
          const res2 = await client.predict('/shape_generation', buildArgs('/shape_generation'));
          resultData = Array.isArray(res2.data) ? res2.data : [res2.data];
          shapeOnlyFallback = true;
          colorWarning = `Texture generation on ${spaceId} failed (${m.slice(0, 90)}), so a white shape-only mesh was returned. Use Paint Bucket / Parts or try another Space.`;
        } else {
          throw genAllErr;
        }
      }
    } else if (named['/shape_generation']) {
      const res = await client.predict('/shape_generation', buildArgs('/shape_generation'));
      resultData = Array.isArray(res.data) ? res.data : [res.data];
      shapeOnlyFallback = true;
      colorWarning = `${spaceId} only exposes shape generation (no textures). Try TRELLIS.2 or TripoSG for textured color models.`;
    } else {
      const firstEp = Object.keys(named).find((k) => /gen|3d|mesh|run|predict/i.test(k));
      if (!firstEp) throw new Error(`No generation endpoint found on ${spaceId}`);
      const res = await client.predict(firstEp, buildArgs(firstEp));
      resultData = Array.isArray(res.data) ? res.data : [res.data];
    }

    const glbUrl = extractGlbUrlFromGradioData(resultData);
    if (!glbUrl) {
      throw new Error(`${spaceId} completed without returning a .GLB file.`);
    }

    let localUrl: string;
    let hasColor = !shapeOnlyFallback;
    if (IS_VERCEL) {
      localUrl = `/api/model-proxy?url=${encodeURIComponent(glbUrl)}`;
    } else {
      const glbBuf = await downloadBinary(glbUrl, authHeaders);
      hasColor = detectGlbHasColor(glbBuf);
      if (!hasColor && !colorWarning) {
        colorWarning = `${spaceId} returned a geometry-only mesh with no texture map. Try Turbo/Balanced mode, TRELLIS.2, or paint it in the 3D Editor.`;
      }
      localUrl = saveOrProxyGlb(glbBuf, glbUrl, engine.replace(/[^a-z0-9]/gi, '_'));
    }
    return {
      ok: true,
      modelUrl: localUrl,
      remoteGlbUrl: glbUrl,
      engine,
      spaceId,
      durationMs: Date.now() - t0,
      hasColor,
      untexturedFallback: shapeOnlyFallback || !hasColor,
      colorWarning,
    };
  } catch (err) {
    const msg = extractErrorMsg(err);
    return {
      ok: false,
      spaceId,
      error: `[${spaceId}] ${msg}`,
      needsToken: isQuotaError(msg),
    };
  } finally {
    try {
      client?.close();
    } catch {
      // ignore close errors
    }
  }
}

// =========================================================================
// 2. META SAM-3D VIA @gradio/client
// =========================================================================
async function generateWithSam3DSpace(
  spaceId: string,
  imageBuf: Buffer,
  mimeType: string,
  hfToken?: string
): Promise<GeneratedGlbResult> {
  const t0 = Date.now();
  const candidates =
    spaceId === 'meta-sam-3d' || spaceId === 'facebook/sam-3d-objects'
      ? ['facebook/sam-3d-objects', 'dev-bjoern/sam3d-objects-mcp', 'MCP-1st-Birthday/SAM3D']
      : [spaceId];

  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  let lastErr = 'Meta SAM-3D public Space is currently unavailable.';
  let anyQuota = false;

  for (const id of candidates) {
    let client: Client | null = null;
    try {
      client = await Client.connect(
        id,
        hfToken ? { token: hfToken as `hf_${string}` } : undefined
      );
      const blob = new Blob([new Uint8Array(imageBuf)], { type: mimeType });
      const fileInput = handle_file(blob);
      const api = await client.view_api();
      const named = api.named_endpoints || {};
      const ep =
        Object.keys(named).find((k) => /reconstruct|generate|sam|3d|predict|run/i.test(k)) ||
        Object.keys(named)[0];
      if (!ep) throw new Error(`No callable endpoints on ${id}`);

      const params = named[ep]?.parameters || [];
      const args = params.map((p, idx) => {
        const name = String(p.parameter_name || p.label || '').toLowerCase();
        if (idx === 0 || name.includes('image') || p.component === 'Image') return fileInput;
        return p.parameter_default ?? null;
      });

      const res = await client.predict(ep, args);
      const data = Array.isArray(res.data) ? res.data : [res.data];
      const glbUrl = extractGlbUrlFromGradioData(data);
      if (!glbUrl) throw new Error(`${id} did not return a .GLB mesh.`);

      const localUrl = IS_VERCEL
        ? `/api/model-proxy?url=${encodeURIComponent(glbUrl)}`
        : saveOrProxyGlb(await downloadBinary(glbUrl, authHeaders), glbUrl, 'sam3d');
      return {
        ok: true,
        modelUrl: localUrl,
        remoteGlbUrl: glbUrl,
        engine: 'sam3d',
        spaceId: id,
        durationMs: Date.now() - t0,
      };
    } catch (err) {
      const msg = extractErrorMsg(err);
      lastErr = `[${id}] ${msg}`;
      if (isQuotaError(msg)) anyQuota = true;
    } finally {
      try {
        client?.close();
      } catch {}
    }
  }

  return { ok: false, spaceId: candidates[0], error: lastErr, needsToken: anyQuota };
}

// =========================================================================
// 3. VAST-AI/TripoSG (Fast Textured Image-to-3D GLB via @gradio/client)
// =========================================================================
async function generateWithTripoSG(
  imageBuf: Buffer,
  mimeType: string,
  speedMode: MeshSpeedMode,
  hfToken?: string
): Promise<GeneratedGlbResult> {
  const t0 = Date.now();
  const spaceId = 'VAST-AI/TripoSG';
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  let client: Client | null = null;
  try {
    client = await Client.connect(
      spaceId,
      hfToken ? { token: hfToken as `hf_${string}` } : undefined
    );
    const blob = new Blob([new Uint8Array(imageBuf)], { type: mimeType });
    const fileInput = handle_file(blob);

    await client.predict('/start_session', []).catch(() => {});
    const segRes = await client.predict('/run_segmentation', [fileInput]);
    const segImg = (Array.isArray(segRes.data) ? segRes.data[0] : segRes.data) || fileInput;

    const steps = speedMode === 'hd' ? 40 : speedMode === 'balanced' ? 28 : 18;
    const faces = speedMode === 'hd' ? 80000 : speedMode === 'balanced' ? 50000 : 30000;
    const meshRes = await client.predict('/image_to_3d', [segImg, 42, steps, 7, true, faces]);
    const meshData = Array.isArray(meshRes.data) ? meshRes.data : [meshRes.data];

    let finalData = meshData;
    let colorWarning: string | undefined;
    let untexturedFallback = false;
    if (speedMode !== 'fast_shape') {
      try {
        const texRes = await client.predict('/run_texture', [segImg, meshData[0], 42]);
        const texData = Array.isArray(texRes.data) ? texRes.data : [texRes.data];
        if (extractGlbUrlFromGradioData(texData)) {
          finalData = texData;
        } else {
          untexturedFallback = true;
          colorWarning = 'TripoSG texture pass returned no textured GLB; using shape-only mesh.';
        }
      } catch (texErr) {
        untexturedFallback = true;
        colorWarning = `TripoSG texture baking failed (${extractErrorMsg(texErr).slice(0, 80)}); returned untextured mesh.`;
      }
    } else {
      untexturedFallback = true;
      colorWarning = 'Shape Fast mode skips texture baking — use Turbo or Balanced mode for full colors.';
    }

    const glbUrl = extractGlbUrlFromGradioData(finalData);
    if (!glbUrl) throw new Error('TripoSG did not return a .GLB URL.');

    let localUrl: string;
    let hasColor = !untexturedFallback;
    if (IS_VERCEL) {
      localUrl = `/api/model-proxy?url=${encodeURIComponent(glbUrl)}`;
    } else {
      const glbBuf = await downloadBinary(glbUrl, authHeaders);
      hasColor = detectGlbHasColor(glbBuf);
      localUrl = saveOrProxyGlb(glbBuf, glbUrl, 'triposg');
    }
    return {
      ok: true,
      modelUrl: localUrl,
      remoteGlbUrl: glbUrl,
      engine: 'triposg',
      spaceId,
      durationMs: Date.now() - t0,
      hasColor,
      untexturedFallback: untexturedFallback || !hasColor,
      colorWarning,
    };
  } catch (err) {
    const msg = extractErrorMsg(err);
    return { ok: false, spaceId, error: `[${spaceId}] ${msg}`, needsToken: isQuotaError(msg) };
  } finally {
    try {
      client?.close();
    } catch {}
  }
}

// =========================================================================
// 4. STEP1X-3D & MICROSOFT TRELLIS.2 VIA @gradio/client
// =========================================================================
async function generateWithStep1XSpace(
  spaceId: string,
  imageBuf: Buffer,
  mimeType: string,
  hfToken?: string
): Promise<GeneratedGlbResult> {
  const t0 = Date.now();
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};
  let client: Client | null = null;
  try {
    client = await Client.connect(
      spaceId,
      hfToken ? { token: hfToken as `hf_${string}` } : undefined
    );
    const blob = new Blob([new Uint8Array(imageBuf)], { type: mimeType });
    const fileInput = handle_file(blob);
    const api = await client.view_api();
    const named = api.named_endpoints || {};
    const ep =
      Object.keys(named).find((k) => /generate|3d|run|predict/i.test(k)) ||
      Object.keys(named)[0];
    if (!ep) throw new Error(`Space ${spaceId} is currently paused or has no endpoints.`);

    const res = await client.predict(ep, [fileInput]);
    const data = Array.isArray(res.data) ? res.data : [res.data];
    const glbUrl = extractGlbUrlFromGradioData(data);
    if (!glbUrl) throw new Error(`${spaceId} did not return a .GLB file.`);

    const localUrl = IS_VERCEL
      ? `/api/model-proxy?url=${encodeURIComponent(glbUrl)}`
      : saveOrProxyGlb(await downloadBinary(glbUrl, authHeaders), glbUrl, 'step1x3d');
    return {
      ok: true,
      modelUrl: localUrl,
      remoteGlbUrl: glbUrl,
      engine: 'step1x-3d',
      spaceId,
      durationMs: Date.now() - t0,
    };
  } catch (err) {
    const msg = extractErrorMsg(err);
    return { ok: false, spaceId, error: `[${spaceId}] ${msg}`, needsToken: isQuotaError(msg) };
  } finally {
    try {
      client?.close();
    } catch {}
  }
}

async function generateWithTrellis2(
  imageBuf: Buffer,
  mimeType: string,
  speedMode: MeshSpeedMode,
  hfToken?: string
): Promise<GeneratedGlbResult> {
  const t0 = Date.now();
  const spaceId = 'microsoft/TRELLIS.2';
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  let client: Client | null = null;
  try {
    client = await Client.connect(
      spaceId,
      hfToken ? { token: hfToken as `hf_${string}` } : undefined
    );
    const blob = new Blob([new Uint8Array(imageBuf)], { type: mimeType });
    const fileInput = handle_file(blob);

    await client.predict('/start_session', []).catch(() => {});
    const pre = await client.predict('/preprocess_image', [fileInput]);
    const preData = Array.isArray(pre.data) ? pre.data : [pre.data];

    const steps = speedMode === 'hd' ? 14 : speedMode === 'balanced' ? 11 : 8;
    const out = await client.predict('/generate_glb', [
      preData[0],
      42,
      '512',
      7.5, 0.7, steps, 5,
      7.5, 0.5, steps, 3,
      1.0, 0.0, steps, 3,
      100000,
      1024,
    ]);

    const outData = Array.isArray(out.data) ? out.data : [out.data];
    const glbUrl = extractGlbUrlFromGradioData(outData);
    if (!glbUrl) throw new Error('TRELLIS.2 did not return a .GLB file.');

    const localUrl = IS_VERCEL
      ? `/api/model-proxy?url=${encodeURIComponent(glbUrl)}`
      : saveOrProxyGlb(await downloadBinary(glbUrl, authHeaders), glbUrl, 'trellis2');
    return {
      ok: true,
      modelUrl: localUrl,
      remoteGlbUrl: glbUrl,
      engine: 'trellis2',
      spaceId,
      durationMs: Date.now() - t0,
    };
  } catch (err) {
    const msg = extractErrorMsg(err);
    return { ok: false, spaceId, error: `[${spaceId}] ${msg}`, needsToken: isQuotaError(msg) };
  } finally {
    try {
      client?.close();
    } catch {}
  }
}

// =========================================================================
// MAIN ORCHESTRATOR: Direct .GLB Generation via Selected Gradio Space
// =========================================================================
export async function generateReal3DMesh(
  imageBase64: string,
  mimeType: string,
  keys: MeshGenKeys
): Promise<GeneratedGlbResult> {
  const imageBuf = Buffer.from(imageBase64, 'base64');
  const hfToken = (keys.hfToken || process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || '').trim();
  const selected = (keys.preferredSpace || 'tencent/Hunyuan3D-2.1').trim();
  const speedMode: MeshSpeedMode = keys.speedMode || 'turbo';

  const primarySpaces: string[] =
    selected === 'tencent/Hunyuan3D-3.1'
      ? ['tencent/Hunyuan3D-3.1', 'tencent/Hunyuan3D-2.1']
      : selected === 'meta-sam-3d' || selected === 'facebook/sam-3d-objects'
        ? ['facebook/sam-3d-objects', 'tencent/Hunyuan3D-2.1']
        : [selected];

  const fallbacks = ['tencent/Hunyuan3D-2.1', 'VAST-AI/TripoSG', 'tencent/Hunyuan3D-2', 'microsoft/TRELLIS.2'];
  const spaceChain = Array.from(new Set([...primarySpaces, ...fallbacks]));

  let lastErr = '';
  let anyQuota = false;

  for (const spaceId of spaceChain) {
    const low = spaceId.toLowerCase();
    let res: GeneratedGlbResult;

    if (low.includes('sam-3d') || low.includes('sam3d')) {
      res = await generateWithSam3DSpace(spaceId, imageBuf, mimeType, hfToken || undefined);
    } else if (low.includes('triposg')) {
      res = await generateWithTripoSG(imageBuf, mimeType, speedMode, hfToken || undefined);
    } else if (low.includes('trellis')) {
      res = await generateWithTrellis2(imageBuf, mimeType, speedMode, hfToken || undefined);
    } else if (low.includes('step1x')) {
      res = await generateWithStep1XSpace(spaceId, imageBuf, mimeType, hfToken || undefined);
    } else {
      res = await generateWithHunyuanSpace(spaceId, imageBuf, mimeType, speedMode, hfToken || undefined);
    }

    if (res.ok) return res;
    console.warn(`Gradio 3D Space failed (${spaceId}):`, res.error);
    lastErr = res.error || lastErr;
    if (res.needsToken) anyQuota = true;

    if (res.needsToken && !hfToken) {
      break;
    }
  }

  return {
    ok: false,
    error: lastErr || 'Selected 3D Gradio Space failed.',
    needsToken: anyQuota,
  };
}
