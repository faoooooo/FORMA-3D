import React, { useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import {
  X,
  ArrowRight,
  ArrowLeft,
  Upload,
  Sparkles,
  Check,
  Trash2,
  Eye,
  EyeOff,
  Ruler,
  Layers,
  Paintbrush,
} from 'lucide-react';
import type { FloorMaterial, Point2D, Project, RoomConfig, WallpaperConfig } from '../../../shared/types';
import { centerPolygon, computeWallSegments, formatLength } from '../../../shared/geometry';
import { FLOOR_MATERIAL_OPTIONS, WALL_COLOR_SWATCHES } from '../../lib/textures';
import { RoomShell3D } from '../three/RoomShell3D';
import { WallSketcher2D } from './WallSketcher2D';

interface NewRoomWizardProps {
  onClose: () => void;
  onConfirm: (project: Project) => void;
}

export const NewRoomWizard: React.FC<NewRoomWizardProps> = ({ onClose, onConfirm }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [projectName, setProjectName] = useState('Untitled Room');
  const [unit, setUnit] = useState<'imperial' | 'metric'>('imperial');

  // Step 1: 2D Wall Sketch state (start ready to draw or pick preset)
  const [points, setPoints] = useState<Point2D[]>([
    { x: -2.4, y: -1.9 },
    { x: 2.4, y: -1.9 },
    { x: 2.4, y: 1.9 },
    { x: -2.4, y: 1.9 },
  ]);
  const [isClosed, setIsClosed] = useState(true);

  // Step 2: 3D Height, Wall Color, Wallpaper, Ceiling, Floor
  const [wallHeight, setWallHeight] = useState(2.74); // ~9 ft
  const [wallColor, setWallColor] = useState('#e8e2d9');
  const [ceilingColor, setCeilingColor] = useState('#f5f3ef');
  const [showCeiling, setShowCeiling] = useState(false);
  const [floorMaterial, setFloorMaterial] = useState<FloorMaterial>('hardwood_oak');
  const [floorColor, setFloorColor] = useState('#c7a47b');
  const [wallpaper, setWallpaper] = useState<WallpaperConfig | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const centeredPoints = useMemo(() => centerPolygon(points), [points]);
  const wallSegments = useMemo(() => computeWallSegments(centeredPoints), [centeredPoints]);

  const previewRoom: RoomConfig = useMemo(
    () => ({
      points: centeredPoints,
      wallHeight,
      wallThickness: 0.14,
      wallColor,
      wallAccentColors: {},
      wallpaper,
      ceilingColor,
      showCeiling,
      floorMaterial,
      floorColor,
    }),
    [centeredPoints, wallHeight, wallColor, wallpaper, ceilingColor, showCeiling, floorMaterial, floorColor]
  );

  const handleWallpaperUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        setWallpaper({
          imageDataUrl: dataUrl,
          fileName: file.name,
          naturalWidth: img.naturalWidth || 512,
          naturalHeight: img.naturalHeight || 512,
          scaleX: 1,
          scaleY: 1,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
          repeatMode: 'repeat',
          autoScale: true,
          rollWidthM: 0.65,
          targetWalls: 'all',
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const toggleWallpaperWall = (wallIdx: number) => {
    if (!wallpaper) return;
    if (wallpaper.targetWalls === 'all') {
      setWallpaper({ ...wallpaper, targetWalls: [wallIdx] });
    } else {
      const exists = wallpaper.targetWalls.includes(wallIdx);
      const next = exists
        ? wallpaper.targetWalls.filter((w) => w !== wallIdx)
        : [...wallpaper.targetWalls, wallIdx];
      setWallpaper({
        ...wallpaper,
        targetWalls: next.length === 0 || next.length === wallSegments.length ? 'all' : next,
      });
    }
  };

  const handleCreate = () => {
    const now = new Date().toISOString();
    const newProject: Project = {
      id: `proj-${Date.now()}`,
      name: projectName.trim() || 'Untitled Room',
      createdAt: now,
      updatedAt: now,
      unit,
      style: 'Modern Contemporary',
      room: previewRoom,
      items: [],
      palettes: [],
    };
    onConfirm(newProject);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-2 sm:p-4">
      <div className="w-full max-w-5xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111319] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white tracking-tight truncate">
                {step === 1 ? 'Sketch Your Room Floorplan' : 'Height, Surfaces & Wallpaper'}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {step === 1
                  ? 'Step 1 of 2 — Draw wall lines in 2D or start from a template'
                  : 'Step 2 of 2 — Set ceiling height, paint, wallpaper & flooring'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Step indicator pills */}
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-medium bg-slate-100 dark:bg-white/5 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`px-2.5 py-1 rounded-md transition ${
                  step === 1
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                1. 2D Walls
              </button>
              <button
                type="button"
                disabled={!isClosed || points.length < 3}
                onClick={() => setStep(2)}
                className={`px-2.5 py-1 rounded-md transition disabled:opacity-40 ${
                  step === 2
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                2. 3D Finishes
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {step === 1 ? (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Project Name
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="e.g. Living Room Redesign"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Measurement Units
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5">
                    <button
                      type="button"
                      onClick={() => setUnit('imperial')}
                      className={`py-1.5 text-xs font-medium rounded-lg transition ${
                        unit === 'imperial'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Feet / In
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnit('metric')}
                      className={`py-1.5 text-xs font-medium rounded-lg transition ${
                        unit === 'metric'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Meters
                    </button>
                  </div>
                </div>
              </div>

              <WallSketcher2D
                points={points}
                isClosed={isClosed}
                unit={unit}
                onChange={(nextPts, closed) => {
                  setPoints(nextPts);
                  setIsClosed(closed);
                }}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Live Interactive 3D Preview */}
              <div className="lg:col-span-7 flex flex-col gap-3">
                <div className="relative h-[260px] sm:h-[360px] lg:h-[430px] rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-gradient-to-b from-slate-200 to-slate-300 dark:from-[#121622] dark:to-[#0a0c12]">
                  <Canvas shadows camera={{ position: [5.5, 4.4, 5.5], fov: 44 }}>
                    <ambientLight intensity={0.68} />
                    <directionalLight
                      position={[6, 10, 5]}
                      intensity={1.1}
                      castShadow
                      shadow-mapSize={[1024, 1024]}
                    />
                    <directionalLight position={[-5, 6, -4]} intensity={0.35} />
                    <RoomShell3D room={previewRoom} cutawayWalls={true} />
                    <ContactShadows
                      position={[0, 0.002, 0]}
                      opacity={0.35}
                      scale={14}
                      blur={2}
                      far={4}
                    />
                    <OrbitControls
                      makeDefault
                      minDistance={2.2}
                      maxDistance={15}
                      maxPolarAngle={Math.PI / 2 - 0.04}
                      target={[0, wallHeight * 0.42, 0]}
                    />
                  </Canvas>

                  {/* Overlay controls on 3D preview */}
                  <div className="absolute top-3 left-3 flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-md text-[11px] font-medium text-white">
                      Drag to orbit · Scroll to zoom
                    </span>
                  </div>
                  <div className="absolute top-3 right-3">
                    <button
                      type="button"
                      onClick={() => setShowCeiling((s) => !s)}
                      className="px-2.5 py-1.5 rounded-lg bg-black/55 hover:bg-black/75 backdrop-blur-md text-xs font-medium text-white flex items-center gap-1.5 transition"
                    >
                      {showCeiling ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {showCeiling ? 'Ceiling Visible' : 'Ceiling Hidden'}
                    </button>
                  </div>
                  <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-md text-xs font-mono text-white">
                    Height: {formatLength(wallHeight, unit)}
                  </div>
                </div>
              </div>

              {/* Right: Room Finish Controls */}
              <div className="lg:col-span-5 flex flex-col gap-4 sm:gap-5 lg:max-h-[430px] lg:overflow-y-auto lg:pr-1">
                {/* Wall Height */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Ruler className="w-3.5 h-3.5 text-indigo-400" /> Wall Height
                    </label>
                    <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-300">
                      {formatLength(wallHeight, unit)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2.1}
                    max={4.5}
                    step={0.05}
                    value={wallHeight}
                    onChange={(e) => setWallHeight(parseFloat(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 mt-1 font-mono">
                    <span>{formatLength(2.1, unit)}</span>
                    <span>Standard ({formatLength(2.74, unit)})</span>
                    <span>{formatLength(4.5, unit)}</span>
                  </div>
                </div>

                {/* Wall Paint Color */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between mb-2.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Paintbrush className="w-3.5 h-3.5 text-indigo-400" /> Wall Paint Color
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-500">{wallColor.toUpperCase()}</span>
                      <input
                        type="color"
                        value={wallColor}
                        onChange={(e) => setWallColor(e.target.value)}
                        className="w-6 h-6 rounded-md border border-slate-300 dark:border-white/20"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-6 gap-2">
                    {WALL_COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.name}
                        onClick={() => setWallColor(sw.hex)}
                        className={`h-7 rounded-lg border transition relative ${
                          wallColor.toLowerCase() === sw.hex.toLowerCase()
                            ? 'ring-2 ring-indigo-500 border-white scale-105'
                            : 'border-black/15 dark:border-white/15 hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Wallpaper Upload + Auto Scale / Repeat */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-400" /> Custom Wallpaper
                    </label>
                    {wallpaper && (
                      <button
                        type="button"
                        onClick={() => setWallpaper(null)}
                        className="text-[11px] text-rose-500 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleWallpaperUpload(f);
                    }}
                  />

                  {!wallpaper ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-4 px-3 rounded-xl border-2 border-dashed border-slate-300 dark:border-white/15 hover:border-indigo-400 dark:hover:border-indigo-400/60 bg-white/60 dark:bg-white/[0.02] flex flex-col items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 transition"
                    >
                      <Upload className="w-5 h-5 text-indigo-400" />
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        Upload Wallpaper Image
                      </span>
                      <span className="text-[11px]">PNG, JPG, WebP — Auto-scales & tiles cleanly</span>
                    </button>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={wallpaper.imageDataUrl}
                          alt="Wallpaper preview"
                          className="w-12 h-12 rounded-lg object-cover border border-white/15"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                            {wallpaper.fileName || 'Uploaded Wallpaper'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {wallpaper.naturalWidth} × {wallpaper.naturalHeight}px
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-white/15 hover:bg-white/10"
                        >
                          Swap
                        </button>
                      </div>

                      {/* Auto Scale / Repeat Smart Switch */}
                      <div className="flex items-center justify-between p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25">
                        <div>
                          <div className="text-xs font-medium text-indigo-700 dark:text-indigo-200 flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5" /> Auto Scale & Repeat
                          </div>
                          <div className="text-[10px] text-indigo-600/80 dark:text-indigo-300/75">
                            Preserves true aspect ratio & roll width across every wall
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setWallpaper({
                              ...wallpaper,
                              autoScale: !wallpaper.autoScale,
                              scaleX: 1,
                              scaleY: 1,
                            })
                          }
                          className={`w-10 h-5 rounded-full transition relative ${
                            wallpaper.autoScale ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                              wallpaper.autoScale ? 'left-5' : 'left-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Tile Mode */}
                      <div className="grid grid-cols-3 gap-1">
                        {(['repeat', 'mirror', 'stretch'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setWallpaper({ ...wallpaper, repeatMode: mode })}
                            className={`py-1.5 text-[11px] font-medium rounded-lg capitalize border transition ${
                              wallpaper.repeatMode === mode
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {mode === 'mirror' ? 'Mirror Tile' : mode}
                          </button>
                        ))}
                      </div>

                      {/* Scaling Sliders */}
                      {wallpaper.repeatMode !== 'stretch' && (
                        <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                          {wallpaper.autoScale ? (
                            <div className="col-span-2">
                              <div className="flex justify-between mb-1 text-slate-500">
                                <span>Pattern Roll Width</span>
                                <span className="font-mono">{formatLength(wallpaper.rollWidthM, unit)}</span>
                              </div>
                              <input
                                type="range"
                                min={0.25}
                                max={2.5}
                                step={0.05}
                                value={wallpaper.rollWidthM}
                                onChange={(e) =>
                                  setWallpaper({ ...wallpaper, rollWidthM: parseFloat(e.target.value) })
                                }
                                className="w-full accent-indigo-500"
                              />
                            </div>
                          ) : (
                            <>
                              <div>
                                <div className="flex justify-between mb-1 text-slate-500">
                                  <span>Scale X</span>
                                  <span className="font-mono">{wallpaper.scaleX.toFixed(2)}×</span>
                                </div>
                                <input
                                  type="range"
                                  min={0.2}
                                  max={3}
                                  step={0.05}
                                  value={wallpaper.scaleX}
                                  onChange={(e) =>
                                    setWallpaper({ ...wallpaper, scaleX: parseFloat(e.target.value) })
                                  }
                                  className="w-full accent-indigo-500"
                                />
                              </div>
                              <div>
                                <div className="flex justify-between mb-1 text-slate-500">
                                  <span>Scale Y</span>
                                  <span className="font-mono">{wallpaper.scaleY.toFixed(2)}×</span>
                                </div>
                                <input
                                  type="range"
                                  min={0.2}
                                  max={3}
                                  step={0.05}
                                  value={wallpaper.scaleY}
                                  onChange={(e) =>
                                    setWallpaper({ ...wallpaper, scaleY: parseFloat(e.target.value) })
                                  }
                                  className="w-full accent-indigo-500"
                                />
                              </div>
                            </>
                          )}
                          <div>
                            <div className="flex justify-between mb-1 text-slate-500">
                              <span>Offset X</span>
                              <span className="font-mono">{wallpaper.offsetX.toFixed(2)}</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              value={wallpaper.offsetX}
                              onChange={(e) =>
                                setWallpaper({ ...wallpaper, offsetX: parseFloat(e.target.value) })
                              }
                              className="w-full accent-indigo-500"
                            />
                          </div>
                          <div>
                            <div className="flex justify-between mb-1 text-slate-500">
                              <span>Rotation</span>
                              <span className="font-mono">{wallpaper.rotation}°</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={360}
                              step={15}
                              value={wallpaper.rotation}
                              onChange={(e) =>
                                setWallpaper({ ...wallpaper, rotation: parseInt(e.target.value, 10) })
                              }
                              className="w-full accent-indigo-500"
                            />
                          </div>
                        </div>
                      )}

                      {/* Apply to All or Accent Walls */}
                      <div>
                        <div className="text-[11px] text-slate-500 mb-1.5">Apply Wallpaper To:</div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setWallpaper({ ...wallpaper, targetWalls: 'all' })}
                            className={`px-2 py-1 text-[11px] rounded-md border ${
                              wallpaper.targetWalls === 'all'
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : 'border-slate-200 dark:border-white/10 text-slate-500'
                            }`}
                          >
                            All Walls
                          </button>
                          {wallSegments.map((seg) => {
                            const active =
                              wallpaper.targetWalls !== 'all' &&
                              wallpaper.targetWalls.includes(seg.index);
                            return (
                              <button
                                key={seg.index}
                                type="button"
                                onClick={() => toggleWallpaperWall(seg.index)}
                                className={`px-2 py-1 text-[11px] rounded-md border ${
                                  active
                                    ? 'bg-indigo-600 text-white border-indigo-500'
                                    : 'border-slate-200 dark:border-white/10 text-slate-500'
                                }`}
                              >
                                Wall {seg.index + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Floor Material & Color */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between mb-2.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Floor Material & Color
                    </label>
                    <input
                      type="color"
                      value={floorColor}
                      onChange={(e) => setFloorColor(e.target.value)}
                      className="w-6 h-6 rounded-md border border-slate-300 dark:border-white/20"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FLOOR_MATERIAL_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setFloorMaterial(opt.id);
                          setFloorColor(opt.defaultColor);
                        }}
                        className={`p-2 rounded-lg border text-left transition flex items-center gap-2 ${
                          floorMaterial === opt.id
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'border-slate-200 dark:border-white/10 hover:bg-white/60 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded shrink-0 border border-black/15"
                          style={{ background: opt.previewGradient }}
                        />
                        <span className="text-[11px] font-medium truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ceiling Color */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Ceiling Color
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">{ceilingColor.toUpperCase()}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {['#ffffff', '#f5f3ef', '#e5e0d8', '#333740'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCeilingColor(c)}
                        className={`w-6 h-6 rounded-md border ${
                          ceilingColor === c ? 'ring-2 ring-indigo-500' : 'border-black/15 dark:border-white/20'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={ceilingColor}
                      onChange={(e) => setCeilingColor(e.target.value)}
                      className="w-6 h-6 rounded-md border border-slate-300 dark:border-white/20"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-[#0d0f15] flex items-center justify-between gap-2 shrink-0">
          {step === 1 ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!isClosed || points.length < 3}
                onClick={() => setStep(2)}
                className="px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 sm:gap-2 transition"
              >
                <span className="hidden sm:inline">Next: 3D Height & Finishes</span>
                <span className="sm:hidden">Next: 3D Setup</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-1.5 sm:gap-2 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Back to 2D Walls</span>
                <span className="sm:hidden">Back</span>
              </button>
              <button
                type="button"
                onClick={handleCreate}
                className="px-4 sm:px-6 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-1.5 sm:gap-2 transition"
              >
                <Check className="w-4 h-4" />
                <span className="hidden sm:inline">Confirm & Enter 3D Studio</span>
                <span className="sm:hidden">Enter 3D</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
