// Browser-side IndexedDB binary storage for .GLB meshes so models persist
// seamlessly on BOTH local PC AND stateless Vercel deployments!

const DB_NAME = 'forma3d_glb_store_v1';
const STORE_NAME = 'models';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveGlbToBrowser(id: string, buffer: ArrayBuffer): Promise<string> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(buffer, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return `idb://${id}`;
}

export async function loadGlbFromBrowser(id: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDb();
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

// Resolves any modelUrl (/api/models/..., /api/model-proxy?..., or idb://...) into a loadable URL for GLTFLoader!
const blobUrlCache = new Map<string, string>();

export async function resolveModelLoadUrl(modelUrl: string): Promise<string> {
  if (!modelUrl.startsWith('idb://')) {
    return modelUrl;
  }
  const existing = blobUrlCache.get(modelUrl);
  if (existing) return existing;

  const id = modelUrl.slice('idb://'.length);
  const buf = await loadGlbFromBrowser(id);
  if (!buf) {
    throw new Error(`Local model ${id} not found in browser storage.`);
  }
  const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
  blobUrlCache.set(modelUrl, blobUrl);
  return blobUrl;
}

// Downloads a remote/proxied GLB once and caches it permanently in IndexedDB (great for Vercel!)
export async function cacheRemoteGlbInBrowser(remoteUrl: string): Promise<string> {
  if (remoteUrl.startsWith('idb://')) return remoteUrl;
  const res = await fetch(remoteUrl);
  if (!res.ok) throw new Error(`Failed to fetch GLB (${res.status})`);
  const buf = await res.arrayBuffer();
  const id = `glb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return await saveGlbToBrowser(id, buf);
}
