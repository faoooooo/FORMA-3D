import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls, TransformControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  ArrowLeft,
  Link2,
  Sun,
  Moon,
  KeyRound,
  Layers,
  Palette,
  Search,
  Hammer,
  Move,
  RotateCw,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  DoorOpen,
  AppWindow,
  Tv,
  Lightbulb,
  Square,
  Frame,
  PanelLeft,
  Undo2,
  Camera,
  X,
  Crop,
  Footprints,
  Sliders,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  SunMedium,
  Power,
  Armchair,
  Bed,
} from 'lucide-react';
import {
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TEXTURE_ADJUSTMENTS,
  type ColorPalette,
  type ModelTextureAdjustments,
  type Project,
  type RoomItem,
  type SceneSettings,
} from '../../../shared/types';
import {
  computeWallSegments,
  formatLength,
  inchesToMeters,
  metersToInches,
  type WallSegment,
} from '../../../shared/geometry';
import { RoomShell3D } from '../three/RoomShell3D';
import { ArchitecturalItem3D } from '../three/ArchitecturalItems3D';
import { OutsideEnvironment3D } from '../three/OutsideEnvironment3D';
import { FirstPersonController, type ActivePosture } from '../three/FirstPersonController';
import { SceneSettingsPopover } from './SceneSettingsPopover';
import { RoomFinishesPanel } from './RoomFinishesPanel';
import { PalettePanel } from './PalettePanel';
import { ProductFinderPanel } from './ProductFinderPanel';
import { ProductLinkModal } from './ProductLinkModal';
import { GlbEditorModal } from './GlbEditorModal';
import { StaplePreviewSvg } from './StaplePreviewSvg';
import { apiGenerateGlb, proxyImageUrl } from '../../lib/api';
import { cacheRemoteGlbInBrowser } from '../../lib/modelStore';
import { detectItemInteraction } from '../../lib/interactions';
import { isDefaultTextureAdjustments, normalizeTextureAdjustments } from '../../lib/textureAdjust';

interface StudioEditorProps {
  project: Project;
  theme: 'dark' | 'light';
  hasAiKey: boolean;
  onUpdateProject: (updated: Project) => void;
  onBack: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

type LeftTab = 'build' | 'finishes' | 'palette' | 'shop';
type CameraPreset = 'orbit' | 'top' | 'eye' | 'fpv';

interface StapleTemplate {
  name: string;
  kind: RoomItem['kind'];
  subtype: string;
  dimensions: { width: number; depth: number; height: number };
  color: string;
  secondaryColor?: string;
  mountType: RoomItem['mountType'];
  elevation?: number;
  group: 'Doors' | 'Windows' | 'TVs & Essentials';
  icon: React.ReactNode;
}

const ARCHITECTURAL_STAPLES: StapleTemplate[] = [
  // Doors
  {
    name: 'Standard Door',
    kind: 'door',
    subtype: 'standard_door',
    dimensions: { width: 0.9, depth: 0.16, height: 2.12 },
    color: '#ded6cb',
    secondaryColor: '#2b2e35',
    mountType: 'wall',
    elevation: 0,
    group: 'Doors',
    icon: <DoorOpen className="w-4 h-4" />,
  },
  {
    name: 'French Double Door',
    kind: 'door',
    subtype: 'double_door',
    dimensions: { width: 1.55, depth: 0.16, height: 2.15 },
    color: '#e5e0d8',
    secondaryColor: '#252830',
    mountType: 'wall',
    elevation: 0,
    group: 'Doors',
    icon: <DoorOpen className="w-4 h-4" />,
  },
  {
    name: 'Sliding Glass Door',
    kind: 'door',
    subtype: 'sliding_door',
    dimensions: { width: 2.1, depth: 0.16, height: 2.18 },
    color: '#252830',
    secondaryColor: '#252830',
    mountType: 'wall',
    elevation: 0,
    group: 'Doors',
    icon: <DoorOpen className="w-4 h-4" />,
  },
  // Windows
  {
    name: 'Picture Window',
    kind: 'window',
    subtype: 'picture_window',
    dimensions: { width: 1.8, depth: 0.16, height: 1.35 },
    color: '#24272e',
    mountType: 'wall',
    elevation: 0.9,
    group: 'Windows',
    icon: <AppWindow className="w-4 h-4" />,
  },
  {
    name: 'Casement Window',
    kind: 'window',
    subtype: 'casement_window',
    dimensions: { width: 1.25, depth: 0.16, height: 1.3 },
    color: '#24272e',
    mountType: 'wall',
    elevation: 0.92,
    group: 'Windows',
    icon: <AppWindow className="w-4 h-4" />,
  },
  {
    name: 'Floor-to-Ceiling Glass',
    kind: 'window',
    subtype: 'floor_window',
    dimensions: { width: 2.2, depth: 0.16, height: 2.35 },
    color: '#1e2128',
    mountType: 'wall',
    elevation: 0.08,
    group: 'Windows',
    icon: <AppWindow className="w-4 h-4" />,
  },
  {
    name: 'Clerestory Window',
    kind: 'window',
    subtype: 'clerestory_window',
    dimensions: { width: 2.0, depth: 0.16, height: 0.52 },
    color: '#24272e',
    mountType: 'wall',
    elevation: 1.95,
    group: 'Windows',
    icon: <AppWindow className="w-4 h-4" />,
  },
  // TVs & Essentials
  {
    name: '65" Wall-Mounted TV',
    kind: 'tv',
    subtype: 'wall_tv',
    dimensions: { width: 1.45, depth: 0.05, height: 0.83 },
    color: '#14161b',
    mountType: 'wall',
    elevation: 1.2,
    group: 'TVs & Essentials',
    icon: <Tv className="w-4 h-4" />,
  },
  {
    name: '55" Standing TV',
    kind: 'tv',
    subtype: 'stand_tv',
    dimensions: { width: 1.23, depth: 0.24, height: 0.8 },
    color: '#14161b',
    mountType: 'floor',
    elevation: 0,
    group: 'TVs & Essentials',
    icon: <Tv className="w-4 h-4" />,
  },
  {
    name: 'Ceiling Flush Light',
    kind: 'essential',
    subtype: 'ceiling_light',
    dimensions: { width: 0.44, depth: 0.44, height: 0.09 },
    color: '#23262e',
    mountType: 'ceiling',
    group: 'TVs & Essentials',
    icon: <Lightbulb className="w-4 h-4" />,
  },
  {
    name: 'Area Rug',
    kind: 'essential',
    subtype: 'rug',
    dimensions: { width: 2.4, depth: 1.7, height: 0.016 },
    color: '#d5cdc0',
    secondaryColor: '#b8ae9e',
    mountType: 'floor',
    group: 'TVs & Essentials',
    icon: <Square className="w-4 h-4" />,
  },
  {
    name: 'Wall Art Canvas',
    kind: 'essential',
    subtype: 'wall_art',
    dimensions: { width: 0.9, depth: 0.04, height: 1.15 },
    color: '#a45d41',
    secondaryColor: '#2d2621',
    mountType: 'wall',
    elevation: 1.25,
    group: 'TVs & Essentials',
    icon: <Frame className="w-4 h-4" />,
  },
  {
    name: 'Full-Length Mirror',
    kind: 'essential',
    subtype: 'mirror',
    dimensions: { width: 0.68, depth: 0.04, height: 1.78 },
    color: '#c29e5e',
    mountType: 'wall',
    elevation: 0.08,
    group: 'TVs & Essentials',
    icon: <Frame className="w-4 h-4" />,
  },
  {
    name: 'Interior Partition Wall',
    kind: 'essential',
    subtype: 'partition_wall',
    dimensions: { width: 1.8, depth: 0.14, height: 2.74 },
    color: '#e8e2d9',
    mountType: 'floor',
    group: 'TVs & Essentials',
    icon: <PanelLeft className="w-4 h-4" />,
  },
];

// Camera preset + smooth WASD (+ Q/E + Shift) movement controller working seamlessly on top of OrbitControls
const CameraRigAndWasd: React.FC<{
  preset: CameraPreset;
  presetTrigger: number;
  wallHeight: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  suppressInteractKey?: string;
}> = ({ preset, presetTrigger, wallHeight, controlsRef, suppressInteractKey }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (preset === 'fpv') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (suppressInteractKey && k === suppressInteractKey) return;
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift'].includes(k)) {
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onBlur = () => keysRef.current.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [preset, suppressInteractKey]);

  useEffect(() => {
    if (preset === 'fpv') return;
    const controls = controlsRef.current;
    if (preset === 'top') {
      camera.position.set(0.01, 9.5, 0.01);
      if (controls) {
        controls.target.set(0, 0, 0);
        controls.update();
      } else {
        camera.lookAt(0, 0, 0);
      }
    } else if (preset === 'eye') {
      camera.position.set(0, 1.55, 2.2);
      if (controls) {
        controls.target.set(0, 1.35, -1.5);
        controls.update();
      } else {
        camera.lookAt(0, 1.35, -1.5);
      }
    } else {
      camera.position.set(5.6, Math.max(4.2, wallHeight * 1.6), 5.8);
      if (controls) {
        controls.target.set(0, wallHeight * 0.35, 0);
        controls.update();
      } else {
        camera.lookAt(0, wallHeight * 0.35, 0);
      }
    }
  }, [preset, presetTrigger, camera, wallHeight, controlsRef]);

  useFrame((_state, delta) => {
    if (preset === 'fpv') return;
    const keys = keysRef.current;
    if (keys.size === 0) return;

    const speed = (keys.has('shift') ? 6.2 : 3.2) * Math.min(delta, 0.08);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) {
      forward.set(0, 0, -1);
    } else {
      forward.normalize();
    }
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const move = new THREE.Vector3();

    if (keys.has('w')) move.addScaledVector(forward, speed);
    if (keys.has('s')) move.addScaledVector(forward, -speed);
    if (keys.has('d')) move.addScaledVector(right, speed);
    if (keys.has('a')) move.addScaledVector(right, -speed);
    if (keys.has('e')) move.y += speed * 0.75;
    if (keys.has('q')) move.y -= speed * 0.75;

    if (move.lengthSq() > 0) {
      camera.position.add(move);
      camera.position.y = Math.max(0.3, camera.position.y);
      if (controlsRef.current) {
        controlsRef.current.target.add(move);
        controlsRef.current.target.y = Math.max(0, controlsRef.current.target.y);
        controlsRef.current.update();
      }
    }
  });

  return null;
};

interface InteractiveItemProps {
  item: RoomItem;
  selected: boolean;
  targeted: boolean;
  isFpv: boolean;
  transformMode: 'translate' | 'rotate';
  onSelect: () => void;
  onHoverInteract: (itemId: string | null) => void;
  onTransformChange: (pos: [number, number, number], rotY: number) => void;
  onDraggingChange: (dragging: boolean) => void;
}

const InteractiveItem: React.FC<InteractiveItemProps> = ({
  item,
  selected,
  targeted,
  isFpv,
  transformMode,
  onSelect,
  onHoverInteract,
  onTransformChange,
  onDraggingChange,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [groupObj, setGroupObj] = useState<THREE.Group | null>(null);
  const interaction = useMemo(() => detectItemInteraction(item), [item]);

  useEffect(() => {
    setGroupObj(groupRef.current);
  }, []);

  return (
    <>
      <group
        ref={groupRef}
        position={item.position}
        rotation={[0, item.rotationY, 0]}
        userData={{ interactItemId: interaction ? item.id : undefined }}
        onClick={(e) => {
          if (isFpv) return;
          e.stopPropagation();
          onSelect();
        }}
        onPointerOver={(e) => {
          if (isFpv || !interaction) return;
          e.stopPropagation();
          onHoverInteract(item.id);
        }}
        onPointerOut={(e) => {
          if (isFpv || !interaction) return;
          e.stopPropagation();
          onHoverInteract(null);
        }}
      >
        <ArchitecturalItem3D item={item} selected={selected && !isFpv} targeted={targeted} />
      </group>

      {selected && !isFpv && groupObj && (
        <TransformControls
          object={groupObj}
          mode={transformMode}
          size={0.75}
          showX={transformMode === 'translate'}
          showZ={transformMode === 'translate'}
          showY={transformMode === 'rotate' || item.mountType === 'wall'}
          onMouseDown={() => onDraggingChange(true)}
          onMouseUp={() => {
            onDraggingChange(false);
            if (!groupRef.current) return;
            const p = groupRef.current.position;
            const clampedY =
              item.mountType === 'floor'
                ? 0
                : item.mountType === 'ceiling'
                  ? item.position[1]
                  : Math.max(0, Number(p.y.toFixed(3)));
            onTransformChange(
              [Number(p.x.toFixed(3)), clampedY, Number(p.z.toFixed(3))],
              Number(groupRef.current.rotation.y.toFixed(4))
            );
          }}
        />
      )}
    </>
  );
};

export const StudioEditor: React.FC<StudioEditorProps> = ({
  project,
  theme,
  hasAiKey,
  onUpdateProject,
  onBack,
  onToggleTheme,
  onOpenSettings,
}) => {
  const [leftTab, setLeftTab] = useState<LeftTab>('build');
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<'translate' | 'rotate'>('translate');
  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false);
  const [cutawayWalls, setCutawayWalls] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('orbit');
  const [presetTrigger, setPresetTrigger] = useState(0);
  const [showSceneSettings, setShowSceneSettings] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [editingGlbItemId, setEditingGlbItemId] = useState<string | null>(null);
  const [placingStaple, setPlacingStaple] = useState<StapleTemplate | null>(null);
  const [history, setHistory] = useState<Project[]>([]);
  const [upgradingGlb, setUpgradingGlb] = useState(false);
  const [inspectorGlbErr, setInspectorGlbErr] = useState<string | null>(null);
  const [showTextureSliders, setShowTextureSliders] = useState(false);

  // First-Person Walk & Furniture Interaction state
  const [posture, setPosture] = useState<ActivePosture | null>(null);
  const [fpvTargetId, setFpvTargetId] = useState<string | null>(null);
  const [hoverInteractId, setHoverInteractId] = useState<string | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [holdPos, setHoldPos] = useState<{ x: number; y: number } | null>(null);

  const prevCutawayRef = useRef(true);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ time: number; x: number; y: number; active: boolean } | null>(null);
  const orbitControlsRef = useRef<OrbitControlsImpl | null>(null);

  const isFpv = cameraPreset === 'fpv';

  const sceneSettings: SceneSettings = useMemo(
    () => ({ ...DEFAULT_SCENE_SETTINGS, ...(project.sceneSettings || {}) }),
    [project.sceneSettings]
  );

  const updateSceneSettings = useCallback(
    (patch: Partial<SceneSettings>) => {
      onUpdateProject({
        ...project,
        sceneSettings: { ...sceneSettings, ...patch },
        updatedAt: new Date().toISOString(),
      });
    },
    [project, sceneSettings, onUpdateProject]
  );

  const resetSceneSettings = useCallback(() => {
    onUpdateProject({
      ...project,
      sceneSettings: { ...DEFAULT_SCENE_SETTINGS },
      updatedAt: new Date().toISOString(),
    });
  }, [project, onUpdateProject]);

  const switchCameraPreset = useCallback(
    (next: CameraPreset) => {
      if (next === 'fpv' && cameraPreset !== 'fpv') {
        prevCutawayRef.current = cutawayWalls;
        setCutawayWalls(false); // Surround player with full walls in First Person Walk!
        setSelectedId(null);
        setPlacingStaple(null);
        setMobilePanelOpen(false);
      } else if (next !== 'fpv' && cameraPreset === 'fpv') {
        setPosture(null);
        setCutawayWalls(prevCutawayRef.current);
      }
      setCameraPreset(next);
      setPresetTrigger((n) => n + 1);
    },
    [cameraPreset, cutawayWalls]
  );

  const selectedItem = useMemo(
    () => project.items.find((i) => i.id === selectedId) || null,
    [project.items, selectedId]
  );

  const activePalette = useMemo(
    () => project.palettes.find((p) => p.id === project.activePaletteId) || project.palettes[0],
    [project.palettes, project.activePaletteId]
  );

  // Active targeted interactive item (crosshair raycast in FPV, or pointer hover / selected interactive in Orbit)
  const activeInteractItem = useMemo(() => {
    const id = isFpv ? fpvTargetId : hoverInteractId;
    if (!id) return null;
    const found = project.items.find((i) => i.id === id) || null;
    if (!found || !detectItemInteraction(found)) return null;
    return found;
  }, [isFpv, fpvTargetId, hoverInteractId, project.items]);

  const activeInteraction = useMemo(
    () => (activeInteractItem ? detectItemInteraction(activeInteractItem) : null),
    [activeInteractItem]
  );

  const postureItem = useMemo(
    () => (posture ? project.items.find((i) => i.id === posture.itemId) || null : null),
    [posture, project.items]
  );

  const commitProject = useCallback(
    (updater: (prev: Project) => Project) => {
      setHistory((h) => [...h.slice(-24), project]);
      const next = updater(project);
      onUpdateProject({ ...next, updatedAt: new Date().toISOString() });
    },
    [project, onUpdateProject]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    onUpdateProject(prev);
  }, [history, onUpdateProject]);

  const addItemToRoom = useCallback(
    (newItem: RoomItem) => {
      const adjusted =
        newItem.mountType === 'ceiling'
          ? { ...newItem, position: [0, project.room.wallHeight, 0] as [number, number, number] }
          : newItem;
      commitProject((prev) => ({ ...prev, items: [...prev.items, adjusted] }));
      setSelectedId(adjusted.id);
    },
    [commitProject, project.room.wallHeight]
  );

  const updateItem = useCallback(
    (id: string, patch: Partial<RoomItem>) => {
      commitProject((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.id !== id) return it;
          // Auto-preserve originalDimensions on first dimension edit for older saved products
          const preserveOrig =
            patch.dimensions && !it.originalDimensions && (it.kind === 'product' || Boolean(it.modelUrl))
              ? { originalDimensions: { ...it.dimensions } }
              : {};
          return { ...it, ...preserveOrig, ...patch };
        }),
      }));
    },
    [commitProject]
  );

  const handleInteractWithItem = useCallback(
    (item: RoomItem | null) => {
      // If no new target (or targeting the same furniture we are sitting/lying on), stand up!
      if (!item) {
        if (posture) setPosture(null);
        return;
      }
      const info = detectItemInteraction(item);
      if (!info) {
        if (posture) setPosture(null);
        return;
      }

      if (info.kind === 'tv') {
        const nextOn = !item.interactiveState?.isOn;
        updateItem(item.id, {
          interactiveState: { ...(item.interactiveState || {}), isOn: nextOn },
        });
      } else if (info.kind === 'light') {
        const curOn = item.interactiveState?.isOn ?? true;
        updateItem(item.id, {
          interactiveState: { ...(item.interactiveState || {}), isOn: !curOn },
        });
      } else if (info.kind === 'door') {
        const curOpen = Boolean(item.interactiveState?.isOpen);
        updateItem(item.id, {
          interactiveState: { ...(item.interactiveState || {}), isOpen: !curOpen },
        });
      } else if (info.kind === 'sit' || info.kind === 'lie') {
        if (posture && posture.itemId === item.id) {
          setPosture(null);
        } else {
          if (cameraPreset !== 'fpv') {
            prevCutawayRef.current = cutawayWalls;
            setCutawayWalls(false);
            setSelectedId(null);
            setCameraPreset('fpv');
          }
          setPosture({ itemId: item.id, kind: info.kind });
        }
      }
    },
    [posture, updateItem, cameraPreset, cutawayWalls]
  );

  // 2-Second Hold Left-Click Interact handlers (cancels cleanly if user drags > 12px to orbit/look!)
  const cancelHoldInteract = useCallback(() => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    setHoldProgress(0);
    setHoldPos(null);
  }, []);

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || isDraggingGizmo || placingStaple) return;
    const canInteractNow = Boolean(activeInteractItem || posture);
    if (!canInteractNow) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const startTime = performance.now();
    holdStartRef.current = { time: startTime, x: startX, y: startY, active: true };
    if (!isFpv) {
      setHoldPos({ x: startX, y: startY });
    }

    const HOLD_MS = 2000;
    const tick = () => {
      const st = holdStartRef.current;
      if (!st || !st.active) return;
      const elapsed = performance.now() - st.time;
      const pct = Math.min(1, elapsed / HOLD_MS);
      setHoldProgress(pct);
      if (pct >= 1) {
        cancelHoldInteract();
        handleInteractWithItem(activeInteractItem);
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };
    holdRafRef.current = requestAnimationFrame(tick);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = holdStartRef.current;
    if (!st || !st.active) return;
    if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 12) {
      cancelHoldInteract();
    }
  };

  useEffect(() => {
    return () => cancelHoldInteract();
  }, [cancelHoldInteract]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    commitProject((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== selectedId),
    }));
    setSelectedId(null);
  }, [selectedId, commitProject]);

  const duplicateSelected = useCallback(() => {
    if (!selectedItem) return;
    const copy: RoomItem = {
      ...selectedItem,
      id: `item-${Date.now()}`,
      name: `${selectedItem.name} (Copy)`,
      position: [
        selectedItem.position[0] + 0.35,
        selectedItem.position[1],
        selectedItem.position[2] + 0.35,
      ],
    };
    addItemToRoom(copy);
  }, [selectedItem, addItemToRoom]);

  // Keyboard shortcuts (including Interact key, default 'e')
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && selectedId) {
          e.preventDefault();
          duplicateSelected();
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          handleUndo();
        }
        return;
      }

      const keyNorm = e.key === ' ' ? 'space' : e.key.toLowerCase();
      const interactBind = (sceneSettings.interactKey || 'e').toLowerCase();

      if (keyNorm === interactBind && (activeInteractItem || posture)) {
        e.preventDefault();
        handleInteractWithItem(activeInteractItem);
        return;
      }

      if (e.key === 'Escape') {
        if (posture) {
          setPosture(null);
          return;
        }
        if (showSceneSettings) {
          setShowSceneSettings(false);
          return;
        }
        setPlacingStaple(null);
        setSelectedId(null);
      } else if (!isFpv && (e.key === 'g' || e.key === 'G')) {
        setTransformMode('translate');
      } else if (!isFpv && (e.key === 'r' || e.key === 'R')) {
        setTransformMode('rotate');
      } else if (!isFpv && (e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedId,
    deleteSelected,
    duplicateSelected,
    handleUndo,
    sceneSettings.interactKey,
    activeInteractItem,
    posture,
    handleInteractWithItem,
    showSceneSettings,
    isFpv,
  ]);

  const handleStapleClick = (tpl: StapleTemplate) => {
    setMobilePanelOpen(false);
    if (tpl.mountType === 'wall') {
      // Enter wall-snap placement mode OR auto-snap on first wall click
      setPlacingStaple(tpl);
      setSelectedId(null);
      return;
    }
    const item: RoomItem = {
      id: `item-${Date.now()}`,
      name: tpl.name,
      kind: tpl.kind,
      subtype: tpl.subtype,
      position: [0, tpl.mountType === 'ceiling' ? project.room.wallHeight : 0, 0],
      rotationY: 0,
      dimensions:
        tpl.subtype === 'partition_wall'
          ? { ...tpl.dimensions, height: project.room.wallHeight }
          : { ...tpl.dimensions },
      color: tpl.subtype === 'partition_wall' ? project.room.wallColor : tpl.color,
      secondaryColor: tpl.secondaryColor,
      mountType: tpl.mountType,
      elevation: tpl.elevation,
    };
    addItemToRoom(item);
  };

  const handleWallClick = (wallIndex: number, point: THREE.Vector3, seg: WallSegment) => {
    if (!placingStaple) return;

    // Orient item so its front (+Z) faces inward along the wall's inward normal!
    const rotY = Math.atan2(seg.normalX, seg.normalZ);
    const inset =
      placingStaple.kind === 'door' || placingStaple.kind === 'window'
        ? -0.02 // sit flush inside wall plane
        : placingStaple.dimensions.depth / 2 + 0.015; // sit cleanly against inner face

    const elev =
      placingStaple.kind === 'door'
        ? 0
        : placingStaple.elevation ?? Math.min(1.25, project.room.wallHeight * 0.45);

    // Project click point onto wall line so it's perfectly flush
    const dx = seg.end.x - seg.start.x;
    const dz = seg.end.y - seg.start.y;
    const lenSq = dx * dx + dz * dz || 1;
    let t = ((point.x - seg.start.x) * dx + (point.z - seg.start.y) * dz) / lenSq;
    const margin = Math.min(0.45, (placingStaple.dimensions.width / 2 + 0.08) / seg.length);
    t = Math.max(margin, Math.min(1 - margin, t));

    const px = seg.start.x + dx * t + seg.normalX * inset;
    const pz = seg.start.y + dz * t + seg.normalZ * inset;

    const item: RoomItem = {
      id: `item-${Date.now()}`,
      name: placingStaple.name,
      kind: placingStaple.kind,
      subtype: placingStaple.subtype,
      position: [Number(px.toFixed(3)), elev, Number(pz.toFixed(3))],
      rotationY: rotY,
      dimensions: { ...placingStaple.dimensions },
      color: placingStaple.color,
      secondaryColor: placingStaple.secondaryColor,
      mountType: 'wall',
      wallIndex,
      elevation: elev,
    };

    addItemToRoom(item);
    setPlacingStaple(null);
  };

  const handleQuickPlaceWallItem = () => {
    if (!placingStaple) return;
    const segs = computeWallSegments(project.room.points);
    if (segs.length === 0) return;
    const seg = segs[0];
    handleWallClick(seg.index, new THREE.Vector3(seg.midX, 1, seg.midZ), seg);
  };

  const formatDim = (m: number) =>
    project.unit === 'imperial' ? metersToInches(m) : Math.round(m * 100);
  const parseDim = (val: number) =>
    project.unit === 'imperial' ? inchesToMeters(val) : Math.max(0.05, val / 100);

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#f4f5f8] dark:bg-[#090a0e] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Studio Bar */}
      <header className="h-14 px-2.5 sm:px-3.5 border-b border-slate-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#0e1017]/95 backdrop-blur-xl flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-20">
        {/* Left: Back + Mobile Drawer Toggle + Project Name */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition shrink-0"
            title="Back to Projects"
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
            title="Toggle Studio Tools Panel"
          >
            <PanelLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Tools</span>
          </button>

          <input
            type="text"
            value={project.name}
            onChange={(e) =>
              onUpdateProject({ ...project, name: e.target.value, updatedAt: new Date().toISOString() })
            }
            className="font-semibold text-xs sm:text-sm bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-white/10 focus:border-indigo-500 rounded-lg px-1.5 sm:px-2 py-1 focus:outline-none truncate max-w-[115px] sm:max-w-[200px]"
          />

          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-35 text-slate-500 dark:text-slate-300 transition shrink-0"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Camera & Viewport Toggles (Wide Desktop >= 1280px) */}
        <div className="hidden xl:flex items-center gap-1 bg-slate-100 dark:bg-white/[0.05] p-1 rounded-xl border border-slate-200/70 dark:border-white/[0.06] shrink-0">
          {(
            [
              { id: 'orbit', label: '3D Orbit', icon: <Camera className="w-3 h-3" /> },
              { id: 'top', label: 'Top', icon: <Camera className="w-3 h-3" /> },
              { id: 'eye', label: 'Eye', icon: <Camera className="w-3 h-3" /> },
              { id: 'fpv', label: 'First Person', icon: <Footprints className="w-3 h-3" /> },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => switchCameraPreset(cam.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition ${
                cameraPreset === cam.id
                  ? cam.id === 'fpv'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-white dark:bg-[#1b1f2c] text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cam.icon} {cam.label}
            </button>
          ))}

          <div className="w-px h-4 bg-slate-300 dark:bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => setShowSceneSettings((s) => !s)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition ${
              showSceneSettings
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/10'
            }`}
            title="Camera FOV, Lighting, Ambient Occlusion & Outside Environment"
          >
            <Sliders className="w-3 h-3" /> Scene
          </button>

          <button
            type="button"
            onClick={() => setCutawayWalls((c) => !c)}
            className={`px-2 py-1 text-xs font-medium rounded-lg transition ${
              cutawayWalls
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
            title="Automatically hide front walls facing the camera"
          >
            Cutaway
          </button>

          <button
            type="button"
            onClick={() =>
              commitProject((p) => ({
                ...p,
                room: { ...p.room, showCeiling: !p.room.showCeiling },
              }))
            }
            className={`px-2 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition ${
              project.room.showCeiling
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {project.room.showCeiling ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            Ceiling
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateProject({
                ...project,
                unit: project.unit === 'imperial' ? 'metric' : 'imperial',
              })
            }
            className="px-2 py-1 text-[11px] font-mono font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/10"
            title="Toggle Imperial / Metric"
          >
            {project.unit === 'imperial' ? 'FT/IN' : 'M/CM'}
          </button>
        </div>

        {/* Right: Primary Import Product Link + Theme + API Key */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="px-2.5 sm:px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 transition"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Import Product Link</span>
            <span className="sm:hidden">Import</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={hasAiKey ? 'Gemini AI Connected' : 'Connect Gemini API Key'}
            className={`p-2 rounded-xl border transition ${
              hasAiKey
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-500'
            }`}
          >
            <KeyRound className="w-4 h-4" />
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

      {/* Compact Camera & View Strip (Mobile, Tablet & Small Laptop < 1280px) */}
      <div className="xl:hidden flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 border-b border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#0e1017]/90 overflow-x-auto shrink-0 z-20">
        {(
          [
            { id: 'orbit', label: 'Orbit' },
            { id: 'top', label: 'Top' },
            { id: 'eye', label: 'Eye' },
            { id: 'fpv', label: 'Walk' },
          ] as const
        ).map((cam) => (
          <button
            key={cam.id}
            type="button"
            onClick={() => switchCameraPreset(cam.id)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-lg shrink-0 flex items-center gap-1 transition ${
              cameraPreset === cam.id
                ? cam.id === 'fpv'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
            }`}
          >
            {cam.id === 'fpv' && <Footprints className="w-3 h-3" />}
            {cam.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowSceneSettings((s) => !s)}
          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg shrink-0 flex items-center gap-1 transition ${
            showSceneSettings
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Sliders className="w-3 h-3" /> Scene
        </button>
        <button
          type="button"
          onClick={() => setCutawayWalls((c) => !c)}
          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg shrink-0 transition ${
            cutawayWalls
              ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
              : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400'
          }`}
        >
          Cutaway
        </button>
        <button
          type="button"
          onClick={() =>
            commitProject((p) => ({
              ...p,
              room: { ...p.room, showCeiling: !p.room.showCeiling },
            }))
          }
          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg shrink-0 transition ${
            project.room.showCeiling
              ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
              : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400'
          }`}
        >
          Ceiling
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateProject({
              ...project,
              unit: project.unit === 'imperial' ? 'metric' : 'imperial',
            })
          }
          className="px-2 py-1 text-[11px] font-mono font-semibold rounded-lg shrink-0 bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300"
        >
          {project.unit === 'imperial' ? 'FT/IN' : 'M/CM'}
        </button>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Mobile Drawer Backdrop */}
        {mobilePanelOpen && (
          <div
            className="lg:hidden fixed inset-0 z-20 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobilePanelOpen(false)}
          />
        )}

        {/* Left Sidebar Dock (Responsive slide-over drawer below lg) */}
        <aside
          className={`fixed lg:static inset-y-0 left-0 z-30 w-[86vw] max-w-[335px] lg:w-[330px] border-r border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] flex flex-col shrink-0 shadow-2xl lg:shadow-none transform transition-transform duration-200 ${
            mobilePanelOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          {/* Mobile Drawer Close Header */}
          <div className="lg:hidden px-3.5 py-2.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Studio Tools
            </span>
            <button
              type="button"
              onClick={() => setMobilePanelOpen(false)}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {/* Tab Rail */}
          <div className="grid grid-cols-4 p-1.5 gap-1 border-b border-slate-200 dark:border-white/[0.08]">
            {(
              [
                { id: 'build', label: 'Build', icon: <Hammer className="w-3.5 h-3.5" /> },
                { id: 'finishes', label: 'Finishes', icon: <Layers className="w-3.5 h-3.5" /> },
                { id: 'palette', label: 'Palette', icon: <Palette className="w-3.5 h-3.5" /> },
                { id: 'shop', label: 'Shop AI', icon: <Search className="w-3.5 h-3.5" /> },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setLeftTab(t.id)}
                className={`py-2 px-1 rounded-xl flex flex-col items-center gap-1 text-[10px] font-semibold transition ${
                  leftTab === t.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-4">
            {leftTab === 'build' && (
              <div className="flex flex-col gap-5">
                {/* Hero Product Link Card */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-600/15 via-violet-600/10 to-transparent border border-indigo-500/25">
                  <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200 flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-indigo-400" /> Add Any Real Furniture
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300/80 mt-1 leading-relaxed">
                    Instead of hunting through generic catalogs, paste any product link to pull real dimensions & generate its 3D model.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowLinkModal(true)}
                    className="mt-2.5 w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm transition"
                  >
                    + Import from Product Link
                  </button>
                </div>

                {/* Default Architectural Staples */}
                {(['Doors', 'Windows', 'TVs & Essentials'] as const).map((grp) => (
                  <div key={grp}>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      {grp}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {ARCHITECTURAL_STAPLES.filter((s) => s.group === grp).map((tpl) => {
                        const isPlacing = placingStaple?.name === tpl.name;
                        return (
                          <button
                            key={tpl.name}
                            type="button"
                            onClick={() => handleStapleClick(tpl)}
                            className={`p-2 rounded-xl border text-left transition flex flex-col gap-1.5 ${
                              isPlacing
                                ? 'border-indigo-500 bg-indigo-500/15 ring-2 ring-indigo-500/40'
                                : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] hover:border-indigo-500/40 hover:bg-indigo-50/40 dark:hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="w-full rounded-lg bg-slate-200/60 dark:bg-[#0d1018] p-1 flex items-center justify-center overflow-hidden">
                              <StaplePreviewSvg subtype={tpl.subtype} color={tpl.color} />
                            </div>
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-tight">
                              {tpl.name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {formatLength(tpl.dimensions.width, project.unit)} ×{' '}
                              {formatLength(tpl.dimensions.height, project.unit)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Placed Items Scene Outliner */}
                {project.items.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      In This Room ({project.items.length})
                    </div>
                    <div className="flex flex-col gap-1">
                      {project.items.map((it) => {
                        const thumb = proxyImageUrl(it.productMeta?.imageUrl);
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => setSelectedId(it.id)}
                            className={`px-2 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition ${
                              selectedId === it.id
                                ? 'bg-indigo-600 text-white'
                                : 'hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt=""
                                  className="w-7 h-7 rounded-md object-contain bg-white p-0.5 shrink-0"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded-md bg-slate-200/70 dark:bg-white/10 p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                                  <StaplePreviewSvg subtype={it.subtype} color={it.color} />
                                </div>
                              )}
                              <span className="truncate font-medium">{it.name}</span>
                            </div>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                selectedId === it.id ? 'text-indigo-200' : 'text-slate-400'
                              }`}
                            >
                              {it.kind}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {leftTab === 'finishes' && (
              <RoomFinishesPanel
                room={project.room}
                unit={project.unit}
                onChangeRoom={(nextRoom) => commitProject((p) => ({ ...p, room: nextRoom }))}
              />
            )}

            {leftTab === 'palette' && (
              <PalettePanel
                room={project.room}
                palettes={project.palettes}
                activePaletteId={project.activePaletteId}
                hasSelectedItem={Boolean(selectedItem)}
                onSavePalette={(pal: ColorPalette) =>
                  commitProject((p) => ({
                    ...p,
                    palettes: [pal, ...p.palettes.filter((x) => x.id !== pal.id)],
                    activePaletteId: pal.id,
                    style: pal.style,
                  }))
                }
                onSelectPalette={(id) =>
                  onUpdateProject({ ...project, activePaletteId: id })
                }
                onDeletePalette={(id) =>
                  commitProject((p) => ({
                    ...p,
                    palettes: p.palettes.filter((x) => x.id !== id),
                    activePaletteId: p.activePaletteId === id ? p.palettes[0]?.id : p.activePaletteId,
                  }))
                }
                onApplyToWall={(hex) =>
                  commitProject((p) => ({ ...p, room: { ...p.room, wallColor: hex } }))
                }
                onApplyToFloor={(hex) =>
                  commitProject((p) => ({ ...p, room: { ...p.room, floorColor: hex } }))
                }
                onApplyToCeiling={(hex) =>
                  commitProject((p) => ({ ...p, room: { ...p.room, ceilingColor: hex } }))
                }
                onApplyToSelected={(hex) => {
                  if (!selectedItem) return;
                  updateItem(selectedItem.id, {
                    color: hex,
                    blueprint: selectedItem.blueprint
                      ? {
                          ...selectedItem.blueprint,
                          parts: selectedItem.blueprint.parts.map((pt) =>
                            pt.color.toLowerCase() === selectedItem.color.toLowerCase()
                              ? { ...pt, color: hex }
                              : pt
                          ),
                        }
                      : undefined,
                  });
                }}
                onFindProductsWithPalette={() => setLeftTab('shop')}
              />
            )}

            {leftTab === 'shop' && (
              <ProductFinderPanel
                room={project.room}
                activePalette={activePalette}
                roomStyle={project.style}
                onAddItem={addItemToRoom}
              />
            )}
          </div>
        </aside>

        {/* Center 3D Viewport */}
        <main
          className={`flex-1 relative min-w-0 select-none ${
            sceneSettings.environment === 'studio'
              ? 'bg-gradient-to-b from-[#dde3ec] to-[#c7d0dd] dark:from-[#121622] dark:to-[#08090d]'
              : 'bg-[#090d16]'
          }`}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={cancelHoldInteract}
          onPointerCancel={cancelHoldInteract}
        >
          {/* Floating Camera / Lighting / AO / Outside Environment Settings Popover */}
          {showSceneSettings && (
            <SceneSettingsPopover
              settings={sceneSettings}
              unit={project.unit}
              onChange={updateSceneSettings}
              onReset={resetSceneSettings}
              onClose={() => setShowSceneSettings(false)}
            />
          )}

          {(() => {
            // Compute dynamic directional sun position & warmth color
            const az = (sceneSettings.sunAzimuth * Math.PI) / 180;
            const el = (sceneSettings.sunElevation * Math.PI) / 180;
            const sunDist = 14;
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
            const hemiSky =
              sceneSettings.environment === 'night_city'
                ? '#3b5284'
                : sceneSettings.environment === 'golden_sunset'
                  ? '#fda4af'
                  : '#f5f7ff';
            const aoContactOpacity = sceneSettings.aoEnabled
              ? Math.min(0.88, 0.14 + sceneSettings.aoIntensity * 0.44)
              : 0;

            return (
              <Canvas
                shadows={sceneSettings.shadowsEnabled}
                camera={{ position: [5.6, 4.4, 5.8], fov: sceneSettings.fov }}
                onPointerMissed={() => {
                  if (!placingStaple && !isFpv) setSelectedId(null);
                }}
              >
                <CameraRigAndWasd
                  preset={cameraPreset}
                  presetTrigger={presetTrigger}
                  wallHeight={project.room.wallHeight}
                  controlsRef={orbitControlsRef}
                  suppressInteractKey={
                    activeInteractItem || posture ? sceneSettings.interactKey.toLowerCase() : undefined
                  }
                />

                <FirstPersonController
                  active={isFpv}
                  fov={sceneSettings.fov}
                  exposure={sceneSettings.exposure}
                  playerHeight={sceneSettings.playerHeight}
                  posture={posture}
                  items={project.items}
                  onStandUp={() => setPosture(null)}
                  onTargetChange={setFpvTargetId}
                  onPointerLockChange={setPointerLocked}
                />

                {/* Dynamic Studio & Outdoor Lighting */}
                <ambientLight intensity={sceneSettings.ambientIntensity} />
                <hemisphereLight
                  args={[hemiSky, '#3a3530', Math.max(0.15, sceneSettings.ambientIntensity * 0.68)]}
                />
                <directionalLight
                  position={sunPosition}
                  intensity={sceneSettings.sunIntensity}
                  color={sunColor}
                  castShadow={sceneSettings.shadowsEnabled}
                  shadow-mapSize={[2048, 2048]}
                  shadow-camera-left={-9}
                  shadow-camera-right={9}
                  shadow-camera-top={9}
                  shadow-camera-bottom={-9}
                  shadow-bias={-0.0004}
                />
                <directionalLight
                  position={[-sunPosition[0] * 0.6, 6, -sunPosition[2] * 0.6]}
                  intensity={Math.max(0.1, sceneSettings.sunIntensity * 0.25)}
                  color="#dbeafe"
                />

                {/* Outside Environment (Default Studio Grid or Sky/Lawn/Sunset/Night City/Ocean/Forest) */}
                <OutsideEnvironment3D
                  preset={sceneSettings.environment}
                  theme={theme}
                  sunAzimuth={sceneSettings.sunAzimuth}
                  sunElevation={sceneSettings.sunElevation}
                />

                {/* Room Shell (Floor, Walls, Wallpaper, Ceiling + Crevice Ambient Occlusion) */}
                <RoomShell3D
                  room={project.room}
                  cutawayWalls={cutawayWalls}
                  aoEnabled={sceneSettings.aoEnabled}
                  aoIntensity={sceneSettings.aoIntensity}
                  onWallClick={placingStaple ? handleWallClick : undefined}
                />

                {/* Placed Architectural Items & AI Product 3D Models */}
                {project.items.map((item) => (
                  <InteractiveItem
                    key={item.id}
                    item={item}
                    selected={selectedId === item.id}
                    targeted={activeInteractItem?.id === item.id}
                    isFpv={isFpv}
                    transformMode={transformMode}
                    onSelect={() => {
                      if (!placingStaple && !isFpv) setSelectedId(item.id);
                    }}
                    onHoverInteract={setHoverInteractId}
                    onTransformChange={(pos, rotY) =>
                      updateItem(item.id, { position: pos, rotationY: rotY })
                    }
                    onDraggingChange={setIsDraggingGizmo}
                  />
                ))}

                {/* Ambient Occlusion Contact Shadows */}
                {sceneSettings.aoEnabled && (
                  <ContactShadows
                    position={[0, 0.003, 0]}
                    opacity={aoContactOpacity}
                    scale={16}
                    blur={Math.max(1.2, 2.6 - sceneSettings.aoIntensity * 0.5)}
                    far={4.2}
                  />
                )}

                <OrbitControls
                  ref={orbitControlsRef}
                  makeDefault
                  enabled={!isDraggingGizmo && !isFpv}
                  minDistance={1.2}
                  maxDistance={26}
                  maxPolarAngle={Math.PI / 2 - 0.02}
                  target={[0, project.room.wallHeight * 0.35, 0]}
                />
              </Canvas>
            );
          })()}

          {/* First-Person Center Crosshair + 2s Hold-Click Progress Ring */}
          {isFpv && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="relative flex items-center justify-center">
                {holdProgress > 0 && (
                  <svg className="w-11 h-11 -rotate-90 absolute" viewBox="0 0 44 44">
                    <circle
                      cx="22"
                      cy="22"
                      r="18"
                      fill="none"
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="22"
                      cy="22"
                      r="18"
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={113.1}
                      strokeDashoffset={113.1 * (1 - holdProgress)}
                    />
                  </svg>
                )}
                <div
                  className={`rounded-full transition-all ${
                    activeInteractItem
                      ? 'w-3 h-3 border-2 border-sky-400 bg-sky-400/30 shadow-[0_0_12px_rgba(56,189,248,0.8)]'
                      : 'w-2 h-2 bg-white/80 shadow-[0_0_6px_rgba(0,0,0,0.75)]'
                  }`}
                />
              </div>
            </div>
          )}

          {/* Orbit-mode 2s Hold-Click Progress Ring at Cursor */}
          {!isFpv && holdProgress > 0 && holdPos && (
            <div
              className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
              style={{ left: holdPos.x, top: holdPos.y }}
            >
              <svg className="w-12 h-12 -rotate-90" viewBox="0 0 44 44">
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="rgba(15,23,42,0.5)"
                  stroke="rgba(255,255,255,0.25)"
                  strokeWidth="3"
                />
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={113.1}
                  strokeDashoffset={113.1 * (1 - holdProgress)}
                />
              </svg>
            </div>
          )}

          {/* First-Person Walk HUD Bar (Height Slider + Posture + Exit) */}
          {isFpv && (
            <div className="absolute top-3 left-3 z-20 max-w-[calc(100%-1.5rem)] flex flex-wrap items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-black/70 backdrop-blur-xl border border-white/15 text-white shadow-xl text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <Footprints className="w-4 h-4" />
                <span>
                  {posture && postureItem
                    ? `${posture.kind === 'sit' ? 'Sitting on' : 'Lying on'} ${postureItem.name}`
                    : 'First-Person Walk'}
                </span>
              </div>

              <div className="flex items-center gap-2 border-l border-white/15 pl-2.5">
                <span className="text-[11px] text-slate-300">Height</span>
                <input
                  type="range"
                  min={1.25}
                  max={2.1}
                  step={0.02}
                  value={sceneSettings.playerHeight}
                  onChange={(e) => updateSceneSettings({ playerHeight: parseFloat(e.target.value) })}
                  className="w-20 sm:w-24 accent-emerald-400"
                />
                <span className="font-mono text-[11px] text-emerald-300 w-12">
                  {formatLength(sceneSettings.playerHeight, project.unit)}
                </span>
              </div>

              {posture && (
                <button
                  type="button"
                  onClick={() => setPosture(null)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-semibold transition"
                >
                  {posture.kind === 'sit' ? 'Stand Up' : 'Get Up'}
                </button>
              )}

              <button
                type="button"
                onClick={() => switchCameraPreset('orbit')}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold transition"
              >
                Exit Walk
              </button>
            </div>
          )}

          {/* Interactive Prompt Pill (Sit / Lie Down / Turn On TV / Stand Up) */}
          {(activeInteractItem && activeInteraction) || posture ? (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-sky-400/40 text-white shadow-2xl text-xs">
              <span className="px-2 py-0.5 rounded-md bg-sky-500 text-slate-950 font-mono font-bold uppercase text-[11px]">
                {sceneSettings.interactKey}
              </span>
              <span className="font-medium truncate">
                {activeInteractItem && activeInteraction
                  ? `${activeInteraction.label} — ${activeInteractItem.name}`
                  : posture?.kind === 'sit'
                    ? 'Stand Up'
                    : 'Get Up'}
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-300 border-l border-white/15 pl-2">
                or Hold Click (2s)
              </span>
              <button
                type="button"
                onClick={() => handleInteractWithItem(activeInteractItem)}
                className="px-2.5 py-1 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 text-sky-200 font-semibold transition shrink-0"
              >
                {activeInteractItem && activeInteraction
                  ? activeInteraction.label
                  : posture?.kind === 'sit'
                    ? 'Stand'
                    : 'Get Up'}
              </button>
            </div>
          ) : null}

          {/* Wall-Placement Banner */}
          {placingStaple && (
            <div className="absolute top-3 sm:top-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-indigo-600 text-white shadow-xl shadow-indigo-600/35 flex flex-wrap items-center justify-center gap-2 sm:gap-3 text-xs font-medium text-center">
              <span>
                Click any wall in 3D to snap <strong>{placingStaple.name}</strong> flush onto it
              </span>
              <button
                type="button"
                onClick={handleQuickPlaceWallItem}
                className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-semibold transition"
              >
                Auto-Place
              </button>
              <button
                type="button"
                onClick={() => setPlacingStaple(null)}
                className="p-1 rounded-lg hover:bg-white/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Bottom Floating Quick Controls */}
          <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-1.5rem)] flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-2xl bg-white/85 dark:bg-[#11141d]/85 backdrop-blur-xl border border-slate-200 dark:border-white/10 shadow-lg text-xs">
            {isFpv ? (
              <span className="text-[11px] text-slate-600 dark:text-slate-300 px-1 truncate">
                WASD Walk · Shift Jog · Drag or Double-Click Look ·{' '}
                <strong className="uppercase">{sceneSettings.interactKey}</strong> / Hold Click (2s) Interact
                {pointerLocked ? ' · ESC unlock mouse' : ''}
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setTransformMode('translate')}
                  className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition shrink-0 ${
                    transformMode === 'translate'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10'
                  }`}
                  title="Move Tool (G)"
                >
                  <Move className="w-3.5 h-3.5" /> Move
                </button>
                <button
                  type="button"
                  onClick={() => setTransformMode('rotate')}
                  className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition shrink-0 ${
                    transformMode === 'rotate'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10'
                  }`}
                  title="Rotate Tool (R)"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Rotate
                </button>
                <span className="hidden md:inline text-[11px] text-slate-400 pl-2 border-l border-slate-300 dark:border-white/10 truncate">
                  WASD move · Q/E up/down · Drag orbit · Hover + {sceneSettings.interactKey.toUpperCase()} / Hold 2s interact
                </span>
              </>
            )}
          </div>

          {/* Right Floating Item Inspector (Bottom sheet on phones, floating card on sm+) */}
          {selectedItem && (
            <div className="absolute inset-x-3 bottom-16 max-h-[45dvh] sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-72 sm:max-h-[calc(100%-5.5rem)] z-20 overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#11141d]/95 backdrop-blur-xl shadow-2xl p-3.5 sm:p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <input
                    type="text"
                    value={selectedItem.name}
                    onChange={(e) => updateItem(selectedItem.id, { name: e.target.value })}
                    className="w-full font-semibold text-sm bg-transparent border-b border-transparent focus:border-indigo-500 focus:outline-none text-slate-900 dark:text-white"
                  />
                  <div className="text-[11px] text-slate-400 capitalize mt-0.5">
                    {selectedItem.productMeta?.retailer
                      ? `${selectedItem.productMeta.retailer} · ${selectedItem.productMeta.price || selectedItem.kind}`
                      : `${selectedItem.kind} · ${selectedItem.mountType} mounted`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Preview Image in Inspector */}
              {selectedItem.productMeta?.imageUrl ? (
                <div className="h-28 rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 bg-white flex items-center justify-center p-2">
                  <img
                    src={proxyImageUrl(selectedItem.productMeta.imageUrl)}
                    alt={selectedItem.name}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
              ) : (
                <div className="h-20 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-[#0d1018] flex items-center justify-center p-2">
                  <StaplePreviewSvg subtype={selectedItem.subtype} color={selectedItem.color} />
                </div>
              )}

              {/* Action Buttons */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateItem(selectedItem.id, {
                      rotationY: selectedItem.rotationY + Math.PI / 2,
                    })
                  }
                  className="py-1.5 px-2 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <RotateCw className="w-3 h-3" /> 90°
                </button>
                <button
                  type="button"
                  onClick={duplicateSelected}
                  className="py-1.5 px-2 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Clone
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="py-1.5 px-2 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-[11px] font-medium flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>

              {/* Interactive Action Button (TV On/Off, Sit, Lie Down, Door, Light) */}
              {(() => {
                const info = detectItemInteraction(selectedItem);
                if (!info) return null;
                return (
                  <button
                    type="button"
                    onClick={() => handleInteractWithItem(selectedItem)}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                      info.kind === 'tv' && selectedItem.interactiveState?.isOn
                        ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-sm'
                        : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 border border-sky-500/30'
                    }`}
                  >
                    {info.kind === 'tv' ? (
                      <Power className="w-3.5 h-3.5" />
                    ) : info.kind === 'sit' ? (
                      <Armchair className="w-3.5 h-3.5" />
                    ) : info.kind === 'lie' ? (
                      <Bed className="w-3.5 h-3.5" />
                    ) : (
                      <Power className="w-3.5 h-3.5" />
                    )}
                    {info.label}
                  </button>
                );
              })()}

              {/* Dimensions Editor + Reset to Product Dimensions */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Dimensions ({project.unit === 'imperial' ? 'inches' : 'cm'})
                  </div>
                  {(selectedItem.kind === 'product' ||
                    Boolean(selectedItem.originalDimensions) ||
                    Boolean(selectedItem.modelUrl)) && (
                    <button
                      type="button"
                      onClick={() => {
                        const orig =
                          selectedItem.originalDimensions ||
                          selectedItem.blueprint?.boundingBox ||
                          selectedItem.dimensions;
                        updateItem(selectedItem.id, {
                          dimensions: { ...orig },
                        });
                      }}
                      title="Restore original product dimensions"
                      className="text-[10px] font-semibold text-indigo-500 hover:text-indigo-400 flex items-center gap-1 transition"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> Reset to Product Dimensions
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['width', 'depth', 'height'] as const).map((k) => (
                    <div
                      key={k}
                      className="p-1.5 rounded-lg bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10"
                    >
                      <div className="text-[9px] uppercase text-slate-400">{k[0]}</div>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={formatDim(selectedItem.dimensions[k])}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v) && v > 0) {
                            updateItem(selectedItem.id, {
                              dimensions: { ...selectedItem.dimensions, [k]: parseDim(v) },
                            });
                          }
                        }}
                        className="w-full bg-transparent text-xs font-mono font-semibold focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Model Texture Color & Lighting Adjustments (Brightness, Contrast, Saturation, Hue, Warmth, Finish) */}
              {(selectedItem.kind === 'product' || Boolean(selectedItem.modelUrl)) && (() => {
                const adj = normalizeTextureAdjustments(selectedItem.textureAdjustments);
                const modified = !isDefaultTextureAdjustments(adj);
                const setAdj = (patch: Partial<ModelTextureAdjustments>) => {
                  updateItem(selectedItem.id, {
                    textureAdjustments: { ...adj, ...patch },
                  });
                };
                return (
                  <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setShowTextureSliders((s) => !s)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-400 transition"
                      >
                        <SunMedium className="w-3.5 h-3.5 text-amber-400" />
                        Texture Color & Lighting
                        {modified && (
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                        )}
                        {showTextureSliders ? (
                          <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                      {modified && (
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(selectedItem.id, {
                              textureAdjustments: { ...DEFAULT_TEXTURE_ADJUSTMENTS },
                            })
                          }
                          className="text-[10px] text-indigo-500 hover:underline font-medium"
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    {showTextureSliders && (
                      <div className="mt-2.5 flex flex-col gap-2 text-[11px]">
                        {(
                          [
                            { key: 'brightness', label: 'Brightness', min: 25, max: 200, step: 2, fmt: (v: number) => `${v}%` },
                            { key: 'contrast', label: 'Contrast', min: 25, max: 200, step: 2, fmt: (v: number) => `${v}%` },
                            { key: 'saturation', label: 'Saturation', min: 0, max: 220, step: 2, fmt: (v: number) => `${v}%` },
                            { key: 'hue', label: 'Hue Shift', min: -180, max: 180, step: 2, fmt: (v: number) => `${v}°` },
                            { key: 'warmth', label: 'Warmth / Temp', min: -50, max: 50, step: 1, fmt: (v: number) => (v > 0 ? `+${v}` : `${v}`) },
                            { key: 'emissiveBoost', label: 'Light Lift', min: 0, max: 0.6, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                            { key: 'roughness', label: 'Roughness', min: -0.5, max: 0.5, step: 0.02, fmt: (v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)) },
                            { key: 'metalness', label: 'Metalness', min: -0.5, max: 0.5, step: 0.02, fmt: (v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)) },
                          ] as const
                        ).map((sl) => (
                          <div key={sl.key}>
                            <div className="flex justify-between text-slate-500 dark:text-slate-400 mb-0.5">
                              <span>{sl.label}</span>
                              <span className="font-mono text-indigo-500 dark:text-indigo-300">
                                {sl.fmt(adj[sl.key])}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={sl.min}
                              max={sl.max}
                              step={sl.step}
                              value={adj[sl.key]}
                              onChange={(e) => setAdj({ [sl.key]: parseFloat(e.target.value) })}
                              className="w-full accent-indigo-500 h-1.5"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Elevation slider for wall-mounted items */}
              {selectedItem.mountType === 'wall' && (
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Wall Height (Elevation)</span>
                    <span className="font-mono">{formatLength(selectedItem.position[1], project.unit)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.5, project.room.wallHeight - selectedItem.dimensions.height)}
                    step={0.05}
                    value={selectedItem.position[1]}
                    onChange={(e) => {
                      const y = parseFloat(e.target.value);
                      updateItem(selectedItem.id, {
                        position: [selectedItem.position[0], y, selectedItem.position[2]],
                        elevation: y,
                      });
                    }}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {/* Color Finish Editor */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-white/10">
                <span className="text-xs text-slate-500 dark:text-slate-300">Primary Color</span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-slate-400">{selectedItem.color}</span>
                  <input
                    type="color"
                    value={selectedItem.color}
                    onChange={(e) => {
                      const nextHex = e.target.value;
                      updateItem(selectedItem.id, {
                        color: nextHex,
                        blueprint: selectedItem.blueprint
                          ? {
                              ...selectedItem.blueprint,
                              parts: selectedItem.blueprint.parts.map((pt) =>
                                pt.color.toLowerCase() === selectedItem.color.toLowerCase()
                                  ? { ...pt, color: nextHex }
                                  : pt
                              ),
                            }
                          : undefined,
                      });
                    }}
                    className="w-6 h-6 rounded border border-slate-300 dark:border-white/20"
                  />
                </div>
              </div>

              {/* Quick Active Palette Swatches */}
              {activePalette && (
                <div>
                  <div className="text-[10px] text-slate-400 mb-1">Apply from Active Palette:</div>
                  <div className="flex items-center gap-1.5">
                    {activePalette.colors.map((c, idx) => (
                      <button
                        key={idx}
                        type="button"
                        title={c.name}
                        onClick={() =>
                          updateItem(selectedItem.id, {
                            color: c.hex,
                            blueprint: selectedItem.blueprint
                              ? {
                                  ...selectedItem.blueprint,
                                  parts: selectedItem.blueprint.parts.map((pt) =>
                                    pt.color.toLowerCase() === selectedItem.color.toLowerCase()
                                      ? { ...pt, color: c.hex }
                                      : pt
                                  ),
                                }
                              : undefined,
                          })
                        }
                        className="w-6 h-6 rounded-md border border-black/20 dark:border-white/20 hover:scale-110 transition"
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Edit .GLB Mesh (Crop / Erase / Paint) for ANY placed .GLB item */}
              {selectedItem.modelUrl && (
                <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditingGlbItemId(selectedItem.id)}
                    className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition"
                  >
                    <Crop className="w-3.5 h-3.5" /> Edit .GLB (Crop / Erase / Paint)
                  </button>
                </div>
              )}

              {/* Product Link Metadata */}
              {selectedItem.productMeta?.url && (
                <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex flex-col gap-1.5">
                  {selectedItem.productMeta.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-3">
                      {selectedItem.productMeta.description}
                    </p>
                  )}
                  <a
                    href={selectedItem.productMeta.url}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    Open Original Product <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {!selectedItem.modelUrl && selectedItem.productMeta.imageUrl && (
                    <button
                      type="button"
                      disabled={upgradingGlb}
                      onClick={async () => {
                        setUpgradingGlb(true);
                        setInspectorGlbErr(null);
                        try {
                          const res = await apiGenerateGlb({
                            imageUrl: selectedItem.productMeta?.imageUrl,
                          });
                          if (res.ok && res.modelUrl) {
                            let finalUrl = res.modelUrl;
                            if (finalUrl.startsWith('/api/model-proxy?')) {
                              try {
                                finalUrl = await cacheRemoteGlbInBrowser(finalUrl);
                              } catch {
                                // keep proxied URL
                              }
                            }
                            updateItem(selectedItem.id, {
                              modelUrl: finalUrl,
                              productMeta: {
                                ...selectedItem.productMeta!,
                                meshEngine: res.engine,
                              },
                            });
                          } else {
                            setInspectorGlbErr(
                              res.needsToken
                                ? 'Hugging Face ZeroGPU hit its anonymous IP limit. Retry later, switch Spaces in Settings, or add an optional free HF token.'
                                : res.error || 'Could not generate .GLB mesh.'
                            );
                          }
                        } finally {
                          setUpgradingGlb(false);
                        }
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold transition"
                    >
                      {upgradingGlb ? 'Generating .GLB...' : 'Generate Real .GLB Mesh'}
                    </button>
                  )}
                  {inspectorGlbErr && (
                    <div className="text-[10px] text-amber-500 bg-amber-500/10 px-2 py-1.5 rounded-lg">
                      {inspectorGlbErr}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Product Link → 3D Modal */}
      {showLinkModal && (
        <ProductLinkModal
          unit={project.unit}
          activePalette={activePalette}
          onClose={() => setShowLinkModal(false)}
          onAddItem={addItemToRoom}
          onOpenSettings={onOpenSettings}
        />
      )}

      {/* Interactive 3D .GLB Crop / Erase / Paint Bucket Editor for Placed Items */}
      {editingGlbItemId && (() => {
        const target = project.items.find((i) => i.id === editingGlbItemId);
        if (!target || !target.modelUrl) return null;
        return (
          <GlbEditorModal
            modelUrl={target.modelUrl}
            initialDimensions={target.dimensions}
            unit={project.unit}
            activePalette={activePalette}
            onClose={() => setEditingGlbItemId(null)}
            onSave={({ modelUrl: nextUrl, dimensions: nextDims }) => {
              updateItem(target.id, {
                modelUrl: nextUrl,
                dimensions: nextDims,
              });
              setEditingGlbItemId(null);
            }}
          />
        );
      })()}
    </div>
  );
};
