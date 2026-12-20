import React, { useMemo, useRef, useState } from 'react';
import { Undo2, Trash2, Magnet, CheckCircle2, Square, LayoutGrid } from 'lucide-react';
import type { Point2D } from '../../../shared/types';
import { formatArea, formatLength, polygonArea } from '../../../shared/geometry';

interface WallSketcher2DProps {
  points: Point2D[];
  isClosed: boolean;
  unit: 'imperial' | 'metric';
  onChange: (points: Point2D[], isClosed: boolean) => void;
}

const PIXELS_PER_METER = 56;
const VIEW_W = 640;
const VIEW_H = 420;
const ORIGIN_X = VIEW_W / 2;
const ORIGIN_Y = VIEW_H / 2;

function worldToSvg(p: Point2D): { x: number; y: number } {
  return {
    x: ORIGIN_X + p.x * PIXELS_PER_METER,
    y: ORIGIN_Y + p.y * PIXELS_PER_METER,
  };
}

function svgToWorld(sx: number, sy: number): Point2D {
  return {
    x: (sx - ORIGIN_X) / PIXELS_PER_METER,
    y: (sy - ORIGIN_Y) / PIXELS_PER_METER,
  };
}

const PRESETS: Array<{ label: string; points: Point2D[] }> = [
  {
    label: 'Rectangle (16×13 ft)',
    points: [
      { x: -2.5, y: -2.0 },
      { x: 2.5, y: -2.0 },
      { x: 2.5, y: 2.0 },
      { x: -2.5, y: 2.0 },
    ],
  },
  {
    label: 'L-Shape Studio',
    points: [
      { x: -3.0, y: -2.25 },
      { x: 3.0, y: -2.25 },
      { x: 3.0, y: 0.25 },
      { x: 0.5, y: 0.25 },
      { x: 0.5, y: 2.25 },
      { x: -3.0, y: 2.25 },
    ],
  },
  {
    label: 'Bay Alcove',
    points: [
      { x: -2.5, y: -2.0 },
      { x: -1.0, y: -2.0 },
      { x: -0.5, y: -2.75 },
      { x: 0.5, y: -2.75 },
      { x: 1.0, y: -2.0 },
      { x: 2.5, y: -2.0 },
      { x: 2.5, y: 2.0 },
      { x: -2.5, y: 2.0 },
    ],
  },
  {
    label: 'Compact Bedroom',
    points: [
      { x: -2.0, y: -1.75 },
      { x: 2.0, y: -1.75 },
      { x: 2.0, y: 1.75 },
      { x: -2.0, y: 1.75 },
    ],
  },
];

export const WallSketcher2D: React.FC<WallSketcher2DProps> = ({
  points,
  isClosed,
  unit,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverWorld, setHoverWorld] = useState<Point2D | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const gridStep = 0.25; // meters (~10 inches)

  const snapPoint = (raw: Point2D, ignoreIdx?: number): Point2D => {
    let x = raw.x;
    let y = raw.y;

    if (snapEnabled) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;

      // Orthogonal snap to last point while drawing
      if (!isClosed && points.length > 0 && ignoreIdx === undefined) {
        const last = points[points.length - 1];
        if (Math.abs(x - last.x) < 0.22) x = last.x;
        if (Math.abs(y - last.y) < 0.22) y = last.y;
      }

      // Snap to existing vertex alignment
      for (let i = 0; i < points.length; i++) {
        if (i === ignoreIdx) continue;
        if (Math.abs(x - points[i].x) < 0.16) x = points[i].x;
        if (Math.abs(y - points[i].y) < 0.16) y = points[i].y;
      }
    }

    // Clamp to canvas bounds
    x = Math.max(-5.25, Math.min(5.25, Number(x.toFixed(2))));
    y = Math.max(-3.5, Math.min(3.5, Number(y.toFixed(2))));
    return { x, y };
  };

  const getPointerWorld = (e: React.PointerEvent<SVGSVGElement>): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H;
    return svgToWorld(sx, sy);
  };

  const canCloseNow = useMemo(() => {
    if (isClosed || points.length < 3 || !hoverWorld) return false;
    const first = points[0];
    return Math.hypot(hoverWorld.x - first.x, hoverWorld.y - first.y) < 0.36;
  }, [isClosed, points, hoverWorld]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = getPointerWorld(e);
    if (!raw) return;

    if (draggingIdx !== null) {
      const snapped = snapPoint(raw, draggingIdx);
      const next = [...points];
      next[draggingIdx] = snapped;
      onChange(next, isClosed);
      return;
    }

    setHoverWorld(snapPoint(raw));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx !== null) return;
    if (isClosed) return;
    const raw = getPointerWorld(e);
    if (!raw) return;

    const snapped = snapPoint(raw);

    // Check if clicking close to first vertex to close loop
    if (points.length >= 3) {
      const first = points[0];
      if (Math.hypot(snapped.x - first.x, snapped.y - first.y) < 0.36) {
        onChange(points, true);
        return;
      }
    }

    // Prevent zero-length duplicate point
    if (points.length > 0) {
      const last = points[points.length - 1];
      if (Math.hypot(snapped.x - last.x, snapped.y - last.y) < 0.12) return;
    }

    onChange([...points, snapped], false);
  };

  const handlePointerUp = () => {
    setDraggingIdx(null);
  };

  const segments = useMemo(() => {
    const segs: Array<{ a: Point2D; b: Point2D; len: number; mid: { x: number; y: number } }> = [];
    const total = isClosed ? points.length : Math.max(0, points.length - 1);
    for (let i = 0; i < total; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const sa = worldToSvg(a);
      const sb = worldToSvg(b);
      segs.push({
        a,
        b,
        len,
        mid: { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 },
      });
    }
    return segs;
  }, [points, isClosed]);

  const area = useMemo(() => (isClosed && points.length >= 3 ? polygonArea(points) : 0), [points, isClosed]);

  const polygonPath = useMemo(() => {
    if (points.length === 0) return '';
    return (
      points
        .map((p, idx) => {
          const sp = worldToSvg(p);
          return `${idx === 0 ? 'M' : 'L'} ${sp.x} ${sp.y}`;
        })
        .join(' ') + (isClosed ? ' Z' : '')
    );
  }, [points, isClosed]);

  return (
    <div className="flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 flex items-center gap-1">
            <LayoutGrid className="w-3.5 h-3.5" /> Quick Shapes:
          </span>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange(preset.points, true)}
              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 hover:border-indigo-400/50 text-slate-700 dark:text-slate-200 transition"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border flex items-center gap-1.5 transition ${
              snapEnabled
                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'border-slate-200 dark:border-white/10 text-slate-500'
            }`}
            title="Toggle Grid & Ortho Snap"
          >
            <Magnet className="w-3.5 h-3.5" /> Snap
          </button>
          <button
            type="button"
            disabled={points.length === 0}
            onClick={() => {
              if (isClosed) {
                onChange(points, false);
              } else {
                onChange(points.slice(0, -1), false);
              }
            }}
            className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 flex items-center gap-1 text-slate-700 dark:text-slate-200"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
          <button
            type="button"
            onClick={() => onChange([], false)}
            className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/10 hover:bg-rose-500/10 hover:text-rose-500 hover:border-rose-500/30 flex items-center gap-1 text-slate-600 dark:text-slate-300"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
      </div>

      {/* Interactive 2D Blueprint Canvas */}
      <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0c0e14] select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className={`w-full h-[230px] sm:h-[350px] block touch-none ${isClosed ? 'cursor-default' : 'cursor-crosshair'}`}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHoverWorld(null);
            setDraggingIdx(null);
          }}
        >
          <defs>
            <pattern
              id="grid-minor"
              width={PIXELS_PER_METER * 0.25}
              height={PIXELS_PER_METER * 0.25}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M ${PIXELS_PER_METER * 0.25} 0 L 0 0 0 ${PIXELS_PER_METER * 0.25}`}
                fill="none"
                stroke="currentColor"
                className="text-slate-300/40 dark:text-white/[0.04]"
                strokeWidth="0.75"
              />
            </pattern>
            <pattern
              id="grid-major"
              width={PIXELS_PER_METER}
              height={PIXELS_PER_METER}
              patternUnits="userSpaceOnUse"
            >
              <rect width={PIXELS_PER_METER} height={PIXELS_PER_METER} fill="url(#grid-minor)" />
              <path
                d={`M ${PIXELS_PER_METER} 0 L 0 0 0 ${PIXELS_PER_METER}`}
                fill="none"
                stroke="currentColor"
                className="text-slate-300/80 dark:text-white/[0.09]"
                strokeWidth="1"
              />
            </pattern>
          </defs>

          <rect width={VIEW_W} height={VIEW_H} fill="url(#grid-major)" />

          {/* Subtle center axes */}
          <line
            x1={ORIGIN_X}
            y1={0}
            x2={ORIGIN_X}
            y2={VIEW_H}
            stroke="currentColor"
            className="text-indigo-400/20"
            strokeDasharray="4 4"
          />
          <line
            x1={0}
            y1={ORIGIN_Y}
            x2={VIEW_W}
            y2={ORIGIN_Y}
            stroke="currentColor"
            className="text-indigo-400/20"
            strokeDasharray="4 4"
          />

          {/* Closed room fill */}
          {isClosed && points.length >= 3 && (
            <path
              d={polygonPath}
              fill="rgba(99, 102, 241, 0.14)"
              stroke="#6366f1"
              strokeWidth="4"
              strokeLinejoin="round"
            />
          )}

          {/* Open polyline walls while sketching */}
          {!isClosed && points.length > 0 && (
            <path
              d={polygonPath}
              fill="none"
              stroke="#6366f1"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Rubber-band preview line to cursor */}
          {!isClosed && points.length > 0 && hoverWorld && (() => {
            const last = worldToSvg(points[points.length - 1]);
            const target = canCloseNow ? worldToSvg(points[0]) : worldToSvg(hoverWorld);
            const targetWorld = canCloseNow ? points[0] : hoverWorld;
            const len = Math.hypot(
              targetWorld.x - points[points.length - 1].x,
              targetWorld.y - points[points.length - 1].y
            );
            const midX = (last.x + target.x) / 2;
            const midY = (last.y + target.y) / 2;
            return (
              <g>
                <line
                  x1={last.x}
                  y1={last.y}
                  x2={target.x}
                  y2={target.y}
                  stroke={canCloseNow ? '#10b981' : '#818cf8'}
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                />
                {len > 0.1 && (
                  <g transform={`translate(${midX}, ${midY - 12})`}>
                    <rect
                      x="-32"
                      y="-10"
                      width="64"
                      height="18"
                      rx="5"
                      fill={canCloseNow ? '#059669' : '#4f46e5'}
                    />
                    <text
                      textAnchor="middle"
                      y="3"
                      fontSize="10"
                      fontWeight="600"
                      fill="#ffffff"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatLength(len, unit)}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Dimension labels on placed wall segments */}
          {segments.map((seg, idx) => (
            <g key={idx} transform={`translate(${seg.mid.x}, ${seg.mid.y})`}>
              <rect
                x="-32"
                y="-10"
                width="64"
                height="20"
                rx="6"
                className="fill-white dark:fill-[#151822] stroke-slate-300 dark:stroke-white/15"
                strokeWidth="1"
              />
              <text
                textAnchor="middle"
                y="3.5"
                fontSize="10"
                fontWeight="600"
                className="fill-slate-800 dark:fill-slate-100"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatLength(seg.len, unit)}
              </text>
            </g>
          ))}

          {/* Vertices (draggable when closed or open) */}
          {points.map((p, idx) => {
            const sp = worldToSvg(p);
            const isFirstCloseTarget = idx === 0 && canCloseNow;
            return (
              <g
                key={idx}
                transform={`translate(${sp.x}, ${sp.y})`}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  if (!isClosed && idx === 0 && points.length >= 3) {
                    e.stopPropagation();
                    onChange(points, true);
                    return;
                  }
                  if (isClosed) {
                    e.stopPropagation();
                    setDraggingIdx(idx);
                  }
                }}
              >
                {isFirstCloseTarget && (
                  <circle r="14" fill="rgba(16, 185, 129, 0.25)" stroke="#10b981" strokeWidth="2" />
                )}
                <circle
                  r={idx === 0 && !isClosed ? 7 : 6}
                  fill={isFirstCloseTarget ? '#10b981' : '#ffffff'}
                  stroke={isFirstCloseTarget ? '#047857' : '#4f46e5'}
                  strokeWidth="2.5"
                />
              </g>
            );
          })}

          {/* Hover cursor reticle when drawing */}
          {!isClosed && hoverWorld && !canCloseNow && (() => {
            const sp = worldToSvg(hoverWorld);
            return <circle cx={sp.x} cy={sp.y} r="4" fill="#818cf8" opacity="0.7" />;
          })()}
        </svg>

        {/* Bottom status strip inside canvas */}
        <div className="px-3.5 py-2 border-t border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#12151e]/90 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            {isClosed ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>
                  Room closed ({points.length} walls) — drag any corner handle to adjust shape.
                </span>
              </>
            ) : points.length === 0 ? (
              <>
                <Square className="w-4 h-4 text-indigo-400" />
                <span>Click anywhere on the grid to place your first wall corner, or pick a Quick Shape above.</span>
              </>
            ) : points.length < 3 ? (
              <span>Click to continue sketching wall lines ({points.length} corner{points.length > 1 ? 's' : ''} placed).</span>
            ) : (
              <span>Click to add another wall, or click the starting corner (green ring) to close your room.</span>
            )}
          </div>
          {isClosed && (
            <span className="font-mono font-medium text-indigo-600 dark:text-indigo-300 shrink-0 ml-2">
              Area: {formatArea(area, unit)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
