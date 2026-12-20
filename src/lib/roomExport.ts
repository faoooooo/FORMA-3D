import type { Project } from '../../shared/types';
import { loadGlbFromBrowser, saveGlbToBrowser } from './modelStore';

export interface ExportedRoomBundle {
  format: 'forma3d-room';
  version: 1;
  exportedAt: string;
  project: Project;
  embeddedModels?: Record<string, string>; // original modelUrl -> base64 binary GLB
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Exports a single Room Project to a portable `.forma3d.json` file.
 * Embeds any local IndexedDB (`idb://`) or local server (`/api/models/`) `.GLB`
 * binary meshes as base64 so importing later on any device restores everything intact!
 */
export async function exportRoomToJson(project: Project): Promise<void> {
  const embeddedModels: Record<string, string> = {};

  for (const item of project.items) {
    const url = item.modelUrl;
    if (!url || embeddedModels[url]) continue;
    try {
      if (url.startsWith('idb://')) {
        const id = url.slice('idb://'.length);
        const buf = await loadGlbFromBrowser(id);
        if (buf && buf.byteLength > 0) {
          embeddedModels[url] = arrayBufferToBase64(buf);
        }
      } else if (url.startsWith('/api/models/') || url.startsWith('/api/model-proxy?')) {
        const res = await fetch(url);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 0) {
            embeddedModels[url] = arrayBufferToBase64(buf);
          }
        }
      }
    } catch {
      // Skip unresolvable external model gracefully
    }
  }

  const bundle: ExportedRoomBundle = {
    format: 'forma3d-room',
    version: 1,
    exportedAt: new Date().toISOString(),
    project: JSON.parse(JSON.stringify(project)) as Project,
    ...(Object.keys(embeddedModels).length > 0 ? { embeddedModels } : {}),
  };

  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const dlUrl = URL.createObjectURL(blob);
  const safeName = (project.name || 'room').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);

  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = `${safeName}.forma3d.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(dlUrl);
}

/**
 * Imports a `.forma3d.json` (or raw `Project` `.json`) file back into FORMA 3D,
 * restoring embedded `.GLB` meshes into IndexedDB so everything works offline & on Vercel!
 */
export async function importRoomFromJson(file: File): Promise<Project> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid room file format.');
  }

  const obj = parsed as Partial<ExportedRoomBundle> & Partial<Project>;
  const rawProject =
    obj.format === 'forma3d-room' && obj.project
      ? obj.project
      : obj.room && Array.isArray(obj.room.points)
        ? (obj as Project)
        : null;

  if (!rawProject || !rawProject.room || !Array.isArray(rawProject.room.points) || rawProject.room.points.length < 3) {
    throw new Error('This JSON file does not contain a valid FORMA 3D room.');
  }

  // Restore embedded binary .GLB meshes into IndexedDB under fresh IDs
  const urlRemap = new Map<string, string>();
  if (obj.embeddedModels && typeof obj.embeddedModels === 'object') {
    for (const [oldUrl, b64] of Object.entries(obj.embeddedModels)) {
      if (typeof b64 !== 'string' || !b64) continue;
      try {
        const buf = base64ToArrayBuffer(b64);
        const newId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const idbUrl = await saveGlbToBrowser(newId, buf);
        urlRemap.set(oldUrl, idbUrl);
      } catch {
        // leave old URL if corrupted
      }
    }
  }

  const now = new Date().toISOString();
  const imported: Project = {
    ...rawProject,
    id: `proj-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: rawProject.name ? `${rawProject.name}` : file.name.replace(/\.json$/i, ''),
    createdAt: now,
    updatedAt: now,
    unit: rawProject.unit === 'metric' ? 'metric' : 'imperial',
    items: Array.isArray(rawProject.items)
      ? rawProject.items.map((it, idx) => ({
          ...it,
          id: it.id || `item-imp-${Date.now()}-${idx}`,
          modelUrl: it.modelUrl && urlRemap.has(it.modelUrl) ? urlRemap.get(it.modelUrl) : it.modelUrl,
        }))
      : [],
    palettes: Array.isArray(rawProject.palettes) ? rawProject.palettes : [],
  };

  return imported;
}
