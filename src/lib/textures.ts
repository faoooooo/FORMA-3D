import * as THREE from 'three';
import type { FloorMaterial, WallpaperConfig } from '../../shared/types';

function adjustColor(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amount);
  return `#${c.getHexString()}`;
}

export function createFloorTexture(material: FloorMaterial, baseColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 512);

  if (material === 'hardwood_oak' || material === 'hardwood_walnut') {
    const plankCount = 8;
    const plankH = 512 / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const y = i * plankH;
      const shade = ((i * 37) % 11 - 5) * 0.012;
      ctx.fillStyle = adjustColor(baseColor, shade);
      ctx.fillRect(0, y, 512, plankH);

      // Subtle wood grain lines
      ctx.strokeStyle = adjustColor(baseColor, -0.055);
      ctx.lineWidth = 1;
      for (let g = 0; g < 10; g++) {
        const gy = y + (g + 0.5) * (plankH / 10);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(170, gy + Math.sin(i + g) * 3, 340, gy - Math.cos(i + g) * 3, 512, gy);
        ctx.globalAlpha = 0.25;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Plank seams
      ctx.strokeStyle = adjustColor(baseColor, -0.14);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();

      // End joint staggered
      const jointX = ((i * 173 + 90) % 440) + 36;
      ctx.beginPath();
      ctx.moveTo(jointX, y);
      ctx.lineTo(jointX, y + plankH);
      ctx.stroke();
    }
  } else if (material === 'herringbone') {
    const step = 64;
    for (let y = -step; y < 512 + step; y += step) {
      for (let x = -step; x < 512 + step; x += step) {
        const parity = ((Math.floor(x / step) + Math.floor(y / step)) & 1) === 0;
        ctx.fillStyle = adjustColor(baseColor, parity ? 0.025 : -0.025);
        ctx.fillRect(x, y, step, step);
        ctx.strokeStyle = adjustColor(baseColor, -0.11);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (parity) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + step, y + step);
        } else {
          ctx.moveTo(x + step, y);
          ctx.lineTo(x, y + step);
        }
        ctx.stroke();
      }
    }
  } else if (material === 'tile_ceramic') {
    const tiles = 4;
    const size = 512 / tiles;
    for (let r = 0; r < tiles; r++) {
      for (let c = 0; c < tiles; c++) {
        const shade = (((r * 3 + c * 7) % 5) - 2) * 0.01;
        ctx.fillStyle = adjustColor(baseColor, shade);
        ctx.fillRect(c * size + 3, r * size + 3, size - 6, size - 6);
      }
    }
    ctx.strokeStyle = adjustColor(baseColor, -0.16);
    ctx.lineWidth = 4;
    for (let i = 0; i <= tiles; i++) {
      ctx.beginPath();
      ctx.moveTo(i * size, 0);
      ctx.lineTo(i * size, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * size);
      ctx.lineTo(512, i * size);
      ctx.stroke();
    }
  } else if (material === 'marble') {
    // Soft marble veining
    ctx.strokeStyle = adjustColor(baseColor, -0.14);
    for (let v = 0; v < 14; v++) {
      ctx.beginPath();
      let px = (v * 67) % 512;
      let py = 0;
      ctx.moveTo(px, py);
      for (let s = 1; s <= 12; s++) {
        px += Math.sin(v * 1.7 + s * 0.9) * 32 + 12;
        py = (512 / 12) * s;
        ctx.lineTo(px, py);
      }
      ctx.lineWidth = v % 3 === 0 ? 2.5 : 1;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Tile border
    ctx.strokeStyle = adjustColor(baseColor, -0.09);
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 510, 510);
  } else if (material === 'concrete') {
    for (let i = 0; i < 3600; i++) {
      const x = (i * 97) % 512;
      const y = (i * 193) % 512;
      const sz = (i % 4) + 1;
      ctx.fillStyle = i % 2 === 0 ? adjustColor(baseColor, 0.04) : adjustColor(baseColor, -0.04);
      ctx.globalAlpha = 0.25;
      ctx.fillRect(x, y, sz, sz);
    }
    ctx.globalAlpha = 1;
  } else if (material === 'carpet') {
    for (let y = 0; y < 512; y += 4) {
      for (let x = 0; x < 512; x += 4) {
        const alt = ((x + y) / 4) % 2 === 0;
        ctx.fillStyle = adjustColor(baseColor, alt ? 0.025 : -0.025);
        ctx.fillRect(x, y, 3, 3);
      }
    }
  } else if (material === 'terrazzo') {
    const chips = ['#d9cab8', '#7d7873', '#a86f54', '#4d5359', '#f3ede4'];
    for (let i = 0; i < 240; i++) {
      const x = (i * 131 + 17) % 500;
      const y = (i * 257 + 43) % 500;
      const r = 4 + (i % 10);
      ctx.fillStyle = chips[i % chips.length];
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.9, y);
      ctx.lineTo(x + r * 0.3, y + r * 0.85);
      ctx.lineTo(x - r * 0.8, y + r * 0.4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function getFloorRoughness(material: FloorMaterial): number {
  switch (material) {
    case 'marble':
      return 0.16;
    case 'tile_ceramic':
      return 0.28;
    case 'hardwood_oak':
    case 'hardwood_walnut':
    case 'herringbone':
      return 0.42;
    case 'terrazzo':
      return 0.32;
    case 'concrete':
      return 0.65;
    case 'carpet':
      return 0.94;
    default:
      return 0.78;
  }
}

export function configureWallpaperTextureForWall(
  sourceTexture: THREE.Texture,
  wallpaper: WallpaperConfig,
  wallLengthM: number,
  wallHeightM: number
): THREE.Texture {
  const tex = sourceTexture.clone();
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  if (wallpaper.repeatMode === 'stretch') {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(1, 1);
  } else {
    const wrapping =
      wallpaper.repeatMode === 'mirror'
        ? THREE.MirroredRepeatWrapping
        : THREE.RepeatWrapping;
    tex.wrapS = wrapping;
    tex.wrapT = wrapping;

    const aspect =
      wallpaper.naturalWidth > 0 && wallpaper.naturalHeight > 0
        ? wallpaper.naturalWidth / wallpaper.naturalHeight
        : 1;

    if (wallpaper.autoScale) {
      // Real-world architectural roll tiling: preserves exact image aspect ratio on EVERY wall segment!
      const rollW = Math.max(0.15, wallpaper.rollWidthM || 0.65);
      const rollH = rollW / aspect;
      const repX = (wallLengthM / rollW) / Math.max(0.1, wallpaper.scaleX || 1);
      const repY = (wallHeightM / rollH) / Math.max(0.1, wallpaper.scaleY || 1);
      tex.repeat.set(Math.max(0.1, repX), Math.max(0.1, repY));
    } else {
      const repX = Math.max(0.1, wallLengthM / Math.max(0.1, wallpaper.scaleX || 1));
      const repY = Math.max(0.1, wallHeightM / Math.max(0.1, wallpaper.scaleY || 1));
      tex.repeat.set(repX, repY);
    }
  }

  tex.offset.set(wallpaper.offsetX || 0, wallpaper.offsetY || 0);
  tex.center.set(0.5, 0.5);
  tex.rotation = ((wallpaper.rotation || 0) * Math.PI) / 180;
  tex.needsUpdate = true;
  return tex;
}

export const FLOOR_MATERIAL_OPTIONS: Array<{
  id: FloorMaterial;
  label: string;
  defaultColor: string;
  previewGradient: string;
}> = [
  { id: 'hardwood_oak', label: 'White Oak', defaultColor: '#c7a47b', previewGradient: 'linear-gradient(135deg, #d3b289, #b58d62)' },
  { id: 'hardwood_walnut', label: 'Smoked Walnut', defaultColor: '#6d4c35', previewGradient: 'linear-gradient(135deg, #7e5a40, #523826)' },
  { id: 'herringbone', label: 'Herringbone', defaultColor: '#b9936a', previewGradient: 'repeating-linear-gradient(45deg, #c29e76 0 6px, #a8825b 6px 12px)' },
  { id: 'concrete', label: 'Polished Concrete', defaultColor: '#989a9e', previewGradient: 'linear-gradient(135deg, #a7a9ad, #82858a)' },
  { id: 'tile_ceramic', label: 'Ceramic Tile', defaultColor: '#d8d3ca', previewGradient: 'linear-gradient(135deg, #e5e0d7, #c4beb4)' },
  { id: 'marble', label: 'Calacatta Marble', defaultColor: '#eceae4', previewGradient: 'linear-gradient(135deg, #f6f4ef, #d9d5cc)' },
  { id: 'terrazzo', label: 'Terrazzo', defaultColor: '#d6cfc4', previewGradient: 'radial-gradient(circle at 30% 30%, #a86f54 10%, transparent 11%), linear-gradient(135deg, #e0d9ce, #c5beb3)' },
  { id: 'carpet', label: 'Plush Carpet', defaultColor: '#c4bdb3', previewGradient: 'linear-gradient(135deg, #cec7bd, #b3aca2)' },
  { id: 'matte', label: 'Matte Solid', defaultColor: '#b5b8be', previewGradient: 'linear-gradient(135deg, #c1c4ca, #9fa2a8)' },
];

export const WALL_COLOR_SWATCHES = [
  { name: 'Warm Alabaster', hex: '#efeae1' },
  { name: 'Gallery White', hex: '#f5f5f3' },
  { name: 'Limestone', hex: '#ded7cb' },
  { name: 'Warm Greige', hex: '#c8bfb2' },
  { name: 'Sage Mist', hex: '#b6c1b3' },
  { name: 'Dusty Slate', hex: '#8b99a6' },
  { name: 'Clay Blush', hex: '#d4b3a7' },
  { name: 'Terracotta', hex: '#b56e52' },
  { name: 'Deep Olive', hex: '#4f5d4b' },
  { name: 'Midnight Navy', hex: '#28364a' },
  { name: 'Architectural Charcoal', hex: '#2f3238' },
  { name: 'Obsidian Matte', hex: '#1c1e24' },
];
