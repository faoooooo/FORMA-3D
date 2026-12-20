import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Grid } from '@react-three/drei';
import type { OutsideEnvironmentPreset } from '../../../shared/types';

interface OutsideEnvironment3DProps {
  preset: OutsideEnvironmentPreset;
  theme: 'dark' | 'light';
  sunAzimuth: number;
  sunElevation: number;
}

// Smooth procedural gradient sky dome texture (zero external HDRI failures!)
function createSkyDomeTexture(stops: Array<[number, string]>, stars = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  stops.forEach(([pos, color]) => grad.addColorStop(pos, color));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (stars) {
    // Deterministic crisp night stars in upper hemisphere
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 320; i++) {
      const x = rand() * 512;
      const y = rand() * 235;
      const r = rand() > 0.85 ? 1.5 : 0.85;
      const a = 0.35 + rand() * 0.65;
      ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Procedural lit city window texture for night cityscape towers
function createCityTowerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0c1220';
  ctx.fillRect(0, 0, 128, 256);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let row = 6; row < 248; row += 12) {
    for (let col = 8; col < 120; col += 14) {
      if (rand() > 0.42) {
        ctx.fillStyle = rand() > 0.35 ? '#fde68a' : '#93c5fd';
        ctx.globalAlpha = 0.45 + rand() * 0.55;
        ctx.fillRect(col, row, 8, 6);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export const OutsideEnvironment3D: React.FC<OutsideEnvironment3DProps> = ({
  preset,
  theme,
  sunAzimuth,
  sunElevation,
}) => {
  const skyTexture = useMemo(() => {
    switch (preset) {
      case 'sunny_day':
        return createSkyDomeTexture([
          [0, '#2563eb'],
          [0.32, '#60a5fa'],
          [0.52, '#dbeafe'],
          [0.58, '#e8f4ec'],
          [1, '#7c9a6e'],
        ]);
      case 'golden_sunset':
        return createSkyDomeTexture([
          [0, '#1e1b4b'],
          [0.25, '#581c87'],
          [0.42, '#db2777'],
          [0.51, '#fb923c'],
          [0.57, '#fde68a'],
          [1, '#292524'],
        ]);
      case 'night_city':
        return createSkyDomeTexture(
          [
            [0, '#020617'],
            [0.35, '#0b1120'],
            [0.5, '#172554'],
            [0.56, '#1e293b'],
            [1, '#090d16'],
          ],
          true
        );
      case 'coastal_ocean':
        return createSkyDomeTexture([
          [0, '#0284c7'],
          [0.35, '#38bdf8'],
          [0.51, '#e0f2fe'],
          [0.56, '#0ea5e9'],
          [1, '#0369a1'],
        ]);
      case 'alpine_forest':
        return createSkyDomeTexture([
          [0, '#1d4ed8'],
          [0.34, '#7dd3fc'],
          [0.51, '#e2e8f0'],
          [0.58, '#4d7c5b'],
          [1, '#1e3a2f'],
        ]);
      default:
        return null;
    }
  }, [preset]);

  const cityTex = useMemo(
    () => (preset === 'night_city' ? createCityTowerTexture() : null),
    [preset]
  );

  useEffect(() => {
    return () => {
      skyTexture?.dispose();
    };
  }, [skyTexture]);

  useEffect(() => {
    return () => {
      cityTex?.dispose();
    };
  }, [cityTex]);

  // Sun disc position on sky dome
  const sunPos = useMemo(() => {
    const az = (sunAzimuth * Math.PI) / 180;
    const el = (Math.max(8, sunElevation) * Math.PI) / 180;
    const r = 42;
    return [
      Math.cos(el) * Math.sin(az) * r,
      Math.sin(el) * r,
      Math.cos(el) * Math.cos(az) * r,
    ] as [number, number, number];
  }, [sunAzimuth, sunElevation]);

  // Deterministic scenery rings (outside room radius >= 11m so never clips inside)
  const trees = useMemo(() => {
    const list: Array<{ x: number; z: number; h: number; r: number }> = [];
    for (let i = 0; i < 34; i++) {
      const angle = (i / 34) * Math.PI * 2 + (i % 3) * 0.08;
      const dist = 13 + (i % 5) * 3.8;
      list.push({
        x: Math.cos(angle) * dist,
        z: Math.sin(angle) * dist,
        h: 3.4 + (i % 4) * 1.15,
        r: 1.05 + (i % 3) * 0.35,
      });
    }
    return list;
  }, []);

  const cityTowers = useMemo(() => {
    const list: Array<{ x: number; z: number; w: number; h: number; d: number }> = [];
    for (let i = 0; i < 30; i++) {
      const angle = (i / 30) * Math.PI * 2;
      const dist = 20 + (i % 4) * 5.2;
      list.push({
        x: Math.cos(angle) * dist,
        z: Math.sin(angle) * dist,
        w: 2.6 + (i % 3) * 1.4,
        h: 7 + ((i * 7) % 16),
        d: 2.6 + ((i + 1) % 3) * 1.2,
      });
    }
    return list;
  }, []);

  const mountains = useMemo(() => {
    const list: Array<{ x: number; z: number; r: number; h: number }> = [];
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const dist = 34 + (i % 2) * 5;
      list.push({
        x: Math.cos(angle) * dist,
        z: Math.sin(angle) * dist,
        r: 10 + (i % 3) * 3.5,
        h: 12 + (i % 4) * 4.5,
      });
    }
    return list;
  }, []);

  // Default Studio Environment (exact original drafting studio look!)
  if (preset === 'studio') {
    return (
      <Grid
        position={[0, -0.025, 0]}
        args={[30, 30]}
        cellSize={0.5}
        cellThickness={0.5}
        cellColor={theme === 'dark' ? '#1f2536' : '#cbd5e1'}
        sectionSize={2}
        sectionThickness={1}
        sectionColor={theme === 'dark' ? '#2c344a' : '#94a3b8'}
        fadeDistance={24}
        fadeStrength={1.5}
      />
    );
  }

  return (
    <group>
      {/* Procedural Sky Dome */}
      {skyTexture && (
        <mesh scale={[-1, 1, 1]}>
          <sphereGeometry args={[55, 32, 24]} />
          <meshBasicMaterial map={skyTexture} side={THREE.BackSide} depthWrite={false} />
        </mesh>
      )}

      {/* Sun or Moon Disc */}
      {preset !== 'night_city' ? (
        <mesh position={sunPos}>
          <sphereGeometry args={[preset === 'golden_sunset' ? 3.2 : 2.1, 20, 20]} />
          <meshBasicMaterial color={preset === 'golden_sunset' ? '#fdba74' : '#fffbeb'} />
        </mesh>
      ) : (
        <mesh position={[-22, 28, -26]}>
          <sphereGeometry args={[1.6, 20, 20]} />
          <meshBasicMaterial color="#e2e8f0" />
        </mesh>
      )}

      {/* Ground Plane */}
      {preset === 'coastal_ocean' ? (
        <>
          {/* Shimmering Ocean */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.08, 0]} receiveShadow>
            <circleGeometry args={[54, 48]} />
            <meshStandardMaterial color="#0284c7" roughness={0.18} metalness={0.35} />
          </mesh>
          {/* Warm Sand Island / Beach Terrace around room */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]} receiveShadow>
            <circleGeometry args={[12.5, 40]} />
            <meshStandardMaterial color="#e7d5b5" roughness={0.94} />
          </mesh>
        </>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]} receiveShadow>
          <circleGeometry args={[54, 48]} />
          <meshStandardMaterial
            color={
              preset === 'sunny_day'
                ? '#5e8c54'
                : preset === 'golden_sunset'
                  ? '#44403c'
                  : preset === 'night_city'
                    ? '#111827'
                    : '#3d6347'
            }
            roughness={0.95}
          />
        </mesh>
      )}

      {/* Sunny Day & Sunset Trees */}
      {(preset === 'sunny_day' || preset === 'golden_sunset') &&
        trees.map((t, idx) => (
          <group key={idx} position={[t.x, -0.04, t.z]}>
            <mesh position={[0, t.h * 0.25, 0]}>
              <cylinderGeometry args={[0.14, 0.2, t.h * 0.5, 7]} />
              <meshStandardMaterial color="#5c4033" roughness={0.95} />
            </mesh>
            <mesh position={[0, t.h * 0.65, 0]}>
              <dodecahedronGeometry args={[t.r, 1]} />
              <meshStandardMaterial
                color={preset === 'golden_sunset' ? '#3f5236' : idx % 2 === 0 ? '#4d7c47' : '#5f8f52'}
                roughness={0.9}
              />
            </mesh>
          </group>
        ))}

      {/* Night City Skyline */}
      {preset === 'night_city' &&
        cityTowers.map((b, idx) => (
          <mesh key={idx} position={[b.x, b.h / 2 - 0.04, b.z]}>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial
              color="#0f172a"
              map={cityTex || undefined}
              emissive="#ffffff"
              emissiveMap={cityTex || undefined}
              emissiveIntensity={0.65}
              roughness={0.6}
            />
          </mesh>
        ))}

      {/* Alpine Forest Mountains & Conifers */}
      {preset === 'alpine_forest' && (
        <>
          {mountains.map((m, idx) => (
            <group key={`m-${idx}`} position={[m.x, -0.04, m.z]}>
              <mesh position={[0, m.h / 2, 0]}>
                <coneGeometry args={[m.r, m.h, 6]} />
                <meshStandardMaterial color="#475569" roughness={0.95} />
              </mesh>
              <mesh position={[0, m.h * 0.78, 0]}>
                <coneGeometry args={[m.r * 0.34, m.h * 0.44, 6]} />
                <meshStandardMaterial color="#f1f5f9" roughness={0.85} />
              </mesh>
            </group>
          ))}
          {trees.map((t, idx) => (
            <group key={`p-${idx}`} position={[t.x, -0.04, t.z]}>
              <mesh position={[0, t.h * 0.2, 0]}>
                <cylinderGeometry args={[0.12, 0.18, t.h * 0.4, 6]} />
                <meshStandardMaterial color="#4a3728" roughness={0.95} />
              </mesh>
              <mesh position={[0, t.h * 0.62, 0]}>
                <coneGeometry args={[t.r * 0.9, t.h * 0.85, 7]} />
                <meshStandardMaterial color={idx % 2 === 0 ? '#1f4d36' : '#285e43'} roughness={0.92} />
              </mesh>
            </group>
          ))}
        </>
      )}
    </group>
  );
};
