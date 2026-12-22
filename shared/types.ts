export interface Point2D {
  x: number; // meters
  y: number; // meters (maps to Z in 3D)
}

export type FloorMaterial =
  | 'hardwood_oak'
  | 'hardwood_walnut'
  | 'herringbone'
  | 'concrete'
  | 'tile_ceramic'
  | 'marble'
  | 'carpet'
  | 'terrazzo'
  | 'matte';

export interface WallpaperConfig {
  imageDataUrl: string;
  fileName?: string;
  naturalWidth: number;
  naturalHeight: number;
  scaleX: number; // manual multiplier (1 = default)
  scaleY: number;
  offsetX: number; // 0..1
  offsetY: number; // 0..1
  rotation: number; // degrees
  repeatMode: 'repeat' | 'mirror' | 'stretch';
  autoScale: boolean; // true = preserve aspect ratio & real-world roll width across all wall lengths
  rollWidthM: number; // real-world tile width in meters (default 0.65m ~ 25.5")
  targetWalls: 'all' | number[];
}

export interface RoomConfig {
  points: Point2D[];
  wallHeight: number; // meters
  wallThickness: number; // meters
  wallColor: string;
  wallAccentColors: Record<number, string>;
  wallpaper: WallpaperConfig | null;
  ceilingColor: string;
  showCeiling: boolean;
  floorMaterial: FloorMaterial;
  floorColor: string;
}

export type PartMaterialType =
  | 'fabric'
  | 'velvet'
  | 'leather'
  | 'wood_oak'
  | 'wood_walnut'
  | 'wood_dark'
  | 'wood_white'
  | 'metal_brass'
  | 'metal_black'
  | 'metal_chrome'
  | 'glass'
  | 'marble'
  | 'ceramic'
  | 'rattan'
  | 'matte'
  | 'emissive'
  | 'screen';

export type PrimitiveType =
  | 'box'
  | 'rounded_box'
  | 'cylinder'
  | 'sphere'
  | 'capsule'
  | 'torus'
  | 'cone'
  | 'cushion'
  | 'lathe'
  | 'extrude_profile'
  | 'tube'
  | 'loft';

export interface LoftSection {
  y: number; // height along local Y
  rx: number; // X half-width
  rz: number; // Z half-depth
  squareness?: number; // 0 = ellipse/circle, 1 = rounded rectangle
  offsetZ?: number;
  offsetX?: number;
}

export interface PrimitivePart {
  type: PrimitiveType;
  position: [number, number, number]; // meters relative to model center-bottom (0,0,0)
  size: [number, number, number]; // [w,h,d] or [rTop,rBot,h] or [r,len,0] or [r,tube,arcDeg]
  rotation?: [number, number, number]; // radians [rx, ry, rz]
  color: string;
  material: PartMaterialType;
  bevel?: number;
  label?: string;
  // High-poly smooth mesh geometry parameters:
  puff?: number; // cushion pillow puffiness (0.05..0.45)
  tufts?: [number, number]; // cushion button tufting grid [cols, rows]
  channels?: number; // cushion vertical channel-tufting ribs count
  curveAngle?: number; // radians to bend cushion/backrest horizontally into a smooth wrap curve
  profile2D?: Array<[number, number]>; // for 'lathe' ([radius, y]) or 'extrude_profile' ([x, y])
  curve3D?: Array<[number, number, number]>; // for 'tube' 3D spline path
  tubeRadius?: number; // for 'tube'
  extrudeDepth?: number; // for 'extrude_profile'
  loftSections?: LoftSection[]; // for 'loft' organic shell
}

export interface ProceduralBlueprint {
  parts: PrimitivePart[];
  boundingBox: {
    width: number;
    depth: number;
    height: number;
  };
}

export interface ProductMetadata {
  url: string;
  brand?: string;
  price?: string;
  retailer?: string;
  imageUrl?: string;
  images?: string[];
  description?: string;
  visualSummary?: string;
  imagesAnalyzed?: number;
  modelUsed?: string;
  meshEngine?:
    | 'hunyuan3d-3.1'
    | 'hunyuan3d-2.1'
    | 'hunyuan3d-2'
    | 'sam3d'
    | 'step1x-3d'
    | 'trellis2'
    | 'triposg'
    | 'custom_gradio'
    | 'sculpted_mesh'
    | 'parametric';
  dimensionsSource: 'exact' | 'estimated';
  category?: string;
}

export type ItemKind = 'door' | 'window' | 'tv' | 'essential' | 'product';
export type MountType = 'floor' | 'wall' | 'ceiling';

export interface ModelTextureAdjustments {
  brightness: number; // 20..200 (default 100)
  contrast: number; // 20..200 (default 100)
  saturation: number; // 0..220 (default 100)
  hue: number; // -180..180 degrees (default 0)
  warmth: number; // -50..50 (default 0)
  roughness: number; // -0.5..0.5 offset (default 0)
  metalness: number; // -0.5..0.5 offset (default 0)
  emissiveBoost: number; // 0..0.6 (default 0)
}

export const DEFAULT_TEXTURE_ADJUSTMENTS: ModelTextureAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  warmth: 0,
  roughness: 0,
  metalness: 0,
  emissiveBoost: 0,
};

export interface RoomItem {
  id: string;
  name: string;
  kind: ItemKind;
  subtype: string;
  position: [number, number, number];
  rotationY: number; // radians
  dimensions: {
    width: number; // meters (X)
    depth: number; // meters (Z)
    height: number; // meters (Y)
  };
  originalDimensions?: {
    width: number;
    depth: number;
    height: number;
  };
  color: string;
  secondaryColor?: string;
  partColors?: Record<string, string>; // editable per-part colors (trim, panel, hardware, sill, frame, etc.)
  mountType: MountType;
  wallIndex?: number;
  elevation?: number; // height from floor in meters
  seatHeight?: number; // auto-detected top-of-seat height from ground (meters)
  modelUrl?: string; // real .glb/.gltf 3D mesh URL (/api/models/xxx.glb or idb://...)
  skipAutoTrim?: boolean; // true once user manually cropped/edited in GLB Editor
  textureAdjustments?: ModelTextureAdjustments;
  interactiveState?: {
    isOn?: boolean;
    isOpen?: boolean;
  };
  productMeta?: ProductMetadata;
  blueprint?: ProceduralBlueprint;
}

export interface ColorSwatch {
  hex: string;
  name: string;
  role: string;
  locked: boolean;
}

export interface ColorPalette {
  id: string;
  name: string;
  style: string;
  description: string;
  colors: ColorSwatch[];
}

export type OutsideEnvironmentPreset =
  | 'studio'
  | 'sunny_day'
  | 'golden_sunset'
  | 'night_city'
  | 'coastal_ocean'
  | 'alpine_forest';

export type SceneryGroundType =
  | 'studio_grid'
  | 'grass'
  | 'concrete'
  | 'gravel'
  | 'sand'
  | 'snow'
  | 'water';

export type ScenerySkyType =
  | 'studio'
  | 'daylight'
  | 'golden_hour'
  | 'overcast'
  | 'twilight'
  | 'night';

export interface SceneryPropsConfig {
  trees: boolean;
  hills: boolean;
  mountains: boolean;
  city: boolean;
  clouds: boolean;
}

export type ScenerySeason = 'spring' | 'summer' | 'fall' | 'winter';
export type SceneryWeather = 'clear' | 'rain' | 'snow';

export interface SceneryConfig {
  ground: SceneryGroundType;
  sky: ScenerySkyType;
  props: SceneryPropsConfig;
  timeOfDay: number; // 0..24 hours (e.g. 13.5 = 1:30 PM)
  season?: ScenerySeason;
  weather?: SceneryWeather;
  cloudCoverage?: number; // 0..100%
}

export const DEFAULT_SCENERY: SceneryConfig = {
  ground: 'studio_grid',
  sky: 'studio',
  props: {
    trees: false,
    hills: false,
    mountains: false,
    city: false,
    clouds: false,
  },
  timeOfDay: 13.5,
  season: 'summer',
  weather: 'clear',
  cloudCoverage: 45,
};

export interface SceneSettings {
  fov: number;
  exposure: number;
  sunIntensity: number;
  ambientIntensity: number;
  lightWarmth: number; // -1 (cool) to 1 (warm)
  sunAzimuth: number; // 0..360 deg
  sunElevation: number; // 15..85 deg
  shadowsEnabled: boolean;
  aoEnabled: boolean;
  aoIntensity: number; // 0..1.5
  environment: OutsideEnvironmentPreset;
  scenery?: SceneryConfig;
  timeOfDay?: number; // 0..24
  playerHeight: number; // meters
  interactKey: string; // default 'e'
}

export const DEFAULT_SCENE_SETTINGS: SceneSettings = {
  fov: 44,
  exposure: 1.0,
  sunIntensity: 1.25,
  ambientIntensity: 0.65,
  lightWarmth: 0.1,
  sunAzimuth: 42,
  sunElevation: 54,
  shadowsEnabled: true,
  aoEnabled: true,
  aoIntensity: 0.75,
  environment: 'studio',
  scenery: DEFAULT_SCENERY,
  timeOfDay: 13.5,
  playerHeight: 1.83, // 6' 0" default standing height
  interactKey: 'e',
};

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  unit: 'imperial' | 'metric';
  style?: string;
  room: RoomConfig;
  items: RoomItem[];
  palettes: ColorPalette[];
  activePaletteId?: string;
  sceneSettings?: Partial<SceneSettings>;
  housePlacement?: {
    houseId: string;
    offsetX: number;
    offsetZ: number;
    baseY: number;
    rotationY: number;
  };
  thumbnailDataUrl?: string; // cached real 3D interior snapshot
}

export interface HouseRoomInstance {
  id: string;
  projectId: string;
  label?: string;
  offsetX: number; // meters
  offsetZ: number; // meters
  rotationY: number; // radians
  floorLevel?: number; // 0 = Ground/1F, 1 = 2F, 2 = 3F, ...
}

export type ExteriorSidingStyle =
  | 'smooth'
  | 'clapboard'
  | 'brick'
  | 'stone'
  | 'stucco'
  | 'modern_panel';

export interface HouseExteriorWallStyle {
  color: string;
  style: ExteriorSidingStyle;
}

export interface HouseRoofConfig {
  id: string;
  style: 'gable' | 'hip' | 'flat';
  floorLevel: number; // attaches above ceilings of this floor
  roomInstanceIds?: string[]; // specific room instance IDs this roof covers (defaults to all rooms on floorLevel)
  color: string;
  trimColor?: string;
  height?: number;
  overhang?: number;
}

export interface HouseOutdoorItem {
  id: string;
  subtype:
    | 'wood_fence'
    | 'slat_fence'
    | 'patio_deck'
    | 'pathway'
    | 'tree'
    | 'hedge'
    | 'pergola'
    | 'planter_box';
  name: string;
  position: [number, number, number];
  rotationY: number;
  dimensions: { width: number; depth: number; height: number };
  color: string;
  secondaryColor?: string;
}

export interface House {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  unit: 'imperial' | 'metric';
  rooms: HouseRoomInstance[];
  floorCount?: number; // default 1
  exteriorSiding?: HouseExteriorWallStyle;
  exteriorFaceStyles?: Record<string, HouseExteriorWallStyle>; // keyed by side/normal bucket 'N'|'S'|'E'|'W'
  trimColor?: string; // unified exterior trim, corner trim, floor fascia & roof trim color
  floorDeckStyles?: Record<number, { floorMaterial: FloorMaterial; floorColor: string }>; // editable solid floor slabs for upper floors (2F+)
  roofs?: HouseRoofConfig[];
  outdoorItems?: HouseOutdoorItem[];
  sceneSettings?: Partial<SceneSettings>;
  thumbnailDataUrl?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface DiscoveredProduct {
  id: string;
  name: string;
  brand: string;
  retailer: string;
  price: string;
  priceNumeric?: number;
  url: string;
  imageUrl?: string;
  category: string;
  dimensions: {
    width: number; // meters
    depth: number;
    height: number;
  };
  dimensionsText: string;
  primaryColor: string;
  secondaryColor?: string;
  material: string;
  style: string;
  paletteMatchReason: string;
  description: string;
}
