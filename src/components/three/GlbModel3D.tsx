import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelTextureAdjustments } from '../../../shared/types';
import { resolveModelLoadUrl } from '../../lib/modelStore';
import { applyTextureAdjustmentsToObject } from '../../lib/textureAdjust';
import { measureSeatHeightFromObject3D } from '../../lib/interactions';
import { autoTrimBottomAndMeasure } from '../../lib/glbAutoTrim';

interface GlbModel3DProps {
  url: string;
  targetDimensions: { width: number; depth: number; height: number };
  textureAdjustments?: ModelTextureAdjustments;
  autoTrimBottom?: boolean; // cuts bottom 3% & tight-fits mesh triangles to exact size box
  measureSeat?: boolean;
  onSeatHeightDetected?: (seatHeightM: number) => void;
}

export const GlbModel3D: React.FC<GlbModel3DProps> = ({
  url,
  targetDimensions,
  textureAdjustments,
  autoTrimBottom = true,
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

          // Clone geometry + materials per-instance so bottom-3% trim & color adjustments stay isolated
          root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              if (mesh.geometry) {
                mesh.geometry = mesh.geometry.clone();
              }
              if (Array.isArray(mesh.material)) {
                mesh.material = mesh.material.map((m) => m.clone());
              } else if (mesh.material) {
                mesh.material = mesh.material.clone();
              }
            }
          });

          // Cut bottom 3% (making it 0%), detect tight mesh triangle bounds, & stretch tightly to fit size box!
          const { tightBox, tightSize, tightCenter } = autoTrimBottomAndMeasure(
            root,
            autoTrimBottom ? 0.03 : 0
          );

          const rawW = Math.max(0.001, tightSize.x);
          const rawH = Math.max(0.001, tightSize.y);
          const rawD = Math.max(0.001, tightSize.z);

          // Stretch mesh tightly to fit the real-world target size box
          const sx = targetDimensions.width / rawW;
          const sy = targetDimensions.height / rawH;
          const sz = targetDimensions.depth / rawD;

          // Wrap in a normalized parent group so center-bottom sits cleanly at (0, 0, 0)
          const wrapper = new THREE.Group();
          root.position.set(-tightCenter.x, -tightBox.min.y, -tightCenter.z);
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
  }, [url, autoTrimBottom, targetDimensions.width, targetDimensions.depth, targetDimensions.height]);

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
