import React, { useState } from 'react';
import {
  Sparkles,
  Lock,
  Unlock,
  Loader2,
  Paintbrush,
  Search,
  Bookmark,
  Trash2,
  Dices,
  AlertCircle,
} from 'lucide-react';
import type { ColorPalette, ColorSwatch, RoomConfig } from '../../../shared/types';
import { apiGeneratePalette } from '../../lib/api';

interface PalettePanelProps {
  room: RoomConfig;
  palettes: ColorPalette[];
  activePaletteId?: string;
  hasSelectedItem: boolean;
  onSavePalette: (palette: ColorPalette) => void;
  onSelectPalette: (id: string) => void;
  onDeletePalette: (id: string) => void;
  onApplyToWall: (hex: string) => void;
  onApplyToFloor: (hex: string) => void;
  onApplyToCeiling: (hex: string) => void;
  onApplyToSelected: (hex: string) => void;
  onFindProductsWithPalette: () => void;
}

const RANDOM_VIBES = [
  'Warm Japandi limestone, raw oak & muted terracotta',
  'Moody brutalist loft with smoked walnut & charcoal iron',
  'Sunlit Parisian apartment in cream, plaster & brushed brass',
  'Organic coastal retreat with bleached linen & stormy slate',
  'Mid-century walnut, avocado olive & burnt sienna',
  'Desert modern travertine, warm clay & sage eucalyptus',
  'Nordic airy birch, oat bouclé & deep fjord blue',
  'Art Deco jewel emerald velvet, champagne gold & onyx',
  'Cozy autumn library with cognac leather & moss green',
  'Minimal gallery monochrome with warm putty & matte black',
  'Mediterranean courtyard stucco, cobalt & weathered cedar',
  'Soft Tokyo coffee shop with cedarwood, cream & espresso',
];

export const PalettePanel: React.FC<PalettePanelProps> = ({
  room,
  palettes,
  activePaletteId,
  hasSelectedItem,
  onSavePalette,
  onSelectPalette,
  onDeletePalette,
  onApplyToWall,
  onApplyToFloor,
  onApplyToCeiling,
  onApplyToSelected,
  onFindProductsWithPalette,
}) => {
  const activeSaved = palettes.find((p) => p.id === activePaletteId) || palettes[0];

  const [count, setCount] = useState<3 | 4 | 5>(
    (activeSaved?.colors.length === 3 || activeSaved?.colors.length === 5
      ? activeSaved.colors.length
      : 4) as 3 | 4 | 5
  );
  const [vibeInput, setVibeInput] = useState(activeSaved?.style || '');
  const [swatches, setSwatches] = useState<ColorSwatch[]>(
    activeSaved?.colors || [
      { hex: room.wallColor, name: 'Current Wall', role: 'Primary Wall', locked: true },
      { hex: room.floorColor, name: 'Current Floor', role: 'Floor / Ground', locked: false },
      { hex: '#8b6f56', name: 'Warm Saddle', role: 'Furniture', locked: false },
      { hex: '#3d5a52', name: 'Botanical Pine', role: 'Accent', locked: false },
    ]
  );
  const [paletteTitle, setPaletteTitle] = useState(activeSaved?.name || 'Studio Palette');
  const [paletteDesc, setPaletteDesc] = useState(
    activeSaved?.description || 'Lock any swatches you love and let AI complete the rest.'
  );
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const rollRandomVibe = () => {
    const others = RANDOM_VIBES.filter((v) => v !== vibeInput);
    const pick = others[Math.floor(Math.random() * others.length)];
    setVibeInput(pick);
  };

  const handleCountChange = (nextCount: 3 | 4 | 5) => {
    setCount(nextCount);
    setSwatches((prev) => {
      if (prev.length === nextCount) return prev;
      if (prev.length > nextCount) return prev.slice(0, nextCount);
      const extras: ColorSwatch[] = [
        { hex: '#b56e52', name: 'Terracotta Clay', role: 'Accent', locked: false },
        { hex: '#2e333a', name: 'Charcoal Iron', role: 'Secondary / Trim', locked: false },
      ];
      const next = [...prev];
      while (next.length < nextCount) {
        next.push(extras[next.length % extras.length]);
      }
      return next;
    });
  };

  const toggleLock = (idx: number) => {
    setSwatches((prev) => prev.map((s, i) => (i === idx ? { ...s, locked: !s.locked } : s)));
  };

  const updateColor = (idx: number, hex: string) => {
    setSwatches((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, hex, locked: true } : s))
    );
  };

  const handleGenerate = async (ignoreLocks = false) => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const lockedColors = ignoreLocks
        ? []
        : swatches
            .map((s, index) => ({ ...s, index }))
            .filter((s) => s.locked)
            .map((s) => ({ index: s.index, hex: s.hex, name: s.name, role: s.role }));

      const res = await apiGeneratePalette({
        count,
        lockedColors,
        style: vibeInput.trim() || undefined,
        prompt: vibeInput.trim() || undefined,
        roomContext: {
          wallColor: room.wallColor,
          floorColor: room.floorColor,
          ceilingColor: room.ceilingColor,
        },
      });

      setSwatches(res.palette.colors);
      setPaletteTitle(res.palette.name);
      setPaletteDesc(res.palette.description);
      onSavePalette(res.palette);

      if (res.usedAI && res.modelUsed) {
        setStatusMsg({ type: 'ok', text: `Generated with ${res.modelUsed}` });
      } else if (res.aiError) {
        setStatusMsg({ type: 'err', text: `${res.aiError} (used color-theory fallback)` });
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Palette generation failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  const lockedCount = swatches.filter((s) => s.locked).length;

  return (
    <div className="flex flex-col gap-4">
      {/* Palette Size (3-5 colors) */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Palette Size
          </span>
          <span className="text-[11px] text-slate-400">
            {lockedCount > 0 ? `${lockedCount} pinned` : 'All unlocked'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {([3, 4, 5] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => handleCountChange(n)}
              className={`py-1.5 rounded-lg text-xs font-semibold border transition ${
                count === n
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                  : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              {n} Colors
            </button>
          ))}
        </div>
      </div>

      {/* Free-Text Mood / Vibe Input + Random Dice Button */}
      <div className="flex flex-col gap-1.5">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Mood / Vibe (Type anything or roll dice)
        </label>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={vibeInput}
            onChange={(e) => setVibeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleGenerate(false);
              }
            }}
            placeholder="e.g. cozy walnut, sage green, brutalist..."
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={rollRandomVibe}
            title="Roll a random interior vibe"
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-indigo-500/15 hover:border-indigo-500/40 hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition shrink-0"
          >
            <Dices className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Generate CTA buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={() => handleGenerate(false)}
          className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 flex items-center justify-center gap-1.5 transition"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {lockedCount > 0 ? 'Complete Palette' : 'AI Generate'}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => handleGenerate(true)}
          className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 transition"
        >
          Fresh Random
        </button>
      </div>

      {statusMsg && (
        <div
          className={`px-3 py-2 rounded-xl text-[11px] flex items-start gap-1.5 border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-300'
          }`}
        >
          {statusMsg.type === 'err' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Active Swatch Editor */}
      <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {paletteTitle}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2">
              {paletteDesc}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onSavePalette({
                id: `pal-${Date.now()}`,
                name: paletteTitle,
                style: vibeInput || 'Custom Palette',
                description: paletteDesc,
                colors: swatches,
              })
            }
            title="Save current palette"
            className="p-1.5 rounded-lg hover:bg-indigo-500/15 text-indigo-400 shrink-0"
          >
            <Bookmark className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Swatch Rows */}
        <div className="flex flex-col gap-2">
          {swatches.map((sw, idx) => (
            <div
              key={idx}
              className="p-2 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#12151d] flex flex-col gap-2"
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  value={sw.hex}
                  onChange={(e) => updateColor(idx, e.target.value)}
                  className="w-8 h-8 rounded-lg border border-black/15 dark:border-white/15 shrink-0"
                  title="Pick custom color (auto-locks)"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {sw.name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                    <span className="font-mono uppercase">{sw.hex}</span>
                    <span>·</span>
                    <span className="truncate">{sw.role}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleLock(idx)}
                  title={sw.locked ? 'Unlock swatch so AI can replace it' : 'Lock swatch so AI builds around it'}
                  className={`p-1.5 rounded-lg border transition ${
                    sw.locked
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                      : 'border-transparent text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  {sw.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
              </div>

              {/* 1-click Apply to Room */}
              <div className="flex items-center gap-1 text-[10px]">
                <Paintbrush className="w-3 h-3 text-slate-400 mr-0.5 shrink-0" />
                <button
                  type="button"
                  onClick={() => onApplyToWall(sw.hex)}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 hover:bg-indigo-500/20 hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition"
                >
                  Wall
                </button>
                <button
                  type="button"
                  onClick={() => onApplyToFloor(sw.hex)}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 hover:bg-indigo-500/20 hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition"
                >
                  Floor
                </button>
                <button
                  type="button"
                  onClick={() => onApplyToCeiling(sw.hex)}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 hover:bg-indigo-500/20 hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition"
                >
                  Ceiling
                </button>
                {hasSelectedItem && (
                  <button
                    type="button"
                    onClick={() => onApplyToSelected(sw.hex)}
                    className="px-1.5 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-500 dark:text-indigo-300 font-medium transition"
                  >
                    Item
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Jump to Product Search with this palette */}
        <button
          type="button"
          onClick={() => {
            if (!activeSaved) {
              onSavePalette({
                id: `pal-${Date.now()}`,
                name: paletteTitle,
                style: vibeInput || 'Custom Palette',
                description: paletteDesc,
                colors: swatches,
              });
            }
            onFindProductsWithPalette();
          }}
          className="w-full py-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition mt-1"
        >
          <Search className="w-3.5 h-3.5" /> Shop Products Matching Palette →
        </button>
      </div>

      {/* Saved Palettes List */}
      {palettes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Saved Palettes ({palettes.length})
          </div>
          {palettes.map((pal) => {
            const isActive = pal.id === activePaletteId;
            return (
              <div
                key={pal.id}
                onClick={() => {
                  onSelectPalette(pal.id);
                  setSwatches(pal.colors);
                  setCount(Math.min(5, Math.max(3, pal.colors.length)) as 3 | 4 | 5);
                  setPaletteTitle(pal.name);
                  setPaletteDesc(pal.description);
                  setVibeInput(pal.style);
                }}
                className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                  isActive
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {pal.name}
                  </div>
                  <div className="flex items-center gap-1 mt-1">
                    {pal.colors.map((c, i) => (
                      <span
                        key={i}
                        className="w-4 h-4 rounded border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePalette(pal.id);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
