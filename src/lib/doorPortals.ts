import type { House, Project, RoomItem } from '../../shared/types';
import { computeHouseSharedWalls, type VirtualSharedDoor } from './houseSharedWalls';

export interface DoorPortalTarget {
  houseId: string;
  houseName: string;
  targetProjectId: string;
  targetRoomName: string;
  targetInstanceId: string;
}

/**
 * Finds all live virtual shared doors inherited by `projectId` from touching neighbor rooms
 * inside `activeHouseId` (or any saved House when opened standalone).
 * These disappear automatically when the rooms are disconnected or the neighbor door is deleted!
 */
export function getVirtualSharedDoorsForRoom(
  projectId: string,
  activeHouseId: string | null | undefined,
  houses: House[],
  projects: Project[]
): Array<VirtualSharedDoor & { houseId: string; houseName: string }> {
  const projectMap = new Map<string, Project>();
  for (const p of projects) projectMap.set(p.id, p);

  const candidateHouses = activeHouseId
    ? houses.filter((h) => h.id === activeHouseId)
    : houses;

  const out: Array<VirtualSharedDoor & { houseId: string; houseName: string }> = [];
  const seen = new Set<string>();

  for (const house of candidateHouses) {
    // Group per floor so doors only cross-link rooms on the same floor level!
    const byFloor: Record<number, typeof house.rooms> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      if (!byFloor[fl]) byFloor[fl] = [];
      byFloor[fl].push(r);
    }

    for (const floorRooms of Object.values(byFloor)) {
      const myInstances = floorRooms.filter((r) => r.projectId === projectId);
      if (myInstances.length === 0) continue;
      const shared = computeHouseSharedWalls(floorRooms, projectMap);

      for (const myInst of myInstances) {
        const myData = shared.byInstanceId[myInst.id];
        if (!myData) continue;
        for (const vd of myData.virtualDoors) {
          const key = `${vd.sourceProjectId}:${vd.sourceDoorId}:${vd.wallIndex}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ ...vd, houseId: house.id, houseName: house.name });
        }
      }
    }
  }

  return out;
}

/**
 * Finds every neighboring room connected to a given door across ALL saved Houses.
 * Uses the exact same shared-wall geometry solver as HouseEditor so portals always
 * match what is visually connected in every house (including merged aligned doors!).
 */
export function findDoorPortals(
  sourceProjectId: string,
  doorItem: RoomItem,
  houses: House[],
  projects: Project[]
): DoorPortalTarget[] {
  if (doorItem.kind !== 'door') return [];
  const projectMap = new Map<string, Project>();
  for (const p of projects) projectMap.set(p.id, p);

  const targets: DoorPortalTarget[] = [];
  const seenKey = new Set<string>();

  for (const house of houses) {
    const byFloor: Record<number, typeof house.rooms> = {};
    for (const r of house.rooms) {
      const fl = r.floorLevel || 0;
      if (!byFloor[fl]) byFloor[fl] = [];
      byFloor[fl].push(r);
    }

    for (const floorRooms of Object.values(byFloor)) {
      const myInstances = floorRooms.filter((r) => r.projectId === sourceProjectId);
      if (myInstances.length === 0) continue;

      const shared = computeHouseSharedWalls(floorRooms, projectMap);

      for (const myInst of myInstances) {
        const myData = shared.byInstanceId[myInst.id];
        const sharesThisDoor = Boolean(myData?.doorDepthOverrides?.[doorItem.id]);
        if (!sharesThisDoor) continue;

        // Check both primary-projected openings AND merged aligned doors
        for (const otherInst of floorRooms) {
          if (otherInst.id === myInst.id) continue;
          const otherProj = projectMap.get(otherInst.projectId);
          if (!otherProj) continue;
          const otherData = shared.byInstanceId[otherInst.id];
          if (!otherData) continue;

          const targetOpeningId = `shared-${myInst.id}-${doorItem.id}`;
          const hasLink =
            Object.values(otherData.extraOpeningsByWall).some((list) =>
              list.some((op) => op.id === targetOpeningId)
            ) || Boolean(myData?.hiddenDoorIds?.[doorItem.id]);
          if (!hasLink) continue;

          const key = `${house.id}:${otherInst.projectId}:${otherInst.id}`;
          if (seenKey.has(key)) continue;
          seenKey.add(key);

          targets.push({
            houseId: house.id,
            houseName: house.name,
            targetProjectId: otherProj.id,
            targetRoomName: otherProj.name,
            targetInstanceId: otherInst.id,
          });
        }
      }
    }
  }

  return targets;
}
