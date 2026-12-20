import type { PartMaterialType, PrimitivePart, ProceduralBlueprint } from '../shared/types.js';

interface TemplateOpts {
  category: string;
  width: number;
  depth: number;
  height: number;
  primaryColor: string;
  secondaryColor?: string;
  material?: string;
}

function guessMaterial(mat?: string, fallback: PartMaterialType = 'fabric'): PartMaterialType {
  if (!mat) return fallback;
  const s = mat.toLowerCase();
  if (s.includes('velvet')) return 'velvet';
  if (s.includes('leather') || s.includes('faux leather') || s.includes('cognac')) return 'leather';
  if (s.includes('boucle') || s.includes('bouclé') || s.includes('linen') || s.includes('fabric') || s.includes('upholster')) return 'fabric';
  if (s.includes('walnut')) return 'wood_walnut';
  if (s.includes('oak') || s.includes('ash') || s.includes('birch') || s.includes('maple')) return 'wood_oak';
  if (s.includes('espresso') || s.includes('ebony') || s.includes('dark wood')) return 'wood_dark';
  if (s.includes('wood') || s.includes('teak') || s.includes('pine') || s.includes('acacia')) return 'wood_oak';
  if (s.includes('brass') || s.includes('gold')) return 'metal_brass';
  if (s.includes('chrome') || s.includes('steel') || s.includes('silver') || s.includes('nickel')) return 'metal_chrome';
  if (s.includes('iron') || s.includes('black metal') || s.includes('metal')) return 'metal_black';
  if (s.includes('glass') || s.includes('acrylic')) return 'glass';
  if (s.includes('marble') || s.includes('travertine') || s.includes('stone')) return 'marble';
  if (s.includes('ceramic') || s.includes('porcelain')) return 'ceramic';
  if (s.includes('rattan') || s.includes('wicker') || s.includes('cane')) return 'rattan';
  return fallback;
}

export function buildCategoryBlueprint(opts: TemplateOpts): ProceduralBlueprint {
  const { width: w, depth: d, height: h, primaryColor } = opts;
  const cat = (opts.category || '').toLowerCase();
  const sec = opts.secondaryColor || '#3b2f2f';
  const parts: PrimitivePart[] = [];

  // SOFA / COUCH / SECTIONAL / LOVESEAT
  if (cat.includes('sofa') || cat.includes('couch') || cat.includes('loveseat') || cat.includes('sectional')) {
    const uphMat = guessMaterial(opts.material, 'fabric');
    const legMat: PartMaterialType = sec.toLowerCase() === '#111111' || sec.toLowerCase() === '#1a1a1a' ? 'metal_black' : 'wood_walnut';
    const legH = Math.min(0.16, h * 0.2);
    const baseH = Math.min(0.16, h * 0.19);
    const seatH = Math.min(0.16, h * 0.19);
    const armW = Math.min(0.2, w * 0.11);
    const backD = Math.min(0.2, d * 0.22);
    const armH = Math.min(h * 0.74, legH + baseH + seatH + 0.2);
    const cushionCount = w > 2.1 ? 3 : w > 1.3 ? 2 : 1;

    // 4 Tapered legs
    const lx = w / 2 - 0.12;
    const lz = d / 2 - 0.12;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * lx, legH / 2, sz * lz],
          size: [0.028, 0.018, legH],
          color: sec,
          material: legMat,
          label: 'Leg',
        });
      }
    }

    // Lower deck frame
    parts.push({
      type: 'rounded_box',
      position: [0, legH + baseH / 2, 0],
      size: [w - 0.02, baseH, d - 0.04],
      color: primaryColor,
      material: uphMat,
      bevel: 0.025,
      label: 'Base Frame',
    });

    // Left & right arms
    const armHeight = armH - legH;
    for (const sx of [-1, 1]) {
      parts.push({
        type: 'rounded_box',
        position: [sx * (w / 2 - armW / 2), legH + armHeight / 2, 0.02],
        size: [armW, armHeight, d - 0.04],
        color: primaryColor,
        material: uphMat,
        bevel: 0.04,
        label: sx < 0 ? 'Left Arm' : 'Right Arm',
      });
    }

    // Back frame
    const backFrameH = h - legH - 0.06;
    parts.push({
      type: 'rounded_box',
      position: [0, legH + backFrameH / 2, -d / 2 + backD / 2],
      size: [w - 0.02, backFrameH, backD],
      color: primaryColor,
      material: uphMat,
      bevel: 0.04,
      label: 'Backrest Frame',
    });

    // Seat cushions & back cushions
    const innerW = w - armW * 2 - 0.02;
    const cw = innerW / cushionCount;
    const seatD = d - backD - 0.02;
    const backCushH = Math.max(0.28, h - (legH + baseH + seatH) + 0.04);

    for (let i = 0; i < cushionCount; i++) {
      const cx = -innerW / 2 + cw * (i + 0.5);
      parts.push({
        type: 'rounded_box',
        position: [cx, legH + baseH + seatH / 2 - 0.01, backD / 2 + 0.01],
        size: [cw - 0.02, seatH, seatD],
        color: primaryColor,
        material: uphMat,
        bevel: 0.045,
        label: `Seat Cushion ${i + 1}`,
      });
      parts.push({
        type: 'rounded_box',
        position: [cx, legH + baseH + seatH + backCushH / 2 - 0.04, -d / 2 + backD + 0.07],
        size: [cw - 0.03, backCushH, 0.17],
        rotation: [-0.14, 0, 0],
        color: primaryColor,
        material: uphMat,
        bevel: 0.055,
        label: `Back Cushion ${i + 1}`,
      });
    }

    // Throw pillows
    if (w >= 1.5) {
      for (const sx of [-1, 1]) {
        parts.push({
          type: 'rounded_box',
          position: [sx * (innerW / 2 - 0.14), legH + baseH + seatH + 0.16, -d / 2 + backD + 0.17],
          size: [0.34, 0.34, 0.11],
          rotation: [-0.22, sx * -0.35, sx * 0.1],
          color: sec,
          material: 'velvet',
          bevel: 0.045,
          label: 'Throw Pillow',
        });
      }
    }

    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // ARMCHAIR / LOUNGE CHAIR / ACCENT CHAIR
  if (cat.includes('armchair') || cat.includes('lounge') || cat.includes('accent chair') || cat.includes('recliner')) {
    const uphMat = guessMaterial(opts.material, 'fabric');
    const legH = Math.min(0.22, h * 0.26);
    const seatY = legH + 0.12;
    const armW = Math.min(0.14, w * 0.16);
    const lx = w / 2 - 0.1;
    const lz = d / 2 - 0.1;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * lx, legH / 2, sz * lz],
          size: [0.025, 0.016, legH],
          rotation: [sz * 0.08, 0, sx * -0.08],
          color: sec,
          material: 'wood_walnut',
          label: 'Leg',
        });
      }
    }

    // Seat deck + plush cushion
    parts.push({
      type: 'rounded_box',
      position: [0, legH + 0.06, 0],
      size: [w - 0.02, 0.12, d - 0.04],
      color: primaryColor,
      material: uphMat,
      bevel: 0.03,
      label: 'Seat Base',
    });
    parts.push({
      type: 'rounded_box',
      position: [0, seatY + 0.07, 0.04],
      size: [w - armW * 2 - 0.02, 0.15, d - 0.18],
      color: primaryColor,
      material: uphMat,
      bevel: 0.045,
      label: 'Seat Cushion',
    });

    // Arms
    const armH = Math.max(0.28, h * 0.44);
    for (const sx of [-1, 1]) {
      parts.push({
        type: 'rounded_box',
        position: [sx * (w / 2 - armW / 2), legH + armH / 2 + 0.04, 0],
        size: [armW, armH, d - 0.04],
        color: primaryColor,
        material: uphMat,
        bevel: 0.04,
        label: 'Armrest',
      });
    }

    // Backrest
    const backH = Math.max(0.35, h - seatY - 0.02);
    parts.push({
      type: 'rounded_box',
      position: [0, seatY + backH / 2, -d / 2 + 0.12],
      size: [w - 0.04, backH, 0.19],
      rotation: [-0.15, 0, 0],
      color: primaryColor,
      material: uphMat,
      bevel: 0.055,
      label: 'Backrest',
    });

    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // DINING CHAIR / OFFICE CHAIR / STOOL
  if (cat.includes('chair') || cat.includes('stool')) {
    const isStool = cat.includes('stool');
    const seatH = isStool ? Math.min(h * 0.78, 0.72) : Math.min(0.47, h * 0.54);
    const frameMat = guessMaterial(opts.material, 'wood_oak');
    const lx = w / 2 - 0.05;
    const lz = d / 2 - 0.05;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * lx, seatH / 2, sz * lz],
          size: [0.02, 0.015, seatH],
          rotation: [sz * 0.05, 0, sx * -0.05],
          color: sec,
          material: frameMat,
          label: 'Leg',
        });
      }
    }

    // Seat pad
    parts.push({
      type: 'rounded_box',
      position: [0, seatH + 0.03, 0],
      size: [w, 0.065, d],
      color: primaryColor,
      material: guessMaterial(opts.material, 'fabric'),
      bevel: 0.02,
      label: 'Seat',
    });

    // Backrest if height > seatH + 0.1
    const backH = h - seatH - 0.06;
    if (backH > 0.1) {
      for (const sx of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * (w / 2 - 0.05), seatH + backH / 2, -d / 2 + 0.03],
          size: [0.016, 0.018, backH],
          rotation: [-0.08, 0, 0],
          color: sec,
          material: frameMat,
          label: 'Back Post',
        });
      }
      parts.push({
        type: 'rounded_box',
        position: [0, seatH + backH * 0.65, -d / 2 + 0.03],
        size: [w - 0.04, backH * 0.58, 0.055],
        rotation: [-0.08, 0, 0],
        color: primaryColor,
        material: guessMaterial(opts.material, 'fabric'),
        bevel: 0.02,
        label: 'Backrest',
      });
    }

    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // COFFEE TABLE / DINING TABLE / DESK / CONSOLE TABLE / SIDE TABLE
  if (cat.includes('table') || cat.includes('desk') || cat.includes('console')) {
    const topMat = guessMaterial(opts.material, 'wood_oak');
    const isRound = cat.includes('round') || (Math.abs(w - d) < 0.08 && w < 1.15);
    const topThick = Math.min(0.055, h * 0.1);
    const legH = h - topThick;

    if (isRound) {
      parts.push({
        type: 'cylinder',
        position: [0, h - topThick / 2, 0],
        size: [w / 2, w / 2, topThick],
        color: primaryColor,
        material: topMat,
        label: 'Tabletop',
      });
      // Pedestal or 3-4 legs
      parts.push({
        type: 'cylinder',
        position: [0, legH / 2, 0],
        size: [Math.min(0.1, w * 0.14), Math.min(0.22, w * 0.28), legH],
        color: sec,
        material: topMat,
        label: 'Pedestal Base',
      });
    } else {
      // Rectangular rounded tabletop
      parts.push({
        type: 'rounded_box',
        position: [0, h - topThick / 2, 0],
        size: [w, topThick, d],
        color: primaryColor,
        material: topMat,
        bevel: 0.012,
        label: 'Tabletop',
      });
      // Apron frame
      parts.push({
        type: 'box',
        position: [0, h - topThick - 0.035, 0],
        size: [w - 0.14, 0.06, d - 0.14],
        color: sec,
        material: topMat,
        label: 'Apron',
      });
      // 4 legs
      const lx = w / 2 - 0.09;
      const lz = d / 2 - 0.09;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          parts.push({
            type: 'cylinder',
            position: [sx * lx, legH / 2, sz * lz],
            size: [0.028, 0.02, legH],
            color: sec,
            material: topMat === 'glass' || topMat === 'marble' ? 'metal_black' : topMat,
            label: 'Leg',
          });
        }
      }
      // Optional lower shelf for coffee table or drawers for desk
      if (cat.includes('coffee')) {
        parts.push({
          type: 'rounded_box',
          position: [0, legH * 0.32, 0],
          size: [w - 0.18, 0.025, d - 0.18],
          color: primaryColor,
          material: topMat,
          bevel: 0.008,
          label: 'Lower Shelf',
        });
      }
    }
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // BED
  if (cat.includes('bed')) {
    const frameMat = guessMaterial(opts.material, 'wood_oak');
    const legH = 0.16;
    const frameH = 0.2;
    const mattressH = 0.26;
    const headH = Math.max(0.95, h);

    // Legs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08)],
          size: [0.035, 0.025, legH],
          color: sec,
          material: frameMat,
          label: 'Bed Leg',
        });
      }
    }
    // Frame platform
    parts.push({
      type: 'rounded_box',
      position: [0, legH + frameH / 2, 0],
      size: [w, frameH, d],
      color: primaryColor,
      material: frameMat,
      bevel: 0.02,
      label: 'Bed Frame',
    });
    // Headboard
    parts.push({
      type: 'rounded_box',
      position: [0, headH / 2 + 0.06, -d / 2 + 0.06],
      size: [w + 0.04, headH - 0.06, 0.12],
      color: primaryColor,
      material: frameMat,
      bevel: 0.03,
      label: 'Headboard',
    });
    // Mattress
    parts.push({
      type: 'rounded_box',
      position: [0, legH + frameH + mattressH / 2 - 0.03, 0.05],
      size: [w - 0.08, mattressH, d - 0.16],
      color: '#f4f1ea',
      material: 'fabric',
      bevel: 0.04,
      label: 'Mattress',
    });
    // Duvet / Comforter folded on lower 2/3
    parts.push({
      type: 'rounded_box',
      position: [0, legH + frameH + mattressH / 2 + 0.02, d * 0.14],
      size: [w - 0.04, mattressH + 0.02, d * 0.64],
      color: sec === '#3b2f2f' ? '#d6d0c4' : sec,
      material: 'fabric',
      bevel: 0.05,
      label: 'Duvet',
    });
    // Pillows
    const pillowY = legH + frameH + mattressH + 0.05;
    for (const sx of [-1, 1]) {
      parts.push({
        type: 'rounded_box',
        position: [sx * (w * 0.24), pillowY, -d / 2 + 0.34],
        size: [w * 0.4, 0.14, 0.42],
        rotation: [0.18, 0, 0],
        color: '#ffffff',
        material: 'fabric',
        bevel: 0.055,
        label: 'Pillow',
      });
    }
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // BOOKSHELF / SHELVING / CABINET / CREDENZA / SIDEBOARD / DRESSER / NIGHTSTAND
  if (
    cat.includes('shelf') ||
    cat.includes('bookcase') ||
    cat.includes('cabinet') ||
    cat.includes('credenza') ||
    cat.includes('sideboard') ||
    cat.includes('dresser') ||
    cat.includes('nightstand') ||
    cat.includes('media') ||
    cat.includes('tv stand')
  ) {
    const bodyMat = guessMaterial(opts.material, 'wood_oak');
    const isOpenShelf = cat.includes('shelf') || cat.includes('bookcase');
    const legH = Math.min(0.16, h * 0.18);
    const bodyH = h - legH;

    // 4 legs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * (w / 2 - 0.07), legH / 2, sz * (d / 2 - 0.07)],
          size: [0.022, 0.016, legH],
          color: sec,
          material: 'metal_black',
          label: 'Leg',
        });
      }
    }

    if (isOpenShelf) {
      // Side uprights
      for (const sx of [-1, 1]) {
        parts.push({
          type: 'box',
          position: [sx * (w / 2 - 0.02), legH + bodyH / 2, 0],
          size: [0.035, bodyH, d],
          color: primaryColor,
          material: bodyMat,
          label: 'Side Panel',
        });
      }
      // Back panel
      parts.push({
        type: 'box',
        position: [0, legH + bodyH / 2, -d / 2 + 0.012],
        size: [w - 0.04, bodyH, 0.02],
        color: primaryColor,
        material: bodyMat,
        label: 'Back Panel',
      });
      // Shelves
      const shelves = Math.max(3, Math.min(6, Math.round(bodyH / 0.36) + 1));
      for (let i = 0; i < shelves; i++) {
        const sy = legH + (bodyH / (shelves - 1)) * i;
        parts.push({
          type: 'box',
          position: [0, Math.min(h - 0.018, Math.max(legH + 0.018, sy)), 0],
          size: [w - 0.02, 0.032, d],
          color: primaryColor,
          material: bodyMat,
          label: `Shelf ${i + 1}`,
        });
      }
    } else {
      // Solid body + drawer/door fronts + handles
      parts.push({
        type: 'rounded_box',
        position: [0, legH + bodyH / 2, 0],
        size: [w, bodyH, d - 0.02],
        color: primaryColor,
        material: bodyMat,
        bevel: 0.012,
        label: 'Cabinet Body',
      });
      const cols = w > 1.3 ? 3 : w > 0.8 ? 2 : 1;
      const rows = cat.includes('dresser') || cat.includes('nightstand') ? Math.max(2, Math.round(bodyH / 0.24)) : 1;
      const cellW = (w - 0.06) / cols;
      const cellH = (bodyH - 0.06) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = -(w - 0.06) / 2 + cellW * (c + 0.5);
          const cy = legH + 0.03 + cellH * (r + 0.5);
          parts.push({
            type: 'rounded_box',
            position: [cx, cy, d / 2 - 0.005],
            size: [cellW - 0.018, cellH - 0.018, 0.022],
            color: primaryColor,
            material: bodyMat,
            bevel: 0.005,
            label: 'Front Panel',
          });
          // Brass/black handle
          parts.push({
            type: 'cylinder',
            position: [cx, cy, d / 2 + 0.016],
            size: [0.008, 0.008, Math.min(0.12, cellW * 0.28)],
            rotation: [0, 0, rows > 1 ? Math.PI / 2 : 0],
            color: '#c9a66b',
            material: 'metal_brass',
            label: 'Handle',
          });
        }
      }
    }
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // FLOOR LAMP / TABLE LAMP
  if (cat.includes('lamp') || cat.includes('light')) {
    const shadeH = Math.min(0.36, h * 0.24);
    const shadeR = Math.min(w, d) / 2;
    const baseR = shadeR * 0.65;
    const poleH = h - shadeH * 0.7;

    parts.push({
      type: 'cylinder',
      position: [0, 0.025, 0],
      size: [baseR * 0.9, baseR, 0.05],
      color: sec,
      material: 'metal_brass',
      label: 'Lamp Base',
    });
    parts.push({
      type: 'cylinder',
      position: [0, poleH / 2 + 0.04, 0],
      size: [0.014, 0.018, poleH],
      color: sec,
      material: 'metal_brass',
      label: 'Stem',
    });
    parts.push({
      type: 'cylinder',
      position: [0, h - shadeH / 2, 0],
      size: [shadeR * 0.72, shadeR, shadeH],
      color: primaryColor,
      material: 'fabric',
      label: 'Lampshade',
    });
    parts.push({
      type: 'sphere',
      position: [0, h - shadeH * 0.55, 0],
      size: [0.08, 0.08, 0.08],
      color: '#fff3d6',
      material: 'emissive',
      label: 'Bulb Glow',
    });
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // PLANT / PLANTER
  if (cat.includes('plant') || cat.includes('tree') || cat.includes('fiddle') || cat.includes('olive')) {
    const potH = h * 0.3;
    const potR = Math.min(w, d) * 0.28;
    parts.push({
      type: 'cylinder',
      position: [0, potH / 2, 0],
      size: [potR, potR * 0.78, potH],
      color: sec === '#3b2f2f' ? '#d9cfc1' : sec,
      material: 'ceramic',
      label: 'Planter Pot',
    });
    parts.push({
      type: 'cylinder',
      position: [0, potH + h * 0.22, 0],
      size: [0.018, 0.028, h * 0.45],
      color: '#5c4033',
      material: 'wood_walnut',
      label: 'Trunk',
    });
    // Organic foliage cluster
    const crownY = h * 0.7;
    const r = Math.min(w, d) * 0.28;
    const offsets: [number, number, number, number][] = [
      [0, crownY + r * 0.3, 0, r * 1.05],
      [r * 0.55, crownY - r * 0.1, r * 0.35, r * 0.8],
      [-r * 0.55, crownY, -r * 0.25, r * 0.85],
      [r * 0.2, crownY - r * 0.2, -r * 0.55, r * 0.78],
      [-r * 0.3, crownY + r * 0.15, r * 0.5, r * 0.75],
    ];
    offsets.forEach(([ox, oy, oz, rad], idx) => {
      parts.push({
        type: 'sphere',
        position: [ox, oy, oz],
        size: [rad * 2, rad * 1.7, rad * 2],
        color: idx % 2 === 0 ? primaryColor : '#3e6340',
        material: 'matte',
        label: `Foliage ${idx + 1}`,
      });
    });
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // OTTOMAN / POUF / BENCH
  if (cat.includes('ottoman') || cat.includes('pouf') || cat.includes('bench')) {
    const uphMat = guessMaterial(opts.material, 'fabric');
    const legH = cat.includes('pouf') ? 0.02 : Math.min(0.18, h * 0.38);
    if (legH > 0.05) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          parts.push({
            type: 'cylinder',
            position: [sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08)],
            size: [0.022, 0.015, legH],
            color: sec,
            material: 'wood_walnut',
            label: 'Leg',
          });
        }
      }
    }
    parts.push({
      type: 'rounded_box',
      position: [0, legH + (h - legH) / 2, 0],
      size: [w, h - legH, d],
      color: primaryColor,
      material: uphMat,
      bevel: Math.min(0.06, (h - legH) * 0.3),
      label: 'Cushion Top',
    });
    return { parts, boundingBox: { width: w, depth: d, height: h } };
  }

  // RUG
  if (cat.includes('rug') || cat.includes('carpet')) {
    parts.push({
      type: 'rounded_box',
      position: [0, Math.max(0.012, h) / 2, 0],
      size: [w, Math.max(0.012, h), d],
      color: primaryColor,
      material: 'fabric',
      bevel: 0.004,
      label: 'Rug',
    });
    return { parts, boundingBox: { width: w, depth: d, height: Math.max(0.015, h) } };
  }

  // DEFAULT DESIGNER OBJECT (Sculpted modern furniture piece)
  const mat = guessMaterial(opts.material, 'matte');
  parts.push({
    type: 'rounded_box',
    position: [0, h / 2, 0],
    size: [w, h, d],
    color: primaryColor,
    material: mat,
    bevel: Math.min(0.03, Math.min(w, h, d) * 0.1),
    label: 'Main Body',
  });
  return { parts, boundingBox: { width: w, depth: d, height: h } };
}

const VALID_TYPES = new Set([
  'box',
  'rounded_box',
  'cylinder',
  'sphere',
  'capsule',
  'torus',
  'cone',
  'cushion',
  'lathe',
  'extrude_profile',
  'tube',
  'loft',
]);
const VALID_MATERIALS = new Set<PartMaterialType>([
  'fabric', 'velvet', 'leather', 'wood_oak', 'wood_walnut', 'wood_dark', 'wood_white',
  'metal_brass', 'metal_black', 'metal_chrome', 'glass', 'marble', 'ceramic', 'rattan',
  'matte', 'emissive', 'screen',
]);

export function sanitizeAndNormalizeBlueprint(
  rawParts: unknown,
  targetDims: { width: number; depth: number; height: number },
  fallbackOpts: TemplateOpts
): ProceduralBlueprint {
  if (!Array.isArray(rawParts) || rawParts.length === 0) {
    return buildCategoryBlueprint(fallbackOpts);
  }

  const cleaned: PrimitivePart[] = [];
  for (const item of rawParts.slice(0, 56)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const type =
      typeof p.type === 'string' && VALID_TYPES.has(p.type)
        ? (p.type as PrimitivePart['type'])
        : 'rounded_box';
    const pos =
      Array.isArray(p.position) && p.position.length === 3
        ? (p.position.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) as [number, number, number])
        : ([0, targetDims.height / 2, 0] as [number, number, number]);
    const size =
      Array.isArray(p.size) && p.size.length === 3
        ? (p.size.map((v) =>
            Math.max(0.005, Math.min(10, Number.isFinite(Number(v)) ? Math.abs(Number(v)) : 0.1))
          ) as [number, number, number])
        : ([0.2, 0.2, 0.2] as [number, number, number]);
    const rotation =
      Array.isArray(p.rotation) && p.rotation.length === 3
        ? (p.rotation.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) as [number, number, number])
        : undefined;
    const color =
      typeof p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color.trim())
        ? p.color.trim()
        : fallbackOpts.primaryColor;
    const material =
      typeof p.material === 'string' && VALID_MATERIALS.has(p.material as PartMaterialType)
        ? (p.material as PartMaterialType)
        : 'matte';
    const bevel =
      typeof p.bevel === 'number' && Number.isFinite(p.bevel)
        ? Math.max(0, Math.min(0.15, p.bevel))
        : undefined;

    const part: PrimitivePart = {
      type,
      position: pos,
      size,
      rotation,
      color,
      material,
      bevel,
      label: typeof p.label === 'string' ? p.label : undefined,
    };

    if (type === 'cushion') {
      if (typeof p.puff === 'number' && Number.isFinite(p.puff)) {
        part.puff = Math.max(0.04, Math.min(0.45, p.puff));
      }
      if (Array.isArray(p.tufts) && p.tufts.length === 2) {
        part.tufts = [
          Math.max(1, Math.min(6, Math.round(Number(p.tufts[0]) || 2))),
          Math.max(1, Math.min(4, Math.round(Number(p.tufts[1]) || 2))),
        ];
      }
      if (typeof p.channels === 'number' && Number.isFinite(p.channels)) {
        part.channels = Math.max(2, Math.min(14, Math.round(p.channels)));
      }
      if (typeof p.curveAngle === 'number' && Number.isFinite(p.curveAngle)) {
        part.curveAngle = Math.max(-2.6, Math.min(2.6, p.curveAngle));
      }
    }

    if ((type === 'lathe' || type === 'extrude_profile') && Array.isArray(p.profile2D)) {
      const pts = p.profile2D
        .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2)
        .map((pt) => [Number(pt[0]) || 0, Number(pt[1]) || 0] as [number, number]);
      if (pts.length >= 3) {
        part.profile2D = pts;
        if (type === 'extrude_profile') {
          part.extrudeDepth = Math.max(0.01, Math.min(3, Number(p.extrudeDepth) || size[2] || 0.08));
        }
      } else {
        part.type = 'rounded_box';
      }
    }

    if (type === 'tube' && Array.isArray(p.curve3D)) {
      const pts = p.curve3D
        .filter((pt): pt is [number, number, number] => Array.isArray(pt) && pt.length >= 3)
        .map((pt) => [Number(pt[0]) || 0, Number(pt[1]) || 0, Number(pt[2]) || 0] as [number, number, number]);
      if (pts.length >= 2) {
        part.curve3D = pts;
        part.tubeRadius = Math.max(0.004, Math.min(0.15, Number(p.tubeRadius) || 0.016));
      } else {
        part.type = 'cylinder';
      }
    }

    if (type === 'loft' && Array.isArray(p.loftSections)) {
      const secs = p.loftSections
        .filter((s) => s && typeof s === 'object')
        .map((s) => {
          const obj = s as Record<string, unknown>;
          return {
            y: Number(obj.y) || 0,
            rx: Math.max(0.01, Math.min(3, Math.abs(Number(obj.rx) || 0.2))),
            rz: Math.max(0.01, Math.min(3, Math.abs(Number(obj.rz) || 0.2))),
            squareness:
              typeof obj.squareness === 'number'
                ? Math.max(0, Math.min(1, obj.squareness))
                : 0.35,
            offsetX: Number(obj.offsetX) || 0,
            offsetZ: Number(obj.offsetZ) || 0,
          };
        })
        .sort((a, b) => a.y - b.y);
      if (secs.length >= 2) {
        part.loftSections = secs;
      } else {
        part.type = 'rounded_box';
      }
    }

    cleaned.push(part);
  }

  if (cleaned.length < 2) {
    return buildCategoryBlueprint(fallbackOpts);
  }

  // Compute raw bounding box accurately across ALL primitive & smooth mesh types!
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (const part of cleaned) {
    if (part.type === 'tube' && part.curve3D) {
      const r = part.tubeRadius || 0.016;
      for (const pt of part.curve3D) {
        minX = Math.min(minX, part.position[0] + pt[0] - r);
        maxX = Math.max(maxX, part.position[0] + pt[0] + r);
        minY = Math.min(minY, part.position[1] + pt[1] - r);
        maxY = Math.max(maxY, part.position[1] + pt[1] + r);
        minZ = Math.min(minZ, part.position[2] + pt[2] - r);
        maxZ = Math.max(maxZ, part.position[2] + pt[2] + r);
      }
      continue;
    }
    if (part.type === 'lathe' && part.profile2D) {
      let maxR = 0.05;
      for (const [r, y] of part.profile2D) {
        maxR = Math.max(maxR, Math.abs(r));
        minY = Math.min(minY, part.position[1] + y);
        maxY = Math.max(maxY, part.position[1] + y);
      }
      minX = Math.min(minX, part.position[0] - maxR);
      maxX = Math.max(maxX, part.position[0] + maxR);
      minZ = Math.min(minZ, part.position[2] - maxR);
      maxZ = Math.max(maxZ, part.position[2] + maxR);
      continue;
    }
    if (part.type === 'extrude_profile' && part.profile2D) {
      const hd = (part.extrudeDepth || 0.08) / 2;
      for (const [x, y] of part.profile2D) {
        minX = Math.min(minX, part.position[0] + x);
        maxX = Math.max(maxX, part.position[0] + x);
        minY = Math.min(minY, part.position[1] + y);
        maxY = Math.max(maxY, part.position[1] + y);
      }
      minZ = Math.min(minZ, part.position[2] - hd);
      maxZ = Math.max(maxZ, part.position[2] + hd);
      continue;
    }
    if (part.type === 'loft' && part.loftSections) {
      for (const s of part.loftSections) {
        minX = Math.min(minX, part.position[0] + (s.offsetX || 0) - s.rx);
        maxX = Math.max(maxX, part.position[0] + (s.offsetX || 0) + s.rx);
        minY = Math.min(minY, part.position[1] + s.y);
        maxY = Math.max(maxY, part.position[1] + s.y);
        minZ = Math.min(minZ, part.position[2] + (s.offsetZ || 0) - s.rz);
        maxZ = Math.max(maxZ, part.position[2] + (s.offsetZ || 0) + s.rz);
      }
      continue;
    }

    let hx = part.size[0] / 2;
    let hy = part.size[1] / 2;
    let hz = part.size[2] / 2;
    if (part.type === 'cylinder' || part.type === 'cone') {
      const r = Math.max(part.size[0], part.size[1]);
      hx = r;
      hy = part.size[2] / 2;
      hz = r;
    } else if (part.type === 'capsule') {
      hx = part.size[0];
      hy = part.size[1] / 2 + part.size[0];
      hz = part.size[0];
    } else if (part.type === 'torus') {
      hx = part.size[0] + part.size[1];
      hy = part.size[0] + part.size[1];
      hz = part.size[1];
    }
    minX = Math.min(minX, part.position[0] - hx);
    maxX = Math.max(maxX, part.position[0] + hx);
    minY = Math.min(minY, part.position[1] - hy);
    maxY = Math.max(maxY, part.position[1] + hy);
    minZ = Math.min(minZ, part.position[2] - hz);
    maxZ = Math.max(maxZ, part.position[2] + hz);
  }

  const rawW = Math.max(0.05, maxX - minX);
  const rawH = Math.max(0.05, maxY - minY);
  const rawD = Math.max(0.05, maxZ - minZ);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  const sx = targetDims.width / rawW;
  const sy = targetDims.height / rawH;
  const sz = targetDims.depth / rawD;

  // Normalize position & scale cleanly to target dimensions while grounding bottom at y=0
  const normalized: PrimitivePart[] = cleaned.map((part) => {
    const newPos: [number, number, number] = [
      Number(((part.position[0] - cx) * sx).toFixed(4)),
      Number(((part.position[1] - minY) * sy).toFixed(4)),
      Number(((part.position[2] - cz) * sz).toFixed(4)),
    ];

    if (part.type === 'tube' && part.curve3D) {
      return {
        ...part,
        position: newPos,
        curve3D: part.curve3D.map(
          ([x, y, z]) =>
            [Number((x * sx).toFixed(4)), Number((y * sy).toFixed(4)), Number((z * sz).toFixed(4))] as [
              number,
              number,
              number,
            ]
        ),
        tubeRadius: Number(((part.tubeRadius || 0.016) * ((sx + sz) / 2)).toFixed(4)),
      };
    }
    if (part.type === 'lathe' && part.profile2D) {
      const rScale = (sx + sz) / 2;
      return {
        ...part,
        position: newPos,
        profile2D: part.profile2D.map(
          ([r, y]) => [Number((r * rScale).toFixed(4)), Number((y * sy).toFixed(4))] as [number, number]
        ),
      };
    }
    if (part.type === 'extrude_profile' && part.profile2D) {
      return {
        ...part,
        position: newPos,
        profile2D: part.profile2D.map(
          ([x, y]) => [Number((x * sx).toFixed(4)), Number((y * sy).toFixed(4))] as [number, number]
        ),
        extrudeDepth: Number(((part.extrudeDepth || 0.08) * sz).toFixed(4)),
      };
    }
    if (part.type === 'loft' && part.loftSections) {
      return {
        ...part,
        position: newPos,
        loftSections: part.loftSections.map((s) => ({
          ...s,
          y: Number((s.y * sy).toFixed(4)),
          rx: Number((s.rx * sx).toFixed(4)),
          rz: Number((s.rz * sz).toFixed(4)),
          offsetX: Number(((s.offsetX || 0) * sx).toFixed(4)),
          offsetZ: Number(((s.offsetZ || 0) * sz).toFixed(4)),
        })),
      };
    }

    let newSize: [number, number, number];
    if (part.type === 'cylinder' || part.type === 'cone') {
      const rScale = (sx + sz) / 2;
      newSize = [
        Number((part.size[0] * rScale).toFixed(4)),
        Number((part.size[1] * rScale).toFixed(4)),
        Number((part.size[2] * sy).toFixed(4)),
      ];
    } else if (part.type === 'capsule') {
      const rScale = (sx + sz) / 2;
      newSize = [
        Number((part.size[0] * rScale).toFixed(4)),
        Number((part.size[1] * sy).toFixed(4)),
        0,
      ];
    } else if (part.type === 'torus') {
      const rScale = (sx + sy) / 2;
      newSize = [
        Number((part.size[0] * rScale).toFixed(4)),
        Number((part.size[1] * rScale).toFixed(4)),
        part.size[2],
      ];
    } else {
      newSize = [
        Number((part.size[0] * sx).toFixed(4)),
        Number((part.size[1] * sy).toFixed(4)),
        Number((part.size[2] * sz).toFixed(4)),
      ];
    }
    return {
      ...part,
      position: newPos,
      size: newSize,
    };
  });

  return {
    parts: normalized,
    boundingBox: {
      width: targetDims.width,
      depth: targetDims.depth,
      height: targetDims.height,
    },
  };
}
