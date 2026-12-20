import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { Point2D, RoomItem } from '../../../shared/types';
import { computeWallSegments } from '../../../shared/geometry';
import { computeInteractionPose } from '../../lib/interactions';

export interface ActivePosture {
  itemId: string;
  kind: 'sit' | 'lie';
}

interface FirstPersonControllerProps {
  active: boolean;
  fov: number;
  exposure: number;
  playerHeight: number;
  roomPoints: Point2D[];
  posture: ActivePosture | null;
  items: RoomItem[];
  isMobile?: boolean;
  mobileMoveRef?: React.MutableRefObject<{ x: number; y: number }>;
  mobileLookRef?: React.MutableRefObject<{ dx: number; dy: number }>;
  onStandUp: () => void;
  onTargetChange: (itemId: string | null) => void;
}

export const FirstPersonController: React.FC<FirstPersonControllerProps> = ({
  active,
  fov,
  exposure,
  playerHeight,
  roomPoints,
  posture,
  items,
  isMobile = false,
  mobileMoveRef,
  mobileLookRef,
  onStandUp,
  onTargetChange,
}) => {
  const { camera, gl, scene } = useThree();
  const wallSegments = useMemo(() => computeWallSegments(roomPoints), [roomPoints]);
  const keysRef = useRef<Set<string>>(new Set());
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const rightDraggingLookRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointerNdcRef = useRef<THREE.Vector2>(new THREE.Vector2(0, 0));
  const pointerInCanvasRef = useRef(false);
  const bobPhaseRef = useRef(0);
  const lastTargetRef = useRef<string | null>(null);
  const raycastAccumRef = useRef(0);
  const raycasterRef = useRef(new THREE.Raycaster());
  const standPosRef = useRef<THREE.Vector3 | null>(null);
  const prevPostureIdRef = useRef<string | null>(null);

  // Live Camera FOV & ToneMapping Exposure sync (works across 3D modes)
  useEffect(() => {
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = camera as THREE.PerspectiveCamera;
      if (Math.abs(pCam.fov - fov) > 0.01) {
        pCam.fov = fov;
        pCam.updateProjectionMatrix();
      }
    }
  }, [camera, fov]);

  useEffect(() => {
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);

  // Enter First Person mode: place invisible player comfortably inside room at playerHeight
  useEffect(() => {
    if (!active) {
      rightDraggingLookRef.current = false;
      if (lastTargetRef.current !== null) {
        lastTargetRef.current = null;
        onTargetChange(null);
      }
      return;
    }

    camera.rotation.order = 'YXZ';
    const eyeY = Math.max(0.95, playerHeight - 0.12);
    camera.position.set(0, eyeY, 1.35);
    yawRef.current = 0;
    pitchRef.current = -0.04;
    camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ');
  }, [active]);

  // Snap yaw/pitch cleanly when entering or exiting a sit/lie posture
  useEffect(() => {
    const nextId = posture ? `${posture.kind}:${posture.itemId}` : null;
    if (nextId === prevPostureIdRef.current) return;

    if (posture) {
      if (!prevPostureIdRef.current) {
        standPosRef.current = camera.position.clone();
      }
      const targetItem = items.find((i) => i.id === posture.itemId);
      if (targetItem) {
        const pose = computeInteractionPose(targetItem, posture.kind, playerHeight);
        yawRef.current = pose.yaw;
        pitchRef.current = pose.pitch;
      }
    } else if (prevPostureIdRef.current && standPosRef.current) {
      camera.position.set(
        standPosRef.current.x,
        Math.max(0.95, playerHeight - 0.12),
        standPosRef.current.z
      );
      pitchRef.current = -0.02;
    }

    prevPostureIdRef.current = nextId;
  }, [posture, items, playerHeight, camera]);

  // Right-click hold look + WASD walking + Space-only stand-up listeners in FPV mode
  useEffect(() => {
    if (!active) return;

    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // When sitting or lying down, ONLY Space gets you up!
      if (posture) {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          onStandUp();
        }
        return;
      }

      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        keysRef.current.add(k);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      keysRef.current.clear();
      rightDraggingLookRef.current = false;
    };

    // Hold RIGHT CLICK to rotate first-person camera (left click is reserved for 1s hold interact!)
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2) {
        e.preventDefault();
        rightDraggingLookRef.current = true;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      // Track live mouse cursor NDC on canvas for mouse-based interaction detection!
      const rect = dom.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pointerInCanvasRef.current = true;
        pointerNdcRef.current.set(
          ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        );
      } else {
        pointerInCanvasRef.current = false;
      }

      if (!rightDraggingLookRef.current) return;
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      yawRef.current -= dx * 0.0038;
      pitchRef.current = Math.max(
        -Math.PI / 2 + 0.08,
        Math.min(Math.PI / 2 - 0.08, pitchRef.current - dy * 0.0038)
      );
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 2) {
        rightDraggingLookRef.current = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dom.addEventListener('contextmenu', onContextMenu);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      dom.removeEventListener('contextmenu', onContextMenu);
      keysRef.current.clear();
      rightDraggingLookRef.current = false;
    };
  }, [active, gl.domElement, posture, onStandUp]);

  useFrame((_state, rawDelta) => {
    if (!active) return;
    const delta = Math.min(rawDelta, 0.08);

    // Consume mobile right-side touch-look delta (only populated on mobile touch devices)
    if (mobileLookRef && (mobileLookRef.current.dx !== 0 || mobileLookRef.current.dy !== 0)) {
      yawRef.current -= mobileLookRef.current.dx * 0.0046;
      pitchRef.current = Math.max(
        -Math.PI / 2 + 0.08,
        Math.min(Math.PI / 2 - 0.08, pitchRef.current - mobileLookRef.current.dy * 0.0046)
      );
      mobileLookRef.current.dx = 0;
      mobileLookRef.current.dy = 0;
    }

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yawRef.current;
    camera.rotation.x = pitchRef.current;
    camera.rotation.z = 0;

    if (posture) {
      const item = items.find((i) => i.id === posture.itemId);
      if (item) {
        const pose = computeInteractionPose(item, posture.kind, playerHeight);
        camera.position.lerp(pose.position, Math.min(1, delta * 9));
      }
    } else {
      const keys = keysRef.current;
      const moveSpeed = (keys.has('shift') ? 3.8 : 2.25) * delta;
      const forward = new THREE.Vector3(-Math.sin(yawRef.current), 0, -Math.cos(yawRef.current));
      const right = new THREE.Vector3(Math.cos(yawRef.current), 0, -Math.sin(yawRef.current));

      const move = new THREE.Vector3();
      if (keys.has('w') || keys.has('arrowup')) move.addScaledVector(forward, moveSpeed);
      if (keys.has('s') || keys.has('arrowdown')) move.addScaledVector(forward, -moveSpeed);
      if (keys.has('d') || keys.has('arrowright')) move.addScaledVector(right, moveSpeed);
      if (keys.has('a') || keys.has('arrowleft')) move.addScaledVector(right, -moveSpeed);

      // Virtual joystick vector (mobile only)
      if (mobileMoveRef && (Math.abs(mobileMoveRef.current.x) > 0.05 || Math.abs(mobileMoveRef.current.y) > 0.05)) {
        move.addScaledVector(forward, mobileMoveRef.current.y * moveSpeed);
        move.addScaledVector(right, mobileMoveRef.current.x * moveSpeed);
      }

      const baseEyeY = Math.max(0.95, playerHeight - 0.12);
      if (move.lengthSq() > 0.000001) {
        let nextX = camera.position.x + move.x;
        let nextZ = camera.position.z + move.z;

        // Solid Wall Collision (player radius 0.28m) — smoothly slides along walls, never walks through walls!
        const playerRadius = 0.28;
        for (let pass = 0; pass < 2; pass++) {
          for (const seg of wallSegments) {
            const dx = seg.end.x - seg.start.x;
            const dz = seg.end.y - seg.start.y;
            const lenSq = dx * dx + dz * dz || 1;
            const t = ((nextX - seg.start.x) * dx + (nextZ - seg.start.y) * dz) / lenSq;
            if (t < -0.15 || t > 1.15) continue;

            const signedDist =
              (nextX - seg.start.x) * seg.normalX + (nextZ - seg.start.y) * seg.normalZ;
            if (signedDist < playerRadius) {
              const push = playerRadius - signedDist;
              nextX += seg.normalX * push;
              nextZ += seg.normalZ * push;
            }
          }
        }

        camera.position.x = nextX;
        camera.position.z = nextZ;
        bobPhaseRef.current += delta * (keys.has('shift') ? 11 : 7.8);
        const bobOffset = Math.sin(bobPhaseRef.current) * 0.015;
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, baseEyeY + bobOffset, Math.min(1, delta * 14));
      } else {
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, baseEyeY, Math.min(1, delta * 12));
      }
    }

    // Live mouse-cursor raycast for nearby interactive objects (~15Hz)
    raycastAccumRef.current += delta;
    if (raycastAccumRef.current >= 0.065) {
      raycastAccumRef.current = 0;

      let hitItemId: string | null = null;
      const canRay = isMobile || (pointerInCanvasRef.current && !rightDraggingLookRef.current);
      if (canRay) {
        raycasterRef.current.setFromCamera(
          isMobile ? new THREE.Vector2(0, 0) : pointerNdcRef.current,
          camera
        );
        raycasterRef.current.far = 5.6;

        const interactables: THREE.Object3D[] = [];
        scene.traverse((obj) => {
          if (obj.userData?.interactItemId) {
            if (posture && obj.userData.interactItemId === posture.itemId) return;
            interactables.push(obj);
          }
        });

        if (interactables.length > 0) {
          const hits = raycasterRef.current.intersectObjects(interactables, true);
          for (const hit of hits) {
            let curr: THREE.Object3D | null = hit.object;
            while (curr) {
              if (curr.userData?.interactItemId) {
                hitItemId = String(curr.userData.interactItemId);
                break;
              }
              curr = curr.parent;
            }
            if (hitItemId) break;
          }
        }
      }

      if (hitItemId !== lastTargetRef.current) {
        lastTargetRef.current = hitItemId;
        onTargetChange(hitItemId);
      }
    }
  });

  return null;
};
