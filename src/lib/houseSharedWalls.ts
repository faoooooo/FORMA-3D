import type { FloorMaterial, HouseRoomInstance, Project, RoomItem } from '../../shared/types';
import { computeWallSegments, type WallSegment } from '../../shared/geometry';
import type { WallOpening } from '../components/three/RoomShell3D';

export interface SpanRange {
  uMin: number;
  uMax: number;
}

export interface SharedThresholdPatch {
  id: string;
  worldX: number;
  worldZ: number;
  rotationY: number;
  width: number;
  depth: number;
  floorMaterial: FloorMaterial;
  floorColor: string;
}

export interface VirtualSharedDoor {
  id: string;
  sourceDoorId: string;
  sourceProjectId: string;
  sourceRoomName: string;
  sourceInstanceId: string;
  wallIndex: number;
  item: RoomItem; // positioned cleanly in THIS room's local space!
}

export interface RoomSharedWallData {
  extraOpeningsByWall: Record<number, WallOpening[]>;
  suppressedSpansByWall: Record<number, SpanRange[]>;
  sharedWallIndices: Record<number, true>; // wall segments touching a neighbor room (interior, NOT exterior!)
  thicknessOverrideByWall: Record<number, number>;
  doorDepthOverrides: Record<string, number>;
  doorCenterOffsets: Record<string, [number, number, number]>; // local room-space nudge
  hiddenDoorIds: Record<string, true>; // aligned duplicate doors merged into the other room's single door
  virtualDoors: VirtualSharedDoor[]; // doors inherited from touching neighbor rooms that lack a matching door here
  sharedDoorCount: number;
}

export interface HouseSharedWallsResult {
  byInstanceId: Record<string, RoomSharedWallData>;
  thresholdPatches: SharedThresholdPatch[];
  totalSharedWalls: number;
  totalSharedDoors: number;
}

interface WorldWall {
  instanceId: string;
  instanceOrder: number;
  project: Project;
  seg: WallSegment;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  dirX: number;
  dirZ: number;
  normalX: number; // points INWARD to its own room
  normalZ: number;
  midX: number;
  midZ: number;
  wallThickness: number;
  wallHeight: number;
}

// Match Three.js right-handed rotation around +Y: rotation={[0, ry, 0]}
function localToWorldXZ(
  inst: HouseRoomInstance,
  lx: number,
  lz: number
): { x: number; z: number } {
  const c = Math.cos(inst.rotationY);
  const s = Math.sin(inst.rotationY);
  return {
    x: inst.offsetX + lx * c + lz * s,
    z: inst.offsetZ - lx * s + lz * c,
  };
}

function rotateDirXZ(ry: number, dx: number, dz: number): { x: number; z: number } {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return {
    x: dx * c + dz * s,
    z: -dx * s + dz * c,
  };
}

function getOrCreateData(
  map: Record<string, RoomSharedWallData>,
  instId: string
): RoomSharedWallData {
  if (!map[instId]) {
    map[instId] = {
      extraOpeningsByWall: {},
      suppressedSpansByWall: {},
      sharedWallIndices: {},
      thicknessOverrideByWall: {},
      doorDepthOverrides: {},
      doorCenterOffsets: {},
      hiddenDoorIds: {},
      virtualDoors: [],
      sharedDoorCount: 0,
    };
  }
  return map[instId];
}

function findDoorsOnWall(wall: WorldWall): Array<{
  item: RoomItem;
  worldX: number;
  worldZ: number;
  along: number;
  halfW: number;
  yMax: number;
}> {
  const result: Array<{
    item: RoomItem;
    worldX: number;
    worldZ: number;
    along: number;
    halfW: number;
    yMax: number;
  }> = [];

  for (const it of wall.project.items) {
    if (it.kind !== 'door') continue;
    const dx = it.position[0] - wall.seg.start.x;
    const dz = it.position[2] - wall.seg.start.y;
    const segLen = Math.max(0.001, wall.seg.length);
    const localDirX = (wall.seg.end.x - wall.seg.start.x) / segLen;
    const localDirZ = (wall.seg.end.y - wall.seg.start.y) / segLen;
    const along = dx * localDirX + dz * localDirZ;
    const perp = Math.abs(dx * wall.seg.normalX + dz * wall.seg.normalZ);
    if (perp > wall.wallThickness + 0.34) continue;
    if (along < -0.1 || along > segLen + 0.1) continue;

    // Project onto inner plane center in world space
    const wPos = localToWorldXZ(
      { id: wall.instanceId, projectId: wall.project.id, offsetX: 0, offsetZ: 0, rotationY: 0 },
      0,
      0
    );
    void wPos;
    const halfW = Math.max(0.15, it.dimensions.width / 2 - 0.025);
    const yMax = Math.min(wall.wallHeight - 0.04, it.dimensions.height - 0.02);

    result.push({
      item: it,
      worldX: wall.startX + wall.dirX * along,
      worldZ: wall.startZ + wall.dirZ * along,
      along,
      halfW,
      yMax,
    });
  }

  return result;
}

/**
 * Computes shared/merged walls and cross-room door cutouts dynamically across all rooms in a House.
 * - Whenever two rooms sit close enough that opposite-facing parallel walls touch, they merge cleanly
 *   into one unified wall (no Z-fighting / double thickness, while both rooms keep their own interior paint/wallpaper).
 * - Whenever a door on either wall sits inside the shared overlap, that doorway punches cleanly through
 *   BOTH walls and its casing/jamb expands to wrap both rooms until either room is dragged away!
 */
export function computeHouseSharedWalls(
  instances: HouseRoomInstance[],
  projectMap: Map<string, Project>
): HouseSharedWallsResult {
  const byInstanceId: Record<string, RoomSharedWallData> = {};
  const thresholdPatches: SharedThresholdPatch[] = [];
  const worldWalls: WorldWall[] = [];

  instances.forEach((inst, instanceOrder) => {
    const proj = projectMap.get(inst.projectId);
    if (!proj) return;
    const segs = computeWallSegments(proj.room.points);
    for (const seg of segs) {
      const s = localToWorldXZ(inst, seg.start.x, seg.start.y);
      const e = localToWorldXZ(inst, seg.end.x, seg.end.y);
      const n = rotateDirXZ(inst.rotationY, seg.normalX, seg.normalZ);
      const nLen = Math.hypot(n.x, n.z) || 1;
      const d = rotateDirXZ(
        inst.rotationY,
        (seg.end.x - seg.start.x) / Math.max(0.001, seg.length),
        (seg.end.y - seg.start.y) / Math.max(0.001, seg.length)
      );
      const dLen = Math.hypot(d.x, d.z) || 1;
      worldWalls.push({
        instanceId: inst.id,
        instanceOrder,
        project: proj,
        seg,
        startX: s.x,
        startZ: s.z,
        endX: e.x,
        endZ: e.z,
        dirX: d.x / dLen,
        dirZ: d.z / dLen,
        normalX: n.x / nLen,
        normalZ: n.z / nLen,
        midX: (s.x + e.x) / 2,
        midZ: (s.z + e.z) / 2,
        wallThickness: proj.room.wallThickness || 0.14,
        wallHeight: proj.room.wallHeight || 2.74,
      });
    }
  });

  let totalSharedWalls = 0;
  let totalSharedDoors = 0;

  for (let i = 0; i < worldWalls.length; i++) {
    const a = worldWalls[i];
    for (let j = i + 1; j < worldWalls.length; j++) {
      const b = worldWalls[j];
      if (a.instanceId === b.instanceId) continue;

      // Must be parallel and facing opposite inward directions (outer faces touching)
      const normalDot = a.normalX * b.normalX + a.normalZ * b.normalZ;
      if (normalDot > -0.92) continue;

      // Distance from b's inner face outward along (-a.normal) from a's inner face.
      // When walls touch back-to-back cleanly, innerFaceGap ≈ a.wallThickness + b.wallThickness.
      const relMidX = b.midX - a.midX;
      const relMidZ = b.midZ - a.midZ;
      const innerFaceGap = -(relMidX * a.normalX + relMidZ * a.normalZ);
      const maxTouchGap = a.wallThickness + b.wallThickness + 0.34;
      if (innerFaceGap < -0.06 || innerFaceGap > maxTouchGap) continue;

      // Check overlapping horizontal span projected onto wall A's axis
      const bSProj = (b.startX - a.startX) * a.dirX + (b.startZ - a.startZ) * a.dirZ;
      const bEProj = (b.endX - a.startX) * a.dirX + (b.endZ - a.startZ) * a.dirZ;
      const ovAMin = Math.max(0, Math.min(bSProj, bEProj));
      const ovAMax = Math.min(a.seg.length, Math.max(bSProj, bEProj));
      if (ovAMax - ovAMin < 0.3) continue;

      // Also compute overlapping span on wall B's axis
      const aSProj = (a.startX - b.startX) * b.dirX + (a.startZ - b.startZ) * b.dirZ;
      const aEProj = (a.endX - b.startX) * b.dirX + (a.endZ - b.startZ) * b.dirZ;
      const ovBMin = Math.max(0, Math.min(aSProj, aEProj));
      const ovBMax = Math.min(b.seg.length, Math.max(aSProj, aEProj));
      if (ovBMax - ovBMin < 0.3) continue;

      // Match! Merge wall pair into ONE unified wall spanning exactly between the two inner faces.
      totalSharedWalls++;
      const dataA = getOrCreateData(byInstanceId, a.instanceId);
      const dataB = getOrCreateData(byInstanceId, b.instanceId);

      // Primary wall bridges both rooms' inner faces; secondary wall suppresses its overlapping core.
      // Mark BOTH sides as shared (interior) so exterior siding NEVER paints onto interior walls!
      dataA.sharedWallIndices[a.seg.index] = true;
      dataB.sharedWallIndices[b.seg.index] = true;
      const mergedThickness = Math.max(
        Math.min(a.wallThickness, b.wallThickness),
        Math.max(0.12, innerFaceGap)
      );
      dataA.thicknessOverrideByWall[a.seg.index] = Math.max(
        dataA.thicknessOverrideByWall[a.seg.index] || 0,
        mergedThickness
      );
      if (!dataB.suppressedSpansByWall[b.seg.index]) {
        dataB.suppressedSpansByWall[b.seg.index] = [];
      }
      dataB.suppressedSpansByWall[b.seg.index].push({ uMin: ovBMin, uMax: ovBMax });

      // Cross-project every door on Wall A & Wall B:
      // - If two doors LINE UP on the shared wall, merge them into ONE single unified door!
      // - If one room has a door and the other does NOT, project a live virtual shared door into the other room!
      const doorsA = findDoorsOnWall(a);
      const doorsB = findDoorsOnWall(b);
      const matchedBIds = new Set<string>();

      for (const da of doorsA) {
        if (da.along < ovAMin - 0.1 || da.along > ovAMax + 0.1) continue;
        const alongOnB = (da.worldX - b.startX) * b.dirX + (da.worldZ - b.startZ) * b.dirZ;

        // Check if Room B already has an aligned door at this exact doorway spot!
        const alignedB = doorsB.find((db) => {
          if (matchedBIds.has(db.item.id)) return false;
          const overlapTol = Math.max(0.28, da.halfW + db.halfW - 0.08);
          return Math.abs(alongOnB - db.along) <= overlapTol;
        });

        const uMin = Math.max(0.05, alongOnB - da.halfW);
        const uMax = Math.min(b.seg.length - 0.05, alongOnB + da.halfW);
        const yMax = Math.min(b.wallHeight - 0.04, da.yMax);
        if (uMax - uMin < 0.12 || yMax < 0.2) continue;

        if (!dataB.extraOpeningsByWall[b.seg.index]) dataB.extraOpeningsByWall[b.seg.index] = [];
        dataB.extraOpeningsByWall[b.seg.index].push({
          id: `shared-${a.instanceId}-${da.item.id}`,
          uMin,
          uMax,
          yMin: 0.002,
          yMax,
        });
        // Expand the door's casing & jamb depth to span both rooms seamlessly & center it in the merged wall!
        dataA.doorDepthOverrides[da.item.id] = Math.max(
          dataA.doorDepthOverrides[da.item.id] || 0,
          mergedThickness
        );
        const shiftA = (mergedThickness - a.wallThickness) / 2;
        dataA.doorCenterOffsets[da.item.id] = [
          -a.seg.normalX * shiftA,
          0,
          -a.seg.normalZ * shiftA,
        ];
        // Emit seamless matching floor patch spanning the gap right underneath this shared doorway!
        thresholdPatches.push({
          id: `thr-${a.instanceId}-${da.item.id}-${b.instanceId}`,
          worldX: da.worldX - a.normalX * (mergedThickness / 2),
          worldZ: da.worldZ - a.normalZ * (mergedThickness / 2),
          rotationY: Math.atan2(a.normalX, a.normalZ),
          width: da.item.dimensions.width + 0.08,
          depth: mergedThickness + 0.14,
          floorMaterial: a.project.room.floorMaterial,
          floorColor: a.project.room.floorColor,
        });

        if (alignedB) {
          // Two doors line up → merge into ONE single door (hide duplicate B door mesh in House view!)
          matchedBIds.add(alignedB.item.id);
          dataB.hiddenDoorIds[alignedB.item.id] = true;
          dataB.doorDepthOverrides[alignedB.item.id] = Math.max(
            dataB.doorDepthOverrides[alignedB.item.id] || 0,
            mergedThickness
          );
        } else {
          // Only Room A has this door → project a live virtual shared door into Room B too!
          const segLenB = Math.max(0.001, b.seg.length);
          const localDirBX = (b.seg.end.x - b.seg.start.x) / segLenB;
          const localDirBZ = (b.seg.end.y - b.seg.start.y) / segLenB;
          const localX = b.seg.start.x + localDirBX * alongOnB - b.seg.normalX * (b.wallThickness / 2);
          const localZ = b.seg.start.y + localDirBZ * alongOnB - b.seg.normalZ * (b.wallThickness / 2);
          const rotYB = Math.atan2(b.seg.normalX, b.seg.normalZ);
          dataB.virtualDoors.push({
            id: `vdoor-${a.instanceId}-${da.item.id}-${b.seg.index}`,
            sourceDoorId: da.item.id,
            sourceProjectId: a.project.id,
            sourceRoomName: a.project.name,
            sourceInstanceId: a.instanceId,
            wallIndex: b.seg.index,
            item: {
              ...da.item,
              id: `vdoor-${a.instanceId}-${da.item.id}-${b.seg.index}`,
              position: [Number(localX.toFixed(3)), 0, Number(localZ.toFixed(3))],
              rotationY: Number(rotYB.toFixed(4)),
              wallIndex: b.seg.index,
              dimensions: {
                ...da.item.dimensions,
                depth: b.wallThickness,
                height: Math.min(da.item.dimensions.height, b.wallHeight - 0.04),
              },
            },
          });
        }

        dataA.sharedDoorCount++;
        dataB.sharedDoorCount++;
        totalSharedDoors++;
      }

      for (const db of doorsB) {
        if (matchedBIds.has(db.item.id)) continue; // Already merged with Room A's aligned door!
        if (db.along < ovBMin - 0.1 || db.along > ovBMax + 0.1) continue;
        const alongOnA = (db.worldX - a.startX) * a.dirX + (db.worldZ - a.startZ) * a.dirZ;
        const uMin = Math.max(0.05, alongOnA - db.halfW);
        const uMax = Math.min(a.seg.length - 0.05, alongOnA + db.halfW);
        const yMax = Math.min(a.wallHeight - 0.04, db.yMax);
        if (uMax - uMin < 0.12 || yMax < 0.2) continue;

        if (!dataA.extraOpeningsByWall[a.seg.index]) dataA.extraOpeningsByWall[a.seg.index] = [];
        dataA.extraOpeningsByWall[a.seg.index].push({
          id: `shared-${b.instanceId}-${db.item.id}`,
          uMin,
          uMax,
          yMin: 0.002,
          yMax,
        });
        dataB.doorDepthOverrides[db.item.id] = Math.max(
          dataB.doorDepthOverrides[db.item.id] || 0,
          mergedThickness
        );
        const shiftB = (mergedThickness - b.wallThickness) / 2;
        dataB.doorCenterOffsets[db.item.id] = [
          -b.seg.normalX * shiftB,
          0,
          -b.seg.normalZ * shiftB,
        ];
        thresholdPatches.push({
          id: `thr-${b.instanceId}-${db.item.id}-${a.instanceId}`,
          worldX: db.worldX - b.normalX * (mergedThickness / 2),
          worldZ: db.worldZ - b.normalZ * (mergedThickness / 2),
          rotationY: Math.atan2(b.normalX, b.normalZ),
          width: db.item.dimensions.width + 0.08,
          depth: mergedThickness + 0.14,
          floorMaterial: b.project.room.floorMaterial,
          floorColor: b.project.room.floorColor,
        });

        // Only Room B has this door → project a live virtual shared door into Room A too!
        const segLenA = Math.max(0.001, a.seg.length);
        const localDirAX = (a.seg.end.x - a.seg.start.x) / segLenA;
        const localDirAZ = (a.seg.end.y - a.seg.start.y) / segLenA;
        const localX = a.seg.start.x + localDirAX * alongOnA - a.seg.normalX * (a.wallThickness / 2);
        const localZ = a.seg.start.y + localDirAZ * alongOnA - a.seg.normalZ * (a.wallThickness / 2);
        const rotYA = Math.atan2(a.seg.normalX, a.seg.normalZ);
        dataA.virtualDoors.push({
          id: `vdoor-${b.instanceId}-${db.item.id}-${a.seg.index}`,
          sourceDoorId: db.item.id,
          sourceProjectId: b.project.id,
          sourceRoomName: b.project.name,
          sourceInstanceId: b.instanceId,
          wallIndex: a.seg.index,
          item: {
            ...db.item,
            id: `vdoor-${b.instanceId}-${db.item.id}-${a.seg.index}`,
            position: [Number(localX.toFixed(3)), 0, Number(localZ.toFixed(3))],
            rotationY: Number(rotYA.toFixed(4)),
            wallIndex: a.seg.index,
            dimensions: {
              ...db.item.dimensions,
              depth: a.wallThickness,
              height: Math.min(db.item.dimensions.height, a.wallHeight - 0.04),
            },
          },
        });

        dataA.sharedDoorCount++;
        dataB.sharedDoorCount++;
        totalSharedDoors++;
      }
    }
  }

  return { byInstanceId, thresholdPatches, totalSharedWalls, totalSharedDoors };
}
