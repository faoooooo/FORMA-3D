import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { House, Project, ScenerySeason } from '../../../shared/types';
import { RoomShell3D } from './RoomShell3D';
import { ArchitecturalItem3D } from './ArchitecturalItems3D';
import { HouseOutdoorMesh, HouseRoofMesh } from './HouseExterior3D';
import { computeHouseSharedWalls } from '../../lib/houseSharedWalls';
import { computeClippedRoofBounds, computeRoofRenderClusters } from '../../lib/houseGeometry';
import { applyFadeAlphaToObject } from '../../lib/cutawayEffects';

interface HouseArrivalGhostProps {
  house: House;
  activeProjectId: string;
  allProjects: Project[];
  season?: ScenerySeason;
  durationMs?: number;
  holdFade?: boolean;
}

/**
 * Renders the rest of the House (all OTHER rooms, roofs, and outdoor items) as a purely visual,
 * non-interactive ghost in the exact matching world position on room arrival, fading smoothly
 * from 1 → 0 over 500ms AFTER the swap veil clears, then unmounting cleanly when done.
 */
export const HouseArrivalGhost: React.FC<HouseArrivalGhostProps> = ({
  house,
  activeProjectId,
  allProjects,
  season = 'summer',
  durationMs = 500,
  holdFade = false,
}) => {
  const [done, setDone] = useState(false);
  const grpRef = useRef<THREE.Group>(null);
  const startRef = useRef<number | null>(null);
  const lastAlphaRef = useRef(1);

  const projectMap = useMemo(() => {
    const m = new Map<string, Project>();
    for (const p of allProjects) m.set(p.id, p);
    return m;
  }, [allProjects]);

  const floorHeights = useMemo(() => {
    const h: Record<number, number> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      const p = projectMap.get(r.projectId);
      h[fl] = Math.max(h[fl] || 0, (p?.room.wallHeight || 2.74) + 0.16);
    }
    return h;
  }, [house.rooms, projectMap]);

  const getFloorBaseY = (fl: number) => {
    let y = 0;
    for (let i = 0; i < fl; i++) y += floorHeights[i] || 2.9;
    return y;
  };

  const sharedByFloor = useMemo(() => {
    const out: Record<number, ReturnType<typeof computeHouseSharedWalls>> = {};
    const groups: Record<number, typeof house.rooms> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      if (!groups[fl]) groups[fl] = [];
      groups[fl].push(r);
    }
    for (const [fl, list] of Object.entries(groups)) {
      out[Number(fl)] = computeHouseSharedWalls(list, projectMap);
    }
    return out;
  }, [house.rooms, projectMap]);

  const otherRooms = useMemo(
    () => house.rooms.filter((r) => r.projectId !== activeProjectId),
    [house.rooms, activeProjectId]
  );

  // Disable raycasting on every ghost mesh so nothing in the ghost is ever interactive/selectable
  useEffect(() => {
    if (!grpRef.current) return;
    const disableHit = () => {
      grpRef.current?.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.raycast = () => undefined;
          mesh.castShadow = false;
        }
      });
    };
    disableHit();
    const raf = requestAnimationFrame(disableHit);
    return () => cancelAnimationFrame(raf);
  }, [otherRooms.length]);

  useFrame(() => {
    if (done || !grpRef.current) return;
    // Wait cleanly while the frozen swap frame is still covering the screen!
    if (holdFade) {
      startRef.current = null;
      return;
    }
    const now = performance.now();
    if (startRef.current === null) {
      startRef.current = now;
      return;
    }
    const t = Math.min(1, (now - startRef.current) / durationMs);
    const alpha = 1 - t; // clean linear 0.5s fade-out so the entire dissolve is unmistakably visible!
    if (Math.abs(alpha - lastAlphaRef.current) > 0.006 || t >= 1) {
      lastAlphaRef.current = alpha;
      applyFadeAlphaToObject(grpRef.current, alpha, null);
    }
    if (t >= 1) {
      setDone(true);
    }
  });

  if (done) return null;

  const trimColor = house.trimColor || '#ece8e0';
  const floorCount = Math.max(
    house.floorCount || 1,
    ...house.rooms.map((r) => (r.floorLevel || 0) + 1)
  );

  return (
    <group ref={grpRef}>
      {otherRooms.map((inst) => {
        const proj = projectMap.get(inst.projectId);
        if (!proj) return null;
        const fl = inst.floorLevel || 0;
        const baseY = getFloorBaseY(fl);
        const sd = sharedByFloor[fl]?.byInstanceId[inst.id];
        return (
          <group
            key={`ghost-${inst.id}`}
            position={[inst.offsetX, baseY, inst.offsetZ]}
            rotation={[0, inst.rotationY, 0]}
          >
            <RoomShell3D
              room={{ ...proj.room, showCeiling: true }}
              items={proj.items}
              cutawayWalls={false}
              aoEnabled={false}
              extraOpeningsByWall={sd?.extraOpeningsByWall}
              suppressedSpansByWall={sd?.suppressedSpansByWall}
              sharedWallIndices={sd?.sharedWallIndices}
              thicknessOverrideByWall={sd?.thicknessOverrideByWall}
              exteriorSiding={house.exteriorSiding}
              exteriorFaceStyles={house.exteriorFaceStyles}
              roomRotationY={inst.rotationY}
              trimColor={trimColor}
            />
            {proj.items.map((item) => {
              if (item.kind === 'door' && sd?.hiddenDoorIds?.[item.id]) return null;
              const shift = sd?.doorCenterOffsets?.[item.id];
              const pos: [number, number, number] = shift
                ? [item.position[0] + shift[0], item.position[1] + shift[1], item.position[2] + shift[2]]
                : item.position;
              return (
                <group key={item.id} position={pos} rotation={[0, item.rotationY, 0]}>
                  <ArchitecturalItem3D
                    item={item}
                    selected={false}
                    sharedDepthOverride={sd?.doorDepthOverrides?.[item.id]}
                  />
                </group>
              );
            })}
          </group>
        );
      })}

      {/* Ghost Roofs matching House mode */}
      {(house.roofs || []).map((rf) => {
        const clusters = computeRoofRenderClusters(rf, house.rooms, projectMap);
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
              key={`ghost-${cluster.key}`}
              roof={{ ...rf, trimColor }}
              bounds={clipped.bounds}
              clippedSides={clipped.clippedSides}
              boundsAlreadyIncludesOverhang
              snowCover={season === 'winter'}
              baseY={roofBaseY}
            />
          );
        });
      })}

      {/* Ghost Outdoor Items */}
      {(house.outdoorItems || []).map((oi) => (
        <group key={`ghost-${oi.id}`} position={oi.position} rotation={[0, oi.rotationY, 0]}>
          <HouseOutdoorMesh item={oi} season={season} />
        </group>
      ))}
    </group>
  );
};
