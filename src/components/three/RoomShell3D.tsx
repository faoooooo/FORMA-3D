import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { RoomConfig, WallpaperConfig } from '../../../shared/types';
import { computeWallSegments, type WallSegment } from '../../../shared/geometry';
import {
  configureWallpaperTextureForWall,
  createFloorTexture,
  getFloorRoughness,
} from '../../lib/textures';

interface RoomShell3DProps {
  room: RoomConfig;
  cutawayWalls?: boolean;
  highlightWallIndex?: number | null;
  aoEnabled?: boolean;
  aoIntensity?: number;
  onWallClick?: (wallIndex: number, point: THREE.Vector3, segment: WallSegment) => void;
  onFloorClick?: (point: THREE.Vector3) => void;
}

// Soft vertical crevice ambient occlusion gradient (dark at base -> transparent upward)
let cachedAoGradTex: THREE.CanvasTexture | null = null;
function getAoGradientTexture(): THREE.CanvasTexture {
  if (cachedAoGradTex) return cachedAoGradTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.35, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 64);
  const tex = new THREE.CanvasTexture(c);
  cachedAoGradTex = tex;
  return tex;
}

interface WallMeshProps {
  segment: WallSegment;
  wallHeight: number;
  wallThickness: number;
  color: string;
  baseWallpaperTexture: THREE.Texture | null;
  wallpaper: WallpaperConfig | null;
  applyWallpaper: boolean;
  cutawayWalls: boolean;
  highlighted: boolean;
  aoEnabled: boolean;
  aoIntensity: number;
  showCeiling: boolean;
  onWallClick?: (wallIndex: number, point: THREE.Vector3, segment: WallSegment) => void;
}

const WallMesh: React.FC<WallMeshProps> = ({
  segment,
  wallHeight,
  wallThickness,
  color,
  baseWallpaperTexture,
  wallpaper,
  applyWallpaper,
  cutawayWalls,
  highlighted,
  aoEnabled,
  aoIntensity,
  showCeiling,
  onWallClick,
}) => {
  const aoTex = useMemo(() => getAoGradientTexture(), []);
  const groupRef = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const [hiddenByCutaway, setHiddenByCutaway] = useState(false);
  const hiddenRef = useRef(false);

  const wallWallpaperTex = useMemo(() => {
    if (!applyWallpaper || !baseWallpaperTexture || !wallpaper) return null;
    return configureWallpaperTextureForWall(
      baseWallpaperTexture,
      wallpaper,
      segment.length,
      wallHeight
    );
  }, [
    applyWallpaper,
    baseWallpaperTexture,
    wallpaper?.imageDataUrl,
    wallpaper?.autoScale,
    wallpaper?.rollWidthM,
    wallpaper?.scaleX,
    wallpaper?.scaleY,
    wallpaper?.offsetX,
    wallpaper?.offsetY,
    wallpaper?.rotation,
    wallpaper?.repeatMode,
    wallpaper?.naturalWidth,
    wallpaper?.naturalHeight,
    segment.length,
    wallHeight,
  ]);

  useEffect(() => {
    return () => {
      wallWallpaperTex?.dispose();
    };
  }, [wallWallpaperTex]);

  // Offset wall center slightly outward so the inner face sits exactly on the sketched room line
  const offsetX = segment.midX - segment.normalX * (wallThickness / 2);
  const offsetZ = segment.midZ - segment.normalZ * (wallThickness / 2);

  // Determine which local Z face (+Z or -Z) points inward
  const localForwardZ = useMemo(() => {
    const v = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), segment.angle);
    const dot = v.x * segment.normalX + v.z * segment.normalZ;
    return dot >= 0 ? 1 : -1;
  }, [segment.angle, segment.normalX, segment.normalZ]);

  useFrame(() => {
    if (!cutawayWalls) {
      if (hiddenRef.current) {
        hiddenRef.current = false;
        setHiddenByCutaway(false);
      }
      return;
    }
    const toCamX = camera.position.x - segment.midX;
    const toCamZ = camera.position.z - segment.midZ;
    // Dot product of camera direction with wall inward normal:
    // If negative, camera is behind this wall looking through it -> cutaway!
    const dot = toCamX * segment.normalX + toCamZ * segment.normalZ;
    const shouldHide = dot < -0.25;
    if (shouldHide !== hiddenRef.current) {
      hiddenRef.current = shouldHide;
      setHiddenByCutaway(shouldHide);
    }
  });

  const wallLen = segment.length + wallThickness * 0.45;
  const displayH = hiddenByCutaway ? 0.16 : wallHeight;
  const displayY = displayH / 2;

  return (
    <group
      ref={groupRef}
      position={[offsetX, 0, offsetZ]}
      rotation={[0, segment.angle, 0]}
    >
      {/* Solid structural wall body */}
      <mesh
        position={[0, displayY, 0]}
        castShadow={!hiddenByCutaway}
        receiveShadow
        onClick={(e) => {
          if (!onWallClick || hiddenByCutaway) return;
          e.stopPropagation();
          onWallClick(segment.index, e.point.clone(), segment);
        }}
      >
        <boxGeometry args={[wallLen, displayH, wallThickness]} />
        <meshStandardMaterial
          color={highlighted ? '#818cf8' : hiddenByCutaway ? '#475569' : color}
          roughness={0.86}
          metalness={0.02}
          transparent={hiddenByCutaway}
          opacity={hiddenByCutaway ? 0.45 : 1}
        />
      </mesh>

      {/* Interior finish plane (supports wallpaper with exact per-wall UVs!) */}
      {!hiddenByCutaway && wallWallpaperTex && (
        <mesh
          position={[0, wallHeight / 2, localForwardZ * (wallThickness / 2 + 0.002)]}
          rotation={[0, localForwardZ === 1 ? 0 : Math.PI, 0]}
          receiveShadow
          onClick={(e) => {
            if (!onWallClick) return;
            e.stopPropagation();
            onWallClick(segment.index, e.point.clone(), segment);
          }}
        >
          <planeGeometry args={[segment.length, wallHeight]} />
          <meshStandardMaterial
            map={wallWallpaperTex}
            roughness={0.82}
            metalness={0.02}
          />
        </mesh>
      )}

      {/* Architectural Baseboard on interior face */}
      {!hiddenByCutaway && (
        <mesh
          position={[0, 0.045, localForwardZ * (wallThickness / 2 + 0.008)]}
          receiveShadow
        >
          <boxGeometry args={[segment.length, 0.09, 0.016]} />
          <meshStandardMaterial color="#f0ede8" roughness={0.55} />
        </mesh>
      )}

      {/* Architectural Ambient Occlusion (Floor-Wall & Ceiling-Wall Crevice Shading) */}
      {!hiddenByCutaway && aoEnabled && aoIntensity > 0.02 && (
        <>
          <mesh
            position={[0, 0.24, localForwardZ * (wallThickness / 2 + 0.004)]}
            rotation={[0, localForwardZ === 1 ? 0 : Math.PI, 0]}
          >
            <planeGeometry args={[segment.length, 0.42]} />
            <meshBasicMaterial
              map={aoTex}
              transparent
              opacity={Math.min(0.85, aoIntensity * 0.48)}
              depthWrite={false}
            />
          </mesh>
          {showCeiling && (
            <mesh
              position={[0, wallHeight - 0.16, localForwardZ * (wallThickness / 2 + 0.004)]}
              rotation={[0, localForwardZ === 1 ? 0 : Math.PI, Math.PI]}
            >
              <planeGeometry args={[segment.length, 0.32]} />
              <meshBasicMaterial
                map={aoTex}
                transparent
                opacity={Math.min(0.75, aoIntensity * 0.38)}
                depthWrite={false}
              />
            </mesh>
          )}
        </>
      )}
    </group>
  );
};

export const RoomShell3D: React.FC<RoomShell3DProps> = ({
  room,
  cutawayWalls = true,
  highlightWallIndex = null,
  aoEnabled = true,
  aoIntensity = 0.75,
  onWallClick,
  onFloorClick,
}) => {
  const segments = useMemo(() => computeWallSegments(room.points), [room.points]);

  // Floor & Ceiling polygon geometry
  const { floorGeo, ceilingGeo } = useMemo(() => {
    if (room.points.length < 3) {
      return { floorGeo: null, ceilingGeo: null };
    }
    const shape = new THREE.Shape();
    // Shape is in XY; when rotated -PI/2 around X, shape (x, y) maps to world (x, 0, -y).
    // So pass (p.x, -p.y) so world Z equals p.y!
    shape.moveTo(room.points[0].x, -room.points[0].y);
    for (let i = 1; i < room.points.length; i++) {
      shape.lineTo(room.points[i].x, -room.points[i].y);
    }
    shape.closePath();

    const fg = new THREE.ShapeGeometry(shape);
    // Normalize UVs to world meters (1 repeat = 1.4 meters)
    const pos = fg.attributes.position;
    const uv = fg.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / 1.4, pos.getY(i) / 1.4);
    }
    uv.needsUpdate = true;

    const cg = new THREE.ShapeGeometry(shape);
    return { floorGeo: fg, ceilingGeo: cg };
  }, [room.points]);

  useEffect(() => {
    return () => {
      floorGeo?.dispose();
      ceilingGeo?.dispose();
    };
  }, [floorGeo, ceilingGeo]);

  // Procedural Floor Texture
  const floorTexture = useMemo(() => {
    return createFloorTexture(room.floorMaterial, room.floorColor);
  }, [room.floorMaterial, room.floorColor]);

  useEffect(() => {
    return () => {
      floorTexture.dispose();
    };
  }, [floorTexture]);

  // Load Wallpaper Image as Base THREE.Texture
  const [wallpaperBaseTex, setWallpaperBaseTex] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    const dataUrl = room.wallpaper?.imageDataUrl;
    if (!dataUrl) {
      setWallpaperBaseTex(null);
      return;
    }
    let active = true;
    const loader = new THREE.TextureLoader();
    loader.load(dataUrl, (tex) => {
      if (!active) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      setWallpaperBaseTex(tex);
    });
    return () => {
      active = false;
    };
  }, [room.wallpaper?.imageDataUrl]);

  useEffect(() => {
    return () => {
      wallpaperBaseTex?.dispose();
    };
  }, [wallpaperBaseTex]);

  const floorRoughness = getFloorRoughness(room.floorMaterial);

  return (
    <group>
      {/* Floor Slab */}
      {floorGeo && (
        <mesh
          geometry={floorGeo}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          receiveShadow
          onClick={(e) => {
            if (!onFloorClick) return;
            e.stopPropagation();
            onFloorClick(e.point.clone());
          }}
        >
          <meshStandardMaterial
            map={floorTexture}
            roughness={floorRoughness}
            metalness={room.floorMaterial === 'marble' ? 0.08 : 0.02}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Subtle architectural subfloor plinth underneath */}
      {floorGeo && (
        <mesh
          geometry={floorGeo}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.02, 0]}
        >
          <meshStandardMaterial color="#1e222a" roughness={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Ceiling Slab */}
      {ceilingGeo && room.showCeiling && (
        <mesh
          geometry={ceilingGeo}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, room.wallHeight, 0]}
        >
          <meshStandardMaterial
            color={room.ceilingColor}
            roughness={0.92}
            side={THREE.FrontSide}
          />
        </mesh>
      )}

      {/* Walls */}
      {segments.map((seg) => {
        const wallColor = room.wallAccentColors?.[seg.index] || room.wallColor;
        const applyWallpaper = Boolean(
          room.wallpaper &&
            (room.wallpaper.targetWalls === 'all' ||
              (Array.isArray(room.wallpaper.targetWalls) &&
                room.wallpaper.targetWalls.includes(seg.index)))
        );
        return (
          <WallMesh
            key={seg.index}
            segment={seg}
            wallHeight={room.wallHeight}
            wallThickness={room.wallThickness}
            color={wallColor}
            baseWallpaperTexture={wallpaperBaseTex}
            wallpaper={room.wallpaper}
            applyWallpaper={applyWallpaper}
            cutawayWalls={cutawayWalls}
            highlighted={highlightWallIndex === seg.index}
            aoEnabled={aoEnabled}
            aoIntensity={aoIntensity}
            showCeiling={room.showCeiling}
            onWallClick={onWallClick}
          />
        );
      })}
    </group>
  );
};
