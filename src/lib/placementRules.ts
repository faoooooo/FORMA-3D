import type { RoomItem } from '../../shared/types';
import type { WallSegment } from '../../shared/geometry';

export const ONE_INCH_M = 0.0254;
export const SIX_INCHES_M = ONE_INCH_M * 6; // 0.1524m default off-wall snap
const WALL_OPENING_CLEARANCE = 0.04; // 4cm trim clearance between doors & windows

export interface ItemAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  halfX: number;
  halfZ: number;
  minY: number;
  maxY: number;
}

export function getItemAABB(
  item: Pick<RoomItem, 'dimensions' | 'rotationY' | 'position' | 'mountType'>,
  overrideX?: number,
  overrideZ?: number
): ItemAABB {
  const x = overrideX !== undefined ? overrideX : item.position[0];
  const z = overrideZ !== undefined ? overrideZ : item.position[2];
  const c = Math.abs(Math.cos(item.rotationY));
  const s = Math.abs(Math.sin(item.rotationY));
  const halfX = (c * item.dimensions.width + s * item.dimensions.depth) / 2;
  const halfZ = (s * item.dimensions.width + c * item.dimensions.depth) / 2;
  const minY = item.mountType === 'ceiling' ? item.position[1] - item.dimensions.height : item.position[1];
  const maxY = item.mountType === 'ceiling' ? item.position[1] : item.position[1] + item.dimensions.height;
  return {
    minX: x - halfX,
    maxX: x + halfX,
    minZ: z - halfZ,
    maxZ: z + halfZ,
    halfX,
    halfZ,
    minY,
    maxY,
  };
}

function isCollidableFloorObject(item: RoomItem): boolean {
  if (item.kind === 'door' || item.kind === 'window') return false;
  if (item.mountType === 'ceiling') return false;
  if (item.subtype === 'rug' || item.dimensions.height < 0.06) return false;
  return item.mountType === 'floor';
}

/**
 * Checks whether a candidate door/window overlaps ANY other door or window on the same wall.
 * Doors & windows may NEVER be inside each other under any circumstance!
 */
export function checkWallOpeningOverlap(
  candidate: RoomItem,
  allItems: RoomItem[],
  segments: WallSegment[],
  excludeId?: string
): boolean {
  if (candidate.kind !== 'door' && candidate.kind !== 'window') return false;

  const findSeg = (it: RoomItem): { seg: WallSegment; along: number } | null => {
    let bestSeg: WallSegment | null = null;
    let bestAlong = 0;
    let bestPerp = 0.65;

    for (const seg of segments) {
      const dx = seg.end.x - seg.start.x;
      const dz = seg.end.y - seg.start.y;
      const len = Math.max(0.001, seg.length);
      const dirX = dx / len;
      const dirZ = dz / len;
      const relX = it.position[0] - seg.start.x;
      const relZ = it.position[2] - seg.start.y;
      const along = relX * dirX + relZ * dirZ;
      if (along < -0.25 || along > len + 0.25) continue;
      const perp = Math.abs(relX * seg.normalX + relZ * seg.normalZ);
      if (perp < bestPerp) {
        bestPerp = perp;
        bestSeg = seg;
        bestAlong = along;
      }
    }
    return bestSeg ? { seg: bestSeg, along: bestAlong } : null;
  };

  const cInfo = findSeg(candidate);
  if (!cInfo) return false;

  const cUMin = cInfo.along - candidate.dimensions.width / 2 - WALL_OPENING_CLEARANCE;
  const cUMax = cInfo.along + candidate.dimensions.width / 2 + WALL_OPENING_CLEARANCE;
  const cYMin = candidate.kind === 'door' ? 0 : candidate.position[1];
  const cYMax = cYMin + candidate.dimensions.height;

  for (const other of allItems) {
    if (other.id === excludeId || other.id === candidate.id) continue;
    if (other.kind !== 'door' && other.kind !== 'window') continue;
    const oInfo = findSeg(other);
    if (!oInfo || oInfo.seg.index !== cInfo.seg.index) continue;

    const oUMin = oInfo.along - other.dimensions.width / 2;
    const oUMax = oInfo.along + other.dimensions.width / 2;
    const oYMin = other.kind === 'door' ? 0 : other.position[1];
    const oYMax = oYMin + other.dimensions.height;

    const horizOverlap = cUMin < oUMax && cUMax > oUMin;
    const vertOverlap = cYMin < oYMax && cYMax > oYMin;
    if (horizOverlap && vertOverlap) return true;
  }

  return false;
}

/**
 * Smart slow-drag snapping for floor items:
 * 1) Snaps outer edges to exactly 1 inch (0.0254m) from adjacent walls (including 2-wall corners!)
 * 2) Snaps edges flush & centers aligned to nearby objects
 * Fast drags completely bypass this helper so rapid dragging stays silky free!
 */
export function applySlowDragSnap(
  rawX: number,
  rawZ: number,
  item: RoomItem,
  otherItems: RoomItem[],
  segments: WallSegment[]
): { x: number; z: number; snapLabel: string | null } {
  let x = rawX;
  let z = rawZ;
  let snappedWallCount = 0;
  let snappedObj = false;

  const EDGE_SNAP = 0.10;
  const CENTER_SNAP = 0.08;
  const WALL_SNAP_ZONE = 0.12;

  const cosR = Math.cos(item.rotationY);
  const sinR = Math.sin(item.rotationY);

  // 1) Object-to-object edge & center snapping (only for floor furniture)
  if (isCollidableFloorObject(item)) {
    const me = getItemAABB(item, x, z);
    let bestDx = EDGE_SNAP;
    let bestSnapX: number | null = null;
    let bestDz = EDGE_SNAP;
    let bestSnapZ: number | null = null;

    for (const other of otherItems) {
      if (other.id === item.id || !isCollidableFloorObject(other)) continue;
      const o = getItemAABB(other);

      // Horizontal X edge-to-edge (side by side or aligned edges)
      const xCandidates = [
        o.minX - me.halfX, // my right edge touches other's left
        o.maxX + me.halfX, // my left edge touches other's right
        o.minX + me.halfX, // align left edges
        o.maxX - me.halfX, // align right edges
        other.position[0], // center align X
      ];
      for (let i = 0; i < xCandidates.length; i++) {
        const thresh = i === 4 ? CENTER_SNAP : EDGE_SNAP;
        const dist = Math.abs(xCandidates[i] - x);
        if (dist < Math.min(bestDx, thresh)) {
          bestDx = dist;
          bestSnapX = xCandidates[i];
        }
      }

      // Horizontal Z edge-to-edge (front/back or aligned edges)
      const zCandidates = [
        o.minZ - me.halfZ,
        o.maxZ + me.halfZ,
        o.minZ + me.halfZ,
        o.maxZ - me.halfZ,
        other.position[2],
      ];
      for (let i = 0; i < zCandidates.length; i++) {
        const thresh = i === 4 ? CENTER_SNAP : EDGE_SNAP;
        const dist = Math.abs(zCandidates[i] - z);
        if (dist < Math.min(bestDz, thresh)) {
          bestDz = dist;
          bestSnapZ = zCandidates[i];
        }
      }
    }

    if (bestSnapX !== null) {
      x = bestSnapX;
      snappedObj = true;
    }
    if (bestSnapZ !== null) {
      z = bestSnapZ;
      snappedObj = true;
    }
  }

  // 2) 6-inch (0.1524m) wall gap snapping — snaps cleanly to 2 perpendicular walls in corners!
  for (const seg of segments) {
    const dx = seg.end.x - seg.start.x;
    const dz = seg.end.y - seg.start.y;
    const lenSq = dx * dx + dz * dz || 1;
    const t = ((x - seg.start.x) * dx + (z - seg.start.y) * dz) / lenSq;
    if (t < -0.25 || t > 1.25) continue;

    const nx = seg.normalX;
    const nz = seg.normalZ;
    const halfExtent =
      Math.abs(nx * cosR - nz * sinR) * (item.dimensions.width / 2) +
      Math.abs(nx * sinR + nz * cosR) * (item.dimensions.depth / 2);
    const signedDist = (x - seg.start.x) * nx + (z - seg.start.y) * nz;
    const targetDist = halfExtent + SIX_INCHES_M;

    if (Math.abs(signedDist - targetDist) <= WALL_SNAP_ZONE) {
      const shift = targetDist - signedDist;
      x += nx * shift;
      z += nz * shift;
      snappedWallCount++;
    }
  }

  const snapLabel =
    snappedWallCount >= 2
      ? 'Snapped · Corner (6" off walls)'
      : snappedWallCount === 1
        ? 'Snapped · 6" off wall'
        : snappedObj
          ? 'Snapped · Aligned to object'
          : null;

  return { x: Number(x.toFixed(3)), z: Number(z.toFixed(3)), snapLabel };
}

/**
 * Prevents floor objects from being dragged inside each other by sliding cleanly
 * out along the minimum penetration axis! (TransformControls arrow gizmo bypasses this.)
 */
export function resolveFloorItemOverlap(
  candX: number,
  candZ: number,
  item: RoomItem,
  otherItems: RoomItem[]
): { x: number; z: number } {
  if (!isCollidableFloorObject(item)) return { x: candX, z: candZ };

  let x = candX;
  let z = candZ;
  const GAP = 0.008;

  for (let pass = 0; pass < 3; pass++) {
    for (const other of otherItems) {
      if (other.id === item.id || !isCollidableFloorObject(other)) continue;

      const me = getItemAABB(item, x, z);
      const o = getItemAABB(other);

      // Ignore items that do not overlap vertically
      if (me.maxY <= o.minY + 0.02 || me.minY >= o.maxY - 0.02) continue;

      const overlapX = Math.min(me.maxX, o.maxX) - Math.max(me.minX, o.minX);
      const overlapZ = Math.min(me.maxZ, o.maxZ) - Math.max(me.minZ, o.minZ);
      if (overlapX > 0 && overlapZ > 0) {
        if (overlapX < overlapZ) {
          const dir = x >= other.position[0] ? 1 : -1;
          x += dir * (overlapX + GAP);
        } else {
          const dir = z >= other.position[2] ? 1 : -1;
          z += dir * (overlapZ + GAP);
        }
      }
    }
  }

  return { x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) };
}
