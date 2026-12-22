import * as THREE from 'three';
import type { RoomItem } from '../../shared/types';
import type { WallSegment } from '../../shared/geometry';

const CUTAWAY_CACHE_KEY = 'forma3d-cutaway-dotmatrix-v1';
const SHADOW_FADE_CACHE_KEY = 'forma3d-shadow-fade-v1';

export interface FadingShadowMaterialHandle {
  material: THREE.MeshDepthMaterial;
  setAlpha: (alpha: number) => void;
  dispose: () => void;
}

/**
 * Creates a reusable RGBADepthPacking shadow material whose cast shadow fades
 * smoothly via a 4x4 ordered Bayer dither blurred naturally by PCFSoftShadowMap.
 */
export function createFadingShadowDepthMaterial(): FadingShadowMaterialHandle {
  const uniforms = { uShadowAlpha: { value: 1.0 } };
  const mat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  mat.customProgramCacheKey = () => SHADOW_FADE_CACHE_KEY;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadowAlpha = uniforms.uShadowAlpha;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uShadowAlpha;`
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
        if (uShadowAlpha < 0.999) {
          float f3dBx = mod(floor(gl_FragCoord.x), 4.0);
          float f3dBy = mod(floor(gl_FragCoord.y), 4.0);
          float f3dBayer = (mod(f3dBx, 2.0) * 8.0 + mod(f3dBy, 2.0) * 4.0 + floor(f3dBx / 2.0) * 2.0 + floor(f3dBy / 2.0)) / 16.0;
          if (uShadowAlpha < f3dBayer + 0.002) discard;
        }`
      );
  };

  return {
    material: mat,
    setAlpha: (alpha: number) => {
      uniforms.uShadowAlpha.value = Math.max(0, Math.min(1, alpha));
    },
    dispose: () => {
      mat.dispose();
    },
  };
}

/**
 * Smoothly fades a wall-anchored item's opacity AND cast shadow (doors/windows
 * fading completely with their parent wall, zero abrupt popping).
 */
export function applyFadeAlphaToObject(
  root: THREE.Object3D,
  alpha: number,
  shadowHandle: FadingShadowMaterialHandle | null
) {
  const clamped = Math.max(0, Math.min(1, alpha));
  const isFading = clamped < 0.992;
  shadowHandle?.setAlpha(clamped);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    if (shadowHandle) {
      if (isFading) {
        if (mesh.userData.__origCastShadow === undefined) {
          mesh.userData.__origCastShadow = mesh.castShadow;
          mesh.userData.__origDepthMat = mesh.customDepthMaterial || null;
        }
        if (mesh.userData.__origCastShadow) {
          mesh.castShadow = clamped > 0.015;
          mesh.customDepthMaterial = shadowHandle.material;
        }
      } else if (mesh.userData.__origCastShadow !== undefined) {
        mesh.castShadow = Boolean(mesh.userData.__origCastShadow);
        mesh.customDepthMaterial = (mesh.userData.__origDepthMat || undefined) as THREE.Material | undefined;
        delete mesh.userData.__origCastShadow;
        delete mesh.userData.__origDepthMat;
      }
    }

    const applyMat = (m: THREE.Material) => {
      const mat = m as THREE.Material & {
        opacity?: number;
        transparent?: boolean;
        depthWrite?: boolean;
      };
      if (typeof mat.opacity !== 'number') return;

      if (isFading) {
        if (mat.userData.__fadeOrig === undefined) {
          mat.userData.__fadeOrig = {
            transparent: Boolean(mat.transparent),
            opacity: mat.opacity,
            depthWrite: Boolean(mat.depthWrite),
          };
        }
        const orig = mat.userData.__fadeOrig as {
          transparent: boolean;
          opacity: number;
          depthWrite: boolean;
        };
        if (!mat.transparent) {
          mat.transparent = true;
          mat.needsUpdate = true;
        }
        mat.opacity = orig.opacity * clamped;
        mat.depthWrite = false;
      } else if (mat.userData.__fadeOrig !== undefined) {
        const orig = mat.userData.__fadeOrig as {
          transparent: boolean;
          opacity: number;
          depthWrite: boolean;
        };
        if (mat.transparent !== orig.transparent) {
          mat.transparent = orig.transparent;
          mat.needsUpdate = true;
        }
        mat.opacity = orig.opacity;
        mat.depthWrite = orig.depthWrite;
        delete mat.userData.__fadeOrig;
      }
    };

    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) if (m) applyMat(m);
    } else {
      applyMat(mesh.material);
    }
  });
}

/**
 * Finds the wall index a room item is anchored to (preferring explicit wallIndex
 * if still valid, otherwise projecting its position onto the closest wall segment).
 */
export function findNearestWallIndex(
  item: RoomItem,
  segments: WallSegment[],
  wallThickness = 0.14
): number | null {
  if (segments.length === 0) return null;

  if (
    typeof item.wallIndex === 'number' &&
    item.wallIndex >= 0 &&
    item.wallIndex < segments.length
  ) {
    return item.wallIndex;
  }

  let bestIdx: number | null = null;
  let bestDist = wallThickness + 0.65;

  for (const seg of segments) {
    const dx = seg.end.x - seg.start.x;
    const dz = seg.end.y - seg.start.y;
    const len = Math.max(0.001, seg.length);
    const dirX = dx / len;
    const dirZ = dz / len;

    const relX = item.position[0] - seg.start.x;
    const relZ = item.position[2] - seg.start.y;
    const along = relX * dirX + relZ * dirZ;
    if (along < -0.25 || along > len + 0.25) continue;

    const perp = Math.abs(relX * seg.normalX + relZ * seg.normalZ);
    if (perp < bestDist) {
      bestDist = perp;
      bestIdx = seg.index;
    }
  }

  return bestIdx;
}

interface SavedMatProps {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  customProgramCacheKey?: () => string;
  onBeforeCompile?: THREE.Material['onBeforeCompile'];
}

function patchMaterialDotMatrix(mat: THREE.Material, active: boolean, opacity = 0.42) {
  const m = mat as THREE.Material & {
    opacity?: number;
    transparent?: boolean;
    depthWrite?: boolean;
  };
  if (typeof m.opacity !== 'number') return;

  const isCurrentlyPatched = Boolean(mat.userData.__cutawayActive);
  if (isCurrentlyPatched === active) {
    if (active) m.opacity = opacity;
    return;
  }

  if (active) {
    const saved: SavedMatProps = {
      transparent: Boolean(m.transparent),
      opacity: m.opacity,
      depthWrite: Boolean(m.depthWrite),
      customProgramCacheKey: mat.customProgramCacheKey,
      onBeforeCompile: mat.onBeforeCompile,
    };
    mat.userData.__cutawaySaved = saved;
    mat.userData.__cutawayActive = true;

    m.transparent = true;
    m.opacity = opacity;
    m.depthWrite = false;
    mat.customProgramCacheKey = () => CUTAWAY_CACHE_KEY;
    mat.onBeforeCompile = (shader, renderer) => {
      if (saved.onBeforeCompile) {
        try {
          saved.onBeforeCompile(shader, renderer);
        } catch {
          // Ignore incompatible upstream compile hooks
        }
      }
      // Subtle 4px screen-space dot-matrix stipple so wall-anchored items read clearly
      // as translucent ghosts without blocking the room interior.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        vec2 f3dDotCell = mod(gl_FragCoord.xy, 4.0) - vec2(2.0);
        float f3dDotMask = smoothstep(1.38, 0.85, length(f3dDotCell));
        gl_FragColor.a *= mix(0.20, 0.92, f3dDotMask);`
      );
    };
    mat.needsUpdate = true;
  } else {
    const saved = mat.userData.__cutawaySaved as SavedMatProps | undefined;
    if (saved) {
      m.transparent = saved.transparent;
      m.opacity = saved.opacity;
      m.depthWrite = saved.depthWrite;
      if (saved.customProgramCacheKey) {
        mat.customProgramCacheKey = saved.customProgramCacheKey;
      }
      if (saved.onBeforeCompile) {
        mat.onBeforeCompile = saved.onBeforeCompile;
      }
      delete mat.userData.__cutawaySaved;
    }
    delete mat.userData.__cutawayActive;
    mat.needsUpdate = true;
  }
}

/**
 * Applies (or restores) the subtle semi-transparent dot-matrix cutaway effect
 * to every mesh material under an Object3D.
 */
export function applyCutawayDotMatrix(
  root: THREE.Object3D,
  active: boolean,
  opacity = 0.42
) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    if (Array.isArray(mesh.material)) {
      for (const mat of mesh.material) {
        if (mat) patchMaterialDotMatrix(mat, active, opacity);
      }
    } else {
      patchMaterialDotMatrix(mesh.material, active, opacity);
    }
  });
}
