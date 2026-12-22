import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Grid, useGLTF } from '@react-three/drei';
import type {
  OutsideEnvironmentPreset,
  SceneryConfig,
  ScenerySeason,
  SceneryWeather,
} from '../../../shared/types';
import { computeTimeOfDayLighting, resolveScenery } from '../../lib/timeOfDay';
import {
  createDisplacedFoliageGeo,
  createGroundPBR,
  createLowPolyHillBumpTexture,
} from '../../lib/architecturalPBR';
import { RealisticTreeGLB, type AutumnTone, type TreeSpecies } from './RealisticTreeGLB';

const MOUNTAIN_URL = '/assets/mountains/mountain.glb';
const CITY_URL = '/assets/city/city_buildings.glb';
const CITY_ALT_URL = '/assets/city/city_buildings_alt.glb';
try {
  useGLTF.preload(MOUNTAIN_URL);
  useGLTF.preload(CITY_URL);
} catch {
  // ignore outside browser
}

interface RoomClearanceBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface OutsideEnvironment3DProps {
  preset: OutsideEnvironmentPreset;
  scenery?: SceneryConfig;
  theme: 'dark' | 'light';
  sunAzimuth: number;
  sunElevation: number;
  timeOfDay?: number;
  roomFootprints?: RoomClearanceBox[]; // Auto-placed scenery trees disappear within 20 ft (6.096m) of any room!
}

const TWENTY_FEET_M = 6.096;

function hash2D(x: number, y: number, seed = 11): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x: number, y: number, seed = 11): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4, seed = 11): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += noise2D(x * freq, y * freq, seed + i * 17) * amp;
    freq *= 2.0;
    amp *= 0.5;
  }
  return val;
}

function createSkyDomeTexture(
  top: string,
  mid: string,
  horizon: string,
  starsOpacity = 0,
  overcastAmt = 0
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, top);
  grad.addColorStop(0.42, mid);
  grad.addColorStop(0.62, horizon);
  grad.addColorStop(1, horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (overcastAmt > 0.02) {
    ctx.fillStyle = `rgba(148,163,184,${Math.min(0.68, overcastAmt * 0.62).toFixed(2)})`;
    ctx.fillRect(0, 0, 512, 512);
  }

  if (starsOpacity > 0.05 && overcastAmt < 0.5) {
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 360; i++) {
      const x = rand() * 512;
      const y = rand() * 240;
      const r = rand() > 0.85 ? 1.4 : 0.8;
      const a = (0.35 + rand() * 0.65) * starsOpacity * (1 - overcastAmt);
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _cityPlaceholder = 0;
void _cityPlaceholder;

/**
 * Organic non-circular inner start radius pushed further out for a spacious yard.
 */
function getHillInnerRadius(angle: number): number {
  return (
    30 +
    6.5 * Math.sin(angle * 3 + 0.4) +
    4.2 * Math.cos(angle * 5 - 1.1) +
    3.0 * Math.sin(angle * 2 + 2.0)
  );
}

/**
 * Shared heightfield for both the sweeping rolling hills mesh AND scenery tree/flower grounding!
 * - Starts VERY gentle & subtle right outside the yard.
 * - Progressively ramps steeper & more dramatic approaching mountain distance (~92m).
 * - Holds full undulating height past 92m all the way out to 146m.
 */
export function getRollingHillHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const rStart = getHillInnerRadius(angle);
  if (r <= rStart) return -0.05;

  // Smooth progressive ramp: very gentle near the yard -> full dramatic height near mountain distance (~92m)
  const rampLinear = THREE.MathUtils.clamp((r - rStart) / Math.max(12, 92 - rStart), 0, 1);
  const ramp = rampLinear * rampLinear * (3 - 2 * rampLinear); // smoothstep ease
  const dramaScale = THREE.MathUtils.lerp(0.14, 1.0, Math.pow(ramp, 1.25));

  const broad = fbm(x * 0.028 + 2.1, z * 0.028 - 1.6, 4, 19);
  const secondary = fbm(x * 0.062 - 4.3, z * 0.062 + 1.9, 3, 47);
  const baseElevation = ramp * 4.8; // gradually climbs & stays elevated past 92m
  const rolling = Math.max(0, broad * 7.6 + secondary * 2.8 - 1.4) * dramaScale;
  const h = baseElevation + rolling;
  return h > 0.01 ? h - 0.05 : -0.05;
}

/**
 * Builds sweeping, continuous rolling hills using exact world-space UVs so the grass PBR
 * texture tiles seamlessly from the flat yard straight up over every hill!
 * Never turns white unless `season === 'winter'`!
 */
function buildRollingHillsGeo(_season: ScenerySeason, isNight: boolean): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(18, 146, 168, 34);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getRollingHillHeight(x, z));
    // Larger world-space UV scale on hills (~2.3× larger grass tiles) so rolling terrain never looks repetitively tiled!
    uv.setXY(i, x / 840 + 0.5, z / 840 + 0.5);
  }
  uv.needsUpdate = true;

  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);

  // PURE NEUTRAL grayscale shading so multiplying by `groundPBR.map` NEVER muddies or distorts the ground color!
  // Grass stays bright grass, sand stays clean sand, concrete stays concrete, gravel stays gravel, snow stays snow.
  const tmp = new THREE.Color();
  const baseShade = isNight ? 0.85 : 1.0;

  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i);
    const ny = Math.max(0, nrm.getY(i));
    const t = THREE.MathUtils.clamp(h / 10.5, 0, 1);
    const heightShade = THREE.MathUtils.lerp(0.84, 1.02, t);
    const slopeShade = THREE.MathUtils.lerp(0.76, 1.0, THREE.MathUtils.smoothstep(ny, 0.55, 0.98));
    const v = THREE.MathUtils.clamp(heightShade * slopeShade * baseShade, 0.55, 1.02);
    tmp.setRGB(v, v, v);

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Renders the user's uploaded `low_poly_mountain_free.glb` around the distant horizon
 * with varying sizes, Y-rotations, and gentle winter brightness adjustment.
 */
const MountainRangeGLB: React.FC<{
  season: ScenerySeason;
  isNight: boolean;
  hillsEnabled: boolean;
}> = ({ season, isNight, hillsEnabled }) => {
  const { scene } = useGLTF(MOUNTAIN_URL);

  const placements = useMemo(() => {
    const out: Array<{
      x: number;
      z: number;
      targetW: number;
      targetH: number;
      rotY: number;
      y: number;
    }> = [];
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (hash2D(i, 3, 71) - 0.5) * 0.24;
      const dist = 94 + hash2D(i, 5, 79) * 24;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      const targetW = 54 + hash2D(i, 7, 83) * 32;
      const targetH = 28 + hash2D(i, 11, 89) * 22;
      // Sample around the mountain base perimeter and sink safely below the lowest slope
      // so NO mountain bottom edge ever peeks out on hills or floats when hills are OFF!
      let y = -2.2;
      if (hillsEnabled) {
        const rBase = targetW * 0.34;
        const lowest = Math.min(
          getRollingHillHeight(x, z),
          getRollingHillHeight(x + rBase, z),
          getRollingHillHeight(x - rBase, z),
          getRollingHillHeight(x, z + rBase),
          getRollingHillHeight(x, z - rBase)
        );
        y = lowest - 3.6;
      }
      out.push({
        x,
        z,
        targetW,
        targetH,
        rotY: hash2D(i, 13, 97) * Math.PI * 2,
        y,
      });
    }
    return out;
  }, [hillsEnabled]);

  const instances = useMemo(() => {
    // Normalize using TRUE world Box3 so FBX centimeter/meter transforms never blow up the scale!
    const probe = scene.clone(true);
    probe.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(probe);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const nativeW = Math.max(0.01, Math.max(size.x, size.z));
    const nativeH = Math.max(0.01, size.y);
    const nativeMinY = Number.isFinite(box.min.y) ? box.min.y : 0;

    return placements.map((p) => {
      const c = scene.clone(true);
      const sxz = p.targetW / nativeW;
      const sy = p.targetH / nativeH;
      c.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.receiveShadow = false;
        mesh.castShadow = false;
        const m = mesh.material;
        if (m instanceof THREE.MeshStandardMaterial) {
          const mc = m.clone();
          const isSnow = mc.color.r > 0.4;
          if (isSnow) {
            mc.color.set(isNight ? '#9db0c7' : '#f4f7fb');
            mc.roughness = 0.86;
          } else {
            mc.color.set(
              season === 'winter'
                ? isNight ? '#3d4756' : '#6c7685'
                : season === 'fall'
                  ? isNight ? '#28272a' : '#4a4745'
                  : isNight ? '#232933' : '#434a54'
            );
            mc.roughness = 0.94;
          }
          mc.needsUpdate = true;
          mesh.material = mc;
        }
      });
      return {
        ...p,
        obj: c,
        sxz,
        sy,
        offsetX: -center.x * sxz,
        offsetY: -nativeMinY * sy,
        offsetZ: -center.z * sxz,
      };
    });
  }, [scene, placements, season, isNight]);

  return (
    <group>
      {instances.map((m, i) => (
        <group key={i} position={[m.x, m.y, m.z]} rotation={[0, m.rotY, 0]}>
          <group position={[m.offsetX, m.offsetY, m.offsetZ]} scale={[m.sxz, m.sy, m.sxz]}>
            <primitive object={m.obj} />
          </group>
        </group>
      ))}
    </group>
  );
};

function isInsideRoofOrRoom(x: number, z: number, boxes: RoomClearanceBox[], margin = 0.45): boolean {
  for (const b of boxes) {
    if (
      x >= b.minX - margin &&
      x <= b.maxX + margin &&
      z >= b.minZ - margin &&
      z <= b.maxZ + margin
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Animated 3D Rain streaks (falling angled translucent blue-white lines — NEVER falls through roofs/rooms!).
 */
const RainEffect: React.FC<{ roomFootprints: RoomClearanceBox[] }> = ({ roomFootprints }) => {
  const ref = useRef<THREE.LineSegments>(null);
  const count = 900;

  const { geo, speeds } = useMemo(() => {
    const positions = new Float32Array(count * 6);
    const sp = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let x = (Math.random() - 0.5) * 44;
      let z = (Math.random() - 0.5) * 44;
      let guard = 0;
      while (isInsideRoofOrRoom(x, z, roomFootprints) && guard++ < 8) {
        x = (Math.random() - 0.5) * 44;
        z = (Math.random() - 0.5) * 44;
      }
      const y = Math.random() * 24;
      const idx = i * 6;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;
      positions[idx + 3] = x + 0.08;
      positions[idx + 4] = y - 0.72;
      positions[idx + 5] = z;
      sp[i] = 17 + Math.random() * 9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo: g, speeds: sp };
  }, [roomFootprints]);

  useEffect(() => () => geo.dispose(), [geo]);

  useFrame((_st, delta) => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const dt = Math.min(delta, 0.06);
    for (let i = 0; i < count; i++) {
      const idx = i * 6;
      const dy = speeds[i] * dt;
      arr[idx + 1] -= dy;
      arr[idx + 4] -= dy;
      arr[idx] += 1.4 * dt;
      arr[idx + 3] += 1.4 * dt;
      const hitRoof = arr[idx + 4] < 8.5 && isInsideRoofOrRoom(arr[idx], arr[idx + 2], roomFootprints);
      if (arr[idx + 4] < 0 || hitRoof) {
        let nx = (Math.random() - 0.5) * 44;
        let nz = (Math.random() - 0.5) * 44;
        let guard = 0;
        while (isInsideRoofOrRoom(nx, nz, roomFootprints) && guard++ < 8) {
          nx = (Math.random() - 0.5) * 44;
          nz = (Math.random() - 0.5) * 44;
        }
        const ny = 22 + Math.random() * 4;
        arr[idx] = nx;
        arr[idx + 1] = ny;
        arr[idx + 2] = nz;
        arr[idx + 3] = nx + 0.08;
        arr[idx + 4] = ny - 0.72;
        arr[idx + 5] = nz;
      }
    }
    pos.needsUpdate = true;
  });

  return (
    <lineSegments ref={ref} geometry={geo}>
      <lineBasicMaterial color="#bfd8f5" transparent opacity={0.48} />
    </lineSegments>
  );
};

const FIFTEEN_FEET_M = 4.572;

/**
 * Colorful wildflower patches rendered strictly during Spring, starting 15 ft+ out from every room.
 */
const SpringFlowerPatches: React.FC<{
  roomFootprints: RoomClearanceBox[];
  hillsEnabled: boolean;
}> = ({ roomFootprints, hillsEnabled }) => {
  const patches = useMemo(() => {
    const palette = ['#f472b6', '#fbbf24', '#fef9c3', '#c084fc', '#60a5fa', '#fb7185'];
    const out: Array<{
      x: number;
      z: number;
      rot: number;
      scale: number;
      blossoms: Array<{ ox: number; oz: number; h: number; col: string }>;
    }> = [];
    for (let i = 0; i < 48; i++) {
      const a = hash2D(i, 1, 613) * Math.PI * 2;
      const dist = 8 + hash2D(i, 2, 617) * 28;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      let tooClose = false;
      for (const box of roomFootprints) {
        const dx = Math.max(box.minX - x, 0, x - box.maxX);
        const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
        if (Math.hypot(dx, dz) < FIFTEEN_FEET_M) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const blossoms = Array.from({ length: 5 }).map((_, bi) => ({
        ox: (hash2D(i * 7 + bi, 3, 619) - 0.5) * 0.9,
        oz: (hash2D(i * 7 + bi, 4, 631) - 0.5) * 0.9,
        h: 0.14 + hash2D(i * 7 + bi, 5, 641) * 0.14,
        col: palette[(i + bi) % palette.length],
      }));
      out.push({ x, z, rot: hash2D(i, 6, 643) * Math.PI * 2, scale: 0.85 + hash2D(i, 7, 647) * 0.55, blossoms });
    }
    return out;
  }, [roomFootprints]);

  return (
    <group>
      {patches.map((p, i) => {
        const y = hillsEnabled ? Math.max(-0.02, getRollingHillHeight(p.x, p.z) - 0.02) : -0.02;
        return (
          <group key={i} position={[p.x, y, p.z]} rotation={[0, p.rot, 0]} scale={p.scale}>
            {p.blossoms.map((b, bi) => (
              <group key={bi} position={[b.ox, 0, b.oz]}>
                <mesh position={[0, b.h / 2, 0]}>
                  <cylinderGeometry args={[0.015, 0.02, b.h, 5]} />
                  <meshStandardMaterial color="#3f7d32" roughness={0.9} />
                </mesh>
                <mesh position={[0, b.h + 0.03, 0]}>
                  <dodecahedronGeometry args={[0.068, 0]} />
                  <meshStandardMaterial color={b.col} roughness={0.78} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}
    </group>
  );
};

/**
 * Animated 3D Falling Snowflakes (active only in Winter + Snow weather — NEVER falls through roofs/rooms!).
 */
const SnowEffect: React.FC<{ roomFootprints: RoomClearanceBox[] }> = ({ roomFootprints }) => {
  const count = 850;
  const { geo, speeds, drift } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const sp = new Float32Array(count);
    const dr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let x = (Math.random() - 0.5) * 48;
      let z = (Math.random() - 0.5) * 48;
      let guard = 0;
      while (isInsideRoofOrRoom(x, z, roomFootprints) && guard++ < 8) {
        x = (Math.random() - 0.5) * 48;
        z = (Math.random() - 0.5) * 48;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = Math.random() * 24;
      positions[i * 3 + 2] = z;
      sp[i] = 1.4 + Math.random() * 1.8;
      dr[i] = Math.random() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geo: g, speeds: sp, drift: dr };
  }, [roomFootprints]);

  useEffect(() => () => geo.dispose(), [geo]);

  useFrame((state, delta) => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const dt = Math.min(delta, 0.06);
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      arr[idx + 1] -= speeds[i] * dt;
      arr[idx] += Math.sin(t * 0.9 + drift[i]) * 0.85 * dt;
      arr[idx + 2] += Math.cos(t * 0.7 + drift[i]) * 0.55 * dt;
      const hitRoof = arr[idx + 1] < 8.5 && isInsideRoofOrRoom(arr[idx], arr[idx + 2], roomFootprints);
      if (arr[idx + 1] < 0 || hitRoof) {
        let nx = (Math.random() - 0.5) * 48;
        let nz = (Math.random() - 0.5) * 48;
        let guard = 0;
        while (isInsideRoofOrRoom(nx, nz, roomFootprints) && guard++ < 8) {
          nx = (Math.random() - 0.5) * 48;
          nz = (Math.random() - 0.5) * 48;
        }
        arr[idx] = nx;
        arr[idx + 1] = 22 + Math.random() * 4;
        arr[idx + 2] = nz;
      }
    }
    pos.needsUpdate = true;
  });

  return (
    <points geometry={geo}>
      <pointsMaterial color="#ffffff" size={0.18} transparent opacity={0.9} depthWrite={false} />
    </points>
  );
};

/**
 * Renders a varied distant skyline mixing both `low-poly_city_buildings.glb` and
 * `super_low-poly_background_buildings.glb` far behind the mountains!
 */
const CitySkylineGLB: React.FC<{ isNight: boolean }> = ({ isNight }) => {
  const mainCity = useGLTF(CITY_URL);
  const altCity = useGLTF(CITY_ALT_URL);

  const clusters = useMemo(() => {
    const out: Array<{
      x: number;
      z: number;
      rotY: number;
      targetH: number;
      targetW: number;
      useAlt: boolean;
    }> = [];
    const count = 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.28;
      const dist = 192 + hash2D(i, 4, 313) * 26;
      const useAlt = i % 2 === 1;
      out.push({
        x: Math.cos(a) * dist,
        z: Math.sin(a) * dist,
        rotY: a + Math.PI / 2 + (hash2D(i, 7, 317) - 0.5) * 0.45,
        targetH: useAlt
          ? 40 + hash2D(i, 9, 331) * 22
          : 46 + hash2D(i, 9, 331) * 30,
        targetW: useAlt
          ? 76 + hash2D(i, 11, 337) * 32
          : 86 + hash2D(i, 11, 337) * 36,
        useAlt,
      });
    }
    return out;
  }, []);

  const instances = useMemo(() => {
    const measure = (scene: THREE.Object3D) => {
      const probe = scene.clone(true);
      probe.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(probe);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      return {
        nativeW: Math.max(0.01, Math.max(size.x, size.z)),
        nativeH: Math.max(0.01, size.y),
        nativeMinY: Number.isFinite(box.min.y) ? box.min.y : 0,
        center,
      };
    };

    const mMain = measure(mainCity.scene);
    const mAlt = measure(altCity.scene);

    return clusters.map((cl) => {
      const src = cl.useAlt ? altCity.scene : mainCity.scene;
      const info = cl.useAlt ? mAlt : mMain;
      const c = src.clone(true);
      const sxz = cl.targetW / info.nativeW;
      const sy = cl.targetH / info.nativeH;
      c.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const next = mats.map((m) => {
          if (!(m instanceof THREE.MeshStandardMaterial)) return m;
          const mc = m.clone();
          if (isNight) {
            mc.emissive.set('#2b3b55');
            mc.emissiveIntensity = 0.52;
          } else {
            mc.emissive.set('#000000');
            mc.emissiveIntensity = 0;
          }
          mc.needsUpdate = true;
          return mc;
        });
        mesh.material = Array.isArray(mesh.material) ? next : next[0];
      });
      return {
        ...cl,
        obj: c,
        sxz,
        sy,
        ox: -info.center.x * sxz,
        oy: -info.nativeMinY * sy - 1.5,
        oz: -info.center.z * sxz,
      };
    });
  }, [mainCity.scene, altCity.scene, clusters, isNight]);

  return (
    <group>
      {instances.map((cl, i) => (
        <group key={i} position={[cl.x, 0, cl.z]} rotation={[0, cl.rotY, 0]}>
          <group position={[cl.ox, cl.oy, cl.oz]} scale={[cl.sxz, cl.sy, cl.sxz]}>
            <primitive object={cl.obj} />
          </group>
        </group>
      ))}
    </group>
  );
};

export const OutsideEnvironment3D: React.FC<OutsideEnvironment3DProps> = ({
  preset,
  scenery: sceneryProp,
  theme,
  timeOfDay,
  roomFootprints = [],
}) => {
  const scenery = useMemo(
    () => resolveScenery(sceneryProp, preset),
    [sceneryProp, preset]
  );
  const season: ScenerySeason = scenery.season || 'summer';
  const weather: SceneryWeather =
    scenery.weather === 'snow' && season !== 'winter' ? 'clear' : scenery.weather || 'clear';
  const cloudCoverage = Math.max(0, Math.min(100, scenery.cloudCoverage ?? 45));
  const overcastAmt =
    weather === 'rain'
      ? Math.max(0.55, cloudCoverage / 130)
      : weather === 'snow'
        ? Math.max(0.45, cloudCoverage / 140)
        : cloudCoverage > 65
          ? (cloudCoverage - 65) / 80
          : 0;

  const effectiveHour = timeOfDay ?? scenery.timeOfDay ?? 13.5;
  const lighting = useMemo(
    () => computeTimeOfDayLighting(effectiveHour, scenery.sky, 48),
    [effectiveHour, scenery.sky]
  );

  const skyTex = useMemo(() => {
    if (scenery.sky === 'studio') return null;
    return createSkyDomeTexture(
      lighting.skyTop,
      lighting.skyMid,
      lighting.skyHorizon,
      lighting.starsOpacity,
      overcastAmt
    );
  }, [scenery.sky, lighting.skyTop, lighting.skyMid, lighting.skyHorizon, lighting.starsOpacity, overcastAmt]);
  useEffect(() => () => skyTex?.dispose(), [skyTex]);

  const hillBump = useMemo(() => createLowPolyHillBumpTexture(), []);
  useEffect(() => () => hillBump.dispose(), [hillBump]);

  const foliageGeos = useMemo(
    () => [
      createDisplacedFoliageGeo(1.1),
      createDisplacedFoliageGeo(3.4),
      createDisplacedFoliageGeo(5.7),
    ],
    []
  );
  useEffect(() => () => foliageGeos.forEach((g) => g.dispose()), [foliageGeos]);

  const hillsGeo = useMemo(
    () => buildRollingHillsGeo(season, lighting.isNight),
    [season, lighting.isNight]
  );
  useEffect(() => () => hillsGeo.dispose(), [hillsGeo]);

  // Brighter season-reactive grass colors!
  const seasonalGrassColor =
    season === 'winter'
      ? lighting.isNight ? '#a8b8cb' : '#eef3f8'
      : season === 'fall'
        ? lighting.isNight ? '#3d4026' : '#8d9654'
        : season === 'spring'
          ? lighting.isNight ? '#2b472b' : '#79b35e'
          : lighting.isNight ? '#264428' : '#66ab42';

  const groundPalette: Record<string, { color: string; roughness: number; metalness: number }> = {
    grass: { color: seasonalGrassColor, roughness: 0.94, metalness: 0 },
    concrete: { color: lighting.isNight ? '#24272e' : '#a8a8a3', roughness: 0.88, metalness: 0.04 },
    gravel: { color: lighting.isNight ? '#2b2926' : '#9e978d', roughness: 0.98, metalness: 0 },
    sand: { color: lighting.isNight ? '#4f4638' : '#e0cca7', roughness: 0.95, metalness: 0 },
    snow: { color: lighting.isNight ? '#96a8be' : '#f1f5f9', roughness: 0.84, metalness: 0.02 },
    water: { color: lighting.isNight ? '#0a2540' : '#0ea5e9', roughness: 0.14, metalness: 0.25 },
  };
  // Map legacy 'water' saved state cleanly to 'grass' since water is no longer a ground option
  const rawGround = scenery.ground === 'water' ? 'grass' : scenery.ground;
  const effectiveGroundType = season === 'winter' && rawGround === 'grass' ? 'snow' : rawGround;
  // ALWAYS provide a safe fallback so selecting 'studio_grid' NEVER crashes with undefined.roughness!
  const gSpec = groundPalette[effectiveGroundType] ?? {
    color: seasonalGrassColor,
    roughness: 0.94,
    metalness: 0,
  };

  const groundPBR = useMemo(() => {
    if (rawGround === 'studio_grid') return null;
    return createGroundPBR(effectiveGroundType, gSpec.color);
  }, [rawGround, effectiveGroundType, gSpec.color]);
  useEffect(() => () => groundPBR?.dispose(), [groundPBR]);

  // Dedicated grass PBR texture for hills (snow ONLY in Winter) so hills ALWAYS look lush on EVERY ground option
  // — never black on Studio Grid and never muddied/white on Sand/Gravel/Concrete!
  const hillPBR = useMemo(() => {
    if (effectiveGroundType === 'grass' || (season === 'winter' && effectiveGroundType === 'snow')) {
      return null; // reuse groundPBR directly with zero duplicate canvas work
    }
    return createGroundPBR(season === 'winter' ? 'snow' : 'grass', seasonalGrassColor);
  }, [effectiveGroundType, season, seasonalGrassColor]);
  useEffect(() => () => hillPBR?.dispose(), [hillPBR]);
  const activeHillPBR = hillPBR ?? groundPBR;

  // Density-ramped forest: sparse near yard -> thicker in foothills -> very thick at mountain distance when mountains are OFF!
  const treeRing = useMemo(() => {
    const speciesList: TreeSpecies[] = [
      'tree_1',
      'tree_2',
      'tree_5',
      'tree_6',
      'tree_7',
      'tree_8',
      'tree_9',
    ];
    const tones: AutumnTone[] = ['yellow', 'orange', 'amber', 'red'];
    const out: Array<{
      x: number;
      z: number;
      h: number;
      species: TreeSpecies;
      autumnTone: AutumnTone;
      rot: number;
      outerForest?: boolean;
    }> = [];

    const bands = [
      { count: 8, minR: 18, maxR: 32, baseScale: 0.92, outerForest: false }, // sparse accent trees near yard
      { count: 22, minR: 32, maxR: 52, baseScale: 1.05, outerForest: false }, // scattered foothill groves
      { count: 44, minR: 52, maxR: 80, baseScale: 1.24, outerForest: false }, // dense woodland deeper into hills
      { count: 72, minR: 80, maxR: 118, baseScale: 1.48, outerForest: true }, // thick tree line at mountain distance (only when mountains are OFF!)
    ];

    let idx = 0;
    for (const band of bands) {
      for (let i = 0; i < band.count; i++) {
        idx++;
        const a = (i / band.count) * Math.PI * 2 + (hash2D(idx, 2, 17) - 0.5) * 0.46;
        const dist = band.minR + hash2D(idx, 5, 29) * (band.maxR - band.minR);
        const species = speciesList[Math.floor(hash2D(idx, 3, 41) * speciesList.length)];
        const baseH = (species === 'tree_8' || species === 'tree_9' ? 8.8 : 6.8) * band.baseScale;
        out.push({
          x: Math.cos(a) * dist,
          z: Math.sin(a) * dist,
          h: baseH * (0.76 + hash2D(idx, 7, 37) * 0.46),
          species,
          autumnTone: tones[Math.floor(hash2D(idx, 9, 59) * tones.length)],
          rot: hash2D(idx, 11, 53) * Math.PI * 2,
          outerForest: band.outerForest,
        });
      }
    }
    return out;
  }, []);

  // STRICT 20-foot (6.096m) room-clearance filter + hide mountain-distance tree wall when Mountains are ON
  const visibleTrees = useMemo(() => {
    return treeRing.filter((t) => {
      if (t.outerForest && scenery.props.mountains) return false;
      for (const box of roomFootprints) {
        const dx = Math.max(box.minX - t.x, 0, t.x - box.maxX);
        const dz = Math.max(box.minZ - t.z, 0, t.z - box.maxZ);
        if (Math.hypot(dx, dz) < TWENTY_FEET_M) return false;
      }
      return true;
    });
  }, [treeRing, roomFootprints, scenery.props.mountains]);

  // Dynamic cloud pool scaled cleanly by Cloud Coverage slider (0..100%)
  const allClouds = useMemo(() => {
    const out: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + hash2D(i, 3, 211) * 0.25;
      const dist = 14 + (i % 4) * 11;
      out.push({
        x: Math.cos(a) * dist,
        y: 19 + (i % 4) * 2.4,
        z: Math.sin(a) * dist,
        s: 2.2 + (i % 3) * 1.1,
        rot: i * 0.7,
      });
    }
    return out;
  }, []);
  const activeCloudCount =
    scenery.props.clouds && cloudCoverage > 0
      ? Math.max(1, Math.round((cloudCoverage / 100) * allClouds.length))
      : 0;

  return (
    <group>
      {/* Sky Dome */}
      {skyTex && (
        <mesh>
          <sphereGeometry args={[330, 32, 24]} />
          <meshBasicMaterial map={skyTex} side={THREE.BackSide} depthWrite={false} />
        </mesh>
      )}

      {/* Subtle distant aerial-perspective fog pushed past the far city skyline */}
      {scenery.sky !== 'studio' && (
        <fog attach="fog" args={[lighting.skyHorizon, 175, 345]} />
      )}

      {/* Glowing Sun or Moon Disc matching Time of Day (dimmed under heavy cloud/rain) */}
      {scenery.sky !== 'studio' && overcastAmt < 0.7 && (
        <mesh position={lighting.sunPosition}>
          <sphereGeometry args={[lighting.isNight ? 1.8 : 2.6, 20, 20]} />
          <meshBasicMaterial color={lighting.isNight ? '#e2e8f0' : lighting.sunColor} />
        </mesh>
      )}

      {/* Ground Plane */}
      {rawGround === 'studio_grid' ? (
        <group>
          {/* Solid matte studio base under the grid so sky never shows inverted through the floor */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.032, 0]} receiveShadow>
            <circleGeometry args={[290, 72]} />
            <meshStandardMaterial
              color={theme === 'dark' ? '#17171b' : '#ecece8'}
              roughness={0.96}
              metalness={0}
            />
          </mesh>
          <Grid
            position={[0, -0.025, 0]}
            args={[60, 60]}
            cellSize={0.5}
            cellThickness={0.55}
            cellColor={theme === 'dark' ? '#2c2c34' : '#d1d1d6'}
            sectionSize={2}
            sectionThickness={1}
            sectionColor={theme === 'dark' ? '#464652' : '#a1a1aa'}
            fadeDistance={55}
            fadeStrength={1.2}
            infiniteGrid
          />
        </group>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.028, 0]} receiveShadow>
          <circleGeometry args={[290, 72]} />
          <meshStandardMaterial
            map={groundPBR?.map}
            bumpMap={groundPBR?.bumpMap}
            bumpScale={scenery.ground === 'gravel' ? 0.05 : effectiveGroundType === 'grass' ? 0.01 : 0.02}
            color={groundPBR ? '#ffffff' : gSpec.color}
            roughness={gSpec.roughness}
            metalness={gSpec.metalness}
          />
        </mesh>
      )}

      {/* Strictly Upright Living GLB Trees (20 ft clearance from all rooms + exact hillside Y grounding!) */}
      {scenery.props.trees &&
        visibleTrees.map((t, i) => {
          const groundY = scenery.props.hills
            ? Math.max(-0.02, getRollingHillHeight(t.x, t.z) - 0.14)
            : -0.02;
          return (
            <group key={`ot-${i}`} position={[t.x, groundY, t.z]} rotation={[0, t.rot, 0]}>
              <RealisticTreeGLB
                species={t.species}
                targetHeight={t.h}
                season={season}
                autumnTone={t.autumnTone}
                castShadow
                receiveShadow
              />
            </group>
          );
        })}

      {/* Spring wildflower patches (15 ft+ out from every room) */}
      {season === 'spring' && (
        <SpringFlowerPatches
          roomFootprints={roomFootprints}
          hillsEnabled={scenery.props.hills}
        />
      )}

      {/* Sweeping Continuous Rolling Hills — ALWAYS uses the exact grass PBR texture (snow only in Winter!) */}
      {scenery.props.hills && (
        <mesh geometry={hillsGeo} receiveShadow>
          <meshStandardMaterial
            key={`hills-${season}-${rawGround}`}
            vertexColors
            map={activeHillPBR?.map}
            bumpMap={activeHillPBR?.bumpMap ?? hillBump}
            bumpScale={0.025}
            color="#ffffff"
            roughness={season === 'winter' ? 0.85 : 0.94}
            metalness={0}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* User's Uploaded `low_poly_mountain_free.glb` Around Horizon (firmly grounded when hills are OFF!) */}
      {scenery.props.mountains && (
        <Suspense fallback={null}>
          <MountainRangeGLB
            season={season}
            isNight={lighting.isNight}
            hillsEnabled={scenery.props.hills}
          />
        </Suspense>
      )}

      {/* Distant City Skyline from uploaded low-poly_city_buildings.glb (far behind the mountains!) */}
      {scenery.props.city && (
        <Suspense fallback={null}>
          <CitySkylineGLB isNight={lighting.isNight} />
        </Suspense>
      )}

      {/* Dynamic Clouds scaled by Cloud Coverage */}
      {activeCloudCount > 0 &&
        scenery.sky !== 'studio' &&
        allClouds.slice(0, activeCloudCount).map((cl, i) => {
          const puffScale = 0.8 + (cloudCoverage / 100) * 0.55;
          const col =
            weather === 'rain'
              ? lighting.isNight ? '#1e293b' : '#94a3b8'
              : lighting.isNight ? '#334155' : '#f8fafc';
          return (
            <group
              key={`cl-${i}`}
              position={[cl.x, cl.y, cl.z]}
              scale={cl.s * puffScale}
              rotation={[0, cl.rot, 0]}
            >
              {[
                { p: [0, 0, 0], sc: [1.35, 0.58, 0.9] },
                { p: [0.95, -0.1, 0.15], sc: [0.95, 0.48, 0.78] },
                { p: [-0.88, -0.14, -0.1], sc: [0.88, 0.44, 0.75] },
                { p: [0.22, 0.34, 0.05], sc: [0.76, 0.42, 0.68] },
              ].map((puff, pi) => (
                <mesh
                  key={pi}
                  geometry={foliageGeos[pi % foliageGeos.length]}
                  position={puff.p as [number, number, number]}
                  scale={puff.sc as [number, number, number]}
                >
                  <meshStandardMaterial
                    color={col}
                    transparent
                    opacity={Math.min(0.92, 0.62 + (cloudCoverage / 100) * 0.28)}
                    roughness={1}
                  />
                </mesh>
              ))}
            </group>
          );
        })}

      {/* Animated Weather Effects (blocked outside roofs & rooms!) */}
      {weather === 'rain' && <RainEffect roomFootprints={roomFootprints} />}
      {weather === 'snow' && season === 'winter' && <SnowEffect roomFootprints={roomFootprints} />}
    </group>
  );
};
