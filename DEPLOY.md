# FORMA 3D — PC Desktop App & Vercel Deployment Guide

## 1. Open as a Standalone PC Desktop App (Windows)

### Option A — Double-Click Launcher (Zero Terminal Window)
Double-click **`Launch FORMA 3D.vbs`** in the project folder.
- Automatically builds the app if needed, starts the local backend silently on `http://localhost:3001`, and opens **FORMA 3D** in a clean standalone desktop app window (no browser tabs or address bar).

### Option B — Add a Windows Desktop Shortcut
Run this once in PowerShell from the project folder:
```powershell
npm run shortcut
```
This places a **FORMA 3D** shortcut icon right on your Windows Desktop.

### Option C — Launch from Terminal
```powershell
npm run app
```

### Option D — Install as a Native PWA (Works on PC, Mac, Tablet & Phone)
Open FORMA 3D in Edge, Chrome, or Safari (either locally or on your deployed Vercel URL) and click **"Install App"** in the top bar (or your browser's Install icon) to pin it to your Start Menu, Taskbar, Dock, or Home Screen.

---

## 2. Deploy as a Vercel Website

FORMA 3D is pre-configured for Vercel with `vercel.json`, `api/index.ts`, `/api/model-proxy`, and automatic browser IndexedDB storage for `.GLB` meshes so generated & edited 3D models persist across reloads on stateless serverless hosting.

### Option A — One-Command CLI Deploy
1. Install / run Vercel CLI in this project folder:
   ```powershell
   npx vercel
   ```
2. Follow the prompts (accept defaults — Framework: Vite, Build Command: `npm run build`, Output Directory: `dist`).
3. Deploy to production:
   ```powershell
   npx vercel --prod
   ```

### Option B — Deploy via GitHub + Vercel Dashboard
1. Push this project folder to a GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import your repository.
3. Click **Deploy** (Vercel automatically detects `vercel.json` and `api/index.ts`).

### Optional Environment Variables (Vercel Dashboard → Project Settings → Environment Variables)
- `GEMINI_API_KEY`: Optional server-wide Gemini API key. If omitted, visitors can enter their own Gemini API key directly in the in-app **Settings** modal.
- `HF_TOKEN`: Optional Hugging Face token to increase ZeroGPU quota on public 3D Spaces.
- **Cloud Accounts & Project Sync on Vercel** (optional — local PC mode stores accounts automatically on disk in `server/data/`):
  - Connect **Upstash Redis** (or **Vercel KV**) from Vercel's Storage tab — it automatically adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
  - Set `FORMA_AUTH_SECRET` to any long random string for signing login session tokens.

> **Note on Vercel Serverless Timeout:** `vercel.json` sets `maxDuration: 60` seconds for `/api/*`. When using the Vercel site, **Shape Fast (~15s)** or **Turbo (~35s)** mode works best within Vercel's serverless execution window.
