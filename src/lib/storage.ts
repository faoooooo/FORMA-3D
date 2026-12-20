import type { House, Project } from '../../shared/types';

const PROJECTS_KEY = 'forma3d_projects_v1';
const HOUSES_KEY = 'forma3d_houses_v1';
const THEME_KEY = 'forma3d_theme_v1';
const API_KEY_STORAGE = 'forma3d_gemini_api_key_v1';
const MODEL_STORAGE = 'forma3d_gemini_model_v1';
const MESH_KEYS_STORAGE = 'forma3d_mesh_keys_v1';

export type MeshSpeedMode = 'turbo' | 'fast_shape' | 'balanced' | 'hd';

export interface StoredMeshKeys {
  hfToken: string;
  preferredSpace: string;
  speedMode: MeshSpeedMode;
}

export function loadMeshKeys(): StoredMeshKeys {
  try {
    const raw = localStorage.getItem(MESH_KEYS_STORAGE);
    if (!raw) return { hfToken: '', preferredSpace: 'tencent/Hunyuan3D-2.1', speedMode: 'turbo' };
    const p = JSON.parse(raw);
    return {
      hfToken: String(p.hfToken || ''),
      preferredSpace: String(p.preferredSpace || 'tencent/Hunyuan3D-2.1'),
      speedMode: (['turbo', 'fast_shape', 'balanced', 'hd'].includes(p.speedMode)
        ? p.speedMode
        : 'turbo') as MeshSpeedMode,
    };
  } catch {
    return { hfToken: '', preferredSpace: 'tencent/Hunyuan3D-2.1', speedMode: 'turbo' };
  }
}

export function saveMeshKeys(keys: StoredMeshKeys) {
  localStorage.setItem(
    MESH_KEYS_STORAGE,
    JSON.stringify({
      hfToken: keys.hfToken.trim(),
      preferredSpace: keys.preferredSpace.trim() || 'tencent/Hunyuan3D-2.1',
      speedMode: keys.speedMode || 'turbo',
    })
  );
}

export function loadPreferredModel(): string {
  return localStorage.getItem(MODEL_STORAGE) || 'auto';
}

export function savePreferredModel(model: string) {
  localStorage.setItem(MODEL_STORAGE, model || 'auto');
}

export function loadTheme(): 'dark' | 'light' {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' ? 'light' : 'dark';
}

export function saveTheme(theme: 'dark' | 'light') {
  localStorage.setItem(THEME_KEY, theme);
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

export function loadUserApiKey(): string {
  return localStorage.getItem(API_KEY_STORAGE) || '';
}

export function saveUserApiKey(key: string) {
  const trimmed = key.trim();
  if (trimmed) {
    localStorage.setItem(API_KEY_STORAGE, trimmed);
  } else {
    localStorage.removeItem(API_KEY_STORAGE);
  }
}

export function createSampleProject(): Project {
  const now = new Date().toISOString();
  return {
    id: `proj-sample-${Date.now()}`,
    name: 'Warm Minimalist Living Studio',
    createdAt: now,
    updatedAt: now,
    unit: 'imperial',
    style: 'Japandi Warm Minimal',
    room: {
      points: [
        { x: -2.6, y: -2.1 },
        { x: 2.6, y: -2.1 },
        { x: 2.6, y: 2.1 },
        { x: -2.6, y: 2.1 },
      ],
      wallHeight: 2.74,
      wallThickness: 0.14,
      wallColor: '#e8e2d9',
      wallAccentColors: {},
      wallpaper: null,
      ceilingColor: '#f6f4f0',
      showCeiling: false,
      floorMaterial: 'hardwood_oak',
      floorColor: '#c7a47b',
    },
    items: [
      {
        id: 'sample-win-1',
        name: 'Picture Window',
        kind: 'window',
        subtype: 'picture_window',
        position: [0, 0.9, -2.17],
        rotationY: 0,
        dimensions: { width: 2.0, depth: 0.16, height: 1.35 },
        color: '#23262e',
        secondaryColor: '#f2efe9',
        mountType: 'wall',
        wallIndex: 0,
        elevation: 0.9,
      },
      {
        id: 'sample-door-1',
        name: 'Architectural Door',
        kind: 'door',
        subtype: 'standard_door',
        position: [-2.67, 0, 1.15],
        rotationY: Math.PI / 2,
        dimensions: { width: 0.9, depth: 0.16, height: 2.12 },
        color: '#d8cfc4',
        secondaryColor: '#f2efe9',
        mountType: 'wall',
        wallIndex: 3,
        elevation: 0,
      },
      {
        id: 'sample-tv-1',
        name: '65" Wall-Mounted OLED TV',
        kind: 'tv',
        subtype: 'wall_tv',
        position: [2.51, 1.25, -0.1],
        rotationY: -Math.PI / 2,
        dimensions: { width: 1.45, depth: 0.05, height: 0.83 },
        color: '#15171c',
        mountType: 'wall',
        wallIndex: 1,
        elevation: 1.25,
      },
      {
        id: 'sample-rug-1',
        name: 'Woven Wool Area Rug',
        kind: 'essential',
        subtype: 'rug',
        position: [-0.15, 0, -0.05],
        rotationY: 0,
        dimensions: { width: 2.5, depth: 1.85, height: 0.016 },
        color: '#d8d0c3',
        mountType: 'floor',
      },
      {
        id: 'sample-sofa-1',
        name: 'Bouclé Studio 3-Seat Sofa',
        kind: 'product',
        subtype: 'sofa',
        position: [-1.15, 0, -0.05],
        rotationY: Math.PI / 2,
        dimensions: { width: 2.15, depth: 0.92, height: 0.82 },
        originalDimensions: { width: 2.15, depth: 0.92, height: 0.82 },
        color: '#ede7dc',
        secondaryColor: '#6f553e',
        mountType: 'floor',
        productMeta: {
          url: 'https://www.article.com/browse/1/sofas',
          brand: 'Article',
          retailer: 'Article',
          price: '$1,499',
          dimensionsSource: 'exact',
          category: 'sofa',
          description: 'Low-profile ivory bouclé sofa with tapered walnut legs.',
        },
      },
      {
        id: 'sample-table-1',
        name: 'Walnut Architectural Coffee Table',
        kind: 'product',
        subtype: 'coffee_table',
        position: [0.15, 0, -0.05],
        rotationY: Math.PI / 2,
        dimensions: { width: 1.2, depth: 0.65, height: 0.4 },
        originalDimensions: { width: 1.2, depth: 0.65, height: 0.4 },
        color: '#704d34',
        secondaryColor: '#3d2a1c',
        mountType: 'floor',
        productMeta: {
          url: 'https://www.westelm.com/shop/furniture/coffee-tables/',
          brand: 'West Elm',
          retailer: 'West Elm',
          price: '$499',
          dimensionsSource: 'exact',
          category: 'coffee_table',
          description: 'Solid walnut coffee table with lower display shelf.',
        },
      },
    ],
    palettes: [
      {
        id: 'pal-sample-1',
        name: 'Warm Japandi Atelier',
        style: 'Japandi Warm Minimal',
        description: 'Calm limestone walls grounded by natural white oak, bouclé ivory, and terracotta accents.',
        colors: [
          { hex: '#e8e2d9', name: 'Limestone Plaster', role: 'Primary Wall', locked: false },
          { hex: '#c7a47b', name: 'Natural White Oak', role: 'Floor / Ground', locked: false },
          { hex: '#ede7dc', name: 'Oatmeal Bouclé', role: 'Furniture', locked: false },
          { hex: '#a45d41', name: 'Kiln Terracotta', role: 'Accent', locked: false },
          { hex: '#2e3338', name: 'Charcoal Iron', role: 'Secondary / Trim', locked: false },
        ],
      },
    ],
    activePaletteId: 'pal-sample-1',
  };
}

export function loadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjects(projects: Project[]) {
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
  } catch (err) {
    console.warn('Could not save projects to localStorage (possibly large wallpaper image):', err);
  }
}

export function loadHouses(): House[] {
  try {
    const raw = localStorage.getItem(HOUSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as House[]) : [];
  } catch {
    return [];
  }
}

export function saveHouses(houses: House[]) {
  try {
    localStorage.setItem(HOUSES_KEY, JSON.stringify(houses));
  } catch (err) {
    console.warn('Could not save houses to localStorage:', err);
  }
}

export function createHouse(name = 'New Modular House', initialProjects: Project[] = []): House {
  const now = new Date().toISOString();
  let cursorX = 0;
  const rooms = initialProjects.slice(0, 1).map((p) => {
    const xs = p.room.points.map((pt) => pt.x);
    const minX = xs.length ? Math.min(...xs) : -2.5;
    const maxX = xs.length ? Math.max(...xs) : 2.5;
    const offsetX = cursorX;
    cursorX += maxX - minX + 0.5;
    return {
      id: `hroom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: p.id,
      label: p.name,
      offsetX,
      offsetZ: 0,
      rotationY: 0,
    };
  });
  return {
    id: `house-${Date.now()}`,
    name,
    createdAt: now,
    updatedAt: now,
    unit: initialProjects[0]?.unit || 'imperial',
    rooms,
  };
}
