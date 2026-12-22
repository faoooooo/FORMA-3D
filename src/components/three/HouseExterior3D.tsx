import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import type {
  ExteriorSidingStyle,
  HouseOutdoorItem,
  HouseRoofConfig,
  ScenerySeason,
} from '../../../shared/types';
import {
  createDisplacedFoliageGeo,
  createExteriorSidingPBR,
  createRoofPBR,
} from '../../lib/architecturalPBR';
import { RealisticTreeGLB } from './RealisticTreeGLB';

/**
 * Legacy helper kept for compatibility — returns albedo texture from the PBR set.
 */
export function createExteriorSidingTexture(
  style: ExteriorSidingStyle,
  hexColor: string
): THREE.CanvasTexture | null {
  if (style === 'smooth') return null;
  const set = createExteriorSidingPBR(style, hexColor);
  set.bumpMap.dispose();
  set.roughnessMap.dispose();
  return set.map;
}

/**
 * Renders a realistic architectural roof with PBR shingles/membrane, ridge cap,
 * molded fascia & soffits, gutters, gable rake trim, and exact wall-intersection cutoffs.
 */
export const HouseRoofMesh: React.FC<{
  roof: HouseRoofConfig;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  baseY: number;
  clippedSides?: { N: boolean; S: boolean; E: boolean; W: boolean };
  boundsAlreadyIncludesOverhang?: boolean;
  snowCover?: boolean;
}> = ({
  roof,
  bounds,
  baseY,
  clippedSides = { N: false, S: false, E: false, W: false },
  boundsAlreadyIncludesOverhang = false,
  snowCover = false,
}) => {
  const over = boundsAlreadyIncludesOverhang ? 0 : (roof.overhang ?? 0.36);
  const w = Math.max(0.8, bounds.maxX - bounds.minX + over * 2);
  const d = Math.max(0.8, bounds.maxZ - bounds.minZ + over * 2);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const h = roof.height ?? Math.min(2.55, Math.max(1.15, Math.min(w, d) * 0.34));
  const trimCol = roof.trimColor || '#ece8e0';

  const roofPBR = useMemo(() => createRoofPBR(roof.style, roof.color), [roof.style, roof.color]);
  useEffect(() => () => roofPBR.dispose(), [roofPBR]);

  // Properly UV-mapped sloped gable deck geometries (metric tiling!) + triangular gable end walls
  const gableGeos = useMemo(() => {
    const slopeLen = Math.hypot(d / 2, h);
    const slopeAngle = Math.atan2(h, d / 2);

    const makeSlopeGeo = () => {
      const g = new THREE.BoxGeometry(w, 0.08, slopeLen + 0.06);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * Math.max(1, w / 1.8), uv.getY(i) * Math.max(1, slopeLen / 1.8));
      }
      uv.needsUpdate = true;
      return g;
    };

    const endShape = new THREE.Shape();
    endShape.moveTo(-d / 2 + 0.04, 0);
    endShape.lineTo(d / 2 - 0.04, 0);
    endShape.lineTo(0, h - 0.02);
    endShape.closePath();
    const endGeo = new THREE.ShapeGeometry(endShape);

    return { slopeGeo: makeSlopeGeo(), endGeo, slopeLen, slopeAngle };
  }, [w, d, h]);

  // Properly UV-mapped 4-sided pyramid hip roof geometry
  const hipGeo = useMemo(() => {
    const hw = w / 2;
    const hd = d / 2;
    const ridgeHalf = Math.max(0, (w - d) / 2);
    const verts: number[] = [];
    const uvs: number[] = [];

    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      const lenU = Math.max(0.5, a.distanceTo(b));
      const hV = Math.max(0.5, c.distanceTo(a.clone().lerp(b, 0.5)));
      uvs.push(0, 0, lenU / 1.8, 0, lenU / 3.6, hV / 1.8);
    };

    const fl = new THREE.Vector3(-hw, 0, hd);
    const fr = new THREE.Vector3(hw, 0, hd);
    const br = new THREE.Vector3(hw, 0, -hd);
    const bl = new THREE.Vector3(-hw, 0, -hd);
    const rl = new THREE.Vector3(-ridgeHalf, h, 0);
    const rr = new THREE.Vector3(ridgeHalf, h, 0);

    if (w >= d) {
      // South face (+Z)
      pushTri(fl, fr, rr);
      pushTri(fl, rr, rl);
      // North face (-Z)
      pushTri(br, bl, rl);
      pushTri(br, rl, rr);
      // West hip (-X)
      pushTri(bl, fl, rl);
      // East hip (+X)
      pushTri(fr, br, rr);
    } else {
      const zRidge = Math.max(0, (d - w) / 2);
      const rn = new THREE.Vector3(0, h, -zRidge);
      const rs = new THREE.Vector3(0, h, zRidge);
      pushTri(fr, br, rn);
      pushTri(fr, rn, rs);
      pushTri(bl, fl, rs);
      pushTri(bl, rs, rn);
      pushTri(fl, fr, rs);
      pushTri(br, bl, rn);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    return g;
  }, [w, d, h]);

  useEffect(() => {
    return () => {
      gableGeos.slopeGeo.dispose();
      gableGeos.endGeo.dispose();
      hipGeo.dispose();
    };
  }, [gableGeos, hipGeo]);

  // Flat membrane roof with stepped coping cap, gravel ballast texture, and wall flashing on clipped sides
  if (roof.style === 'flat') {
    const rimH = 0.16;
    const rimT = 0.12;
    return (
      <group position={[cx, baseY, cz]}>
        {/* Structural deck + soffit */}
        <mesh position={[0, 0.11, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, 0.22, d]} />
          <meshStandardMaterial
            map={roofPBR.map}
            bumpMap={roofPBR.bumpMap}
            bumpScale={0.02}
            roughnessMap={roofPBR.roughnessMap}
            roughness={0.86}
          />
        </mesh>
        {snowCover && (
          <mesh position={[0, 0.26, 0]} receiveShadow>
            <boxGeometry args={[w - 0.18, 0.11, d - 0.18]} />
            <meshStandardMaterial color="#f2f6fb" roughness={0.82} />
          </mesh>
        )}
        {/* Stepped fascia band */}
        <mesh position={[0, 0.08, 0]} receiveShadow>
          <boxGeometry args={[w + 0.02, 0.14, d + 0.02]} />
          <meshStandardMaterial color={trimCol} roughness={0.5} metalness={0.08} />
        </mesh>
        {/* Parapet coping caps (skip overhanging lip on sides flush against a higher wall, add flashing!) */}
        {[
          { side: 'N' as const, pos: [0, 0.26, -d / 2 + rimT / 2] as [number, number, number], size: [w + 0.04, rimH, rimT] as [number, number, number] },
          { side: 'S' as const, pos: [0, 0.26, d / 2 - rimT / 2] as [number, number, number], size: [w + 0.04, rimH, rimT] as [number, number, number] },
          { side: 'W' as const, pos: [-w / 2 + rimT / 2, 0.26, 0] as [number, number, number], size: [rimT, rimH, d] as [number, number, number] },
          { side: 'E' as const, pos: [w / 2 - rimT / 2, 0.26, 0] as [number, number, number], size: [rimT, rimH, d] as [number, number, number] },
        ].map((p) => (
          <mesh key={p.side} position={p.pos} castShadow receiveShadow>
            <boxGeometry args={p.size} />
            <meshStandardMaterial
              color={clippedSides[p.side] ? '#272b33' : trimCol}
              roughness={clippedSides[p.side] ? 0.35 : 0.48}
              metalness={clippedSides[p.side] ? 0.65 : 0.08}
            />
          </mesh>
        ))}
      </group>
    );
  }

  // Architectural hip roof with UV-mapped shingles, soffit cornice, fascia trim, and metal ridge cap
  if (roof.style === 'hip') {
    const ridgeLen = Math.max(0.15, Math.abs(w - d));
    const ridgeAlongX = w >= d;
    return (
      <group position={[cx, baseY, cz]}>
        {/* Soffit underside + fascia board */}
        <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, 0.14, d]} />
          <meshStandardMaterial color={trimCol} roughness={0.48} metalness={0.06} />
        </mesh>
        {/* Crisp upper crown molding lip */}
        <mesh position={[0, 0.105, 0]} receiveShadow>
          <boxGeometry args={[w + 0.04, 0.04, d + 0.04]} />
          <meshStandardMaterial color={trimCol} roughness={0.44} metalness={0.1} />
        </mesh>
        {/* Sloped shingled hip planes */}
        <mesh geometry={hipGeo} position={[0, 0.1, 0]} castShadow receiveShadow>
          <meshStandardMaterial
            map={roofPBR.map}
            bumpMap={roofPBR.bumpMap}
            bumpScale={0.045}
            roughnessMap={roofPBR.roughnessMap}
            roughness={0.86}
            metalness={0.04}
            side={THREE.DoubleSide}
          />
        </mesh>
        {snowCover && (
          <mesh geometry={hipGeo} position={[0, 0.175, 0]} scale={[0.995, 1, 0.995]} receiveShadow>
            <meshStandardMaterial color="#f2f6fb" roughness={0.82} side={THREE.DoubleSide} />
          </mesh>
        )}
        {/* Ridge cap beam */}
        <mesh position={[0, h + 0.12, 0]} castShadow>
          <boxGeometry args={ridgeAlongX ? [ridgeLen + 0.18, 0.1, 0.18] : [0.18, 0.1, ridgeLen + 0.18]} />
          <meshStandardMaterial color={roof.color} roughness={0.74} metalness={0.12} />
        </mesh>
        {/* Subtle eave gutters on unclipped sides */}
        {!clippedSides.S && (
          <mesh position={[0, 0.01, d / 2 + 0.045]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, w + 0.04, 10, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color="#343840" roughness={0.38} metalness={0.62} />
          </mesh>
        )}
        {!clippedSides.N && (
          <mesh position={[0, 0.01, -d / 2 - 0.045]} rotation={[0, Math.PI, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, w + 0.04, 10, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color="#343840" roughness={0.38} metalness={0.62} />
          </mesh>
        )}
      </group>
    );
  }

  // Architectural Gable Roof with dual UV-mapped shingle slopes, solid gable end walls,
  // molded fascia/soffit, rake trim boards, ridge cap, gutters & wall step-flashing on clipped sides!
  const { slopeGeo, endGeo, slopeLen, slopeAngle } = gableGeos;
  return (
    <group position={[cx, baseY, cz]}>
      {/* Stepped soffit + fascia cornice */}
      <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.13, d]} />
        <meshStandardMaterial color={trimCol} roughness={0.48} metalness={0.06} />
      </mesh>
      <mesh position={[0, 0.09, 0]} receiveShadow>
        <boxGeometry args={[w + 0.03, 0.04, d + 0.03]} />
        <meshStandardMaterial color={trimCol} roughness={0.44} metalness={0.08} />
      </mesh>

      {/* Solid triangular gable end walls (West & East) */}
      <mesh
        geometry={endGeo}
        position={[-w / 2 + 0.04, 0.08, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={trimCol} roughness={0.72} side={THREE.DoubleSide} />
      </mesh>
      <mesh
        geometry={endGeo}
        position={[w / 2 - 0.04, 0.08, 0]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={trimCol} roughness={0.72} side={THREE.DoubleSide} />
      </mesh>

      {/* South (+Z) shingle slope */}
      <mesh
        geometry={slopeGeo}
        position={[0, h / 2 + 0.1, d / 4]}
        rotation={[slopeAngle, 0, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          map={roofPBR.map}
          bumpMap={roofPBR.bumpMap}
          bumpScale={0.05}
          roughnessMap={roofPBR.roughnessMap}
          roughness={0.85}
          metalness={0.04}
        />
      </mesh>
      {snowCover && (
        <mesh
          geometry={slopeGeo}
          position={[0, h / 2 + 0.165, d / 4]}
          rotation={[slopeAngle, 0, 0]}
          scale={[0.995, 1.05, 0.99]}
          receiveShadow
        >
          <meshStandardMaterial color="#f2f6fb" roughness={0.82} />
        </mesh>
      )}

      {/* North (-Z) shingle slope */}
      <mesh
        geometry={slopeGeo}
        position={[0, h / 2 + 0.1, -d / 4]}
        rotation={[-slopeAngle, 0, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          map={roofPBR.map}
          bumpMap={roofPBR.bumpMap}
          bumpScale={0.05}
          roughnessMap={roofPBR.roughnessMap}
          roughness={0.85}
          metalness={0.04}
        />
      </mesh>
      {snowCover && (
        <mesh
          geometry={slopeGeo}
          position={[0, h / 2 + 0.165, -d / 4]}
          rotation={[-slopeAngle, 0, 0]}
          scale={[0.995, 1.05, 0.99]}
          receiveShadow
        >
          <meshStandardMaterial color="#f2f6fb" roughness={0.82} />
        </mesh>
      )}

      {/* Crisp gable rake trim boards on unclipped ends (or dark flashing on clipped ends!) */}
      {(['W', 'E'] as const).map((side) => {
        const x = side === 'W' ? -w / 2 : w / 2;
        const isClip = clippedSides[side];
        const col = isClip ? '#252932' : trimCol;
        return (
          <group key={side} position={[x, 0, 0]}>
            <mesh position={[0, h / 2 + 0.1, d / 4]} rotation={[slopeAngle, 0, 0]} castShadow>
              <boxGeometry args={[isClip ? 0.05 : 0.09, 0.13, slopeLen + 0.1]} />
              <meshStandardMaterial color={col} roughness={isClip ? 0.35 : 0.46} metalness={isClip ? 0.65 : 0.06} />
            </mesh>
            <mesh position={[0, h / 2 + 0.1, -d / 4]} rotation={[-slopeAngle, 0, 0]} castShadow>
              <boxGeometry args={[isClip ? 0.05 : 0.09, 0.13, slopeLen + 0.1]} />
              <meshStandardMaterial color={col} roughness={isClip ? 0.35 : 0.46} metalness={isClip ? 0.65 : 0.06} />
            </mesh>
          </group>
        );
      })}

      {/* Raised ridge cap along the peak */}
      <mesh position={[0, h + 0.13, 0]} castShadow>
        <boxGeometry args={[w + 0.06, 0.1, 0.22]} />
        <meshStandardMaterial color={roof.color} roughness={0.72} metalness={0.14} />
      </mesh>

      {/* Half-round rain gutters on unclipped eaves */}
      {!clippedSides.S && (
        <mesh position={[0, 0.0, d / 2 + 0.045]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.042, 0.042, w + 0.04, 10, 1, false, 0, Math.PI]} />
          <meshStandardMaterial color="#32363e" roughness={0.38} metalness={0.62} />
        </mesh>
      )}
      {!clippedSides.N && (
        <mesh position={[0, 0.0, -d / 2 - 0.045]} rotation={[0, Math.PI, Math.PI / 2]}>
          <cylinderGeometry args={[0.042, 0.042, w + 0.04, 10, 1, false, 0, Math.PI]} />
          <meshStandardMaterial color="#32363e" roughness={0.38} metalness={0.62} />
        </mesh>
      )}
    </group>
  );
};

const FOLIAGE_GEOS: THREE.BufferGeometry[] = [];
function getFoliageGeo(idx: number) {
  if (FOLIAGE_GEOS.length === 0) {
    for (let i = 0; i < 4; i++) FOLIAGE_GEOS.push(createDisplacedFoliageGeo(i * 2.3 + 1));
  }
  return FOLIAGE_GEOS[idx % FOLIAGE_GEOS.length];
}

/**
 * Renders House-only outdoor & scenery items (fencing, patio decks, walkways, real GLB trees & hedges, pergolas).
 */
export const HouseOutdoorMesh: React.FC<{
  item: HouseOutdoorItem;
  selected?: boolean;
  season?: ScenerySeason;
}> = ({ item, selected = false, season = 'summer' }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const c1 = item.color;
  const c2 = item.secondaryColor || '#5c4632';

  return (
    <group>
      {item.subtype === 'wood_fence' && (
        <group>
          {Array.from({ length: Math.max(4, Math.floor(w / 0.18)) }).map((_, i, arr) => {
            const x = -w / 2 + 0.09 + (i * (w - 0.18)) / Math.max(1, arr.length - 1);
            return (
              <mesh key={i} position={[x, h / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.14, h, 0.035]} />
                <meshStandardMaterial color={c1} roughness={0.84} />
              </mesh>
            );
          })}
          {[-w / 2 + 0.05, w / 2 - 0.05].map((px, i) => (
            <mesh key={i} position={[px, h / 2, 0]} castShadow>
              <boxGeometry args={[0.1, h + 0.08, 0.1]} />
              <meshStandardMaterial color={c2} roughness={0.8} />
            </mesh>
          ))}
        </group>
      )}

      {item.subtype === 'slat_fence' && (
        <group>
          {Array.from({ length: Math.max(5, Math.floor(h / 0.16)) }).map((_, i, arr) => {
            const y = 0.12 + (i * (h - 0.18)) / Math.max(1, arr.length - 1);
            return (
              <mesh key={i} position={[0, y, 0]} castShadow receiveShadow>
                <boxGeometry args={[w, 0.1, 0.03]} />
                <meshStandardMaterial color={c2} roughness={0.72} />
              </mesh>
            );
          })}
          {[-w / 2 + 0.04, 0, w / 2 - 0.04].map((px, i) => (
            <mesh key={i} position={[px, h / 2, 0]} castShadow>
              <boxGeometry args={[0.075, h + 0.05, 0.075]} />
              <meshStandardMaterial color={c1} roughness={0.4} metalness={0.6} />
            </mesh>
          ))}
        </group>
      )}

      {item.subtype === 'patio_deck' && (
        <group>
          <mesh position={[0, h / 2, 0]} receiveShadow castShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={c1} roughness={0.8} />
          </mesh>
          {Array.from({ length: Math.max(4, Math.floor(d / 0.28)) }).map((_, i, arr) => (
            <mesh key={i} position={[0, h + 0.002, -d / 2 + 0.14 + (i * (d - 0.28)) / Math.max(1, arr.length - 1)]}>
              <boxGeometry args={[w, 0.006, 0.015]} />
              <meshStandardMaterial color={c2} roughness={0.9} />
            </mesh>
          ))}
        </group>
      )}

      {item.subtype === 'pathway' && (
        <group>
          {Array.from({ length: Math.max(3, Math.floor(d / 0.65)) }).map((_, i, arr) => (
            <RoundedBox
              key={i}
              args={[w * 0.92, h, 0.5]}
              radius={0.02}
              position={[0, h / 2, -d / 2 + 0.3 + (i * (d - 0.6)) / Math.max(1, arr.length - 1)]}
              receiveShadow
            >
              <meshStandardMaterial color={c1} roughness={0.88} />
            </RoundedBox>
          ))}
        </group>
      )}

      {item.subtype === 'tree' && (
        <RealisticTreeGLB
          species="tree_5"
          targetHeight={Math.max(4.5, h * 1.45)}
          season={season}
          autumnTone="orange"
          tintHex={c1}
          castShadow
          receiveShadow
        />
      )}

      {item.subtype === 'hedge' && (
        <group>
          {Array.from({ length: Math.max(2, Math.round(w / 1.15)) }).map((_, i, arr) => {
            const hx = -w / 2 + 0.55 + (i * Math.max(0, w - 1.1)) / Math.max(1, arr.length - 1);
            return (
              <group key={i} position={[hx, 0, 0]} rotation={[0, i * 1.7, 0]}>
                <RealisticTreeGLB
                  species="bush"
                  targetHeight={Math.max(1.1, h * 1.1)}
                  season={season}
                  autumnTone="amber"
                  tintHex={c1}
                  castShadow
                  receiveShadow
                />
              </group>
            );
          })}
        </group>
      )}

      {item.subtype === 'pergola' && (
        <group>
          {[-w / 2 + 0.12, w / 2 - 0.12].map((px) =>
            [-d / 2 + 0.12, d / 2 - 0.12].map((pz) => (
              <mesh key={`${px}${pz}`} position={[px, h / 2, pz]} castShadow receiveShadow>
                <boxGeometry args={[0.14, h, 0.14]} />
                <meshStandardMaterial color={c1} roughness={0.76} />
              </mesh>
            ))
          )}
          {[-d / 2 + 0.12, d / 2 - 0.12].map((pz, i) => (
            <mesh key={i} position={[0, h - 0.12, pz]} castShadow>
              <boxGeometry args={[w + 0.3, 0.18, 0.12]} />
              <meshStandardMaterial color={c1} roughness={0.76} />
            </mesh>
          ))}
          {Array.from({ length: Math.max(5, Math.floor(w / 0.38)) }).map((_, i, arr) => (
            <mesh key={i} position={[-w / 2 + 0.12 + (i * (w - 0.24)) / Math.max(1, arr.length - 1), h + 0.02, 0]} castShadow>
              <boxGeometry args={[0.07, 0.12, d + 0.35]} />
              <meshStandardMaterial color={c1} roughness={0.76} />
            </mesh>
          ))}
        </group>
      )}

      {item.subtype === 'planter_box' && (
        <group>
          <RoundedBox args={[w, h * 0.72, d]} radius={0.02} position={[0, h * 0.36, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.82} />
          </RoundedBox>
          <mesh
            geometry={getFoliageGeo(2)}
            position={[0, h * 0.85, 0]}
            scale={[w * 0.48, h * 0.34, d * 0.46]}
            castShadow
          >
            <meshStandardMaterial color={c2} roughness={0.92} />
          </mesh>
        </group>
      )}

      {selected && (
        <lineSegments position={[0, h / 2, 0]}>
          <edgesGeometry args={[new THREE.BoxGeometry(w + 0.1, h + 0.1, d + 0.1)]} />
          <lineBasicMaterial color="#6366f1" />
        </lineSegments>
      )}
    </group>
  );
};
