import React from 'react';
import { RoundedBox } from '@react-three/drei';
import type { RoomItem } from '../../../shared/types';

/**
 * Clean architectural 3D models for all generic Build catalog essentials
 * (Bedroom, Living, Kitchen, Dining, Bath, Office & Architecture staples).
 * Returns null if the subtype is handled directly in ArchitecturalItems3D.
 */
export const CatalogEssentialMesh: React.FC<{ item: RoomItem }> = ({ item }) => {
  const { width: w, height: h, depth: d } = item.dimensions;
  const c1 = item.color || '#cfc7bb';
  const c2 = item.secondaryColor || '#3c3a37';

  switch (item.subtype) {
    case 'pillar':
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={c1} roughness={0.78} />
          </mesh>
          <mesh position={[0, 0.06, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.05, 0.12, d + 0.05]} />
            <meshStandardMaterial color={c1} roughness={0.7} />
          </mesh>
          <mesh position={[0, h - 0.06, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.05, 0.12, d + 0.05]} />
            <meshStandardMaterial color={c1} roughness={0.7} />
          </mesh>
        </group>
      );

    case 'staircase': {
      const steps = 12;
      const stepH = h / steps;
      const stepD = d / steps;
      return (
        <group>
          {Array.from({ length: steps }).map((_, i) => (
            <group key={i}>
              <mesh
                position={[0, stepH * i + stepH / 2, -d / 2 + stepD * i + stepD / 2]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[w, stepH, stepD + 0.015]} />
                <meshStandardMaterial color={c1} roughness={0.6} />
              </mesh>
            </group>
          ))}
          {/* Sleek steel handrails on both sides */}
          {[-1, 1].map((s) => (
            <group key={s}>
              <mesh position={[s * (w / 2 - 0.025), 0.45, -d / 2 + 0.12]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.9, 10]} />
                <meshStandardMaterial color={c2} roughness={0.35} metalness={0.75} />
              </mesh>
              <mesh position={[s * (w / 2 - 0.025), h + 0.45, d / 2 - 0.12]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.9, 10]} />
                <meshStandardMaterial color={c2} roughness={0.35} metalness={0.75} />
              </mesh>
              <mesh
                position={[s * (w / 2 - 0.025), h / 2 + 0.85, 0]}
                rotation={[Math.atan2(h, d), 0, 0]}
                castShadow
              >
                <boxGeometry args={[0.036, 0.04, Math.hypot(d, h)]} />
                <meshStandardMaterial color={c2} roughness={0.35} metalness={0.75} />
              </mesh>
            </group>
          ))}
        </group>
      );
    }

    case 'fireplace':
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={c1} roughness={0.8} />
          </mesh>
          <RoundedBox args={[w + 0.12, 0.08, d + 0.08]} radius={0.01} position={[0, h - 0.04, 0.02]} castShadow>
            <meshStandardMaterial color={c1} roughness={0.62} />
          </RoundedBox>
          <mesh position={[0, 0.05, 0.05]} receiveShadow>
            <boxGeometry args={[w + 0.1, 0.1, d + 0.12]} />
            <meshStandardMaterial color={c2} roughness={0.7} />
          </mesh>
          {/* Dark firebox */}
          <mesh position={[0, h * 0.4, d / 2 - 0.06]}>
            <boxGeometry args={[w * 0.62, h * 0.56, 0.16]} />
            <meshStandardMaterial color="#18181b" roughness={0.92} />
          </mesh>
          {/* Subtle warm ember glow */}
          <mesh position={[0, 0.16, d / 2 - 0.09]}>
            <boxGeometry args={[w * 0.4, 0.06, 0.08]} />
            <meshStandardMaterial color="#ea580c" emissive="#f97316" emissiveIntensity={0.85} />
          </mesh>
        </group>
      );

    case 'sofa_basic':
    case 'armchair_basic': {
      const legH = 0.11;
      const baseH = 0.24;
      const armW = item.subtype === 'armchair_basic' ? 0.11 : 0.14;
      const seatCount = item.subtype === 'armchair_basic' ? 1 : 3;
      const seatW = (w - armW * 2 - 0.02) / seatCount;
      return (
        <group>
          {/* Legs */}
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <mesh key={`${sx}${sz}`} position={[sx * (w / 2 - 0.09), legH / 2, sz * (d / 2 - 0.09)]} castShadow>
                <cylinderGeometry args={[0.022, 0.015, legH, 10]} />
                <meshStandardMaterial color={c2} roughness={0.5} />
              </mesh>
            ))
          )}
          {/* Deck */}
          <RoundedBox args={[w, baseH, d]} radius={0.03} position={[0, legH + baseH / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.88} />
          </RoundedBox>
          {/* Arms */}
          {[-1, 1].map((s) => (
            <RoundedBox
              key={s}
              args={[armW, h * 0.56, d]}
              radius={0.03}
              position={[s * (w / 2 - armW / 2), legH + h * 0.28, 0]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color={c1} roughness={0.88} />
            </RoundedBox>
          ))}
          {/* Backrest */}
          <RoundedBox
            args={[w - 0.04, h * 0.65, d * 0.24]}
            radius={0.04}
            position={[0, legH + h * 0.52, -d / 2 + d * 0.12]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={c1} roughness={0.88} />
          </RoundedBox>
          {/* Seat cushions */}
          {Array.from({ length: seatCount }).map((_, i) => (
            <RoundedBox
              key={i}
              args={[seatW - 0.015, 0.13, d * 0.72]}
              radius={0.035}
              position={[
                -w / 2 + armW + 0.01 + seatW * i + seatW / 2,
                legH + baseH + 0.06,
                d * 0.1,
              ]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color={c1} roughness={0.9} />
            </RoundedBox>
          ))}
        </group>
      );
    }

    case 'coffee_table_basic':
    case 'side_table':
    case 'dining_table':
    case 'desk':
      return (
        <group>
          <RoundedBox args={[w, 0.045, d]} radius={0.008} position={[0, h - 0.022, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.5} />
          </RoundedBox>
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <mesh
                key={`${sx}${sz}`}
                position={[sx * (w / 2 - 0.06), (h - 0.045) / 2, sz * (d / 2 - 0.06)]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[0.048, h - 0.045, 0.048]} />
                <meshStandardMaterial color={c2} roughness={0.42} metalness={0.3} />
              </mesh>
            ))
          )}
          {item.subtype === 'coffee_table_basic' && (
            <mesh position={[0, h * 0.34, 0]} receiveShadow>
              <boxGeometry args={[w - 0.14, 0.025, d - 0.14]} />
              <meshStandardMaterial color={c1} roughness={0.55} />
            </mesh>
          )}
        </group>
      );

    case 'round_table':
      return (
        <group>
          <mesh position={[0, h - 0.022, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[w / 2, w / 2, 0.044, 32]} />
            <meshStandardMaterial color={c1} roughness={0.5} />
          </mesh>
          <mesh position={[0, (h - 0.044) / 2, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.08, h - 0.044, 18]} />
            <meshStandardMaterial color={c2} roughness={0.42} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.018, 0]} receiveShadow>
            <cylinderGeometry args={[w * 0.28, w * 0.3, 0.036, 24]} />
            <meshStandardMaterial color={c2} roughness={0.42} metalness={0.4} />
          </mesh>
        </group>
      );

    case 'dining_chair':
    case 'office_chair': {
      const seatY = h * 0.54;
      return (
        <group>
          <RoundedBox args={[w, 0.055, d * 0.88]} radius={0.02} position={[0, seatY, 0.02]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.75} />
          </RoundedBox>
          <RoundedBox args={[w * 0.96, h - seatY, 0.055]} radius={0.02} position={[0, seatY + (h - seatY) / 2, -d / 2 + 0.05]} castShadow>
            <meshStandardMaterial color={c1} roughness={0.75} />
          </RoundedBox>
          {item.subtype === 'office_chair' ? (
            <>
              <mesh position={[0, seatY / 2, 0]} castShadow>
                <cylinderGeometry args={[0.026, 0.026, seatY - 0.06, 12]} />
                <meshStandardMaterial color={c2} roughness={0.3} metalness={0.8} />
              </mesh>
              {[0, 1, 2, 3, 4].map((i) => {
                const a = (i / 5) * Math.PI * 2;
                return (
                  <mesh key={i} position={[Math.cos(a) * 0.14, 0.04, Math.sin(a) * 0.14]} rotation={[0, -a, 0]}>
                    <boxGeometry args={[0.28, 0.028, 0.03]} />
                    <meshStandardMaterial color={c2} roughness={0.3} metalness={0.8} />
                  </mesh>
                );
              })}
            </>
          ) : (
            [-1, 1].map((sx) =>
              [-1, 1].map((sz) => (
                <mesh key={`${sx}${sz}`} position={[sx * (w / 2 - 0.04), seatY / 2, sz * (d / 2 - 0.06)]} castShadow>
                  <cylinderGeometry args={[0.018, 0.014, seatY, 10]} />
                  <meshStandardMaterial color={c2} roughness={0.55} />
                </mesh>
              ))
            )
          )}
        </group>
      );
    }

    case 'bar_stool':
      return (
        <group>
          <mesh position={[0, h - 0.03, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[w / 2, w / 2, 0.06, 22]} />
            <meshStandardMaterial color={c1} roughness={0.62} />
          </mesh>
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <mesh key={`${sx}${sz}`} position={[sx * (w * 0.28), (h - 0.05) / 2, sz * (d * 0.28)]} castShadow>
                <cylinderGeometry args={[0.014, 0.012, h - 0.05, 8]} />
                <meshStandardMaterial color={c2} roughness={0.38} metalness={0.68} />
              </mesh>
            ))
          )}
          <mesh position={[0, h * 0.28, 0]}>
            <torusGeometry args={[w * 0.36, 0.01, 8, 20]} />
            <meshStandardMaterial color={c2} roughness={0.38} metalness={0.68} />
          </mesh>
        </group>
      );

    case 'media_console':
    case 'dresser':
    case 'nightstand':
    case 'wardrobe':
      return (
        <group>
          <RoundedBox args={[w, h - 0.08, d]} radius={0.01} position={[0, 0.08 + (h - 0.08) / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.58} />
          </RoundedBox>
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <mesh key={`${sx}${sz}`} position={[sx * (w / 2 - 0.07), 0.04, sz * (d / 2 - 0.07)]} castShadow>
                <cylinderGeometry args={[0.02, 0.015, 0.08, 10]} />
                <meshStandardMaterial color={c2} roughness={0.4} metalness={0.6} />
              </mesh>
            ))
          )}
          {/* Subtle drawer / door seams */}
          {[0.32, 0.62].map((f, i) => (
            <mesh key={i} position={[0, 0.08 + (h - 0.08) * f, d / 2 + 0.004]}>
              <boxGeometry args={[w - 0.06, 0.006, 0.004]} />
              <meshStandardMaterial color={c2} roughness={0.4} />
            </mesh>
          ))}
        </group>
      );

    case 'bookshelf':
      return (
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * (w / 2 - 0.02), h / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.036, h, d]} />
              <meshStandardMaterial color={c2} roughness={0.45} metalness={0.45} />
            </mesh>
          ))}
          {[0.08, 0.28, 0.48, 0.68, 0.88, 0.98].map((f, i) => (
            <mesh key={i} position={[0, h * f, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, 0.028, d]} />
              <meshStandardMaterial color={c1} roughness={0.58} />
            </mesh>
          ))}
        </group>
      );

    case 'floor_lamp':
      return (
        <group>
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.44, w * 0.46, 0.04, 20]} />
            <meshStandardMaterial color={c1} roughness={0.35} metalness={0.75} />
          </mesh>
          <mesh position={[0, (h - 0.24) / 2, 0]} castShadow>
            <cylinderGeometry args={[0.014, 0.014, h - 0.24, 12]} />
            <meshStandardMaterial color={c1} roughness={0.35} metalness={0.75} />
          </mesh>
          <mesh position={[0, h - 0.17, 0]} castShadow>
            <cylinderGeometry args={[w * 0.36, w * 0.48, 0.3, 24, 1, true]} />
            <meshStandardMaterial
              color={c2}
              emissive="#ffe7c2"
              emissiveIntensity={0.45}
              roughness={0.7}
              side={2}
            />
          </mesh>
        </group>
      );

    case 'pendant_light':
      return (
        <group>
          <mesh position={[0, -h * 0.35, 0]}>
            <cylinderGeometry args={[0.008, 0.008, h * 0.7, 10]} />
            <meshStandardMaterial color={c2} roughness={0.4} metalness={0.8} />
          </mesh>
          <mesh position={[0, -h * 0.78, 0]} castShadow>
            <cylinderGeometry args={[w * 0.18, w * 0.5, 0.24, 24]} />
            <meshStandardMaterial color={c1} roughness={0.3} metalness={0.82} />
          </mesh>
          <mesh position={[0, -h * 0.88, 0]}>
            <sphereGeometry args={[0.055, 16, 16]} />
            <meshStandardMaterial color="#fff8e7" emissive="#ffe6b0" emissiveIntensity={1.1} />
          </mesh>
        </group>
      );

    case 'potted_plant':
      return (
        <group>
          <mesh position={[0, h * 0.2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.38, w * 0.3, h * 0.4, 20]} />
            <meshStandardMaterial color={c2} roughness={0.78} />
          </mesh>
          <mesh position={[0, h * 0.42, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.032, h * 0.4, 10]} />
            <meshStandardMaterial color="#5c4632" roughness={0.85} />
          </mesh>
          {[
            [0, h * 0.74, 0, w * 0.48],
            [-0.1, h * 0.64, 0.08, w * 0.34],
            [0.12, h * 0.68, -0.06, w * 0.36],
          ].map(([x, y, z, r], i) => (
            <mesh key={i} position={[x, y, z]} castShadow>
              <dodecahedronGeometry args={[r, 1]} />
              <meshStandardMaterial color={c1} roughness={0.86} />
            </mesh>
          ))}
        </group>
      );

    case 'bed_queen':
      return (
        <group>
          {/* Wooden bed platform */}
          <RoundedBox args={[w, 0.28, d]} radius={0.015} position={[0, 0.14, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c2} roughness={0.62} />
          </RoundedBox>
          {/* Headboard */}
          <RoundedBox args={[w + 0.04, h, 0.09]} radius={0.02} position={[0, h / 2, -d / 2 + 0.045]} castShadow receiveShadow>
            <meshStandardMaterial color={c2} roughness={0.72} />
          </RoundedBox>
          {/* Mattress & comforter */}
          <RoundedBox args={[w - 0.06, 0.26, d - 0.14]} radius={0.04} position={[0, 0.4, 0.04]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.92} />
          </RoundedBox>
          {/* Pillows */}
          {[-1, 1].map((s) => (
            <RoundedBox
              key={s}
              args={[w * 0.38, 0.14, 0.4]}
              radius={0.05}
              position={[s * (w * 0.23), 0.56, -d / 2 + 0.36]}
              castShadow
            >
              <meshStandardMaterial color="#f5f3ef" roughness={0.9} />
            </RoundedBox>
          ))}
        </group>
      );

    case 'bench':
      return (
        <group>
          <RoundedBox args={[w, 0.14, d]} radius={0.03} position={[0, h - 0.07, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.86} />
          </RoundedBox>
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <mesh key={`${sx}${sz}`} position={[sx * (w / 2 - 0.08), (h - 0.14) / 2, sz * (d / 2 - 0.06)]} castShadow>
                <boxGeometry args={[0.045, h - 0.14, 0.045]} />
                <meshStandardMaterial color={c2} roughness={0.5} />
              </mesh>
            ))
          )}
        </group>
      );

    case 'kitchen_island':
    case 'cabinet_base':
    case 'kitchen_sink':
      return (
        <group>
          <mesh position={[0, (h - 0.05) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h - 0.05, d - 0.04]} />
            <meshStandardMaterial color={c1} roughness={0.58} />
          </mesh>
          <RoundedBox args={[w + 0.03, 0.05, d + 0.02]} radius={0.008} position={[0, h - 0.025, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c2} roughness={0.28} metalness={0.08} />
          </RoundedBox>
          {item.subtype === 'kitchen_sink' && (
            <group>
              <mesh position={[0, h + 0.003, 0]}>
                <boxGeometry args={[Math.min(0.62, w * 0.56), 0.01, d * 0.6]} />
                <meshStandardMaterial color="#6b7280" roughness={0.25} metalness={0.88} />
              </mesh>
              <mesh position={[0, h + 0.13, -d * 0.34]} castShadow>
                <cylinderGeometry args={[0.015, 0.018, 0.26, 12]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.2} metalness={0.9} />
              </mesh>
            </group>
          )}
        </group>
      );

    case 'fridge':
      return (
        <group>
          <RoundedBox args={[w, h, d]} radius={0.02} position={[0, h / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.28} metalness={0.68} />
          </RoundedBox>
          <mesh position={[0, h * 0.54, d / 2 + 0.004]}>
            <boxGeometry args={[0.012, h * 0.9, 0.006]} />
            <meshStandardMaterial color={c2} roughness={0.4} />
          </mesh>
          {[-0.08, 0.08].map((ox, i) => (
            <mesh key={i} position={[ox, h * 0.58, d / 2 + 0.028]} castShadow>
              <cylinderGeometry args={[0.012, 0.012, 0.42, 10]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.2} metalness={0.9} />
            </mesh>
          ))}
        </group>
      );

    case 'stove':
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={c1} roughness={0.32} metalness={0.65} />
          </mesh>
          {/* Oven glass window */}
          <mesh position={[0, h * 0.4, d / 2 + 0.004]}>
            <boxGeometry args={[w * 0.72, h * 0.42, 0.01]} />
            <meshStandardMaterial color="#111317" roughness={0.12} metalness={0.5} />
          </mesh>
          {/* 4 burners */}
          {[-0.22, 0.22].map((bx) =>
            [-0.16, 0.16].map((bz) => (
              <mesh key={`${bx}${bz}`} position={[bx * w, h + 0.008, bz * d]}>
                <cylinderGeometry args={[0.08, 0.085, 0.016, 18]} />
                <meshStandardMaterial color={c2} roughness={0.45} metalness={0.6} />
              </mesh>
            ))
          )}
        </group>
      );

    case 'bathtub':
      return (
        <group>
          <RoundedBox args={[w, h, d]} radius={0.14} smoothness={3} position={[0, h / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={c1} roughness={0.22} />
          </RoundedBox>
          <RoundedBox args={[w - 0.18, 0.08, d - 0.18]} radius={0.09} position={[0, h - 0.02, 0]}>
            <meshStandardMaterial color="#dbeafe" roughness={0.1} metalness={0.12} />
          </RoundedBox>
        </group>
      );

    case 'shower':
      return (
        <group>
          <mesh position={[0, 0.04, 0]} receiveShadow>
            <boxGeometry args={[w, 0.08, d]} />
            <meshStandardMaterial color={c1} roughness={0.45} />
          </mesh>
          {/* Framed glass enclosure */}
          <mesh position={[0, h / 2, d / 2 - 0.015]}>
            <boxGeometry args={[w, h, 0.016]} />
            <meshPhysicalMaterial color="#dbeafe" roughness={0.06} transparent opacity={0.28} clearcoat={1} />
          </mesh>
          <mesh position={[w / 2 - 0.015, h / 2, 0]}>
            <boxGeometry args={[0.016, h, d]} />
            <meshPhysicalMaterial color="#dbeafe" roughness={0.06} transparent opacity={0.28} clearcoat={1} />
          </mesh>
          <mesh position={[0, h - 0.02, d / 2 - 0.015]}>
            <boxGeometry args={[w, 0.036, 0.038]} />
            <meshStandardMaterial color={c2} roughness={0.3} metalness={0.78} />
          </mesh>
        </group>
      );

    case 'toilet':
      return (
        <group>
          <RoundedBox args={[w * 0.9, h * 0.56, d * 0.3]} radius={0.03} position={[0, h * 0.7, -d * 0.32]} castShadow>
            <meshStandardMaterial color={c1} roughness={0.22} />
          </RoundedBox>
          <mesh position={[0, h * 0.24, d * 0.04]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.34, w * 0.28, h * 0.48, 18]} />
            <meshStandardMaterial color={c1} roughness={0.22} />
          </mesh>
          <RoundedBox args={[w * 0.88, 0.08, d * 0.62]} radius={0.08} position={[0, h * 0.5, d * 0.08]} castShadow>
            <meshStandardMaterial color={c1} roughness={0.2} />
          </RoundedBox>
        </group>
      );

    case 'floating_shelf':
      return (
        <RoundedBox args={[w, Math.max(0.04, h), d]} radius={0.008} position={[0, h / 2, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={c1} roughness={0.54} />
        </RoundedBox>
      );

    default:
      return null;
  }
};
