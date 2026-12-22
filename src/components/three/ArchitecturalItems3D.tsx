import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import type { RoomItem } from '../../../shared/types';
import { ProceduralModel3D, buildClientFallbackBlueprint } from './ProceduralModel3D';
import { GlbModel3D } from './GlbModel3D';
import { applyTextureAdjustmentsToObject } from '../../lib/textureAdjust';
import {
  detectItemInteraction,
  isSeatItem,
  measureSeatHeightFromObject3D,
} from '../../lib/interactions';
import { getPartColor } from '../../lib/itemParts';
import {
  applyCutawayDotMatrix,
  applyFadeAlphaToObject,
  createFadingShadowDepthMaterial,
} from '../../lib/cutawayEffects';
import { CatalogEssentialMesh } from './CatalogEssentials3D';

interface ArchitecturalItem3DProps {
  item: RoomItem;
  selected: boolean;
  targeted?: boolean;
  ghost?: boolean;
  cutawayState?: 'normal' | 'dot_matrix' | 'hidden';
  anchoredWallIndex?: number | null;
  wallFadeMapRef?: React.MutableRefObject<Record<number, number>>;
  sharedDepthOverride?: number;
  onSeatHeightDetected?: (seatHeightM: number) => void;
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

// Hoisted top-level Door Subcomponents (prevents Three.js remounting/flicker when editing part colors!)
const DoorCasingAndJamb: React.FC<{
  w: number;
  h: number;
  jambT: number;
  casingW: number;
  casingDepth: number;
  wallSpan: number;
  trimColor: string;
  hardwareColor: string;
}> = ({ w, h, jambT, casingW, casingDepth, wallSpan, trimColor, hardwareColor }) => (
  <group>
    {/* Inner jamb head & side jambs lining the wall cutout cleanly */}
    <mesh position={[0, h - jambT / 2, 0]} castShadow receiveShadow>
      <boxGeometry args={[w, jambT, wallSpan + 0.014]} />
      <meshStandardMaterial color={trimColor} roughness={0.48} metalness={0.04} />
    </mesh>
    {[-1, 1].map((s) => (
      <mesh key={`jamb-${s}`} position={[s * (w / 2 - jambT / 2), h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[jambT, h, wallSpan + 0.014]} />
        <meshStandardMaterial color={trimColor} roughness={0.48} metalness={0.04} />
      </mesh>
    ))}
    {/* Stepped mitered casing trim on BOTH interior (+Z) and exterior (-Z) faces */}
    {[-1, 1].map((face) => {
      const zFace = face * (wallSpan / 2 + casingDepth / 2 + 0.004);
      const zBead = face * (wallSpan / 2 + casingDepth + 0.008);
      return (
        <group key={`casing-${face}`}>
          <RoundedBox
            args={[w + casingW * 2, casingW, casingDepth]}
            radius={0.005}
            smoothness={2}
            position={[0, h + casingW / 2 - jambT * 0.65, zFace]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={trimColor} roughness={0.44} metalness={0.04} />
          </RoundedBox>
          <mesh position={[0, h + casingW - jambT * 0.55, zBead]} castShadow>
            <boxGeometry args={[w + casingW * 2 + 0.03, 0.018, 0.014]} />
            <meshStandardMaterial color={trimColor} roughness={0.4} />
          </mesh>
          {[-1, 1].map((s) => (
            <RoundedBox
              key={`side-${s}`}
              args={[casingW, h + casingW * 0.15, casingDepth]}
              radius={0.005}
              smoothness={2}
              position={[s * (w / 2 + casingW / 2 - jambT * 0.65), h / 2, zFace]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color={trimColor} roughness={0.44} metalness={0.04} />
            </RoundedBox>
          ))}
        </group>
      );
    })}
    {/* Doorway floor stays open so the room's real floor texture & shared threshold flow seamlessly through! */}
  </group>
);

const DoorLeverSet: React.FC<{
  x: number;
  y: number;
  leafT: number;
  hardwareColor: string;
  flipX?: number;
}> = ({ x, y, leafT, hardwareColor, flipX = 1 }) => (
  <group position={[x, y, 0]}>
    {[-1, 1].map((side) => (
      <group key={`hdl-${side}`} position={[0, 0, side * (leafT / 2)]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, side * 0.006]} castShadow>
          <cylinderGeometry args={[0.028, 0.03, 0.012, 20]} />
          <meshStandardMaterial color={hardwareColor} roughness={0.22} metalness={0.88} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, side * 0.028]} castShadow>
          <cylinderGeometry args={[0.009, 0.009, 0.042, 14]} />
          <meshStandardMaterial color={hardwareColor} roughness={0.2} metalness={0.9} />
        </mesh>
        <RoundedBox
          args={[0.115, 0.018, 0.014]}
          radius={0.005}
          smoothness={2}
          position={[-flipX * 0.046, 0, side * 0.048]}
          castShadow
        >
          <meshStandardMaterial color={hardwareColor} roughness={0.2} metalness={0.9} />
        </RoundedBox>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.105, side * 0.008]} castShadow>
          <cylinderGeometry args={[0.02, 0.022, 0.016, 18]} />
          <meshStandardMaterial color={hardwareColor} roughness={0.24} metalness={0.86} />
        </mesh>
      </group>
    ))}
  </group>
);

// =========================================================================
// HIGH-DETAIL ARCHITECTURAL DOORS (with per-part trim, leaf panel, hardware & glass!)
// =========================================================================
const DoorMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const jambT = 0.042;
  const casingW = 0.082;
  const casingDepth = 0.022;
  const wallSpan = Math.max(0.15, d);

  const panelColor = getPartColor(item, 'panel', item.color || '#ded6cb');
  const trimColor = getPartColor(
    item,
    'trim',
    item.subtype === 'sliding_door' ? item.secondaryColor || '#23262e' : item.secondaryColor || '#f2efe9'
  );
  const hardwareColor = getPartColor(item, 'hardware', '#c9a55b');
  const glassColor = getPartColor(item, 'glass', '#d8eeff');
  const isOpen = Boolean(item.interactiveState?.isOpen);
  const slideGroupRef = useRef<THREE.Group>(null);
  const frenchLeftRef = useRef<THREE.Group>(null);
  const frenchRightRef = useRef<THREE.Group>(null);
  const stdHingeRef = useRef<THREE.Group>(null);
  const animRef = useRef(isOpen ? 1 : 0);

  // Smooth butter-soft hinge swing / horizontal slide animation whenever a door opens or closes!
  useFrame((_state, delta) => {
    const target = isOpen ? 1 : 0;
    const prev = animRef.current;
    if (Math.abs(target - prev) > 0.002) {
      const t = 1 - Math.exp(-9.5 * Math.min(delta, 0.05));
      animRef.current = prev + (target - prev) * t;
    } else if (prev !== target) {
      animRef.current = target;
    }
    const p = animRef.current;
    if (item.subtype === 'sliding_door' && slideGroupRef.current) {
      const paneW = (w - jambT * 2) / 2;
      slideGroupRef.current.position.x = paneW / 2 - 0.012 - paneW * 0.72 * p;
    } else if (item.subtype === 'double_door') {
      if (frenchLeftRef.current) frenchLeftRef.current.rotation.y = 1.25 * p;
      if (frenchRightRef.current) frenchRightRef.current.rotation.y = -1.25 * p;
    } else if (stdHingeRef.current) {
      stdHingeRef.current.rotation.y = 1.32 * p;
    }
  });

  // 1. SLIDING PATIO GLASS DOOR (Architectural aluminum framing + clear glass + recessed pull bar)
  if (item.subtype === 'sliding_door') {
    const paneW = (w - jambT * 2) / 2;
    const paneH = h - jambT * 1.5;
    const stileW = 0.068;
    const railH = 0.078;

    return (
      <group>
        {/* Sleek aluminum perimeter frame & dual track */}
        <mesh position={[0, h - jambT / 2, 0]} castShadow>
          <boxGeometry args={[w + 0.04, jambT * 1.2, wallSpan + 0.03]} />
          <meshStandardMaterial color={trimColor} roughness={0.34} metalness={0.58} />
        </mesh>
        <mesh position={[0, 0.018, 0]} receiveShadow>
          <boxGeometry args={[w + 0.04, 0.036, wallSpan + 0.04]} />
          <meshStandardMaterial color={trimColor} roughness={0.38} metalness={0.62} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={`sf-${s}`} position={[s * (w / 2 - jambT / 2), h / 2, 0]} castShadow>
            <boxGeometry args={[jambT * 1.15, h, wallSpan + 0.03]} />
            <meshStandardMaterial color={trimColor} roughness={0.34} metalness={0.58} />
          </mesh>
        ))}

        {/* Dual Sliding Glass Panels with true perimeter stiles & clear view outside */}
        {[-1, 1].map((s, idx) => (
          <group
            key={`sp-${s}`}
            ref={idx === 1 ? slideGroupRef : undefined}
            position={[
              s * (paneW / 2 - 0.012),
              0.03 + paneH / 2,
              idx === 0 ? -0.022 : 0.022,
            ]}
          >
            {/* Top & bottom rails */}
            <mesh position={[0, paneH / 2 - railH / 2, 0]} castShadow>
              <boxGeometry args={[paneW + 0.02, railH, 0.036]} />
              <meshStandardMaterial color={panelColor} roughness={0.35} metalness={0.55} />
            </mesh>
            <mesh position={[0, -paneH / 2 + railH / 2, 0]} castShadow>
              <boxGeometry args={[paneW + 0.02, railH, 0.036]} />
              <meshStandardMaterial color={panelColor} roughness={0.35} metalness={0.55} />
            </mesh>
            {/* Left & right vertical stiles */}
            {[-1, 1].map((st) => (
              <mesh key={`st-${st}`} position={[st * (paneW / 2 - stileW / 2 + 0.01), 0, 0]} castShadow>
                <boxGeometry args={[stileW, paneH - railH * 2, 0.036]} />
                <meshStandardMaterial color={panelColor} roughness={0.35} metalness={0.55} />
              </mesh>
            ))}
            {/* Crystal-clear architectural glazing */}
            <mesh>
              <boxGeometry args={[paneW - stileW * 1.6, paneH - railH * 1.8, 0.01]} />
              <meshPhysicalMaterial
                color={glassColor}
                roughness={0.04}
                metalness={0.12}
                transparent
                opacity={0.22}
                clearcoat={1}
              />
            </mesh>
            {/* Sculpted vertical pull handle */}
            {[-1, 1].map((side) => (
              <RoundedBox
                key={`ph-${side}`}
                args={[0.018, 0.28, 0.026]}
                radius={0.005}
                position={[-s * (paneW / 2 - stileW * 0.55), -0.06, side * 0.032]}
                castShadow
              >
                <meshStandardMaterial color={hardwareColor} roughness={0.22} metalness={0.88} />
              </RoundedBox>
            ))}
          </group>
        ))}
      </group>
    );
  }

  // 2. FRENCH DOUBLE DOOR (Multi-lite muntin grid + raised lower kick panel + dual brass levers!)
  if (item.subtype === 'double_door') {
    const leafW = (w - jambT * 2 - 0.012) / 2;
    const leafH = h - jambT - 0.012;
    const leafT = 0.048;
    const stileW = 0.088;
    const bottomRailH = 0.34;
    const topRailH = 0.11;
    const glassW = Math.max(0.18, leafW - stileW * 2);
    const glassH = Math.max(0.4, leafH - bottomRailH - topRailH);
    const glassCenterY = bottomRailH + glassH / 2;

    return (
      <group>
        <DoorCasingAndJamb
          w={w}
          h={h}
          jambT={jambT}
          casingW={casingW}
          casingDepth={casingDepth}
          wallSpan={wallSpan}
          trimColor={trimColor}
          hardwareColor={hardwareColor}
        />
        {[-1, 1].map((s) => (
          <group
            key={`fr-${s}`}
            ref={s === -1 ? frenchLeftRef : frenchRightRef}
            position={[s * (w / 2 - jambT), 0.012, 0]}
          >
            <group position={[-s * (leafW / 2), 0, 0]}>
              {/* Left & Right vertical stiles */}
              {[-1, 1].map((st) => (
                <mesh
                  key={`fst-${st}`}
                  position={[st * (leafW / 2 - stileW / 2), leafH / 2, 0]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[stileW, leafH, leafT]} />
                  <meshStandardMaterial color={panelColor} roughness={0.56} />
                </mesh>
              ))}
              {/* Top rail */}
              <mesh position={[0, leafH - topRailH / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[glassW + 0.004, topRailH, leafT]} />
                <meshStandardMaterial color={panelColor} roughness={0.56} />
              </mesh>
              {/* Solid lower kick rail with raised recessed panel */}
              <mesh position={[0, bottomRailH / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[glassW + 0.004, bottomRailH, leafT]} />
                <meshStandardMaterial color={panelColor} roughness={0.56} />
              </mesh>
              {[-1, 1].map((face) => (
                <RoundedBox
                  key={`kp-${face}`}
                  args={[glassW * 0.78, bottomRailH * 0.54, 0.012]}
                  radius={0.004}
                  position={[0, bottomRailH / 2, face * (leafT / 2 + 0.003)]}
                >
                  <meshStandardMaterial color={panelColor} roughness={0.5} />
                </RoundedBox>
              ))}
              {/* True divided-light French muntin grid (2x4) */}
              <mesh position={[0, glassCenterY, 0]} castShadow>
                <boxGeometry args={[0.022, glassH, 0.026]} />
                <meshStandardMaterial color={panelColor} roughness={0.52} />
              </mesh>
              {[-0.25, 0, 0.25].map((f, i) => (
                <mesh key={`hm-${i}`} position={[0, glassCenterY + glassH * f, 0]} castShadow>
                  <boxGeometry args={[glassW, 0.022, 0.026]} />
                  <meshStandardMaterial color={panelColor} roughness={0.52} />
                </mesh>
              ))}
              {/* Clear see-through French glass */}
              <mesh position={[0, glassCenterY, 0]}>
                <boxGeometry args={[glassW, glassH, 0.01]} />
                <meshPhysicalMaterial
                  color={glassColor}
                  roughness={0.05}
                  metalness={0.1}
                  transparent
                  opacity={0.22}
                  clearcoat={1}
                />
              </mesh>
              {/* Hinges & Lever handle */}
              {[0.28, leafH * 0.5, leafH - 0.26].map((hy, hi) => (
                <mesh key={`hg-${hi}`} position={[s * (leafW / 2 - 0.002), hy, leafT / 2 + 0.004]}>
                  <cylinderGeometry args={[0.007, 0.007, 0.085, 10]} />
                  <meshStandardMaterial color={hardwareColor} roughness={0.24} metalness={0.86} />
                </mesh>
              ))}
              <DoorLeverSet
                x={-s * (leafW / 2 - 0.058)}
                y={0.96}
                leafT={leafT}
                hardwareColor={hardwareColor}
                flipX={-s}
              />
            </group>
          </group>
        ))}
      </group>
    );
  }

  // 3. STANDARD SHAKER 3-PANEL ARCHITECTURAL INTERIOR DOOR
  const leafW = w - jambT * 2 - 0.008;
  const leafH = h - jambT - 0.01;
  const leafT = 0.048;
  const stileW = 0.105;
  const innerW = Math.max(0.24, leafW - stileW * 2);

  return (
    <group>
      <DoorCasingAndJamb
        w={w}
        h={h}
        jambT={jambT}
        casingW={casingW}
        casingDepth={casingDepth}
        wallSpan={wallSpan}
        trimColor={trimColor}
        hardwareColor={hardwareColor}
      />
      {/* Door slab hinged cleanly on left jamb so it swings open smoothly! */}
      <group ref={stdHingeRef} position={[-w / 2 + jambT + 0.004, 0.01, 0]}>
        <group position={[leafW / 2, 0, 0]}>
          {/* Core inner recessed backing panel */}
          <mesh position={[0, leafH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[leafW - 0.004, leafH, leafT * 0.56]} />
            <meshStandardMaterial color={panelColor} roughness={0.62} />
          </mesh>
          {/* Full-thickness outer stiles (left & right) */}
          {[-1, 1].map((s) => (
            <mesh
              key={`ds-${s}`}
              position={[s * (leafW / 2 - stileW / 2), leafH / 2, 0]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[stileW, leafH, leafT]} />
              <meshStandardMaterial color={panelColor} roughness={0.56} />
            </mesh>
          ))}
          {/* Horizontal Shaker rails (bottom kick rail, lock rail, upper rail, top rail) */}
          {[
            { y: 0.12, h: 0.24 },
            { y: leafH * 0.42, h: 0.14 },
            { y: leafH * 0.72, h: 0.1 },
            { y: leafH - 0.07, h: 0.14 },
          ].map((rail, ri) => (
            <mesh key={`dr-${ri}`} position={[0, rail.y, 0]} castShadow receiveShadow>
              <boxGeometry args={[innerW + 0.006, rail.h, leafT]} />
              <meshStandardMaterial color={panelColor} roughness={0.56} />
            </mesh>
          ))}
          {/* Subtle beveled raised panel inserts inside the 3 shaker bays */}
          {[
            { y: (0.24 + (leafH * 0.42 - 0.07)) / 2, h: leafH * 0.42 - 0.35 },
            { y: (leafH * 0.42 + 0.07 + (leafH * 0.72 - 0.05)) / 2, h: leafH * 0.3 - 0.16 },
            { y: (leafH * 0.72 + 0.05 + (leafH - 0.14)) / 2, h: leafH * 0.28 - 0.23 },
          ].map((bay, bi) =>
            bay.h > 0.06 ? (
              <RoundedBox
                key={`bay-${bi}`}
                args={[innerW - 0.04, bay.h, leafT * 0.76]}
                radius={0.004}
                smoothness={2}
                position={[0, bay.y, 0]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial color={panelColor} roughness={0.54} />
              </RoundedBox>
            ) : null
          )}
          {/* 3 Metallic Architectural Butt Hinges on left edge */}
          {[0.26, leafH * 0.5, leafH - 0.26].map((hy, hi) => (
            <mesh key={`hinge-${hi}`} position={[-leafW / 2 + 0.002, hy, leafT / 2 + 0.004]} castShadow>
              <cylinderGeometry args={[0.007, 0.007, 0.088, 12]} />
              <meshStandardMaterial color={hardwareColor} roughness={0.22} metalness={0.88} />
            </mesh>
          ))}
          {/* Detailed Lever Handle & Deadbolt */}
          <DoorLeverSet
            x={leafW / 2 - 0.062}
            y={0.96}
            leafT={leafT}
            hardwareColor={hardwareColor}
            flipX={1}
          />
        </group>
      </group>
    </group>
  );
};

// =========================================================================
// HIGH-DETAIL ARCHITECTURAL WINDOWS (real see-through cutout, stepped casing, sill, apron, sash & hardware!)
// =========================================================================
const WindowMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const wallSpan = Math.max(0.15, d);
  const jambT = 0.038;
  const casingW = 0.076;
  const casingD = 0.022;
  const sashT = 0.034;

  const frameColor = getPartColor(item, 'frame', item.color || '#22262e');
  const trimColor = getPartColor(item, 'trim', item.secondaryColor || '#f2efe9');
  const sillColor = getPartColor(item, 'sill', '#ede9e1');
  const hardwareColor = getPartColor(item, 'hardware', '#c9a55b');
  const glassColor = getPartColor(item, 'glass', '#d6ecff');

  const innerW = Math.max(0.2, w - jambT * 2);
  const innerH = Math.max(0.2, h - jambT * 2);
  const isCasement = item.subtype === 'casement_window';
  const isFloor = item.subtype === 'floor_window';
  const isClerestory = item.subtype === 'clerestory_window';

  return (
    <group>
      {/* Deep Window Jamb Box lining the real wall cutout */}
      <mesh position={[0, h - jambT / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, jambT, wallSpan + 0.012]} />
        <meshStandardMaterial color={trimColor} roughness={0.48} />
      </mesh>
      <mesh position={[0, jambT / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, jambT, wallSpan + 0.012]} />
        <meshStandardMaterial color={trimColor} roughness={0.48} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`wj-${s}`} position={[s * (w / 2 - jambT / 2), h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[jambT, h, wallSpan + 0.012]} />
          <meshStandardMaterial color={trimColor} roughness={0.48} />
        </mesh>
      ))}

      {/* Interior & Exterior Mitered Casing Trim */}
      {[-1, 1].map((face) => {
        const zFace = face * (wallSpan / 2 + casingD / 2 + 0.004);
        return (
          <group key={`wc-${face}`}>
            {/* Top header trim */}
            <RoundedBox
              args={[w + casingW * 2, casingW, casingD]}
              radius={0.004}
              position={[0, h + casingW / 2 - jambT * 0.55, zFace]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color={trimColor} roughness={0.44} />
            </RoundedBox>
            {/* Left & Right side trim */}
            {[-1, 1].map((s) => (
              <RoundedBox
                key={`wcs-${s}`}
                args={[casingW, h + casingW * 0.1, casingD]}
                radius={0.004}
                position={[s * (w / 2 + casingW / 2 - jambT * 0.55), h / 2, zFace]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial color={trimColor} roughness={0.44} />
              </RoundedBox>
            ))}
            {/* Bottom exterior trim (interior gets sculpted sill & apron below!) */}
            {face === -1 && (
              <RoundedBox
                args={[w + casingW * 2, casingW * 0.72, casingD]}
                radius={0.004}
                position={[0, -casingW * 0.2, zFace]}
                castShadow
              >
                <meshStandardMaterial color={trimColor} roughness={0.44} />
              </RoundedBox>
            )}
          </group>
        );
      })}

      {/* Sculpted Protruding Interior Window Sill (Stool) + Decorative Under-Sill Apron */}
      {!isFloor && (
        <group>
          <RoundedBox
            args={[w + casingW * 2 + 0.05, 0.036, wallSpan * 0.65 + 0.075]}
            radius={0.006}
            smoothness={2}
            position={[0, 0.014, wallSpan * 0.25 + 0.024]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={sillColor} roughness={0.4} />
          </RoundedBox>
          <RoundedBox
            args={[w + casingW * 1.4, 0.058, 0.02]}
            radius={0.004}
            position={[0, -0.032, wallSpan / 2 + 0.014]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={sillColor} roughness={0.44} />
          </RoundedBox>
        </group>
      )}

      {/* Inner Architectural Window Sash Frame (recessed slightly inside jamb for real depth!) */}
      <group position={[0, h / 2, -0.012]}>
        {/* Top & bottom sash rails */}
        <mesh position={[0, innerH / 2 - sashT / 2, 0]} castShadow>
          <boxGeometry args={[innerW, sashT, 0.055]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
        </mesh>
        <mesh position={[0, -innerH / 2 + sashT / 2, 0]} castShadow>
          <boxGeometry args={[innerW, sashT, 0.055]} />
          <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
        </mesh>
        {/* Left & right sash stiles */}
        {[-1, 1].map((s) => (
          <mesh key={`ws-${s}`} position={[s * (innerW / 2 - sashT / 2), 0, 0]} castShadow>
            <boxGeometry args={[sashT, innerH, 0.055]} />
            <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
          </mesh>
        ))}

        {/* Mullions / Transoms based on Window Style */}
        {(isCasement || isFloor) && (
          <mesh castShadow>
            <boxGeometry args={[0.036, innerH - sashT, 0.052]} />
            <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
          </mesh>
        )}
        {isCasement && (
          <>
            {/* Horizontal grid muntins */}
            <mesh position={[0, 0.04, 0]} castShadow>
              <boxGeometry args={[innerW - sashT, 0.02, 0.03]} />
              <meshStandardMaterial color={frameColor} roughness={0.36} metalness={0.45} />
            </mesh>
            {/* Brass casement sash lock lever */}
            <RoundedBox
              args={[0.016, 0.075, 0.028]}
              radius={0.004}
              position={[0.026, -innerH * 0.14, 0.036]}
              castShadow
            >
              <meshStandardMaterial color={hardwareColor} roughness={0.22} metalness={0.88} />
            </RoundedBox>
          </>
        )}
        {isFloor && (
          <>
            {/* Architectural 3-pane transom bar & vertical mullions */}
            <mesh position={[0, innerH * 0.22, 0]} castShadow>
              <boxGeometry args={[innerW - sashT, 0.034, 0.05]} />
              <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
            </mesh>
            <mesh position={[0, -innerH * 0.18, 0]} castShadow>
              <boxGeometry args={[innerW - sashT, 0.024, 0.038]} />
              <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
            </mesh>
          </>
        )}
        {isClerestory && (
          <>
            {[-innerW * 0.22, innerW * 0.22].map((mx, i) => (
              <mesh key={`cm-${i}`} position={[mx, 0, 0]} castShadow>
                <boxGeometry args={[0.028, innerH - sashT, 0.045]} />
                <meshStandardMaterial color={frameColor} roughness={0.34} metalness={0.48} />
              </mesh>
            ))}
          </>
        )}

        {/* Crystal-Clear Architectural Glass Pane (see straight outside through the wall cutout!) */}
        <mesh>
          <boxGeometry args={[innerW - sashT * 1.4, innerH - sashT * 1.4, 0.008]} />
          <meshPhysicalMaterial
            color={glassColor}
            roughness={0.04}
            metalness={0.1}
            transparent
            opacity={0.2}
            clearcoat={1}
          />
        </mesh>
      </group>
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
  const bezelColor = getPartColor(item, 'bezel', item.color || '#14161b');
  const standColor = getPartColor(item, 'stand', item.secondaryColor || '#23262e');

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
        <meshStandardMaterial color={bezelColor} roughness={0.32} metalness={0.65} />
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
                <meshStandardMaterial color={standColor} roughness={0.3} metalness={0.8} />
              </mesh>
              <mesh position={[0, -standH / 2 + 0.01, 0.02]} castShadow>
                <boxGeometry args={[0.032, 0.018, 0.24]} />
                <meshStandardMaterial color={standColor} roughness={0.3} metalness={0.8} />
              </mesh>
            </group>
          ))}
        </>
      ) : (
        <mesh position={[0, screenH / 2, -0.026]}>
          <boxGeometry args={[w * 0.42, screenH * 0.36, 0.028]} />
          <meshStandardMaterial color={standColor} roughness={0.5} metalness={0.7} />
        </mesh>
      )}
    </group>
  );
};

const EssentialMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;

  if (
    item.subtype !== 'rug' &&
    item.subtype !== 'ceiling_light' &&
    item.subtype !== 'wall_art' &&
    item.subtype !== 'mirror' &&
    item.subtype !== 'partition_wall'
  ) {
    return <CatalogEssentialMesh item={item} />;
  }

  if (item.subtype === 'rug') {
    const primary = getPartColor(item, 'primary', item.color);
    const border = getPartColor(item, 'border', item.secondaryColor || item.color);
    return (
      <group>
        <RoundedBox
          args={[w, Math.max(0.014, h), d]}
          radius={0.005}
          position={[0, Math.max(0.014, h) / 2, 0]}
          receiveShadow
        >
          <meshStandardMaterial color={primary} roughness={0.96} />
        </RoundedBox>
        <mesh position={[0, Math.max(0.014, h) + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[w - 0.16, d - 0.16]} />
          <meshStandardMaterial color={border} roughness={0.98} transparent opacity={0.42} />
        </mesh>
      </group>
    );
  }

  if (item.subtype === 'ceiling_light') {
    const r = Math.min(w, d) / 2;
    const isLightOn = item.interactiveState?.isOn ?? true;
    const housing = getPartColor(item, 'housing', item.color || '#22252c');
    const diffuser = getPartColor(item, 'diffuser', '#fff6e0');
    return (
      <group>
        <mesh position={[0, -h / 2, 0]}>
          <cylinderGeometry args={[r, r, h, 32]} />
          <meshStandardMaterial color={housing} roughness={0.4} metalness={0.6} />
        </mesh>
        <mesh position={[0, -h - 0.004, 0]}>
          <cylinderGeometry args={[r * 0.88, r * 0.88, 0.012, 32]} />
          <meshStandardMaterial
            color={isLightOn ? diffuser : '#d6d3ce'}
            emissive={isLightOn ? diffuser : '#000000'}
            emissiveIntensity={isLightOn ? 1.6 : 0}
          />
        </mesh>
        {isLightOn && (
          <pointLight position={[0, -h - 0.15, 0]} intensity={1.15} distance={7.5} color={diffuser} />
        )}
      </group>
    );
  }

  if (item.subtype === 'mirror') {
    const frame = getPartColor(item, 'frame', item.color || '#b89456');
    return (
      <group>
        <RoundedBox args={[w, h, 0.036]} radius={0.01} position={[0, h / 2, 0]} castShadow>
          <meshStandardMaterial color={frame} roughness={0.28} metalness={0.82} />
        </RoundedBox>
        <mesh position={[0, h / 2, 0.02]}>
          <planeGeometry args={[w - 0.06, h - 0.06]} />
          <meshPhysicalMaterial color="#dce6f2" roughness={0.02} metalness={0.96} clearcoat={1} />
        </mesh>
      </group>
    );
  }

  if (item.subtype === 'wall_art') {
    const frame = getPartColor(item, 'frame', item.secondaryColor || '#302925');
    const accent = getPartColor(item, 'accent', item.color || '#a45d41');
    const mat = getPartColor(item, 'mat', '#f5f0e8');
    return (
      <group>
        <mesh position={[0, h / 2, 0]} castShadow>
          <boxGeometry args={[w, h, 0.032]} />
          <meshStandardMaterial color={frame} roughness={0.48} />
        </mesh>
        <mesh position={[0, h / 2, 0.017]}>
          <planeGeometry args={[w - 0.06, h - 0.06]} />
          <meshStandardMaterial color={mat} roughness={0.88} />
        </mesh>
        <mesh position={[0, h / 2, 0.019]}>
          <planeGeometry args={[w * 0.58, h * 0.62]} />
          <meshStandardMaterial color={accent} roughness={0.85} />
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
  ghost = false,
  cutawayState = 'normal',
  anchoredWallIndex = null,
  wallFadeMapRef,
  sharedDepthOverride,
  onSeatHeightDetected,
}) => {
  const itemRootRef = useRef<THREE.Group>(null);
  const procGroupRef = useRef<THREE.Group>(null);
  const lastFadeRef = useRef(1);
  const shadowHandle = useMemo(() => createFadingShadowDepthMaterial(), []);
  const fireTvTex = useFireTvTexture();
  const interaction = useMemo(() => detectItemInteraction(item), [item]);
  const isSeat = useMemo(() => isSeatItem(item), [item]);
  const isCutawayGhost = cutawayState === 'dot_matrix';
  const isOpening = item.kind === 'door' || item.kind === 'window';

  useEffect(() => {
    return () => {
      shadowHandle.dispose();
    };
  }, [shadowHandle]);
  const effectiveItem = useMemo<RoomItem>(() => {
    if (!sharedDepthOverride || sharedDepthOverride <= item.dimensions.depth) return item;
    return {
      ...item,
      dimensions: { ...item.dimensions, depth: sharedDepthOverride },
    };
  }, [item, sharedDepthOverride]);
  const isProductTvOn =
    !ghost &&
    !isCutawayGhost &&
    item.kind === 'product' &&
    interaction?.kind === 'tv' &&
    Boolean(item.interactiveState?.isOn);
  const isProductLightOn =
    !ghost &&
    !isCutawayGhost &&
    item.kind === 'product' &&
    interaction?.kind === 'light' &&
    Boolean(item.interactiveState?.isOn);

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
    if (!ghost && isSeat && onSeatHeightDetected && item.seatHeight === undefined) {
      const detected = measureSeatHeightFromObject3D(procGroupRef.current, item.dimensions);
      if (detected !== null) onSeatHeightDetected(detected);
    }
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
    ghost,
    isSeat,
    item.seatHeight,
  ]);

  useEffect(() => {
    if (!itemRootRef.current) return;
    if (isOpening) return; // Doors/windows sync smoothly via wallFadeMapRef in useFrame!
    // Wait a tick for async GLB/procedural children to mount before patching dot-matrix translucency
    const syncGhost = () => {
      if (!itemRootRef.current) return;
      applyCutawayDotMatrix(itemRootRef.current, isCutawayGhost, 0.42);
    };
    syncGhost();
    const id = requestAnimationFrame(syncGhost);
    return () => cancelAnimationFrame(id);
  }, [isCutawayGhost, isOpening, item.modelUrl, item.blueprint, item.color, item.secondaryColor]);

  // Synchronize BOTH door/window fade AND dot-matrix item shadow fade with their parent wall at 60fps!
  useFrame(() => {
    if (!itemRootRef.current) return;
    const hasAnchoredWall =
      wallFadeMapRef && anchoredWallIndex !== null && anchoredWallIndex !== undefined;
    if (!isOpening && !hasAnchoredWall) return;

    const targetAlpha = hasAnchoredWall
      ? (wallFadeMapRef!.current[anchoredWallIndex!] ?? 1)
      : cutawayState === 'hidden'
        ? 0
        : 1;

    if (Math.abs(targetAlpha - lastFadeRef.current) > 0.002) {
      lastFadeRef.current = targetAlpha;
      if (isOpening) {
        itemRootRef.current.visible = targetAlpha > 0.015;
        applyFadeAlphaToObject(itemRootRef.current, targetAlpha, shadowHandle);
      } else {
        // Non-opening wall-anchored items (TV, mirror, art, sconces):
        // fade their cast shadow smoothly with the wall, and cast ZERO shadow once faded out!
        const isFading = targetAlpha < 0.992;
        shadowHandle.setAlpha(targetAlpha);
        itemRootRef.current.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (isFading) {
            if (mesh.userData.__dmOrigCastShadow === undefined) {
              mesh.userData.__dmOrigCastShadow = mesh.castShadow;
              mesh.userData.__dmOrigDepthMat = mesh.customDepthMaterial || null;
            }
            if (mesh.userData.__dmOrigCastShadow) {
              mesh.castShadow = targetAlpha > 0.02;
              mesh.customDepthMaterial = shadowHandle.material;
            }
          } else if (mesh.userData.__dmOrigCastShadow !== undefined) {
            mesh.castShadow = Boolean(mesh.userData.__dmOrigCastShadow);
            mesh.customDepthMaterial = (mesh.userData.__dmOrigDepthMat || undefined) as
              | THREE.Material
              | undefined;
            delete mesh.userData.__dmOrigCastShadow;
            delete mesh.userData.__dmOrigDepthMat;
          }
        });
      }
    }
  });

  const { width: w, height: h, depth: d } = effectiveItem.dimensions;
  const isCeiling = item.mountType === 'ceiling';

  return (
    <group ref={itemRootRef}>
      {effectiveItem.kind === 'door' && <DoorMesh item={effectiveItem} />}
      {effectiveItem.kind === 'window' && <WindowMesh item={effectiveItem} />}
      {effectiveItem.kind === 'tv' && <TvMesh item={effectiveItem} />}
      {effectiveItem.kind === 'essential' && <EssentialMesh item={effectiveItem} />}
      {item.kind === 'product' && item.modelUrl ? (
        <GlbModel3D
          url={item.modelUrl}
          targetDimensions={item.dimensions}
          textureAdjustments={item.textureAdjustments}
          autoTrimBottom={!item.skipAutoTrim}
          measureSeat={!ghost && isSeat && item.seatHeight === undefined}
          onSeatHeightDetected={onSeatHeightDetected}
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

      {/* Ghost Placement Wireframe Outline */}
      {ghost && (
        <mesh position={[0, isCeiling ? -h / 2 : h / 2, 0]}>
          <boxGeometry args={[w + 0.03, h + 0.03, d + 0.03]} />
          <meshBasicMaterial color="#10b981" wireframe transparent opacity={0.7} />
        </mesh>
      )}

      {/* Selection Wireframe Highlight */}
      {selected && !ghost && (
        <mesh position={[0, isCeiling ? -h / 2 : h / 2, 0]}>
          <boxGeometry args={[w + 0.04, h + 0.04, d + 0.04]} />
          <meshBasicMaterial color="#6366f1" wireframe transparent opacity={0.85} />
        </mesh>
      )}

      {/* Subtle First-Person Hover Target Highlight */}
      {targeted && !selected && !ghost && (
        <mesh position={[0, isCeiling ? -h / 2 : h / 2, 0]}>
          <boxGeometry args={[w + 0.05, h + 0.05, d + 0.05]} />
          <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.45} />
        </mesh>
      )}
    </group>
  );
};
