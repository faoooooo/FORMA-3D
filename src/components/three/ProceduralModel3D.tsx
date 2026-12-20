import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import type {
  LoftSection,
  PartMaterialType,
  PrimitivePart,
  ProceduralBlueprint,
} from '../../../shared/types';

interface MaterialProps {
  color: string;
  material: PartMaterialType;
}

const PartMaterial: React.FC<MaterialProps> = ({ color, material }) => {
  switch (material) {
    case 'velvet':
      return <meshPhysicalMaterial color={color} roughness={0.84} sheen={0.75} sheenRoughness={0.58} />;
    case 'fabric':
    case 'rattan':
      return <meshStandardMaterial color={color} roughness={0.91} metalness={0.0} />;
    case 'leather':
      return <meshPhysicalMaterial color={color} roughness={0.38} metalness={0.04} clearcoat={0.28} />;
    case 'wood_oak':
    case 'wood_walnut':
    case 'wood_dark':
    case 'wood_white':
      return <meshStandardMaterial color={color} roughness={0.48} metalness={0.04} />;
    case 'metal_brass':
      return <meshStandardMaterial color={color} roughness={0.24} metalness={0.86} />;
    case 'metal_chrome':
      return <meshStandardMaterial color={color} roughness={0.12} metalness={0.95} />;
    case 'metal_black':
      return <meshStandardMaterial color={color} roughness={0.36} metalness={0.74} />;
    case 'glass':
      return (
        <meshPhysicalMaterial
          color={color}
          roughness={0.06}
          metalness={0.05}
          transmission={0.72}
          transparent
          opacity={0.48}
        />
      );
    case 'marble':
      return <meshPhysicalMaterial color={color} roughness={0.18} metalness={0.06} clearcoat={0.5} />;
    case 'ceramic':
      return <meshPhysicalMaterial color={color} roughness={0.26} metalness={0.02} clearcoat={0.45} />;
    case 'emissive':
      return (
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={1.6}
          roughness={0.2}
        />
      );
    case 'screen':
      return <meshPhysicalMaterial color={color} roughness={0.08} metalness={0.3} clearcoat={0.9} />;
    default:
      return <meshStandardMaterial color={color} roughness={0.72} metalness={0.05} />;
  }
};

// =========================================================================
// 1. HIGH-POLY SCULPTED UPHOLSTERY CUSHION MESH (puff + tufts + channels + curve wrap)
// =========================================================================
function buildSculptedCushionGeometry(part: PrimitivePart): THREE.BufferGeometry {
  const [w, h, d] = part.size;
  const segX = 28;
  const segY = 18;
  const segZ = 24;
  const geo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = geo.attributes.position;

  const puff = part.puff ?? 0.22;
  const tufts = part.tufts;
  const channels = part.channels;
  const curveAngle = part.curveAngle ?? 0;

  const hw = Math.max(0.001, w / 2);
  const hh = Math.max(0.001, h / 2);
  const hd = Math.max(0.001, d / 2);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / hw; // -1..1
    const ny = y / hh; // -1..1
    const nz = z / hd; // -1..1

    // Smooth pillow superellipsoid corner rounding + crown puff
    const edgeFadeX = Math.cos((nx * Math.PI) / 2);
    const edgeFadeY = Math.cos((ny * Math.PI) / 2);
    const edgeFadeZ = Math.cos((nz * Math.PI) / 2);

    const rSq = nx * nx + ny * ny + nz * nz;
    if (rSq > 1.0) {
      // Gently round box corners into plush upholstered curves
      const soften = 1 - 0.16 * Math.min(1, (rSq - 1) / 2);
      x *= soften;
      y *= soften;
      z *= soften;
    }

    // Crown inflation on top/bottom and front/back faces
    y += Math.sign(ny || 1) * Math.pow(Math.abs(ny), 0.7) * edgeFadeX * edgeFadeZ * hh * puff;
    z += Math.sign(nz || 1) * Math.pow(Math.abs(nz), 0.7) * edgeFadeX * edgeFadeY * hd * puff;
    x += Math.sign(nx || 1) * Math.pow(Math.abs(nx), 0.7) * edgeFadeY * edgeFadeZ * hw * (puff * 0.45);

    // Optional vertical channel tufting flutes (front & top face)
    if (channels && channels >= 2 && (nz > 0.25 || ny > 0.25)) {
      const u = (nx + 1) / 2; // 0..1
      const wave = Math.abs(Math.sin(u * channels * Math.PI));
      const ribDepth = Math.min(hd, hh) * 0.14;
      if (nz > 0.25) z -= (1 - wave) * ribDepth * edgeFadeY;
      if (ny > 0.25) y -= (1 - wave) * ribDepth * edgeFadeZ;
    }

    // Optional button tufting dimples (e.g. [2, 2] for 4 deep upholstered tufts!)
    if (tufts && (nz > 0.2 || ny > 0.2)) {
      const [cols, rows] = tufts;
      let dimple = 0;
      for (let c = 0; c < cols; c++) {
        const tx = -0.62 + (cols > 1 ? (1.24 * c) / (cols - 1) : 0.62);
        for (let r = 0; r < rows; r++) {
          const ty = -0.5 + (rows > 1 ? (1.0 * r) / (rows - 1) : 0.5);
          // Apply tufts on whichever face is larger (front Z for backrests, top Y for seats)
          const dx = nx - tx;
          const dy = h >= d ? ny - ty : nz - ty;
          const dist2 = dx * dx + dy * dy;
          dimple = Math.max(dimple, Math.exp(-dist2 * 18));
        }
      }
      if (h >= d && nz > 0.2) {
        z -= dimple * hd * 0.36;
      } else if (d > h && ny > 0.2) {
        y -= dimple * hh * 0.36;
      }
    }

    // Optional smooth horizontal wrap curvature (for barrel chairs & curved sofas!)
    if (Math.abs(curveAngle) > 0.05) {
      const radius = w / curveAngle;
      const theta = (x / hw) * (curveAngle / 2);
      const rEff = radius - z;
      x = Math.sin(theta) * rEff;
      z = radius - Math.cos(theta) * rEff;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

// =========================================================================
// 2. SMOOTH LATHE REVOLVED MESH (pedestals, lamps, bowls, tulip bases, turned legs)
// =========================================================================
function buildLatheGeometry(part: PrimitivePart): THREE.BufferGeometry {
  const pts = (part.profile2D || [
    [0.15, 0],
    [0.06, 0.2],
    [0.2, 0.4],
  ]).map(([r, y]) => new THREE.Vector2(Math.max(0.002, Math.abs(r)), y));

  // Resample smoothly with SplineCurve for crisp curved silhouette
  const curve = new THREE.SplineCurve(pts);
  const smoothPts = curve.getPoints(Math.max(24, pts.length * 6));
  const geo = new THREE.LatheGeometry(smoothPts, 48);
  geo.computeVertexNormals();
  return geo;
}

// =========================================================================
// 3. SMOOTH BEVELED SPLINE EXTRUSION MESH (curved arms, arches, bentwood shells)
// =========================================================================
function buildExtrudeProfileGeometry(part: PrimitivePart): THREE.BufferGeometry {
  const raw = part.profile2D || [
    [-0.2, -0.2],
    [0.2, -0.2],
    [0.2, 0.2],
    [-0.2, 0.2],
  ];
  const vecs = raw.map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape();
  shape.moveTo(vecs[0].x, vecs[0].y);
  if (vecs.length >= 4) {
    shape.splineThru([...vecs.slice(1), vecs[0]]);
  } else {
    for (let i = 1; i < vecs.length; i++) shape.lineTo(vecs[i].x, vecs[i].y);
    shape.closePath();
  }

  const depth = Math.max(0.01, part.extrudeDepth || part.size[2] || 0.08);
  const bevel = Math.min(part.bevel ?? 0.014, depth * 0.35);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0.002,
    bevelSegments: 6,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 24,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

// =========================================================================
// 4. SMOOTH 3D TUBE CURVE MESH (swivel stars, cantilevered frames, arched lamps)
// =========================================================================
function buildTubeGeometry(part: PrimitivePart): THREE.BufferGeometry {
  const pts = (part.curve3D || [
    [0, 0, 0],
    [0, 0.3, 0],
  ]).map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts);
  const radius = Math.max(0.004, part.tubeRadius || 0.016);
  const geo = new THREE.TubeGeometry(curve, 36, radius, 14, false);
  geo.computeVertexNormals();
  return geo;
}

// =========================================================================
// 5. SMOOTH ORGANIC MULTI-SECTION LOFT MESH (sculpted chair shells, bases, poufs)
// =========================================================================
function buildLoftGeometry(sections: LoftSection[]): THREE.BufferGeometry {
  const ringSegs = 40;
  // Interpolate intermediate rings along Y for buttery-smooth vertical curvature
  const interpSteps = Math.max(16, (sections.length - 1) * 6);
  const rings: Array<Array<[number, number, number]>> = [];

  const yCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.y)));
  const rxCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.rx)));
  const rzCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.rz)));
  const sqCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.squareness ?? 0.35)));
  const oxCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.offsetX ?? 0)));
  const ozCurve = new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, s.offsetZ ?? 0)));

  for (let s = 0; s <= interpSteps; s++) {
    const t = s / interpSteps;
    const y = yCurve.getPoint(t).y;
    const rx = Math.max(0.005, rxCurve.getPoint(t).y);
    const rz = Math.max(0.005, rzCurve.getPoint(t).y);
    const sq = Math.max(0, Math.min(0.92, sqCurve.getPoint(t).y));
    const ox = oxCurve.getPoint(t).y;
    const oz = ozCurve.getPoint(t).y;
    // Superellipse exponent: 1.0 = ellipse, 0.35 = rounded rectangle
    const exp = 1.0 - sq * 0.65;

    const ring: Array<[number, number, number]> = [];
    for (let a = 0; a < ringSegs; a++) {
      const ang = (a / ringSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const px = ox + Math.sign(ca) * Math.pow(Math.abs(ca), exp) * rx;
      const pz = oz + Math.sign(sa) * Math.pow(Math.abs(sa), exp) * rz;
      ring.push([px, y, pz]);
    }
    rings.push(ring);
  }

  const positions: number[] = [];
  const indices: number[] = [];

  for (const ring of rings) {
    for (const [x, y, z] of ring) {
      positions.push(x, y, z);
    }
  }

  // Side faces
  for (let r = 0; r < rings.length - 1; r++) {
    for (let a = 0; a < ringSegs; a++) {
      const nextA = (a + 1) % ringSegs;
      const i0 = r * ringSegs + a;
      const i1 = r * ringSegs + nextA;
      const i2 = (r + 1) * ringSegs + nextA;
      const i3 = (r + 1) * ringSegs + a;
      indices.push(i0, i1, i2, i0, i2, i3);
    }
  }

  // Bottom cap
  const botCenterIdx = positions.length / 3;
  const botSec = sections[0];
  positions.push(botSec.offsetX ?? 0, botSec.y, botSec.offsetZ ?? 0);
  for (let a = 0; a < ringSegs; a++) {
    const nextA = (a + 1) % ringSegs;
    indices.push(botCenterIdx, nextA, a);
  }

  // Top cap
  const topCenterIdx = positions.length / 3;
  const topSec = sections[sections.length - 1];
  const topRingStart = (rings.length - 1) * ringSegs;
  positions.push(topSec.offsetX ?? 0, topSec.y, topSec.offsetZ ?? 0);
  for (let a = 0; a < ringSegs; a++) {
    const nextA = (a + 1) % ringSegs;
    indices.push(topCenterIdx, topRingStart + a, topRingStart + nextA);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const CustomBufferPart: React.FC<{ part: PrimitivePart }> = ({ part }) => {
  const rot: [number, number, number] = part.rotation ?? [0, 0, 0];

  const geo = useMemo(() => {
    if (part.type === 'cushion') return buildSculptedCushionGeometry(part);
    if (part.type === 'lathe') return buildLatheGeometry(part);
    if (part.type === 'extrude_profile') return buildExtrudeProfileGeometry(part);
    if (part.type === 'tube') return buildTubeGeometry(part);
    if (part.type === 'loft' && part.loftSections) return buildLoftGeometry(part.loftSections);
    return new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]);
  }, [part]);

  useEffect(() => {
    return () => geo.dispose();
  }, [geo]);

  return (
    <mesh geometry={geo} position={part.position} rotation={rot} castShadow receiveShadow>
      <PartMaterial color={part.color} material={part.material} />
    </mesh>
  );
};

const PrimitiveMesh: React.FC<{ part: PrimitivePart }> = ({ part }) => {
  const rot: [number, number, number] = part.rotation ?? [0, 0, 0];

  if (
    part.type === 'cushion' ||
    part.type === 'lathe' ||
    part.type === 'extrude_profile' ||
    part.type === 'tube' ||
    part.type === 'loft'
  ) {
    return <CustomBufferPart part={part} />;
  }

  if (part.type === 'rounded_box') {
    const [w, h, d] = part.size;
    const bevel = Math.min(part.bevel ?? 0.02, Math.min(w, h, d) * 0.42);
    return (
      <RoundedBox
        args={[w, h, d]}
        radius={bevel}
        smoothness={4}
        position={part.position}
        rotation={rot}
        castShadow
        receiveShadow
      >
        <PartMaterial color={part.color} material={part.material} />
      </RoundedBox>
    );
  }

  if (part.type === 'cylinder') {
    const [rTop, rBot, h] = part.size;
    return (
      <mesh position={part.position} rotation={rot} castShadow receiveShadow>
        <cylinderGeometry args={[rTop, rBot, h, 28]} />
        <PartMaterial color={part.color} material={part.material} />
      </mesh>
    );
  }

  if (part.type === 'cone') {
    const [rTop, rBot, h] = part.size;
    return (
      <mesh position={part.position} rotation={rot} castShadow receiveShadow>
        <cylinderGeometry args={[Math.min(rTop, 0.002), rBot, h, 28]} />
        <PartMaterial color={part.color} material={part.material} />
      </mesh>
    );
  }

  if (part.type === 'sphere') {
    const [sx, sy, sz] = part.size;
    return (
      <mesh
        position={part.position}
        rotation={rot}
        scale={[sx / 2, sy / 2, sz / 2]}
        castShadow
        receiveShadow
      >
        <sphereGeometry args={[1, 28, 20]} />
        <PartMaterial color={part.color} material={part.material} />
      </mesh>
    );
  }

  if (part.type === 'capsule') {
    const [r, len] = part.size;
    return (
      <mesh position={part.position} rotation={rot} castShadow receiveShadow>
        <capsuleGeometry args={[r, Math.max(0.01, len), 10, 20]} />
        <PartMaterial color={part.color} material={part.material} />
      </mesh>
    );
  }

  if (part.type === 'torus') {
    const [r, tube, arcDeg] = part.size;
    const arc = arcDeg && arcDeg > 0 && arcDeg <= 360 ? (arcDeg * Math.PI) / 180 : Math.PI * 2;
    return (
      <mesh position={part.position} rotation={rot} castShadow receiveShadow>
        <torusGeometry args={[r, Math.max(0.005, tube), 16, 36, arc]} />
        <PartMaterial color={part.color} material={part.material} />
      </mesh>
    );
  }

  const [w, h, d] = part.size;
  return (
    <mesh position={part.position} rotation={rot} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
      <PartMaterial color={part.color} material={part.material} />
    </mesh>
  );
};

interface ProceduralModel3DProps {
  blueprint: ProceduralBlueprint;
  targetDimensions?: { width: number; depth: number; height: number };
}

export const ProceduralModel3D: React.FC<ProceduralModel3DProps> = ({
  blueprint,
  targetDimensions,
}) => {
  const scale = useMemo<[number, number, number]>(() => {
    if (!targetDimensions) return [1, 1, 1];
    const bw = blueprint.boundingBox.width || 1;
    const bh = blueprint.boundingBox.height || 1;
    const bd = blueprint.boundingBox.depth || 1;
    return [
      targetDimensions.width / bw,
      targetDimensions.height / bh,
      targetDimensions.depth / bd,
    ];
  }, [blueprint.boundingBox, targetDimensions]);

  return (
    <group scale={scale}>
      {blueprint.parts.map((part, idx) => (
        <PrimitiveMesh key={`${part.label || part.type}-${idx}`} part={part} />
      ))}
    </group>
  );
};

// Lightweight client-side fallback blueprint builder (uses sculpted cushions!)
export function buildClientFallbackBlueprint(
  subtype: string,
  dims: { width: number; depth: number; height: number },
  primaryColor: string,
  secondaryColor = '#5c4330'
): ProceduralBlueprint {
  const { width: w, depth: d, height: h } = dims;
  const s = subtype.toLowerCase();
  const parts: PrimitivePart[] = [];

  if (s.includes('sofa')) {
    const legH = 0.14;
    const baseH = 0.16;
    const seatH = 0.16;
    const armW = 0.18;
    const backD = 0.19;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * (w / 2 - 0.12), legH / 2, sz * (d / 2 - 0.12)],
          size: [0.026, 0.017, legH],
          color: secondaryColor,
          material: 'wood_walnut',
        });
      }
    }
    parts.push({
      type: 'rounded_box',
      position: [0, legH + baseH / 2, 0],
      size: [w - 0.02, baseH, d - 0.04],
      color: primaryColor,
      material: 'fabric',
      bevel: 0.03,
    });
    for (const sx of [-1, 1]) {
      parts.push({
        type: 'cushion',
        position: [sx * (w / 2 - armW / 2), legH + 0.26, 0.02],
        size: [armW, 0.48, d - 0.04],
        color: primaryColor,
        material: 'fabric',
        puff: 0.14,
      });
    }
    parts.push({
      type: 'cushion',
      position: [0, legH + (h - legH) / 2, -d / 2 + backD / 2],
      size: [w - 0.02, h - legH, backD],
      color: primaryColor,
      material: 'fabric',
      puff: 0.12,
    });
    const innerW = w - armW * 2 - 0.02;
    const count = 3;
    const cw = innerW / count;
    for (let i = 0; i < count; i++) {
      const cx = -innerW / 2 + cw * (i + 0.5);
      parts.push({
        type: 'cushion',
        position: [cx, legH + baseH + seatH / 2 - 0.01, backD / 2],
        size: [cw - 0.02, seatH, d - backD - 0.02],
        color: primaryColor,
        material: 'fabric',
        puff: 0.24,
      });
      parts.push({
        type: 'cushion',
        position: [cx, legH + baseH + seatH + 0.18, -d / 2 + backD + 0.07],
        size: [cw - 0.03, 0.36, 0.16],
        rotation: [-0.14, 0, 0],
        color: primaryColor,
        material: 'fabric',
        puff: 0.28,
      });
    }
    parts.push({
      type: 'cushion',
      position: [-innerW / 2 + 0.16, legH + baseH + seatH + 0.16, -d / 2 + backD + 0.17],
      size: [0.34, 0.34, 0.11],
      rotation: [-0.2, 0.35, -0.1],
      color: '#a45d41',
      material: 'velvet',
      puff: 0.35,
    });
    return { parts, boundingBox: dims };
  }

  if (s.includes('coffee_table') || s.includes('table')) {
    const topH = 0.042;
    const legH = h - topH;
    parts.push({
      type: 'rounded_box',
      position: [0, h - topH / 2, 0],
      size: [w, topH, d],
      color: primaryColor,
      material: 'wood_walnut',
      bevel: 0.012,
    });
    parts.push({
      type: 'rounded_box',
      position: [0, legH * 0.34, 0],
      size: [w - 0.16, 0.024, d - 0.16],
      color: primaryColor,
      material: 'wood_walnut',
      bevel: 0.008,
    });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push({
          type: 'cylinder',
          position: [sx * (w / 2 - 0.09), legH / 2, sz * (d / 2 - 0.09)],
          size: [0.024, 0.017, legH],
          color: secondaryColor,
          material: 'wood_walnut',
        });
      }
    }
    return { parts, boundingBox: dims };
  }

  parts.push({
    type: 'cushion',
    position: [0, h / 2, 0],
    size: [w, h, d],
    color: primaryColor,
    material: 'matte',
    puff: 0.18,
  });
  return { parts, boundingBox: dims };
}
