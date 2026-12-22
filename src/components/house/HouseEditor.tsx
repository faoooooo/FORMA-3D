import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  ArrowLeft,
  Plus,
  Trash2,
  RotateCw,
  ExternalLink,
  Sun,
  Moon,
  Sliders,
  Eye,
  EyeOff,
  PanelLeft,
  Home,
  X,
  Move,
  Box,
  Layers,
  Trees,
  Hammer,
  Minus,
  Undo2,
  Redo2,
  Paintbrush,
  MousePointer2,
  Layers2,
  Fence,
  Home as RoofIcon,
} from 'lucide-react';
import {
  DEFAULT_SCENE_SETTINGS,
  type ExteriorSidingStyle,
  type FloorMaterial,
  type House,
  type HouseExteriorWallStyle,
  type HouseOutdoorItem,
  type HouseRoofConfig,
  type HouseRoomInstance,
  type Project,
  type SceneSettings,
} from '../../../shared/types';
import { computeWallSegments, formatLength, polygonBounds } from '../../../shared/geometry';
import { RoomShell3D } from '../three/RoomShell3D';
import { ArchitecturalItem3D } from '../three/ArchitecturalItems3D';
import { OutsideEnvironment3D } from '../three/OutsideEnvironment3D';
import { HouseOutdoorMesh, HouseRoofMesh } from '../three/HouseExterior3D';
import { SceneSettingsPopover } from '../editor/SceneSettingsPopover';
import { SceneryControls } from '../scenery/SceneryControls';
import { useIsMobile } from '../../lib/useIsMobile';
import { HOUSE_OUTDOOR_CATALOG } from '../../lib/buildCatalog';
import {
  computeHouseSharedWalls,
  type RoomSharedWallData,
  type SharedThresholdPatch,
} from '../../lib/houseSharedWalls';
import { createFloorTexture, getFloorRoughness } from '../../lib/textures';
import { applyCutawayDotMatrix, applyFadeAlphaToObject } from '../../lib/cutawayEffects';
import { computeTimeOfDayLighting, resolveScenery } from '../../lib/timeOfDay';
import {
  computeClippedRoofBounds,
  computeRoofRenderClusters,
  computeRoomDragSnap,
  getRoomInstanceFootprint,
  isRoomCoveredByUpperFloor,
} from '../../lib/houseGeometry';

interface HouseEditorProps {
  house: House;
  projects: Project[];
  theme: 'dark' | 'light';
  returnFromProjectId?: string | null;
  returnCameraPose?: {
    pos: [number, number, number];
    target: [number, number, number];
  } | null;
  holdReturnReveal?: boolean;
  onCanvasReady?: () => void;
  onReturnZoomDone?: () => void;
  onUpdateHouse: (updated: House) => void;
  onOpenRoom: (
    projectId: string,
    captured?: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null
  ) => void;
  onBack: () => void;
  onToggleTheme: () => void;
}

const SNAP_STEP = 0.25;
function snap(v: number): number {
  return Math.round(v / SNAP_STEP) * SNAP_STEP;
}

const SIDING_STYLES: Array<{ id: ExteriorSidingStyle; label: string }> = [
  { id: 'smooth', label: 'Smooth' },
  { id: 'clapboard', label: 'Clapboard' },
  { id: 'brick', label: 'Brick' },
  { id: 'stone', label: 'Stone' },
  { id: 'stucco', label: 'Stucco' },
  { id: 'modern_panel', label: 'Panel' },
];

const SIDING_COLORS = ['#eae6df', '#d4cdc2', '#a89f92', '#8f5d4b', '#525861', '#2c3038', '#6b7566'];
const ROOF_COLORS = ['#2e3138', '#4d4640', '#704436', '#5e656f', '#1d1f24'];
const TRIM_COLORS = ['#ece8e0', '#ffffff', '#2c3038', '#4a4036', '#6b7566', '#1d1f24'];
const FLOOR_DECK_MATERIALS: Array<{ id: FloorMaterial; label: string }> = [
  { id: 'hardwood_oak', label: 'Oak' },
  { id: 'hardwood_walnut', label: 'Walnut' },
  { id: 'herringbone', label: 'Herringbone' },
  { id: 'tile_ceramic', label: 'Tile' },
  { id: 'marble', label: 'Marble' },
  { id: 'concrete', label: 'Concrete' },
  { id: 'carpet', label: 'Carpet' },
  { id: 'terrazzo', label: 'Terrazzo' },
  { id: 'matte', label: 'Matte' },
];
const FLOOR_DECK_COLORS = ['#c7a47b', '#8d6646', '#d8d2c6', '#a8a29a', '#ece9e3', '#52565e', '#786759'];

const HOUSE_DEFAULT_CAM = new THREE.Vector3(10, 9.2, 12);
const HOUSE_DEFAULT_TARGET = new THREE.Vector3(0, 1.4, 0);

// Live PerspectiveCamera FOV sync for HouseEditor (R3F only applies camera.fov prop on initial mount!)
const HouseCameraFovSync: React.FC<{ fov: number }> = ({ fov }) => {
  const { camera } = useThree();
  useEffect(() => {
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pc = camera as THREE.PerspectiveCamera;
      pc.fov = fov;
      pc.updateProjectionMatrix();
    }
  }, [camera, fov]);
  return null;
};

// Smooth WASD (+ Shift sprint + Q/E vertical) camera controller for House mode!
const HouseCameraWasd: React.FC<{
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  disabled: boolean;
}> = ({ controlsRef, disabled }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift'].includes(k)) keysRef.current.add(k);
    };
    const onUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const onBlur = () => keysRef.current.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useFrame((_st, delta) => {
    if (disabled || keysRef.current.size === 0) return;
    const keys = keysRef.current;
    const speed = (keys.has('shift') ? 10.5 : 5.2) * Math.min(delta, 0.08);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
    else forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const move = new THREE.Vector3();

    if (keys.has('w')) move.addScaledVector(forward, speed);
    if (keys.has('s')) move.addScaledVector(forward, -speed);
    if (keys.has('d')) move.addScaledVector(right, speed);
    if (keys.has('a')) move.addScaledVector(right, -speed);
    if (keys.has('e')) move.y += speed * 0.75;
    if (keys.has('q')) move.y -= speed * 0.75;

    if (move.lengthSq() > 0) {
      camera.position.add(move);
      camera.position.y = Math.max(0.4, camera.position.y);
      if (controlsRef.current) {
        controlsRef.current.target.add(move);
        controlsRef.current.target.y = Math.max(0, controlsRef.current.target.y);
        controlsRef.current.update();
      }
    }
  });

  return null;
};

const SharedDoorwayFloor: React.FC<{ patch: SharedThresholdPatch; y: number }> = ({ patch, y }) => {
  const tex = useMemo(
    () => createFloorTexture(patch.floorMaterial, patch.floorColor),
    [patch.floorMaterial, patch.floorColor]
  );
  useEffect(() => () => tex.dispose(), [tex]);

  // Match RoomShell3D's exact world-space 1.4m floor UV tiling so planks/tiles flow seamlessly through the doorway!
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(patch.width, patch.depth);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    const c = Math.cos(patch.rotationY);
    const s = Math.sin(patch.rotationY);
    for (let i = 0; i < pos.count; i++) {
      // Transform local plane XY (after -PI/2 X rotation -> local X, -Y becomes local X, Z) into world XZ
      const lx = pos.getX(i);
      const lz = -pos.getY(i);
      const wx = patch.worldX + lx * c + lz * s;
      const wz = patch.worldZ - lx * s + lz * c;
      uv.setXY(i, wx / 1.4, -wz / 1.4);
    }
    uv.needsUpdate = true;
    return g;
  }, [patch.width, patch.depth, patch.worldX, patch.worldZ, patch.rotationY]);
  useEffect(() => () => geo.dispose(), [geo]);

  return (
    <group position={[patch.worldX, y, patch.worldZ]} rotation={[0, patch.rotationY, 0]}>
      <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0025, 0]} receiveShadow>
        <meshStandardMaterial
          map={tex}
          roughness={getFloorRoughness(patch.floorMaterial)}
          metalness={patch.floorMaterial === 'marble' ? 0.08 : 0.02}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <planeGeometry args={[patch.width, patch.depth]} />
        <meshStandardMaterial color="#1e222a" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
};

const GroundDragPlane: React.FC<{
  activeId: string | null;
  y: number;
  rawMode?: boolean;
  dragOffsetRef: React.MutableRefObject<{ dx: number; dz: number }>;
  onDragMove: (x: number, z: number) => void;
  onDragEnd: () => void;
}> = ({ activeId, y, rawMode = false, dragOffsetRef, onDragMove, onDragEnd }) => {
  const { gl } = useThree();
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), [y]);
  const hit = useMemo(() => new THREE.Vector3(), []);

  if (!activeId) return null;

  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, y + 0.01, 0]}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (e.ray.intersectPlane(plane, hit)) {
          gl.domElement.style.cursor = 'grabbing';
          const rx = hit.x + dragOffsetRef.current.dx;
          const rz = hit.z + dragOffsetRef.current.dz;
          onDragMove(rawMode ? rx : snap(rx), rawMode ? rz : snap(rz));
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        gl.domElement.style.cursor = 'auto';
        onDragEnd();
      }}
      onPointerLeave={() => {
        gl.domElement.style.cursor = 'auto';
        onDragEnd();
      }}
    >
      <planeGeometry args={[200, 200]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
};

function computeRoomInteriorPose(
  instance: HouseRoomInstance,
  project: Project,
  baseY: number
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const bounds = polygonBounds(project.room.points);
  const h = project.room.wallHeight || 2.74;
  const c = Math.cos(instance.rotationY);
  const s = Math.sin(instance.rotationY);
  const insetX = Math.max(0.5, bounds.width * 0.16);
  const insetZ = Math.max(0.5, bounds.depth * 0.16);
  const lx = bounds.maxX - insetX;
  const lz = bounds.maxY - insetZ;
  const tx = bounds.minX + bounds.width * 0.36;
  const tz = bounds.minY + bounds.depth * 0.36;

  return {
    pos: new THREE.Vector3(
      instance.offsetX + lx * c + lz * s,
      baseY + Math.min(h - 0.35, 1.65),
      instance.offsetZ - lx * s + lz * c
    ),
    target: new THREE.Vector3(
      instance.offsetX + tx * c + tz * s,
      baseY + Math.min(h * 0.42, 1.05),
      instance.offsetZ - tx * s + tz * c
    ),
  };
}

const HouseCanvasReadySignal: React.FC<{ onReady?: () => void }> = ({ onReady }) => {
  const firedRef = useRef(false);
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    if (!onReady || firedRef.current) return;
    let frames = 0;
    let raf = 0;
    const tick = () => {
      frames++;
      if (frames >= 2) {
        firedRef.current = true;
        try {
          gl.render(scene, camera);
        } catch {
          // ignore
        }
        onReady();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onReady, gl, scene, camera]);
  return null;
};

const RoomZoomTransition: React.FC<{
  mode: 'in' | 'out';
  returnCameraPose?: {
    pos: [number, number, number];
    target: [number, number, number];
  } | null;
  holdReveal?: boolean;
  pendingReturn?: boolean;
  target: { instance: HouseRoomInstance; project: Project; baseY: number } | null;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onOtherHouseFadeRef: React.MutableRefObject<number>;
  onComplete: (
    projectId: string,
    mode: 'in' | 'out',
    captured?: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null
  ) => void;
}> = ({
  mode,
  returnCameraPose = null,
  holdReveal = false,
  pendingReturn = false,
  target,
  controlsRef,
  onOtherHouseFadeRef,
  onComplete,
}) => {
  const { camera, gl, scene } = useThree();
  const stateRef = useRef<{
    activeKey: string;
    startTime: number;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
    phase: 'zoom' | 'reveal';
    revealStart: number;
    finished: boolean;
  } | null>(null);

  useFrame(() => {
    if (!target) {
      stateRef.current = null;
      onOtherHouseFadeRef.current = pendingReturn ? 0 : 1;
      return;
    }

    const { instance, project, baseY } = target;
    const key = `${mode}:${instance.id}:${project.id}`;
    const now = performance.now();

    if (!stateRef.current || stateRef.current.activeKey !== key) {
      const interior = computeRoomInteriorPose(instance, project, baseY);

      if (mode === 'in') {
        const startTarget = controlsRef.current
          ? controlsRef.current.target.clone()
          : HOUSE_DEFAULT_TARGET.clone();
        onOtherHouseFadeRef.current = 1;
        stateRef.current = {
          activeKey: key,
          startTime: now,
          startPos: camera.position.clone(),
          startTarget,
          endPos: interior.pos,
          endTarget: interior.target,
          phase: 'zoom',
          revealStart: 0,
          finished: false,
        };
      } else {
        // StudioEditor ALREADY performed the smooth zoom-out BEFORE swapping!
        // Lock camera at the EXACT same world pose and ONLY fade in the rest of the house smoothly!
        onOtherHouseFadeRef.current = 0;
        const holdPos = returnCameraPose
          ? new THREE.Vector3(...returnCameraPose.pos)
          : HOUSE_DEFAULT_CAM.clone();
        const holdTarget = returnCameraPose
          ? new THREE.Vector3(...returnCameraPose.target)
          : HOUSE_DEFAULT_TARGET.clone();
        camera.position.copy(holdPos);
        if (controlsRef.current) {
          controlsRef.current.target.copy(holdTarget);
          controlsRef.current.update();
        }
        stateRef.current = {
          activeKey: key,
          startTime: now,
          startPos: holdPos,
          startTarget: holdTarget,
          endPos: holdPos,
          endTarget: holdTarget,
          phase: 'reveal',
          revealStart: now,
          finished: false,
        };
      }
    }

    const st = stateRef.current;
    if (st.finished) return;

    if (st.phase === 'zoom') {
      const DURATION = 560;
      const rawT = Math.min(1, (now - st.startTime) / DURATION);
      const eased = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

      camera.position.lerpVectors(st.startPos, st.endPos, eased);
      if (controlsRef.current) {
        controlsRef.current.target.lerpVectors(st.startTarget, st.endTarget, eased);
        controlsRef.current.update();
      } else {
        const curTarget = new THREE.Vector3().lerpVectors(st.startTarget, st.endTarget, eased);
        camera.lookAt(curTarget);
      }

      if (rawT >= 1) {
        if (mode === 'in') {
          st.finished = true;
          let capture: {
            url: string;
            rect: { top: number; left: number; width: number; height: number };
          } | null = null;
          try {
            gl.render(scene, camera);
            const r = gl.domElement.getBoundingClientRect();
            const url = gl.domElement.toDataURL('image/jpeg', 0.92);
            if (url && r.width > 0 && r.height > 0) {
              capture = {
                url,
                rect: { top: r.top, left: r.left, width: r.width, height: r.height },
              };
            }
          } catch {
            capture = null;
          }
          onComplete(project.id, mode, capture);
        } else {
          st.phase = 'reveal';
          st.revealStart = now;
        }
      }
    } else if (st.phase === 'reveal') {
      // Hold the rest of the house hidden (only the room you came from is visible) until the swap veil clears!
      if (holdReveal) {
        st.revealStart = now;
        onOtherHouseFadeRef.current = 0;
        return;
      }
      const REVEAL_MS = 500;
      const rT = Math.min(1, (now - st.revealStart) / REVEAL_MS);
      onOtherHouseFadeRef.current = rT;
      if (rT >= 1) {
        onOtherHouseFadeRef.current = 1;
        st.finished = true;
        onComplete(project.id, mode);
      }
    }
  });

  return null;
};

const OtherHousePartFader: React.FC<{
  fadeRef: React.MutableRefObject<number>;
  active: boolean;
  children: React.ReactNode;
}> = ({ fadeRef, active, children }) => {
  const grpRef = useRef<THREE.Group>(null);
  const lastRef = useRef(-1);

  useLayoutEffect(() => {
    if (!grpRef.current) return;
    const target = active ? fadeRef.current : 1;
    lastRef.current = target;
    grpRef.current.visible = target > 0.01;
    applyFadeAlphaToObject(grpRef.current, target, null);
  }, [active, fadeRef]);

  useFrame(() => {
    if (!grpRef.current) return;
    const target = active ? fadeRef.current : 1;
    if (Math.abs(target - lastRef.current) > 0.005) {
      lastRef.current = target;
      grpRef.current.visible = target > 0.01;
      applyFadeAlphaToObject(grpRef.current, target, null);
    }
  });

  return <group ref={grpRef}>{children}</group>;
};

// Dot-matrix wrapper for rooms NOT on the actively isolated floor!
const FloorDotMatrixWrap: React.FC<{ active: boolean; children: React.ReactNode }> = ({
  active,
  children,
}) => {
  const ref = useRef<THREE.Group>(null);
  useEffect(() => {
    if (!ref.current) return;
    const apply = () => {
      if (ref.current) applyCutawayDotMatrix(ref.current, active, 0.24);
    };
    apply();
    const id = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(id);
  }, [active]);

  return <group ref={ref}>{children}</group>;
};

/**
 * Computes the outer mitered polygon perimeter of a room (expanding every wall edge
 * outward by `expand` along its outward normal so it sits flush with exterior siding).
 */
function computeExpandedRoomPolygon(
  points: { x: number; y: number }[],
  expand: number
): {
  outerPoints: { x: number; z: number }[];
  segments: ReturnType<typeof computeWallSegments>;
} {
  const segments = computeWallSegments(points);
  if (segments.length < 3) return { outerPoints: [], segments };

  const shiftedLines = segments.map((seg) => {
    const dx = seg.end.x - seg.start.x;
    const dz = seg.end.y - seg.start.y;
    const len = Math.max(1e-4, seg.length);
    // seg.normalX / normalZ point INWARD -> outward is negated
    const onx = -seg.normalX;
    const onz = -seg.normalZ;
    return {
      px: seg.start.x + onx * expand,
      pz: seg.start.y + onz * expand,
      ux: dx / len,
      uz: dz / len,
      onx,
      onz,
      vx: seg.start.x,
      vz: seg.start.y,
    };
  });

  const outerPoints: { x: number; z: number }[] = [];
  const n = shiftedLines.length;
  for (let i = 0; i < n; i++) {
    const prev = shiftedLines[(i - 1 + n) % n];
    const cur = shiftedLines[i];
    const det = prev.ux * cur.uz - prev.uz * cur.ux;
    if (Math.abs(det) > 1e-4) {
      const rx = cur.px - prev.px;
      const rz = cur.pz - prev.pz;
      const t = (rx * cur.uz - rz * cur.ux) / det;
      const ix = prev.px + t * prev.ux;
      const iz = prev.pz + t * prev.uz;
      const dist = Math.hypot(ix - cur.vx, iz - cur.vz);
      if (dist <= expand * 3.2) {
        outerPoints.push({ x: ix, z: iz });
        continue;
      }
    }
    outerPoints.push({
      x: cur.vx + cur.onx * expand,
      z: cur.vz + cur.onz * expand,
    });
  }
  return { outerPoints, segments };
}

/**
 * Per-room editable floor slab for upper floors (2F+).
 * Strictly covers ONLY the footprint of a room on the floor directly below (`fl - 1`)
 * so moving a room never stretches a slab across empty space.
 * - World-space UVs make touching rooms blend seamlessly into one continuous floor.
 * - Trim fascia wraps only exposed (non-shared) exterior edges.
 * - Bottom stays OPEN so each lower room keeps its own ceilingColor underneath!
 */
const HouseFloorDeckPad: React.FC<{
  instance: HouseRoomInstance;
  project: Project;
  baseY: number;
  padIndex: number;
  sharedWallIndices?: Record<number, true>;
  texture: THREE.CanvasTexture;
  floorMaterial: FloorMaterial;
  trimColor: string;
}> = ({ instance, project, baseY, padIndex, sharedWallIndices, texture, floorMaterial, trimColor }) => {
  const slabH = 0.16;
  const rimT = 0.08;
  const wallT = project.room.wallThickness || 0.14;

  const { floorGeo, fasciaEdges } = useMemo(() => {
    const { outerPoints, segments } = computeExpandedRoomPolygon(project.room.points, wallT + 0.01);
    if (outerPoints.length < 3) {
      return { floorGeo: null, fasciaEdges: [] as Array<{ cx: number; cz: number; len: number; rotY: number }> };
    }

    const shape = new THREE.Shape();
    shape.moveTo(outerPoints[0].x, -outerPoints[0].z);
    for (let i = 1; i < outerPoints.length; i++) {
      shape.lineTo(outerPoints[i].x, -outerPoints[i].z);
    }
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const c = Math.cos(instance.rotationY);
    const s = Math.sin(instance.rotationY);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = -pos.getY(i);
      const wx = instance.offsetX + lx * c + lz * s;
      const wz = instance.offsetZ - lx * s + lz * c;
      uv.setXY(i, wx / 1.4, -wz / 1.4);
    }
    uv.needsUpdate = true;

    const edges: Array<{ cx: number; cz: number; len: number; rotY: number }> = [];
    const n = outerPoints.length;
    for (let i = 0; i < n; i++) {
      const seg = segments[i];
      if (!seg || sharedWallIndices?.[seg.index]) continue;
      const a = outerPoints[i];
      const b = outerPoints[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      edges.push({
        cx: midX + seg.normalX * (rimT / 2),
        cz: midZ + seg.normalZ * (rimT / 2),
        len,
        rotY: -Math.atan2(dz, dx),
      });
    }
    return { floorGeo: geo, fasciaEdges: edges };
  }, [
    project.room.points,
    wallT,
    instance.offsetX,
    instance.offsetZ,
    instance.rotationY,
    sharedWallIndices,
  ]);

  useEffect(() => () => floorGeo?.dispose(), [floorGeo]);

  if (!floorGeo) return null;

  return (
    <group position={[instance.offsetX, baseY, instance.offsetZ]} rotation={[0, instance.rotationY, 0]}>
      {/* Flush editable top floor face (sits 4mm+ below upper rooms' own interior floors to avoid Z-fighting) */}
      <mesh
        geometry={floorGeo}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.004 - (padIndex % 24) * 0.00012, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          map={texture}
          roughness={getFloorRoughness(floorMaterial)}
          metalness={floorMaterial === 'marble' ? 0.08 : 0.02}
          side={THREE.FrontSide}
        />
      </mesh>
      {/* Crisp exterior fascia rim band in house.trimColor along ONLY exposed edges */}
      {fasciaEdges.map((e, i) => (
        <mesh
          key={i}
          position={[e.cx, -slabH / 2, e.cz]}
          rotation={[0, e.rotY, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[e.len + 0.01, slabH, rimT]} />
          <meshStandardMaterial color={trimColor} roughness={0.58} />
        </mesh>
      ))}
    </group>
  );
};

const UpperFloorDeckLayer: React.FC<{
  lowerRooms: HouseRoomInstance[];
  projectMap: Map<string, Project>;
  sharedByInstanceId?: Record<string, RoomSharedWallData>;
  baseY: number;
  floorMaterial: FloorMaterial;
  floorColor: string;
  trimColor: string;
}> = ({ lowerRooms, projectMap, sharedByInstanceId, baseY, floorMaterial, floorColor, trimColor }) => {
  const tex = useMemo(() => {
    const t = createFloorTexture(floorMaterial, floorColor);
    t.repeat.set(1, 1);
    return t;
  }, [floorMaterial, floorColor]);

  useEffect(() => () => tex.dispose(), [tex]);

  if (lowerRooms.length === 0) return null;

  return (
    <>
      {lowerRooms.map((inst, idx) => {
        const proj = projectMap.get(inst.projectId);
        if (!proj) return null;
        return (
          <HouseFloorDeckPad
            key={`deck-pad-${inst.id}`}
            instance={inst}
            project={proj}
            baseY={baseY}
            padIndex={idx}
            sharedWallIndices={sharedByInstanceId?.[inst.id]?.sharedWallIndices}
            texture={tex}
            floorMaterial={floorMaterial}
            trimColor={trimColor}
          />
        );
      })}
    </>
  );
};

interface RoomInstance3DProps {
  instance: HouseRoomInstance;
  project: Project;
  baseY: number;
  sharedData?: RoomSharedWallData;
  exteriorSiding?: HouseExteriorWallStyle;
  exteriorFaceStyles?: Record<string, HouseExteriorWallStyle>;
  selectedExteriorFace?: 'N' | 'S' | 'E' | 'W' | null;
  trimColor?: string;
  isOffFloorGhost: boolean;
  ceilingAsSolidFloor: boolean;
  selected: boolean;
  aoEnabled: boolean;
  aoIntensity: number;
  onSelect: () => void;
  onExteriorFaceClick: (cardinal: 'N' | 'S' | 'E' | 'W') => void;
  onStartDrag: (hitPoint: THREE.Vector3) => void;
  onDoubleClick: () => void;
}

const RoomInstance3D: React.FC<RoomInstance3DProps> = ({
  instance,
  project,
  baseY,
  sharedData,
  exteriorSiding,
  exteriorFaceStyles,
  selectedExteriorFace = null,
  trimColor,
  isOffFloorGhost,
  ceilingAsSolidFloor,
  selected,
  aoEnabled,
  aoIntensity,
  onSelect,
  onExteriorFaceClick,
  onStartDrag,
  onDoubleClick,
}) => {
  const bounds = useMemo(() => polygonBounds(project.room.points), [project.room.points]);
  const centerX = bounds.minX + bounds.width / 2;
  const centerZ = bounds.minY + bounds.depth / 2;
  const pad = 0.22;

  // Solid ceiling-as-floor slab rendered OUTSIDE the dot-matrix ghost so editing upper floors has a crisp solid floor!
  const solidCeilingGeo = useMemo(() => {
    if (!ceilingAsSolidFloor || project.room.points.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(project.room.points[0].x, -project.room.points[0].y);
    for (let i = 1; i < project.room.points.length; i++) {
      shape.lineTo(project.room.points[i].x, -project.room.points[i].y);
    }
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [ceilingAsSolidFloor, project.room.points]);
  useEffect(() => () => solidCeilingGeo?.dispose(), [solidCeilingGeo]);

  return (
    <group
      position={[instance.offsetX, baseY, instance.offsetZ]}
      rotation={[0, instance.rotationY, 0]}
      onPointerDown={(e) => {
        if (isOffFloorGhost || (e.button !== 0 && e.pointerType === 'mouse')) return;
        e.stopPropagation();
        if (selected) onStartDrag(e.point.clone());
      }}
      onClick={(e) => {
        if (isOffFloorGhost) return;
        e.stopPropagation();
        if (!selected) onSelect();
      }}
      onDoubleClick={(e) => {
        if (isOffFloorGhost) return;
        e.stopPropagation();
        onDoubleClick();
      }}
    >
      {selected && !isOffFloorGhost && (
        <lineSegments position={[centerX, 0.025, centerZ]}>
          <edgesGeometry
            args={[new THREE.BoxGeometry(bounds.width + pad * 2, 0.04, bounds.depth + pad * 2)]}
          />
          <lineBasicMaterial color="#6366f1" />
        </lineSegments>
      )}

      {/* Existing ceiling rendered SOLID (NOT dot-matrix!) as a usable floor surface when editing the floor above */}
      {ceilingAsSolidFloor && solidCeilingGeo && (
        <mesh
          geometry={solidCeilingGeo}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, project.room.wallHeight + 0.01, 0]}
          receiveShadow
        >
          <meshStandardMaterial
            color={project.room.ceilingColor || '#f2f0ec'}
            roughness={0.86}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      <FloorDotMatrixWrap active={isOffFloorGhost}>
        <RoomShell3D
          room={project.room}
          items={project.items}
          cutawayWalls={false}
          aoEnabled={aoEnabled}
          aoIntensity={aoIntensity}
          extraOpeningsByWall={sharedData?.extraOpeningsByWall}
          suppressedSpansByWall={sharedData?.suppressedSpansByWall}
          sharedWallIndices={sharedData?.sharedWallIndices}
          thicknessOverrideByWall={sharedData?.thicknessOverrideByWall}
          exteriorSiding={exteriorSiding}
          exteriorFaceStyles={exteriorFaceStyles}
          selectedExteriorFace={selectedExteriorFace}
          roomRotationY={instance.rotationY}
          trimColor={trimColor}
          onExteriorFaceClick={isOffFloorGhost ? undefined : onExteriorFaceClick}
          ceilingAsSolidFloor={false}
        />

        {project.items.map((item) => {
          if (item.kind === 'door' && sharedData?.hiddenDoorIds?.[item.id]) return null;
          const shift = sharedData?.doorCenterOffsets?.[item.id];
          const depthOverride = sharedData?.doorDepthOverrides?.[item.id];
          const pos: [number, number, number] = shift
            ? [item.position[0] + shift[0], item.position[1] + shift[1], item.position[2] + shift[2]]
            : item.position;
          return (
            <group key={item.id} position={pos} rotation={[0, item.rotationY, 0]}>
              <ArchitecturalItem3D item={item} selected={false} sharedDepthOverride={depthOverride} />
            </group>
          );
        })}
      </FloorDotMatrixWrap>
    </group>
  );
};

export const HouseEditor: React.FC<HouseEditorProps> = ({
  house,
  projects,
  theme,
  returnFromProjectId = null,
  returnCameraPose = null,
  holdReturnReveal = false,
  onCanvasReady,
  onReturnZoomDone,
  onUpdateHouse,
  onOpenRoom,
  onBack,
  onToggleTheme,
}) => {
  const isMobile = useIsMobile();
  const [sidebarTab, setSidebarTab] = useState<'rooms' | 'build' | 'scenery'>('rooms');
  const [buildSubTab, setBuildSubTab] = useState<'exterior' | 'roofs' | 'floors' | 'outdoor'>('exterior');
  const [houseTool, setHouseTool] = useState<'select' | 'paint_wall'>('select');
  const [activeFloorFilter, setActiveFloorFilter] = useState<number | 'all'>('all');
  const [undoStack, setUndoStack] = useState<House[]>([]);
  const [redoStack, setRedoStack] = useState<House[]>([]);
  const lastHistoryAtRef = useRef(0);
  const houseRef = useRef(house);
  houseRef.current = house;
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(
    house.rooms[0]?.id || null
  );
  const [selectedOutdoorId, setSelectedOutdoorId] = useState<string | null>(null);
  const [selectedExteriorFace, setSelectedExteriorFace] = useState<'N' | 'S' | 'E' | 'W' | null>(null);
  const [draggingRoomId, setDraggingRoomId] = useState<string | null>(null);
  const [draggingOutdoorId, setDraggingOutdoorId] = useState<string | null>(null);
  const [dragSnapLabel, setDragSnapLabel] = useState<string | null>(null);
  const [roofPickOverrides, setRoofPickOverrides] = useState<Record<number, string[]>>({});
  const [showCeiling, setShowCeiling] = useState(false);
  const [showSceneSettings, setShowSceneSettings] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [zoomTarget, setZoomTarget] = useState<{
    mode: 'in' | 'out';
    instance: HouseRoomInstance;
    project: Project;
    baseY: number;
  } | null>(null);
  const otherHouseFadeRef = useRef(returnFromProjectId ? 0 : 1);
  const orbitRef = useRef<OrbitControlsImpl | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const floorCount = Math.max(
    house.floorCount || 1,
    ...house.rooms.map((r) => (r.floorLevel || 0) + 1)
  );

  const floorHeights = useMemo(() => {
    const h: Record<number, number> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      const p = projectMap.get(r.projectId);
      const slab = (p?.room.wallHeight || 2.74) + 0.16;
      h[fl] = Math.max(h[fl] || 0, slab);
    }
    return h;
  }, [house.rooms, projectMap]);

  const getFloorBaseY = useCallback(
    (level: number) => {
      let y = 0;
      for (let i = 0; i < level; i++) y += floorHeights[i] || 2.9;
      return y;
    },
    [floorHeights]
  );

  const sharedByFloor = useMemo(() => {
    const result: Record<number, ReturnType<typeof computeHouseSharedWalls>> = {};
    const groups: Record<number, HouseRoomInstance[]> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      if (!groups[fl]) groups[fl] = [];
      groups[fl].push(r);
    }
    for (const [fl, list] of Object.entries(groups)) {
      result[Number(fl)] = computeHouseSharedWalls(list, projectMap);
    }
    return result;
  }, [house.rooms, projectMap]);

  const totalSharedDoors = useMemo(
    () => Object.values(sharedByFloor).reduce((acc, g) => acc + g.totalSharedDoors, 0),
    [sharedByFloor]
  );

  const getFloorBounds = useCallback(
    (fl: number) => {
      const list = house.rooms.filter((r) => (r.floorLevel || 0) === fl);
      const targetList = list.length > 0 ? list : house.rooms;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const inst of targetList) {
        const p = projectMap.get(inst.projectId);
        if (!p) continue;
        const b = polygonBounds(p.room.points);
        const t = p.room.wallThickness || 0.14;
        const c = Math.abs(Math.cos(inst.rotationY));
        const s = Math.abs(Math.sin(inst.rotationY));
        const hx = (c * b.width + s * b.depth) / 2 + t;
        const hz = (s * b.width + c * b.depth) / 2 + t;
        minX = Math.min(minX, inst.offsetX - hx);
        maxX = Math.max(maxX, inst.offsetX + hx);
        minZ = Math.min(minZ, inst.offsetZ - hz);
        maxZ = Math.max(maxZ, inst.offsetZ + hz);
      }
      if (!Number.isFinite(minX)) return null;
      return { minX, maxX, minZ, maxZ };
    },
    [house.rooms, projectMap]
  );

  useEffect(() => {
    if (!returnFromProjectId) return;
    const inst = house.rooms.find((r) => r.projectId === returnFromProjectId);
    const proj = inst ? projectMap.get(inst.projectId) : null;
    if (inst && proj) {
      otherHouseFadeRef.current = 0;
      setZoomTarget({
        mode: 'out',
        instance: inst,
        project: proj,
        baseY: getFloorBaseY(inst.floorLevel || 0),
      });
    } else {
      otherHouseFadeRef.current = 1;
      onReturnZoomDone?.();
    }
  }, [returnFromProjectId]);

  const updateHouse = useCallback(
    (patch: Partial<House>, skipHistory = false) => {
      const prev = houseRef.current;
      if (!skipHistory) {
        const now = performance.now();
        // Coalesce ONLY continuous slider/color-input drags (<450ms); every discrete click is its own crisp Undo step!
        const keys = Object.keys(patch);
        const isCoalescable =
          keys.length === 1 &&
          (keys[0] === 'trimColor' || keys[0] === 'sceneSettings') &&
          now - lastHistoryAtRef.current < 320;
        if (!isCoalescable) {
          setUndoStack((s) => [...s.slice(-39), prev]);
          setRedoStack([]);
        }
        lastHistoryAtRef.current = now;
      }
      const next: House = { ...prev, ...patch, updatedAt: new Date().toISOString() };
      houseRef.current = next;
      onUpdateHouse(next);
    },
    [onUpdateHouse]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const target = undoStack[undoStack.length - 1];
    const current = houseRef.current;
    lastHistoryAtRef.current = 0;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-39), current]);
    const restored: House = { ...target, updatedAt: new Date().toISOString() };
    houseRef.current = restored;
    onUpdateHouse(restored);
  }, [undoStack, onUpdateHouse]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const target = redoStack[redoStack.length - 1];
    const current = houseRef.current;
    lastHistoryAtRef.current = 0;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u.slice(-39), current]);
    const restored: House = { ...target, updatedAt: new Date().toISOString() };
    houseRef.current = restored;
    onUpdateHouse(restored);
  }, [redoStack, onUpdateHouse]);

  // Global keyboard shortcuts: Ctrl/Cmd+Z (Undo), Ctrl/Cmd+Shift+Z or Ctrl+Y (Redo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        setHouseTool('select');
        setSelectedExteriorFace(null);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  const updateRoomInstance = useCallback(
    (id: string, patch: Partial<HouseRoomInstance>, skipHistory = false) => {
      updateHouse(
        {
          rooms: houseRef.current.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        },
        skipHistory
      );
    },
    [updateHouse]
  );

  const updateOutdoorItem = useCallback(
    (id: string, patch: Partial<HouseOutdoorItem>, skipHistory = false) => {
      updateHouse(
        {
          outdoorItems: (houseRef.current.outdoorItems || []).map((o) =>
            o.id === id ? { ...o, ...patch } : o
          ),
        },
        skipHistory
      );
    },
    [updateHouse]
  );

  const handleAddFloor = () => {
    const nextCount = floorCount + 1;
    updateHouse({ floorCount: nextCount });
    setActiveFloorFilter(nextCount - 1);
  };

  const handleRemoveFloor = () => {
    if (floorCount <= 1) return;
    const targetFl = activeFloorFilter === 'all' ? floorCount - 1 : activeFloorFilter;
    if (targetFl === 0 && floorCount <= 1) return;
    const nextRooms = house.rooms
      .filter((r) => (r.floorLevel || 0) !== targetFl)
      .map((r) =>
        (r.floorLevel || 0) > targetFl
          ? { ...r, floorLevel: (r.floorLevel || 0) - 1 }
          : r
      );
    const nextRoofs = (house.roofs || [])
      .filter((rf) => rf.floorLevel !== targetFl)
      .map((rf) => (rf.floorLevel > targetFl ? { ...rf, floorLevel: rf.floorLevel - 1 } : rf));
    const nextCount = Math.max(1, floorCount - 1);
    updateHouse({ rooms: nextRooms, roofs: nextRoofs, floorCount: nextCount });
    setActiveFloorFilter(nextCount === 1 ? 'all' : Math.min(targetFl, nextCount - 1));
  };

  const handleAddRoom = (project: Project) => {
    const targetFloor = activeFloorFilter === 'all' ? 0 : activeFloorFilter;
    const sameFloor = house.rooms.filter((r) => (r.floorLevel || 0) === targetFloor);
    let maxRight = -2.5;
    let maxRightThick = 0.14;
    if (sameFloor.length > 0) {
      maxRight = -Infinity;
      for (const inst of sameFloor) {
        const p = projectMap.get(inst.projectId);
        const b = p ? polygonBounds(p.room.points) : { width: 5, depth: 4 };
        const t = p?.room.wallThickness || 0.14;
        const spanX = Math.abs(Math.cos(inst.rotationY)) * b.width + Math.abs(Math.sin(inst.rotationY)) * b.depth;
        const edge = inst.offsetX + spanX / 2;
        if (edge > maxRight) {
          maxRight = edge;
          maxRightThick = t;
        }
      }
    }
    const nb = polygonBounds(project.room.points);
    const flushGap = maxRightThick + (project.room.wallThickness || 0.14);
    const offsetX =
      sameFloor.length === 0 ? 0 : Math.round((maxRight + nb.width / 2 + flushGap) * 100) / 100;

    const newInst: HouseRoomInstance = {
      id: `hroom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      label: project.name,
      offsetX,
      offsetZ: 0,
      rotationY: 0,
      floorLevel: targetFloor,
    };

    updateHouse({ rooms: [...house.rooms, newInst] });
    setSelectedInstanceId(newInst.id);
    setSelectedOutdoorId(null);
    setSelectedExteriorFace(null);
    setMobilePanelOpen(false);
  };

  const targetRoofFloor = useMemo(() => {
    if (activeFloorFilter !== 'all') return activeFloorFilter;
    const populatedFloors = house.rooms.map((r) => r.floorLevel || 0);
    return populatedFloors.length > 0 ? Math.max(...populatedFloors) : 0;
  }, [activeFloorFilter, house.rooms]);

  const roofFloorRooms = useMemo(
    () => house.rooms.filter((r) => (r.floorLevel || 0) === targetRoofFloor),
    [house.rooms, targetRoofFloor]
  );

  const selectedRoofRoomIds = useMemo(() => {
    const validIds = roofFloorRooms.map((r) => r.id);
    const override = roofPickOverrides[targetRoofFloor];
    if (!override) return validIds;
    return override.filter((id) => validIds.includes(id));
  }, [roofFloorRooms, roofPickOverrides, targetRoofFloor]);

  const toggleRoofDraftRoom = (roomId: string) => {
    const validIds = roofFloorRooms.map((r) => r.id);
    const current = roofPickOverrides[targetRoofFloor]
      ? roofPickOverrides[targetRoofFloor].filter((id) => validIds.includes(id))
      : validIds;
    const next = current.includes(roomId)
      ? current.filter((id) => id !== roomId)
      : [...current, roomId];
    setRoofPickOverrides((prev) => ({ ...prev, [targetRoofFloor]: next }));
  };

  const toggleExistingRoofRoom = (roofId: string, roomId: string) => {
    const nextRoofs = (house.roofs || [])
      .map((rf) => {
        if (rf.id !== roofId) return rf;
        const onFloorIds = house.rooms
          .filter((r) => (r.floorLevel || 0) === rf.floorLevel)
          .map((r) => r.id);
        const cur = (rf.roomInstanceIds ?? onFloorIds).filter((id) => onFloorIds.includes(id));
        const nextIds = cur.includes(roomId)
          ? cur.filter((id) => id !== roomId)
          : [...cur, roomId];
        return { ...rf, roomInstanceIds: nextIds };
      })
      .filter((rf) => !rf.roomInstanceIds || rf.roomInstanceIds.length > 0);
    updateHouse({ roofs: nextRoofs });
  };

  const handleAddRoof = (style: HouseRoofConfig['style']) => {
    const fl = targetRoofFloor;
    const chosenIds = selectedRoofRoomIds;
    if (chosenIds.length === 0) return;

    const next: HouseRoofConfig = {
      id: `roof-${Date.now()}`,
      style,
      floorLevel: fl,
      roomInstanceIds: chosenIds,
      color: '#2e3138',
      trimColor: house.trimColor || '#ece8e0',
    };

    // Remove the newly chosen room IDs from any existing roof on the same floor so roofs don't double-stack
    const existing = (house.roofs || [])
      .map((rf) => {
        if (rf.floorLevel !== fl) return rf;
        const onFloorIds = house.rooms
          .filter((r) => (r.floorLevel || 0) === fl)
          .map((r) => r.id);
        const prevIds = (rf.roomInstanceIds ?? onFloorIds).filter((id) => onFloorIds.includes(id));
        const remaining = prevIds.filter((id) => !chosenIds.includes(id));
        return remaining.length > 0 ? { ...rf, roomInstanceIds: remaining } : null;
      })
      .filter((rf): rf is HouseRoofConfig => rf !== null);

    updateHouse({ roofs: [...existing, next] });
  };

  const handleAddOutdoor = (tpl: (typeof HOUSE_OUTDOOR_CATALOG)[number]) => {
    const newOut: HouseOutdoorItem = {
      id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ...tpl,
      position: [0, 0, 5.4],
      rotationY: 0,
    };
    updateHouse({ outdoorItems: [...(house.outdoorItems || []), newOut] });
    setSelectedOutdoorId(newOut.id);
    setSelectedInstanceId(null);
    setSelectedExteriorFace(null);
    setMobilePanelOpen(false);
  };

  const sceneSettings: SceneSettings = useMemo(
    () => ({ ...DEFAULT_SCENE_SETTINGS, ...(house.sceneSettings || {}) }),
    [house.sceneSettings]
  );

  const scenery = useMemo(
    () => resolveScenery(sceneSettings.scenery, sceneSettings.environment),
    [sceneSettings.scenery, sceneSettings.environment]
  );

  const timeLighting = useMemo(
    () => computeTimeOfDayLighting(sceneSettings.timeOfDay ?? scenery.timeOfDay, scenery.sky, 26),
    [sceneSettings.timeOfDay, scenery.timeOfDay, scenery.sky]
  );

  const roomFootprints = useMemo(
    () =>
      house.rooms
        .map((inst) => getRoomInstanceFootprint(inst, projectMap))
        .filter((fp): fp is NonNullable<typeof fp> => fp !== null)
        .map((fp) => ({
          minX: fp.outerMinX,
          maxX: fp.outerMaxX,
          minZ: fp.outerMinZ,
          maxZ: fp.outerMaxZ,
        })),
    [house.rooms, projectMap]
  );

  const selectedInstance = house.rooms.find((r) => r.id === selectedInstanceId) || null;
  const selectedProject = selectedInstance ? projectMap.get(selectedInstance.projectId) || null : null;
  const selectedOutdoor = (house.outdoorItems || []).find((o) => o.id === selectedOutdoorId) || null;
  const draggingInstance = draggingRoomId ? house.rooms.find((r) => r.id === draggingRoomId) || null : null;

  const beginZoomToRoom = useCallback(
    (inst: HouseRoomInstance, proj: Project) => {
      if (zoomTarget) return;
      setMobilePanelOpen(false);
      setDraggingRoomId(null);
      setZoomTarget({
        mode: 'in',
        instance: inst,
        project: proj,
        baseY: getFloorBaseY(inst.floorLevel || 0),
      });
    },
    [zoomTarget, getFloorBaseY]
  );

  const trimColor = house.trimColor || '#ece8e0';
  const editableDeckFloor =
    typeof activeFloorFilter === 'number' && activeFloorFilter >= 1 ? activeFloorFilter : 1;
  const activeDeckStyle = house.floorDeckStyles?.[editableDeckFloor] || {
    floorMaterial: 'hardwood_oak' as FloorMaterial,
    floorColor: '#c7a47b',
  };

  const exteriorFaceLabel: Record<'N' | 'S' | 'E' | 'W', string> = {
    N: 'North Exterior Wall',
    S: 'South Exterior Wall',
    E: 'East Exterior Wall',
    W: 'West Exterior Wall',
  };
  const activeExteriorStyle: HouseExteriorWallStyle =
    (selectedExteriorFace && house.exteriorFaceStyles?.[selectedExteriorFace]) ||
    house.exteriorSiding || { color: '#eae6df', style: 'smooth' };

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#f5f5f3] dark:bg-[#101012] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Top House Toolbar */}
      <header className="h-14 px-2.5 sm:px-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white/95 dark:bg-[#141417]/95 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 transition shrink-0"
            title="Back to Houses & Rooms"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMobilePanelOpen((o) => !o)}
            className={`lg:hidden p-2 rounded-full border transition shrink-0 flex items-center gap-1 text-xs font-medium ${
              mobilePanelOpen
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0">
            <Home className="w-4 h-4" />
          </div>

          <input
            type="text"
            value={house.name}
            onChange={(e) => updateHouse({ name: e.target.value })}
            className="font-medium text-xs sm:text-sm bg-transparent border border-transparent hover:border-zinc-200 dark:hover:border-white/10 focus:border-zinc-400 rounded-lg px-1.5 py-1 focus:outline-none truncate max-w-[120px] sm:max-w-[190px]"
          />

          {/* Multi-Floor Selector Pills + Add/Remove Floor */}
          <div className="hidden md:flex items-center gap-1 p-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200/70 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => setActiveFloorFilter('all')}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition ${
                activeFloorFilter === 'all'
                  ? 'bg-white dark:bg-[#27272c] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              All
            </button>
            {Array.from({ length: floorCount }).map((_, fl) => (
              <button
                key={fl}
                type="button"
                onClick={() => setActiveFloorFilter(fl)}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition ${
                  activeFloorFilter === fl
                    ? 'bg-white dark:bg-[#27272c] text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {fl + 1}F
              </button>
            ))}
            <button
              type="button"
              onClick={handleAddFloor}
              title="Add a new upper floor"
              className="px-2 py-0.5 rounded-full text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-white/10 flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3" /> Floor
            </button>
            {floorCount > 1 && (
              <button
                type="button"
                onClick={handleRemoveFloor}
                title="Remove active/top floor"
                className="px-2 py-0.5 rounded-full text-[11px] font-medium text-rose-500 hover:bg-rose-500/10 flex items-center gap-0.5"
              >
                <Minus className="w-3 h-3" /> Floor
              </button>
            )}
          </div>

          {totalSharedDoors > 0 && (
            <span className="hidden xl:inline-flex px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium shrink-0">
              {totalSharedDoors} shared {totalSharedDoors === 1 ? 'door' : 'doors'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200/70 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo (Ctrl+Z)"
              className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-[#27272c] disabled:opacity-35 disabled:hover:bg-transparent transition"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-[#27272c] disabled:opacity-35 disabled:hover:bg-transparent transition"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Dedicated Tool Mode: Select Room vs Paint Exterior Wall */}
          <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200/70 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setHouseTool('select');
                setSelectedExteriorFace(null);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 transition ${
                houseTool === 'select'
                  ? 'bg-white dark:bg-[#27272c] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
              title="Click rooms to select, drag, or enter"
            >
              <MousePointer2 className="w-3 h-3" /> Select
            </button>
            <button
              type="button"
              onClick={() => {
                setHouseTool('paint_wall');
                setSelectedInstanceId(null);
                setSelectedOutdoorId(null);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 transition ${
                houseTool === 'paint_wall'
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
              title="Click any exterior wall face to paint its siding"
            >
              <Paintbrush className="w-3 h-3" /> Paint Wall
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSceneSettings((s) => !s)}
            className={`px-3 py-1.5 rounded-full border text-xs font-medium flex items-center gap-1 transition ${
              showSceneSettings
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                : 'border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Camera & Light</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCeiling((c) => !c)}
            className={`hidden md:inline-flex px-3 py-1.5 rounded-full border text-xs font-medium items-center gap-1 transition ${
              showCeiling
                ? 'bg-zinc-900/10 dark:bg-white/15 border-zinc-300 dark:border-white/20 text-zinc-900 dark:text-white'
                : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {showCeiling ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Ceiling
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {mobilePanelOpen && (
          <div className="lg:hidden fixed inset-0 top-14 bg-black/50 z-30" onClick={() => setMobilePanelOpen(false)} />
        )}

        {/* Modular Left Sidebar: Rooms | Build (w/ Outdoor & Roofs) | Scenery */}
        <aside
          className={`${
            mobilePanelOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          } fixed lg:static top-14 bottom-0 left-0 z-40 lg:z-10 w-80 max-w-[88vw] border-r border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#141417] flex flex-col transition-transform duration-200`}
        >
          <div className="grid grid-cols-3 p-2 gap-1 border-b border-zinc-200/80 dark:border-white/[0.07]">
            {[
              { id: 'rooms' as const, label: 'Rooms', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'build' as const, label: 'Build', icon: <Hammer className="w-3.5 h-3.5" /> },
              { id: 'scenery' as const, label: 'Scenery', icon: <Trees className="w-3.5 h-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSidebarTab(t.id)}
                className={`py-2 rounded-xl text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition ${
                  sidebarTab === t.id
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-5">
            {sidebarTab === 'rooms' && (
              <>
                {/* Mobile floor controls */}
                <div className="md:hidden flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setActiveFloorFilter('all')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${activeFloorFilter === 'all' ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950' : 'bg-zinc-100 dark:bg-white/5'}`}
                  >
                    All
                  </button>
                  {Array.from({ length: floorCount }).map((_, fl) => (
                    <button
                      key={fl}
                      type="button"
                      onClick={() => setActiveFloorFilter(fl)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${activeFloorFilter === fl ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950' : 'bg-zinc-100 dark:bg-white/5'}`}
                    >
                      {fl + 1}F
                    </button>
                  ))}
                  <button type="button" onClick={handleAddFloor} className="px-2.5 py-1 rounded-full text-[11px] border border-zinc-200 dark:border-white/10">
                    + Floor
                  </button>
                  {floorCount > 1 && (
                    <button type="button" onClick={handleRemoveFloor} className="px-2.5 py-1 rounded-full text-[11px] text-rose-500 border border-rose-500/30">
                      - Floor
                    </button>
                  )}
                </div>

                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    Rooms in House ({house.rooms.length})
                  </h2>
                  {house.rooms.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-zinc-300 dark:border-white/15 text-center text-xs text-zinc-500">
                      Add saved rooms below to build your house.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {house.rooms.map((inst) => {
                        const proj = projectMap.get(inst.projectId);
                        const isSel = selectedInstanceId === inst.id;
                        const bounds = proj ? polygonBounds(proj.room.points) : null;
                        return (
                          <div
                            key={inst.id}
                            onClick={() => {
                              setSelectedInstanceId(inst.id);
                              setSelectedOutdoorId(null);
                              setSelectedExteriorFace(null);
                            }}
                            className={`p-2.5 rounded-xl border cursor-pointer transition flex items-start justify-between gap-2 ${
                              isSel
                                ? 'border-zinc-900 dark:border-white/40 bg-zinc-100 dark:bg-white/[0.08]'
                                : 'border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/60 dark:bg-white/[0.02]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">
                                {proj ? proj.name : `${inst.label || 'Deleted Room'} (missing)`}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 font-mono mt-0.5">
                                Floor {(inst.floorLevel || 0) + 1}
                                {bounds ? ` · ${formatLength(bounds.width, house.unit)} × ${formatLength(bounds.depth, house.unit)}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {proj && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    beginZoomToRoom(inst, proj);
                                  }}
                                  className="p-1.5 rounded-lg bg-zinc-200/70 dark:bg-white/10 hover:bg-zinc-300 dark:hover:bg-white/20 transition"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateHouse({ rooms: house.rooms.filter((r) => r.id !== inst.id) });
                                  if (selectedInstanceId === inst.id) setSelectedInstanceId(null);
                                }}
                                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-zinc-400 hover:text-rose-500 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-zinc-200/80 dark:border-white/10">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    Add Saved Room {activeFloorFilter !== 'all' ? `(to ${activeFloorFilter + 1}F)` : ''}
                  </h2>
                  <div className="flex flex-col gap-1.5">
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddRoom(p)}
                        className="w-full p-2.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.07] hover:border-zinc-400 dark:hover:border-white/20 bg-white dark:bg-white/[0.02] text-left flex items-center justify-between gap-2 transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Box className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className="text-xs font-medium truncate">{p.name}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-[11px] font-medium shrink-0">
                          + Add
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {sidebarTab === 'build' && (
              <div className="flex flex-col gap-4">
                {/* Clean Sub-Tab Navigation */}
                <div className="grid grid-cols-4 p-1 rounded-xl bg-zinc-100 dark:bg-white/[0.05] border border-zinc-200/70 dark:border-white/[0.06] gap-0.5">
                  {[
                    { id: 'exterior' as const, label: 'Exterior', icon: <Paintbrush className="w-3 h-3" /> },
                    { id: 'roofs' as const, label: 'Roofs', icon: <RoofIcon className="w-3 h-3" /> },
                    { id: 'floors' as const, label: 'Floors', icon: <Layers2 className="w-3 h-3" /> },
                    { id: 'outdoor' as const, label: 'Outdoor', icon: <Fence className="w-3 h-3" /> },
                  ].map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setBuildSubTab(sub.id)}
                      className={`py-1.5 rounded-lg text-[10.5px] font-medium flex flex-col items-center gap-0.5 transition ${
                        buildSubTab === sub.id
                          ? 'bg-white dark:bg-[#27272c] text-zinc-900 dark:text-white shadow-sm'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      {sub.icon}
                      {sub.label}
                    </button>
                  ))}
                </div>

                {/* EXTERIOR SUB-TAB */}
                {buildSubTab === 'exterior' && (
                  <div className="flex flex-col gap-4">
                    {/* Paint Wall Tool Callout */}
                    <button
                      type="button"
                      onClick={() => {
                        const next = houseTool === 'paint_wall' ? 'select' : 'paint_wall';
                        setHouseTool(next);
                        if (next === 'paint_wall') {
                          setSelectedInstanceId(null);
                          setSelectedOutdoorId(null);
                        } else {
                          setSelectedExteriorFace(null);
                        }
                      }}
                      className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                        houseTool === 'paint_wall'
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-white/10 bg-zinc-50/80 dark:bg-white/[0.03] hover:border-zinc-400 dark:hover:border-white/25'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <Paintbrush className="w-3.5 h-3.5" />
                          {houseTool === 'paint_wall' ? 'Paint Wall Tool Active' : 'Paint Single Wall Face'}
                        </div>
                        <div
                          className={`text-[10.5px] mt-0.5 ${
                            houseTool === 'paint_wall' ? 'text-white/75 dark:text-zinc-600' : 'text-zinc-500'
                          }`}
                        >
                          {houseTool === 'paint_wall'
                            ? 'Click any exterior wall face in 3D to edit just that side.'
                            : 'Activate to click one exterior side without changing interiors.'}
                        </div>
                      </div>
                    </button>

                    {/* Siding Material Cards — edits selected wall face when one is picked, otherwise ALL walls! */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          {selectedExteriorFace
                            ? exteriorFaceLabel[selectedExteriorFace]
                            : 'All Exterior Walls'}
                        </h3>
                        <span className="text-[10.5px] text-zinc-400 capitalize">
                          {(
                            (selectedExteriorFace
                              ? activeExteriorStyle.style
                              : house.exteriorSiding?.style) || 'smooth'
                          ).replace('_', ' ')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {SIDING_STYLES.map((st) => {
                          const targetStyle = selectedExteriorFace
                            ? activeExteriorStyle
                            : house.exteriorSiding || { color: '#eae6df', style: 'smooth' as const };
                          const active = (targetStyle.style || 'smooth') === st.id;
                          const bgColor = targetStyle.color || '#eae6df';
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                if (selectedExteriorFace) {
                                  updateHouse({
                                    exteriorFaceStyles: {
                                      ...(house.exteriorFaceStyles || {}),
                                      [selectedExteriorFace]: { ...activeExteriorStyle, style: st.id },
                                    },
                                  });
                                } else {
                                  updateHouse({
                                    exteriorSiding: { color: bgColor, style: st.id },
                                    exteriorFaceStyles: {},
                                  });
                                }
                              }}
                              className={`p-1.5 rounded-xl border flex flex-col items-center gap-1.5 transition ${
                                active
                                  ? 'border-zinc-900 dark:border-white bg-zinc-100 dark:bg-white/[0.08] ring-1 ring-zinc-900/20 dark:ring-white/30'
                                  : 'border-zinc-200/80 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/20'
                              }`}
                            >
                              <span
                                className="w-full h-7 rounded-md border border-black/10 dark:border-white/15 overflow-hidden relative"
                                style={{
                                  backgroundColor: bgColor,
                                  backgroundImage:
                                    st.id === 'clapboard'
                                      ? 'repeating-linear-gradient(to bottom, transparent 0 5px, rgba(0,0,0,0.22) 5px 6px)'
                                      : st.id === 'brick'
                                        ? 'repeating-linear-gradient(to bottom, rgba(255,255,255,0.45) 0 1px, transparent 1px 7px), repeating-linear-gradient(to right, rgba(255,255,255,0.4) 0 1px, transparent 1px 14px)'
                                        : st.id === 'stone'
                                          ? 'radial-gradient(circle at 30% 40%, rgba(0,0,0,0.18) 2px, transparent 3px), radial-gradient(circle at 70% 70%, rgba(0,0,0,0.15) 3px, transparent 4px)'
                                          : st.id === 'modern_panel'
                                            ? 'linear-gradient(to right, transparent 32%, rgba(0,0,0,0.35) 32% 35%, transparent 35% 66%, rgba(0,0,0,0.35) 66% 69%, transparent 69%), linear-gradient(to bottom, transparent 48%, rgba(0,0,0,0.35) 48% 52%, transparent 52%)'
                                            : undefined,
                                }}
                              />
                              <span className="text-[10.5px] font-medium">{st.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Siding Color — edits selected wall face when one is picked, otherwise ALL walls! */}
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                        Siding Color
                      </h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        {SIDING_COLORS.map((hex) => {
                          const curStyle = selectedExteriorFace
                            ? activeExteriorStyle
                            : house.exteriorSiding || { color: '#eae6df', style: 'smooth' as const };
                          const cur = (curStyle.color || '#eae6df').toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => {
                                if (selectedExteriorFace) {
                                  updateHouse({
                                    exteriorFaceStyles: {
                                      ...(house.exteriorFaceStyles || {}),
                                      [selectedExteriorFace]: { ...activeExteriorStyle, color: hex },
                                    },
                                  });
                                } else {
                                  updateHouse({
                                    exteriorSiding: {
                                      color: hex,
                                      style: house.exteriorSiding?.style || 'smooth',
                                    },
                                    exteriorFaceStyles: {},
                                  });
                                }
                              }}
                              className={`w-7 h-7 rounded-full border transition ${
                                cur === hex.toLowerCase()
                                  ? 'ring-2 ring-zinc-900 dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-[#141417] border-transparent'
                                  : 'border-black/15 dark:border-white/25'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          );
                        })}
                        <input
                          type="color"
                          value={
                            (selectedExteriorFace
                              ? activeExteriorStyle.color
                              : house.exteriorSiding?.color) || '#eae6df'
                          }
                          onChange={(e) => {
                            if (selectedExteriorFace) {
                              updateHouse({
                                exteriorFaceStyles: {
                                  ...(house.exteriorFaceStyles || {}),
                                  [selectedExteriorFace]: {
                                    ...activeExteriorStyle,
                                    color: e.target.value,
                                  },
                                },
                              });
                            } else {
                              updateHouse({
                                exteriorSiding: {
                                  color: e.target.value,
                                  style: house.exteriorSiding?.style || 'smooth',
                                },
                                exteriorFaceStyles: {},
                              });
                            }
                          }}
                          className="w-7 h-7 rounded-full cursor-pointer"
                          title="Custom siding color"
                        />
                      </div>
                    </div>

                    {/* Exterior Trim Color */}
                    <div className="pt-3 border-t border-zinc-200/70 dark:border-white/[0.07]">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                        Trim & Fascia Color
                      </h3>
                      <p className="text-[10.5px] text-zinc-500 mb-2">
                        Corner boards, moldings, floor bands, and roof fascia.
                      </p>
                      <div className="flex items-center gap-2 flex-wrap">
                        {TRIM_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => updateHouse({ trimColor: hex })}
                            className={`w-7 h-7 rounded-full border transition ${
                              trimColor.toLowerCase() === hex.toLowerCase()
                                ? 'ring-2 ring-zinc-900 dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-[#141417] border-transparent'
                                : 'border-black/15 dark:border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={trimColor}
                          onChange={(e) => updateHouse({ trimColor: e.target.value })}
                          className="w-7 h-7 rounded-full cursor-pointer"
                          title="Custom trim color"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ROOFS SUB-TAB */}
                {buildSubTab === 'roofs' && (
                  <div className="flex flex-col gap-3.5">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Apply to {targetRoofFloor + 1}F Rooms
                        </h3>
                        {roofFloorRooms.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setRoofPickOverrides((prev) => ({
                                ...prev,
                                [targetRoofFloor]:
                                  selectedRoofRoomIds.length === roofFloorRooms.length
                                    ? []
                                    : roofFloorRooms.map((r) => r.id),
                              }))
                            }
                            className="text-[10.5px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                          >
                            {selectedRoofRoomIds.length === roofFloorRooms.length ? 'Clear all' : 'Select all'}
                          </button>
                        )}
                      </div>

                      {house.rooms.length === 0 ? (
                        <div className="p-3 rounded-xl border border-dashed border-zinc-300 dark:border-white/15 text-[11px] text-zinc-500">
                          Add rooms in the Rooms tab first.
                        </div>
                      ) : (
                        <div className="p-2 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-white/[0.02] flex flex-col gap-1 max-h-44 overflow-y-auto">
                          {house.rooms.map((inst) => {
                            const proj = projectMap.get(inst.projectId);
                            const name = proj?.name || inst.label || 'Room';
                            const fl = inst.floorLevel || 0;
                            const onFloor = fl === targetRoofFloor;
                            const checked = onFloor && selectedRoofRoomIds.includes(inst.id);
                            const covered = onFloor && isRoomCoveredByUpperFloor(inst, house.rooms, projectMap);
                            return (
                              <label
                                key={inst.id}
                                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs select-none ${
                                  onFloor
                                    ? 'cursor-pointer hover:bg-zinc-200/50 dark:hover:bg-white/[0.06] text-zinc-800 dark:text-zinc-200'
                                    : 'cursor-not-allowed text-zinc-400 dark:text-zinc-600 opacity-55'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={!onFloor}
                                    onChange={() => toggleRoofDraftRoom(inst.id)}
                                    className="rounded border-zinc-300 dark:border-white/20 accent-zinc-900 dark:accent-zinc-100 disabled:cursor-not-allowed"
                                  />
                                  <span className="truncate">{name}</span>
                                </span>
                                <span
                                  className={`text-[10px] font-mono shrink-0 ${
                                    covered ? 'text-amber-500 font-medium' : 'text-zinc-400'
                                  }`}
                                >
                                  {covered ? 'Covered' : `${fl + 1}F`}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Add Roof Style Cards */}
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Add Roof Style
                      </h3>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'gable', label: 'Gable', path: 'M4 22 L18 8 L32 22 Z' },
                            { id: 'hip', label: 'Hip', path: 'M4 22 L12 10 L24 10 L32 22 Z' },
                            { id: 'flat', label: 'Flat', path: 'M4 15 L32 15 L32 22 L4 22 Z' },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            disabled={selectedRoofRoomIds.length === 0}
                            onClick={() => handleAddRoof(st.id)}
                            className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25 bg-zinc-50/70 dark:bg-white/[0.03] flex flex-col items-center gap-1 text-xs font-medium transition disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <svg viewBox="0 0 36 26" className="w-8 h-6 fill-current opacity-75">
                              <path d={st.path} />
                            </svg>
                            {st.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-[10.5px] text-zinc-400 mt-1.5">
                        Roofs auto-hide under upper rooms and clip flush against touching walls.
                      </p>
                    </div>

                    {/* Active Roofs */}
                    {(house.roofs || []).length > 0 && (
                      <div className="pt-3 border-t border-zinc-200/70 dark:border-white/[0.07] flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                            Active Roofs ({(house.roofs || []).length})
                          </h3>
                          <div className="flex gap-1">
                            {ROOF_COLORS.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() =>
                                  updateHouse({
                                    roofs: (house.roofs || []).map((r) => ({ ...r, color: c })),
                                  })
                                }
                                className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                                style={{ backgroundColor: c }}
                                title={`Set all roofs to ${c}`}
                              />
                            ))}
                          </div>
                        </div>
                        {(house.roofs || []).map((rf) => {
                          const onFloorIds = house.rooms
                            .filter((r) => (r.floorLevel || 0) === rf.floorLevel)
                            .map((r) => r.id);
                          const activeIds = (rf.roomInstanceIds ?? onFloorIds).filter((id) =>
                            onFloorIds.includes(id)
                          );
                          const clusters = computeRoofRenderClusters(rf, house.rooms, projectMap);
                          return (
                            <div
                              key={rf.id}
                              className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] flex flex-col gap-1.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="capitalize font-semibold">
                                    {rf.style} · {rf.floorLevel + 1}F
                                  </span>
                                  {clusters.length === 0 && (
                                    <span className="ml-1.5 text-[10px] text-amber-500 font-medium">
                                      Covered
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    type="color"
                                    value={rf.color}
                                    onChange={(e) =>
                                      updateHouse({
                                        roofs: (house.roofs || []).map((r) =>
                                          r.id === rf.id ? { ...r, color: e.target.value } : r
                                        ),
                                      })
                                    }
                                    className="w-5 h-5 rounded cursor-pointer"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateHouse({ roofs: (house.roofs || []).filter((r) => r.id !== rf.id) })
                                    }
                                    className="text-zinc-400 hover:text-rose-500"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <div className="flex flex-col gap-0.5 pt-1 border-t border-zinc-200/60 dark:border-white/[0.06]">
                                {house.rooms.map((inst) => {
                                  const proj = projectMap.get(inst.projectId);
                                  const name = proj?.name || inst.label || 'Room';
                                  const fl = inst.floorLevel || 0;
                                  const onFloor = fl === rf.floorLevel;
                                  const checked = onFloor && activeIds.includes(inst.id);
                                  const covered = onFloor && isRoomCoveredByUpperFloor(inst, house.rooms, projectMap);
                                  return (
                                    <label
                                      key={`${rf.id}-${inst.id}`}
                                      className={`flex items-center justify-between gap-2 px-1 py-0.5 rounded text-[11px] select-none ${
                                        onFloor
                                          ? 'cursor-pointer text-zinc-700 dark:text-zinc-300'
                                          : 'cursor-not-allowed text-zinc-400 dark:text-zinc-600 opacity-55'
                                      }`}
                                    >
                                      <span className="flex items-center gap-1.5 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          disabled={!onFloor}
                                          onChange={() => toggleExistingRoofRoom(rf.id, inst.id)}
                                          className="rounded border-zinc-300 dark:border-white/20 accent-zinc-900 dark:accent-zinc-100 disabled:cursor-not-allowed"
                                        />
                                        <span className="truncate">{name}</span>
                                      </span>
                                      <span className="text-[9.5px] font-mono text-zinc-400 shrink-0">
                                        {covered ? 'Covered' : `${fl + 1}F`}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* FLOORS SUB-TAB */}
                {buildSubTab === 'floors' && (
                  <div className="flex flex-col gap-3.5">
                    {floorCount <= 1 ? (
                      <div className="p-4 rounded-xl border border-dashed border-zinc-300 dark:border-white/15 text-center flex flex-col items-center gap-2">
                        <Layers2 className="w-5 h-5 text-zinc-400" />
                        <p className="text-xs text-zinc-500">
                          Add a second floor to customize continuous upper-floor slabs while preserving lower ceilings.
                        </p>
                        <button
                          type="button"
                          onClick={handleAddFloor}
                          className="px-3.5 py-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium"
                        >
                          + Add 2F Floor
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1 flex-wrap">
                          {Array.from({ length: floorCount - 1 }).map((_, i) => {
                            const fl = i + 1;
                            return (
                              <button
                                key={fl}
                                type="button"
                                onClick={() => setActiveFloorFilter(fl)}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                                  editableDeckFloor === fl
                                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                    : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-500'
                                }`}
                              >
                                {fl + 1}F Slab
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          Flush continuous slab spanning the outer walls. Lower room ceilings keep their own color underneath.
                        </p>
                        <div>
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                            Flooring Pattern
                          </h3>
                          <div className="grid grid-cols-3 gap-1.5">
                            {FLOOR_DECK_MATERIALS.map((fm) => (
                              <button
                                key={fm.id}
                                type="button"
                                onClick={() =>
                                  updateHouse({
                                    floorDeckStyles: {
                                      ...(house.floorDeckStyles || {}),
                                      [editableDeckFloor]: {
                                        ...activeDeckStyle,
                                        floorMaterial: fm.id,
                                      },
                                    },
                                  })
                                }
                                className={`py-2 rounded-xl text-[11px] font-medium border transition ${
                                  activeDeckStyle.floorMaterial === fm.id
                                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400 hover:border-zinc-300'
                                }`}
                              >
                                {fm.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                            Floor Color
                          </h3>
                          <div className="flex items-center gap-2 flex-wrap">
                            {FLOOR_DECK_COLORS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() =>
                                  updateHouse({
                                    floorDeckStyles: {
                                      ...(house.floorDeckStyles || {}),
                                      [editableDeckFloor]: {
                                        ...activeDeckStyle,
                                        floorColor: hex,
                                      },
                                    },
                                  })
                                }
                                className={`w-7 h-7 rounded-full border transition ${
                                  activeDeckStyle.floorColor.toLowerCase() === hex.toLowerCase()
                                    ? 'ring-2 ring-zinc-900 dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-[#141417] border-transparent'
                                    : 'border-black/15 dark:border-white/25'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                            <input
                              type="color"
                              value={activeDeckStyle.floorColor}
                              onChange={(e) =>
                                updateHouse({
                                  floorDeckStyles: {
                                    ...(house.floorDeckStyles || {}),
                                    [editableDeckFloor]: {
                                      ...activeDeckStyle,
                                      floorColor: e.target.value,
                                    },
                                  },
                                })
                              }
                              className="w-7 h-7 rounded-full cursor-pointer"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* OUTDOOR SUB-TAB */}
                {buildSubTab === 'outdoor' && (
                  <div className="flex flex-col gap-3">
                    <p className="text-[11px] text-zinc-500">
                      Click any item to add it around your house. Select and drag in 3D to position.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {HOUSE_OUTDOOR_CATALOG.map((tpl) => (
                        <button
                          key={tpl.subtype}
                          type="button"
                          onClick={() => handleAddOutdoor(tpl)}
                          className="p-3 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:border-zinc-400 dark:hover:border-white/25 bg-zinc-50/70 dark:bg-white/[0.03] text-left flex flex-col gap-1 transition"
                        >
                          <span className="text-xs font-medium">{tpl.name}</span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            {tpl.dimensions.width.toFixed(1)}m × {tpl.dimensions.height.toFixed(1)}m
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {sidebarTab === 'scenery' && (
              <SceneryControls
                scenery={scenery}
                onChange={(nextScenery) =>
                  updateHouse({
                    sceneSettings: {
                      ...sceneSettings,
                      scenery: nextScenery,
                      timeOfDay: nextScenery.timeOfDay,
                    },
                  })
                }
              />
            )}
          </div>
        </aside>

        {/* Unified 3D House Viewport */}
        <main
          className={`flex-1 relative min-w-0 select-none ${isMobile ? 'touch-none' : ''} ${
            scenery.sky === 'studio'
              ? 'bg-gradient-to-b from-[#ececea] to-[#dbdbd7] dark:from-[#161619] dark:to-[#0c0c0e]'
              : 'bg-[#090d16]'
          }`}
        >
          {showSceneSettings && (
            <SceneSettingsPopover
              settings={sceneSettings}
              unit={house.unit}
              hideSceneryTab
              onChange={(patch) => updateHouse({ sceneSettings: { ...sceneSettings, ...patch } })}
              onReset={() => updateHouse({ sceneSettings: { ...DEFAULT_SCENE_SETTINGS } })}
              onClose={() => setShowSceneSettings(false)}
            />
          )}

          <Canvas
            shadows={sceneSettings.shadowsEnabled}
            gl={{
              toneMapping: THREE.NeutralToneMapping,
              toneMappingExposure: 1.0,
              preserveDrawingBuffer: true,
            }}
            camera={{ position: [10, 9.2, 12], fov: sceneSettings.fov }}
            onPointerMissed={() => {
              setSelectedInstanceId(null);
              setSelectedOutdoorId(null);
              setSelectedExteriorFace(null);
            }}
          >
            <HouseCanvasReadySignal onReady={onCanvasReady} />
            <HouseCameraFovSync fov={sceneSettings.fov} />
            <HouseCameraWasd
              controlsRef={orbitRef}
              disabled={Boolean(draggingRoomId || draggingOutdoorId || zoomTarget)}
            />

            <ambientLight
              intensity={
                scenery.weather === 'rain'
                  ? timeLighting.ambientIntensity * 0.88
                  : timeLighting.ambientIntensity
              }
            />
            <hemisphereLight args={[timeLighting.hemiSky, timeLighting.hemiGround, 0.58]} />
            <directionalLight
              position={timeLighting.sunPosition}
              intensity={
                scenery.weather === 'rain'
                  ? timeLighting.sunIntensity * 0.52
                  : scenery.weather === 'snow'
                    ? timeLighting.sunIntensity * 0.68
                    : timeLighting.sunIntensity
              }
              color={timeLighting.sunColor}
              castShadow={sceneSettings.shadowsEnabled}
              shadow-mapSize={[2048, 2048]}
              shadow-camera-left={-38}
              shadow-camera-right={38}
              shadow-camera-top={38}
              shadow-camera-bottom={-38}
              shadow-camera-far={120}
              shadow-radius={3}
              shadow-bias={-0.0004}
            />

            <OutsideEnvironment3D
              preset={sceneSettings.environment}
              scenery={scenery}
              timeOfDay={sceneSettings.timeOfDay ?? scenery.timeOfDay}
              theme={theme}
              sunAzimuth={sceneSettings.sunAzimuth}
              sunElevation={sceneSettings.sunElevation}
              roomFootprints={roomFootprints}
            />

            <RoomZoomTransition
              mode={zoomTarget?.mode || 'in'}
              returnCameraPose={returnCameraPose}
              holdReveal={holdReturnReveal}
              pendingReturn={Boolean(returnFromProjectId)}
              target={zoomTarget ? { instance: zoomTarget.instance, project: zoomTarget.project, baseY: zoomTarget.baseY } : null}
              controlsRef={orbitRef}
              onOtherHouseFadeRef={otherHouseFadeRef}
              onComplete={(projectId, mode, snap) => {
                if (mode === 'in') onOpenRoom(projectId, snap);
                else {
                  setZoomTarget(null);
                  onReturnZoomDone?.();
                }
              }}
            />

            {/* Shared Doorway Floor Thresholds per Floor */}
            {Object.entries(sharedByFloor).map(([flStr, data]) => {
              const fl = Number(flStr);
              const y = getFloorBaseY(fl);
              if (activeFloorFilter !== 'all' && fl !== activeFloorFilter) return null;
              return data.thresholdPatches.map((patch) => (
                <SharedDoorwayFloor key={patch.id} patch={patch} y={y} />
              ));
            })}

            <GroundDragPlane
              activeId={draggingRoomId || draggingOutdoorId}
              y={draggingInstance ? getFloorBaseY(draggingInstance.floorLevel || 0) : 0}
              rawMode={Boolean(draggingRoomId)}
              dragOffsetRef={dragOffsetRef}
              onDragMove={(x, z) => {
                if (draggingRoomId && draggingInstance) {
                  const snapped = computeRoomDragSnap(
                    draggingInstance,
                    x,
                    z,
                    house.rooms,
                    projectMap
                  );
                  setDragSnapLabel(snapped.snappedLabel);
                  updateRoomInstance(draggingRoomId, { offsetX: snapped.x, offsetZ: snapped.z }, true);
                } else if (draggingOutdoorId) {
                  setDragSnapLabel(null);
                  updateOutdoorItem(draggingOutdoorId, { position: [x, 0, z] }, true);
                }
              }}
              onDragEnd={() => {
                setDraggingRoomId(null);
                setDraggingOutdoorId(null);
                setDragSnapLabel(null);
              }}
            />

            {house.rooms.map((inst) => {
              const proj = projectMap.get(inst.projectId);
              if (!proj) return null;
              const fl = inst.floorLevel || 0;
              const baseY = getFloorBaseY(fl);
              const sd = sharedByFloor[fl]?.byInstanceId[inst.id];
              const isIsolating = activeFloorFilter !== 'all';
              const isOffFloorGhost = isIsolating && fl !== activeFloorFilter;
              const isBelowActiveFloor = isIsolating && fl === activeFloorFilter - 1;
              const hasUpperRooms = house.rooms.some((r) => (r.floorLevel || 0) > fl);
              const effectiveProj: Project = {
                ...proj,
                room: {
                  ...proj.room,
                  // Keep lower room ceilings intact at their own ceilingColor underneath upper floor decks!
                  showCeiling:
                    showCeiling ||
                    (!isIsolating && hasUpperRooms) ||
                    isBelowActiveFloor ||
                    (!isIsolating && floorCount > fl + 1),
                },
              };

              const isReturningOrigin =
                (zoomTarget?.mode === 'out' && zoomTarget.instance.id === inst.id) ||
                (!zoomTarget && returnFromProjectId === inst.projectId);
              const isFadingOther =
                (zoomTarget?.mode === 'out' || Boolean(returnFromProjectId)) && !isReturningOrigin;

              const roomNode = (
                <RoomInstance3D
                  key={inst.id}
                  instance={inst}
                  project={effectiveProj}
                  baseY={baseY}
                  sharedData={sd}
                  exteriorSiding={house.exteriorSiding}
                  exteriorFaceStyles={house.exteriorFaceStyles}
                  selectedExteriorFace={selectedExteriorFace}
                  trimColor={trimColor}
                  isOffFloorGhost={isOffFloorGhost}
                  ceilingAsSolidFloor={false}
                  selected={selectedInstanceId === inst.id}
                  aoEnabled={sceneSettings.aoEnabled}
                  aoIntensity={sceneSettings.aoIntensity}
                  onSelect={() => {
                    if (houseTool === 'paint_wall') return;
                    setSelectedInstanceId(inst.id);
                    setSelectedOutdoorId(null);
                    setSelectedExteriorFace(null);
                  }}
                  onExteriorFaceClick={(cardinal) => {
                    if (houseTool !== 'paint_wall') {
                      setSelectedInstanceId(inst.id);
                      setSelectedOutdoorId(null);
                      setSelectedExteriorFace(null);
                      return;
                    }
                    setSelectedExteriorFace(cardinal);
                    setSelectedInstanceId(null);
                    setSelectedOutdoorId(null);
                  }}
                  onStartDrag={(hitPoint) => {
                    if (houseTool === 'paint_wall') return;
                    dragOffsetRef.current = {
                      dx: inst.offsetX - hitPoint.x,
                      dz: inst.offsetZ - hitPoint.z,
                    };
                    setUndoStack((s) => [...s.slice(-39), houseRef.current]);
                    setRedoStack([]);
                    setDraggingRoomId(inst.id);
                  }}
                  onDoubleClick={() => beginZoomToRoom(inst, proj)}
                />
              );

              return (
                <OtherHousePartFader key={inst.id} fadeRef={otherHouseFadeRef} active={isFadingOther}>
                  {roomNode}
                </OtherHousePartFader>
              );
            })}

            {/* Per-Room Flush Editable Upper-Floor Slabs (2F+ — ONLY where a room exists directly below!) */}
            <OtherHousePartFader fadeRef={otherHouseFadeRef} active={zoomTarget?.mode === 'out' || Boolean(returnFromProjectId)}>
              {Array.from({ length: Math.max(0, floorCount - 1) }).map((_, i) => {
                const fl = i + 1; // 1 = 2F, 2 = 3F, ...
                if (activeFloorFilter !== 'all' && fl > activeFloorFilter) return null;
                const lowerRooms = house.rooms.filter((r) => (r.floorLevel || 0) === fl - 1);
                if (lowerRooms.length === 0) return null;
                const deckStyle = house.floorDeckStyles?.[fl] || {
                  floorMaterial: 'hardwood_oak' as FloorMaterial,
                  floorColor: '#c7a47b',
                };
                return (
                  <UpperFloorDeckLayer
                    key={`deck-${fl}`}
                    lowerRooms={lowerRooms}
                    projectMap={projectMap}
                    sharedByInstanceId={sharedByFloor[fl - 1]?.byInstanceId}
                    baseY={getFloorBaseY(fl)}
                    floorMaterial={deckStyle.floorMaterial}
                    floorColor={deckStyle.floorColor}
                    trimColor={trimColor}
                  />
                );
              })}
            </OtherHousePartFader>

            {/* Auto-Snapped House Roofs — only over selected, EXPOSED ceilings, clipped flush at touching walls! */}
            <OtherHousePartFader fadeRef={otherHouseFadeRef} active={zoomTarget?.mode === 'out' || Boolean(returnFromProjectId)}>
              {(house.roofs || []).map((rf) => {
                if (activeFloorFilter !== 'all' && rf.floorLevel > activeFloorFilter) return null;
                const clusters = computeRoofRenderClusters(rf, house.rooms, projectMap);
                if (clusters.length === 0) return null;
                const hasHigherDeck = floorCount > rf.floorLevel + 1;
                const roofBaseY =
                  getFloorBaseY(rf.floorLevel) +
                  ((floorHeights[rf.floorLevel] || 2.9) - (hasHigherDeck ? 0 : 0.16));
                return clusters.map((cluster) => {
                  const clipped = computeClippedRoofBounds(
                    cluster,
                    rf,
                    house.rooms,
                    projectMap,
                    rf.overhang ?? 0.36
                  );
                  return (
                    <HouseRoofMesh
                      key={cluster.key}
                      roof={{ ...rf, trimColor }}
                      bounds={clipped.bounds}
                      clippedSides={clipped.clippedSides}
                      boundsAlreadyIncludesOverhang
                      snowCover={scenery.season === 'winter'}
                      baseY={roofBaseY}
                    />
                  );
                });
              })}
            </OtherHousePartFader>

            {/* Outdoor & Fencing Items */}
            <OtherHousePartFader fadeRef={otherHouseFadeRef} active={zoomTarget?.mode === 'out' || Boolean(returnFromProjectId)}>
              {(house.outdoorItems || []).map((oi) => (
                <group
                  key={oi.id}
                  position={oi.position}
                  rotation={[0, oi.rotationY, 0]}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || selectedOutdoorId !== oi.id) return;
                    e.stopPropagation();
                    dragOffsetRef.current = {
                      dx: oi.position[0] - e.point.x,
                      dz: oi.position[2] - e.point.z,
                    };
                    setUndoStack((s) => [...s.slice(-39), houseRef.current]);
                    setRedoStack([]);
                    setDraggingOutdoorId(oi.id);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedOutdoorId(oi.id);
                    setSelectedInstanceId(null);
                    setSelectedExteriorFace(null);
                  }}
                >
                  <HouseOutdoorMesh
                    item={oi}
                    selected={selectedOutdoorId === oi.id}
                    season={scenery.season || 'summer'}
                  />
                </group>
              ))}
            </OtherHousePartFader>

            {sceneSettings.aoEnabled && (
              <ContactShadows position={[0, 0.002, 0]} opacity={0.3} scale={46} blur={2.1} far={5} />
            )}

            <OrbitControls
              ref={orbitRef}
              makeDefault
              enabled={!draggingRoomId && !draggingOutdoorId && !zoomTarget}
              minDistance={2}
              maxDistance={68}
              maxPolarAngle={Math.PI / 2 - 0.02}
              target={[0, 1.4, 0]}
            />
          </Canvas>

          {/* Unified Exterior Wall Siding Card (edits ONE side across all rooms facing that direction!) */}
          {selectedExteriorFace && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-4 right-4 z-20 w-64 rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#161619]/95 backdrop-blur-xl shadow-xl p-3.5 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold">{exteriorFaceLabel[selectedExteriorFace]}</div>
                <button type="button" onClick={() => setSelectedExteriorFace(null)} className="text-zinc-400">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {SIDING_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() =>
                      updateHouse({
                        exteriorFaceStyles: {
                          ...(house.exteriorFaceStyles || {}),
                          [selectedExteriorFace]: { ...activeExteriorStyle, style: st.id },
                        },
                      })
                    }
                    className={`py-1.5 rounded-lg text-[10.5px] font-medium border ${
                      activeExteriorStyle.style === st.id
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                        : 'border-zinc-200 dark:border-white/10 text-zinc-500'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {SIDING_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      updateHouse({
                        exteriorFaceStyles: {
                          ...(house.exteriorFaceStyles || {}),
                          [selectedExteriorFace]: { ...activeExteriorStyle, color: hex },
                        },
                      })
                    }
                    className="w-6 h-6 rounded-full border border-black/20 dark:border-white/25"
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  value={activeExteriorStyle.color}
                  onChange={(e) =>
                    updateHouse({
                      exteriorFaceStyles: {
                        ...(house.exteriorFaceStyles || {}),
                        [selectedExteriorFace]: { ...activeExteriorStyle, color: e.target.value },
                      },
                    })
                  }
                  className="w-6 h-6 rounded-full cursor-pointer"
                />
              </div>
              <div className="pt-2 border-t border-zinc-200/70 dark:border-white/[0.07]">
                <div className="text-[10.5px] font-medium text-zinc-500 mb-1.5">Exterior Trim</div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {TRIM_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateHouse({ trimColor: hex })}
                      className={`w-5 h-5 rounded-full border transition ${
                        trimColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-zinc-900 dark:ring-white ring-offset-1 border-transparent'
                          : 'border-black/20 dark:border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={trimColor}
                    onChange={(e) => updateHouse({ trimColor: e.target.value })}
                    className="w-5 h-5 rounded-full cursor-pointer"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateHouse({
                    exteriorSiding: { ...activeExteriorStyle },
                    exteriorFaceStyles: {},
                  })
                }
                className="w-full py-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium"
              >
                Apply to All Exterior Walls
              </button>
            </div>
          )}

          {/* Selected Outdoor Item Controls */}
          {selectedOutdoor && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-4 right-4 z-20 w-60 rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#161619]/95 backdrop-blur-xl shadow-xl p-3.5 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold truncate">{selectedOutdoor.name}</div>
                <button type="button" onClick={() => setSelectedOutdoorId(null)} className="text-zinc-400">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateOutdoorItem(selectedOutdoor.id, {
                      rotationY: selectedOutdoor.rotationY + Math.PI / 2,
                    })
                  }
                  className="py-1.5 rounded-xl bg-zinc-100 dark:bg-white/5 text-xs font-medium flex items-center justify-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateHouse({
                      outdoorItems: (house.outdoorItems || []).filter((o) => o.id !== selectedOutdoor.id),
                    });
                    setSelectedOutdoorId(null);
                  }}
                  className="py-1.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-medium flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500">Color</span>
                <input
                  type="color"
                  value={selectedOutdoor.color}
                  onChange={(e) => updateOutdoorItem(selectedOutdoor.id, { color: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer"
                />
              </div>
            </div>
          )}

          {/* Selected Room Floating Controls */}
          {selectedInstance && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 bottom-14 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-64 z-20 rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#161619]/95 backdrop-blur-xl shadow-xl p-3.5 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {selectedProject?.name || selectedInstance.label || 'Missing Room'}
                  </div>
                  <div className="text-[10px] text-zinc-400 flex items-center gap-1 mt-0.5">
                    <Move className="w-3 h-3" /> Drag selected room to move
                  </div>
                </div>
                <button type="button" onClick={() => setSelectedInstanceId(null)} className="text-zinc-400">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] text-zinc-500 mr-1">Floor:</span>
                {Array.from({ length: floorCount }).map((_, fl) => (
                  <button
                    key={fl}
                    type="button"
                    onClick={() => updateRoomInstance(selectedInstance.id, { floorLevel: fl })}
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                      (selectedInstance.floorLevel || 0) === fl
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-white/5 text-zinc-500'
                    }`}
                  >
                    {fl + 1}F
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-zinc-500">
                  X (m)
                  <input
                    type="number"
                    step={0.25}
                    value={Number(selectedInstance.offsetX.toFixed(2))}
                    onChange={(e) =>
                      updateRoomInstance(selectedInstance.id, { offsetX: parseFloat(e.target.value) || 0 })
                    }
                    className="mt-1 w-full px-2 py-1 rounded-lg bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs font-mono"
                  />
                </label>
                <label className="text-[10px] text-zinc-500">
                  Z (m)
                  <input
                    type="number"
                    step={0.25}
                    value={Number(selectedInstance.offsetZ.toFixed(2))}
                    onChange={(e) =>
                      updateRoomInstance(selectedInstance.id, { offsetZ: parseFloat(e.target.value) || 0 })
                    }
                    className="mt-1 w-full px-2 py-1 rounded-lg bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateRoomInstance(selectedInstance.id, {
                      rotationY: selectedInstance.rotationY + Math.PI / 2,
                    })
                  }
                  className="py-1.5 px-2 rounded-xl bg-zinc-100 dark:bg-white/5 text-xs font-medium flex items-center justify-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateHouse({ rooms: house.rooms.filter((r) => r.id !== selectedInstance.id) });
                    setSelectedInstanceId(null);
                  }}
                  className="py-1.5 px-2 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-medium flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </div>

              {selectedProject && (
                <button
                  type="button"
                  onClick={() => beginZoomToRoom(selectedInstance, selectedProject)}
                  className="w-full py-2 px-3 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium flex items-center justify-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open & Edit Room
                </button>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-1.5rem)] px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-[#161619]/90 backdrop-blur-xl border border-zinc-200/80 dark:border-white/[0.08] shadow-md text-[11px] text-zinc-600 dark:text-zinc-300 truncate flex items-center gap-2">
            {dragSnapLabel ? (
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                Snap: {dragSnapLabel}
              </span>
            ) : houseTool === 'paint_wall' ? (
              'Paint Wall active — click any exterior wall face to edit siding · Esc or Select to exit'
            ) : (
              'WASD move · Ctrl+Z undo · Double-click room to enter · Switch to Paint Wall for siding'
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
