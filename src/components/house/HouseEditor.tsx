import React, { useCallback, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  ArrowLeft,
  Plus,
  Trash2,
  RotateCw,
  ExternalLink,
  Sun,
  Moon,
  Sliders,
  Eye,
  EyeOff,
  PanelLeft,
  Home,
  X,
  Move,
  Box,
} from 'lucide-react';
import {
  DEFAULT_SCENE_SETTINGS,
  type House,
  type HouseRoomInstance,
  type Project,
  type SceneSettings,
} from '../../../shared/types';
import { formatLength, polygonBounds } from '../../../shared/geometry';
import { RoomShell3D } from '../three/RoomShell3D';
import { ArchitecturalItem3D } from '../three/ArchitecturalItems3D';
import { OutsideEnvironment3D } from '../three/OutsideEnvironment3D';
import { SceneSettingsPopover } from '../editor/SceneSettingsPopover';
import { useIsMobile } from '../../lib/useIsMobile';

interface HouseEditorProps {
  house: House;
  projects: Project[];
  theme: 'dark' | 'light';
  onUpdateHouse: (updated: House) => void;
  onOpenRoom: (projectId: string) => void;
  onBack: () => void;
  onToggleTheme: () => void;
}

const SNAP_STEP = 0.25; // meters
function snap(v: number): number {
  return Math.round(v / SNAP_STEP) * SNAP_STEP;
}

const GroundDragPlane: React.FC<{
  activeInstance: HouseRoomInstance | null;
  dragOffsetRef: React.MutableRefObject<{ dx: number; dz: number }>;
  onDragMove: (x: number, z: number) => void;
  onDragEnd: () => void;
}> = ({ activeInstance, dragOffsetRef, onDragMove, onDragEnd }) => {
  const { gl } = useThree();
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  if (!activeInstance) return null;

  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.01, 0]}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (e.ray.intersectPlane(plane, hit)) {
          gl.domElement.style.cursor = 'grabbing';
          onDragMove(
            snap(hit.x + dragOffsetRef.current.dx),
            snap(hit.z + dragOffsetRef.current.dz)
          );
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        gl.domElement.style.cursor = 'auto';
        onDragEnd();
      }}
      onPointerLeave={() => {
        gl.domElement.style.cursor = 'auto';
        onDragEnd();
      }}
    >
      <planeGeometry args={[200, 200]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
};

interface RoomInstance3DProps {
  instance: HouseRoomInstance;
  project: Project;
  selected: boolean;
  cutawayWalls: boolean;
  aoEnabled: boolean;
  aoIntensity: number;
  onSelect: () => void;
  onStartDrag: (hitPoint: THREE.Vector3) => void;
  onDoubleClick: () => void;
}

const RoomInstance3D: React.FC<RoomInstance3DProps> = ({
  instance,
  project,
  selected,
  cutawayWalls,
  aoEnabled,
  aoIntensity,
  onSelect,
  onStartDrag,
  onDoubleClick,
}) => {
  const bounds = useMemo(() => polygonBounds(project.room.points), [project.room.points]);
  const centerX = bounds.minX + bounds.width / 2;
  const centerZ = bounds.minY + bounds.depth / 2;
  const pad = 0.22;

  return (
    <group
      position={[instance.offsetX, 0, instance.offsetZ]}
      rotation={[0, instance.rotationY, 0]}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.stopPropagation();
        if (selected) {
          onStartDrag(e.point.clone());
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!selected) onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick();
      }}
    >
      {/* Crisp footprint highlight border when selected */}
      {selected && (
        <lineSegments position={[centerX, 0.025, centerZ]}>
          <edgesGeometry
            args={[new THREE.BoxGeometry(bounds.width + pad * 2, 0.04, bounds.depth + pad * 2)]}
          />
          <lineBasicMaterial color="#6366f1" />
        </lineSegments>
      )}

      {/* Room Shell with real door/window cutouts */}
      <RoomShell3D
        room={project.room}
        items={project.items}
        cutawayWalls={cutawayWalls}
        aoEnabled={aoEnabled}
        aoIntensity={aoIntensity}
      />

      {/* All Furniture & Real .GLB Product Models inside the Room */}
      {project.items.map((item) => (
        <group
          key={item.id}
          position={item.position}
          rotation={[0, item.rotationY, 0]}
        >
          <ArchitecturalItem3D item={item} selected={false} />
        </group>
      ))}
    </group>
  );
};

export const HouseEditor: React.FC<HouseEditorProps> = ({
  house,
  projects,
  theme,
  onUpdateHouse,
  onOpenRoom,
  onBack,
  onToggleTheme,
}) => {
  const isMobile = useIsMobile();
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(
    house.rooms[0]?.id || null
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [cutawayWalls, setCutawayWalls] = useState(true);
  const [showCeiling, setShowCeiling] = useState(false);
  const [showSceneSettings, setShowSceneSettings] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const orbitRef = useRef<OrbitControlsImpl | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const sceneSettings: SceneSettings = useMemo(
    () => ({ ...DEFAULT_SCENE_SETTINGS, ...(house.sceneSettings || {}) }),
    [house.sceneSettings]
  );

  const selectedInstance = house.rooms.find((r) => r.id === selectedInstanceId) || null;
  const selectedProject = selectedInstance ? projectMap.get(selectedInstance.projectId) || null : null;
  const draggingInstance = draggingId ? house.rooms.find((r) => r.id === draggingId) || null : null;

  const updateHouse = useCallback(
    (patch: Partial<House>) => {
      onUpdateHouse({
        ...house,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
    },
    [house, onUpdateHouse]
  );

  const updateRoomInstance = useCallback(
    (id: string, patch: Partial<HouseRoomInstance>) => {
      updateHouse({
        rooms: house.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      });
    },
    [house.rooms, updateHouse]
  );

  const handleAddRoom = (project: Project) => {
    // Compute a clean non-overlapping offset to the right of all existing rooms
    let maxRight = -2.5;
    if (house.rooms.length > 0) {
      maxRight = -Infinity;
      for (const inst of house.rooms) {
        const p = projectMap.get(inst.projectId);
        const b = p ? polygonBounds(p.room.points) : { width: 5, depth: 4, minX: -2.5, maxX: 2.5, minY: -2, maxY: 2 };
        const spanX = Math.abs(Math.cos(inst.rotationY)) * b.width + Math.abs(Math.sin(inst.rotationY)) * b.depth;
        maxRight = Math.max(maxRight, inst.offsetX + spanX / 2);
      }
    }
    const nb = polygonBounds(project.room.points);
    const offsetX = house.rooms.length === 0 ? 0 : snap(maxRight + nb.width / 2 + 0.35);

    const newInst: HouseRoomInstance = {
      id: `hroom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      label: project.name,
      offsetX,
      offsetZ: 0,
      rotationY: 0,
    };

    updateHouse({ rooms: [...house.rooms, newInst] });
    setSelectedInstanceId(newInst.id);
    setMobilePanelOpen(false);
  };

  const handleRemoveInstance = (id: string) => {
    const next = house.rooms.filter((r) => r.id !== id);
    updateHouse({ rooms: next });
    if (selectedInstanceId === id) {
      setSelectedInstanceId(next[0]?.id || null);
    }
  };

  // Compute dynamic lighting & shadows matching StudioEditor
  const az = (sceneSettings.sunAzimuth * Math.PI) / 180;
  const el = (sceneSettings.sunElevation * Math.PI) / 180;
  const sunDist = 22;
  const sunPosition: [number, number, number] = [
    Math.cos(el) * Math.sin(az) * sunDist,
    Math.sin(el) * sunDist,
    Math.cos(el) * Math.cos(az) * sunDist,
  ];
  const sunColor =
    sceneSettings.lightWarmth >= 0
      ? new THREE.Color('#ffffff').lerp(
          new THREE.Color('#ffbe76'),
          Math.min(1, sceneSettings.lightWarmth * 0.65)
        )
      : new THREE.Color('#ffffff').lerp(
          new THREE.Color('#93c5fd'),
          Math.min(1, -sceneSettings.lightWarmth * 0.65)
        );
  const aoContactOpacity = sceneSettings.aoEnabled
    ? Math.min(0.85, 0.14 + sceneSettings.aoIntensity * 0.4)
    : 0;

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#f4f5f8] dark:bg-[#090a0e] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top House Toolbar */}
      <header className="h-14 px-2.5 sm:px-3.5 border-b border-slate-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#0e1017]/95 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition shrink-0"
            title="Back to Houses & Rooms"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMobilePanelOpen((o) => !o)}
            className={`lg:hidden p-2 rounded-xl border transition shrink-0 flex items-center gap-1 text-xs font-medium ${
              mobilePanelOpen
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
            }`}
            title="Toggle Rooms Panel"
          >
            <PanelLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Rooms</span>
          </button>

          <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <Home className="w-4 h-4" />
          </div>

          <input
            type="text"
            value={house.name}
            onChange={(e) => updateHouse({ name: e.target.value })}
            className="font-semibold text-xs sm:text-sm bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-white/10 focus:border-indigo-500 rounded-lg px-1.5 sm:px-2 py-1 focus:outline-none truncate max-w-[140px] sm:max-w-[240px]"
          />

          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[11px] font-medium shrink-0">
            {house.rooms.length} {house.rooms.length === 1 ? 'room' : 'rooms'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSceneSettings((s) => !s)}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1 transition ${
              showSceneSettings
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
            }`}
            title="Lighting, Exposure, AO & Outside Environment"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Scene</span>
          </button>

          <button
            type="button"
            onClick={() => setCutawayWalls((c) => !c)}
            className={`hidden sm:inline-flex px-2.5 py-1.5 rounded-xl border text-xs font-medium transition ${
              cutawayWalls
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
          >
            Cutaway
          </button>

          <button
            type="button"
            onClick={() => setShowCeiling((c) => !c)}
            className={`hidden md:inline-flex px-2.5 py-1.5 rounded-xl border text-xs font-medium items-center gap-1 transition ${
              showCeiling
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
          >
            {showCeiling ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Ceiling
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Mobile backdrop */}
        {mobilePanelOpen && (
          <div
            className="lg:hidden fixed inset-0 top-14 bg-black/50 z-30"
            onClick={() => setMobilePanelOpen(false)}
          />
        )}

        {/* Modular Left Sidebar: Rooms in House + Add Room */}
        <aside
          className={`${
            mobilePanelOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          } fixed lg:static top-14 bottom-0 left-0 z-40 lg:z-10 w-80 max-w-[88vw] border-r border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0e1017] flex flex-col transition-transform duration-200`}
        >
          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-5">
            {/* Rooms Currently Placed in House */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Rooms in House ({house.rooms.length})
                </h2>
              </div>

              {house.rooms.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-center text-xs text-slate-500 dark:text-slate-400">
                  Add saved rooms below to assemble your modular house in 3D.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {house.rooms.map((inst) => {
                    const proj = projectMap.get(inst.projectId);
                    const isSel = selectedInstanceId === inst.id;
                    const bounds = proj ? polygonBounds(proj.room.points) : null;

                    return (
                      <div
                        key={inst.id}
                        onClick={() => setSelectedInstanceId(inst.id)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition flex flex-col gap-2 ${
                          isSel
                            ? 'border-indigo-500 bg-indigo-500/10'
                            : 'border-slate-200 dark:border-white/10 hover:border-indigo-500/40 bg-slate-50/70 dark:bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {proj ? proj.name : `${inst.label || 'Deleted Room'} (missing)`}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                              {bounds
                                ? `${formatLength(bounds.width, house.unit)} × ${formatLength(bounds.depth, house.unit)}`
                                : 'Source room removed'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {proj && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenRoom(proj.id);
                                }}
                                title="Open & edit this room file"
                                className="p-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveInstance(inst.id);
                              }}
                              title="Remove from house (keeps original room file)"
                              className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Add Any Saved Room */}
            <div className="pt-3 border-t border-slate-200 dark:border-white/10">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Add Saved Room
              </h2>
              {projects.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No room projects saved yet. Create a room from the dashboard first!
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {projects.map((p) => {
                    const countInHouse = house.rooms.filter((r) => r.projectId === p.id).length;
                    const bounds = polygonBounds(p.room.points);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddRoom(p)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-white/10 hover:border-indigo-500/60 bg-white dark:bg-white/[0.02] hover:bg-indigo-500/[0.06] text-left flex items-center justify-between gap-2 transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                            <Box className="w-3.5 h-3.5 text-indigo-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                              {p.name}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                              {formatLength(bounds.width, house.unit)} × {formatLength(bounds.depth, house.unit)}
                              {countInHouse > 0 ? ` · ${countInHouse} in house` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="px-2 py-1 rounded-lg bg-indigo-600/15 text-indigo-600 dark:text-indigo-300 text-[11px] font-semibold flex items-center gap-1 shrink-0">
                          <Plus className="w-3 h-3" /> Add
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="p-3 border-t border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            <strong>Tip:</strong> Removing a room from this house only unlinks it — your original room file stays safe in Rooms. <strong>Double-click</strong> any room in 3D to open & edit it!
          </div>
        </aside>

        {/* Unified 3D House Viewport */}
        <main
          className={`flex-1 relative min-w-0 select-none ${isMobile ? 'touch-none' : ''} ${
            sceneSettings.environment === 'studio'
              ? 'bg-gradient-to-b from-[#dde3ec] to-[#c7d0dd] dark:from-[#121622] dark:to-[#08090d]'
              : 'bg-[#090d16]'
          }`}
        >
          {showSceneSettings && (
            <SceneSettingsPopover
              settings={sceneSettings}
              unit={house.unit}
              onChange={(patch) =>
                updateHouse({ sceneSettings: { ...sceneSettings, ...patch } })
              }
              onReset={() => updateHouse({ sceneSettings: { ...DEFAULT_SCENE_SETTINGS } })}
              onClose={() => setShowSceneSettings(false)}
            />
          )}

          <Canvas
            shadows={sceneSettings.shadowsEnabled}
            camera={{ position: [9, 8.5, 11], fov: sceneSettings.fov }}
            onPointerMissed={() => setSelectedInstanceId(null)}
          >
            <ambientLight intensity={sceneSettings.ambientIntensity} />
            <hemisphereLight
              args={['#f5f7ff', '#3a3530', Math.max(0.15, sceneSettings.ambientIntensity * 0.68)]}
            />
            <directionalLight
              position={sunPosition}
              intensity={sceneSettings.sunIntensity}
              color={sunColor}
              castShadow={sceneSettings.shadowsEnabled}
              shadow-mapSize={[2048, 2048]}
              shadow-camera-left={-18}
              shadow-camera-right={18}
              shadow-camera-top={18}
              shadow-camera-bottom={-18}
              shadow-bias={-0.0004}
            />

            <OutsideEnvironment3D
              preset={sceneSettings.environment}
              theme={theme}
              sunAzimuth={sceneSettings.sunAzimuth}
              sunElevation={sceneSettings.sunElevation}
            />

            {/* Drag plane active while sliding a selected room across the ground */}
            <GroundDragPlane
              activeInstance={draggingInstance}
              dragOffsetRef={dragOffsetRef}
              onDragMove={(x, z) => {
                if (!draggingId) return;
                updateRoomInstance(draggingId, { offsetX: x, offsetZ: z });
              }}
              onDragEnd={() => setDraggingId(null)}
            />

            {house.rooms.map((inst) => {
              const proj = projectMap.get(inst.projectId);
              if (!proj) return null;
              const effectiveProj: Project = showCeiling
                ? { ...proj, room: { ...proj.room, showCeiling: true } }
                : { ...proj, room: { ...proj.room, showCeiling: false } };

              return (
                <RoomInstance3D
                  key={inst.id}
                  instance={inst}
                  project={effectiveProj}
                  selected={selectedInstanceId === inst.id}
                  cutawayWalls={cutawayWalls}
                  aoEnabled={sceneSettings.aoEnabled}
                  aoIntensity={sceneSettings.aoIntensity}
                  onSelect={() => setSelectedInstanceId(inst.id)}
                  onStartDrag={(hitPoint) => {
                    dragOffsetRef.current = {
                      dx: inst.offsetX - hitPoint.x,
                      dz: inst.offsetZ - hitPoint.z,
                    };
                    setDraggingId(inst.id);
                  }}
                  onDoubleClick={() => onOpenRoom(proj.id)}
                />
              );
            })}

            {sceneSettings.aoEnabled && (
              <ContactShadows
                position={[0, 0.002, 0]}
                opacity={aoContactOpacity}
                scale={36}
                blur={2.1}
                far={5}
              />
            )}

            <OrbitControls
              ref={orbitRef}
              makeDefault
              enabled={!draggingId}
              minDistance={2}
              maxDistance={48}
              maxPolarAngle={Math.PI / 2 - 0.02}
              target={[0, 1.2, 0]}
            />
          </Canvas>

          {/* Empty House Callout */}
          {house.rooms.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-sm rounded-2xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#11141d]/90 backdrop-blur-xl p-6 text-center shadow-2xl">
                <Home className="w-8 h-8 text-indigo-400 mx-auto mb-2.5" />
                <h3 className="font-semibold text-base text-slate-900 dark:text-white">
                  Assemble Your House
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Pick saved rooms from the left panel to place them together, drag to connect walls, and double-click any room to edit it!
                </p>
              </div>
            </div>
          )}

          {/* Selected Room Floating Controls */}
          {selectedInstance && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-3 bottom-14 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-64 z-20 rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#11141d]/95 backdrop-blur-xl shadow-2xl p-3.5 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {selectedProject?.name || selectedInstance.label || 'Missing Room'}
                  </div>
                  <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                    <Move className="w-3 h-3" /> Hold & drag selected room to move
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInstanceId(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  X Position (m)
                  <input
                    type="number"
                    step={0.25}
                    value={Number(selectedInstance.offsetX.toFixed(2))}
                    onChange={(e) =>
                      updateRoomInstance(selectedInstance.id, {
                        offsetX: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </label>
                <label className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Z Position (m)
                  <input
                    type="number"
                    step={0.25}
                    value={Number(selectedInstance.offsetZ.toFixed(2))}
                    onChange={(e) =>
                      updateRoomInstance(selectedInstance.id, {
                        offsetZ: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateRoomInstance(selectedInstance.id, {
                      rotationY: selectedInstance.rotationY + Math.PI / 2,
                    })
                  }
                  className="py-1.5 px-2.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-xs font-medium flex items-center justify-center gap-1 transition"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Rotate 90°
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveInstance(selectedInstance.id)}
                  className="py-1.5 px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-center gap-1 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </div>

              {selectedProject && (
                <button
                  type="button"
                  onClick={() => onOpenRoom(selectedProject.id)}
                  className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open & Edit Room
                </button>
              )}
            </div>
          )}

          {/* Bottom hint pill */}
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-1.5rem)] px-3 py-1.5 rounded-2xl bg-white/85 dark:bg-[#11141d]/85 backdrop-blur-xl border border-slate-200 dark:border-white/10 shadow-lg text-[11px] text-slate-600 dark:text-slate-300 truncate">
            {isMobile
              ? 'Tap room to select · Drag selected room to position · Double-tap room to edit'
              : 'Click room to select · Hold & drag selected room (0.25m snap) · Double-click room to edit inside'}
          </div>
        </main>
      </div>
    </div>
  );
};
