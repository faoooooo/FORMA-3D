import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { RoomConfig, RoomItem } from '../../../shared/types';
import { computeWallSegments, type WallSegment } from '../../../shared/geometry';
import {
  applySlowDragSnap,
  checkWallOpeningOverlap,
  resolveFloorItemOverlap,
} from '../../lib/placementRules';

// Clamp a floor/ceiling item's (x, z) so it cleanly stops flush against interior room walls!
export function clampPositionToWalls(
  rawX: number,
  rawZ: number,
  width: number,
  depth: number,
  rotY: number,
  segments: WallSegment[]
): { x: number; z: number } {
  let x = rawX;
  let z = rawZ;
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);

  // Two passes resolve corners cleanly
  for (let pass = 0; pass < 2; pass++) {
    for (const seg of segments) {
      const dx = seg.end.x - seg.start.x;
      const dz = seg.end.y - seg.start.y;
      const lenSq = dx * dx + dz * dz || 1;
      const t = ((x - seg.start.x) * dx + (z - seg.start.y) * dz) / lenSq;

      // Only clamp against wall segments adjacent to the item's span (handles L-shapes & alcoves)
      if (t < -0.35 || t > 1.35) continue;

      const nx = seg.normalX;
      const nz = seg.normalZ;
      const halfExtent =
        Math.abs(nx * cosR - nz * sinR) * (width / 2) +
        Math.abs(nx * sinR + nz * cosR) * (depth / 2);

      const signedDist = (x - seg.start.x) * nx + (z - seg.start.y) * nz;
      const minClearance = halfExtent + 0.015;
      if (signedDist < minClearance) {
        const push = minClearance - signedDist;
        x += nx * push;
        z += nz * push;
      }
    }
  }

  return { x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) };
}

// Snap an item flush onto a wall segment (centered in cutout for doors/windows, flush to inner face for everything else!)
export function snapItemToWall(
  point: THREE.Vector3,
  seg: WallSegment,
  item: RoomItem,
  wallHeight: number,
  wallThickness: number
): {
  position: [number, number, number];
  rotationY: number;
  wallIndex: number;
  elevation: number;
  mountType: 'wall';
} {
  const rotY = Math.atan2(seg.normalX, seg.normalZ);
  const isOpening = item.kind === 'door' || item.kind === 'window';
  // Doors/windows center right through the real wall cutout; other objects sit flush on the inner wall face
  const inset = isOpening ? -wallThickness / 2 : item.dimensions.depth / 2 + 0.012;

  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.y - seg.start.y;
  const lenSq = dx * dx + dz * dz || 1;
  let t = ((point.x - seg.start.x) * dx + (point.z - seg.start.y) * dz) / lenSq;
  const margin = Math.min(0.46, (item.dimensions.width / 2 + 0.06) / Math.max(0.2, seg.length));
  t = Math.max(margin, Math.min(1 - margin, t));

  const px = seg.start.x + dx * t + seg.normalX * inset;
  const pz = seg.start.y + dz * t + seg.normalZ * inset;

  let y: number;
  if (item.kind === 'door') {
    y = 0;
  } else if (item.kind === 'window') {
    const rawY = point.y - item.dimensions.height / 2;
    const minY = item.subtype === 'floor_window' ? 0.05 : 0.2;
    const maxY = Math.max(minY, wallHeight - item.dimensions.height - 0.06);
    y = Math.max(minY, Math.min(maxY, rawY));
  } else {
    const rawY = point.y - item.dimensions.height / 2;
    const maxY = Math.max(0, wallHeight - item.dimensions.height);
    y = Math.max(0, Math.min(maxY, rawY));
  }

  return {
    position: [Number(px.toFixed(3)), Number(y.toFixed(3)), Number(pz.toFixed(3))],
    rotationY: Number(rotY.toFixed(4)),
    wallIndex: seg.index,
    elevation: Number(y.toFixed(3)),
    mountType: 'wall',
  };
}

interface PlacementAndDragControllerProps {
  room: RoomConfig;
  items: RoomItem[];
  hiddenWallIndices?: Set<number>;
  placingItem: RoomItem | null;
  draggingItem: RoomItem | null;
  onUpdatePlacing: (patch: Partial<RoomItem>) => void;
  onConfirmPlace: () => void;
  onCancelPlace: () => void;
  onDragUpdate: (id: string, patch: Partial<RoomItem>) => void;
  onDragEnd: () => void;
  onSnapHintChange?: (hint: string | null) => void;
}

export const PlacementAndDragController: React.FC<PlacementAndDragControllerProps> = ({
  room,
  items,
  hiddenWallIndices,
  placingItem,
  draggingItem,
  onUpdatePlacing,
  onConfirmPlace,
  onCancelPlace,
  onDragUpdate,
  onDragEnd,
  onSnapHintChange,
}) => {
  const { camera, gl, scene } = useThree();
  const segments = useMemo(() => computeWallSegments(room.points), [room.points]);
  const raycasterRef = useRef(new THREE.Raycaster());
  const floorPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const ceilingPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, -1, 0), room.wallHeight));

  useEffect(() => {
    ceilingPlaneRef.current.constant = room.wallHeight;
  }, [room.wallHeight]);

  // Keep latest props in refs so pointer handlers never drop events between React renders
  const placingRef = useRef(placingItem);
  placingRef.current = placingItem;
  const draggingRef = useRef(draggingItem);
  draggingRef.current = draggingItem;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const hiddenWallsRef = useRef<Set<number>>(hiddenWallIndices || new Set());
  hiddenWallsRef.current = hiddenWallIndices || new Set();
  const snapHintRef = useRef(onSnapHintChange);
  snapHintRef.current = onSnapHintChange;
  const lastMoveRef = useRef<{ x: number; y: number; t: number; speed: number } | null>(null);
  const lastHintRef = useRef<string | null>(null);

  const setHint = (msg: string | null) => {
    if (msg !== lastHintRef.current) {
      lastHintRef.current = msg;
      snapHintRef.current?.(msg);
    }
  };

  useEffect(() => {
    const active = Boolean(placingItem || draggingItem);
    if (!active) {
      setHint(null);
      lastMoveRef.current = null;
      return;
    }

    const dom = gl.domElement;

    const computeSurfaceSnap = (
      clientX: number,
      clientY: number,
      item: RoomItem,
      allowFloorToWall: boolean,
      isSlowDrag: boolean
    ): Partial<RoomItem> | null => {
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
      );
      raycasterRef.current.setFromCamera(ndc, camera);

      const hiddenSet = hiddenWallsRef.current;

      // Collect ONLY visible (non-cutaway) room wall meshes — never allow dragging/snapping onto hidden walls!
      const wallMeshes: THREE.Object3D[] = [];
      scene.traverse((obj) => {
        if (
          (obj as THREE.Mesh).isMesh &&
          obj.userData?.isRoomWall &&
          !hiddenSet.has(obj.userData.wallIndex)
        ) {
          wallMeshes.push(obj);
        }
      });

      const wallHits = raycasterRef.current.intersectObjects(wallMeshes, false);
      const firstWallHit = wallHits[0] || null;
      const hitWallSeg =
        firstWallHit &&
        typeof firstWallHit.object.userData?.wallIndex === 'number' &&
        !hiddenSet.has(firstWallHit.object.userData.wallIndex)
          ? segments[firstWallHit.object.userData.wallIndex] || null
          : null;

      const visibleSegments = segments.filter((s) => !hiddenSet.has(s.index));

      // 1. Ceiling-mounted items
      if (item.mountType === 'ceiling' && !allowFloorToWall) {
        const hitPt = new THREE.Vector3();
        if (raycasterRef.current.ray.intersectPlane(ceilingPlaneRef.current, hitPt)) {
          const clamped = clampPositionToWalls(
            hitPt.x,
            hitPt.z,
            item.dimensions.width,
            item.dimensions.depth,
            item.rotationY,
            segments
          );
          setHint(null);
          return {
            position: [clamped.x, room.wallHeight, clamped.z] as [number, number, number],
          };
        }
        return null;
      }

      // 2. Doors & Windows ALWAYS snap to VISIBLE walls only, and NEVER overlap each other!
      const isOpening = item.kind === 'door' || item.kind === 'window';
      if (isOpening || (item.mountType === 'wall' && !allowFloorToWall)) {
        let wallPatch: ReturnType<typeof snapItemToWall> | null = null;
        if (firstWallHit && hitWallSeg) {
          wallPatch = snapItemToWall(
            firstWallHit.point,
            hitWallSeg,
            item,
            room.wallHeight,
            room.wallThickness
          );
        } else if (visibleSegments.length > 0) {
          // Fallback: project floor hit ONLY onto closest VISIBLE wall
          const floorPt = new THREE.Vector3();
          if (raycasterRef.current.ray.intersectPlane(floorPlaneRef.current, floorPt)) {
            let bestSeg = visibleSegments[0];
            let bestDist = Infinity;
            for (const seg of visibleSegments) {
              const d = Math.hypot(floorPt.x - seg.midX, floorPt.z - seg.midZ);
              if (d < bestDist) {
                bestDist = d;
                bestSeg = seg;
              }
            }
            const synthPt = new THREE.Vector3(
              floorPt.x,
              item.kind === 'door' ? 0 : item.elevation ?? 1.15,
              floorPt.z
            );
            wallPatch = snapItemToWall(synthPt, bestSeg, item, room.wallHeight, room.wallThickness);
          }
        }

        if (wallPatch && isOpening) {
          const candidate: RoomItem = { ...item, ...wallPatch };
          if (checkWallOpeningOverlap(candidate, itemsRef.current, segments, item.id)) {
            setHint(`Blocked · ${item.kind} overlaps another opening`);
            return null; // Never allow doors/windows inside each other!
          }
        }
        setHint(null);
        return wallPatch;
      }

      // 3. Floor & Versatile items (when dragging in Orbit, pushing onto a VISIBLE wall snaps it onto the wall!)
      const floorHitPt = new THREE.Vector3();
      const hasFloorHit = raycasterRef.current.ray.intersectPlane(floorPlaneRef.current, floorHitPt);

      if (allowFloorToWall && firstWallHit && hitWallSeg) {
        const floorDist = hasFloorHit ? camera.position.distanceTo(floorHitPt) : Infinity;
        if (firstWallHit.distance <= floorDist + 0.08 && firstWallHit.point.y >= 0.22) {
          setHint(null);
          return snapItemToWall(
            firstWallHit.point,
            hitWallSeg,
            item,
            room.wallHeight,
            room.wallThickness
          );
        }
      }

      if (hasFloorHit) {
        let fx = floorHitPt.x;
        let fz = floorHitPt.z;
        let snapLabel: string | null = null;

        // Smart snapping engages ONLY when dragging slowly (fast drag ignores snapping completely!)
        if (isSlowDrag) {
          const snapped = applySlowDragSnap(fx, fz, item, itemsRef.current, segments);
          fx = snapped.x;
          fz = snapped.z;
          snapLabel = snapped.snapLabel;
        }

        // Prevent dragging objects inside each other (sliding smoothly out along free axis!)
        const noOverlap = resolveFloorItemOverlap(fx, fz, item, itemsRef.current);
        fx = noOverlap.x;
        fz = noOverlap.z;

        const clamped = clampPositionToWalls(
          fx,
          fz,
          item.dimensions.width,
          item.dimensions.depth,
          item.rotationY,
          segments
        );
        setHint(snapLabel);
        return {
          position: [clamped.x, 0, clamped.z] as [number, number, number],
          mountType: 'floor' as const,
          elevation: 0,
        };
      }

      return null;
    };

    const computeDragSpeedSlow = (clientX: number, clientY: number): boolean => {
      const now = performance.now();
      const prev = lastMoveRef.current;
      if (!prev) {
        lastMoveRef.current = { x: clientX, y: clientY, t: now, speed: 0 };
        return true;
      }
      const dt = Math.max(0.008, (now - prev.t) / 1000);
      const instSpeed = Math.hypot(clientX - prev.x, clientY - prev.y) / dt;
      // Blend responsively in screen-density-independent CSS px/sec:
      // slow drag (<= 90 CSS px/sec) engages magnetic snapping; faster dragging bypasses snapping!
      const smoothSpeed = prev.speed * 0.35 + instSpeed * 0.65;
      lastMoveRef.current = { x: clientX, y: clientY, t: now, speed: smoothSpeed };
      return smoothSpeed <= 90;
    };

    const onPointerMove = (e: PointerEvent) => {
      const isSlow = computeDragSpeedSlow(e.clientX, e.clientY);
      if (placingRef.current) {
        const patch = computeSurfaceSnap(e.clientX, e.clientY, placingRef.current, false, isSlow);
        if (patch) onUpdatePlacing(patch);
      } else if (draggingRef.current) {
        const patch = computeSurfaceSnap(e.clientX, e.clientY, draggingRef.current, true, isSlow);
        if (patch) onDragUpdate(draggingRef.current.id, patch);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!placingRef.current) return;
      if (e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
        const curr = placingRef.current;
        const patch = computeSurfaceSnap(e.clientX, e.clientY, curr, false, true);
        if (patch) onUpdatePlacing(patch);
        const finalCandidate: RoomItem = { ...curr, ...(patch || {}) };
        if (
          (finalCandidate.kind === 'door' || finalCandidate.kind === 'window') &&
          checkWallOpeningOverlap(finalCandidate, itemsRef.current, segments, finalCandidate.id)
        ) {
          setHint(`Cannot place · ${finalCandidate.kind} overlaps another opening`);
          return;
        }
        setHint(null);
        onConfirmPlace();
      } else if (e.button === 2) {
        e.preventDefault();
        setHint(null);
        onCancelPlace();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (draggingRef.current && e.button === 0) {
        setHint(null);
        lastMoveRef.current = null;
        onDragEnd();
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (placingRef.current) e.preventDefault();
    };

    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('contextmenu', onContextMenu);

    return () => {
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('contextmenu', onContextMenu);
    };
  }, [
    Boolean(placingItem),
    Boolean(draggingItem),
    camera,
    gl.domElement,
    scene,
    segments,
    room.wallHeight,
    room.wallThickness,
    onUpdatePlacing,
    onConfirmPlace,
    onCancelPlace,
    onDragUpdate,
    onDragEnd,
  ]);

  return null;
};
