import * as THREE from 'three';
import type { ExteriorSidingStyle } from '../../shared/types';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Deterministic fast hash for organic noise
function hash2(x: number, y: number, seed = 17): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Parse raw sRGB bytes directly from hex string — NEVER use `new THREE.Color(hex).r * 255`
// because Three.js r152+ stores linear RGB internally, causing DOUBLE GAMMA DARKENING & oversaturation!
function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#ffffff').trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function finishTex(canvas: HTMLCanvasElement, isColor: boolean, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-detail 512×512 procedural PBR maps (albedo + bump + roughness) for exterior wall siding.
 */
export function createExteriorSidingPBR(
  style: ExteriorSidingStyle,
  hexColor: string
): PBRTextureSet {
  const S = 512;
  const colC = document.createElement('canvas');
  const bmpC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  colC.width = bmpC.width = rghC.width = S;
  colC.height = bmpC.height = rghC.height = S;

  const col = colC.getContext('2d')!;
  const bmp = bmpC.getContext('2d')!;
  const rgh = rghC.getContext('2d')!;
  const [br, bg, bb] = hexToRgb(hexColor);

  // Neutral starting values
  col.fillStyle = hexColor;
  col.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);
  rgh.fillStyle = '#cccccc';
  rgh.fillRect(0, 0, S, S);

  if (style === 'smooth') {
    // Subtle architectural stucco/render micro-grain so smooth walls still catch light naturally
    for (let i = 0; i < 4200; i++) {
      const x = hash2(i, 1, 3) * S;
      const y = hash2(i, 2, 7) * S;
      const sz = 1 + hash2(i, 3, 11) * 4;
      const d = (hash2(i, 4, 13) - 0.5) * 10;
      col.fillStyle = `rgb(${clamp255(br + d)},${clamp255(bg + d)},${clamp255(bb + d)})`;
      col.fillRect(x, y, sz, sz);
      const bVal = clamp255(128 + d * 2.5);
      bmp.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bmp.fillRect(x, y, sz, sz);
    }
    rgh.fillStyle = 'rgb(212,212,212)';
    rgh.fillRect(0, 0, S, S);
  } else if (style === 'clapboard') {
    const courses = 10;
    const ch = S / courses;
    for (let i = 0; i < courses; i++) {
      const y = i * ch;
      const tone = (hash2(i, 5, 21) - 0.5) * 14;
      // Gradient face: slightly darker near top tuck, sunlit near bottom edge
      const gCol = col.createLinearGradient(0, y, 0, y + ch);
      gCol.addColorStop(0, `rgb(${clamp255(br + tone - 16)},${clamp255(bg + tone - 16)},${clamp255(bb + tone - 16)})`);
      gCol.addColorStop(0.18, `rgb(${clamp255(br + tone + 2)},${clamp255(bg + tone + 2)},${clamp255(bb + tone + 2)})`);
      gCol.addColorStop(0.88, `rgb(${clamp255(br + tone + 10)},${clamp255(bg + tone + 10)},${clamp255(bb + tone + 10)})`);
      gCol.addColorStop(0.92, `rgb(${clamp255(br - 46)},${clamp255(bg - 46)},${clamp255(bb - 46)})`);
      gCol.addColorStop(1, `rgb(${clamp255(br - 60)},${clamp255(bg - 60)},${clamp255(bb - 60)})`);
      col.fillStyle = gCol;
      col.fillRect(0, y, S, ch);

      // Subtle horizontal wood grain fibers
      for (let g = 0; g < 18; g++) {
        const gy = y + hash2(i, g, 31) * (ch - 5);
        col.fillStyle = hash2(i, g, 41) > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
        col.fillRect(0, gy, S, 1.5);
      }

      // Beveled lap bump slope (deep shadow lip at top, proud bottom lip!)
      const gBmp = bmp.createLinearGradient(0, y, 0, y + ch);
      gBmp.addColorStop(0, '#181818');
      gBmp.addColorStop(0.08, '#4a4a4a');
      gBmp.addColorStop(0.92, '#f0f0f0');
      gBmp.addColorStop(1, '#101010');
      bmp.fillStyle = gBmp;
      bmp.fillRect(0, y, S, ch);

      rgh.fillStyle = `rgb(${clamp255(188 + tone)},${clamp255(188 + tone)},${clamp255(188 + tone)})`;
      rgh.fillRect(0, y, S, ch - 4);
      rgh.fillStyle = '#e8e8e8';
      rgh.fillRect(0, y + ch - 4, S, 4);
    }
  } else if (style === 'brick') {
    // Realistic mortar base (deep recessed in bump, matte rough in roughness)
    const mr = clamp255(br * 0.42 + 118);
    const mg = clamp255(bg * 0.42 + 114);
    const mb = clamp255(bb * 0.42 + 106);
    col.fillStyle = `rgb(${mr},${mg},${mb})`;
    col.fillRect(0, 0, S, S);
    bmp.fillStyle = '#202020';
    bmp.fillRect(0, 0, S, S);
    rgh.fillStyle = '#f2f2f2';
    rgh.fillRect(0, 0, S, S);

    const rows = 14;
    const cols = 5;
    const rh = S / rows;
    const cw = S / cols;
    const mortar = 5;

    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : cw / 2;
      for (let c = -1; c <= cols + 1; c++) {
        const bx = c * cw + off + mortar / 2;
        const by = r * rh + mortar / 2;
        const bw = cw - mortar;
        const bh = rh - mortar;

        const v = (hash2(c + 10, r, 53) - 0.5) * 44;
        const warm = (hash2(c + 20, r, 59) - 0.5) * 18;
        const rr = clamp255(br + v + warm);
        const rg = clamp255(bg + v * 0.82);
        const rb = clamp255(bb + v * 0.72 - warm * 0.4);

        // Soft bevel shading per brick
        const bGrad = col.createLinearGradient(bx, by, bx, by + bh);
        bGrad.addColorStop(0, `rgb(${clamp255(rr + 10)},${clamp255(rg + 10)},${clamp255(rb + 10)})`);
        bGrad.addColorStop(0.85, `rgb(${rr},${rg},${rb})`);
        bGrad.addColorStop(1, `rgb(${clamp255(rr - 18)},${clamp255(rg - 18)},${clamp255(rb - 18)})`);
        col.fillStyle = bGrad;
        col.fillRect(bx, by, bw, bh);

        // Fired clay speckles & texture pores
        for (let p = 0; p < 24; p++) {
          const px = bx + hash2(c * 31 + p, r, 71) * bw;
          const py = by + hash2(c, r * 29 + p, 73) * bh;
          const pv = (hash2(p, r + c, 79) - 0.5) * 36;
          col.fillStyle = pv > 0 ? `rgba(255,250,240,0.09)` : `rgba(20,12,8,0.14)`;
          col.fillRect(px, py, 2 + (p % 3), 2);
          const bv = clamp255(212 + pv * 1.4);
          bmp.fillStyle = `rgb(${bv},${bv},${bv})`;
          bmp.fillRect(px, py, 3, 2);
        }

        // Brick proud bump plateau with slight height variation
        const bHeight = clamp255(205 + (hash2(c, r, 83) - 0.5) * 38);
        bmp.fillStyle = `rgb(${bHeight},${bHeight},${bHeight})`;
        bmp.fillRect(bx + 1, by + 1, bw - 2, bh - 2);

        const rVal = clamp255(198 + (hash2(c, r, 89) - 0.5) * 28);
        rgh.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
        rgh.fillRect(bx, by, bw, bh);
      }
    }
  } else if (style === 'stone') {
    // True pixel-level toroidal Voronoi stacked fieldstone masonry (organic rock faces + recessed mortar!)
    const cellsX = 5;
    const cellsY = 7;
    const pts: Array<{ x: number; y: number; tone: number; warm: number; height: number; rough: number }> = [];
    for (let cy = 0; cy < cellsY; cy++) {
      for (let cx = 0; cx < cellsX; cx++) {
        // Stagger odd courses horizontally like real coursed dry-stack fieldstone
        const stagger = cy % 2 === 0 ? 0 : 0.48;
        const jx = (hash2(cx, cy, 101) - 0.5) * 0.52;
        const jy = (hash2(cx, cy, 107) - 0.5) * 0.34;
        pts.push({
          x: ((cx + stagger + 0.5 + jx) % cellsX + cellsX) % cellsX,
          y: ((cy + 0.5 + jy) % cellsY + cellsY) % cellsY,
          tone: (hash2(cx, cy, 113) - 0.5) * 48,
          warm: (hash2(cx, cy, 127) - 0.5) * 20,
          height: 0.72 + hash2(cx, cy, 131) * 0.28,
          rough: 185 + (hash2(cx, cy, 137) - 0.5) * 44,
        });
      }
    }

    const mr = clamp255(br * 0.52 + 64);
    const mg = clamp255(bg * 0.52 + 62);
    const mb = clamp255(bb * 0.52 + 56);

    const imgCol = col.createImageData(S, S);
    const imgBmp = bmp.createImageData(S, S);
    const imgRgh = rgh.createImageData(S, S);
    const dC = imgCol.data;
    const dB = imgBmp.data;
    const dR = imgRgh.data;

    for (let py = 0; py < S; py++) {
      const fyBase = (py / S) * cellsY;
      for (let px = 0; px < S; px++) {
        const fxBase = (px / S) * cellsX;
        // Domain warp with periodic harmonics so rock edges look fractured & organic, NEVER straight lines!
        const w1 = Math.sin((px / S) * Math.PI * 10 + (py / S) * Math.PI * 6) * 0.055;
        const w2 = Math.cos((px / S) * Math.PI * 14 - (py / S) * Math.PI * 10) * 0.035;
        const fx = fxBase + w1 + w2 * 0.6;
        const fy = fyBase + w2 - w1 * 0.5;

        let d1 = 1e9;
        let d2 = 1e9;
        let best = pts[0];
        let bestDx = 0;
        let bestDy = 0;

        const baseCx = Math.floor(fx);
        const baseCy = Math.floor(fy);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const cx = ((baseCx + ox) % cellsX + cellsX) % cellsX;
            const cy = ((baseCy + oy) % cellsY + cellsY) % cellsY;
            const p = pts[cy * cellsX + cx];
            let dx = p.x - fx;
            let dy = p.y - fy;
            if (dx > cellsX / 2) dx -= cellsX;
            if (dx < -cellsX / 2) dx += cellsX;
            if (dy > cellsY / 2) dy -= cellsY;
            if (dy < -cellsY / 2) dy += cellsY;
            // Slightly flatten vertically so stones look naturally stacked rather than round pebbles
            const dist = Math.hypot(dx * 0.88, dy * 1.32);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
              best = p;
              bestDx = dx;
              bestDy = dy;
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }

        const edgeDist = d2 - d1;
        const grain1 = (hash2(px, py, 149) - 0.5) * 18;
        const grain2 = Math.sin(px * 0.14 + py * 0.08 + best.tone) * 6 + Math.cos(px * 0.06 - py * 0.19) * 5;
        const idx = (py * S + px) * 4;

        if (edgeDist < 0.085) {
          // Recessed gritty mortar joint
          const mgNoise = grain1 * 0.6;
          dC[idx] = clamp255(mr + mgNoise);
          dC[idx + 1] = clamp255(mg + mgNoise);
          dC[idx + 2] = clamp255(mb + mgNoise);
          dC[idx + 3] = 255;

          const mbVal = clamp255(26 + edgeDist * 180 + mgNoise);
          dB[idx] = dB[idx + 1] = dB[idx + 2] = mbVal;
          dB[idx + 3] = 255;

          dR[idx] = dR[idx + 1] = dR[idx + 2] = 242;
          dR[idx + 3] = 255;
        } else {
          // Chiseled natural rock face with soft directional bevel & mineral speckle
          const bevel = Math.min(1, (edgeDist - 0.085) / 0.14);
          const facetLight = (-bestDy * 18 - bestDx * 10) * bevel;
          const strata = Math.sin((py / S) * Math.PI * 24 + best.tone * 0.2 + grain2 * 0.08) * 5;
          const rockShift = best.tone + grain1 * 0.7 + grain2 + facetLight + strata;

          dC[idx] = clamp255((br + rockShift + best.warm) * (0.86 + bevel * 0.14));
          dC[idx + 1] = clamp255((bg + rockShift * 0.96) * (0.86 + bevel * 0.14));
          dC[idx + 2] = clamp255((bb + rockShift * 0.9 - best.warm * 0.4) * (0.86 + bevel * 0.14));
          dC[idx + 3] = 255;

          const bVal = clamp255(95 + bevel * 135 * best.height + grain1 * 1.4 + grain2 * 1.8);
          dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
          dB[idx + 3] = 255;

          const rVal = clamp255(best.rough + grain1 * 0.8);
          dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
          dR[idx + 3] = 255;
        }
      }
    }

    col.putImageData(imgCol, 0, 0);
    bmp.putImageData(imgBmp, 0, 0);
    rgh.putImageData(imgRgh, 0, 0);
  } else if (style === 'stucco') {
    // Rich hand-troweled Mediterranean plaster stucco
    for (let i = 0; i < 6500; i++) {
      const x = hash2(i, 1, 149) * S;
      const y = hash2(i, 2, 151) * S;
      const rx = 2 + hash2(i, 3, 157) * 10;
      const ry = 1.5 + hash2(i, 4, 163) * 6;
      const d = (hash2(i, 5, 167) - 0.5) * 24;
      col.fillStyle = `rgba(${clamp255(br + d)},${clamp255(bg + d)},${clamp255(bb + d)},0.35)`;
      col.beginPath();
      col.ellipse(x, y, rx, ry, hash2(i, 6, 173) * Math.PI, 0, Math.PI * 2);
      col.fill();

      const bv = clamp255(128 + d * 3.8);
      bmp.fillStyle = `rgba(${bv},${bv},${bv},0.45)`;
      bmp.beginPath();
      bmp.ellipse(x, y, rx, ry, hash2(i, 6, 173) * Math.PI, 0, Math.PI * 2);
      bmp.fill();
    }
    rgh.fillStyle = '#e0e0e0';
    rgh.fillRect(0, 0, S, S);
  } else if (style === 'modern_panel') {
    // Architectural ACM composite panels with dark shadow-reveal joints & satin sheen
    const cols = 3;
    const rows = 2;
    const pw = S / cols;
    const ph = S / rows;
    const seam = 8;

    col.fillStyle = '#181a1f';
    col.fillRect(0, 0, S, S);
    bmp.fillStyle = '#0c0c0c';
    bmp.fillRect(0, 0, S, S);
    rgh.fillStyle = '#606060';
    rgh.fillRect(0, 0, S, S);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = c * pw + seam / 2;
        const py = r * ph + seam / 2;
        const w = pw - seam;
        const h = ph - seam;
        const shift = (hash2(c, r, 181) - 0.5) * 14;
        const g = col.createLinearGradient(px, py, px + w, py + h);
        g.addColorStop(0, `rgb(${clamp255(br + shift + 8)},${clamp255(bg + shift + 8)},${clamp255(bb + shift + 8)})`);
        g.addColorStop(1, `rgb(${clamp255(br + shift - 8)},${clamp255(bg + shift - 8)},${clamp255(bb + shift - 8)})`);
        col.fillStyle = g;
        col.fillRect(px, py, w, h);

        bmp.fillStyle = '#e6e6e6';
        bmp.fillRect(px, py, w, h);

        rgh.fillStyle = `rgb(${clamp255(108 + shift)},${clamp255(108 + shift)},${clamp255(108 + shift)})`;
        rgh.fillRect(px, py, w, h);
      }
    }
  }

  const map = finishTex(colC, true);
  const bumpMap = finishTex(bmpC, false);
  const roughnessMap = finishTex(rghC, false);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates high-detail 512×512 procedural PBR maps for architectural roofs (dimensional shingles or flat membrane).
 */
export function createRoofPBR(style: 'gable' | 'hip' | 'flat', hexColor: string): PBRTextureSet {
  const S = 512;
  const colC = document.createElement('canvas');
  const bmpC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  colC.width = bmpC.width = rghC.width = S;
  colC.height = bmpC.height = rghC.height = S;

  const col = colC.getContext('2d')!;
  const bmp = bmpC.getContext('2d')!;
  const rgh = rghC.getContext('2d')!;
  const [br, bg, bb] = hexToRgb(hexColor);

  if (style === 'flat') {
    col.fillStyle = hexColor;
    col.fillRect(0, 0, S, S);
    bmp.fillStyle = '#808080';
    bmp.fillRect(0, 0, S, S);
    rgh.fillStyle = '#d4d4d4';
    rgh.fillRect(0, 0, S, S);

    // Subtle membrane ballast stone speckles & seam lines
    for (let i = 0; i < 6000; i++) {
      const x = hash2(i, 1, 211) * S;
      const y = hash2(i, 2, 223) * S;
      const d = (hash2(i, 3, 227) - 0.5) * 26;
      col.fillStyle = `rgb(${clamp255(br + d)},${clamp255(bg + d)},${clamp255(bb + d)})`;
      col.fillRect(x, y, 2, 2);
      const bv = clamp255(128 + d * 2.5);
      bmp.fillStyle = `rgb(${bv},${bv},${bv})`;
      bmp.fillRect(x, y, 2, 2);
    }
    for (let y = 0; y < S; y += 128) {
      col.fillStyle = 'rgba(0,0,0,0.22)';
      col.fillRect(0, y, S, 3);
      bmp.fillStyle = '#383838';
      bmp.fillRect(0, y, S, 4);
    }
  } else {
    // Dimensional architectural asphalt / slate shingles!
    col.fillStyle = `rgb(${clamp255(br - 22)},${clamp255(bg - 22)},${clamp255(bb - 22)})`;
    col.fillRect(0, 0, S, S);
    bmp.fillStyle = '#242424';
    bmp.fillRect(0, 0, S, S);
    rgh.fillStyle = '#dcdcdc';
    rgh.fillRect(0, 0, S, S);

    const rows = 14;
    const rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      let cursor = -((r % 3) * 32);
      let c = 0;
      while (cursor < S + 20) {
        const tw = 48 + Math.floor(hash2(c, r, 233) * 34);
        const v = (hash2(c, r, 239) - 0.5) * 28;
        const g = col.createLinearGradient(cursor, y, cursor, y + rh);
        g.addColorStop(0, `rgb(${clamp255(br + v - 26)},${clamp255(bg + v - 26)},${clamp255(bb + v - 26)})`);
        g.addColorStop(0.24, `rgb(${clamp255(br + v)},${clamp255(bg + v)},${clamp255(bb + v)})`);
        g.addColorStop(0.88, `rgb(${clamp255(br + v + 8)},${clamp255(bg + v + 8)},${clamp255(bb + v + 8)})`);
        g.addColorStop(0.94, `rgb(${clamp255(br - 38)},${clamp255(bg - 38)},${clamp255(bb - 38)})`);
        g.addColorStop(1, `rgb(${clamp255(br - 46)},${clamp255(bg - 46)},${clamp255(bb - 46)})`);
        col.fillStyle = g;
        col.fillRect(cursor + 2, y, tw - 3, rh - 1);

        // Mineral granule sparkles
        for (let k = 0; k < 22; k++) {
          const gx = cursor + 2 + hash2(c * 13 + k, r, 241) * (tw - 4);
          const gy = y + hash2(c, r * 17 + k, 251) * (rh - 2);
          col.fillStyle = k % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
          col.fillRect(gx, gy, 2, 2);
        }

        // Raised overlapping shingle thickness in bump map
        const bGrad = bmp.createLinearGradient(cursor, y, cursor, y + rh);
        bGrad.addColorStop(0, '#303030');
        bGrad.addColorStop(0.18, '#a0a0a0');
        bGrad.addColorStop(0.92, '#f2f2f2');
        bGrad.addColorStop(1, '#101010');
        bmp.fillStyle = bGrad;
        bmp.fillRect(cursor + 2, y, tw - 3, rh);

        const rv = clamp255(210 + (hash2(c, r, 257) - 0.5) * 28);
        rgh.fillStyle = `rgb(${rv},${rv},${rv})`;
        rgh.fillRect(cursor + 2, y, tw - 3, rh);

        cursor += tw;
        c++;
      }
    }
  }

  const map = finishTex(colC, true);
  const bumpMap = finishTex(bmpC, false);
  const roughnessMap = finishTex(rghC, false);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates a 100% MATHEMATICALLY SEAMLESS tileable procedural PBR ground texture.
 * Uses periodic toroidal harmonics + edge-wrapped strokes so tile boundaries are completely invisible!
 */
export function createGroundPBR(
  groundType: string,
  baseHex: string
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; dispose: () => void } {
  const S = 512;
  const colC = document.createElement('canvas');
  const bmpC = document.createElement('canvas');
  colC.width = bmpC.width = S;
  colC.height = bmpC.height = S;
  const col = colC.getContext('2d')!;
  const bmp = bmpC.getContext('2d')!;
  const [br, bg, bb] = hexToRgb(baseHex);

  if (groundType === 'grass') {
    const imgCol = col.createImageData(S, S);
    const imgBmp = bmp.createImageData(S, S);
    const dC = imgCol.data;
    const dB = imgBmp.data;
    const TAU = Math.PI * 2;

    // 1. Periodic toroidal harmonic field — guaranteed zero seam at u=0/1 and v=0/1!
    for (let y = 0; y < S; y++) {
      const v = y / S;
      const cv1 = Math.cos(TAU * v);
      const sv1 = Math.sin(TAU * v);
      const cv2 = Math.cos(TAU * 2 * v);
      const sv2 = Math.sin(TAU * 2 * v);
      const cv3 = Math.cos(TAU * 3 * v);
      const sv3 = Math.sin(TAU * 3 * v);
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const cu1 = Math.cos(TAU * u);
        const su1 = Math.sin(TAU * u);
        const cu2 = Math.cos(TAU * 2 * u);
        const su2 = Math.sin(TAU * 2 * u);
        const cu4 = Math.cos(TAU * 4 * u);
        const su4 = Math.sin(TAU * 4 * u);

        // Smooth multi-frequency meadow undulation (all integer periods -> seamless!)
        const macro =
          Math.sin(TAU * (u + v) + 0.6) * 0.35 +
          (cu1 * cv2 - su1 * sv2) * 0.25 +
          (cu2 * cv1 + su2 * sv1) * 0.2 +
          (cu4 * cv3 - su4 * sv3) * 0.14;
        const micro = (hash2(x, y, 709) - 0.5) * 1.1;

        // Subtle rich olive/emerald lawn tint (low contrast so tiling stays invisible!)
        const lum = macro * 10 + micro * 9;
        const warm = macro * 4.5;
        const idx = (y * S + x) * 4;
        dC[idx] = clamp255(br + lum * 0.72 + warm);
        dC[idx + 1] = clamp255(bg + lum * 1.0 + warm * 0.2);
        dC[idx + 2] = clamp255(bb + lum * 0.58 - warm * 0.5);
        dC[idx + 3] = 255;

        const bv = clamp255(128 + macro * 18 + micro * 38);
        dB[idx] = bv;
        dB[idx + 1] = bv;
        dB[idx + 2] = bv;
        dB[idx + 3] = 255;
      }
    }
    col.putImageData(imgCol, 0, 0);
    bmp.putImageData(imgBmp, 0, 0);

    // 2. Toroidally wrapped fine grass blades (every stroke near an edge wraps seamlessly!)
    col.lineWidth = 1.15;
    col.lineCap = 'round';
    bmp.lineWidth = 1.1;
    bmp.lineCap = 'round';
    for (let i = 0; i < 9500; i++) {
      const bx = hash2(i, 1, 809) * S;
      const by = hash2(i, 2, 811) * S;
      const len = 3 + hash2(i, 3, 821) * 6;
      const ang = (hash2(i, 4, 823) - 0.5) * 1.3 - Math.PI / 2;
      const dx = Math.cos(ang) * len;
      const dy = Math.sin(ang) * len;
      const dv = (hash2(i, 5, 827) - 0.5) * 32;
      const alpha = 0.24 + hash2(i, 6, 829) * 0.18;

      col.strokeStyle = `rgba(${clamp255(br + dv * 0.75 + (dv > 0 ? 4 : -2))},${clamp255(bg + dv)},${clamp255(bb + dv * 0.55)},${alpha.toFixed(2)})`;
      const bv = clamp255(132 + dv * 2.2);
      bmp.strokeStyle = `rgba(${bv},${bv},${bv},0.35)`;

      // Wrap across edges seamlessly
      const wx = bx + dx < 0 ? S : bx + dx > S ? -S : 0;
      const wy = by + dy < 0 ? S : by + dy > S ? -S : 0;
      col.beginPath();
      col.moveTo(bx, by);
      col.lineTo(bx + dx, by + dy);
      col.stroke();
      bmp.beginPath();
      bmp.moveTo(bx, by);
      bmp.lineTo(bx + dx, by + dy);
      bmp.stroke();
      if (wx !== 0 || wy !== 0) {
        col.beginPath();
        col.moveTo(bx + wx, by + wy);
        col.lineTo(bx + wx + dx, by + wy + dy);
        col.stroke();
      }
    }
  } else {
    col.fillStyle = baseHex;
    col.fillRect(0, 0, S, S);
    bmp.fillStyle = '#808080';
    bmp.fillRect(0, 0, S, S);
    for (let i = 0; i < 6500; i++) {
      const x = hash2(i, 1, 347) * S;
      const y = hash2(i, 2, 349) * S;
      const v = (hash2(i, 3, 353) - 0.5) * (groundType === 'gravel' ? 42 : 20);
      col.fillStyle = `rgb(${clamp255(br + v)},${clamp255(bg + v)},${clamp255(bb + v)})`;
      const sz = groundType === 'gravel' ? 2 + (i % 3) : 1.5 + (i % 2);
      col.fillRect(x, y, sz, sz);
      const bv = clamp255(128 + v * 2.6);
      bmp.fillStyle = `rgb(${bv},${bv},${bv})`;
      bmp.fillRect(x, y, sz, sz);
    }
  }

  const repeat = groundType === 'grass' ? 24 : 14;
  const map = finishTex(colC, true, repeat, repeat);
  const bumpMap = finishTex(bmpC, false, repeat, repeat);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Creates a crisp subtle low-poly matching bump/grain texture for rolling hills
 * so flat-shaded terrain facets still feel rich and tactile without noisy realism.
 */
export function createLowPolyHillBumpTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro =
        Math.sin(TAU * (u * 2 + v * 2)) * 0.4 +
        Math.cos(TAU * (u * 3 - v * 2)) * 0.35 +
        Math.sin(TAU * (u * 5 + v * 4)) * 0.25;
      const grain = (hash2(x, y, 919) - 0.5) * 0.6;
      const bv = clamp255(128 + macro * 26 + grain * 28);
      const i = (y * S + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = bv;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTex(c, false, 16, 16);
}

/**
 * Generates procedural tree bark texture for realistic trunks & limbs.
 */
export function createBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e3c2d';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) {
    const x = hash2(i, 1, 401) * 256;
    const w = 2 + hash2(i, 2, 409) * 8;
    const v = (hash2(i, 3, 419) - 0.5) * 34;
    ctx.fillStyle = `rgb(${clamp255(78 + v)},${clamp255(60 + v * 0.85)},${clamp255(45 + v * 0.7)})`;
    ctx.fillRect(x, 0, w, 256);
  }
  for (let i = 0; i < 65; i++) {
    const x = hash2(i, 4, 421) * 256;
    const y = hash2(i, 5, 431) * 256;
    ctx.fillStyle = 'rgba(20,14,10,0.45)';
    ctx.fillRect(x, y, 3, 24 + (i % 38));
  }
  return finishTex(c, true, 1, 2);
}

/**
 * Creates a displaced organic foliage cluster geometry so tree crowns look natural, NOT smooth spheres!
 */
export function createDisplacedFoliageGeo(seed = 1): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n1 = Math.sin(vx * 3.1 + seed) * Math.cos(vy * 2.7 - seed * 0.5) * Math.sin(vz * 3.4 + seed);
    const n2 = Math.cos(vx * 6.3 - vz * 5.1 + seed * 1.7) * 0.45;
    const scale = 0.92 + (n1 * 0.16 + n2 * 0.08);
    pos.setXYZ(i, vx * scale, vy * scale * 0.92, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}
