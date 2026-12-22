import type { SceneryConfig, ScenerySkyType } from '../../shared/types';
import { DEFAULT_SCENERY } from '../../shared/types';

export function formatTimeOfDay(hours: number): string {
  const hNorm = ((hours % 24) + 24) % 24;
  const h24 = Math.floor(hNorm);
  const mins = Math.round((hNorm - h24) * 60) % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export interface ComputedTimeLighting {
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  starsOpacity: number;
  isNight: boolean;
}

/**
 * Computes realistic sky gradient, sun arc position, sun color, ambient intensity,
 * and star visibility for any 0..24 hour time of day.
 */
export function computeTimeOfDayLighting(
  hours: number,
  skyType: ScenerySkyType = 'daylight',
  distance = 26
): ComputedTimeLighting {
  const h = ((hours % 24) + 24) % 24;

  // Solar arc: sunrise ~6:00, solar noon ~12:30, sunset ~19:00
  const sunAngle = ((h - 6) / 13) * Math.PI;
  const isDayArc = h >= 5.2 && h <= 19.8;
  const elevSin = isDayArc ? Math.max(-0.15, Math.sin(sunAngle)) : -0.3;
  const elevRad = Math.asin(Math.max(-0.2, Math.min(0.95, elevSin)));
  const azRad = ((h - 12.5) / 12) * Math.PI * 0.72 + Math.PI * 0.25;

  const sunPosition: [number, number, number] = [
    Math.cos(elevRad) * Math.sin(azRad) * distance,
    Math.max(2.5, Math.sin(elevRad) * distance),
    Math.cos(elevRad) * Math.cos(azRad) * distance,
  ];

  // Smooth twilight factor
  const twilightMorning = h >= 5 && h <= 8 ? 1 - Math.abs(h - 6.5) / 1.5 : 0;
  const twilightEvening = h >= 17 && h <= 20 ? 1 - Math.abs(h - 18.5) / 1.5 : 0;
  const golden = Math.max(0, Math.max(twilightMorning, twilightEvening));
  const isNight = h < 5.5 || h > 19.75;

  if (skyType === 'studio') {
    return {
      sunPosition,
      sunColor: '#fffaf2',
      sunIntensity: 1.25,
      ambientIntensity: 0.65,
      hemiSky: '#f5f7ff',
      hemiGround: '#3d3935',
      skyTop: '#161619',
      skyMid: '#161619',
      skyHorizon: '#161619',
      starsOpacity: 0,
      isNight: false,
    };
  }

  if (skyType === 'night' || (isNight && skyType !== 'overcast')) {
    return {
      sunPosition: [14, 18, 12],
      sunColor: '#9fb8ff',
      sunIntensity: 0.42,
      ambientIntensity: 0.28,
      hemiSky: '#1e325c',
      hemiGround: '#1a1c22',
      skyTop: '#030712',
      skyMid: '#0f172a',
      skyHorizon: '#1e293b',
      starsOpacity: 1,
      isNight: true,
    };
  }

  if (skyType === 'golden_hour' || golden > 0.35) {
    return {
      sunPosition,
      sunColor: '#ffb36b',
      sunIntensity: 1.35,
      ambientIntensity: 0.52,
      hemiSky: '#fca5a5',
      hemiGround: '#4a3d33',
      skyTop: '#312e81',
      skyMid: '#c08497',
      skyHorizon: '#fdba74',
      starsOpacity: 0.15,
      isNight: false,
    };
  }

  if (skyType === 'twilight') {
    return {
      sunPosition,
      sunColor: '#e9a8ff',
      sunIntensity: 0.72,
      ambientIntensity: 0.42,
      hemiSky: '#6366f1',
      hemiGround: '#2e2b36',
      skyTop: '#111827',
      skyMid: '#3730a3',
      skyHorizon: '#f472b6',
      starsOpacity: 0.65,
      isNight: true,
    };
  }

  if (skyType === 'overcast') {
    return {
      sunPosition,
      sunColor: '#e5e7eb',
      sunIntensity: 0.78,
      ambientIntensity: 0.85,
      hemiSky: '#cbd5e1',
      hemiGround: '#52525b',
      skyTop: '#64748b',
      skyMid: '#94a3b8',
      skyHorizon: '#cbd5e1',
      starsOpacity: 0,
      isNight: false,
    };
  }

  // Clear Daylight
  const noonBoost = Math.max(0.25, Math.sin(sunAngle));
  return {
    sunPosition,
    sunColor: golden > 0.1 ? '#ffe4c4' : '#fffdf8',
    sunIntensity: 0.95 + noonBoost * 0.6,
    ambientIntensity: 0.52 + noonBoost * 0.25,
    hemiSky: '#bae6fd',
    hemiGround: '#524b42',
    skyTop: '#2563eb',
    skyMid: '#60a5fa',
    skyHorizon: '#e0f2fe',
    starsOpacity: 0,
    isNight: false,
  };
}

export function resolveScenery(scenery?: Partial<SceneryConfig>, fallbackEnv?: string): SceneryConfig {
  if (scenery && scenery.ground && scenery.sky) {
    return {
      ground: scenery.ground,
      sky: scenery.sky,
      props: { ...DEFAULT_SCENERY.props, ...(scenery.props || {}) },
      timeOfDay: scenery.timeOfDay ?? DEFAULT_SCENERY.timeOfDay,
      season: scenery.season ?? DEFAULT_SCENERY.season,
      weather: scenery.weather ?? DEFAULT_SCENERY.weather,
      cloudCoverage: scenery.cloudCoverage ?? DEFAULT_SCENERY.cloudCoverage,
    };
  }
  switch (fallbackEnv) {
    case 'sunny_day':
      return { ground: 'grass', sky: 'daylight', props: { trees: true, hills: true, mountains: false, city: false, clouds: true }, timeOfDay: 13.5 };
    case 'golden_sunset':
      return { ground: 'grass', sky: 'golden_hour', props: { trees: true, hills: true, mountains: false, city: false, clouds: true }, timeOfDay: 18.2 };
    case 'night_city':
      return { ground: 'concrete', sky: 'night', props: { trees: false, hills: false, mountains: false, city: true, clouds: false }, timeOfDay: 22.0 };
    case 'coastal_ocean':
      return { ground: 'sand', sky: 'daylight', props: { trees: false, hills: false, mountains: false, city: false, clouds: true }, timeOfDay: 14.0 };
    case 'alpine_forest':
      return { ground: 'snow', sky: 'daylight', props: { trees: true, hills: false, mountains: true, city: false, clouds: true }, timeOfDay: 11.5 };
    default:
      return DEFAULT_SCENERY;
  }
}

export const TIME_PRESETS = [
  { label: 'Sunrise', time: 6.5 },
  { label: 'Noon', time: 12.5 },
  { label: 'Golden', time: 18.0 },
  { label: 'Dusk', time: 19.6 },
  { label: 'Night', time: 22.5 },
];
