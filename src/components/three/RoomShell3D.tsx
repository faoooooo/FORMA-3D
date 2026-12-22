import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { RoomConfig, RoomItem, WallpaperConfig } from '../../../shared/types';
import { computeWallSegments, type WallSegment } from '../../../shared/geometry';
import {
  configureWallpaperTextureForWall,
  createFloorTexture,
  getFloorRoughness,
} from '../../lib/textures';
import { createFadingShadowDepthMaterial } from '../../lib/cutawayEffects';
import { createExteriorSidingPBR } from '../../lib/architecturalPBR';
import type { HouseExteriorWallStyle } from '../../../shared/types';

export interface WallOpening {
  id: string;
  uMin: number; // along wall 0..segment.length
  uMax: number;
  yMin: number; // 0..wallHeight
  yMax: number;
}

interface RoomShell3DProps {
  room: RoomConfig;
  items?: RoomItem[];
  cutawayWalls?: boolean;
  highlightWallIndex?: number | null;
  aoEnabled?: boolean;
  aoIntensity?: number;
  extraOpeningsByWall?: Record<number, WallOpening[]>;
  suppressedSpansByWall?: Record<number, Array<{ uMin: number; uMax: number }>>;
  sharedWallIndices?: Record<number, true>;
  thicknessOverrideByWall?: Record<number, number>;
  exteriorSiding?: HouseExteriorWallStyle;
  exteriorFaceStyles?: Record<string, HouseExteriorWallStyle>;
  selectedExteriorFace?: 'N' | 'S' | 'E' | 'W' | null;
  roomRotationY?: number;
  trimColor?: string;
  onExteriorFaceClick?: (cardinal: 'N' | 'S' | 'E' | 'W') => void;
  ceilingAsSolidFloor?: boolean;
  wallFadeMapRef?: React.MutableRefObject<Record<number, number>>;
  onHiddenWallsChange?: (wallIndex: number, hidden: boolean) => void;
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

// Project doors & windows cleanly onto each wall segment to punch REAL physical cutouts!
function findOpeningsForWall(
  seg: WallSegment,
  items: RoomItem[],
  wallHeight: number,
  wallThickness: number,
  extraOpenings: WallOpening[] = []
): WallOpening[] {
  const openings: WallOpening[] = [...extraOpenings];
  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.y - seg.start.y;
  const len = Math.max(0.001, seg.length);
  const dirX = dx / len;
  const dirZ = dz / len;

  for (const it of items) {
    if (it.kind !== 'door' && it.kind !== 'window') continue;

    // Signed distance from item center to wall inner plane
    const relX = it.position[0] - seg.start.x;
    const relZ = it.position[2] - seg.start.y;
    const along = relX * dirX + relZ * dirZ;
    const perp = Math.abs(relX * seg.normalX + relZ * seg.normalZ);

    // Must sit near this wall plane and within its horizontal span
    if (perp > wallThickness + 0.32) continue;
    if (along < -0.1 || along > len + 0.1) continue;

    // Slight trim inset so casing overlaps cleanly with zero Z-fighting gaps
    const halfW = Math.max(0.15, it.dimensions.width / 2 - 0.025);
    const uMin = Math.max(0.05, along - halfW);
    const uMax = Math.min(len - 0.05, along + halfW);
    if (uMax - uMin < 0.12) continue;

    const rawBottom = it.kind === 'door' ? 0 : Math.max(0, it.position[1]);
    const yMin = rawBottom < 0.04 ? 0.002 : rawBottom + 0.02;
    const yMax = Math.min(wallHeight - 0.04, rawBottom + it.dimensions.height - 0.02);
    if (yMax - yMin < 0.12) continue;

    openings.push({ id: it.id, uMin, uMax, yMin, yMax });
  }

  // Sort left-to-right and merge/clamp any overlapping holes so THREE.Shape triangulation never fails
  openings.sort((a, b) => a.uMin - b.uMin);
  const safe: WallOpening[] = [];
  for (const op of openings) {
    const prev = safe[safe.length - 1];
    if (prev && op.uMin < prev.uMax + 0.04) {
      // Slightly trim overlap so holes remain cleanly disjoint
      const nextMin = prev.uMax + 0.04;
      if (op.uMax - nextMin >= 0.15) {
        safe.push({ ...op, uMin: nextMin });
      }
    } else {
      safe.push(op);
    }
  }
  return safe;
}

// Compute wall horizontal axis (+X in local WallMesh space) relative to seg.start -> seg.end
function buildWallShapeWithHoles(
  wallLen: number,
  wallHeight: number,
  segLen: number,
  openings: WallOpening[],
  flipU: boolean
): THREE.Shape {
  const halfTotal = wallLen / 2;
  const halfSeg = segLen / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-halfTotal, 0);
  shape.lineTo(halfTotal, 0);
  shape.lineTo(halfTotal, wallHeight);
  shape.lineTo(-halfTotal, wallHeight);
  shape.closePath();

  for (const op of openings) {
    // Map seg.start (0) .. seg.end (segLen) into local WallMesh X (-halfSeg .. +halfSeg)
    const x0 = flipU ? halfSeg - op.uMax : -halfSeg + op.uMin;
    const x1 = flipU ? halfSeg - op.uMin : -halfSeg + op.uMax;
    const hole = new THREE.Path();
    hole.moveTo(x0, op.yMin);
    hole.lineTo(x1, op.yMin);
    hole.lineTo(x1, op.yMax);
    hole.lineTo(x0, op.yMax);
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

interface WallMeshProps {
  segment: WallSegment;
  wallHeight: number;
  wallThickness: number;
  innerThickness: number;
  suppressSolidCore: boolean;
  color: string;
  openings: WallOpening[];
  baseWallpaperTexture: THREE.Texture | null;
  wallpaper: WallpaperConfig | null;
  applyWallpaper: boolean;
  cutawayWalls: boolean;
  highlighted: boolean;
  aoEnabled: boolean;
  aoIntensity: number;
  showCeiling: boolean;
  floorTexture: THREE.Texture;
  floorRoughness: number;
  isSharedInteriorWall?: boolean;
  exteriorStyle?: HouseExteriorWallStyle;
  exteriorCardinal?: 'N' | 'S' | 'E' | 'W';
  isExteriorSelected?: boolean;
  onExteriorFaceClick?: (cardinal: 'N' | 'S' | 'E' | 'W') => void;
  wallFadeMapRef?: React.MutableRefObject<Record<number, number>>;
  onHiddenWallsChange?: (wallIndex: number, hidden: boolean) => void;
  onWallClick?: (wallIndex: number, point: THREE.Vector3, segment: WallSegment) => void;
}

const WallMesh: React.FC<WallMeshProps> = ({
  segment,
  wallHeight,
  wallThickness,
  innerThickness,
  suppressSolidCore,
  color,
  openings,
  baseWallpaperTexture,
  wallpaper,
  applyWallpaper,
  cutawayWalls,
  highlighted,
  aoEnabled,
  aoIntensity,
  showCeiling,
  floorTexture,
  floorRoughness,
  isSharedInteriorWall = false,
  exteriorStyle,
  exteriorCardinal,
  isExteriorSelected = false,
  onExteriorFaceClick,
  wallFadeMapRef,
  onHiddenWallsChange,
  onWallClick,
}) => {
  const exteriorPBR = useMemo(() => {
    if (!exteriorStyle) return null;
    return createExteriorSidingPBR(exteriorStyle.style, exteriorStyle.color);
  }, [exteriorStyle?.style, exteriorStyle?.color]);
  useEffect(() => () => exteriorPBR?.dispose(), [exteriorPBR]);
  const aoTex = useMemo(() => getAoGradientTexture(), []);
  const groupRef = useRef<THREE.Group>(null);
  const solidGroupRef = useRef<THREE.Group>(null);
  const solidWallMeshRef = useRef<THREE.Mesh>(null);
  const curbMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const wallMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const wallpaperMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const baseboardsGroupRef = useRef<THREE.Group>(null);
  const aoGroupRef = useRef<THREE.Group>(null);
  const shadowHandle = useMemo(() => createFadingShadowDepthMaterial(), []);
  const { camera } = useThree();
  const fadeRef = useRef(1); // 1 = full visible wall, 0 = cut away
  const hiddenRef = useRef(false);
  const onHiddenRef = useRef(onHiddenWallsChange);
  onHiddenRef.current = onHiddenWallsChange;

  useEffect(() => {
    return () => {
      shadowHandle.dispose();
    };
  }, [shadowHandle]);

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

  // Determine which local Z face (+Z or -Z) points inward, and whether local +X aligns with seg.start->end
  const { localForwardZ, flipU } = useMemo(() => {
    const rotAxis = new THREE.Vector3(0, 1, 0);
    const localZ = new THREE.Vector3(0, 0, 1).applyAxisAngle(rotAxis, segment.angle);
    const dotZ = localZ.x * segment.normalX + localZ.z * segment.normalZ;

    const localX = new THREE.Vector3(1, 0, 0).applyAxisAngle(rotAxis, segment.angle);
    const segDirX = (segment.end.x - segment.start.x) / Math.max(0.001, segment.length);
    const segDirZ = (segment.end.y - segment.start.y) / Math.max(0.001, segment.length);
    const dotX = localX.x * segDirX + localX.z * segDirZ;

    return { localForwardZ: dotZ >= 0 ? 1 : -1, flipU: dotX < 0 };
  }, [segment.angle, segment.normalX, segment.normalZ, segment.start, segment.end, segment.length]);

  // Apply smooth opacity + fading Bayer-dithered shadow across ALL wall layers (zero React re-renders)
  const applyFade = (alpha: number) => {
    const clamped = Math.max(0, Math.min(1, alpha));
    const isFading = clamped < 0.992;
    const isFullyGone = clamped < 0.015;

    if (wallFadeMapRef) {
      wallFadeMapRef.current[segment.index] = clamped;
    }

    if (solidGroupRef.current) {
      solidGroupRef.current.visible = !isFullyGone;
    }

    // Drive smooth shadow fading directly on the wall's custom depth material
    shadowHandle.setAlpha(clamped);
    if (solidWallMeshRef.current) {
      solidWallMeshRef.current.castShadow = !isFullyGone;
      solidWallMeshRef.current.customDepthMaterial = isFading ? shadowHandle.material : undefined;
    }

    const syncStd = (mat: THREE.MeshStandardMaterial | null, baseOpacity = 1) => {
      if (!mat) return;
      const nextOpacity = baseOpacity * clamped;
      const needTrans = isFading;
      if (mat.transparent !== needTrans) {
        mat.transparent = needTrans;
        mat.needsUpdate = true;
      }
      mat.opacity = nextOpacity;
      mat.depthWrite = !isFading;
    };

    syncStd(wallMatRef.current, 1);
    syncStd(wallpaperMatRef.current, 1);

    if (baseboardsGroupRef.current) {
      baseboardsGroupRef.current.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
          syncStd(mesh.material, 1);
        }
      });
    }

    // Fade floor-wall & ceiling-wall AO crevice shading smoothly alongside the wall
    if (aoGroupRef.current) {
      aoGroupRef.current.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshBasicMaterial) {
          const baseOp =
            typeof mesh.userData.__aoBaseOpacity === 'number'
              ? mesh.userData.__aoBaseOpacity
              : mesh.material.opacity;
          mesh.userData.__aoBaseOpacity = baseOp;
          mesh.material.opacity = baseOp * clamped;
        }
      });
    }

    if (curbMatRef.current) {
      const curbAlpha = (1 - clamped) * 0.34;
      curbMatRef.current.opacity = curbAlpha;
      curbMatRef.current.visible = curbAlpha > 0.015;
    }
  };

  useFrame((_state, delta) => {
    let shouldHide = false;
    if (cutawayWalls) {
      const toCamX = camera.position.x - segment.midX;
      const toCamZ = camera.position.z - segment.midZ;
      const dist = Math.hypot(toCamX, toCamZ) || 1;
      // Normalized dot against inward wall normal: switches RIGHT at parallel!
      const ndot = (toCamX * segment.normalX + toCamZ * segment.normalZ) / dist;
      shouldHide = ndot < 0;
    }

    if (shouldHide !== hiddenRef.current) {
      hiddenRef.current = shouldHide;
      onHiddenRef.current?.(segment.index, shouldHide);
    }

    const target = shouldHide ? 0 : 1;
    const prev = fadeRef.current;
    if (Math.abs(target - prev) > 0.004) {
      // Asymmetric fade: brisk smooth fade-OUT (9.0 = 1.5x faster), crisp fast fade-IN (24.0)!
      const rate = target < prev ? 9.0 : 24.0;
      const t = 1 - Math.exp(-rate * Math.min(delta, 0.05));
      const next = prev + (target - prev) * t;
      fadeRef.current = Math.abs(target - next) < 0.008 ? target : next;
      applyFade(fadeRef.current);
    } else if (prev !== target) {
      fadeRef.current = target;
      applyFade(target);
    }
  });

  // Reset hidden state & fade map entry cleanly when component unmounts
  useEffect(() => {
    if (wallFadeMapRef) wallFadeMapRef.current[segment.index] = 1;
    return () => {
      if (wallFadeMapRef) wallFadeMapRef.current[segment.index] = 1;
      if (hiddenRef.current) {
        hiddenRef.current = false;
        onHiddenRef.current?.(segment.index, false);
      }
    };
  }, [segment.index, wallFadeMapRef]);

  // Exterior walls extend 1× innerThickness past each corner so adjacent rooms fuse seamlessly across shared walls
  // with ZERO strip showing through; shared interior walls stop inside the outer siding plane so their ends never poke out.
  const wallLen = isSharedInteriorWall
    ? segment.length + innerThickness * 0.9
    : segment.length + innerThickness * 2.02;
  const openingsKey = openings
    .map((o) => `${o.uMin.toFixed(2)},${o.uMax.toFixed(2)},${o.yMin.toFixed(2)},${o.yMax.toFixed(2)}`)
    .join('|');

  // Build real extruded structural wall geometry WITH true rectangular holes punched for doors & windows!
  const { wallExtrudeGeo, wallpaperShapeGeo, exteriorShapeGeo } = useMemo(() => {
    const solidShape = buildWallShapeWithHoles(wallLen, wallHeight, segment.length, openings, flipU);
    const ext = new THREE.ExtrudeGeometry(solidShape, {
      depth: wallThickness,
      bevelEnabled: false,
      curveSegments: 1,
    });
    // Center extruded depth symmetrically on Z=0 (-wallThickness/2 .. +wallThickness/2)
    ext.translate(0, 0, -wallThickness / 2);
    ext.computeVertexNormals();

    // Build matching interior wallpaper plane geometry with normalized 0..1 UVs & real cutouts!
    const wpShape = buildWallShapeWithHoles(segment.length, wallHeight, segment.length, openings, flipU);
    const wpGeo = new THREE.ShapeGeometry(wpShape);
    const pos = wpGeo.attributes.position;
    const uv = wpGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const u = (px + segment.length / 2) / Math.max(0.001, segment.length);
      const v = py / Math.max(0.001, wallHeight);
      uv.setXY(i, localForwardZ === 1 ? u : 1 - u, v);
    }
    uv.needsUpdate = true;

    // Build extended exterior siding plane geometry spanning past corners with metric UVs so rooms align seamlessly!
    const extShape = buildWallShapeWithHoles(wallLen, wallHeight, segment.length, openings, flipU);
    const extPlane = new THREE.ShapeGeometry(extShape);
    const ePos = extPlane.attributes.position;
    const eUv = extPlane.attributes.uv;
    for (let i = 0; i < ePos.count; i++) {
      eUv.setXY(i, (ePos.getX(i) + wallLen / 2) / 2.2, ePos.getY(i) / 2.2);
    }
    eUv.needsUpdate = true;

    return { wallExtrudeGeo: ext, wallpaperShapeGeo: wpGeo, exteriorShapeGeo: extPlane };
  }, [wallLen, wallHeight, segment.length, wallThickness, openingsKey, flipU, localForwardZ]);

  useEffect(() => {
    return () => {
      wallExtrudeGeo.dispose();
      wallpaperShapeGeo.dispose();
      exteriorShapeGeo.dispose();
    };
  }, [wallExtrudeGeo, wallpaperShapeGeo, exteriorShapeGeo]);

  // Split interior baseboard cleanly around door openings so no baseboard cuts across doorways!
  const baseboardRuns = useMemo(() => {
    const floorBlocks = openings
      .filter((o) => o.yMin < 0.12)
      .map((o) => ({
        x0: flipU ? segment.length / 2 - o.uMax : -segment.length / 2 + o.uMin,
        x1: flipU ? segment.length / 2 - o.uMin : -segment.length / 2 + o.uMax,
      }))
      .sort((a, b) => a.x0 - b.x0);

    const runs: Array<{ centerX: number; length: number }> = [];
    let cursor = -segment.length / 2;
    for (const blk of floorBlocks) {
      if (blk.x0 - cursor > 0.04) {
        runs.push({ centerX: (cursor + blk.x0) / 2, length: blk.x0 - cursor });
      }
      cursor = Math.max(cursor, blk.x1);
    }
    if (segment.length / 2 - cursor > 0.04) {
      runs.push({ centerX: (cursor + segment.length / 2) / 2, length: segment.length / 2 - cursor });
    }
    return runs;
  }, [segment.length, openingsKey, flipU]);

  return (
    <group
      ref={groupRef}
      position={[offsetX, 0, offsetZ]}
      rotation={[0, segment.angle, 0]}
      userData={{ isRoomWall: true, wallIndex: segment.index }}
    >
      {/* Subtle low architectural floor curb visible only while this wall is cut away */}
      <mesh position={[0, 0.045, 0]} receiveShadow>
        <boxGeometry args={[wallLen, 0.09, wallThickness]} />
        <meshStandardMaterial
          ref={curbMatRef}
          color="#475569"
          roughness={0.86}
          transparent
          opacity={0}
          depthWrite={false}
          visible={false}
        />
      </mesh>

      <group ref={solidGroupRef}>
        {/* Solid structural wall body (skipped when suppressed as secondary face of a merged shared wall) */}
        {!suppressSolidCore && (
          <mesh
            ref={solidWallMeshRef}
            geometry={wallExtrudeGeo}
            castShadow
            receiveShadow
            userData={{ isRoomWall: true, wallIndex: segment.index }}
            onClick={(e) => {
              if (!onWallClick) return;
              e.stopPropagation();
              onWallClick(segment.index, e.point.clone(), segment);
            }}
          >
            <meshStandardMaterial
              ref={wallMatRef}
              color={highlighted ? '#818cf8' : color}
              roughness={0.86}
              metalness={0.02}
            />
          </mesh>
        )}

        {/* When secondary core is suppressed in a merged shared wall, keep this room's painted interior face! */}
        {suppressSolidCore && !wallWallpaperTex && (
          <mesh
            geometry={wallpaperShapeGeo}
            position={[0, 0, localForwardZ * (wallThickness / 2 + 0.003)]}
            rotation={[0, localForwardZ === 1 ? 0 : Math.PI, 0]}
            receiveShadow
            userData={{ isRoomWall: true, wallIndex: segment.index }}
            onClick={(e) => {
              if (!onWallClick) return;
              e.stopPropagation();
              onWallClick(segment.index, e.point.clone(), segment);
            }}
          >
            <meshStandardMaterial
              ref={wallMatRef}
              color={highlighted ? '#818cf8' : color}
              roughness={0.86}
              metalness={0.02}
              side={THREE.DoubleSide}
            />
          </mesh>
        )}

        {/* Interior wallpaper plane (respects real door/window cutouts & exact per-wall UVs!) */}
        {wallWallpaperTex && (
          <mesh
            geometry={wallpaperShapeGeo}
            position={[0, 0, localForwardZ * (wallThickness / 2 + 0.0035)]}
            rotation={[0, localForwardZ === 1 ? 0 : Math.PI, 0]}
            receiveShadow
            userData={{ isRoomWall: true, wallIndex: segment.index }}
            onClick={(e) => {
              if (!onWallClick) return;
              e.stopPropagation();
              onWallClick(segment.index, e.point.clone(), segment);
            }}
          >
            <meshStandardMaterial
              ref={wallpaperMatRef}
              map={wallWallpaperTex}
              roughness={0.82}
              metalness={0.02}
              side={THREE.DoubleSide}
            />
          </mesh>
        )}

        {/* Exterior siding plane — strictly OUTWARD-FACING (FrontSide) with realistic PBR bump & roughness!
            Selected wall uses a crisp perimeter outline frame instead of tinting the whole wall color. */}
        {!suppressSolidCore && !isSharedInteriorWall && (exteriorStyle || onExteriorFaceClick) && (
          <group
            position={[0, 0, -localForwardZ * (wallThickness / 2 + 0.005)]}
            rotation={[0, localForwardZ === 1 ? Math.PI : 0, 0]}
          >
            <mesh
              geometry={exteriorShapeGeo}
              receiveShadow
              onClick={(e) => {
                if (onExteriorFaceClick && exteriorCardinal) {
                  e.stopPropagation();
                  onExteriorFaceClick(exteriorCardinal);
                }
              }}
            >
              <meshStandardMaterial
                color={exteriorPBR ? '#ffffff' : color}
                map={exteriorPBR?.map}
                bumpMap={exteriorPBR?.bumpMap}
                bumpScale={
                  exteriorStyle?.style === 'stone'
                    ? 0.065
                    : exteriorStyle?.style === 'brick'
                      ? 0.055
                      : exteriorStyle?.style === 'clapboard'
                        ? 0.045
                        : exteriorStyle?.style === 'modern_panel'
                          ? 0.03
                          : 0.018
                }
                roughnessMap={exteriorPBR?.roughnessMap}
                roughness={exteriorStyle?.style === 'modern_panel' ? 0.55 : 0.9}
                metalness={exteriorStyle?.style === 'modern_panel' ? 0.28 : 0.02}
                transparent={!exteriorStyle}
                opacity={!exteriorStyle ? 0.01 : 1}
                side={THREE.FrontSide}
              />
            </mesh>
            {isExteriorSelected && (
              <lineSegments position={[0, wallHeight / 2, 0.016]}>
                <edgesGeometry args={[new THREE.PlaneGeometry(wallLen + 0.01, wallHeight + 0.01)]} />
                <lineBasicMaterial color="#6366f1" />
              </lineSegments>
            )}
          </group>
        )}

        {/* Architectural Baseboard split cleanly around doorway cutouts */}
        <group ref={baseboardsGroupRef}>
          {baseboardRuns.map((run, idx) => (
            <mesh
              key={`bb-${idx}`}
              position={[run.centerX, 0.048, localForwardZ * (wallThickness / 2 + 0.008)]}
              receiveShadow
            >
              <boxGeometry args={[run.length, 0.096, 0.016]} />
              <meshStandardMaterial color="#f0ede8" roughness={0.55} />
            </mesh>
          ))}
        </group>

        {/* Seamless matching room floor running straight through every doorway's wall-thickness opening! */}
        {openings
          .filter((o) => o.yMin < 0.08)
          .map((o, oi) => {
            const x0 = flipU ? segment.length / 2 - o.uMax : -segment.length / 2 + o.uMin;
            const x1 = flipU ? segment.length / 2 - o.uMin : -segment.length / 2 + o.uMax;
            const dw = Math.max(0.1, x1 - x0);
            return (
              <mesh
                key={`door-fl-${o.id}-${oi}`}
                position={[(x0 + x1) / 2, 0.004, 0]}
                receiveShadow
              >
                <boxGeometry args={[dw + 0.04, 0.008, wallThickness + 0.06]} />
                <meshStandardMaterial map={floorTexture} roughness={floorRoughness} />
              </mesh>
            );
          })}

        {/* Architectural Ambient Occlusion (Floor-Wall & Ceiling-Wall Crevice Shading) */}
        {aoEnabled && aoIntensity > 0.02 && (
          <group ref={aoGroupRef}>
            {baseboardRuns.map((run, idx) => (
              <mesh
                key={`ao-b-${idx}`}
                position={[run.centerX, 0.24, localForwardZ * (wallThickness / 2 + 0.004)]}
                rotation={[0, localForwardZ === 1 ? 0 : Math.PI, 0]}
              >
                <planeGeometry args={[run.length, 0.42]} />
                <meshBasicMaterial
                  map={aoTex}
                  transparent
                  opacity={Math.min(0.85, aoIntensity * 0.48)}
                  depthWrite={false}
                />
              </mesh>
            ))}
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
          </group>
        )}
      </group>
    </group>
  );
};

export const RoomShell3D: React.FC<RoomShell3DProps> = ({
  room,
  items = [],
  cutawayWalls = true,
  highlightWallIndex = null,
  aoEnabled = true,
  aoIntensity = 0.75,
  extraOpeningsByWall,
  suppressedSpansByWall,
  sharedWallIndices,
  thicknessOverrideByWall,
  exteriorSiding,
  exteriorFaceStyles,
  selectedExteriorFace = null,
  roomRotationY = 0,
  trimColor,
  onExteriorFaceClick,
  ceilingAsSolidFloor = false,
  wallFadeMapRef,
  onHiddenWallsChange,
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
    shape.moveTo(room.points[0].x, -room.points[0].y);
    for (let i = 1; i < room.points.length; i++) {
      shape.lineTo(room.points[i].x, -room.points[i].y);
    }
    shape.closePath();

    const fg = new THREE.ShapeGeometry(shape);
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
          userData={{ isRoomFloor: true }}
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

      {/* Ceiling Slab (renders DoubleSide solid floor surface from above when editing an upper House floor!) */}
      {ceilingGeo && (room.showCeiling || ceilingAsSolidFloor) && (
        <mesh
          geometry={ceilingGeo}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, room.wallHeight, 0]}
          receiveShadow={ceilingAsSolidFloor}
        >
          <meshStandardMaterial
            color={room.ceilingColor}
            roughness={0.92}
            side={ceilingAsSolidFloor ? THREE.DoubleSide : THREE.FrontSide}
          />
        </mesh>
      )}

      {/* Corner Filler Posts — match room interior color inside, plus crisp exterior trim cap strictly on outer corners! */}
      {!cutawayWalls &&
        room.points.map((pt, idx) => {
          const prevSeg = segments[(idx - 1 + segments.length) % segments.length];
          const currSeg = segments[idx];
          if (!prevSeg || !currSeg) return null;
          const prevShared = Boolean(sharedWallIndices?.[prevSeg.index]);
          const currShared = Boolean(sharedWallIndices?.[currSeg.index]);
          // Sum inward normals: for a 90° corner this is (1,1), so subtracting wallThickness/2 lands dead-center inside the corner!
          const sumNx = prevSeg.normalX + currSeg.normalX;
          const sumNz = prevSeg.normalZ + currSeg.normalZ;
          if (Math.hypot(sumNx, sumNz) < 0.15) return null;
          const t = room.wallThickness;
          const ox = pt.x - sumNx * (t * 0.5);
          const oz = pt.y - sumNz * (t * 0.5);
          const interiorFillColor = room.wallColor;
          const isOuterCorner = !prevShared && !currShared;
          return (
            <group key={`corner-${idx}`}>
              <mesh position={[ox, room.wallHeight / 2, oz]} castShadow receiveShadow>
                <boxGeometry args={[t * 1.02, room.wallHeight, t * 1.02]} />
                <meshStandardMaterial color={interiorFillColor} roughness={0.86} />
              </mesh>
              {/* Crisp exterior corner trim board strictly on true outer corners of the house */}
              {isOuterCorner && trimColor && (
                <group
                  position={[
                    pt.x - sumNx * (t * 0.92),
                    room.wallHeight / 2,
                    pt.y - sumNz * (t * 0.92),
                  ]}
                >
                  <mesh castShadow receiveShadow>
                    <boxGeometry args={[0.11, room.wallHeight + 0.02, 0.11]} />
                    <meshStandardMaterial color={trimColor} roughness={0.46} metalness={0.06} />
                  </mesh>
                  {/* Subtle top cap & base plinth molding */}
                  <mesh position={[0, room.wallHeight / 2 - 0.04, 0]}>
                    <boxGeometry args={[0.13, 0.06, 0.13]} />
                    <meshStandardMaterial color={trimColor} roughness={0.42} metalness={0.08} />
                  </mesh>
                  <mesh position={[0, -room.wallHeight / 2 + 0.08, 0]}>
                    <boxGeometry args={[0.135, 0.16, 0.135]} />
                    <meshStandardMaterial color={trimColor} roughness={0.48} metalness={0.06} />
                  </mesh>
                </group>
              )}
            </group>
          );
        })}

      {/* Walls with Real Physical Door & Window Cutouts */}
      {segments.map((seg) => {
        const wallColor = room.wallAccentColors?.[seg.index] || room.wallColor;
        const applyWallpaper = Boolean(
          room.wallpaper &&
            (room.wallpaper.targetWalls === 'all' ||
              (Array.isArray(room.wallpaper.targetWalls) &&
                room.wallpaper.targetWalls.includes(seg.index)))
        );
        const extraOpenings = extraOpeningsByWall?.[seg.index] || [];
        const openings = findOpeningsForWall(
          seg,
          items,
          room.wallHeight,
          room.wallThickness,
          extraOpenings
        );
        const effThickness = thicknessOverrideByWall?.[seg.index] || room.wallThickness;
        const supSpans = suppressedSpansByWall?.[seg.index];
        const suppressSolidCore = Boolean(supSpans && supSpans.length > 0);
        const isSharedInteriorWall = Boolean(sharedWallIndices?.[seg.index]);
        // Outward normal rotated into TRUE WORLD SPACE ('N' | 'S' | 'E' | 'W') so rotated rooms map accurately!
        const localOutX = -seg.normalX;
        const localOutZ = -seg.normalZ;
        const rc = Math.cos(roomRotationY);
        const rs = Math.sin(roomRotationY);
        const outX = localOutX * rc + localOutZ * rs;
        const outZ = -localOutX * rs + localOutZ * rc;
        const cardinal: 'N' | 'S' | 'E' | 'W' =
          Math.abs(outZ) >= Math.abs(outX) ? (outZ < 0 ? 'N' : 'S') : outX > 0 ? 'E' : 'W';
        const resolvedExterior = !isSharedInteriorWall
          ? exteriorFaceStyles?.[cardinal] || exteriorSiding
          : undefined;
        return (
          <WallMesh
            key={seg.index}
            segment={seg}
            wallHeight={room.wallHeight}
            wallThickness={effThickness}
            innerThickness={room.wallThickness}
            suppressSolidCore={suppressSolidCore}
            isSharedInteriorWall={isSharedInteriorWall}
            color={wallColor}
            openings={openings}
            baseWallpaperTexture={wallpaperBaseTex}
            wallpaper={room.wallpaper}
            applyWallpaper={applyWallpaper}
            cutawayWalls={cutawayWalls}
            highlighted={highlightWallIndex === seg.index}
            aoEnabled={aoEnabled}
            aoIntensity={aoIntensity}
            showCeiling={room.showCeiling}
            floorTexture={floorTexture}
            floorRoughness={floorRoughness}
            exteriorStyle={resolvedExterior}
            exteriorCardinal={cardinal}
            isExteriorSelected={!isSharedInteriorWall && selectedExteriorFace === cardinal}
            onExteriorFaceClick={isSharedInteriorWall ? undefined : onExteriorFaceClick}
            wallFadeMapRef={wallFadeMapRef}
            onHiddenWallsChange={onHiddenWallsChange}
            onWallClick={onWallClick}
          />
        );
      })}
    </group>
  );
};
