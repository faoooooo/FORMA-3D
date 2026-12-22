import React, { Suspense, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { ScenerySeason } from '../../../shared/types';

export const TREE_SPECIES_URLS = {
  tree_1: '/assets/trees/tree_1.glb',
  tree_2: '/assets/trees/tree_2.glb',
  tree_5: '/assets/trees/tree_5.glb',
  tree_6: '/assets/trees/tree_6.glb',
  tree_7: '/assets/trees/tree_7.glb?v=2',
  tree_8: '/assets/trees/tree_8.glb',
  tree_9: '/assets/trees/tree_9.glb',
  bush: '/assets/trees/bush.glb',
  rock: '/assets/trees/rock.glb',
} as const;

export type TreeSpecies = keyof typeof TREE_SPECIES_URLS;

export type AutumnTone = 'yellow' | 'orange' | 'amber' | 'red';

const AUTUMN_RGB: Record<AutumnTone, [number, number, number]> = {
  yellow: [228, 186, 46],
  amber: [224, 146, 36],
  orange: [216, 98, 30],
  red: [184, 52, 42],
};

// Preload core upright living species cleanly
(['tree_1', 'tree_2', 'tree_5', 'tree_6', 'tree_7', 'tree_8', 'tree_9', 'bush'] as TreeSpecies[]).forEach(
  (sp) => {
    try {
      useGLTF.preload(TREE_SPECIES_URLS[sp]);
    } catch {
      // ignore outside browser
    }
  }
);

// Cache season-recolored foliage CanvasTextures so each species/season transforms ONLY once!
const seasonalTexCache = new Map<string, THREE.CanvasTexture>();

function getSeasonalTexture(
  srcTex: THREE.Texture,
  season: ScenerySeason,
  autumnTone: AutumnTone,
  cacheKey: string
): THREE.Texture {
  if (season === 'summer') return srcTex;
  const fullKey = `${cacheKey}:${season}:${season === 'fall' ? autumnTone : 'base'}`;
  const hit = seasonalTexCache.get(fullKey);
  if (hit) return hit;

  const img = srcTex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
  if (!img || typeof document === 'undefined') return srcTex;
  const w = (img as HTMLImageElement).width || 0;
  const h = (img as HTMLImageElement).height || 0;
  if (w === 0 || h === 0) return srcTex;

  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    const [ar, ag, ab] = AUTUMN_RGB[autumnTone];

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      // Detect foliage pixels strictly by dominant green channel (leaves brown bark & white birch 100% untouched!)
      const isGreenLeaf = g > r * 1.07 && g > b * 1.12 && g > 38;
      if (!isGreenLeaf) continue;

      const lum = Math.max(0.28, Math.min(1.25, (r * 0.299 + g * 0.587 + b * 0.114) / 118));
      if (season === 'fall') {
        d[i] = Math.min(255, Math.round(ar * lum));
        d[i + 1] = Math.min(255, Math.round(ag * lum));
        d[i + 2] = Math.min(255, Math.round(ab * lum));
      } else if (season === 'spring') {
        // Fresh, slightly softer spring green (less saturated than summer)
        d[i] = Math.min(255, Math.round(r * 1.18 + 18));
        d[i + 1] = Math.min(255, Math.round(g * 1.08 + 16));
        d[i + 2] = Math.min(255, Math.round(b * 1.2 + 18));
      } else if (season === 'winter') {
        // Frosted snow-covered winter foliage while keeping deep pine hints underneath
        const snowMix = 0.72;
        d[i] = Math.min(255, Math.round(r * (1 - snowMix) + 232 * snowMix));
        d[i + 1] = Math.min(255, Math.round(g * (1 - snowMix) + 238 * snowMix));
        d[i + 2] = Math.min(255, Math.round(b * (1 - snowMix) + 245 * snowMix));
      }
    }

    ctx.putImageData(id, 0, 0);
    const out = new THREE.CanvasTexture(c);
    out.flipY = srcTex.flipY;
    out.wrapS = srcTex.wrapS;
    out.wrapT = srcTex.wrapT;
    out.colorSpace = THREE.SRGBColorSpace;
    out.needsUpdate = true;
    seasonalTexCache.set(fullKey, out);
    return out;
  } catch {
    return srcTex;
  }
}

interface RealisticTreeModelProps {
  species: TreeSpecies;
  targetHeight?: number;
  season?: ScenerySeason;
  autumnTone?: AutumnTone;
  castShadow?: boolean;
  receiveShadow?: boolean;
  tintHex?: string;
}

const TreeInner: React.FC<RealisticTreeModelProps> = ({
  species,
  targetHeight = 6.0,
  season = 'summer',
  autumnTone = 'orange',
  castShadow = true,
  receiveShadow = true,
  tintHex,
}) => {
  const { scene } = useGLTF(TREE_SPECIES_URLS[species]);

  const { cloned, scale, offset } = useMemo(() => {
    const c = scene.clone(true);
    c.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(c);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const nativeH = Math.max(0.2, size.y);
    const s = targetHeight / nativeH;
    const ox = -center.x * s;
    const oz = -center.z * s;
    const oy = Number.isFinite(box.min.y) ? -box.min.y * s : 0;

    c.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m, mi) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m;
        const mc = m.clone();
        mc.side = THREE.DoubleSide;
        mc.roughness = season === 'winter' ? 0.78 : Math.max(0.84, mc.roughness);
        mc.metalness = 0.0;
        if (mc.map) {
          mc.map = getSeasonalTexture(mc.map, season, autumnTone, `${species}:${mi}`);
        }
        if (mc.transparent || mc.alphaTest > 0) {
          mc.alphaTest = 0.42;
          mc.transparent = false;
          mc.depthWrite = true;
        }
        if (tintHex && season === 'summer' && species !== 'rock') {
          mc.color.lerp(new THREE.Color(tintHex), 0.14);
        }
        mc.needsUpdate = true;
        return mc;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });

    return { cloned: c, scale: s, offset: [ox, oy, oz] as [number, number, number] };
  }, [scene, targetHeight, season, autumnTone, castShadow, receiveShadow, tintHex, species]);

  return (
    <group position={offset} scale={[scale, scale, scale]}>
      <primitive object={cloned} />
    </group>
  );
};

class TreeErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export const RealisticTreeGLB: React.FC<RealisticTreeModelProps> = (props) => {
  return (
    <TreeErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <TreeInner {...props} />
      </Suspense>
    </TreeErrorBoundary>
  );
};
