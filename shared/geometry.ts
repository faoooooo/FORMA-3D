import type { Point2D } from './types';

export interface WallSegment {
  index: number;
  start: Point2D;
  end: Point2D;
  length: number;
  angle: number; // radians in XZ plane
  midX: number;
  midZ: number;
  normalX: number; // inward normal
  normalZ: number;
}

export function polygonSignedArea(points: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

export function polygonArea(points: Point2D[]): number {
  return Math.abs(polygonSignedArea(points));
}

export function polygonCenter(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

export function polygonBounds(points: Point2D[]) {
  if (points.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, depth: 0 };
  }
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    depth: maxY - minY,
  };
}

export function centerPolygon(points: Point2D[]): Point2D[] {
  const c = polygonCenter(points);
  return points.map((p) => ({
    x: Number((p.x - c.x).toFixed(3)),
    y: Number((p.y - c.y).toFixed(3)),
  }));
}

export function computeWallSegments(points: Point2D[]): WallSegment[] {
  if (points.length < 3) return [];
  const signed = polygonSignedArea(points);
  // In screen/XZ coords (x right, y/z down):
  // If signed > 0 (clockwise in screen coords), left-hand normal (-dy, dx) points inward
  // If signed < 0 (counter-clockwise in screen coords), right-hand normal (dy, -dx) points inward
  const sign = signed >= 0 ? 1 : -1;

  const segments: WallSegment[] = [];
  for (let i = 0; i < points.length; i++) {
    const start = points[i];
    const end = points[(i + 1) % points.length];
    const dx = end.x - start.x;
    const dz = end.y - start.y;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) continue;

    // Three.js rotationY rotates +X toward -Z when positive, so angle = -atan2(dz, dx)
    const angle = -Math.atan2(dz, dx);
    const nx = (-dz / length) * sign;
    const nz = (dx / length) * sign;

    segments.push({
      index: i,
      start,
      end,
      length,
      angle,
      midX: (start.x + end.x) / 2,
      midZ: (start.y + end.y) / 2,
      normalX: nx,
      normalZ: nz,
    });
  }
  return segments;
}

export function formatLength(meters: number, unit: 'imperial' | 'metric'): string {
  if (unit === 'metric') {
    if (meters < 1) {
      return `${Math.round(meters * 100)} cm`;
    }
    return `${meters.toFixed(2)} m`;
  }
  const totalInches = meters * 39.3701;
  const feet = Math.floor(totalInches / 12);
  const inches = Math.round(totalInches % 12);
  if (inches === 12) {
    return `${feet + 1}' 0"`;
  }
  if (feet === 0) {
    return `${inches}"`;
  }
  return `${feet}' ${inches}"`;
}

export function formatArea(sqMeters: number, unit: 'imperial' | 'metric'): string {
  if (unit === 'metric') {
    return `${sqMeters.toFixed(1)} m²`;
  }
  const sqFt = sqMeters * 10.7639;
  return `${Math.round(sqFt)} sq ft`;
}

export function metersToInches(m: number): number {
  return Math.round(m * 39.3701 * 10) / 10;
}

export function inchesToMeters(inches: number): number {
  return Math.round((inches / 39.3701) * 1000) / 1000;
}
