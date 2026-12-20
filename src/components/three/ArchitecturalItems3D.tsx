import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import type { RoomItem } from '../../../shared/types';
import { ProceduralModel3D, buildClientFallbackBlueprint } from './ProceduralModel3D';
import { GlbModel3D } from './GlbModel3D';
import { applyTextureAdjustmentsToObject } from '../../lib/textureAdjust';
import { detectItemInteraction } from '../../lib/interactions';

interface ArchitecturalItem3DProps {
  item: RoomItem;
  selected: boolean;
  targeted?: boolean;
}

// Shared cached 2026 Fire TV OS homescreen texture
let cachedFireTvTex: THREE.Texture | null = null;
function useFireTvTexture(): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(cachedFireTvTex);
  useEffect(() => {
    if (cachedFireTvTex) {
      setTex(cachedFireTvTex);
      return;
    }
    let active = true;
    const loader = new THREE.TextureLoader();
    loader.load('/firetv-2026.jpg', (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = 4;
      cachedFireTvTex = loaded;
      if (active) setTex(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  return tex;
}

const DoorMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const frameT = 0.055;
  const frameColor = item.secondaryColor || '#262930';
  const leafColor = item.color || '#ded6cb';

  const isOpen = Boolean(item.interactiveState?.isOpen);

  if (item.subtype === 'sliding_door') {
    const paneW = (w - frameT * 2) / 2;
    const paneH = h - frameT * 2;
    const slideOffset = isOpen ? paneW * 0.72 : 0;
    return (
      <group>
        {/* Outer frame */}
        <mesh position={[0, h - frameT / 2, 0]} castShadow>
          <boxGeometry args={[w, frameT, d + 0.03]} />
          <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.5} />
        </mesh>
        <mesh position={[0, frameT / 2, 0]}>
          <boxGeometry args={[w, frameT, d + 0.03]} />
          <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.5} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (w / 2 - frameT / 2), h / 2, 0]} castShadow>
            <boxGeometry args={[frameT, h, d + 0.03]} />
            <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.5} />
          </mesh>
        ))}
        {/* Two sliding glass panels */}
        {[-1, 1].map((s, idx) => (
          <group
            key={s}
            position={[
              s * (paneW / 2 - 0.01) + (idx === 1 ? -slideOffset : 0),
              h / 2,
              idx === 0 ? 0.015 : -0.015,
            ]}
          >
            <mesh>
              <boxGeometry args={[paneW + 0.02, paneH, 0.018]} />
              <meshPhysicalMaterial
                color="#dbeafe"
                roughness={0.05}
                metalness={0.1}
                transmission={0.68}
                transparent
                opacity={0.52}
              />
            </mesh>
            {/* Vertical stile */}
            <mesh position={[s * (paneW / 2 - 0.02), 0, 0]}>
              <boxGeometry args={[0.04, paneH, 0.03]} />
              <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.5} />
            </mesh>
            {/* Handle bar */}
            <mesh position={[-s * (paneW / 2 - 0.06), -0.05, 0.025]}>
              <boxGeometry args={[0.016, 0.24, 0.025]} />
              <meshStandardMaterial color="#d4af6a" roughness={0.25} metalness={0.85} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  if (item.subtype === 'double_door') {
    const leafW = (w - frameT * 2 - 0.01) / 2;
    const leafH = h - frameT;
    return (
      <group>
        {/* Perimeter casing */}
        <mesh position={[0, h - frameT / 2, 0]} castShadow>
          <boxGeometry args={[w + 0.06, frameT, d + 0.04]} />
          <meshStandardMaterial color={frameColor} roughness={0.5} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (w / 2 - frameT / 2), h / 2, 0]} castShadow>
            <boxGeometry args={[frameT, h, d + 0.04]} />
            <meshStandardMaterial color={frameColor} roughness={0.5} />
          </mesh>
        ))}
        {/* Left & Right French leaves */}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * (leafW / 2 + 0.004), leafH / 2, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[leafW, leafH, 0.048]} />
              <meshStandardMaterial color={leafColor} roughness={0.65} />
            </mesh>
            {/* Glass insert */}
            <mesh position={[0, 0.14, 0]}>
              <boxGeometry args={[leafW * 0.68, leafH * 0.62, 0.054]} />
              <meshPhysicalMaterial
                color="#e0f2fe"
                roughness={0.08}
                transmission={0.55}
                transparent
                opacity={0.55}
              />
            </mesh>
            {/* Handles */}
            <mesh position={[-s * (leafW / 2 - 0.06), -0.04, 0.045]}>
              <boxGeometry args={[0.02, 0.12, 0.035]} />
              <meshStandardMaterial color="#c9a562" roughness={0.25} metalness={0.85} />
            </mesh>
            <mesh position={[-s * (leafW / 2 - 0.06), -0.04, -0.045]}>
              <boxGeometry args={[0.02, 0.12, 0.035]} />
              <meshStandardMaterial color="#c9a562" roughness={0.25} metalness={0.85} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  // Standard architectural interior door
  const leafW = w - frameT * 2;
  const leafH = h - frameT;
  return (
    <group>
      {/* Door jamb & trim */}
      <mesh position={[0, h - frameT / 2, 0]} castShadow>
        <boxGeometry args={[w + 0.06, frameT, d + 0.04]} />
        <meshStandardMaterial color={frameColor} roughness={0.55} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (w / 2 - frameT / 2), h / 2, 0]} castShadow>
          <boxGeometry args={[frameT, h, d + 0.04]} />
          <meshStandardMaterial color={frameColor} roughness={0.55} />
        </mesh>
      ))}
      {/* Door slab (swings open on hinge when toggled!) */}
      <group
        position={[-leafW / 2, 0, 0]}
        rotation={[0, isOpen ? 1.32 : 0, 0]}
      >
        <group position={[leafW / 2, 0, 0]}>
          <mesh position={[0, leafH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[leafW, leafH, 0.048]} />
            <meshStandardMaterial color={leafColor} roughness={0.62} />
          </mesh>
          {/* Recessed panel reliefs (front & back) */}
          {[-1, 1].map((side) => (
            <group key={side}>
              <mesh position={[0, leafH * 0.68, side * 0.028]}>
                <boxGeometry args={[leafW * 0.72, leafH * 0.36, 0.01]} />
                <meshStandardMaterial color={leafColor} roughness={0.52} />
              </mesh>
              <mesh position={[0, leafH * 0.26, side * 0.028]}>
                <boxGeometry args={[leafW * 0.72, leafH * 0.3, 0.01]} />
                <meshStandardMaterial color={leafColor} roughness={0.52} />
              </mesh>
              {/* Lever Handle */}
              <mesh position={[leafW / 2 - 0.08, 0.96, side * 0.05]}>
                <boxGeometry args={[0.11, 0.02, 0.02]} />
                <meshStandardMaterial color="#c9a562" roughness={0.22} metalness={0.88} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
};

const WindowMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const frameT = 0.05;
  const frameColor = item.color || '#252830';
  const showMullions = item.subtype === 'casement_window' || item.subtype === 'floor_window';

  return (
    <group>
      {/* Outer Frame */}
      <mesh position={[0, h - frameT / 2, 0]} castShadow>
        <boxGeometry args={[w, frameT, d + 0.04]} />
        <meshStandardMaterial color={frameColor} roughness={0.38} metalness={0.45} />
      </mesh>
      <mesh position={[0, frameT / 2, 0]} castShadow>
        <boxGeometry args={[w, frameT, d + 0.04]} />
        <meshStandardMaterial color={frameColor} roughness={0.38} metalness={0.45} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (w / 2 - frameT / 2), h / 2, 0]} castShadow>
          <boxGeometry args={[frameT, h, d + 0.04]} />
          <meshStandardMaterial color={frameColor} roughness={0.38} metalness={0.45} />
        </mesh>
      ))}
      {/* Interior Window Sill */}
      <mesh position={[0, 0.015, d / 2 + 0.035]} receiveShadow>
        <boxGeometry args={[w + 0.08, 0.035, 0.08]} />
        <meshStandardMaterial color="#ede9e1" roughness={0.45} />
      </mesh>
      {/* Sunlit Glass Pane */}
      <mesh position={[0, h / 2, 0]}>
        <boxGeometry args={[w - frameT * 1.8, h - frameT * 1.8, 0.022]} />
        <meshPhysicalMaterial
          color="#cfe8ff"
          emissive="#a8d5ff"
          emissiveIntensity={0.45}
          roughness={0.05}
          metalness={0.12}
          transparent
          opacity={0.62}
        />
      </mesh>
      {/* Mullions */}
      {showMullions && (
        <>
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[0.028, h - frameT * 2, 0.045]} />
            <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.45} />
          </mesh>
          {item.subtype === 'floor_window' && (
            <mesh position={[0, h * 0.55, 0]}>
              <boxGeometry args={[w - frameT * 2, 0.028, 0.045]} />
              <meshStandardMaterial color={frameColor} roughness={0.4} metalness={0.45} />
            </mesh>
          )}
        </>
      )}
    </group>
  );
};

const TvMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const isStand = item.subtype === 'stand_tv';
  const standH = isStand ? 0.12 : 0;
  const screenH = Math.max(0.3, h - standH);
  const isOn = Boolean(item.interactiveState?.isOn);
  const fireTvTex = useFireTvTexture();
  const bezelDepth = Math.min(0.045, d);

  return (
    <group>
      {/* TV Chassis & Slim Bezel */}
      <RoundedBox
        args={[w, screenH, bezelDepth]}
        radius={0.008}
        smoothness={2}
        position={[0, standH + screenH / 2, 0]}
        castShadow
      >
        <meshStandardMaterial color={item.color || '#14161b'} roughness={0.32} metalness={0.65} />
      </RoundedBox>
      {/* Glossy OLED Screen — glows with 2026 Fire TV OS Homescreen when ON */}
      <mesh position={[0, standH + screenH / 2, bezelDepth / 2 + 0.002]}>
        <planeGeometry args={[w - 0.028, screenH - 0.028]} />
        {isOn && fireTvTex ? (
          <meshStandardMaterial
            map={fireTvTex}
            emissive="#ffffff"
            emissiveMap={fireTvTex}
            emissiveIntensity={1.08}
            roughness={0.14}
            metalness={0.05}
          />
        ) : isOn ? (
          <meshStandardMaterial
            color="#1c2a48"
            emissive="#4a7be8"
            emissiveIntensity={0.85}
            roughness={0.15}
          />
        ) : (
          <meshPhysicalMaterial
            color="#07090f"
            emissive="#090d16"
            emissiveIntensity={0.08}
            roughness={0.06}
            metalness={0.38}
            clearcoat={1}
          />
        )}
      </mesh>
      {/* Soft localized ambient screen glow onto the room when TV is powered ON */}
      {isOn && (
        <pointLight
          position={[0, standH + screenH / 2, bezelDepth / 2 + 0.35]}
          intensity={1.4}
          distance={5.5}
          decay={2}
          color="#9ec5ff"
        />
      )}
      {/* Standby/Power LED indicator */}
      <mesh position={[0, standH + 0.008, bezelDepth / 2 + 0.003]}>
        <sphereGeometry args={[0.005, 8, 8]} />
        <meshBasicMaterial color={isOn ? '#38bdf8' : '#ef4444'} />
      </mesh>
      {/* Wall Bracket or Minimalist Feet */}
      {isStand ? (
        <>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * (w * 0.34), standH / 2, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.028, standH, 0.03]} />
                <meshStandardMaterial color="#23262e" roughness={0.3} metalness={0.8} />
              </mesh>
              <mesh position={[0, -standH / 2 + 0.01, 0.02]} castShadow>
                <boxGeometry args={[0.032, 0.018, 0.24]} />
                <meshStandardMaterial color="#23262e" roughness={0.3} metalness={0.8} />
              </mesh>
            </group>
          ))}
        </>
      ) : (
        <mesh position={[0, screenH / 2, -0.026]}>
          <boxGeometry args={[w * 0.42, screenH * 0.36, 0.028]} />
          <meshStandardMaterial color="#1f2228" roughness={0.5} metalness={0.7} />
        </mesh>
      )}
    </group>
  );
};

const EssentialMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;

  if (item.subtype === 'rug') {
    return (
      <group>
        <RoundedBox
          args={[w, Math.max(0.014, h), d]}
          radius={0.005}
          position={[0, Math.max(0.014, h) / 2, 0]}
          receiveShadow
        >
          <meshStandardMaterial color={item.color} roughness={0.96} />
        </RoundedBox>
        <mesh position={[0, Math.max(0.014, h) + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[w - 0.16, d - 0.16]} />
          <meshStandardMaterial color={item.secondaryColor || item.color} roughness={0.98} transparent opacity={0.35} />
        </mesh>
      </group>
    );
  }

  if (item.subtype === 'ceiling_light') {
    const r = Math.min(w, d) / 2;
    const isLightOn = item.interactiveState?.isOn ?? true;
    return (
      <group>
        <mesh position={[0, -h / 2, 0]}>
          <cylinderGeometry args={[r, r, h, 32]} />
          <meshStandardMaterial color={item.color || '#22252c'} roughness={0.4} metalness={0.6} />
        </mesh>
        <mesh position={[0, -h - 0.004, 0]}>
          <cylinderGeometry args={[r * 0.88, r * 0.88, 0.012, 32]} />
          <meshStandardMaterial
            color={isLightOn ? '#fff8e8' : '#d6d3ce'}
            emissive={isLightOn ? '#ffefc7' : '#000000'}
            emissiveIntensity={isLightOn ? 1.6 : 0}
          />
        </mesh>
        {isLightOn && (
          <pointLight position={[0, -h - 0.15, 0]} intensity={1.15} distance={7.5} color="#fff4dc" />
        )}
      </group>
    );
  }

  if (item.subtype === 'mirror') {
    return (
      <group>
        <RoundedBox args={[w, h, 0.036]} radius={0.01} position={[0, h / 2, 0]} castShadow>
          <meshStandardMaterial color={item.color || '#b89456'} roughness={0.28} metalness={0.82} />
        </RoundedBox>
        <mesh position={[0, h / 2, 0.02]}>
          <planeGeometry args={[w - 0.06, h - 0.06]} />
          <meshPhysicalMaterial color="#dce6f2" roughness={0.02} metalness={0.96} clearcoat={1} />
        </mesh>
      </group>
    );
  }

  if (item.subtype === 'wall_art') {
    return (
      <group>
        <mesh position={[0, h / 2, 0]} castShadow>
          <boxGeometry args={[w, h, 0.032]} />
          <meshStandardMaterial color={item.secondaryColor || '#302925'} roughness={0.48} />
        </mesh>
        <mesh position={[0, h / 2, 0.017]}>
          <planeGeometry args={[w - 0.06, h - 0.06]} />
          <meshStandardMaterial color="#f5f0e8" roughness={0.88} />
        </mesh>
        {/* Minimalist gallery color block */}
        <mesh position={[0, h / 2, 0.019]}>
          <planeGeometry args={[w * 0.58, h * 0.62]} />
          <meshStandardMaterial color={item.color || '#a45d41'} roughness={0.85} />
        </mesh>
      </group>
    );
  }

  if (item.subtype === 'partition_wall') {
    return (
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={item.color || '#e5e0d8'} roughness={0.88} />
      </mesh>
    );
  }

  return (
    <RoundedBox args={[w, h, d]} radius={0.02} position={[0, h / 2, 0]} castShadow receiveShadow>
      <meshStandardMaterial color={item.color} roughness={0.7} />
    </RoundedBox>
  );
};

export const ArchitecturalItem3D: React.FC<ArchitecturalItem3DProps> = ({
  item,
  selected,
  targeted = false,
}) => {
  const procGroupRef = useRef<THREE.Group>(null);
  const fireTvTex = useFireTvTexture();
  const interaction = useMemo(() => detectItemInteraction(item), [item]);
  const isProductTvOn =
    item.kind === 'product' && interaction?.kind === 'tv' && Boolean(item.interactiveState?.isOn);
  const isProductLightOn =
    item.kind === 'product' && interaction?.kind === 'light' && Boolean(item.interactiveState?.isOn);

  const fallbackBlueprint = useMemo(() => {
    if (item.kind !== 'product' || item.blueprint) return null;
    return buildClientFallbackBlueprint(
      item.subtype || item.productMeta?.category || 'furniture',
      item.dimensions,
      item.color,
      item.secondaryColor
    );
  }, [item.kind, item.blueprint, item.subtype, item.productMeta?.category, item.dimensions, item.color, item.secondaryColor]);

  useEffect(() => {
    if (!procGroupRef.current) return;
    applyTextureAdjustmentsToObject(procGroupRef.current, item.textureAdjustments);
  }, [
    item.textureAdjustments?.brightness,
    item.textureAdjustments?.contrast,
    item.textureAdjustments?.saturation,
    item.textureAdjustments?.hue,
    item.textureAdjustments?.warmth,
    item.textureAdjustments?.roughness,
    item.textureAdjustments?.metalness,
    item.textureAdjustments?.emissiveBoost,
    item.color,
    item.secondaryColor,
    item.blueprint,
    fallbackBlueprint,
  ]);

  const { width: w, height: h, depth: d } = item.dimensions;
  const isCeiling = item.mountType === 'ceiling';

  return (
    <group>
      {item.kind === 'door' && <DoorMesh item={item} />}
      {item.kind === 'window' && <WindowMesh item={item} />}
      {item.kind === 'tv' && <TvMesh item={item} />}
      {item.kind === 'essential' && <EssentialMesh item={item} />}
      {item.kind === 'product' && item.modelUrl ? (
        <GlbModel3D
          url={item.modelUrl}
          targetDimensions={item.dimensions}
          textureAdjustments={item.textureAdjustments}
        />
      ) : (
        item.kind === 'product' &&
        (item.blueprint || fallbackBlueprint) && (
          <group ref={procGroupRef}>
            <ProceduralModel3D
              blueprint={(item.blueprint || fallbackBlueprint)!}
              targetDimensions={item.dimensions}
            />
          </group>
        )
      )}

      {/* Fire TV 2026 glowing overlay when a custom .GLB TV is powered ON */}
      {isProductTvOn && (
        <group>
          <mesh position={[0, h * 0.56, d / 2 + 0.008]}>
            <planeGeometry args={[w * 0.92, h * 0.78]} />
            {fireTvTex ? (
              <meshStandardMaterial
                map={fireTvTex}
                emissive="#ffffff"
                emissiveMap={fireTvTex}
                emissiveIntensity={1.08}
                roughness={0.14}
              />
            ) : (
              <meshStandardMaterial color="#1d4ed8" emissive="#60a5fa" emissiveIntensity={1} />
            )}
          </mesh>
          <pointLight
            position={[0, h * 0.56, d / 2 + 0.4]}
            intensity={1.4}
            distance={5.5}
            decay={2}
            color="#9ec5ff"
          />
        </group>
      )}

      {/* Soft lamp glow when a custom .GLB lamp is switched ON */}
      {isProductLightOn && (
        <pointLight
          position={[0, h * 0.78, 0]}
          intensity={1.35}
          distance={6}
          decay={2}
          color="#ffe9c2"
        />
      )}

      {/* Selection Wireframe Highlight */}
      {selected && (
        <mesh position={[0, isCeiling ? -h / 2 : h / 2, 0]}>
          <boxGeometry args={[w + 0.04, h + 0.04, d + 0.04]} />
          <meshBasicMaterial color="#6366f1" wireframe transparent opacity={0.85} />
        </mesh>
      )}

      {/* Subtle First-Person / Interaction Target Highlight */}
      {targeted && !selected && (
        <mesh position={[0, isCeiling ? -h / 2 : h / 2, 0]}>
          <boxGeometry args={[w + 0.05, h + 0.05, d + 0.05]} />
          <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.45} />
        </mesh>
      )}
    </group>
  );
};
