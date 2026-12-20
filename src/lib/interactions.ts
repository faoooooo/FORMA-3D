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

export interface CameraPose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
}

// Compute realistic eye position & look orientation when sitting in a chair/couch or lying on a bed
export function computeInteractionPose(
  item: RoomItem,
  kind: 'sit' | 'lie',
  playerHeight: number
): CameraPose {
  const rotY = item.rotationY || 0;
  // Local +Z rotated by rotY is the furniture's forward direction
  const forwardX = Math.sin(rotY);
  const forwardZ = Math.cos(rotY);

  // Camera yaw where camera looks along (-sin(yaw), 0, -cos(yaw))
  // To look along (forwardX, 0, forwardZ): yaw = atan2(-forwardX, -forwardZ)
  const lookForwardYaw = Math.atan2(-forwardX, -forwardZ);

  const heightOffset = (playerHeight - 1.7) * 0.45;

  if (kind === 'sit') {
    const seatHeight = Math.max(0.36, Math.min(0.54, item.dimensions.height * 0.52));
    const eyeY = item.position[1] + seatHeight + 0.58 + heightOffset;
    // Slight forward offset from backrest center
    const forwardShift = Math.min(0.18, item.dimensions.depth * 0.12);
    return {
      position: new THREE.Vector3(
        item.position[0] + forwardX * forwardShift,
        eyeY,
        item.position[2] + forwardZ * forwardShift
      ),
      yaw: lookForwardYaw,
      pitch: -0.04,
    };
  }

  // Lie down on a bed: head near headboard (-Z), looking toward foot of bed (+Z) slightly reclined up
  const mattressY = Math.max(0.35, Math.min(0.75, item.dimensions.height * 0.45));
  const eyeY = item.position[1] + mattressY + 0.24;
  const headShift = -Math.min(0.65, item.dimensions.depth * 0.28);
  return {
    position: new THREE.Vector3(
      item.position[0] + forwardX * headShift,
      eyeY,
      item.position[2] + forwardZ * headShift
    ),
    yaw: lookForwardYaw,
    pitch: 0.16, // relaxed reclined upward gaze toward TV / room!
  };
}
