import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  analyzeProductLink,
  generateColorPalette,
  searchRealProducts,
  testGeminiApiKey,
} from './geminiService.js';
import { buildCategoryBlueprint } from './blueprintTemplates.js';
import { generateReal3DMesh, MODELS_DIR } from './meshGenerator.js';
import { fetchImageAsBase64 } from './scraper.js';
import {
  deleteUserProject,
  getAuthStorageMode,
  getUserHouses,
  getUserProjects,
  loginUser,
  registerUser,
  saveUserHouses,
  saveUserProjects,
  verifyLiveUserToken,
} from './authStore.js';
import type { House, Project } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_VERCEL = Boolean(process.env.VERCEL);

export const app = express();

app.use(cors());
app.use(express.json({ limit: '40mb' }));

if (!IS_VERCEL) {
  app.use('/api/models', express.static(MODELS_DIR, { maxAge: '7d' }));
}

function getHeaderString(req: express.Request, name: string): string | undefined {
  const val = req.headers[name];
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function parseCookieValue(req: express.Request, name: string): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

function setSessionCookie(res: express.Response, token: string) {
  const secure = IS_VERCEL ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `forma3d_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
  );
}

function clearSessionCookie(res: express.Response) {
  const secure = IS_VERCEL ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `forma3d_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  );
}

async function getSessionUser(req: express.Request) {
  const auth = getHeaderString(req, 'authorization');
  const bearer = auth && auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : undefined;
  const cookieToken = parseCookieValue(req, 'forma3d_session');
  return await verifyLiveUserToken(bearer || cookieToken);
}

// =========================================================================
// ACCOUNT AUTH & CLOUD / LOCAL PROJECT SYNC
// =========================================================================
app.get('/api/auth/status', (_req, res) => {
  const storageMode = getAuthStorageMode();
  res.json({ ok: true, storageMode, persistent: storageMode !== 'ephemeral' });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const result = await registerUser({
      name: String(req.body?.name || ''),
      email: String(req.body?.email || ''),
      password: String(req.body?.password || ''),
    });
    if (!result.ok) {
      res.status(result.status || 400).json(result);
      return;
    }
    setSessionCookie(res, result.token);
    res.json({ ...result, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in /api/auth/register:', err);
    res.status(500).json({ ok: false, error: 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const result = await loginUser({
      email: String(req.body?.email || ''),
      password: String(req.body?.password || ''),
    });
    if (!result.ok) {
      res.status(401).json(result);
      return;
    }
    setSessionCookie(res, result.token);
    res.json({ ...result, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in /api/auth/login:', err);
    res.status(500).json({ ok: false, error: 'Login failed.' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Not signed in.' });
    return;
  }
  res.json({ ok: true, user, storageMode: getAuthStorageMode() });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/projects', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  try {
    const projects = await getUserProjects(user.id);
    res.json({ ok: true, projects, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in GET /api/projects:', err);
    res.status(500).json({ ok: false, error: 'Failed to load account projects.' });
  }
});

app.put('/api/projects', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  try {
    const incoming = req.body?.projects;
    if (!Array.isArray(incoming)) {
      res.status(400).json({ ok: false, error: 'Expected projects array.' });
      return;
    }
    await saveUserProjects(user.id, incoming as Project[]);
    res.json({ ok: true, count: incoming.length, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in PUT /api/projects:', err);
    res.status(500).json({ ok: false, error: 'Failed to save account projects.' });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  try {
    const projects = await deleteUserProject(user.id, req.params.id);
    res.json({ ok: true, projects });
  } catch (err) {
    console.error('Error in DELETE /api/projects/:id:', err);
    res.status(500).json({ ok: false, error: 'Failed to delete project.' });
  }
});

app.get('/api/houses', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  try {
    const houses = await getUserHouses(user.id);
    res.json({ ok: true, houses, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in GET /api/houses:', err);
    res.status(500).json({ ok: false, error: 'Failed to load account houses.' });
  }
});

app.put('/api/houses', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  try {
    const incoming = req.body?.houses;
    if (!Array.isArray(incoming)) {
      res.status(400).json({ ok: false, error: 'Expected houses array.' });
      return;
    }
    await saveUserHouses(user.id, incoming as House[]);
    res.json({ ok: true, count: incoming.length, storageMode: getAuthStorageMode() });
  } catch (err) {
    console.error('Error in PUT /api/houses:', err);
    res.status(500).json({ ok: false, error: 'Failed to save account houses.' });
  }
});

app.get('/api/health', (_req, res) => {
  const hasServerKey = Boolean(
    (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()
  );
  res.json({ ok: true, hasServerKey, runtime: IS_VERCEL ? 'vercel' : 'local' });
});

app.post('/api/test-key', async (req, res) => {
  try {
    const apiKey = getHeaderString(req, 'x-gemini-api-key') || req.body?.apiKey;
    const preferredModel = getHeaderString(req, 'x-gemini-model') || req.body?.preferredModel;
    const result = await testGeminiApiKey(apiKey, preferredModel);
    res.json(result);
  } catch (err) {
    console.error('Error in /api/test-key:', err);
    res.status(500).json({ ok: false, error: 'Failed to test API key.' });
  }
});

// Safe image proxy so retailer product photos always display cleanly without hotlink/CORS issues
app.get('/api/image-proxy', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
    res.status(400).end();
    return;
  }
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.startsWith('192.168.') ||
      parsed.hostname.startsWith('10.')
    ) {
      res.status(403).end();
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const upstream = await fetch(rawUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: parsed.origin + '/',
      },
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(404).end();
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.toLowerCase().startsWith('image/')) {
      res.status(415).end();
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.byteLength > 8_000_000) {
      res.status(413).end();
      return;
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

// Safe binary .GLB proxy (used on Vercel serverless to stream Gradio .GLB directly into browser IndexedDB)
app.get('/api/model-proxy', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || !rawUrl.startsWith('https://')) {
    res.status(400).end();
    return;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.endsWith('.hf.space') && !parsed.hostname.endsWith('.huggingface.co')) {
      res.status(403).end();
      return;
    }
    const hfToken = getHeaderString(req, 'x-hf-token') || process.env.HF_TOKEN;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 45000);
    const upstream = await fetch(rawUrl, {
      signal: ctrl.signal,
      headers: hfToken ? { Authorization: `Bearer ${hfToken}` } : undefined,
    });
    clearTimeout(t);
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

app.post('/api/analyze-product', async (req, res) => {
  try {
    const apiKey = getHeaderString(req, 'x-gemini-api-key') || req.body?.apiKey;
    const preferredModel = getHeaderString(req, 'x-gemini-model') || req.body?.preferredModel;
    const meshKeys = {
      hfToken: getHeaderString(req, 'x-hf-token') || req.body?.hfToken,
      preferredSpace: getHeaderString(req, 'x-hf-space') || req.body?.preferredSpace,
      speedMode: (getHeaderString(req, 'x-mesh-speed') || req.body?.speedMode || 'turbo') as
        | 'turbo'
        | 'fast_shape'
        | 'balanced'
        | 'hd',
    };
    const result = await analyzeProductLink({
      url: req.body?.url,
      imageUrl: req.body?.imageUrl,
      manualName: req.body?.manualName,
      manualDescription: req.body?.manualDescription,
      manualImageBase64: req.body?.manualImageBase64,
      manualImageMime: req.body?.manualImageMime,
      apiKey,
      preferredModel,
      meshKeys,
      generateGlb: req.body?.generateGlb !== false,
    });
    res.json(result);
  } catch (err) {
    console.error('Error in /api/analyze-product:', err);
    res.status(500).json({ error: 'Failed to analyze product link.' });
  }
});

app.post('/api/generate-glb', async (req, res) => {
  try {
    const meshKeys = {
      hfToken: getHeaderString(req, 'x-hf-token') || req.body?.hfToken,
      preferredSpace: getHeaderString(req, 'x-hf-space') || req.body?.preferredSpace,
      speedMode: (getHeaderString(req, 'x-mesh-speed') || req.body?.speedMode || 'turbo') as
        | 'turbo'
        | 'fast_shape'
        | 'balanced'
        | 'hd',
    };

    let base64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
    let mimeType = typeof req.body?.imageMime === 'string' ? req.body.imageMime : 'image/jpeg';

    if (!base64 && typeof req.body?.imageUrl === 'string' && req.body.imageUrl.startsWith('http')) {
      const fetched = await fetchImageAsBase64(req.body.imageUrl, 8000);
      if (fetched) {
        base64 = fetched.data;
        mimeType = fetched.mimeType;
      }
    }

    if (!base64) {
      res.status(400).json({ ok: false, error: 'No product photo available to reconstruct into 3D.' });
      return;
    }

    const result = await generateReal3DMesh(base64, mimeType, meshKeys);
    res.json(result);
  } catch (err) {
    console.error('Error in /api/generate-glb:', err);
    res.status(500).json({ ok: false, error: '3D mesh generation failed.' });
  }
});

// Store uploaded/edited .glb on local disk (on Vercel, client stores directly in IndexedDB!)
app.post('/api/upload-glb', (req, res) => {
  try {
    if (IS_VERCEL) {
      res.json({ ok: true, useBrowserStorage: true });
      return;
    }
    const base64 = typeof req.body?.glbBase64 === 'string' ? req.body.glbBase64 : '';
    if (!base64) {
      res.status(400).json({ ok: false, error: 'Missing GLB data.' });
      return;
    }
    const buf = Buffer.from(base64, 'base64');
    if (buf.byteLength < 100 || buf.byteLength > 35_000_000) {
      res.status(400).json({ ok: false, error: 'Invalid GLB file size.' });
      return;
    }
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 14);
    const fileName = `upload_${hash}.glb`;
    fs.writeFileSync(path.join(MODELS_DIR, fileName), buf);
    res.json({ ok: true, modelUrl: `/api/models/${fileName}` });
  } catch (err) {
    console.error('Error in /api/upload-glb:', err);
    res.status(500).json({ ok: false, error: 'Failed to store uploaded GLB.' });
  }
});

app.post('/api/generate-palette', async (req, res) => {
  try {
    const apiKey = getHeaderString(req, 'x-gemini-api-key') || req.body?.apiKey;
    const preferredModel = getHeaderString(req, 'x-gemini-model') || req.body?.preferredModel;
    const result = await generateColorPalette({
      count: req.body?.count ?? 4,
      lockedColors: Array.isArray(req.body?.lockedColors) ? req.body.lockedColors : [],
      style: req.body?.style,
      prompt: req.body?.prompt,
      roomContext: req.body?.roomContext,
      apiKey,
      preferredModel,
    });
    res.json(result);
  } catch (err) {
    console.error('Error in /api/generate-palette:', err);
    res.status(500).json({ error: 'Failed to generate color palette.' });
  }
});

app.post('/api/search-products', async (req, res) => {
  try {
    const apiKey = getHeaderString(req, 'x-gemini-api-key') || req.body?.apiKey;
    const preferredModel = getHeaderString(req, 'x-gemini-model') || req.body?.preferredModel;
    const result = await searchRealProducts({
      productType: req.body?.productType || 'chair',
      style: req.body?.style,
      paletteColors: req.body?.paletteColors,
      budgetMin: req.body?.budgetMin,
      budgetMax: req.body?.budgetMax,
      material: req.body?.material,
      retailer: req.body?.retailer,
      sizeNote: req.body?.sizeNote,
      roomDimensions: req.body?.roomDimensions,
      apiKey,
      preferredModel,
    });
    res.json(result);
  } catch (err) {
    console.error('Error in /api/search-products:', err);
    res.status(500).json({ error: 'Failed to search products.' });
  }
});

app.post('/api/quick-blueprint', (req, res) => {
  try {
    const { category, width, depth, height, primaryColor, secondaryColor, material } = req.body || {};
    const blueprint = buildCategoryBlueprint({
      category: category || 'furniture',
      width: Number(width) || 1,
      depth: Number(depth) || 0.7,
      height: Number(height) || 0.8,
      primaryColor: primaryColor || '#b5a898',
      secondaryColor: secondaryColor || '#4d3b2e',
      material: material || 'fabric',
    });
    res.json({ blueprint });
  } catch (err) {
    console.error('Error in /api/quick-blueprint:', err);
    res.status(500).json({ error: 'Failed to generate blueprint.' });
  }
});

// Serve built frontend when running locally (Vercel serves dist/ statically via CDN)
if (!IS_VERCEL) {
  const distDir = path.resolve(__dirname, '../dist');
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'), (err) => {
      if (err) next();
    });
  });
}
