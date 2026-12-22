import type { HouseRoofConfig, HouseRoomInstance, Project } from '../../shared/types';
import { polygonBounds } from '../../shared/geometry';

export interface RoomFootprint {
  instanceId: string;
  floorLevel: number;
  cx: number;
  cz: number;
  width: number; // inner X span (after rotation)
  depth: number; // inner Z span (after rotation)
  wallT: number;
  minX: number; // inner bounds
  maxX: number;
  minZ: number;
  maxZ: number;
  outerMinX: number; // flush outer wall bounds
  outerMaxX: number;
  outerMinZ: number;
  outerMaxZ: number;
}

export function getRoomInstanceFootprint(
  inst: HouseRoomInstance,
  projectMap: Map<string, Project>
): RoomFootprint | null {
  const proj = projectMap.get(inst.projectId);
  if (!proj || !proj.room.points || proj.room.points.length < 3) return null;
  const b = polygonBounds(proj.room.points);
  const wallT = proj.room.wallThickness || 0.14;
  const c = Math.abs(Math.cos(inst.rotationY));
  const s = Math.abs(Math.sin(inst.rotationY));
  const width = c * b.width + s * b.depth;
  const depth = s * b.width + c * b.depth;

  // Polygon center in local coordinates rotated into world space
  const lcx = b.minX + b.width / 2;
  const lcz = b.minY + b.depth / 2;
  const cos = Math.cos(inst.rotationY);
  const sin = Math.sin(inst.rotationY);
  const cx = inst.offsetX + lcx * cos + lcz * sin;
  const cz = inst.offsetZ - lcx * sin + lcz * cos;

  const minX = cx - width / 2;
  const maxX = cx + width / 2;
  const minZ = cz - depth / 2;
  const maxZ = cz + depth / 2;

  return {
    instanceId: inst.id,
    floorLevel: inst.floorLevel || 0,
    cx,
    cz,
    width,
    depth,
    wallT,
    minX,
    maxX,
    minZ,
    maxZ,
    outerMinX: minX - wallT,
    outerMaxX: maxX + wallT,
    outerMinZ: minZ - wallT,
    outerMaxZ: maxZ + wallT,
  };
}

/**
 * Returns true if ANY room on a higher floor meaningfully overlaps this room's ceiling footprint.
 * Moving the upper room off exposes the ceiling again so its roof reappears automatically.
 */
export function isRoomCoveredByUpperFloor(
  inst: HouseRoomInstance,
  allRooms: HouseRoomInstance[],
  projectMap: Map<string, Project>
): boolean {
  const base = getRoomInstanceFootprint(inst, projectMap);
  if (!base) return false;
  const baseArea = Math.max(0.01, base.width * base.depth);

  for (const upper of allRooms) {
    if ((upper.floorLevel || 0) <= base.floorLevel) continue;
    const ub = getRoomInstanceFootprint(upper, projectMap);
    if (!ub) continue;

    // Overlap check on inner/wall footprints with small margin so neighboring rooms don't false-trigger
    const ox = Math.min(base.maxX, ub.maxX) - Math.max(base.minX, ub.minX);
    const oz = Math.min(base.maxZ, ub.maxZ) - Math.max(base.minZ, ub.minZ);
    if (ox > 0.15 && oz > 0.15) {
      const overlapArea = ox * oz;
      if (overlapArea >= 0.25 || overlapArea / baseArea >= 0.12) {
        return true;
      }
    }
  }
  return false;
}

export interface RoofRenderCluster {
  key: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  roomIds: string[];
}

/**
 * Groups the selected, currently-EXPOSED rooms for a HouseRoofConfig into contiguous roof clusters.
 * - Undefined `roomInstanceIds` defaults to all rooms on `roof.floorLevel`.
 * - Any room covered by an upper-floor room is excluded until that upper room moves off.
 * - Disconnected exposed rooms each get their own tight roof so roofs never bridge across upper rooms.
 */
export function computeRoofRenderClusters(
  roof: HouseRoofConfig,
  allRooms: HouseRoomInstance[],
  projectMap: Map<string, Project>
): RoofRenderCluster[] {
  const onFloor = allRooms.filter((r) => (r.floorLevel || 0) === roof.floorLevel);
  const selected = roof.roomInstanceIds
    ? onFloor.filter((r) => roof.roomInstanceIds!.includes(r.id))
    : onFloor;

  const exposed = selected
    .filter((r) => !isRoomCoveredByUpperFloor(r, allRooms, projectMap))
    .map((r) => getRoomInstanceFootprint(r, projectMap))
    .filter((fp): fp is RoomFootprint => fp !== null);

  if (exposed.length === 0) return [];

  const TOUCH_TOL = 0.28;
  const visited = new Set<string>();
  const clusters: RoofRenderCluster[] = [];

  for (const seed of exposed) {
    if (visited.has(seed.instanceId)) continue;
    const queue: RoomFootprint[] = [seed];
    const group: RoomFootprint[] = [];
    visited.add(seed.instanceId);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      group.push(curr);
      for (const other of exposed) {
        if (visited.has(other.instanceId)) continue;
        const xClose =
          curr.outerMaxX + TOUCH_TOL >= other.outerMinX &&
          other.outerMaxX + TOUCH_TOL >= curr.outerMinX;
        const zClose =
          curr.outerMaxZ + TOUCH_TOL >= other.outerMinZ &&
          other.outerMaxZ + TOUCH_TOL >= curr.outerMinZ;
        if (xClose && zClose) {
          visited.add(other.instanceId);
          queue.push(other);
        }
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const g of group) {
      minX = Math.min(minX, g.outerMinX);
      maxX = Math.max(maxX, g.outerMaxX);
      minZ = Math.min(minZ, g.outerMinZ);
      maxZ = Math.max(maxZ, g.outerMaxZ);
    }

    const roomIds = group.map((g) => g.instanceId).sort();
    clusters.push({
      key: `${roof.id}:${roomIds.join('+')}`,
      bounds: { minX, maxX, minZ, maxZ },
      roomIds,
    });
  }

  return clusters;
}

export interface ClippedRoofResult {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  clippedSides: { N: boolean; S: boolean; E: boolean; W: boolean };
}

/**
 * Clips a roof cluster's raw bounds (including overhang) flush against ANY wall that isn't directly below it
 * (e.g., an adjacent upper-floor room wall or a neighboring taller/other-roof room wall).
 */
export function computeClippedRoofBounds(
  cluster: RoofRenderCluster,
  roof: HouseRoofConfig,
  allRooms: HouseRoomInstance[],
  projectMap: Map<string, Project>,
  overhang = 0.36
): ClippedRoofResult {
  const b = cluster.bounds;
  let rMinX = b.minX - overhang;
  let rMaxX = b.maxX + overhang;
  let rMinZ = b.minZ - overhang;
  let rMaxZ = b.maxZ + overhang;
  const clippedSides = { N: false, S: false, E: false, W: false };

  const clusterSet = new Set(cluster.roomIds);

  for (const other of allRooms) {
    if (clusterSet.has(other.id)) continue;
    const oFl = other.floorLevel || 0;
    // Any wall on a higher floor OR a same-floor neighbor outside this roof cluster acts as a cutoff wall
    if (oFl < roof.floorLevel) continue;

    const oFp = getRoomInstanceFootprint(other, projectMap);
    if (!oFp) continue;

    // Must overlap the roof's orthogonal span meaningfully to act as a wall cutoff
    const zOverlap =
      Math.min(rMaxZ, oFp.outerMaxZ) - Math.max(rMinZ, oFp.outerMinZ) > 0.12;
    const xOverlap =
      Math.min(rMaxX, oFp.outerMaxX) - Math.max(rMinX, oFp.outerMinX) > 0.12;

    if (zOverlap) {
      // Obstacle sits on the East (+X) side of the cluster
      if (oFp.outerMinX >= b.maxX - 0.35 && oFp.outerMinX < rMaxX) {
        rMaxX = Math.max(b.minX + 0.4, oFp.outerMinX);
        clippedSides.E = true;
      }
      // Obstacle sits on the West (-X) side of the cluster
      if (oFp.outerMaxX <= b.minX + 0.35 && oFp.outerMaxX > rMinX) {
        rMinX = Math.min(b.maxX - 0.4, oFp.outerMaxX);
        clippedSides.W = true;
      }
    }

    if (xOverlap) {
      // Obstacle sits on the South (+Z) side of the cluster
      if (oFp.outerMinZ >= b.maxZ - 0.35 && oFp.outerMinZ < rMaxZ) {
        rMaxZ = Math.max(b.minZ + 0.4, oFp.outerMinZ);
        clippedSides.S = true;
      }
      // Obstacle sits on the North (-Z) side of the cluster
      if (oFp.outerMaxZ <= b.minZ + 0.35 && oFp.outerMaxZ > rMinZ) {
        rMinZ = Math.min(b.maxZ - 0.4, oFp.outerMaxZ);
        clippedSides.N = true;
      }
    }
  }

  return {
    bounds: { minX: rMinX, maxX: rMaxX, minZ: rMinZ, maxZ: rMaxZ },
    clippedSides,
  };
}

export interface RoomDragSnapResult {
  x: number;
  z: number;
  snappedLabel: string | null;
}

/**
 * Smart magnetic snap when dragging a room in House mode:
 * 1. Vertical stacking: snaps flush onto rooms directly below (`floorLevel - 1`), center-to-center or edge-aligned.
 * 2. Wall-to-wall flush: snaps touching walls on the same floor to exact outer-wall contact (`wallT_A + wallT_B`),
 *    with strong center/edge alignment when two walls are equal in size!
 * 3. Falls back to clean 0.25m grid snap when far from neighbors.
 */
export function computeRoomDragSnap(
  draggingInst: HouseRoomInstance,
  rawX: number,
  rawZ: number,
  allRooms: HouseRoomInstance[],
  projectMap: Map<string, Project>
): RoomDragSnapResult {
  const dragProj = projectMap.get(draggingInst.projectId);
  const ghostInst: HouseRoomInstance = { ...draggingInst, offsetX: rawX, offsetZ: rawZ };
  const dragFp = dragProj ? getRoomInstanceFootprint(ghostInst, projectMap) : null;
  if (!dragFp) {
    return {
      x: Math.round(rawX / 0.25) * 0.25,
      z: Math.round(rawZ / 0.25) * 0.25,
      snappedLabel: null,
    };
  }

  // Offset between inst.offset and footprint center (in case room polygon origin isn't centered)
  const offToCx = dragFp.cx - rawX;
  const offToCz = dragFp.cz - rawZ;

  let bestX: number | null = null;
  let bestXDist = Infinity;
  let bestXLabel: string | null = null;
  let bestZ: number | null = null;
  let bestZDist = Infinity;
  let bestZLabel: string | null = null;

  const tryX = (targetOffsetX: number, dist: number, threshold: number, label: string) => {
    if (dist <= threshold && dist < bestXDist) {
      bestXDist = dist;
      bestX = targetOffsetX;
      bestXLabel = label;
    }
  };
  const tryZ = (targetOffsetZ: number, dist: number, threshold: number, label: string) => {
    if (dist <= threshold && dist < bestZDist) {
      bestZDist = dist;
      bestZ = targetOffsetZ;
      bestZLabel = label;
    }
  };

  const STACK_THRESH = 0.55;
  const WALL_THRESH = 0.48;
  const ALIGN_THRESH = 0.45;
  const EQUAL_SIZE_BONUS = 0.14; // slightly more generous pull for equal-size walls!

  for (const other of allRooms) {
    if (other.id === draggingInst.id) continue;
    const oFp = getRoomInstanceFootprint(other, projectMap);
    if (!oFp) continue;

    // 1. Vertical stack snapping (dragging an upper-floor room over a lower-floor room)
    if (dragFp.floorLevel >= 1 && oFp.floorLevel === dragFp.floorLevel - 1) {
      const approxOverlapX = Math.abs(dragFp.cx - oFp.cx) < (dragFp.width + oFp.width) / 2 + 0.6;
      const approxOverlapZ = Math.abs(dragFp.cz - oFp.cz) < (dragFp.depth + oFp.depth) / 2 + 0.6;
      if (approxOverlapX && approxOverlapZ) {
        const floorLbl = `Aligned on ${oFp.floorLevel + 1}F`;
        // Center-to-center exact stack
        tryX(oFp.cx - offToCx, Math.abs(dragFp.cx - oFp.cx), STACK_THRESH, floorLbl);
        tryZ(oFp.cz - offToCz, Math.abs(dragFp.cz - oFp.cz), STACK_THRESH, floorLbl);
        // Outer wall edge alignment for differently-sized stacked rooms
        tryX(oFp.outerMinX + dragFp.wallT + dragFp.width / 2 - offToCx, Math.abs(dragFp.outerMinX - oFp.outerMinX), WALL_THRESH, floorLbl);
        tryX(oFp.outerMaxX - dragFp.wallT - dragFp.width / 2 - offToCx, Math.abs(dragFp.outerMaxX - oFp.outerMaxX), WALL_THRESH, floorLbl);
        tryZ(oFp.outerMinZ + dragFp.wallT + dragFp.depth / 2 - offToCz, Math.abs(dragFp.outerMinZ - oFp.outerMinZ), WALL_THRESH, floorLbl);
        tryZ(oFp.outerMaxZ - dragFp.wallT - dragFp.depth / 2 - offToCz, Math.abs(dragFp.outerMaxZ - oFp.outerMaxZ), WALL_THRESH, floorLbl);
      }
    }

    // 2. Same-floor flush wall-to-wall snapping + equal-size wall alignment
    if (oFp.floorLevel === dragFp.floorLevel) {
      const zOverlapOrNear =
        dragFp.outerMaxZ + 0.6 >= oFp.outerMinZ && oFp.outerMaxZ + 0.6 >= dragFp.outerMinZ;
      const xOverlapOrNear =
        dragFp.outerMaxX + 0.6 >= oFp.outerMinX && oFp.outerMaxX + 0.6 >= dragFp.outerMinX;

      const equalDepth = Math.abs(dragFp.depth - oFp.depth) < 0.08;
      const equalWidth = Math.abs(dragFp.width - oFp.width) < 0.08;

      if (zOverlapOrNear) {
        const touchRight = oFp.outerMaxX + dragFp.wallT + dragFp.width / 2 - offToCx;
        const touchLeft = oFp.outerMinX - dragFp.wallT - dragFp.width / 2 - offToCx;
        const dRight = Math.abs(dragFp.outerMinX - oFp.outerMaxX);
        const dLeft = Math.abs(dragFp.outerMaxX - oFp.outerMinX);
        const lbl = equalDepth ? 'Equal walls snapped' : 'Walls snapped flush';

        tryX(touchRight, dRight, WALL_THRESH + (equalDepth ? EQUAL_SIZE_BONUS : 0), lbl);
        tryX(touchLeft, dLeft, WALL_THRESH + (equalDepth ? EQUAL_SIZE_BONUS : 0), lbl);

        // When walls are close horizontally, snap Z flush center-to-center (especially equal-size walls!) or edges
        if (Math.min(dRight, dLeft) < WALL_THRESH + 0.35) {
          if (equalDepth) {
            tryZ(oFp.cz - offToCz, Math.abs(dragFp.cz - oFp.cz), ALIGN_THRESH + EQUAL_SIZE_BONUS, 'Equal walls snapped');
          }
          tryZ(oFp.outerMinZ + dragFp.wallT + dragFp.depth / 2 - offToCz, Math.abs(dragFp.outerMinZ - oFp.outerMinZ), ALIGN_THRESH, 'Edges aligned');
          tryZ(oFp.outerMaxZ - dragFp.wallT - dragFp.depth / 2 - offToCz, Math.abs(dragFp.outerMaxZ - oFp.outerMaxZ), ALIGN_THRESH, 'Edges aligned');
        }
      }

      if (xOverlapOrNear) {
        const touchBottom = oFp.outerMaxZ + dragFp.wallT + dragFp.depth / 2 - offToCz;
        const touchTop = oFp.outerMinZ - dragFp.wallT - dragFp.depth / 2 - offToCz;
        const dBottom = Math.abs(dragFp.outerMinZ - oFp.outerMaxZ);
        const dTop = Math.abs(dragFp.outerMaxZ - oFp.outerMinZ);
        const lbl = equalWidth ? 'Equal walls snapped' : 'Walls snapped flush';

        tryZ(touchBottom, dBottom, WALL_THRESH + (equalWidth ? EQUAL_SIZE_BONUS : 0), lbl);
        tryZ(touchTop, dTop, WALL_THRESH + (equalWidth ? EQUAL_SIZE_BONUS : 0), lbl);

        if (Math.min(dBottom, dTop) < WALL_THRESH + 0.35) {
          if (equalWidth) {
            tryX(oFp.cx - offToCx, Math.abs(dragFp.cx - oFp.cx), ALIGN_THRESH + EQUAL_SIZE_BONUS, 'Equal walls snapped');
          }
          tryX(oFp.outerMinX + dragFp.wallT + dragFp.width / 2 - offToCx, Math.abs(dragFp.outerMinX - oFp.outerMinX), ALIGN_THRESH, 'Edges aligned');
          tryX(oFp.outerMaxX - dragFp.wallT - dragFp.width / 2 - offToCx, Math.abs(dragFp.outerMaxX - oFp.outerMaxX), ALIGN_THRESH, 'Edges aligned');
        }
      }
    }
  }

  const finalX = bestX !== null ? Math.round(bestX * 1000) / 1000 : Math.round(rawX / 0.25) * 0.25;
  const finalZ = bestZ !== null ? Math.round(bestZ * 1000) / 1000 : Math.round(rawZ / 0.25) * 0.25;

  // Prefer most specific snap label
  const snappedLabel = bestXLabel || bestZLabel || null;
  return { x: finalX, z: finalZ, snappedLabel };
}
