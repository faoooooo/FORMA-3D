import React, { useMemo, useRef } from 'react';
import { Upload, Trash2, Sparkles, Ruler, Paintbrush, Layers, Eye, EyeOff } from 'lucide-react';
import type { RoomConfig } from '../../../shared/types';
import { computeWallSegments, formatLength } from '../../../shared/geometry';
import { FLOOR_MATERIAL_OPTIONS, WALL_COLOR_SWATCHES } from '../../lib/textures';

interface RoomFinishesPanelProps {
  room: RoomConfig;
  unit: 'imperial' | 'metric';
  onChangeRoom: (next: RoomConfig) => void;
}

export const RoomFinishesPanel: React.FC<RoomFinishesPanelProps> = ({
  room,
  unit,
  onChangeRoom,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const wallSegments = useMemo(() => computeWallSegments(room.points), [room.points]);

  const handleWallpaperUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        onChangeRoom({
          ...room,
          wallpaper: {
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
          },
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const toggleWallpaperWall = (wallIdx: number) => {
    if (!room.wallpaper) return;
    if (room.wallpaper.targetWalls === 'all') {
      onChangeRoom({ ...room, wallpaper: { ...room.wallpaper, targetWalls: [wallIdx] } });
    } else {
      const exists = room.wallpaper.targetWalls.includes(wallIdx);
      const next = exists
        ? room.wallpaper.targetWalls.filter((w) => w !== wallIdx)
        : [...room.wallpaper.targetWalls, wallIdx];
      onChangeRoom({
        ...room,
        wallpaper: {
          ...room.wallpaper,
          targetWalls: next.length === 0 || next.length === wallSegments.length ? 'all' : next,
        },
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Wall Height */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5 text-indigo-400" /> Ceiling Height
          </span>
          <span className="text-xs font-mono font-semibold text-indigo-500">
            {formatLength(room.wallHeight, unit)}
          </span>
        </div>
        <input
          type="range"
          min={2.1}
          max={4.5}
          step={0.05}
          value={room.wallHeight}
          onChange={(e) => onChangeRoom({ ...room, wallHeight: parseFloat(e.target.value) })}
          className="w-full accent-indigo-500"
        />
      </div>

      {/* Wall Paint */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Paintbrush className="w-3.5 h-3.5 text-indigo-400" /> Wall Paint
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono text-slate-400">{room.wallColor.toUpperCase()}</span>
            <input
              type="color"
              value={room.wallColor}
              onChange={(e) => onChangeRoom({ ...room, wallColor: e.target.value })}
              className="w-6 h-6 rounded border border-slate-300 dark:border-white/20"
            />
          </div>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {WALL_COLOR_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              title={sw.name}
              onClick={() => onChangeRoom({ ...room, wallColor: sw.hex })}
              className={`h-6 rounded-md border transition ${
                room.wallColor.toLowerCase() === sw.hex.toLowerCase()
                  ? 'ring-2 ring-indigo-500 scale-105'
                  : 'border-black/15 dark:border-white/15'
              }`}
              style={{ backgroundColor: sw.hex }}
            />
          ))}
        </div>
      </div>

      {/* Wallpaper Manager */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-400" /> Wallpaper
          </span>
          {room.wallpaper && (
            <button
              type="button"
              onClick={() => onChangeRoom({ ...room, wallpaper: null })}
              className="text-[11px] text-rose-500 hover:underline flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Clear
            </button>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleWallpaperUpload(f);
          }}
        />

        {!room.wallpaper ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full py-3 px-2 rounded-xl border border-dashed border-slate-300 dark:border-white/15 hover:border-indigo-400 text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-1 transition"
          >
            <Upload className="w-4 h-4 text-indigo-400" />
            <span className="font-medium text-slate-700 dark:text-slate-200">Upload Wallpaper Image</span>
            <span className="text-[10px]">Auto-scales & repeats seamlessly</span>
          </button>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <img
                src={room.wallpaper.imageDataUrl}
                alt="Wallpaper"
                className="w-10 h-10 rounded-lg object-cover border border-white/15"
              />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium truncate text-slate-800 dark:text-slate-100">
                  {room.wallpaper.fileName || 'Custom Wallpaper'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {room.wallpaper.naturalWidth}×{room.wallpaper.naturalHeight}px
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-white/15"
              >
                Swap
              </button>
            </div>

            {/* Auto-scale switch */}
            <div className="flex items-center justify-between p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/25">
              <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-200 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Auto Scale & Repeat
              </div>
              <button
                type="button"
                onClick={() =>
                  onChangeRoom({
                    ...room,
                    wallpaper: {
                      ...room.wallpaper!,
                      autoScale: !room.wallpaper!.autoScale,
                      scaleX: 1,
                      scaleY: 1,
                    },
                  })
                }
                className={`w-9 h-5 rounded-full transition relative ${
                  room.wallpaper.autoScale ? 'bg-indigo-600' : 'bg-slate-500'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                    room.wallpaper.autoScale ? 'left-4' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Repeat Mode */}
            <div className="grid grid-cols-3 gap-1">
              {(['repeat', 'mirror', 'stretch'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    onChangeRoom({ ...room, wallpaper: { ...room.wallpaper!, repeatMode: mode } })
                  }
                  className={`py-1 text-[10px] font-medium rounded-md capitalize border ${
                    room.wallpaper?.repeatMode === mode
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'border-slate-200 dark:border-white/10 text-slate-500'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {/* Sliders */}
            {room.wallpaper.repeatMode !== 'stretch' && (
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                {room.wallpaper.autoScale ? (
                  <div className="col-span-2">
                    <div className="flex justify-between text-slate-400">
                      <span>Roll Width</span>
                      <span className="font-mono">{formatLength(room.wallpaper.rollWidthM, unit)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={room.wallpaper.rollWidthM}
                      onChange={(e) =>
                        onChangeRoom({
                          ...room,
                          wallpaper: { ...room.wallpaper!, rollWidthM: parseFloat(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>Scale X</span>
                        <span>{room.wallpaper.scaleX.toFixed(2)}×</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={3}
                        step={0.05}
                        value={room.wallpaper.scaleX}
                        onChange={(e) =>
                          onChangeRoom({
                            ...room,
                            wallpaper: { ...room.wallpaper!, scaleX: parseFloat(e.target.value) },
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>Scale Y</span>
                        <span>{room.wallpaper.scaleY.toFixed(2)}×</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={3}
                        step={0.05}
                        value={room.wallpaper.scaleY}
                        onChange={(e) =>
                          onChangeRoom({
                            ...room,
                            wallpaper: { ...room.wallpaper!, scaleY: parseFloat(e.target.value) },
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </>
                )}
                <div>
                  <div className="flex justify-between text-slate-400">
                    <span>Offset X</span>
                    <span>{room.wallpaper.offsetX.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={room.wallpaper.offsetX}
                    onChange={(e) =>
                      onChangeRoom({
                        ...room,
                        wallpaper: { ...room.wallpaper!, offsetX: parseFloat(e.target.value) },
                      })
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-400">
                    <span>Rotation</span>
                    <span>{room.wallpaper.rotation}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={15}
                    value={room.wallpaper.rotation}
                    onChange={(e) =>
                      onChangeRoom({
                        ...room,
                        wallpaper: { ...room.wallpaper!, rotation: parseInt(e.target.value, 10) },
                      })
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>
            )}

            {/* Target Walls */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  onChangeRoom({ ...room, wallpaper: { ...room.wallpaper!, targetWalls: 'all' } })
                }
                className={`px-2 py-0.5 text-[10px] rounded border ${
                  room.wallpaper.targetWalls === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'border-slate-200 dark:border-white/10 text-slate-500'
                }`}
              >
                All Walls
              </button>
              {wallSegments.map((seg) => {
                const active =
                  room.wallpaper?.targetWalls !== 'all' &&
                  room.wallpaper?.targetWalls.includes(seg.index);
                return (
                  <button
                    key={seg.index}
                    type="button"
                    onClick={() => toggleWallpaperWall(seg.index)}
                    className={`px-2 py-0.5 text-[10px] rounded border ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'border-slate-200 dark:border-white/10 text-slate-500'
                    }`}
                  >
                    W{seg.index + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floor Material & Color */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Floor Material & Color
          </span>
          <input
            type="color"
            value={room.floorColor}
            onChange={(e) => onChangeRoom({ ...room, floorColor: e.target.value })}
            className="w-6 h-6 rounded border border-slate-300 dark:border-white/20"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {FLOOR_MATERIAL_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() =>
                onChangeRoom({
                  ...room,
                  floorMaterial: opt.id,
                  floorColor: opt.defaultColor,
                })
              }
              className={`p-1.5 rounded-lg border text-left flex items-center gap-1.5 transition ${
                room.floorMaterial === opt.id
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                  : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-white/5'
              }`}
            >
              <span
                className="w-3.5 h-3.5 rounded shrink-0 border border-black/15"
                style={{ background: opt.previewGradient }}
              />
              <span className="text-[11px] font-medium truncate">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Ceiling Color & Toggle */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeRoom({ ...room, showCeiling: !room.showCeiling })}
            className={`p-1.5 rounded-lg border ${
              room.showCeiling
                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-400'
                : 'border-slate-200 dark:border-white/10 text-slate-400'
            }`}
            title="Toggle ceiling visibility"
          >
            {room.showCeiling ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <div>
            <div className="text-xs font-medium text-slate-800 dark:text-slate-100">Ceiling</div>
            <div className="text-[10px] text-slate-500">{room.showCeiling ? 'Visible' : 'Hidden'}</div>
          </div>
        </div>
        <input
          type="color"
          value={room.ceilingColor}
          onChange={(e) => onChangeRoom({ ...room, ceilingColor: e.target.value })}
          className="w-6 h-6 rounded border border-slate-300 dark:border-white/20"
        />
      </div>
    </div>
  );
};
