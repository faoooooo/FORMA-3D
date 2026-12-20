import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { RoomItem } from '../../../shared/types';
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
  posture: ActivePosture | null;
  items: RoomItem[];
  onStandUp: () => void;
  onTargetChange: (itemId: string | null) => void;
  onPointerLockChange: (locked: boolean) => void;
}

export const FirstPersonController: React.FC<FirstPersonControllerProps> = ({
  active,
  fov,
  exposure,
  playerHeight,
  posture,
  items,
  onStandUp,
  onTargetChange,
  onPointerLockChange,
}) => {
  const { camera, gl, scene } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const draggingLookRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const bobPhaseRef = useRef(0);
  const lastTargetRef = useRef<string | null>(null);
  const raycastAccumRef = useRef(0);
  const raycasterRef = useRef(new THREE.Raycaster());
  const standPosRef = useRef<THREE.Vector3 | null>(null);
  const prevPostureIdRef = useRef<string | null>(null);

  // Live Camera FOV & ToneMapping Exposure sync (works in ALL camera modes!)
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
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock?.();
      }
      if (lastTargetRef.current !== null) {
        lastTargetRef.current = null;
        onTargetChange(null);
      }
      return;
    }

    camera.rotation.order = 'YXZ';
    const eyeY = Math.max(0.95, playerHeight - 0.12);
    // Start near center-south looking slightly inward so room & furniture are framed immediately
    camera.position.set(0, eyeY, 1.35);
    yawRef.current = 0;
    pitchRef.current = -0.04;
    camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ');
  }, [active, gl.domElement]);

  // Snap yaw/pitch cleanly when entering a sit or lie posture
  useEffect(() => {
    const nextId = posture ? `${posture.kind}:${posture.itemId}` : null;
    if (nextId === prevPostureIdRef.current) return;

    if (posture) {
      // Save standing spot before sitting/lying down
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
      // Gently step back to standing height near the saved position
      camera.position.set(
        standPosRef.current.x,
        Math.max(0.95, playerHeight - 0.12),
        standPosRef.current.z
      );
      pitchRef.current = -0.02;
    }

    prevPostureIdRef.current = nextId;
  }, [posture, items, playerHeight, camera]);

  // Pointer lock + drag-look + keyboard listeners in FPV mode
  useEffect(() => {
    if (!active) return;

    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' '].includes(k)) {
        keysRef.current.add(k);
        // Pressing WASD or Space while sitting/lying stands you right back up!
        if (posture && ['w', 'a', 's', 'd', ' '].includes(k)) {
          onStandUp();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      keysRef.current.clear();
      draggingLookRef.current = false;
    };

    const onPointerLock = () => {
      onPointerLockChange(document.pointerLockElement === dom);
    };

    const onMouseMove = (e: MouseEvent) => {
      const sensitivity = 0.0022;
      if (document.pointerLockElement === dom) {
        yawRef.current -= e.movementX * sensitivity;
        pitchRef.current = Math.max(
          -Math.PI / 2 + 0.08,
          Math.min(Math.PI / 2 - 0.08, pitchRef.current - e.movementY * sensitivity)
        );
      } else if (draggingLookRef.current) {
        const dx = e.clientX - lastPointerRef.current.x;
        const dy = e.clientY - lastPointerRef.current.y;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        yawRef.current -= dx * 0.0036;
        pitchRef.current = Math.max(
          -Math.PI / 2 + 0.08,
          Math.min(Math.PI / 2 - 0.08, pitchRef.current - dy * 0.0036)
        );
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        draggingLookRef.current = true;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const onMouseUp = () => {
      draggingLookRef.current = false;
    };

    const onDoubleClick = () => {
      // Double-click canvas locks pointer for seamless FPS mouse-look (single click/drag never traps user!)
      if (document.pointerLockElement !== dom) {
        dom.requestPointerLock?.();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onPointerLock);
    window.addEventListener('mousemove', onMouseMove);
    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    dom.addEventListener('dblclick', onDoubleClick);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLock);
      window.removeEventListener('mousemove', onMouseMove);
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      dom.removeEventListener('dblclick', onDoubleClick);
      keysRef.current.clear();
    };
  }, [active, gl.domElement, posture, onStandUp, onPointerLockChange]);

  useFrame((_state, rawDelta) => {
    if (!active) return;
    const delta = Math.min(rawDelta, 0.08);

    // Apply smooth FPS look orientation
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yawRef.current;
    camera.rotation.x = pitchRef.current;
    camera.rotation.z = 0;

    if (posture) {
      // Smoothly seat / recline camera onto the furniture piece
      const item = items.find((i) => i.id === posture.itemId);
      if (item) {
        const pose = computeInteractionPose(item, posture.kind, playerHeight);
        camera.position.lerp(pose.position, Math.min(1, delta * 9));
      }
    } else {
      // Free First-Person Walking
      const keys = keysRef.current;
      const moveSpeed = (keys.has('shift') ? 3.8 : 2.25) * delta;
      const forward = new THREE.Vector3(-Math.sin(yawRef.current), 0, -Math.cos(yawRef.current));
      const right = new THREE.Vector3(Math.cos(yawRef.current), 0, -Math.sin(yawRef.current));

      const move = new THREE.Vector3();
      if (keys.has('w') || keys.has('arrowup')) move.addScaledVector(forward, moveSpeed);
      if (keys.has('s') || keys.has('arrowdown')) move.addScaledVector(forward, -moveSpeed);
      if (keys.has('d') || keys.has('arrowright')) move.addScaledVector(right, moveSpeed);
      if (keys.has('a') || keys.has('arrowleft')) move.addScaledVector(right, -moveSpeed);

      const baseEyeY = Math.max(0.95, playerHeight - 0.12);
      if (move.lengthSq() > 0.000001) {
        camera.position.add(move);
        bobPhaseRef.current += delta * (keys.has('shift') ? 11 : 7.8);
        const bobOffset = Math.sin(bobPhaseRef.current) * 0.015;
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, baseEyeY + bobOffset, Math.min(1, delta * 14));
      } else {
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, baseEyeY, Math.min(1, delta * 12));
      }
    }

    // Center-screen crosshair raycast to detect nearby interactive furniture (~12Hz)
    raycastAccumRef.current += delta;
    if (raycastAccumRef.current >= 0.08) {
      raycastAccumRef.current = 0;
      raycasterRef.current.setFromCamera(new THREE.Vector2(0, 0), camera);
      raycasterRef.current.far = 5.2;

      const interactables: THREE.Object3D[] = [];
      scene.traverse((obj) => {
        if (obj.userData?.interactItemId) {
          interactables.push(obj);
        }
      });

      let hitItemId: string | null = null;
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

      if (hitItemId !== lastTargetRef.current) {
        lastTargetRef.current = hitItemId;
        onTargetChange(hitItemId);
      }
    }
  });

  return null;
};
