import React, { useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Download } from 'lucide-react';
import type { Project, RoomItem } from '../../../shared/types';
import {
  computeWallSegments,
  formatArea,
  formatLength,
  polygonArea,
  polygonBounds,
} from '../../../shared/geometry';

interface BlueprintView2DProps {
  project: Project;
  selectedId: string | null;
  onSelectItem: (id: string | null) => void;
}

export const BlueprintView2D: React.FC<BlueprintView2DProps> = ({
  project,
  selectedId,
  onSelectItem,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const bounds = useMemo(() => polygonBounds(project.room.points), [project.room.points]);
  const segments = useMemo(() => computeWallSegments(project.room.points), [project.room.points]);
  const area = useMemo(() => polygonArea(project.room.points), [project.room.points]);

  // Fit room + outer dimension lines comfortably into SVG coordinate space (meters -> px)
  const PPM = 92; // pixels per meter
  const padM = 1.35;
  const worldW = Math.max(3, bounds.width + padM * 2);
  const worldH = Math.max(3, bounds.depth + padM * 2);
  const baseVbW = worldW * PPM;
  const baseVbH = worldH * PPM;
  const centerX = ((bounds.minX + bounds.maxX) / 2) * PPM;
  const centerY = ((bounds.minY + bounds.maxY) / 2) * PPM;

  const vbW = baseVbW / zoom;
  const vbH = baseVbH / zoom;
  const vbX = centerX - vbW / 2 - pan.x;
  const vbY = centerY - vbH / 2 - pan.y;

  const roomPolygonPoints = useMemo(
    () => project.room.points.map((p) => `${(p.x * PPM).toFixed(2)},${(p.y * PPM).toFixed(2)}`).join(' '),
    [project.room.points]
  );

  // Outer wall offset polygon so walls have clean architectural thickness in black lines
  const wallT = Math.max(0.1, project.room.wallThickness) * PPM;

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.45, Math.min(4.5, Number((z * factor).toFixed(3)))));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !dragStartRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = vbW / Math.max(1, rect.width);
    const scaleY = vbH / Math.max(1, rect.height);
    const dx = (e.clientX - dragStartRef.current.x) * scaleX;
    const dy = (e.clientY - dragStartRef.current.y) * scaleY;
    setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^a-z0-9_-]+/gi, '_')}_blueprint.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderItemOutline = (item: RoomItem) => {
    const cx = item.position[0] * PPM;
    const cy = item.position[2] * PPM;
    const w = Math.max(0.06, item.dimensions.width) * PPM;
    const d = Math.max(0.06, item.dimensions.depth) * PPM;
    // Three.js rotationY rotates +X toward -Z, which in SVG (Y = +Z) is counter-clockwise (-deg)
    const rotDeg = (-item.rotationY * 180) / Math.PI;
    const isSel = selectedId === item.id;
    const strokeW = isSel ? 2.8 : 1.5;
    const hay = `${item.name} ${item.subtype}`.toLowerCase();

    const dimLabel = `${formatLength(item.dimensions.width, project.unit)} × ${formatLength(item.dimensions.depth, project.unit)}`;

    return (
      <g
        key={item.id}
        transform={`translate(${cx.toFixed(2)}, ${cy.toFixed(2)}) rotate(${rotDeg.toFixed(2)})`}
        className="cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          onSelectItem(item.id);
        }}
      >
        {/* Architectural CAD symbol by item type */}
        {item.kind === 'door' ? (
          <g>
            {/* White mask clearing the wall opening */}
            <rect
              x={-w / 2}
              y={-Math.max(d, wallT + 4) / 2}
              width={w}
              height={Math.max(d, wallT + 4)}
              fill="#ffffff"
              stroke="none"
            />
            {/* Jamb ticks */}
            <line x1={-w / 2} y1={-wallT / 2} x2={-w / 2} y2={wallT / 2} stroke="#000000" strokeWidth={strokeW + 0.5} />
            <line x1={w / 2} y1={-wallT / 2} x2={w / 2} y2={wallT / 2} stroke="#000000" strokeWidth={strokeW + 0.5} />
            {item.subtype === 'sliding_door' ? (
              <>
                <rect x={-w / 2} y={-4} width={w * 0.54} height={4} fill="#ffffff" stroke="#000000" strokeWidth={1.3} />
                <rect x={-w * 0.04} y={0} width={w * 0.54} height={4} fill="#ffffff" stroke="#000000" strokeWidth={1.3} />
              </>
            ) : (
              <>
                {/* Door leaf swung 90° inward (+Y in SVG = +Z inward) */}
                <line x1={-w / 2} y1={0} x2={-w / 2} y2={w * 0.92} stroke="#000000" strokeWidth={strokeW + 0.6} />
                {/* Quarter-circle swing arc */}
                <path
                  d={`M ${-w / 2} ${w * 0.92} A ${w * 0.92} ${w * 0.92} 0 0 0 ${w / 2} 0`}
                  fill="none"
                  stroke="#000000"
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                />
              </>
            )}
          </g>
        ) : item.kind === 'window' ? (
          <g>
            <rect
              x={-w / 2}
              y={-Math.max(d, wallT + 2) / 2}
              width={w}
              height={Math.max(d, wallT + 2)}
              fill="#ffffff"
              stroke="#000000"
              strokeWidth={strokeW}
            />
            {/* Double glazing architectural centerlines */}
            <line x1={-w / 2} y1={-2.5} x2={w / 2} y2={-2.5} stroke="#000000" strokeWidth={1} />
            <line x1={-w / 2} y1={2.5} x2={w / 2} y2={2.5} stroke="#000000" strokeWidth={1} />
          </g>
        ) : item.kind === 'tv' || /\b(tv|television|monitor)\b/.test(hay) ? (
          <g>
            <rect
              x={-w / 2}
              y={-Math.max(d, 7) / 2}
              width={w}
              height={Math.max(d, 7)}
              fill="#ffffff"
              stroke="#000000"
              strokeWidth={strokeW + 0.5}
            />
            <line
              x1={-w * 0.44}
              y1={Math.max(d, 7) / 2 + 3}
              x2={w * 0.44}
              y2={Math.max(d, 7) / 2 + 3}
              stroke="#000000"
              strokeWidth={1}
              strokeDasharray="3 2"
            />
          </g>
        ) : /\b(bed|mattress|daybed)\b/.test(hay) ? (
          <g>
            <rect x={-w / 2} y={-d / 2} width={w} height={d} fill="#ffffff" stroke="#000000" strokeWidth={strokeW} />
            {/* Headboard line */}
            <line x1={-w / 2} y1={-d / 2 + 7} x2={w / 2} y2={-d / 2 + 7} stroke="#000000" strokeWidth={1.6} />
            {/* Two pillows */}
            <rect x={-w * 0.42} y={-d / 2 + 12} width={w * 0.36} height={Math.min(26, d * 0.18)} rx={3} fill="#ffffff" stroke="#000000" strokeWidth={1.1} />
            <rect x={w * 0.06} y={-d / 2 + 12} width={w * 0.36} height={Math.min(26, d * 0.18)} rx={3} fill="#ffffff" stroke="#000000" strokeWidth={1.1} />
            {/* Blanket fold line */}
            <line x1={-w / 2} y1={-d * 0.05} x2={w / 2} y2={-d * 0.05} stroke="#000000" strokeWidth={1} />
          </g>
        ) : /\b(sofa|couch|loveseat|sectional|chair|armchair|recliner|seat)\b/.test(hay) ? (
          <g>
            <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={3} fill="#ffffff" stroke="#000000" strokeWidth={strokeW} />
            {/* Backrest line */}
            <line
              x1={-w / 2 + 6}
              y1={-d / 2 + Math.max(8, d * 0.22)}
              x2={w / 2 - 6}
              y2={-d / 2 + Math.max(8, d * 0.22)}
              stroke="#000000"
              strokeWidth={1.2}
            />
            {/* Armrest lines */}
            <line x1={-w / 2 + Math.min(14, w * 0.12)} y1={-d / 2} x2={-w / 2 + Math.min(14, w * 0.12)} y2={d / 2} stroke="#000000" strokeWidth={1.1} />
            <line x1={w / 2 - Math.min(14, w * 0.12)} y1={-d / 2} x2={w / 2 - Math.min(14, w * 0.12)} y2={d / 2} stroke="#000000" strokeWidth={1.1} />
          </g>
        ) : item.subtype === 'rug' ? (
          <g>
            <rect
              x={-w / 2}
              y={-d / 2}
              width={w}
              height={d}
              fill="#ffffff"
              stroke="#000000"
              strokeWidth={1.2}
              strokeDasharray="6 4"
            />
            <rect
              x={-w / 2 + 7}
              y={-d / 2 + 7}
              width={Math.max(4, w - 14)}
              height={Math.max(4, d - 14)}
              fill="none"
              stroke="#000000"
              strokeWidth={0.75}
            />
          </g>
        ) : item.subtype === 'ceiling_light' ? (
          <g>
            <circle cx={0} cy={0} r={Math.max(8, Math.min(w, d) / 2)} fill="#ffffff" stroke="#000000" strokeWidth={strokeW} />
            <line x1={-Math.min(w, d) * 0.35} y1={-Math.min(w, d) * 0.35} x2={Math.min(w, d) * 0.35} y2={Math.min(w, d) * 0.35} stroke="#000000" strokeWidth={1} />
            <line x1={Math.min(w, d) * 0.35} y1={-Math.min(w, d) * 0.35} x2={-Math.min(w, d) * 0.35} y2={Math.min(w, d) * 0.35} stroke="#000000" strokeWidth={1} />
          </g>
        ) : (
          <rect
            x={-w / 2}
            y={-d / 2}
            width={w}
            height={d}
            fill="#ffffff"
            stroke="#000000"
            strokeWidth={strokeW}
          />
        )}

        {/* Selected dashed highlight halo */}
        {isSel && (
          <rect
            x={-w / 2 - 5}
            y={-d / 2 - 5}
            width={w + 10}
            height={d + 10}
            fill="none"
            stroke="#000000"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}

        {/* Clean upright black label & W×D measurements (white halo keeps CAD lines legible, smart placement avoids overlap) */}
        {(() => {
          const isWallItem = item.kind === 'door' || item.kind === 'window' || item.kind === 'tv';
          const isRug = item.subtype === 'rug';
          // Position rug label near its bottom-right corner so center furniture (coffee table) never collides with it;
          // position wall-item labels slightly inward (+Y in local coords = inward normal) clear of wall thickness
          const localLx = isRug ? w / 2 - 48 : 0;
          const localLy = isRug ? d / 2 - 16 : isWallItem ? Math.max(d / 2, wallT / 2) + 18 : 0;
          const shortName = item.name.length > 20 ? item.name.slice(0, 18) + '…' : item.name;
          const pillW = Math.max(shortName.length * 5.6, dimLabel.length * 5.2) + 10;

          return (
            <g transform={`translate(${localLx.toFixed(1)}, ${localLy.toFixed(1)}) rotate(${(-rotDeg).toFixed(2)})`}>
              <rect
                x={(-pillW / 2).toFixed(1)}
                y="-11"
                width={pillW.toFixed(1)}
                height="22"
                rx="2"
                fill="#ffffff"
                fillOpacity="0.92"
              />
              <text
                x={0}
                y={-2}
                textAnchor="middle"
                fontSize="8.8"
                fontWeight="700"
                fill="#000000"
                fontFamily="Inter, system-ui, sans-serif"
              >
                {shortName}
              </text>
              <text
                x={0}
                y={8.5}
                textAnchor="middle"
                fontSize="8"
                fontWeight="500"
                fill="#000000"
                fontFamily="JetBrains Mono, monospace"
              >
                {dimLabel}
              </text>
            </g>
          );
        })()}
      </g>
    );
  };

  return (
    <div className="w-full h-full relative bg-white text-black select-none overflow-hidden">
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
        className={`w-full h-full block bg-white ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClick={() => onSelectItem(null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Pure white canvas backdrop for clean exports */}
        <rect x={vbX - 500} y={vbY - 500} width={vbW + 1000} height={vbH + 1000} fill="#ffffff" />

        {/* Architectural Wall Thickness Outer Band + Clean Inner Wall Line */}
        {segments.map((seg) => {
          const ax = seg.start.x * PPM;
          const ay = seg.start.y * PPM;
          const bx = seg.end.x * PPM;
          const by = seg.end.y * PPM;
          // Outward normal is opposite of inward normal
          const outX = -seg.normalX;
          const outY = -seg.normalZ;

          const oax = ax + outX * wallT;
          const oay = ay + outY * wallT;
          const obx = bx + outX * wallT;
          const oby = by + outY * wallT;

          // Dimension line offset cleanly outside the wall
          const dimOff = wallT + 30;
          const dax = ax + outX * dimOff;
          const day = ay + outY * dimOff;
          const dbx = bx + outX * dimOff;
          const dby = by + outY * dimOff;

          const extStart = wallT + 6;
          const extEnd = wallT + 38;

          const midX = (dax + dbx) / 2;
          const midY = (day + dby) / 2;
          let textAngle = (Math.atan2(dby - day, dbx - dax) * 180) / Math.PI;
          if (textAngle > 90 || textAngle < -90) textAngle += 180;

          return (
            <g key={`wall-${seg.index}`}>
              {/* Wall outline slab (white interior, crisp black lines) */}
              <polygon
                points={`${ax},${ay} ${bx},${by} ${obx},${oby} ${oax},${oay}`}
                fill="#ffffff"
                stroke="#000000"
                strokeWidth="2.2"
                strokeLinejoin="miter"
              />

              {/* CAD Extension lines */}
              <line
                x1={ax + outX * extStart}
                y1={ay + outY * extStart}
                x2={ax + outX * extEnd}
                y2={ay + outY * extEnd}
                stroke="#000000"
                strokeWidth="0.9"
              />
              <line
                x1={bx + outX * extStart}
                y1={by + outY * extStart}
                x2={bx + outX * extEnd}
                y2={by + outY * extEnd}
                stroke="#000000"
                strokeWidth="0.9"
              />

              {/* CAD Dimension Line */}
              <line x1={dax} y1={day} x2={dbx} y2={dby} stroke="#000000" strokeWidth="1.15" />

              {/* Architectural 45° End Ticks */}
              <circle cx={dax} cy={day} r="2.2" fill="#000000" />
              <circle cx={dbx} cy={dby} r="2.2" fill="#000000" />

              {/* Wall Measurement Text */}
              <g transform={`translate(${midX.toFixed(2)}, ${midY.toFixed(2)}) rotate(${textAngle.toFixed(1)})`}>
                <rect x="-32" y="-9" width="64" height="16" fill="#ffffff" />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#000000"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatLength(seg.length, project.unit)}
                </text>
              </g>
            </g>
          );
        })}

        {/* Clean Crisp Inner Room Perimeter */}
        {project.room.points.length >= 3 && (
          <polygon
            points={roomPolygonPoints}
            fill="#ffffff"
            stroke="#000000"
            strokeWidth="2.4"
            strokeLinejoin="miter"
          />
        )}

        {/* Placed Items (Rugs first so furniture renders cleanly on top, then wall items) */}
        {[...project.items]
          .sort((a, b) => {
            const rank = (it: RoomItem) =>
              it.subtype === 'rug' ? 0 : it.mountType === 'floor' ? 1 : it.mountType === 'wall' ? 2 : 3;
            return rank(a) - rank(b);
          })
          .map(renderItemOutline)}
      </svg>

      {/* Architectural Title Block (Top-Left, crisp black-on-white) */}
      <div className="absolute top-3 left-3 px-3.5 py-2 rounded-xl bg-white border border-black text-black shadow-sm pointer-events-none">
        <div className="text-[10px] font-mono uppercase tracking-widest font-bold">
          TOP-DOWN ARCHITECTURAL BLUEPRINT
        </div>
        <div className="text-xs font-bold mt-0.5">{project.name}</div>
        <div className="text-[11px] font-mono mt-0.5">
          Area: {formatArea(area, project.unit)} · Ceiling H: {formatLength(project.room.wallHeight, project.unit)} ·{' '}
          {project.items.length} items
        </div>
      </div>

      {/* Blueprint Zoom & Export Controls (Bottom-Center) */}
      <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-black text-black shadow-md text-xs">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.45, Number((z / 1.2).toFixed(2))))}
          className="p-1.5 rounded-lg hover:bg-black/10 transition"
          title="Zoom Out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono text-[11px] font-bold px-1">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(4.5, Number((z * 1.2).toFixed(2))))}
          className="p-1.5 rounded-lg hover:bg-black/10 transition"
          title="Zoom In"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          className="p-1.5 rounded-lg hover:bg-black/10 transition"
          title="Reset View"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-black/20 mx-0.5" />
        <button
          type="button"
          onClick={handleExportSvg}
          className="px-2.5 py-1 rounded-lg bg-black text-white hover:bg-black/80 text-[11px] font-semibold flex items-center gap-1.5 transition"
        >
          <Download className="w-3 h-3" /> Export SVG
        </button>
      </div>
    </div>
  );
};
