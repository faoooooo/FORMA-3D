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
  Home,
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
  Ruler,
  FileDown,
} from 'lucide-react';
import {
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TEXTURE_ADJUSTMENTS,
  type ColorPalette,
  type House,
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
  polygonBounds,
  type WallSegment,
} from '../../../shared/geometry';
import { RoomShell3D } from '../three/RoomShell3D';
import { ArchitecturalItem3D } from '../three/ArchitecturalItems3D';
import { OutsideEnvironment3D } from '../three/OutsideEnvironment3D';
import { HouseArrivalGhost } from '../three/HouseArrivalGhost';
import { FirstPersonController, type ActivePosture } from '../three/FirstPersonController';
import {
  PlacementAndDragController,
  clampPositionToWalls,
  snapItemToWall,
} from '../three/PlacementAndDragController';
import { SceneSettingsPopover } from './SceneSettingsPopover';
import { BlueprintView2D } from './BlueprintView2D';
import { RoomFinishesPanel } from './RoomFinishesPanel';
import { PalettePanel } from './PalettePanel';
import { ProductFinderPanel } from './ProductFinderPanel';
import { ProductLinkModal } from './ProductLinkModal';
import { GlbEditorModal } from './GlbEditorModal';
import { StaplePreviewSvg } from './StaplePreviewSvg';
import {
  StapleThumbnailQueue,
  getCachedRoomThumb,
  type StapleSpec,
} from '../three/PreviewThumbnailGenerator';
import {
  BUILD_CATALOG,
  BUILD_CATEGORIES,
  type BuildCatalogItem,
  type BuildCategoryId,
} from '../../lib/buildCatalog';
import {
  findDoorPortals,
  getVirtualSharedDoorsForRoom,
  type DoorPortalTarget,
} from '../../lib/doorPortals';
import { apiGenerateGlb, proxyImageUrl } from '../../lib/api';
import { cacheRemoteGlbInBrowser } from '../../lib/modelStore';
import { detectItemInteraction, isSeatItem } from '../../lib/interactions';
import { getEditablePartsForItem } from '../../lib/itemParts';
import { isDefaultTextureAdjustments, normalizeTextureAdjustments } from '../../lib/textureAdjust';
import { exportRoomToJson } from '../../lib/roomExport';
import { useIsMobile } from '../../lib/useIsMobile';
import { findNearestWallIndex } from '../../lib/cutawayEffects';
import { checkWallOpeningOverlap } from '../../lib/placementRules';
import { MobileFpvControls } from './MobileFpvControls';

interface StudioEditorProps {
  project: Project;
  theme: 'dark' | 'light';
  hasAiKey: boolean;
  backLabel?: string;
  enteredFromHouse?: boolean;
  holdArrivalGhostFade?: boolean;
  activeHouseId?: string | null;
  activeHouseSceneSettings?: Partial<SceneSettings>;
  allHouses?: House[];
  allProjects?: Project[];
  onPortalJump?: (targetProjectId: string, houseId: string) => void;
  onSelectSceneryHouse?: (houseId: string) => void;
  onEnterHouse?: (
    houseId: string,
    captured?: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null,
    exitPose?: {
      pos: [number, number, number];
      target: [number, number, number];
    } | null
  ) => void;
  onCanvasReady?: () => void;
  onUpdateProject: (updated: Project) => void;
  onBack: (
    captured?: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null,
    exitPose?: {
      pos: [number, number, number];
      target: [number, number, number];
    } | null
  ) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

type LeftTab = 'build' | 'finishes' | 'palette' | 'shop';
type CameraPreset = 'orbit' | 'blueprint' | 'fpv';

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
    name: 'Wall-Mounted TV',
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
    name: 'Standing TV',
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

// Smoothly zooms out from the current interior camera FIRST before swapping back to the House!
const ExitToHouseZoom: React.FC<{
  active: boolean;
  roomPoints: Project['room']['points'];
  wallHeight: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onComplete: (
    captured: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null,
    exitPose: { pos: [number, number, number]; target: [number, number, number] }
  ) => void;
}> = ({ active, roomPoints, wallHeight, controlsRef, onComplete }) => {
  const { camera, gl, scene } = useThree();
  const stateRef = useRef<{
    startTime: number;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
    done: boolean;
  } | null>(null);

  useFrame(() => {
    if (!active) {
      stateRef.current = null;
      return;
    }
    const now = performance.now();
    if (!stateRef.current) {
      const b = polygonBounds(roomPoints);
      const cx = b.minX + b.width / 2;
      const cz = b.minY + b.depth / 2;
      stateRef.current = {
        startTime: now,
        startPos: camera.position.clone(),
        startTarget: controlsRef.current
          ? controlsRef.current.target.clone()
          : new THREE.Vector3(cx, wallHeight * 0.4, cz),
        endPos: new THREE.Vector3(cx + 8.5, Math.max(7.2, wallHeight + 5.2), cz + 10.5),
        endTarget: new THREE.Vector3(cx, Math.min(1.4, wallHeight * 0.42), cz),
        done: false,
      };
    }
    const st = stateRef.current;
    if (st.done) return;

    const DURATION = 540;
    const rawT = Math.min(1, (now - st.startTime) / DURATION);
    const eased = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    camera.position.lerpVectors(st.startPos, st.endPos, eased);
    if (controlsRef.current) {
      controlsRef.current.target.lerpVectors(st.startTarget, st.endTarget, eased);
      controlsRef.current.update();
    } else {
      const curT = new THREE.Vector3().lerpVectors(st.startTarget, st.endTarget, eased);
      camera.lookAt(curT);
    }

    if (rawT >= 1) {
      st.done = true;
      let capture: {
        url: string;
        rect: { top: number; left: number; width: number; height: number };
      } | null = null;
      try {
        gl.render(scene, camera);
        const r = gl.domElement.getBoundingClientRect();
        const url = gl.domElement.toDataURL('image/jpeg', 0.92);
        if (url && r.width > 0 && r.height > 0) {
          capture = { url, rect: { top: r.top, left: r.left, width: r.width, height: r.height } };
        }
      } catch {
        capture = null;
      }
      onComplete(capture, {
        pos: [st.endPos.x, st.endPos.y, st.endPos.z],
        target: [st.endTarget.x, st.endTarget.y, st.endTarget.z],
      });
    }
  });

  return null;
};

// Camera preset + smooth WASD (+ Q/E + Shift) movement controller working seamlessly on top of OrbitControls
const CameraRigAndWasd: React.FC<{
  preset: CameraPreset;
  presetTrigger: number;
  wallHeight: number;
  roomPoints: Project['room']['points'];
  enteredFromHouse: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}> = ({ preset, presetTrigger, wallHeight, roomPoints, enteredFromHouse, controlsRef }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const usedArrivalPoseRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (preset !== 'orbit') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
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
  }, [preset]);

  useEffect(() => {
    if (preset !== 'orbit') return;
    const controls = controlsRef.current;
    // Match HouseEditor's exact interior landing pose on initial entry from a House!
    if (enteredFromHouse && !usedArrivalPoseRef.current && presetTrigger === 0 && roomPoints.length >= 3) {
      usedArrivalPoseRef.current = true;
      const b = polygonBounds(roomPoints);
      const insetX = Math.max(0.5, b.width * 0.16);
      const insetZ = Math.max(0.5, b.depth * 0.16);
      const tx = b.minX + b.width * 0.36;
      const tz = b.minY + b.depth * 0.36;
      const ty = Math.min(wallHeight * 0.42, 1.05);
      camera.position.set(b.maxX - insetX, Math.min(wallHeight - 0.35, 1.65), b.maxY - insetZ);
      if (controls) {
        controls.target.set(tx, ty, tz);
        controls.update();
      } else {
        camera.lookAt(tx, ty, tz);
      }
      return;
    }
    camera.position.set(5.6, Math.max(4.2, wallHeight * 1.6), 5.8);
    if (controls) {
      controls.target.set(0, wallHeight * 0.35, 0);
      controls.update();
    } else {
      camera.lookAt(0, wallHeight * 0.35, 0);
    }
  }, [preset, presetTrigger, camera, wallHeight, controlsRef, enteredFromHouse, roomPoints]);

  useFrame((_state, delta) => {
    if (preset !== 'orbit') return;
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
  placingActive: boolean;
  surfaceDragging: boolean;
  cutawayState: 'normal' | 'dot_matrix' | 'hidden';
  anchoredWallIndex: number | null;
  wallFadeMapRef: React.MutableRefObject<Record<number, number>>;
  transformMode: 'translate' | 'rotate';
  onSelect: () => void;
  onStartSurfaceDrag: () => void;
  onDoorDoubleClick: () => void;
  onDoorPortalHoldStart: (clientX: number, clientY: number) => void;
  onDoorHoverChange: (hovered: boolean) => void;
  onSeatHeightDetected: (seatHeightM: number) => void;
  onTransformChange: (pos: [number, number, number], rotY: number) => void;
  onDraggingChange: (dragging: boolean) => void;
}

const InteractiveItem: React.FC<InteractiveItemProps> = ({
  item,
  selected,
  targeted,
  isFpv,
  placingActive,
  surfaceDragging,
  cutawayState,
  anchoredWallIndex,
  wallFadeMapRef,
  transformMode,
  onSelect,
  onStartSurfaceDrag,
  onDoorDoubleClick,
  onDoorPortalHoldStart,
  onDoorHoverChange,
  onSeatHeightDetected,
  onTransformChange,
  onDraggingChange,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [groupObj, setGroupObj] = useState<THREE.Group | null>(null);
  const interaction = useMemo(() => detectItemInteraction(item), [item]);
  const isWallLockedOpening = item.kind === 'door' || item.kind === 'window';
  const isCutawayHidden = cutawayState === 'hidden';

  useEffect(() => {
    setGroupObj(groupRef.current);
  }, []);

  // Safety guarantee: release camera lock if TransformControls unmounts mid-drag
  useEffect(() => {
    return () => {
      onDraggingChange(false);
    };
  }, [onDraggingChange]);

  return (
    <>
      <group
        ref={groupRef}
        position={item.position}
        rotation={[0, item.rotationY, 0]}
        userData={{ interactItemId: !isCutawayHidden && interaction ? item.id : undefined }}
        onPointerOver={(e) => {
          if (item.kind === 'door' && !isCutawayHidden) {
            e.stopPropagation();
            onDoorHoverChange(true);
          }
        }}
        onPointerOut={() => {
          if (item.kind === 'door') onDoorHoverChange(false);
        }}
        onPointerDown={(e) => {
          if (isFpv || placingActive || isCutawayHidden) return;
          if (e.button !== 0) return;
          if (item.kind === 'door') {
            onDoorPortalHoldStart(e.clientX, e.clientY);
          }
          // AFTER an object is selected in Orbit, clicking & holding left-click on it drags it across floor & walls!
          if (!selected) return;
          e.stopPropagation();
          onStartSurfaceDrag();
        }}
        onClick={(e) => {
          if (isFpv || placingActive || isCutawayHidden) return;
          e.stopPropagation();
          if (!selected) onSelect();
        }}
        onDoubleClick={(e) => {
          if (isFpv || placingActive || isCutawayHidden) return;
          if (item.kind === 'door') {
            e.stopPropagation();
            onDoorDoubleClick();
          }
        }}
      >
        <ArchitecturalItem3D
          item={item}
          selected={selected && !isFpv && !isCutawayHidden}
          targeted={isFpv && targeted && !isCutawayHidden}
          cutawayState={cutawayState}
          anchoredWallIndex={anchoredWallIndex}
          wallFadeMapRef={wallFadeMapRef}
          onSeatHeightDetected={onSeatHeightDetected}
        />
      </group>

      {/* Free-space TransformControls hidden for Doors/Windows so they remain STRICTLY on walls! */}
      {selected && !isFpv && !placingActive && !surfaceDragging && !isWallLockedOpening && !isCutawayHidden && groupObj && (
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
  backLabel = 'Back to Projects',
  enteredFromHouse = false,
  holdArrivalGhostFade = false,
  activeHouseId = null,
  activeHouseSceneSettings,
  allHouses = [],
  allProjects = [],
  onPortalJump,
  onSelectSceneryHouse,
  onEnterHouse,
  onCanvasReady,
  onUpdateProject,
  onBack,
  onToggleTheme,
  onOpenSettings,
}) => {
  const isMobile = useIsMobile();
  const [buildCategory, setBuildCategory] = useState<BuildCategoryId>('architecture');
  const [hoveredDoorId, setHoveredDoorId] = useState<string | null>(null);
  const [portalPicker, setPortalPicker] = useState<{
    x: number;
    y: number;
    targets: DoorPortalTarget[];
  } | null>(null);
  const [portalFade, setPortalFade] = useState(0);
  const [doorHoldProgress, setDoorHoldProgress] = useState(0);
  const [doorHoldPos, setDoorHoldPos] = useState<{ x: number; y: number } | null>(null);
  const doorHoldRafRef = useRef<number | null>(null);
  const doorHoldStartRef = useRef<{ t: number; x: number; y: number; doorId: string } | null>(null);
  const [exportingJson, setExportingJson] = useState(false);
  const [hiddenWallIndices, setHiddenWallIndices] = useState<Set<number>>(() => new Set());
  const [snapHint, setSnapHint] = useState<string | null>(null);
  const [openingError, setOpeningError] = useState<string | null>(null);
  const [arrivalVeil, setArrivalVeil] = useState(enteredFromHouse);
  const [stapleThumbs, setStapleThumbs] = useState<Record<string, string>>({});
  const stapleSpecs = useMemo<StapleSpec[]>(
    () =>
      BUILD_CATALOG.filter((s) => s.category === buildCategory).map((s) => ({
        subtype: s.subtype,
        name: s.name,
        kind: s.kind,
        dimensions: s.dimensions,
        color: s.color,
        secondaryColor: s.secondaryColor,
        mountType: s.mountType,
      })),
    [buildCategory]
  );
  const handleStapleThumbUpdate = useCallback((patch: Record<string, string>) => {
    setStapleThumbs((prev) => ({ ...prev, ...patch }));
  }, []);

  // Virtual shared doors inherited from touching neighbor rooms in a House!
  // Automatically appear when connected & disappear when disconnected or source door is deleted!
  const virtualSharedDoors = useMemo(() => {
    if (!allHouses.length) return [];
    return getVirtualSharedDoorsForRoom(
      project.id,
      activeHouseId,
      allHouses,
      allProjects.length ? allProjects : [project]
    );
  }, [project, activeHouseId, allHouses, allProjects]);

  const [virtualDoorOpenMap, setVirtualDoorOpenMap] = useState<Record<string, boolean>>({});

  // Portal targets for the currently hovered door across all Houses (supports both real & virtual shared doors!)
  const hoveredDoorPortals = useMemo(() => {
    if (!hoveredDoorId || !allHouses.length) return [];
    const vd = virtualSharedDoors.find((v) => v.id === hoveredDoorId);
    if (vd) {
      return [
        {
          houseId: vd.houseId,
          houseName: vd.houseName,
          targetProjectId: vd.sourceProjectId,
          targetRoomName: vd.sourceRoomName,
          targetInstanceId: vd.sourceInstanceId,
        },
      ];
    }
    const door = project.items.find((i) => i.id === hoveredDoorId && i.kind === 'door');
    if (!door) return [];
    return findDoorPortals(project.id, door, allHouses, allProjects.length ? allProjects : [project]);
  }, [hoveredDoorId, virtualSharedDoors, project, allHouses, allProjects]);

  const executePortalFadeJump = useCallback(
    (targetProjectId: string, houseId: string) => {
      if (!onPortalJump) return;
      setPortalPicker(null);
      setPortalFade(1);
      window.setTimeout(() => {
        onPortalJump(targetProjectId, houseId);
        setPortalFade(0);
      }, 240);
    },
    [onPortalJump]
  );

  const cancelDoorPortalHold = useCallback(() => {
    if (doorHoldRafRef.current) cancelAnimationFrame(doorHoldRafRef.current);
    doorHoldRafRef.current = null;
    doorHoldStartRef.current = null;
    setDoorHoldProgress(0);
    setDoorHoldPos(null);
  }, []);

  const triggerDoorPortal = useCallback(
    (doorId: string, clientX: number, clientY: number) => {
      if (!onPortalJump) return;
      const vd = virtualSharedDoors.find((v) => v.id === doorId);
      if (vd) {
        executePortalFadeJump(vd.sourceProjectId, vd.houseId);
        return;
      }
      const door = project.items.find((i) => i.id === doorId && i.kind === 'door');
      if (!door) return;
      const targets = findDoorPortals(
        project.id,
        door,
        allHouses,
        allProjects.length ? allProjects : [project]
      );
      if (targets.length === 0) return;
      if (targets.length === 1) {
        executePortalFadeJump(targets[0].targetProjectId, targets[0].houseId);
      } else {
        setPortalPicker({
          x: Math.min(window.innerWidth - 260, Math.max(16, clientX)),
          y: Math.min(window.innerHeight - 220, Math.max(64, clientY)),
          targets,
        });
      }
    },
    [virtualSharedDoors, project, allHouses, allProjects, onPortalJump, executePortalFadeJump]
  );

  const startDoorPortalHold = useCallback(
    (doorId: string, clientX: number, clientY: number) => {
      if (!onPortalJump) return;
      const vd = virtualSharedDoors.find((v) => v.id === doorId);
      const targets = vd
        ? [{ houseId: vd.houseId }]
        : (() => {
            const door = project.items.find((i) => i.id === doorId && i.kind === 'door');
            if (!door) return [];
            return findDoorPortals(
              project.id,
              door,
              allHouses,
              allProjects.length ? allProjects : [project]
            );
          })();
      if (targets.length === 0) return;
      cancelDoorPortalHold();
      doorHoldStartRef.current = { t: performance.now(), x: clientX, y: clientY, doorId };
      const HOLD_MS = 1000; // 1 second total hold to jump rooms
      const SHOW_RING_AFTER_MS = 160; // don't flash ring on single click or double click!
      const tick = () => {
        const st = doorHoldStartRef.current;
        if (!st) return;
        const elapsed = performance.now() - st.t;
        if (elapsed >= SHOW_RING_AFTER_MS) {
          setDoorHoldPos({ x: st.x, y: st.y });
          const p = Math.min(1, (elapsed - SHOW_RING_AFTER_MS) / (HOLD_MS - SHOW_RING_AFTER_MS));
          setDoorHoldProgress(p);
        }
        if (elapsed >= HOLD_MS) {
          const { x, y, doorId: id } = st;
          cancelDoorPortalHold();
          triggerDoorPortal(id, x, y);
        } else {
          doorHoldRafRef.current = requestAnimationFrame(tick);
        }
      };
      doorHoldRafRef.current = requestAnimationFrame(tick);
    },
    [virtualSharedDoors, project, allHouses, allProjects, onPortalJump, cancelDoorPortalHold, triggerDoorPortal]
  );

  // Global E (open/close door), F (portal jump), drag-cancel for door hold & guaranteed gizmo unlock!
  useEffect(() => {
    const onGlobalMove = (e: PointerEvent) => {
      const st = doorHoldStartRef.current;
      if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) {
        // User started dragging the door — immediately hide ring & cancel portal hold!
        cancelDoorPortalHold();
      }
    };
    const onGlobalUp = () => {
      setIsDraggingGizmo(false);
      cancelDoorPortalHold();
    };
    const onGlobalKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.key === 'e' || e.key === 'E') && hoveredDoorId) {
        // Check virtual shared door first
        const vd = virtualSharedDoors.find((v) => v.id === hoveredDoorId);
        if (vd) {
          e.preventDefault();
          setVirtualDoorOpenMap((prev) => ({ ...prev, [vd.id]: !prev[vd.id] }));
          return;
        }
        const door = project.items.find((i) => i.id === hoveredDoorId && i.kind === 'door');
        if (door) {
          e.preventDefault();
          updateItem(door.id, {
            interactiveState: {
              ...(door.interactiveState || {}),
              isOpen: !door.interactiveState?.isOpen,
            },
          });
        }
      }
      if ((e.key === 'f' || e.key === 'F') && hoveredDoorId && hoveredDoorPortals.length > 0) {
        e.preventDefault();
        triggerDoorPortal(hoveredDoorId, window.innerWidth / 2, window.innerHeight / 2);
      }
      if (e.key === 'Escape' && portalPicker) setPortalPicker(null);
    };
    window.addEventListener('pointermove', onGlobalMove);
    window.addEventListener('pointerup', onGlobalUp);
    window.addEventListener('blur', onGlobalUp);
    window.addEventListener('keydown', onGlobalKey);
    return () => {
      window.removeEventListener('pointermove', onGlobalMove);
      window.removeEventListener('pointerup', onGlobalUp);
      window.removeEventListener('blur', onGlobalUp);
      window.removeEventListener('keydown', onGlobalKey);
    };
  }, [
    hoveredDoorId,
    hoveredDoorPortals,
    virtualSharedDoors,
    project.items,
    portalPicker,
    cancelDoorPortalHold,
    triggerDoorPortal,
  ]);

  const handleCatalogClick = (tpl: BuildCatalogItem) => {
    const item: RoomItem = {
      id: `item-${Date.now()}`,
      name: tpl.name,
      kind: tpl.kind,
      subtype: tpl.subtype,
      position: [0, tpl.mountType === 'ceiling' ? project.room.wallHeight : 0, 0],
      rotationY: 0,
      dimensions:
        tpl.subtype === 'partition_wall' || tpl.subtype === 'pillar'
          ? { ...tpl.dimensions, height: project.room.wallHeight }
          : { ...tpl.dimensions },
      color: tpl.subtype === 'partition_wall' ? project.room.wallColor : tpl.color,
      secondaryColor: tpl.secondaryColor,
      mountType: tpl.mountType,
      elevation: tpl.elevation,
    };
    startPlacingItem(item);
  };
  const wallSegmentsMemo = useMemo(
    () => computeWallSegments(project.room.points),
    [project.room.points]
  );

  useEffect(() => {
    if (!enteredFromHouse) {
      setArrivalVeil(false);
      return;
    }
    setArrivalVeil(true);
    const id = requestAnimationFrame(() => setArrivalVeil(false));
    return () => cancelAnimationFrame(id);
  }, [enteredFromHouse, project.id]);

  const handleHiddenWallsChange = useCallback((wallIndex: number, hidden: boolean) => {
    setHiddenWallIndices((prev) => {
      if (hidden === prev.has(wallIndex)) return prev;
      const next = new Set(prev);
      if (hidden) next.add(wallIndex);
      else next.delete(wallIndex);
      return next;
    });
  }, []);
  const [leftTab, setLeftTab] = useState<LeftTab>('build');
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<'translate' | 'rotate'>('translate');
  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false);
  const [cutawayWalls, setCutawayWalls] = useState(true);
  const [isExitingToHouse, setIsExitingToHouse] = useState(false);
  const exitHouseTargetIdRef = useRef<string | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('orbit');
  const [presetTrigger, setPresetTrigger] = useState(0);
  const [showSceneSettings, setShowSceneSettings] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [editingGlbItemId, setEditingGlbItemId] = useState<string | null>(null);
  const [placingItem, setPlacingItem] = useState<RoomItem | null>(null);

  // Combine real room items + live virtual shared doors ONLY for wall cutout projection
  const itemsForWallCutouts = useMemo(() => {
    const base = placingItem ? [...project.items, placingItem] : project.items;
    if (virtualSharedDoors.length === 0) return base;
    return [...base, ...virtualSharedDoors.map((vd) => vd.item)];
  }, [project.items, placingItem, virtualSharedDoors]);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [history, setHistory] = useState<Project[]>([]);
  const [upgradingGlb, setUpgradingGlb] = useState(false);
  const [inspectorGlbErr, setInspectorGlbErr] = useState<string | null>(null);
  const [showTextureSliders, setShowTextureSliders] = useState(false);

  // First-Person Walk & Furniture Interaction state
  const [posture, setPosture] = useState<ActivePosture | null>(null);
  const [fpvTargetId, setFpvTargetId] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [holdPos, setHoldPos] = useState<{ x: number; y: number } | null>(null);

  const prevCutawayRef = useRef(true);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ time: number; x: number; y: number; active: boolean } | null>(null);
  const orbitControlsRef = useRef<OrbitControlsImpl | null>(null);
  const mobileMoveRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const mobileLookRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const wallFadeMapRef = useRef<Record<number, number>>({});

  const isFpv = cameraPreset === 'fpv';
  const isBlueprint = cameraPreset === 'blueprint';

  const sceneSettings: SceneSettings = useMemo(
    () => ({
      ...DEFAULT_SCENE_SETTINGS,
      ...(project.sceneSettings || {}),
      // Inherit active House scenery seamlessly so room ↔ house transitions match!
      ...(activeHouseSceneSettings || {}),
    }),
    [project.sceneSettings, activeHouseSceneSettings]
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
        setPlacingItem(null);
        setDraggingItemId(null);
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

  // Active targeted interactive item (ONLY via crosshair raycast in First Person!)
  const activeInteractItem = useMemo(() => {
    if (!isFpv || !fpvTargetId) return null;
    const found = project.items.find((i) => i.id === fpvTargetId) || null;
    if (!found || !detectItemInteraction(found)) return null;
    return found;
  }, [isFpv, fpvTargetId, project.items]);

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

  // Start live mouse-follow placement ghost for ANY item (never just spawns abruptly at center!)
  const startPlacingItem = useCallback(
    (rawItem: RoomItem) => {
      if (cameraPreset !== 'orbit') {
        setPosture(null);
        setCameraPreset('orbit');
      }
      const segs = computeWallSegments(project.room.points);
      let initialized: RoomItem = { ...rawItem };
      if (rawItem.kind === 'door' || rawItem.kind === 'window' || rawItem.mountType === 'wall') {
        if (segs.length > 0) {
          const seg = segs[0];
          const snapped = snapItemToWall(
            new THREE.Vector3(seg.midX, rawItem.kind === 'door' ? 0 : rawItem.elevation ?? 1.25, seg.midZ),
            seg,
            rawItem,
            project.room.wallHeight,
            project.room.wallThickness
          );
          initialized = { ...rawItem, ...snapped };
        }
      } else if (rawItem.mountType === 'ceiling') {
        initialized = { ...rawItem, position: [0, project.room.wallHeight, 0] };
      } else {
        const clamped = clampPositionToWalls(
          0,
          0,
          rawItem.dimensions.width,
          rawItem.dimensions.depth,
          rawItem.rotationY,
          segs
        );
        initialized = { ...rawItem, position: [clamped.x, 0, clamped.z] };
      }
      setSelectedId(null);
      setDraggingItemId(null);
      setPlacingItem(initialized);
      setMobilePanelOpen(false);
    },
    [cameraPreset, project.room.points, project.room.wallHeight, project.room.wallThickness]
  );

  const placingItemRef = useRef<RoomItem | null>(null);
  placingItemRef.current = placingItem;

  const confirmPlacingItem = useCallback(() => {
    const curr = placingItemRef.current;
    if (!curr) return;
    const placed = { ...curr, id: curr.id || `item-${Date.now()}` };
    setPlacingItem(null);
    commitProject((prev) => ({ ...prev, items: [...prev.items, placed] }));
    setSelectedId(placed.id);
  }, [commitProject]);

  const addItemToRoom = useCallback(
    (newItem: RoomItem) => {
      startPlacingItem(newItem);
    },
    [startPlacingItem]
  );

  // Silent live update during 60fps surface drag (one undo snapshot is pushed when drag starts!)
  const updateItemLive = useCallback(
    (id: string, patch: Partial<RoomItem>) => {
      onUpdateProject({
        ...project,
        items: project.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
        updatedAt: new Date().toISOString(),
      });
    },
    [project, onUpdateProject]
  );

  const startSurfaceDrag = useCallback(
    (id: string) => {
      setHistory((h) => [...h.slice(-24), project]);
      setDraggingItemId(id);
    },
    [project]
  );

  const updateItem = useCallback(
    (id: string, patch: Partial<RoomItem>) => {
      const existing = project.items.find((it) => it.id === id);
      if (existing && (existing.kind === 'door' || existing.kind === 'window')) {
        const candidate: RoomItem = { ...existing, ...patch };
        if (checkWallOpeningOverlap(candidate, project.items, wallSegmentsMemo, id)) {
          setOpeningError(`Cannot overlap another door or window.`);
          window.setTimeout(() => setOpeningError(null), 2600);
          return;
        }
      }
      setOpeningError(null);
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
    [commitProject, project.items, wallSegmentsMemo]
  );

  const handleInteractWithItem = useCallback(
    (item: RoomItem | null) => {
      if (!item) return;
      const info = detectItemInteraction(item);
      if (!info) return;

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
      } else if ((info.kind === 'sit' || info.kind === 'lie') && isFpv) {
        // Sitting / lying down is First Person ONLY; getting up is Space ONLY!
        if (!posture || posture.itemId !== item.id) {
          setPosture({ itemId: item.id, kind: info.kind });
        }
      }
    },
    [posture, updateItem, isFpv]
  );

  // 1-Second Hold Left-Click Interact handlers (First Person ONLY; radial ring renders at mouse cursor!)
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
    if (!isFpv || e.button !== 0 || isDraggingGizmo || placingItem) return;
    if (!activeInteractItem) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const startTime = performance.now();
    holdStartRef.current = { time: startTime, x: startX, y: startY, active: true };
    setHoldPos({ x: startX, y: startY });

    const HOLD_MS = 1000;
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
    startPlacingItem(copy);
  }, [selectedItem, startPlacingItem]);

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

      // Interact key ONLY works in First Person when aiming at an interactive object (never stands up!)
      if (isFpv && keyNorm === interactBind && activeInteractItem) {
        e.preventDefault();
        handleInteractWithItem(activeInteractItem);
        return;
      }

      if (e.key === 'Escape') {
        if (placingItem) {
          setPlacingItem(null);
          return;
        }
        if (draggingItemId) {
          setDraggingItemId(null);
          return;
        }
        if (showSceneSettings) {
          setShowSceneSettings(false);
          return;
        }
        setSelectedId(null);
      } else if (placingItem && (e.key === 'r' || e.key === 'R')) {
        // Rotate placement ghost cleanly while placing!
        e.preventDefault();
        const step = e.shiftKey ? Math.PI / 4 : Math.PI / 2;
        setPlacingItem((prev) => (prev ? { ...prev, rotationY: prev.rotationY + step } : null));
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
    placingItem,
    draggingItemId,
    handleInteractWithItem,
    showSceneSettings,
    isFpv,
  ]);

  const handleStapleClick = (tpl: StapleTemplate) => {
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
    startPlacingItem(item);
  };

  const formatDim = (m: number) =>
    project.unit === 'imperial' ? metersToInches(m) : Math.round(m * 100);
  const parseDim = (val: number) =>
    project.unit === 'imperial' ? inchesToMeters(val) : Math.max(0.05, val / 100);

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#f5f5f3] dark:bg-[#101012] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Top Studio Bar */}
      <header className="h-14 px-2.5 sm:px-3.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white/95 dark:bg-[#141417]/95 backdrop-blur-xl flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-20">
        {/* Left: Back + Mobile Drawer Toggle + Project Name */}
        <div className="flex flex-1 items-center gap-1 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (enteredFromHouse) {
                if (isExitingToHouse) return;
                exitHouseTargetIdRef.current = null;
                setSelectedId(null);
                setCameraPreset('orbit');
                setIsExitingToHouse(true);
                return;
              }
              onBack(null, null);
            }}
            className="p-2 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 transition shrink-0 flex items-center gap-1.5"
            title={backLabel}
          >
            <ArrowLeft className="w-4 h-4" />
            {backLabel !== 'Back to Projects' && (
              <span className="hidden sm:inline text-xs font-medium pr-1">{backLabel.replace(/^Back to\s+/i, '')}</span>
            )}
          </button>

          {!enteredFromHouse && activeHouseId && onEnterHouse && (
            <button
              type="button"
              onClick={() => {
                if (isExitingToHouse) return;
                exitHouseTargetIdRef.current = activeHouseId;
                setSelectedId(null);
                setCameraPreset('orbit');
                setIsExitingToHouse(true);
              }}
              className="px-2.5 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 bg-zinc-100/80 dark:bg-white/[0.06] hover:bg-zinc-200/80 dark:hover:bg-white/[0.12] text-zinc-700 dark:text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition shrink-0"
              title="Enter the house containing this room"
            >
              <Home className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Enter House</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobilePanelOpen((o) => !o)}
            className={`lg:hidden p-2 rounded-full border transition shrink-0 flex items-center gap-1 text-xs font-medium ${
              mobilePanelOpen
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                : 'border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300'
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
            className="font-medium text-xs sm:text-sm bg-transparent border border-transparent hover:border-zinc-200 dark:hover:border-white/10 focus:border-zinc-400 dark:focus:border-white/25 rounded-lg px-1.5 sm:px-2 py-1 focus:outline-none truncate min-w-0 flex-1 max-w-[140px] sm:max-w-[200px]"
          />

          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-white/[0.08] disabled:opacity-30 text-zinc-500 dark:text-zinc-300 transition shrink-0"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Camera & Viewport Toggles (Wide Desktop >= 1280px) */}
        <div className="hidden xl:flex items-center gap-1 bg-zinc-100 dark:bg-white/[0.05] p-1 rounded-full border border-zinc-200/70 dark:border-white/[0.06] shrink-0">
          {(
            [
              { id: 'orbit', label: 'Orbit', icon: <Camera className="w-3 h-3" /> },
              { id: 'blueprint', label: 'Blueprint', icon: <Ruler className="w-3 h-3" /> },
              { id: 'fpv', label: 'Walk', icon: <Footprints className="w-3 h-3" /> },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => switchCameraPreset(cam.id)}
              className={`px-3 py-1 text-xs font-medium rounded-full flex items-center gap-1.5 transition ${
                cameraPreset === cam.id
                  ? 'bg-white dark:bg-[#27272c] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {cam.icon} {cam.label}
            </button>
          ))}

          <div className="w-px h-4 bg-zinc-300 dark:bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => setShowSceneSettings((s) => !s)}
            className={`px-2.5 py-1 text-xs font-medium rounded-full flex items-center gap-1 transition ${
              showSceneSettings
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-white/10'
            }`}
            title="Camera FOV, Lighting, Ambient Occlusion & Outside Environment"
          >
            <Sliders className="w-3 h-3" /> Scene
          </button>

          <button
            type="button"
            onClick={() => setCutawayWalls((c) => !c)}
            className={`px-2.5 py-1 text-xs font-medium rounded-full transition ${
              cutawayWalls
                ? 'bg-zinc-900/10 dark:bg-white/15 text-zinc-900 dark:text-white'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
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
            className={`px-2.5 py-1 text-xs font-medium rounded-full flex items-center gap-1 transition ${
              project.room.showCeiling
                ? 'bg-zinc-900/10 dark:bg-white/15 text-zinc-900 dark:text-white'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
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
            className="px-2.5 py-1 text-[11px] font-mono font-medium rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-white/10"
            title="Toggle Imperial / Metric"
          >
            {project.unit === 'imperial' ? 'FT/IN' : 'M/CM'}
          </button>
        </div>

        {/* Right: Primary Import Product Link + Export JSON + Theme + API Key */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="px-3 sm:px-3.5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium flex items-center gap-1.5 transition"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Add from Link</span>
            <span className="sm:hidden">Import</span>
          </button>

          <button
            type="button"
            disabled={exportingJson}
            onClick={async () => {
              setExportingJson(true);
              try {
                await exportRoomToJson(project);
              } finally {
                setExportingJson(false);
              }
            }}
            title="Export room as portable .forma3d.json file (includes .GLB meshes)"
            className="hidden sm:flex p-2 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 disabled:opacity-50 transition"
          >
            <FileDown className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={hasAiKey ? 'API Key Connected' : 'Connect Gemini API Key'}
            className={`p-2 rounded-full border transition ${
              hasAiKey
                ? 'border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-500'
            }`}
          >
            <KeyRound className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Compact Camera & View Strip (Mobile, Tablet & Small Laptop < 1280px) */}
      <div className="xl:hidden flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white/90 dark:bg-[#141417]/90 overflow-x-auto shrink-0 z-20">
        {(
          [
            { id: 'orbit', label: 'Orbit' },
            { id: 'blueprint', label: 'Blueprint' },
            { id: 'fpv', label: 'Walk' },
          ] as const
        ).map((cam) => (
          <button
            key={cam.id}
            type="button"
            onClick={() => switchCameraPreset(cam.id)}
            className={`px-3 py-1 text-[11px] font-medium rounded-full shrink-0 flex items-center gap-1 transition ${
              cameraPreset === cam.id
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
            }`}
          >
            {cam.id === 'blueprint' && <Ruler className="w-3 h-3" />}
            {cam.id === 'fpv' && <Footprints className="w-3 h-3" />}
            {cam.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowSceneSettings((s) => !s)}
          className={`px-3 py-1 text-[11px] font-medium rounded-full shrink-0 flex items-center gap-1 transition ${
            showSceneSettings
              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
              : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
          }`}
        >
          <Sliders className="w-3 h-3" /> Scene
        </button>
        <button
          type="button"
          onClick={() => setCutawayWalls((c) => !c)}
          className={`px-3 py-1 text-[11px] font-medium rounded-full shrink-0 transition ${
            cutawayWalls
              ? 'bg-zinc-900/10 dark:bg-white/15 text-zinc-900 dark:text-white'
              : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400'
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
          className={`px-3 py-1 text-[11px] font-medium rounded-full shrink-0 transition ${
            project.room.showCeiling
              ? 'bg-zinc-900/10 dark:bg-white/15 text-zinc-900 dark:text-white'
              : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400'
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
          className="px-2.5 py-1 text-[11px] font-mono font-medium rounded-full shrink-0 bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300"
        >
          {project.unit === 'imperial' ? 'FT/IN' : 'M/CM'}
        </button>
        <button
          type="button"
          disabled={exportingJson}
          onClick={async () => {
            setExportingJson(true);
            try {
              await exportRoomToJson(project);
            } finally {
              setExportingJson(false);
            }
          }}
          className="sm:hidden px-3 py-1 text-[11px] font-medium rounded-full shrink-0 flex items-center gap-1 bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 disabled:opacity-50"
        >
          <FileDown className="w-3 h-3" /> Export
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
          className={`fixed lg:static inset-y-0 left-0 z-30 w-[86vw] max-w-[335px] lg:w-[320px] border-r border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#141417] flex flex-col shrink-0 shadow-2xl lg:shadow-none transform transition-transform duration-200 ${
            mobilePanelOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          {/* Mobile Drawer Close Header */}
          <div className="lg:hidden px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Tools
            </span>
            <button
              type="button"
              onClick={() => setMobilePanelOpen(false)}
              className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {/* Tab Rail */}
          <div className="grid grid-cols-4 p-2 gap-1 border-b border-zinc-200/80 dark:border-white/[0.07]">
            {(
              [
                { id: 'build', label: 'Build', icon: <Hammer className="w-3.5 h-3.5" /> },
                { id: 'finishes', label: 'Finishes', icon: <Layers className="w-3.5 h-3.5" /> },
                { id: 'palette', label: 'Palette', icon: <Palette className="w-3.5 h-3.5" /> },
                { id: 'shop', label: 'Shop', icon: <Search className="w-3.5 h-3.5" /> },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setLeftTab(t.id)}
                className={`py-2 px-1 rounded-xl flex flex-col items-center gap-1 text-[10px] font-medium transition ${
                  leftTab === t.id
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className={`flex-1 min-h-0 ${leftTab === 'build' ? 'flex overflow-hidden' : 'overflow-y-auto p-4'}`}>
            {leftTab === 'build' && (
              <>
                {/* Vertical Room Category Rail (Architecture, Living, Bedroom, Kitchen, Dining, Bath, Office) */}
                <div className="w-[74px] shrink-0 border-r border-zinc-200/70 dark:border-white/[0.06] bg-zinc-50/80 dark:bg-[#111113] p-1.5 flex flex-col gap-1 overflow-y-auto">
                  {BUILD_CATEGORIES.filter((c) => !c.houseOnly).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setBuildCategory(cat.id)}
                      className={`px-1 py-2 rounded-xl text-[10px] font-medium leading-tight text-center transition ${
                        buildCategory === cat.id
                          ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                  <div className="my-1 border-t border-zinc-200/70 dark:border-white/[0.07]" />
                  <button
                    type="button"
                    onClick={() => setLeftTab('finishes')}
                    className="px-1 py-2 rounded-xl text-[10px] font-medium leading-tight text-center text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] transition"
                    title="Wall paint, wallpaper, floor & ceiling finishes"
                  >
                    Walls / Floor
                  </button>
                </div>

                {/* Category Items Grid */}
                <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-4">
                  {/* Compact Link Import Card */}
                  <div className="p-3 rounded-2xl bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.07]">
                    <div className="text-[11px] font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Import Product
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowLinkModal(true)}
                      className="mt-2 w-full py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[11px] font-medium transition"
                    >
                      Paste Product Link
                    </button>
                  </div>

                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                      {BUILD_CATEGORIES.find((c) => c.id === buildCategory)?.label}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {BUILD_CATALOG.filter((s) => s.category === buildCategory).map((tpl) => {
                        const isPlacing = placingItem?.name === tpl.name;
                        const realThumb = stapleThumbs[tpl.subtype];
                        return (
                          <button
                            key={`${tpl.category}-${tpl.name}`}
                            type="button"
                            onClick={() => handleCatalogClick(tpl)}
                            className={`p-1.5 rounded-2xl border text-left transition flex flex-col gap-1 ${
                              isPlacing
                                ? 'border-zinc-900 dark:border-white/50 bg-zinc-100 dark:bg-white/[0.1]'
                                : 'border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-white/[0.025] hover:border-zinc-400 dark:hover:border-white/20'
                            }`}
                          >
                            <div className="w-full aspect-[13/9] rounded-xl bg-zinc-100/90 dark:bg-[#1e1e22] overflow-hidden flex items-center justify-center p-1">
                              {realThumb ? (
                                <img
                                  src={realThumb}
                                  alt={tpl.name}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <div className="w-full h-full animate-pulse bg-zinc-200/70 dark:bg-white/[0.04] rounded-lg" />
                              )}
                            </div>
                            <div className="text-[10.5px] font-medium text-zinc-800 dark:text-zinc-100 leading-tight px-0.5 truncate">
                              {tpl.name}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Placed Items Scene Outliner */}
                  {project.items.length > 0 && (
                    <div className="pt-2 border-t border-zinc-200/80 dark:border-white/10">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                        In This Room ({project.items.length})
                      </div>
                      <div className="flex flex-col gap-1">
                        {project.items.map((it) => {
                          const thumb = proxyImageUrl(it.productMeta?.imageUrl);
                          return (
                            <button
                              key={it.id}
                              type="button"
                              onClick={() => {
                                if (!isFpv) setSelectedId(it.id);
                              }}
                              className={`px-2 py-1.5 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition ${
                                selectedId === it.id
                                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                  : 'hover:bg-zinc-100 dark:hover:bg-white/5 text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt=""
                                    className="w-6 h-6 rounded-md object-contain bg-white p-0.5 shrink-0"
                                  />
                                ) : it.subtype && stapleThumbs[it.subtype] ? (
                                  <img
                                    src={stapleThumbs[it.subtype]}
                                    alt=""
                                    className="w-6 h-6 rounded-md object-contain shrink-0 bg-zinc-200/70 dark:bg-[#1e1e22] p-0.5"
                                  />
                                ) : (
                                  <div className="w-6 h-6 rounded-md bg-zinc-200/70 dark:bg-white/10 p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                                    <StaplePreviewSvg subtype={it.subtype} color={it.color} />
                                  </div>
                                )}
                                <span className="truncate font-medium text-[11px]">{it.name}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </>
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

        {/* Center Viewport (2D Architectural Blueprint OR 3D Canvas) */}
        <main
          className={`flex-1 relative min-w-0 select-none ${isMobile ? 'touch-none' : ''} ${
            isBlueprint
              ? 'bg-white'
              : sceneSettings.environment === 'studio'
                ? 'bg-gradient-to-b from-[#ececea] to-[#dbdbd7] dark:from-[#161619] dark:to-[#0c0c0e]'
                : 'bg-[#090d16]'
          }`}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={cancelHoldInteract}
          onPointerCancel={cancelHoldInteract}
        >
          {/* Floating Camera / Lighting / AO / Scenery Settings Popover */}
          {showSceneSettings && (() => {
            const linkedHouses = allHouses
              .filter((h) => h.rooms.some((r) => r.projectId === project.id))
              .map((h) => ({ id: h.id, name: h.name }));
            return (
              <SceneSettingsPopover
                settings={sceneSettings}
                unit={project.unit}
                linkedHouses={linkedHouses}
                selectedHouseId={activeHouseId || linkedHouses[0]?.id || null}
                onSelectHouse={(hid) => onSelectSceneryHouse?.(hid)}
                onChange={updateSceneSettings}
                onReset={resetSceneSettings}
                onClose={() => setShowSceneSettings(false)}
              />
            );
          })()}

          {isBlueprint ? (
            <BlueprintView2D
              project={project}
              selectedId={selectedId}
              onSelectItem={(id) => setSelectedId(id)}
            />
          ) : (() => {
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
                gl={{
                  toneMapping: THREE.NeutralToneMapping,
                  toneMappingExposure: 1.0,
                  preserveDrawingBuffer: true,
                }}
                camera={{ position: [5.6, 4.4, 5.8], fov: sceneSettings.fov }}
                onCreated={() => {
                  if (!onCanvasReady) return;
                  requestAnimationFrame(() => requestAnimationFrame(() => onCanvasReady()));
                }}
                onPointerMissed={() => {
                  if (!placingItem && !draggingItemId && !isFpv) setSelectedId(null);
                }}
              >
                <ExitToHouseZoom
                  active={isExitingToHouse}
                  roomPoints={project.room.points}
                  wallHeight={project.room.wallHeight || 2.74}
                  controlsRef={orbitControlsRef}
                  onComplete={(capture, exitPose) => {
                    const targetHouseId = exitHouseTargetIdRef.current;
                    exitHouseTargetIdRef.current = null;
                    setIsExitingToHouse(false);
                    if (targetHouseId && onEnterHouse) {
                      onEnterHouse(targetHouseId, capture, exitPose);
                    } else {
                      onBack(capture, exitPose);
                    }
                  }}
                />
                <CameraRigAndWasd
                  preset={cameraPreset}
                  presetTrigger={presetTrigger}
                  wallHeight={project.room.wallHeight}
                  roomPoints={project.room.points}
                  enteredFromHouse={enteredFromHouse}
                  controlsRef={orbitControlsRef}
                />

                <FirstPersonController
                  active={isFpv}
                  fov={sceneSettings.fov}
                  exposure={sceneSettings.exposure}
                  playerHeight={sceneSettings.playerHeight}
                  roomPoints={project.room.points}
                  posture={posture}
                  items={project.items}
                  isMobile={isMobile}
                  mobileMoveRef={mobileMoveRef}
                  mobileLookRef={mobileLookRef}
                  onStandUp={() => setPosture(null)}
                  onTargetChange={setFpvTargetId}
                />

                {/* Live Mouse-Follow Placement Ghost (Stopped by Walls) + Smart Slow-Drag Snapper & Anti-Overlap */}
                <PlacementAndDragController
                  room={project.room}
                  items={project.items}
                  hiddenWallIndices={hiddenWallIndices}
                  placingItem={placingItem}
                  draggingItem={
                    draggingItemId
                      ? project.items.find((i) => i.id === draggingItemId) || null
                      : null
                  }
                  onUpdatePlacing={(patch) =>
                    setPlacingItem((prev) => (prev ? { ...prev, ...patch } : null))
                  }
                  onConfirmPlace={confirmPlacingItem}
                  onCancelPlace={() => setPlacingItem(null)}
                  onDragUpdate={updateItemLive}
                  onDragEnd={() => setDraggingItemId(null)}
                  onSnapHintChange={setSnapHint}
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

                {/* Outside Environment (Mix & Match Ground, Sky, Surroundings & Time of Day!) */}
                {/* Outside Environment shifted inversely by room's saved House placement so the room sits at its exact world spot! */}
                <group
                  rotation={[0, -(project.housePlacement?.rotationY || 0), 0]}
                >
                  <group
                    position={[
                      -(project.housePlacement?.offsetX || 0),
                      -(project.housePlacement?.baseY || 0),
                      -(project.housePlacement?.offsetZ || 0),
                    ]}
                  >
                    <OutsideEnvironment3D
                      preset={sceneSettings.environment}
                      scenery={sceneSettings.scenery}
                      timeOfDay={sceneSettings.timeOfDay}
                      theme={theme}
                      sunAzimuth={sceneSettings.sunAzimuth}
                      sunElevation={sceneSettings.sunElevation}
                      roomFootprints={
                        project.room.points.length >= 3
                          ? (() => {
                              const b = polygonBounds(project.room.points);
                              const t = project.room.wallThickness || 0.14;
                              const hp = project.housePlacement;
                              const c = Math.cos(hp?.rotationY || 0);
                              const s = Math.sin(hp?.rotationY || 0);
                              const lcx = b.minX + b.width / 2;
                              const lcz = b.minY + b.depth / 2;
                              const wcx = (hp?.offsetX || 0) + lcx * c + lcz * s;
                              const wcz = (hp?.offsetZ || 0) - lcx * s + lcz * c;
                              const hw = (Math.abs(c) * b.width + Math.abs(s) * b.depth) / 2 + t;
                              const hd = (Math.abs(s) * b.width + Math.abs(c) * b.depth) / 2 + t;
                              return [
                                {
                                  minX: wcx - hw,
                                  maxX: wcx + hw,
                                  minZ: wcz - hd,
                                  maxZ: wcz + hd,
                                },
                              ];
                            })()
                          : []
                      }
                    />
                    {/* Non-interactive visual ghost of the rest of the House fading out over 0.5s on arrival! */}
                    {enteredFromHouse && activeHouseId && (() => {
                      const arrivalHouse = allHouses.find((h) => h.id === activeHouseId);
                      if (!arrivalHouse) return null;
                      return (
                        <HouseArrivalGhost
                          key={`arrival-${arrivalHouse.id}-${project.id}`}
                          house={arrivalHouse}
                          activeProjectId={project.id}
                          allProjects={allProjects}
                          season={sceneSettings.scenery?.season || 'summer'}
                          durationMs={500}
                          holdFade={holdArrivalGhostFade}
                        />
                      );
                    })()}
                  </group>
                </group>

                {/* Room Shell (Floor, Walls with REAL Door/Window Cutouts + Live Shared House Doors!) */}
                <RoomShell3D
                  room={project.room}
                  items={itemsForWallCutouts}
                  cutawayWalls={cutawayWalls}
                  aoEnabled={sceneSettings.aoEnabled}
                  aoIntensity={sceneSettings.aoIntensity}
                  wallFadeMapRef={wallFadeMapRef}
                  onHiddenWallsChange={handleHiddenWallsChange}
                />

                {/* Live Virtual Shared Doors inherited from touching neighbor rooms in a House */}
                {virtualSharedDoors.map((vd) => {
                  const isOpen = Boolean(virtualDoorOpenMap[vd.id]);
                  const doorItem: RoomItem = {
                    ...vd.item,
                    interactiveState: { ...(vd.item.interactiveState || {}), isOpen },
                  };
                  const onHiddenWall = cutawayWalls && hiddenWallIndices.has(vd.wallIndex);
                  return (
                    <group
                      key={vd.id}
                      position={doorItem.position}
                      rotation={[0, doorItem.rotationY, 0]}
                      onPointerOver={(e) => {
                        if (!onHiddenWall) {
                          e.stopPropagation();
                          setHoveredDoorId(vd.id);
                        }
                      }}
                      onPointerOut={() =>
                        setHoveredDoorId((prev) => (prev === vd.id ? null : prev))
                      }
                      onPointerDown={(e) => {
                        if (isFpv || placingItem || onHiddenWall || e.button !== 0) return;
                        startDoorPortalHold(vd.id, e.clientX, e.clientY);
                      }}
                      onDoubleClick={(e) => {
                        if (isFpv || placingItem || onHiddenWall) return;
                        e.stopPropagation();
                        setVirtualDoorOpenMap((prev) => ({ ...prev, [vd.id]: !prev[vd.id] }));
                      }}
                    >
                      <ArchitecturalItem3D
                        item={doorItem}
                        selected={false}
                        cutawayState={onHiddenWall ? 'hidden' : 'normal'}
                        anchoredWallIndex={vd.wallIndex}
                        wallFadeMapRef={wallFadeMapRef}
                      />
                    </group>
                  );
                })}

                {/* Live Placement Preview Ghost (follows mouse & stops cleanly at walls until clicked!) */}
                {placingItem && (
                  <group
                    position={placingItem.position}
                    rotation={[0, placingItem.rotationY, 0]}
                  >
                    <ArchitecturalItem3D item={placingItem} selected={false} ghost />
                  </group>
                )}

                {/* Placed Architectural Items & AI Product 3D Models */}
                {project.items.map((item) => {
                  const anchoredWall =
                    item.kind === 'door' || item.kind === 'window' || item.mountType === 'wall'
                      ? findNearestWallIndex(item, wallSegmentsMemo, project.room.wallThickness)
                      : null;
                  const onHiddenWall =
                    cutawayWalls && anchoredWall !== null && hiddenWallIndices.has(anchoredWall);
                  const cutawayState: 'normal' | 'dot_matrix' | 'hidden' = onHiddenWall
                    ? item.kind === 'door' || item.kind === 'window'
                      ? 'hidden'
                      : 'dot_matrix'
                    : 'normal';

                  return (
                    <InteractiveItem
                      key={item.id}
                      item={item}
                      selected={selectedId === item.id}
                      targeted={activeInteractItem?.id === item.id}
                      isFpv={isFpv}
                      placingActive={Boolean(placingItem)}
                      surfaceDragging={draggingItemId === item.id}
                      cutawayState={cutawayState}
                      anchoredWallIndex={anchoredWall}
                      wallFadeMapRef={wallFadeMapRef}
                      transformMode={transformMode}
                      onSelect={() => {
                        if (!placingItem && !isFpv) setSelectedId(item.id);
                      }}
                      onStartSurfaceDrag={() => startSurfaceDrag(item.id)}
                      onDoorDoubleClick={() => {
                        if (item.kind === 'door') {
                          updateItem(item.id, {
                            interactiveState: {
                              ...(item.interactiveState || {}),
                              isOpen: !item.interactiveState?.isOpen,
                            },
                          });
                        }
                      }}
                      onDoorPortalHoldStart={(cx, cy) => startDoorPortalHold(item.id, cx, cy)}
                      onDoorHoverChange={(hovered) =>
                        setHoveredDoorId((prev) => (hovered ? item.id : prev === item.id ? null : prev))
                      }
                      onSeatHeightDetected={(seatHeightM) => {
                        if (item.seatHeight === undefined) {
                          updateItemLive(item.id, { seatHeight: seatHeightM });
                        }
                      }}
                      onTransformChange={(pos, rotY) =>
                        updateItem(item.id, { position: pos, rotationY: rotY })
                      }
                      onDraggingChange={setIsDraggingGizmo}
                    />
                  );
                })}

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
                  enabled={!isDraggingGizmo && !draggingItemId && !placingItem && !isFpv}
                  minDistance={1.2}
                  maxDistance={26}
                  maxPolarAngle={Math.PI / 2 - 0.02}
                  target={[0, project.room.wallHeight * 0.35, 0]}
                />
              </Canvas>
            );
          })()}

          {/* First-Person 1s Hold-Left-Click Progress Ring at Mouse Cursor (NO center screen dot!) */}
          {isFpv && holdProgress > 0 && holdPos && (
            <div
              className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
              style={{ left: holdPos.x, top: holdPos.y }}
            >
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="rgba(15,23,42,0.45)"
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

              {posture && !isMobile && (
                <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[11px] font-mono font-semibold">
                  Press SPACE to {posture.kind === 'sit' ? 'Stand Up' : 'Get Up'}
                </span>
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

          {/* Mobile-ONLY Dynamic Virtual Joystick & Touch FPV Controls (strictly hidden on desktop!) */}
          {isMobile && isFpv && (
            <MobileFpvControls
              moveVecRef={mobileMoveRef}
              lookDeltaRef={mobileLookRef}
              postureKind={posture?.kind || null}
              interactLabel={
                activeInteractItem && activeInteraction
                  ? `${activeInteraction.label} (${activeInteractItem.name})`
                  : undefined
              }
              onInteract={() => handleInteractWithItem(activeInteractItem)}
              onStandUp={() => setPosture(null)}
            />
          )}

          {/* First-Person ONLY Desktop Interactive Prompt Pill (never appears in Orbit or Mobile!) */}
          {isFpv && !isMobile && activeInteractItem && activeInteraction && (
            <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-sky-400/40 text-white shadow-2xl text-xs">
              <span className="px-2 py-0.5 rounded-md bg-sky-500 text-slate-950 font-mono font-bold uppercase text-[11px]">
                {sceneSettings.interactKey}
              </span>
              <span className="font-medium truncate">
                {activeInteraction.label} — {activeInteractItem.name}
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-300 border-l border-white/15 pl-2">
                or Hold Left Click (1s)
              </span>
            </div>
          )}

          {/* First-Person Seated / Lying SPACE-only Desktop Prompt Pill */}
          {isFpv && !isMobile && posture && !activeInteractItem && (
            <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-amber-400/40 text-white shadow-2xl text-xs">
              <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 font-mono font-bold uppercase text-[11px]">
                SPACE
              </span>
              <span className="font-medium">
                {posture.kind === 'sit' ? 'Stand Up' : 'Get Up'}
              </span>
            </div>
          )}

          {/* Live Drag Coordinate & Snap Status Pill */}
          {(draggingItemId || snapHint) && !isFpv && !isBlueprint && !placingItem && (() => {
            const dragItem = draggingItemId
              ? project.items.find((i) => i.id === draggingItemId)
              : null;
            const isBlocked = Boolean(snapHint && snapHint.startsWith('Blocked'));
            return (
              <div
                className={`pointer-events-none absolute top-3.5 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full text-[11px] font-medium shadow-md border backdrop-blur-xl flex items-center gap-2 ${
                  isBlocked
                    ? 'bg-rose-600/90 border-rose-400/50 text-white'
                    : 'bg-white/92 dark:bg-[#161619]/92 border-zinc-200/80 dark:border-white/10 text-zinc-800 dark:text-zinc-100'
                }`}
              >
                {snapHint && <span>{snapHint}</span>}
                {dragItem && (
                  <span className="font-mono text-[10.5px] opacity-75">
                    X: {formatLength(dragItem.position[0], project.unit)} · Z:{' '}
                    {formatLength(dragItem.position[2], project.unit)}
                  </span>
                )}
              </div>
            );
          })()}

          {/* Live Mouse/Touch-Follow Placement Banner */}
          {placingItem && !isBlueprint && !isFpv && (
            <div className="absolute top-3 sm:top-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)] px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-emerald-600 text-white shadow-xl shadow-emerald-600/35 flex flex-wrap items-center justify-center gap-2 sm:gap-3 text-xs font-medium text-center">
              <span>
                Placing <strong>{placingItem.name}</strong> —{' '}
                {isMobile ? (
                  'drag/tap floor or wall · tap Place Here'
                ) : (
                  <>
                    move mouse (stops at walls) · <strong>R</strong> rotate · <strong>Click</strong> to place
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() =>
                  setPlacingItem((prev) =>
                    prev ? { ...prev, rotationY: prev.rotationY + Math.PI / 2 } : null
                  )
                }
                className="px-2 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-semibold transition"
              >
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={confirmPlacingItem}
                className="px-2.5 py-1 rounded-lg bg-white text-emerald-700 hover:bg-emerald-50 font-semibold transition"
              >
                Place Here
              </button>
              <button
                type="button"
                onClick={() => setPlacingItem(null)}
                className="p-1 rounded-lg hover:bg-white/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Bottom Floating Quick Controls (hidden in Blueprint, and hidden in mobile FPV where joystick lives) */}
          {!isBlueprint && !(isMobile && isFpv) && (
            <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-1.5rem)] flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-white/90 dark:bg-[#161619]/90 backdrop-blur-xl border border-zinc-200/80 dark:border-white/[0.08] shadow-md text-xs">
              {isFpv ? (
                <span className="text-[11px] text-slate-600 dark:text-slate-300 px-1 truncate">
                  WASD Walk · Shift Jog · Hold Right-Click Look ·{' '}
                  <strong className="uppercase">{sceneSettings.interactKey}</strong> / Hold Left-Click (1s) Interact ·{' '}
                  <strong>SPACE</strong> Stand Up
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setTransformMode('translate')}
                      className={`px-2.5 py-1 rounded-full flex items-center gap-1 font-medium transition shrink-0 ${
                      transformMode === 'translate'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-white/10'
                    }`}
                    title="Move Tool (G)"
                  >
                    <Move className="w-3.5 h-3.5" /> Move
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransformMode('rotate')}
                      className={`px-2.5 py-1 rounded-full flex items-center gap-1 font-medium transition shrink-0 ${
                      transformMode === 'rotate'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-white/10'
                    }`}
                    title="Rotate Tool (R)"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate
                  </button>
                  <span className="hidden md:inline text-[11px] text-slate-400 pl-2 border-l border-slate-300 dark:border-white/10 truncate">
                    Click to select → Hold & drag across floor or onto walls · WASD move · Right-drag pan
                  </span>
                </>
              )}
            </div>
          )}

          {/* Right Floating Item Selection Menu (NEVER exists in First Person!) */}
          {selectedItem && !isFpv && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-3 bottom-16 max-h-[48dvh] sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-72 sm:max-h-[calc(100%-5.5rem)] z-20 overflow-y-auto rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#161619]/95 backdrop-blur-xl shadow-xl p-3.5 sm:p-4 flex flex-col gap-3 select-text"
            >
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
                <div className="h-28 rounded-xl overflow-hidden border border-zinc-200 dark:border-white/10 bg-white flex items-center justify-center p-2">
                  <img
                    src={proxyImageUrl(selectedItem.productMeta.imageUrl)}
                    alt={selectedItem.name}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
              ) : selectedItem.subtype && stapleThumbs[selectedItem.subtype] ? (
                <div className="h-24 rounded-xl overflow-hidden border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-[#1c1c20] flex items-center justify-center">
                  <img
                    src={stapleThumbs[selectedItem.subtype]}
                    alt={selectedItem.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="h-20 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100/80 dark:bg-[#1c1c20] flex items-center justify-center p-2">
                  <StaplePreviewSvg subtype={selectedItem.subtype} color={selectedItem.color} />
                </div>
              )}

              {/* Action Buttons (Rotate hidden on Doors/Windows because they lock strictly to walls!) */}
              <div className={`grid ${selectedItem.kind === 'door' || selectedItem.kind === 'window' ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5`}>
                {selectedItem.kind !== 'door' && selectedItem.kind !== 'window' && (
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
                )}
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
              {(selectedItem.kind === 'door' || selectedItem.kind === 'window') && (
                <div className="text-[10.5px] text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 rounded-lg px-2.5 py-1.5">
                  Locked strictly to walls — hold &amp; drag directly on this {selectedItem.kind} to slide along any wall.
                </div>
              )}

              {/* Selection Menu Toggle Button (TV / Light / Door ONLY — Sit & Lie are First-Person ONLY!) */}
              {(() => {
                const info = detectItemInteraction(selectedItem);
                if (!info || info.kind === 'sit' || info.kind === 'lie') return null;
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
                    <Power className="w-3.5 h-3.5" />
                    {info.label}
                  </button>
                );
              })()}

              {/* Position / Coordinate System (X / Y / Z) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Position ({project.unit === 'imperial' ? 'inches' : 'meters'})
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400">
                    {formatLength(selectedItem.position[0], project.unit)},{' '}
                    {formatLength(selectedItem.position[2], project.unit)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([0, 1, 2] as const).map((axis) => {
                    const axisLabel = axis === 0 ? 'X' : axis === 1 ? 'Y' : 'Z';
                    const isDoorY = axis === 1 && selectedItem.kind === 'door';
                    const displayVal =
                      project.unit === 'imperial'
                        ? Number(metersToInches(selectedItem.position[axis]).toFixed(1))
                        : Number(selectedItem.position[axis].toFixed(2));
                    return (
                      <div
                        key={axisLabel}
                        className={`p-1.5 rounded-lg border ${
                          isDoorY
                            ? 'bg-zinc-100/60 dark:bg-white/[0.02] border-zinc-200/60 dark:border-white/[0.06] opacity-55'
                            : 'bg-zinc-50 dark:bg-white/5 border-zinc-200 dark:border-white/10'
                        }`}
                      >
                        <div className="text-[9px] uppercase text-zinc-400">{axisLabel}</div>
                        <input
                          type="number"
                          step={project.unit === 'imperial' ? 1 : 0.05}
                          disabled={isDoorY}
                          value={displayVal}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isFinite(v)) return;
                            const meters =
                              project.unit === 'imperial' ? inchesToMeters(v) : v;
                            const nextPos: [number, number, number] = [
                              ...selectedItem.position,
                            ] as [number, number, number];
                            nextPos[axis] =
                              axis === 1 ? Math.max(0, Number(meters.toFixed(3))) : Number(meters.toFixed(3));
                            updateItem(selectedItem.id, {
                              position: nextPos,
                              ...(axis === 1 ? { elevation: nextPos[1] } : {}),
                            });
                          }}
                          className="w-full bg-transparent text-xs font-mono font-semibold focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>
                {openingError && (
                  <div className="mt-1.5 text-[10.5px] font-medium text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2 py-1">
                    {openingError}
                  </div>
                )}
              </div>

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

              {/* Auto-Detected Seat Height Readout (for realistic First-Person sitting eye level!) */}
              {isSeatItem(selectedItem) && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px]">
                  <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                    Detected Seat Height
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-200">
                    {formatLength(
                      selectedItem.seatHeight ?? Math.max(0.36, Math.min(0.52, selectedItem.dimensions.height * 0.52)),
                      project.unit
                    )}
                  </span>
                </div>
              )}

              {/* Elevation slider for wall-mounted items (hidden on Doors which stay flush on floor!) */}
              {selectedItem.mountType === 'wall' && selectedItem.kind !== 'door' && (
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

              {/* Per-Part Color Customization (Doors, Windows, TVs, Art, Mirrors, Rugs, Lights) */}
              {(() => {
                const editableParts = getEditablePartsForItem(selectedItem);
                if (editableParts.length > 0) {
                  const getPartPresets = (key: string) => {
                    if (key === 'hardware') {
                      return ['#c9a55b', '#1c1e24', '#b8bec8', '#8c6239', '#e2d9c8'];
                    }
                    if (key === 'glass') {
                      return ['#d6ecff', '#eef7ff', '#bfd8e8', '#334155', '#e5e7eb'];
                    }
                    return ['#f2efe9', '#ded6cb', '#b88f62', '#6b4930', '#23262e', '#2f4858', '#4f6d5a'];
                  };

                  return (
                    <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex flex-col gap-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Editable Part Colors
                      </div>
                      {editableParts.map((part) => {
                        const curColor = selectedItem.partColors?.[part.key] || part.defaultColor(selectedItem);
                        const setPartColor = (nextHex: string) => {
                          updateItem(selectedItem.id, {
                            partColors: {
                              ...(selectedItem.partColors || {}),
                              [part.key]: nextHex,
                            },
                            ...(part.key === 'panel' ||
                            part.key === 'frame' ||
                            part.key === 'bezel' ||
                            part.key === 'primary' ||
                            part.key === 'accent'
                              ? { color: nextHex }
                              : {}),
                          });
                        };
                        return (
                          <div key={part.key} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                                {part.label}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] font-mono text-slate-400">
                                  {curColor.toUpperCase()}
                                </span>
                                <input
                                  type="color"
                                  value={curColor}
                                  onChange={(e) => setPartColor(e.target.value)}
                                  className="w-6 h-6 rounded border border-slate-300 dark:border-white/20 cursor-pointer"
                                />
                              </div>
                            </div>
                            {/* 1-Click Architectural Finish Swatches */}
                            <div className="flex items-center gap-1">
                              {getPartPresets(part.key).map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  title={`${part.label}: ${hex}`}
                                  onClick={() => setPartColor(hex)}
                                  className={`w-5 h-5 rounded-md border transition ${
                                    curColor.toLowerCase() === hex.toLowerCase()
                                      ? 'ring-2 ring-indigo-500 scale-105 border-white'
                                      : 'border-black/20 dark:border-white/20 hover:scale-110'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                return (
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
                );
              })()}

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
                        onClick={() => {
                          const parts = getEditablePartsForItem(selectedItem);
                          const primaryKey = parts[0]?.key;
                          updateItem(selectedItem.id, {
                            color: c.hex,
                            ...(primaryKey
                              ? {
                                  partColors: {
                                    ...(selectedItem.partColors || {}),
                                    [primaryKey]: c.hex,
                                  },
                                }
                              : {}),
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
                          });
                        }}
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
            autoTrimBottom={!target.skipAutoTrim}
            onClose={() => setEditingGlbItemId(null)}
            onSave={({ modelUrl: nextUrl, dimensions: nextDims }) => {
              updateItem(target.id, {
                modelUrl: nextUrl,
                dimensions: nextDims,
                skipAutoTrim: true,
              });
              setEditingGlbItemId(null);
            }}
          />
        );
      })()}
      {/* Seamless Door Hold (2s) Progress Ring */}
      {doorHoldProgress > 0 && doorHoldPos && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
          style={{ left: doorHoldPos.x, top: doorHoldPos.y }}
        >
          <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
            <circle cx="22" cy="22" r="18" fill="rgba(16,16,18,0.55)" stroke="rgba(255,255,255,0.2)" strokeWidth="3" />
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="#10b981"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={113.1}
              strokeDashoffset={113.1 * (1 - doorHoldProgress)}
            />
          </svg>
        </div>
      )}

      {/* Subtle Door Hover Portal Hint (E / double-click open + F / Hold 1s enter neighbor room!) */}
      {!isFpv && hoveredDoorId && !placingItem && !draggingItemId && (
        <div className="pointer-events-none fixed bottom-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-zinc-900/90 dark:bg-zinc-100/95 text-white dark:text-zinc-950 text-[11px] font-medium shadow-lg backdrop-blur-md">
          <strong>E</strong> or double-click to open/close
          {hoveredDoorPortals.length === 1 && (
            <> · <strong>F</strong> or Hold 1s → {hoveredDoorPortals[0].targetRoomName}</>
          )}
          {hoveredDoorPortals.length > 1 && (
            <> · <strong>F</strong> or Hold 1s → Choose connected room ({hoveredDoorPortals.length})</>
          )}
        </div>
      )}

      {/* Multi-House Connected Door Portal Picker Popup (at mouse cursor!) */}
      {portalPicker && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPortalPicker(null)} />
          <div
            className="fixed z-50 w-64 rounded-2xl border border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-[#161619]/95 backdrop-blur-xl shadow-2xl p-2 flex flex-col gap-1"
            style={{ left: portalPicker.x, top: portalPicker.y }}
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Go to connected room
            </div>
            {portalPicker.targets.map((t) => {
              const targetProj = allProjects.find((p) => p.id === t.targetProjectId);
              const thumb = targetProj ? getCachedRoomThumb(targetProj) : null;
              return (
                <button
                  key={`${t.houseId}-${t.targetInstanceId}`}
                  type="button"
                  onClick={() => executePortalFadeJump(t.targetProjectId, t.houseId)}
                  className="w-full p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.08] flex items-center gap-2.5 text-left transition"
                >
                  <div className="w-12 h-9 rounded-lg bg-zinc-200 dark:bg-white/10 overflow-hidden shrink-0 flex items-center justify-center text-[10px] text-zinc-400">
                    {thumb ? (
                      <img src={thumb} alt="" className="w-full h-full object-cover" />
                    ) : (
                      '3D'
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-zinc-900 dark:text-white truncate">
                      {t.targetRoomName}
                    </div>
                    <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                      in {t.houseName}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Door-to-room black crossfade veil ONLY used when traveling between rooms via a door */}
      {portalFade > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-[60] bg-[#101012] transition-opacity duration-200"
          style={{ opacity: portalFade }}
        />
      )}

      {/* Single-context offscreen 3D thumbnail generator for Build staples (auto-unmounts once cached!) */}
      <StapleThumbnailQueue
        key={buildCategory}
        staples={stapleSpecs}
        theme={theme}
        onUpdate={handleStapleThumbUpdate}
      />

      {/* No black veil when arriving directly from House Builder (zoom-in transition is clean!) */}
    </div>
  );
};
