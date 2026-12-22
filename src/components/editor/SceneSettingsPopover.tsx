import React, { useState } from 'react';
import {
  Camera,
  Sun,
  Mountain,
  RotateCcw,
  X,
  Sliders,
  Sparkles,
  Footprints,
} from 'lucide-react';
import {
  type SceneSettings,
} from '../../../shared/types';
import { formatLength } from '../../../shared/geometry';
import { SceneryControls } from '../scenery/SceneryControls';
import { resolveScenery } from '../../lib/timeOfDay';

interface SceneSettingsPopoverProps {
  settings: SceneSettings;
  unit: 'imperial' | 'metric';
  hideSceneryTab?: boolean;
  linkedHouses?: Array<{ id: string; name: string }>;
  selectedHouseId?: string | null;
  onSelectHouse?: (houseId: string) => void;
  onChange: (patch: Partial<SceneSettings>) => void;
  onReset: () => void;
  onClose: () => void;
}

export const SceneSettingsPopover: React.FC<SceneSettingsPopoverProps> = ({
  settings,
  unit,
  hideSceneryTab = false,
  linkedHouses = [],
  selectedHouseId = null,
  onSelectHouse,
  onChange,
  onReset,
  onClose,
}) => {
  // Remove unused ENV_OPTIONS? Already clean!
  const [tab, setTab] = useState<'camera' | 'lighting' | 'environment'>('camera');

  return (
    <div className="fixed sm:absolute top-16 sm:top-14 right-2 sm:right-3 z-40 w-[calc(100vw-1rem)] max-w-[340px] rounded-2xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#11141d]/95 backdrop-blur-xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Sliders className="w-3.5 h-3.5 text-indigo-400" />
          Camera, Lighting & Environment
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onReset}
            title="Reset Scene Defaults"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-indigo-400 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className={`grid ${hideSceneryTab ? 'grid-cols-2' : 'grid-cols-3'} gap-1 p-1.5 border-b border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]`}>
        {(
          [
            { id: 'camera', label: 'Camera', icon: <Camera className="w-3.5 h-3.5" /> },
            { id: 'lighting', label: 'Light & AO', icon: <Sun className="w-3.5 h-3.5" /> },
            ...(!hideSceneryTab
              ? [{ id: 'environment' as const, label: 'Scenery', icon: <Mountain className="w-3.5 h-3.5" /> }]
              : []),
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === t.id
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="p-4 max-h-[62dvh] overflow-y-auto flex flex-col gap-3.5 text-xs">
        {tab === 'camera' && (
          <>
            {/* FOV */}
            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Field of View (FOV)</span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">{settings.fov}°</span>
              </div>
              <input
                type="range"
                min={30}
                max={95}
                step={1}
                value={settings.fov}
                onChange={(e) => onChange({ fov: parseInt(e.target.value, 10) })}
                className="w-full accent-indigo-500"
              />
              <div className="grid grid-cols-4 gap-1 mt-1.5">
                {[
                  { label: '35° Arch', val: 35 },
                  { label: '44° Std', val: 44 },
                  { label: '65° Wide', val: 65 },
                  { label: '80° FPV', val: 80 },
                ].map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => onChange({ fov: p.val })}
                    className={`py-1 rounded-md text-[10px] font-medium border transition ${
                      settings.fov === p.val
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exposure */}
            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Camera Exposure</span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">
                  {settings.exposure.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.05}
                value={settings.exposure}
                onChange={(e) => onChange({ exposure: parseFloat(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>

            {/* First-Person Player Height */}
            <div className="pt-2 border-t border-slate-200 dark:border-white/10">
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Footprints className="w-3.5 h-3.5 text-indigo-400" /> Walk Height (First Person)
                </span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">
                  {formatLength(settings.playerHeight, unit)}
                </span>
              </div>
              <input
                type="range"
                min={1.25}
                max={2.1}
                step={0.02}
                value={settings.playerHeight}
                onChange={(e) => onChange({ playerHeight: parseFloat(e.target.value) })}
                className="w-full accent-indigo-500"
              />
              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                <span>{formatLength(1.25, unit)}</span>
                <span>{formatLength(1.83, unit)} default</span>
                <span>{formatLength(2.1, unit)}</span>
              </div>
            </div>

            {/* Interact Keybind */}
            <div className="pt-2 border-t border-slate-200 dark:border-white/10">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-medium text-slate-600 dark:text-slate-300">Interact Key</span>
                <span className="text-[10px] text-slate-400">+ Hold Left Click (1s)</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {['e', 'f', 'g'].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onChange({ interactKey: k })}
                    className={`py-1.5 rounded-lg text-[11px] font-mono uppercase font-semibold border transition ${
                      settings.interactKey.toLowerCase() === k
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'lighting' && (
          <>
            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Sun / Key Light</span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">
                  {Math.round(settings.sunIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2.5}
                step={0.05}
                value={settings.sunIntensity}
                onChange={(e) => onChange({ sunIntensity: parseFloat(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Ambient Fill Light</span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">
                  {Math.round(settings.ambientIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.05}
                value={settings.ambientIntensity}
                onChange={(e) => onChange({ ambientIntensity: parseFloat(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Light Warmth</span>
                <span className="font-mono text-indigo-500 dark:text-indigo-300">
                  {settings.lightWarmth > 0.15
                    ? 'Warm'
                    : settings.lightWarmth < -0.15
                      ? 'Cool'
                      : 'Neutral'}
                </span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={settings.lightWarmth}
                onChange={(e) => onChange({ lightWarmth: parseFloat(e.target.value) })}
                className="w-full accent-amber-500"
              />
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Cool Daylight</span>
                <span>Warm Golden</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex justify-between mb-1 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">Sun Angle</span>
                  <span className="font-mono">{settings.sunAzimuth}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={settings.sunAzimuth}
                  onChange={(e) => onChange({ sunAzimuth: parseInt(e.target.value, 10) })}
                  className="w-full accent-indigo-500"
                />
              </div>
              <div>
                <div className="flex justify-between mb-1 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">Sun Height</span>
                  <span className="font-mono">{settings.sunElevation}°</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  step={2}
                  value={settings.sunElevation}
                  onChange={(e) => onChange({ sunElevation: parseInt(e.target.value, 10) })}
                  className="w-full accent-indigo-500"
                />
              </div>
            </div>

            {/* Cast Shadows Toggle */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
              <span className="font-medium text-slate-700 dark:text-slate-200">Cast Real Shadows</span>
              <button
                type="button"
                onClick={() => onChange({ shadowsEnabled: !settings.shadowsEnabled })}
                className={`w-9 h-5 rounded-full transition relative ${
                  settings.shadowsEnabled ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                    settings.shadowsEnabled ? 'left-4' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Ambient Occlusion */}
            <div className="p-3 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.06] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-indigo-700 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Ambient Occlusion (AO)
                </span>
                <button
                  type="button"
                  onClick={() => onChange({ aoEnabled: !settings.aoEnabled })}
                  className={`w-9 h-5 rounded-full transition relative ${
                    settings.aoEnabled ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                      settings.aoEnabled ? 'left-4' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
              {settings.aoEnabled && (
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-300 mb-0.5">
                    <span>Crevice & Contact AO Depth</span>
                    <span className="font-mono">{Math.round(settings.aoIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    value={settings.aoIntensity}
                    onChange={(e) => onChange({ aoIntensity: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'environment' && !hideSceneryTab && (
          linkedHouses.length > 0 ? (
            <div className="flex flex-col gap-3">
              <div className="p-3 rounded-xl bg-zinc-100 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/10">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Scenery applied from
                </div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-white mt-0.5">
                  {linkedHouses.find((h) => h.id === selectedHouseId)?.name || linkedHouses[0].name}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                  Open this house to edit its ground, sky, surroundings & time of day.
                </p>
              </div>
              {linkedHouses.length > 1 && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Swap active house scenery
                  </div>
                  {linkedHouses.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => onSelectHouse?.(h.id)}
                      className={`w-full px-3 py-2 rounded-xl border text-left text-xs font-medium transition ${
                        (selectedHouseId || linkedHouses[0].id) === h.id
                          ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                          : 'border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/5'
                      }`}
                    >
                      {h.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <SceneryControls
              compact
              scenery={resolveScenery(settings.scenery, settings.environment)}
              onChange={(nextScenery) =>
                onChange({
                  scenery: nextScenery,
                  timeOfDay: nextScenery.timeOfDay,
                })
              }
            />
          )
        )}
      </div>
    </div>
  );
};
