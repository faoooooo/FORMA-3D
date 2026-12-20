import * as THREE from 'three';
import type { RoomItem } from '../../shared/types';

export type InteractionKind = 'sit' | 'lie' | 'tv' | 'light' | 'door';

export interface ItemInteraction {
  kind: InteractionKind;
  label: string;
  activeLabel: string;
}

const TV_REGEX = /\b(tv|television|oled|qled|smart tv|monitor|screen|fire tv)\b/i;
const BED_REGEX = /\b(bed|mattress|daybed|futon|bunk|crib|chaise lounge|sleeper)\b/i;
const SEAT_REGEX =
  /\b(chair|sofa|couch|loveseat|sectional|stool|bench|armchair|recliner|ottoman|settee|pouf|barstool|seat|beanbag|rocker|glider)\b/i;
const LIGHT_REGEX = /\b(lamp|light|sconce|chandelier|pendant|lantern)\b/i;

export function detectItemInteraction(item: RoomItem): ItemInteraction | null {
  const haystack = `${item.name} ${item.subtype} ${item.productMeta?.category || ''}`;

  if (item.kind === 'tv' || TV_REGEX.test(haystack)) {
    return {
      kind: 'tv',
      label: item.interactiveState?.isOn ? 'Turn Off TV' : 'Turn On TV',
      activeLabel: 'Turn Off TV',
    };
  }

  if (BED_REGEX.test(haystack)) {
    return {
      kind: 'lie',
      label: 'Lie Down',
      activeLabel: 'Get Up',
    };
  }

  if (SEAT_REGEX.test(haystack)) {
    return {
      kind: 'sit',
      label: 'Sit Down',
      activeLabel: 'Stand Up',
    };
  }

  if (item.subtype === 'ceiling_light' || (item.kind === 'product' && LIGHT_REGEX.test(haystack))) {
    const isOn = item.interactiveState?.isOn ?? true;
    return {
      kind: 'light',
      label: isOn ? 'Turn Off Light' : 'Turn On Light',
      activeLabel: 'Turn Off Light',
    };
  }

  if (item.kind === 'door') {
    const isOpen = Boolean(item.interactiveState?.isOpen);
    return {
      kind: 'door',
      label: isOpen ? 'Close Door' : 'Open Door',
      activeLabel: 'Close Door',
    };
  }

  return null;
}

export function isSeatItem(item: RoomItem): boolean {
  const info = detectItemInteraction(item);
  return info?.kind === 'sit';
}

/**
 * Automatically measures the true seat-pan height (top of seat cushion to ground y=0)
 * by casting a 5×5 vertical downward raycast grid across the central seating zone
 * (excluding tall outer armrests & rear backrest) of the actual 3D mesh!
 */
export function measureSeatHeightFromObject3D(
  root: THREE.Object3D,
  targetDimensions: { width: number; depth: number; height: number }
): number | null {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return null;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
  });
  if (meshes.length === 0) return null;

  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const hitYs: number[] = [];

  // Sample central seating zone: middle 52% of width X, front-to-mid 52% of depth Z (+Z is front of seat!)
  const w = Math.max(0.2, size.x);
  const d = Math.max(0.2, size.z);
  const rayStartY = box.max.y + 0.35;

  const xs = [-0.24, -0.12, 0, 0.12, 0.24];
  const zs = [-0.04, 0.08, 0.18, 0.28, 0.36];

  for (const fx of xs) {
    for (const fz of zs) {
      const origin = new THREE.Vector3(center.x + fx * w, rayStartY, center.z + fz * d);
      raycaster.set(origin, down);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        // Height measured straight from ground (box.min.y) to the top surface of the seat cushion!
        const hFromGround = hits[0].point.y - box.min.y;
        // Filter out floor hits (<18cm) and tall backrest top edges (>86% of total chair height unless stool/ottoman)
        const maxPlausibleSeat = Math.min(0.86, Math.max(0.55, targetDimensions.height * 0.85));
        if (hFromGround >= 0.18 && hFromGround <= maxPlausibleSeat) {
          hitYs.push(hFromGround);
        }
      }
    }
  }

  if (hitYs.length === 0) return null;

  // Use the lower-median cluster (40th percentile) so stray backrest/pillow hits don't bias upward
  hitYs.sort((a, b) => a - b);
  const idx = Math.min(hitYs.length - 1, Math.floor(hitYs.length * 0.42));
  return Number(hitYs[idx].toFixed(3));
}

export interface CameraPose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
}

/**
 * Biomechanically accurate seated & lying eye camera height:
 * - Seat height: auto-measured top-of-seat cushion height from ground (`item.seatHeight`, falling back to realistic proportion).
 * - Sitting camera eye height = seatHeight + buttHeight (compressed pelvis/gluteal ~0.065 * H) + torso-to-eye length (~0.375 * H)
 *   = seatHeight + 0.44 * playerHeight!
 *   (For a 6'0" / 1.83m person on an 18" / 0.46m seat: 0.46m + 0.805m = 1.265m / ~4'2" exact eye level!)
 */
export function computeInteractionPose(
  item: RoomItem,
  kind: 'sit' | 'lie',
  playerHeight: number
): CameraPose {
  const rotY = item.rotationY || 0;
  const forwardX = Math.sin(rotY);
  const forwardZ = Math.cos(rotY);
  const lookForwardYaw = Math.atan2(-forwardX, -forwardZ);

  if (kind === 'sit') {
    const fallbackSeatH =
      /\b(barstool|bar stool|counter stool)\b/i.test(`${item.name} ${item.subtype}`)
        ? Math.min(0.78, item.dimensions.height * 0.78)
        : /\b(stool|ottoman|pouf|bench)\b/i.test(`${item.name} ${item.subtype}`)
          ? Math.min(0.54, item.dimensions.height * 0.92)
          : Math.max(0.36, Math.min(0.52, item.dimensions.height * 0.52));

    const seatHeight =
      typeof item.seatHeight === 'number' && item.seatHeight >= 0.18 && item.seatHeight <= 0.9
        ? item.seatHeight
        : fallbackSeatH;

    // Butt height + bottom-of-torso-to-eye height scaled accurately to player's standing height
    const buttPlusTorsoToEye = playerHeight * 0.44;
    const eyeY = item.position[1] + seatHeight + buttPlusTorsoToEye;
    const forwardShift = Math.min(0.18, item.dimensions.depth * 0.14);

    return {
      position: new THREE.Vector3(
        item.position[0] + forwardX * forwardShift,
        eyeY,
        item.position[2] + forwardZ * forwardShift
      ),
      yaw: lookForwardYaw,
      pitch: -0.03,
    };
  }

  // Lie down on a bed: head near headboard (-Z), looking toward foot of bed (+Z) slightly reclined up
  const mattressY =
    typeof item.seatHeight === 'number' && item.seatHeight >= 0.2
      ? item.seatHeight
      : Math.max(0.35, Math.min(0.72, item.dimensions.height * 0.45));
  const eyeY = item.position[1] + mattressY + 0.22;
  const headShift = -Math.min(0.65, item.dimensions.depth * 0.28);
  return {
    position: new THREE.Vector3(
      item.position[0] + forwardX * headShift,
      eyeY,
      item.position[2] + forwardZ * headShift
    ),
    yaw: lookForwardYaw,
    pitch: 0.15,
  };
}
