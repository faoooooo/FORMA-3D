import React, { useState } from 'react';
import {
  Search,
  Sparkles,
  ExternalLink,
  Plus,
  Loader2,
  SlidersHorizontal,
  Palette,
  DollarSign,
  Dices,
  AlertCircle,
  Image as ImageIcon,
} from 'lucide-react';
import type { ColorPalette, DiscoveredProduct, RoomConfig, RoomItem } from '../../../shared/types';
import { polygonBounds } from '../../../shared/geometry';
import { apiAnalyzeProduct, apiSearchProducts, proxyImageUrl } from '../../lib/api';
import { cacheRemoteGlbInBrowser } from '../../lib/modelStore';

interface ProductFinderPanelProps {
  room: RoomConfig;
  activePalette?: ColorPalette;
  roomStyle?: string;
  onAddItem: (item: RoomItem) => void;
}

const RANDOM_PRODUCTS = [
  'boucle swivel accent chair',
  'mid-century walnut coffee table',
  '3-seater linen sofa',
  'arched brass floor lamp',
  'fluted oak sideboard credenza',
  'ribbed ceramic table lamp',
  'curved wood dining chair',
  'travertine pedestal side table',
  'tufted cognac leather armchair',
  'low-profile walnut platform bed',
];

const RANDOM_STYLES = [
  'Japandi minimal',
  'Mid-century modern',
  'Scandinavian warm',
  'Moody industrial loft',
  'Organic modern',
  'Parisian contemporary',
  'Art Deco luxury',
  'Coastal natural',
];

export const ProductFinderPanel: React.FC<ProductFinderPanelProps> = ({
  room,
  activePalette,
  roomStyle,
  onAddItem,
}) => {
  const [productType, setProductType] = useState('');
  const [style, setStyle] = useState(activePalette?.style || roomStyle || '');
  const [matchPalette, setMatchPalette] = useState(true);
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [material, setMaterial] = useState('');
  const [retailer, setRetailer] = useState('');
  const [sizeNote, setSizeNote] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [results, setResults] = useState<DiscoveredProduct[]>([]);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [statusBanner, setStatusBanner] = useState<{ type: 'info' | 'warn'; text: string } | null>(
    null
  );

  const rollProduct = () => {
    const others = RANDOM_PRODUCTS.filter((x) => x !== productType);
    setProductType(others[Math.floor(Math.random() * others.length)]);
  };

  const rollStyle = () => {
    const others = RANDOM_STYLES.filter((x) => x !== style);
    setStyle(others[Math.floor(Math.random() * others.length)]);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = productType.trim() || 'accent chair';
    if (!productType.trim()) setProductType(query);

    setLoading(true);
    setStatusBanner(null);
    setBrokenImages({});
    try {
      const bounds = polygonBounds(room.points);
      const paletteColors =
        matchPalette && activePalette
          ? activePalette.colors.map((c) => ({ hex: c.hex, name: c.name, role: c.role }))
          : matchPalette
            ? [
                { hex: room.wallColor, name: 'Room Wall', role: 'Primary Wall' },
                { hex: room.floorColor, name: 'Room Floor', role: 'Floor' },
              ]
            : undefined;

      const res = await apiSearchProducts({
        productType: query,
        style: style.trim() || undefined,
        paletteColors,
        budgetMin: budgetMin ? Number(budgetMin) : undefined,
        budgetMax: budgetMax ? Number(budgetMax) : undefined,
        material: material.trim() || undefined,
        retailer: retailer.trim() || undefined,
        sizeNote: sizeNote.trim() || undefined,
        roomDimensions: {
          width: bounds.width,
          depth: bounds.depth,
          height: room.wallHeight,
        },
      });

      setResults(res.products);
      if (res.aiError) {
        setStatusBanner({
          type: 'warn',
          text: `${res.aiError} — showing live scraped product listings directly.`,
        });
      } else if (res.note) {
        setStatusBanner({ type: 'info', text: res.note });
      } else if (res.usedAI && res.modelUsed) {
        setStatusBanner({
          type: 'info',
          text: `Found ${res.products.length} real listings · ranked with ${res.modelUsed}`,
        });
      }
    } catch (err) {
      setStatusBanner({
        type: 'warn',
        text: err instanceof Error ? err.message : 'Product search failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAddDiscovered = async (prod: DiscoveredProduct) => {
    setAddingId(prod.id);
    setStatusBanner(null);
    try {
      // Directly generate a real .GLB mesh from this product's photo & link (no BS procedural fallback!)
      const analyzed = await apiAnalyzeProduct({
        url: prod.url,
        imageUrl: prod.imageUrl,
        manualName: prod.name,
        manualDescription: `${prod.description} Dimensions: ${prod.dimensionsText}. Material: ${prod.material}.`,
      });

      if (!analyzed.modelUrl) {
        setStatusBanner({
          type: 'warn',
          text: analyzed.glbNeedsToken
            ? 'Hugging Face ZeroGPU hit its anonymous IP limit while generating the .GLB. Switch Spaces or add an optional free HF token in Settings.'
            : analyzed.glbError || 'Could not generate a .GLB mesh for this listing.',
        });
        return;
      }

      let finalModelUrl = analyzed.modelUrl;
      if (finalModelUrl.startsWith('/api/model-proxy?')) {
        try {
          finalModelUrl = await cacheRemoteGlbInBrowser(finalModelUrl);
        } catch {
          // keep proxied URL if browser cache fails
        }
      }

      const prodDims = analyzed.dimensions || prod.dimensions;
      const item: RoomItem = {
        id: `shop-${Date.now()}`,
        name: analyzed.name || prod.name,
        kind: 'product',
        subtype: analyzed.category || prod.category,
        position: [0, analyzed.mountType === 'wall' ? 1.3 : 0, 0],
        rotationY: 0,
        dimensions: prodDims,
        originalDimensions: { ...prodDims },
        color: analyzed.primaryColor || prod.primaryColor,
        secondaryColor: analyzed.secondaryColor || prod.secondaryColor,
        mountType: analyzed.mountType || 'floor',
        elevation: analyzed.mountType === 'wall' ? 1.3 : 0,
        modelUrl: finalModelUrl,
        productMeta: {
          ...analyzed.productMeta,
          url: prod.url,
          brand: prod.brand || analyzed.productMeta.brand,
          retailer: prod.retailer || analyzed.productMeta.retailer,
          price: prod.price || analyzed.productMeta.price,
          imageUrl: prod.imageUrl || analyzed.productMeta.imageUrl,
          images: Array.from(
            new Set([prod.imageUrl, ...(analyzed.productMeta.images || [])].filter(Boolean) as string[])
          ),
        },
      };
      onAddItem(item);
    } catch (err) {
      setStatusBanner({
        type: 'warn',
        text: err instanceof Error ? err.message : 'Failed to generate .GLB mesh.',
      });
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      <form onSubmit={handleSearch} className="flex flex-col gap-3">
        {/* Product Type Input + Dice */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            What product are you looking for?
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={productType}
              onChange={(e) => setProductType(e.target.value)}
              placeholder="e.g. swivel boucle chair, walnut desk..."
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={rollProduct}
              title="Roll a random furniture item"
              className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-indigo-500/15 hover:border-indigo-500/40 hover:text-indigo-400 text-slate-500 transition shrink-0"
            >
              <Dices className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Palette Matching Toggle */}
        <div className="p-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-indigo-400" />
              Match Room Palette
            </div>
            <div className="flex items-center gap-1 mt-1">
              {(activePalette?.colors || [
                { hex: room.wallColor },
                { hex: room.floorColor },
              ]).map((c, i) => (
                <span
                  key={i}
                  className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/20"
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <span className="text-[10px] text-slate-400 ml-1 truncate">
                {activePalette ? activePalette.name : 'Current Room Colors'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMatchPalette((m) => !m)}
            className={`w-9 h-5 rounded-full transition relative shrink-0 ${
              matchPalette ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                matchPalette ? 'left-4' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        {/* Budget Row (Pure User Input) */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1">
            <DollarSign className="w-3 h-3" /> Budget Range (USD)
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={0}
              value={budgetMin}
              onChange={(e) => setBudgetMin(e.target.value)}
              placeholder="Min $"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <input
              type="number"
              min={0}
              value={budgetMax}
              onChange={(e) => setBudgetMax(e.target.value)}
              placeholder="Max $"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Toggle More Free-Text Filters */}
        <button
          type="button"
          onClick={() => setShowMoreFilters((s) => !s)}
          className="text-xs font-medium text-indigo-500 dark:text-indigo-400 flex items-center gap-1.5 hover:underline w-fit"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {showMoreFilters ? 'Hide extra filters' : 'Filters (Style, Material, Store, Size)'}
        </button>

        {showMoreFilters && (
          <div className="flex flex-col gap-2 p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Style / Aesthetic</label>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  placeholder="e.g. Japandi, mid-century, industrial..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171a23] text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={rollStyle}
                  title="Roll random style"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 hover:text-indigo-400"
                >
                  <Dices className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Material</label>
              <input
                type="text"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                placeholder="e.g. solid walnut, bouclé, travertine..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171a23] text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Store / Brand</label>
                <input
                  type="text"
                  value={retailer}
                  onChange={(e) => setRetailer(e.target.value)}
                  placeholder="e.g. IKEA, West Elm..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171a23] text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Size / Fit Note</label>
                <input
                  type="text"
                  value={sizeNote}
                  onChange={(e) => setSizeNote(e.target.value)}
                  placeholder="e.g. compact, <72in"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171a23] text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 flex items-center justify-center gap-1.5 transition"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching Live Listings...
            </>
          ) : (
            <>
              <Search className="w-3.5 h-3.5" /> Find Real Products
            </>
          )}
        </button>
      </form>

      {statusBanner && (
        <div
          className={`p-2.5 rounded-xl text-[11px] flex items-start gap-1.5 border ${
            statusBanner.type === 'warn'
              ? 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-300'
              : 'bg-indigo-500/10 border-indigo-500/25 text-indigo-600 dark:text-indigo-200'
          }`}
        >
          {statusBanner.type === 'warn' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Results List with Real Product Preview Images */}
      {results.length > 0 && (
        <div className="flex flex-col gap-3 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Real Listings ({results.length})
          </div>
          {results.map((prod) => {
            const proxied = proxyImageUrl(prod.imageUrl);
            const showImg = Boolean(proxied && !brokenImages[prod.id]);

            return (
              <div
                key={prod.id}
                className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141721] overflow-hidden flex flex-col hover:border-indigo-500/45 transition"
              >
                {/* Product Preview Image */}
                <div className="relative h-32 bg-slate-100 dark:bg-[#0d1018] flex items-center justify-center overflow-hidden">
                  {showImg ? (
                    <img
                      src={proxied}
                      alt={prod.name}
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [prod.id]: true }))
                      }
                      className="w-full h-full object-contain bg-white/95 p-2"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-slate-400 text-[10px]">
                      <ImageIcon className="w-6 h-6 opacity-40" />
                      <span>Preview unavailable</span>
                    </div>
                  )}
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[10px] font-medium text-white">
                    {prod.retailer}
                  </span>
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-indigo-600 text-[11px] font-bold text-white shadow">
                    {prod.price}
                  </span>
                </div>

                {/* Details */}
                <div className="p-3 flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/20 shrink-0 mt-0.5"
                      style={{ backgroundColor: prod.primaryColor }}
                      title={prod.primaryColor}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white leading-snug line-clamp-2">
                        {prod.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {prod.dimensionsText}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] text-emerald-600 dark:text-emerald-300/90 bg-emerald-500/10 px-2 py-1 rounded-lg flex items-center gap-1">
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span className="line-clamp-2">{prod.paletteMatchReason}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <a
                      href={prod.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-medium text-slate-500 hover:text-indigo-400 inline-flex items-center gap-1"
                    >
                      View Product <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      disabled={addingId === prod.id}
                      onClick={() => handleAddDiscovered(prod)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-[11px] font-semibold flex items-center gap-1 transition"
                    >
                      {addingId === prod.id ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" /> Generating .GLB...
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" /> Generate .GLB & Add
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
