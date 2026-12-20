import * as THREE from 'three';
import {
  DEFAULT_TEXTURE_ADJUSTMENTS,
  type ModelTextureAdjustments,
} from '../../shared/types';

export function isDefaultTextureAdjustments(adj?: ModelTextureAdjustments): boolean {
  if (!adj) return true;
  return (
    adj.brightness === 100 &&
    adj.contrast === 100 &&
    adj.saturation === 100 &&
    adj.hue === 0 &&
    adj.warmth === 0 &&
    adj.roughness === 0 &&
    adj.metalness === 0 &&
    adj.emissiveBoost === 0
  );
}

export function normalizeTextureAdjustments(
  adj?: Partial<ModelTextureAdjustments>
): ModelTextureAdjustments {
  return {
    ...DEFAULT_TEXTURE_ADJUSTMENTS,
    ...(adj || {}),
  };
}

export function applyFilterToCanvas(
  source: CanvasImageSource,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  adj: ModelTextureAdjustments
) {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.filter = `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturation}%) hue-rotate(${adj.hue}deg)`;
  ctx.drawImage(source, 0, 0, w, h);
  ctx.filter = 'none';

  // Apply subtle warmth / coolness color balance overlay
  if (Math.abs(adj.warmth) > 0.5) {
    const strength = Math.min(0.45, Math.abs(adj.warmth) / 110);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adj.warmth > 0
        ? `rgba(255, 162, 76, ${strength.toFixed(3)})`
        : `rgba(96, 172, 255, ${strength.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

interface OriginalMatCache {
  color: THREE.Color;
  roughness: number;
  metalness: number;
  emissive: THREE.Color;
  emissiveIntensity: number;
  map: THREE.Texture | null;
  origImage: CanvasImageSource | null;
  origFlipY: boolean;
  origColorSpace: THREE.ColorSpace;
  origWrapS: THREE.Wrapping;
  origWrapT: THREE.Wrapping;
  filteredCanvas?: HTMLCanvasElement;
  filteredTexture?: THREE.CanvasTexture;
}

function adjustSolidColor(base: THREE.Color, adj: ModelTextureAdjustments): THREE.Color {
  const c = base.clone();
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);

  // Hue shift
  hsl.h = (hsl.h + adj.hue / 360 + 1) % 1;
  // Saturation
  hsl.s = Math.max(0, Math.min(1, hsl.s * (adj.saturation / 100)));
  // Brightness & contrast around mid-grey 0.5
  let l = hsl.l * (adj.brightness / 100);
  l = (l - 0.5) * (adj.contrast / 100) + 0.5;
  hsl.l = Math.max(0.01, Math.min(0.99, l));
  c.setHSL(hsl.h, hsl.s, hsl.l);

  // Warmth tint
  if (Math.abs(adj.warmth) > 0.5) {
    const t = Math.min(0.35, Math.abs(adj.warmth) / 140);
    c.lerp(new THREE.Color(adj.warmth > 0 ? '#ffb36b' : '#7ec0ff'), t);
  }
  return c;
}

export function applyTextureAdjustmentsToObject(
  root: THREE.Object3D,
  rawAdj?: ModelTextureAdjustments
) {
  const adj = normalizeTextureAdjustments(rawAdj);
  const isDefault = isDefaultTextureAdjustments(adj);

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    mats.forEach((mat) => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;

      // Capture pristine original material state once
      if (!mat.userData.__formaOrig) {
        const origMap = mat.map || null;
        const cache: OriginalMatCache = {
          color: mat.color.clone(),
          roughness: mat.roughness,
          metalness: mat.metalness,
          emissive: mat.emissive.clone(),
          emissiveIntensity: mat.emissiveIntensity,
          map: origMap,
          origImage: origMap && origMap.image ? (origMap.image as CanvasImageSource) : null,
          origFlipY: origMap ? origMap.flipY : false,
          origColorSpace: origMap ? origMap.colorSpace : THREE.SRGBColorSpace,
          origWrapS: origMap ? origMap.wrapS : THREE.RepeatWrapping,
          origWrapT: origMap ? origMap.wrapT : THREE.RepeatWrapping,
        };
        mat.userData.__formaOrig = cache;
      }

      const orig = mat.userData.__formaOrig as OriginalMatCache;

      if (isDefault) {
        mat.color.copy(orig.color);
        mat.roughness = orig.roughness;
        mat.metalness = orig.metalness;
        mat.emissive.copy(orig.emissive);
        mat.emissiveIntensity = orig.emissiveIntensity;
        if (mat.map !== orig.map) {
          mat.map = orig.map;
        }
        mat.needsUpdate = true;
        return;
      }

      // Apply surface finish & lighting response
      mat.roughness = Math.max(0.04, Math.min(1, orig.roughness + adj.roughness));
      mat.metalness = Math.max(0, Math.min(1, orig.metalness + adj.metalness));

      if (adj.emissiveBoost > 0.005) {
        mat.emissive.set('#ffffff');
        mat.emissiveIntensity = adj.emissiveBoost;
        if (orig.map) {
          mat.emissiveMap = mat.map;
        }
      } else {
        mat.emissive.copy(orig.emissive);
        mat.emissiveIntensity = orig.emissiveIntensity;
        mat.emissiveMap = null;
      }

      // If textured mesh -> live-filter its CanvasTexture non-destructively
      if (orig.origImage) {
        const imgAny = orig.origImage as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
        const srcW = imgAny.naturalWidth || imgAny.width || 512;
        const srcH = imgAny.naturalHeight || imgAny.height || 512;
        const maxSide = 768;
        const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
        const cw = Math.max(64, Math.round(srcW * scale));
        const ch = Math.max(64, Math.round(srcH * scale));

        if (!orig.filteredCanvas) {
          orig.filteredCanvas = document.createElement('canvas');
        }
        if (orig.filteredCanvas.width !== cw || orig.filteredCanvas.height !== ch) {
          orig.filteredCanvas.width = cw;
          orig.filteredCanvas.height = ch;
        }
        const ctx = orig.filteredCanvas.getContext('2d');
        if (ctx) {
          applyFilterToCanvas(orig.origImage, ctx, cw, ch, adj);
          if (!orig.filteredTexture) {
            const tex = new THREE.CanvasTexture(orig.filteredCanvas);
            tex.flipY = orig.origFlipY;
            tex.colorSpace = orig.origColorSpace;
            tex.wrapS = orig.origWrapS;
            tex.wrapT = orig.origWrapT;
            orig.filteredTexture = tex;
          }
          orig.filteredTexture.needsUpdate = true;
          mat.map = orig.filteredTexture;
          if (adj.emissiveBoost > 0.005) {
            mat.emissiveMap = orig.filteredTexture;
          }
        }
        mat.color.copy(orig.color);
      } else {
        // Solid-colored mesh -> adjust color directly
        mat.color.copy(adjustSolidColor(orig.color, adj));
      }

      mat.needsUpdate = true;
    });
  });
}
