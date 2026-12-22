import React from 'react';
import { Clock, Cloud, CloudRain, CloudSnow, Leaf, Mountain, Snowflake, Sun, Trees } from 'lucide-react';
import type {
  SceneryConfig,
  SceneryGroundType,
  ScenerySeason,
  ScenerySkyType,
  SceneryWeather,
} from '../../../shared/types';
import { TIME_PRESETS, formatTimeOfDay } from '../../lib/timeOfDay';

export const GROUND_OPTIONS: Array<{ id: SceneryGroundType; label: string; swatch: string }> = [
  { id: 'studio_grid', label: 'Studio Grid', swatch: '#27272a' },
  { id: 'grass', label: 'Grass Lawn', swatch: '#66ab42' },
  { id: 'concrete', label: 'Concrete', swatch: '#a8a8a3' },
  { id: 'gravel', label: 'Gravel', swatch: '#9e978d' },
  { id: 'sand', label: 'Sand', swatch: '#e0cca7' },
  { id: 'snow', label: 'Snow', swatch: '#eff3f8' },
];

export const SKY_OPTIONS: Array<{ id: ScenerySkyType; label: string; gradient: string }> = [
  { id: 'studio', label: 'Studio', gradient: 'linear-gradient(135deg,#27272a,#101012)' },
  { id: 'daylight', label: 'Daylight', gradient: 'linear-gradient(180deg,#2563eb,#bae6fd)' },
  { id: 'golden_hour', label: 'Golden', gradient: 'linear-gradient(180deg,#312e81,#c08497,#fdba74)' },
  { id: 'overcast', label: 'Overcast', gradient: 'linear-gradient(180deg,#64748b,#cbd5e1)' },
  { id: 'twilight', label: 'Twilight', gradient: 'linear-gradient(180deg,#111827,#3730a3,#f472b6)' },
  { id: 'night', label: 'Night', gradient: 'linear-gradient(180deg,#020617,#1e293b)' },
];

const PROP_TOGGLES: Array<{ key: keyof SceneryConfig['props']; label: string }> = [
  { key: 'trees', label: 'Trees' },
  { key: 'hills', label: 'Hills' },
  { key: 'mountains', label: 'Mountains' },
  { key: 'city', label: 'City Skyline' },
  { key: 'clouds', label: 'Clouds' },
];

interface SceneryControlsProps {
  scenery: SceneryConfig;
  onChange: (next: SceneryConfig) => void;
  compact?: boolean;
}

const SEASON_OPTIONS: Array<{ id: ScenerySeason; label: string; dot: string }> = [
  { id: 'spring', label: 'Spring', dot: '#86c26b' },
  { id: 'summer', label: 'Summer', dot: '#4fa338' },
  { id: 'fall', label: 'Fall', dot: '#d97724' },
  { id: 'winter', label: 'Winter', dot: '#e2e8f0' },
];

const WEATHER_OPTIONS: Array<{ id: SceneryWeather; label: string; icon: React.ReactNode }> = [
  { id: 'clear', label: 'Clear', icon: <Sun className="w-3 h-3" /> },
  { id: 'rain', label: 'Rain', icon: <CloudRain className="w-3 h-3" /> },
  { id: 'snow', label: 'Snow', icon: <CloudSnow className="w-3 h-3" /> },
];

export const SceneryControls: React.FC<SceneryControlsProps> = ({
  scenery,
  onChange,
  compact = false,
}) => {
  const season: ScenerySeason = scenery.season || 'summer';
  const weather: SceneryWeather =
    scenery.weather === 'snow' && season !== 'winter' ? 'clear' : scenery.weather || 'clear';
  const cloudCoverage = scenery.cloudCoverage ?? 45;

  const update = (patch: Partial<SceneryConfig>) => {
    onChange({ ...scenery, ...patch });
  };

  return (
    <div className="flex flex-col gap-4 text-xs">
      {/* Season Selector (4 buttons) */}
      <div>
        <div className="font-medium text-zinc-700 dark:text-zinc-200 mb-1.5 flex items-center gap-1.5">
          {season === 'winter' ? (
            <Snowflake className="w-3.5 h-3.5 text-sky-400" />
          ) : (
            <Leaf className="w-3.5 h-3.5 text-zinc-400" />
          )}
          Season
        </div>
        <div className="grid grid-cols-4 gap-1">
          {SEASON_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() =>
                update({
                  season: opt.id,
                  // Snow weather is only allowed in Winter
                  weather: opt.id !== 'winter' && scenery.weather === 'snow' ? 'clear' : scenery.weather,
                })
              }
              className={`py-1.5 px-1 rounded-xl border text-[10.5px] font-medium flex flex-col items-center gap-1 transition ${
                season === opt.id
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                  : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-black/15"
                style={{ backgroundColor: opt.dot }}
              />
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Weather & Cloud Coverage */}
      <div>
        <div className="font-medium text-zinc-700 dark:text-zinc-200 mb-1.5 flex items-center gap-1.5">
          <Cloud className="w-3.5 h-3.5 text-zinc-400" /> Weather
        </div>
        <div className="grid grid-cols-3 gap-1.5 mb-2.5">
          {WEATHER_OPTIONS.map((opt) => {
            const disabled = opt.id === 'snow' && season !== 'winter';
            const active = weather === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => update({ weather: opt.id })}
                title={disabled ? 'Switch season to Winter to enable Snow' : opt.label}
                className={`py-1.5 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1 transition ${
                  disabled
                    ? 'border-zinc-200/60 dark:border-white/[0.05] text-zinc-300 dark:text-zinc-600 cursor-not-allowed opacity-55'
                    : active
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                      : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
                }`}
              >
                {opt.icon}
                {opt.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Cloud Coverage</span>
          <span className="font-mono text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
            {Math.round(cloudCoverage)}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={cloudCoverage}
          onChange={(e) =>
            update({
              cloudCoverage: parseInt(e.target.value, 10),
              props: {
                ...scenery.props,
                clouds: parseInt(e.target.value, 10) > 0,
              },
            })
          }
          className="w-full accent-zinc-900 dark:accent-zinc-100"
        />
      </div>
      {/* Time of Day */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-zinc-400" /> Time of Day
          </span>
          <span className="font-mono text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
            {formatTimeOfDay(scenery.timeOfDay)}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={23.75}
          step={0.25}
          value={scenery.timeOfDay}
          onChange={(e) => update({ timeOfDay: parseFloat(e.target.value) })}
          className="w-full accent-zinc-900 dark:accent-zinc-100"
        />
        <div className="grid grid-cols-5 gap-1 mt-1.5">
          {TIME_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => update({ timeOfDay: p.time })}
              className={`py-1 rounded-lg text-[10px] font-medium border transition ${
                Math.abs(scenery.timeOfDay - p.time) < 0.5
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                  : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sky */}
      <div>
        <div className="font-medium text-zinc-700 dark:text-zinc-200 mb-1.5 flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-zinc-400" /> Sky
        </div>
        <div className={`grid ${compact ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5`}>
          {SKY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ sky: opt.id })}
              className={`p-1.5 rounded-xl border text-left flex items-center gap-2 transition ${
                scenery.sky === opt.id
                  ? 'border-zinc-900 dark:border-white/60 bg-zinc-100 dark:bg-white/[0.08]'
                  : 'border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25'
              }`}
            >
              <span
                className="w-5 h-5 rounded-md shrink-0 border border-black/10 dark:border-white/15"
                style={{ background: opt.gradient }}
              />
              <span className="text-[11px] font-medium truncate">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Ground */}
      <div>
        <div className="font-medium text-zinc-700 dark:text-zinc-200 mb-1.5 flex items-center gap-1.5">
          <Mountain className="w-3.5 h-3.5 text-zinc-400" /> Ground
        </div>
        <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-2'} gap-1.5`}>
          {GROUND_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ ground: opt.id })}
              className={`p-1.5 rounded-xl border text-left flex items-center gap-2 transition ${
                scenery.ground === opt.id
                  ? 'border-zinc-900 dark:border-white/60 bg-zinc-100 dark:bg-white/[0.08]'
                  : 'border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25'
              }`}
            >
              <span
                className="w-4 h-4 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                style={{ backgroundColor: opt.swatch }}
              />
              <span className="text-[11px] font-medium truncate">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Mix & Match Surroundings */}
      <div>
        <div className="font-medium text-zinc-700 dark:text-zinc-200 mb-1.5 flex items-center gap-1.5">
          <Trees className="w-3.5 h-3.5 text-zinc-400" /> Surroundings (Mix & Match)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PROP_TOGGLES.map((item) => {
            const active = Boolean(scenery.props[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  update({
                    props: { ...scenery.props, [item.key]: !active },
                  })
                }
                className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition ${
                  active
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
