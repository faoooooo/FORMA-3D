import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelTextureAdjustments } from '../../../shared/types';
import { resolveModelLoadUrl } from '../../lib/modelStore';
import { applyTextureAdjustmentsToObject } from '../../lib/textureAdjust';
import { measureSeatHeightFromObject3D } from '../../lib/interactions';

interface GlbModel3DProps {
  url: string;
  targetDimensions: { width: number; depth: number; height: number };
  textureAdjustments?: ModelTextureAdjustments;
  measureSeat?: boolean;
  onSeatHeightDetected?: (seatHeightM: number) => void;
}

export const GlbModel3D: React.FC<GlbModel3DProps> = ({
  url,
  targetDimensions,
  textureAdjustments,
  measureSeat = false,
  onSeatHeightDetected,
}) => {
  const [normalizedScene, setNormalizedScene] = useState<THREE.Group | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    const loader = new GLTFLoader();

    (async () => {
      let loadableUrl = url;
      try {
        loadableUrl = await resolveModelLoadUrl(url);
      } catch (err) {
        console.error('Failed to resolve GLB URL:', url, err);
        if (active) setFailed(true);
        return;
      }
      if (!active) return;

      loader.load(
        loadableUrl,
        (gltf) => {
          if (!active) return;
          const root = gltf.scene.clone(true);

          // Clone materials per-instance so texture/color adjustments never leak between clones
          root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              if (Array.isArray(mesh.material)) {
                mesh.material = mesh.material.map((m) => m.clone());
              } else if (mesh.material) {
                mesh.material = mesh.material.clone();
              }
            }
          });

          // Measure raw bounding box
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const rawW = Math.max(0.001, size.x);
          const rawH = Math.max(0.001, size.y);
          const rawD = Math.max(0.001, size.z);

          // Scale accurately to the real-world product dimensions while preserving natural proportions
          const sx = targetDimensions.width / rawW;
          const sy = targetDimensions.height / rawH;
          const sz = targetDimensions.depth / rawD;

          // Wrap in a normalized parent group so center-bottom sits cleanly at (0, 0, 0)
          const wrapper = new THREE.Group();
          root.position.set(-center.x, -box.min.y, -center.z);
          wrapper.add(root);
          wrapper.scale.set(sx, sy, sz);

          applyTextureAdjustmentsToObject(wrapper, textureAdjustments);
          if (measureSeat && onSeatHeightDetected) {
            const detected = measureSeatHeightFromObject3D(wrapper, targetDimensions);
            if (detected !== null) onSeatHeightDetected(detected);
          }
          setNormalizedScene(wrapper);
        },
        undefined,
        (err) => {
          console.error('Failed to load GLB model:', url, err);
          if (active) setFailed(true);
        }
      );
    })();

    return () => {
      active = false;
    };
  }, [url, targetDimensions.width, targetDimensions.depth, targetDimensions.height]);

  // Live non-destructive texture & lighting adjustments
  useEffect(() => {
    if (!normalizedScene) return;
    applyTextureAdjustmentsToObject(normalizedScene, textureAdjustments);
  }, [
    normalizedScene,
    textureAdjustments?.brightness,
    textureAdjustments?.contrast,
    textureAdjustments?.saturation,
    textureAdjustments?.hue,
    textureAdjustments?.warmth,
    textureAdjustments?.roughness,
    textureAdjustments?.metalness,
    textureAdjustments?.emissiveBoost,
  ]);

  if (failed) {
    return (
      <mesh position={[0, targetDimensions.height / 2, 0]} castShadow receiveShadow>
        <boxGeometry
          args={[targetDimensions.width, targetDimensions.height, targetDimensions.depth]}
        />
        <meshStandardMaterial color="#94a3b8" roughness={0.7} wireframe />
      </mesh>
    );
  }

  if (!normalizedScene) {
    return (
      <mesh position={[0, targetDimensions.height / 2, 0]}>
        <boxGeometry
          args={[targetDimensions.width, targetDimensions.height, targetDimensions.depth]}
        />
        <meshStandardMaterial color="#6366f1" wireframe transparent opacity={0.35} />
      </mesh>
    );
  }

  return <primitive object={normalizedScene} />;
};
