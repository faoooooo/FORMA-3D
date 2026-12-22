import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import type { House, Project, RoomItem } from '../../../shared/types';
import { polygonBounds } from '../../../shared/geometry';
import { ArchitecturalItem3D } from './ArchitecturalItems3D';
import { RoomShell3D } from './RoomShell3D';
import { HouseOutdoorMesh, HouseRoofMesh } from './HouseExterior3D';
import { computeHouseSharedWalls } from '../../lib/houseSharedWalls';
import { computeClippedRoofBounds, computeRoofRenderClusters } from '../../lib/houseGeometry';

// Shared in-memory caches so thumbnails never re-render needlessly within a session
const stapleThumbCache = new Map<string, string>();
const roomThumbCache = new Map<string, { sig: string; url: string }>();
const houseThumbCache = new Map<string, { sig: string; url: string }>();

export function getCachedStapleThumb(subtype: string): string | null {
  return stapleThumbCache.get(subtype) || null;
}

export function getRoomThumbSignature(project: Project): string {
  const r = project.room;
  const ptsSig = r.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('|');
  const itemsSig = project.items
    .map((it) => `${it.id}:${it.color}:${it.position[0].toFixed(1)},${it.position[2].toFixed(1)}`)
    .join(';');
  return `${ptsSig}#${r.wallColor}#${r.floorMaterial}#${r.floorColor}#${r.ceilingColor}#${r.wallHeight.toFixed(1)}#${Boolean(r.wallpaper?.imageDataUrl)}#${itemsSig}`;
}

export function getCachedRoomThumb(project: Project): string | null {
  const sig = getRoomThumbSignature(project);
  const hit = roomThumbCache.get(project.id);
  if (hit && hit.sig === sig) return hit.url;
  return project.thumbnailDataUrl || null;
}

export function getHouseThumbSignature(house: House, projects: Project[]): string {
  const map = new Map<string, Project>();
  for (const p of projects) map.set(p.id, p);
  const roomsSig = house.rooms
    .map((r) => `${r.id}:${r.projectId}:${r.offsetX.toFixed(1)},${r.offsetZ.toFixed(1)},${r.floorLevel || 0}`)
    .join('|');
  const roofsSig = (house.roofs || [])
    .map((r) => `${r.style}:${r.color}:${r.floorLevel}:${(r.roomInstanceIds || []).join(',')}`)
    .join(';');
  const outSig = (house.outdoorItems || []).map((o) => `${o.id}:${o.position[0].toFixed(1)}`).join(';');
  return `${roomsSig}#${roofsSig}#${outSig}#${house.exteriorSiding?.color || ''}#${house.exteriorSiding?.style || ''}#${house.trimColor || ''}`;
}

export function getCachedHouseThumb(house: House, projects: Project[]): string | null {
  const sig = getHouseThumbSignature(house, projects);
  const hit = houseThumbCache.get(house.id);
  if (hit && hit.sig === sig) return hit.url;
  return house.thumbnailDataUrl || null;
}

/**
 * Helper component inside the temporary offscreen R3F Canvas:
 * sets the exact camera framing, waits 3 animation frames so textures/materials settle,
 * snaps a clean image data URL, and advances the queue.
 */
const SnapshotRunner: React.FC<{
  snapKey: string;
  cameraPos: [number, number, number];
  lookAt: [number, number, number];
  fov?: number;
  mime?: 'image/png' | 'image/jpeg';
  quality?: number;
  onCapture: (dataUrl: string) => void;
}> = ({
  snapKey,
  cameraPos,
  lookAt,
  fov = 42,
  mime = 'image/png',
  quality = 0.86,
  onCapture,
}) => {
  const { gl, camera, scene } = useThree();
  const capturedRef = useRef<string | null>(null);

  useEffect(() => {
    capturedRef.current = null;
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pc = camera as THREE.PerspectiveCamera;
      pc.fov = fov;
      pc.updateProjectionMatrix();
    }
    camera.position.set(cameraPos[0], cameraPos[1], cameraPos[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);

    let frame = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      frame++;
      // Wait a few frames so procedural floor/wallpaper/TV textures finish uploading
      if (frame < 5) {
        requestAnimationFrame(tick);
        return;
      }
      if (capturedRef.current === snapKey) return;
      capturedRef.current = snapKey;
      try {
        gl.render(scene, camera);
        const url = gl.domElement.toDataURL(mime, quality);
        if (url && url.length > 200) onCapture(url);
      } catch {
        onCapture('');
      }
    };
    requestAnimationFrame(tick);
    return () => {
      cancelled = true;
    };
  }, [snapKey, camera, gl, scene, fov, mime, quality]);

  return null;
};

// =========================================================================
// 1. SINGLE-CONTEXT REAL 3D STAPLE THUMBNAIL QUEUE (Doors, Windows, TVs, etc.)
// =========================================================================
export interface StapleSpec {
  subtype: string;
  name: string;
  kind: RoomItem['kind'];
  dimensions: { width: number; depth: number; height: number };
  color: string;
  secondaryColor?: string;
  mountType: RoomItem['mountType'];
}

export const StapleThumbnailQueue: React.FC<{
  staples: StapleSpec[];
  theme: 'dark' | 'light';
  onUpdate: (thumbs: Record<string, string>) => void;
}> = ({ staples, onUpdate }) => {
  const missing = useMemo(
    () => staples.filter((s) => !stapleThumbCache.has(s.subtype)),
    [staples]
  );
  const [idx, setIdx] = useState(0);
  const missingKey = missing.map((m) => m.subtype).join('|');

  // Reset queue cursor & hydrate cache whenever category staples change
  useEffect(() => {
    const out: Record<string, string> = {};
    for (const s of staples) {
      const hit = stapleThumbCache.get(s.subtype);
      if (hit) out[s.subtype] = hit;
    }
    if (Object.keys(out).length > 0) onUpdate(out);
    setIdx(0);
  }, [missingKey]);

  const current = missing[idx];
  if (!current) return null; // Unmounts hidden WebGL Canvas completely once done!

  const { width: w, height: h, depth: d } = current.dimensions;
  const isCeiling = current.mountType === 'ceiling';
  const isRug = current.subtype === 'rug';
  const maxDim = Math.max(w, h, d, 0.45);
  const cy = isCeiling ? -h / 2 : h / 2;

  // Tailored 3/4 studio camera framing per model archetype
  const cameraPos: [number, number, number] = isRug
    ? [w * 0.55, maxDim * 0.92, d * 0.95]
    : isCeiling
      ? [maxDim * 0.9, -maxDim * 1.15, maxDim * 1.1]
      : current.kind === 'door' || current.kind === 'window' || current.subtype === 'wall_art' || current.subtype === 'mirror' || current.subtype === 'wall_tv'
        ? [maxDim * 0.58, cy + maxDim * 0.12, maxDim * 1.48]
        : [maxDim * 0.85, cy + maxDim * 0.32, maxDim * 1.45];

  const lookAt: [number, number, number] = [0, cy, 0];
  const mockItem: RoomItem = {
    id: `thumb-${current.subtype}`,
    name: current.name,
    kind: current.kind,
    subtype: current.subtype,
    position: [0, 0, 0],
    rotationY: 0,
    dimensions: current.dimensions,
    color: current.color,
    secondaryColor: current.secondaryColor,
    mountType: current.mountType,
    interactiveState: current.kind === 'tv' ? { isOn: true } : undefined,
  };

  return (
    <div
      className="fixed -left-[9999px] -top-[9999px] w-[260px] h-[180px] pointer-events-none opacity-0"
      aria-hidden="true"
    >
      <Canvas
        gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }}
        dpr={1}
        camera={{ fov: 36, near: 0.05, far: 40 }}
      >
        <ambientLight intensity={0.95} />
        <directionalLight position={[4, 6, 6]} intensity={1.45} />
        <directionalLight position={[-4, 2, 4]} intensity={0.65} color="#dbeafe" />
        <ArchitecturalItem3D item={mockItem} selected={false} />
        <SnapshotRunner
          snapKey={current.subtype}
          cameraPos={cameraPos}
          lookAt={lookAt}
          fov={36}
          mime="image/png"
          onCapture={(url) => {
            if (url) {
              stapleThumbCache.set(current.subtype, url);
              onUpdate({ [current.subtype]: url });
            }
            setIdx((n) => n + 1);
          }}
        />
      </Canvas>
    </div>
  );
};

// =========================================================================
// 2. SINGLE-CONTEXT REAL 3D INTERIOR ROOM CARD THUMBNAIL QUEUE
// =========================================================================
function computeInteriorCamera(project: Project): {
  pos: [number, number, number];
  lookAt: [number, number, number];
} {
  const b = polygonBounds(project.room.points);
  const cx = b.minX + b.width / 2;
  const cz = b.minY + b.depth / 2;
  const h = project.room.wallHeight || 2.74;

  // Stand comfortably inside the front-right interior corner looking diagonally across the room
  const insetX = Math.max(0.45, b.width * 0.14);
  const insetZ = Math.max(0.45, b.depth * 0.14);
  const camX = b.maxX - insetX;
  const camZ = b.maxY - insetZ;
  const camY = Math.min(h - 0.35, 1.55);

  // Aim slightly toward the far-left interior wall & furniture center
  const targetX = b.minX + b.width * 0.34;
  const targetZ = b.minY + b.depth * 0.34;
  const targetY = Math.min(h * 0.42, 1.05);

  if (!Number.isFinite(camX) || !Number.isFinite(camZ)) {
    return { pos: [cx + 1.8, 1.55, cz + 1.8], lookAt: [cx, 1.0, cz] };
  }
  return {
    pos: [camX, camY, camZ],
    lookAt: [targetX, targetY, targetZ],
  };
}

export const RoomThumbnailQueue: React.FC<{
  projects: Project[];
  onThumbReady: (projectId: string, dataUrl: string) => void;
}> = ({ projects, onThumbReady }) => {
  const pending = useMemo(
    () =>
      projects.filter((p) => {
        if (!p.room.points || p.room.points.length < 3) return false;
        const sig = getRoomThumbSignature(p);
        const cached = roomThumbCache.get(p.id);
        return !(cached && cached.sig === sig);
      }),
    [projects]
  );
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (idx >= pending.length && pending.length > 0) setIdx(0);
  }, [pending.length, idx]);

  const current = pending[idx];
  if (!current) return null; // Unmounts hidden WebGL Canvas cleanly once all rooms are photographed!

  const { pos, lookAt } = computeInteriorCamera(current);
  const sig = getRoomThumbSignature(current);
  const interiorRoom = { ...current.room, showCeiling: true };

  return (
    <div
      className="fixed -left-[9999px] -top-[9999px] w-[460px] h-[280px] pointer-events-none opacity-0"
      aria-hidden="true"
    >
      <Canvas
        gl={{ preserveDrawingBuffer: true, antialias: true }}
        dpr={1}
        camera={{ fov: 62, near: 0.08, far: 80 }}
      >
        <color attach="background" args={['#dbe3ee']} />
        <ambientLight intensity={0.82} />
        <hemisphereLight args={['#f8fafc', '#524b42', 0.65]} />
        <directionalLight position={[6, 8, 5]} intensity={1.35} />
        <directionalLight position={[-5, 4, -4]} intensity={0.55} color="#e2e8f0" />

        <RoomShell3D
          room={interiorRoom}
          items={current.items}
          cutawayWalls={false}
          aoEnabled
          aoIntensity={0.65}
        />

        {current.items.map((item) => (
          <group key={item.id} position={item.position} rotation={[0, item.rotationY, 0]}>
            <ArchitecturalItem3D
              item={item.kind === 'tv' ? { ...item, interactiveState: { isOn: true } } : item}
              selected={false}
            />
          </group>
        ))}

        <SnapshotRunner
          snapKey={`${current.id}:${sig}`}
          cameraPos={pos}
          lookAt={lookAt}
          fov={62}
          mime="image/jpeg"
          quality={0.82}
          onCapture={(url) => {
            if (url) {
              roomThumbCache.set(current.id, { sig, url });
              onThumbReady(current.id, url);
            }
            setIdx((n) => n + 1);
          }}
        />
      </Canvas>
    </div>
  );
};

// =========================================================================
// 3. SINGLE-CONTEXT REAL 3D HOUSE EXTERIOR THUMBNAIL QUEUE
// =========================================================================
export const HouseThumbnailQueue: React.FC<{
  houses: House[];
  projects: Project[];
  onThumbReady: (houseId: string, dataUrl: string) => void;
}> = ({ houses, projects, onThumbReady }) => {
  const projectMap = useMemo(() => {
    const m = new Map<string, Project>();
    for (const p of projects) m.set(p.id, p);
    return m;
  }, [projects]);

  const pending = useMemo(
    () =>
      houses.filter((h) => {
        if (h.rooms.length === 0) return false;
        const sig = getHouseThumbSignature(h, projects);
        const cached = houseThumbCache.get(h.id);
        return !(cached && cached.sig === sig);
      }),
    [houses, projects]
  );
  const [idx, setIdx] = useState(0);
  const current = pending[idx];
  if (!current) return null;

  const shared = computeHouseSharedWalls(current.rooms, projectMap);
  const sig = getHouseThumbSignature(current, projects);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxH = 2.8;
  const floorHeights: Record<number, number> = {};

  for (const r of current.rooms) {
    const p = projectMap.get(r.projectId);
    if (!p) continue;
    const fl = r.floorLevel || 0;
    floorHeights[fl] = Math.max(floorHeights[fl] || 0, (p.room.wallHeight || 2.74) + 0.16);
  }
  const getBaseY = (fl: number) => {
    let y = 0;
    for (let i = 0; i < fl; i++) y += floorHeights[i] || 2.9;
    return y;
  };

  for (const r of current.rooms) {
    const p = projectMap.get(r.projectId);
    if (!p) continue;
    const b = polygonBounds(p.room.points);
    const fl = r.floorLevel || 0;
    maxH = Math.max(maxH, getBaseY(fl) + (p.room.wallHeight || 2.74));
    minX = Math.min(minX, r.offsetX + b.minX);
    maxX = Math.max(maxX, r.offsetX + b.maxX);
    minZ = Math.min(minZ, r.offsetZ + b.minY);
    maxZ = Math.max(maxZ, r.offsetZ + b.maxY);
  }

  if (!Number.isFinite(minX)) {
    minX = -3;
    maxX = 3;
    minZ = -3;
    maxZ = 3;
  }

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(6, maxX - minX, maxZ - minZ);
  const camPos: [number, number, number] = [cx + span * 0.95, maxH * 1.45 + span * 0.35, cz + span * 1.05];

  return (
    <div
      className="fixed -left-[9999px] -top-[9999px] w-[460px] h-[280px] pointer-events-none opacity-0"
      aria-hidden="true"
    >
      <Canvas gl={{ preserveDrawingBuffer: true, antialias: true }} dpr={1} camera={{ fov: 42, near: 0.1, far: 150 }}>
        <color attach="background" args={['#dfe7f2']} />
        <ambientLight intensity={0.82} />
        <hemisphereLight args={['#f8fafc', '#575047', 0.65]} />
        <directionalLight position={[14, 18, 12]} intensity={1.4} />

        {current.rooms.map((inst) => {
          const proj = projectMap.get(inst.projectId);
          if (!proj) return null;
          const sd = shared.byInstanceId[inst.id];
          const baseY = getBaseY(inst.floorLevel || 0);
          return (
            <group key={inst.id} position={[inst.offsetX, baseY, inst.offsetZ]} rotation={[0, inst.rotationY, 0]}>
              <RoomShell3D
                room={{ ...proj.room, showCeiling: (current.roofs?.length || 0) > 0 }}
                items={proj.items}
                cutawayWalls={false}
                extraOpeningsByWall={sd?.extraOpeningsByWall}
                suppressedSpansByWall={sd?.suppressedSpansByWall}
                sharedWallIndices={sd?.sharedWallIndices}
                thicknessOverrideByWall={sd?.thicknessOverrideByWall}
                exteriorSiding={current.exteriorSiding}
                exteriorFaceStyles={current.exteriorFaceStyles}
                trimColor={current.trimColor || '#ece8e0'}
              />
              {proj.items.map((it) => (
                <group key={it.id} position={it.position} rotation={[0, it.rotationY, 0]}>
                  <ArchitecturalItem3D item={it} selected={false} sharedDepthOverride={sd?.doorDepthOverrides?.[it.id]} />
                </group>
              ))}
            </group>
          );
        })}

        {(current.roofs || []).map((rf) =>
          computeRoofRenderClusters(rf, current.rooms, projectMap).map((cluster) => {
            const clipped = computeClippedRoofBounds(
              cluster,
              rf,
              current.rooms,
              projectMap,
              rf.overhang ?? 0.36
            );
            return (
              <HouseRoofMesh
                key={cluster.key}
                roof={{ ...rf, trimColor: current.trimColor || '#ece8e0' }}
                bounds={clipped.bounds}
                clippedSides={clipped.clippedSides}
                boundsAlreadyIncludesOverhang
                baseY={
                  getBaseY(rf.floorLevel) +
                  (floorHeights[rf.floorLevel] ? floorHeights[rf.floorLevel] - 0.16 : 2.74)
                }
              />
            );
          })
        )}

        {(current.outdoorItems || []).map((oi) => (
          <group key={oi.id} position={oi.position} rotation={[0, oi.rotationY, 0]}>
            <HouseOutdoorMesh item={oi} />
          </group>
        ))}

        <SnapshotRunner
          snapKey={`${current.id}:${sig}`}
          cameraPos={camPos}
          lookAt={[cx, maxH * 0.36, cz]}
          fov={42}
          mime="image/jpeg"
          quality={0.82}
          onCapture={(url) => {
            if (url) {
              houseThumbCache.set(current.id, { sig, url });
              onThumbReady(current.id, url);
            }
            setIdx((n) => n + 1);
          }}
        />
      </Canvas>
    </div>
  );
};
