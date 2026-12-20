import React, { useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import {
  X,
  Link2,
  Sparkles,
  Upload,
  Loader2,
  Check,
  ExternalLink,
  AlertCircle,
  Box,
  Eye,
  Crop,
  Zap,
} from 'lucide-react';
import type { ColorPalette, RoomItem } from '../../../shared/types';
import { inchesToMeters, metersToInches } from '../../../shared/geometry';
import {
  apiAnalyzeProduct,
  apiGenerateGlb,
  apiUploadGlb,
  proxyImageUrl,
  type AnalyzeProductResponse,
} from '../../lib/api';
import { loadMeshKeys, saveMeshKeys, type MeshSpeedMode } from '../../lib/storage';
import { cacheRemoteGlbInBrowser, saveGlbToBrowser } from '../../lib/modelStore';
import { GRADIO_3D_SPACES } from '../SettingsModal';
import { GlbModel3D } from '../three/GlbModel3D';
import { GlbEditorModal } from './GlbEditorModal';

interface ProductLinkModalProps {
  unit: 'imperial' | 'metric';
  activePalette?: ColorPalette;
  onClose: () => void;
  onAddItem: (item: RoomItem) => void;
  onOpenSettings?: () => void;
}

const SPEED_MODES: Array<{ id: MeshSpeedMode; label: string; hint: string }> = [
  { id: 'turbo', label: 'Turbo (~35s)', hint: '10 steps · 192 octree · textured' },
  { id: 'fast_shape', label: 'Shape Fast (~15s)', hint: 'Fastest! Paint with Paint Bucket' },
  { id: 'balanced', label: 'Balanced', hint: '16 steps · 256 octree · textured' },
  { id: 'hd', label: 'Ultra HD', hint: '26 steps · 320 octree · max detail' },
];

export const ProductLinkModal: React.FC<ProductLinkModalProps> = ({
  unit,
  activePalette,
  onClose,
  onAddItem,
  onOpenSettings,
}) => {
  const savedMesh = loadMeshKeys();
  const [url, setUrl] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualDescription, setManualDescription] = useState('');
  const [selectedSpace, setSelectedSpace] = useState(savedMesh.preferredSpace);
  const [speedMode, setSpeedMode] = useState<MeshSpeedMode>(savedMesh.speedMode);
  const [uploadedImg, setUploadedImg] = useState<{
    preview: string;
    base64: string;
    mime: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [generatingGlb, setGeneratingGlb] = useState(false);
  const [error, setError] = useState('');
  const [glbStatus, setGlbStatus] = useState<{ text: string; needsToken?: boolean } | null>(null);
  const [result, setResult] = useState<AnalyzeProductResponse | null>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showMeshEditor, setShowMeshEditor] = useState(false);

  const [editName, setEditName] = useState('');
  const [editDims, setEditDims] = useState({ width: 1, depth: 0.8, height: 0.8 });
  const [modelUrl, setModelUrl] = useState<string | undefined>();
  const [skipAutoTrim, setSkipAutoTrim] = useState(false);
  const [meshEngine, setMeshEngine] = useState<AnalyzeProductResponse['meshEngine']>();
  const [durationMs, setDurationMs] = useState<number | undefined>();

  const fileRef = useRef<HTMLInputElement>(null);
  const glbFileRef = useRef<HTMLInputElement>(null);

  const handleSpaceSelect = (spaceId: string) => {
    setSelectedSpace(spaceId);
    const cur = loadMeshKeys();
    saveMeshKeys({ ...cur, preferredSpace: spaceId });
  };

  const handleSpeedSelect = (mode: MeshSpeedMode) => {
    setSpeedMode(mode);
    const cur = loadMeshKeys();
    saveMeshKeys({ ...cur, speedMode: mode });
  };

  const handleImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const parts = dataUrl.split(',');
      if (parts.length === 2) {
        setUploadedImg({
          preview: dataUrl,
          base64: parts[1],
          mime: file.type || 'image/jpeg',
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const persistModelUrlIfNeeded = async (rawUrl?: string): Promise<string | undefined> => {
    if (!rawUrl) return undefined;
    if (rawUrl.startsWith('/api/model-proxy?')) {
      try {
        return await cacheRemoteGlbInBrowser(rawUrl);
      } catch {
        return rawUrl;
      }
    }
    return rawUrl;
  };

  const handleGlbUpload = async (file: File) => {
    setGeneratingGlb(true);
    setGlbStatus(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const base64 = btoa(binary);

      let finalUrl: string | undefined;
      try {
        const up = await apiUploadGlb(base64);
        if (up.ok && up.modelUrl && !up.useBrowserStorage) {
          finalUrl = up.modelUrl;
        }
      } catch {
        // Fall back to browser IndexedDB on Vercel or offline
      }

      if (!finalUrl) {
        const id = `upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        finalUrl = await saveGlbToBrowser(id, arrayBuf);
      }

      setModelUrl(finalUrl);
      setMeshEngine('custom_gradio');
      if (!result) {
        const cleanName = file.name.replace(/\.(glb|gltf)$/i, '');
        setResult({
          name: cleanName,
          category: 'furniture',
          dimensions: editDims,
          primaryColor: '#d4cec5',
          secondaryColor: '#5c4b3c',
          material: 'Mixed',
          mountType: 'floor',
          modelUrl: finalUrl,
          meshEngine: 'custom_gradio',
          productMeta: {
            url: url.trim(),
            dimensionsSource: 'estimated',
            images: [],
          },
          usedAI: true,
          imagesAnalyzed: 0,
        });
        setEditName(cleanName);
      }
    } catch {
      setGlbStatus({ text: 'Could not load .GLB file.' });
    } finally {
      setGeneratingGlb(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() && !manualName.trim() && !uploadedImg) {
      setError('Paste a product link or upload a product photo to generate a .GLB mesh.');
      return;
    }
    setError('');
    setGlbStatus(null);
    setLoading(true);
    setActivePhotoIdx(0);
    try {
      const res = await apiAnalyzeProduct({
        url: url.trim() || undefined,
        manualName: manualName.trim() || undefined,
        manualDescription: manualDescription.trim() || undefined,
        manualImageBase64: uploadedImg?.base64,
        manualImageMime: uploadedImg?.mime,
        preferredSpace: selectedSpace,
        speedMode,
      });
      const persistedUrl = await persistModelUrlIfNeeded(res.modelUrl);
      setResult(res);
      setEditName(res.name);
      setEditDims(res.dimensions);
      setModelUrl(persistedUrl);
      setSkipAutoTrim(false);
      setMeshEngine(res.meshEngine);
      setDurationMs(res.meshDurationMs);
      if (res.glbError) {
        setGlbStatus({ text: res.glbError, needsToken: res.glbNeedsToken });
      } else if (res.glbColorWarning) {
        setGlbStatus({ text: res.glbColorWarning });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate .GLB mesh.');
    } finally {
      setLoading(false);
    }
  };

  const handleRetryGlb = async () => {
    if (!result) return;
    setGeneratingGlb(true);
    setGlbStatus(null);
    try {
      const rawScrapedUrls = result.productMeta.images || [];
      let payload: {
        imageUrl?: string;
        imageBase64?: string;
        imageMime?: string;
        preferredSpace?: string;
        speedMode?: MeshSpeedMode;
      } = { preferredSpace: selectedSpace, speedMode };

      if (uploadedImg && activePhotoIdx === 0) {
        payload = { ...payload, imageBase64: uploadedImg.base64, imageMime: uploadedImg.mime };
      } else {
        const idx = uploadedImg ? activePhotoIdx - 1 : activePhotoIdx;
        const rawUrl = rawScrapedUrls[idx] || rawScrapedUrls[0];
        if (rawUrl) {
          payload = { ...payload, imageUrl: rawUrl };
        } else if (uploadedImg) {
          payload = { ...payload, imageBase64: uploadedImg.base64, imageMime: uploadedImg.mime };
        }
      }

      const res = await apiGenerateGlb(payload);
      if (res.ok && res.modelUrl) {
        const persistedUrl = await persistModelUrlIfNeeded(res.modelUrl);
        setModelUrl(persistedUrl);
        setSkipAutoTrim(false);
        setMeshEngine(res.engine);
        setDurationMs(res.durationMs);
        if (res.colorWarning) {
          setGlbStatus({ text: res.colorWarning });
        }
      } else {
        setGlbStatus({
          text: res.error || `Could not generate .GLB on ${selectedSpace}.`,
          needsToken: res.needsToken,
        });
      }
    } catch (err) {
      setGlbStatus({
        text: err instanceof Error ? err.message : '3D mesh generation failed.',
      });
    } finally {
      setGeneratingGlb(false);
    }
  };

  const handlePlaceInRoom = () => {
    if (!result || !modelUrl) return;
    const item: RoomItem = {
      id: `prod-${Date.now()}`,
      name: editName.trim() || result.name,
      kind: 'product',
      subtype: result.category || 'furniture',
      position: [0, result.mountType === 'wall' ? 1.3 : 0, 0],
      rotationY: 0,
      dimensions: editDims,
      originalDimensions: { ...result.dimensions },
      color: result.primaryColor,
      secondaryColor: result.secondaryColor,
      mountType: result.mountType,
      elevation: result.mountType === 'wall' ? 1.3 : 0,
      modelUrl,
      skipAutoTrim,
      productMeta: {
        ...result.productMeta,
        meshEngine,
        imageUrl: result.productMeta.imageUrl || uploadedImg?.preview,
      },
    };
    onAddItem(item);
    onClose();
  };

  const formatDimInput = (m: number) =>
    unit === 'imperial' ? metersToInches(m) : Math.round(m * 100);

  const parseDimInput = (val: number) =>
    unit === 'imperial' ? inchesToMeters(val) : Math.max(0.05, val / 100);

  const scrapedPhotos = (result?.productMeta.images || [])
    .map((u) => proxyImageUrl(u))
    .filter(Boolean) as string[];
  const displayPhotos = uploadedImg ? [uploadedImg.preview, ...scrapedPhotos] : scrapedPhotos;

  const engineDisplayName =
    meshEngine === 'hunyuan3d-3.1'
      ? 'Hunyuan3D 3.1'
      : meshEngine === 'hunyuan3d-2.1'
        ? 'Hunyuan3D 2.1'
        : meshEngine === 'hunyuan3d-2'
          ? 'Hunyuan3D 2'
          : meshEngine === 'sam3d'
            ? 'Meta SAM-3D'
            : meshEngine === 'step1x-3d'
              ? 'Step1X-3D'
              : meshEngine === 'triposg'
                ? 'TripoSG'
                : meshEngine === 'trellis2'
                  ? 'TRELLIS.2'
                  : '3D .GLB';

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-2 sm:p-4">
        <div className="w-full max-w-5xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11131a] shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Link2 className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                  Product Link → Direct .GLB 3D Mesh
                </h2>
                <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                  Generates a real .GLB mesh directly via Hunyuan3D / SAM-3D / Step1X-3D / TRELLIS.2 / TripoSG
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            {/* Left: Form */}
            <form onSubmit={handleAnalyze} className="lg:col-span-5 flex flex-col gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Any Product URL
                </label>
                <div className="relative">
                  <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://amazon.com/dp/... or any store"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* 3D Mesh Engine Picker */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  3D Mesh Model (Public Gradio Space)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mb-1.5">
                  {GRADIO_3D_SPACES.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => handleSpaceSelect(sp.id)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition truncate ${
                        selectedSpace === sp.id
                          ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:border-indigo-400/50'
                      }`}
                      title={sp.id}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={selectedSpace}
                  onChange={(e) => handleSpaceSelect(e.target.value)}
                  placeholder="Or type any Hugging Face Space ID..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-[11px] font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Speed / Quality Preset */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-400" /> Generation Speed
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {SPEED_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSpeedSelect(m.id)}
                      className={`p-2 rounded-xl border text-left transition ${
                        speedMode === m.id
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 hover:border-indigo-400/40'
                      }`}
                    >
                      <div className="text-[11px] font-semibold leading-tight">{m.label}</div>
                      <div className="text-[9.5px] opacity-75 mt-0.5 leading-tight">{m.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Optional: Product name override"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <input
                  type="text"
                  value={manualDescription}
                  onChange={(e) => setManualDescription(e.target.value)}
                  placeholder='Optional: Dimensions helper (e.g. 32" W x 30" D x 34" H)'
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Photo / Direct GLB Upload */}
              <div className="grid grid-cols-2 gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageFile(f);
                  }}
                />
                <input
                  ref={glbFileRef}
                  type="file"
                  accept=".glb,.gltf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleGlbUpload(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="py-2 px-2.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 hover:border-indigo-400 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition"
                >
                  <Upload className="w-3.5 h-3.5 text-indigo-400" />
                  {uploadedImg ? 'Photo Attached ✓' : 'Upload Photo'}
                </button>
                <button
                  type="button"
                  onClick={() => glbFileRef.current?.click()}
                  className="py-2 px-2.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 hover:border-emerald-400 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition"
                >
                  <Box className="w-3.5 h-3.5 text-emerald-400" />
                  Upload .GLB
                </button>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 transition mt-auto"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating .GLB on {selectedSpace.split('/').pop()}...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    {modelUrl ? 'Regenerate .GLB Mesh' : 'Generate .GLB 3D Mesh'}
                  </>
                )}
              </button>
            </form>

            {/* Right: Source Photo(s) + Real .GLB Mesh Preview */}
            <div className="lg:col-span-7 flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                {/* Scraped Product Photo(s) */}
                {result && displayPhotos.length > 0 && (
                  <div className="sm:col-span-5 flex flex-col gap-2">
                    <div className="h-[224px] rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-white flex items-center justify-center p-2 relative">
                      <img
                        src={displayPhotos[activePhotoIdx] || displayPhotos[0]}
                        alt={result.name}
                        className="max-w-full max-h-full object-contain"
                      />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-medium text-white flex items-center gap-1">
                        <Eye className="w-3 h-3" /> Source Photo
                      </span>
                    </div>
                    {displayPhotos.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                        {displayPhotos.slice(0, 5).map((src, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setActivePhotoIdx(i)}
                            className={`w-11 h-11 rounded-lg overflow-hidden border bg-white shrink-0 p-0.5 ${
                              activePhotoIdx === i
                                ? 'border-indigo-500 ring-2 ring-indigo-500/40'
                                : 'border-slate-200 dark:border-white/15 opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img src={src} alt="" className="w-full h-full object-contain" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Real .GLB Mesh Preview ONLY (zero BS procedural models!) */}
                <div
                  className={`${
                    result && displayPhotos.length > 0 ? 'sm:col-span-7' : 'sm:col-span-12'
                  } relative h-[276px] rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:from-[#161925] dark:to-[#0c0e15]`}
                >
                  {loading || generatingGlb ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 gap-2.5">
                      <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
                      <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                        Reconstructing real .GLB mesh...
                      </div>
                      <p className="text-xs text-slate-500 max-w-[260px]">
                        Running <strong>{selectedSpace}</strong> in{' '}
                        <strong>{SPEED_MODES.find((m) => m.id === speedMode)?.label}</strong> mode.
                      </p>
                    </div>
                  ) : modelUrl ? (
                    <Canvas shadows camera={{ position: [2.0, 1.4, 2.25], fov: 40 }}>
                      <ambientLight intensity={0.88} />
                      <hemisphereLight args={['#ffffff', '#44403c', 0.65]} />
                      <directionalLight position={[4, 6, 4]} intensity={1.3} castShadow />
                      <directionalLight position={[-4, 3, -3]} intensity={0.5} />
                      <GlbModel3D url={modelUrl} targetDimensions={editDims} />
                      <ContactShadows position={[0, 0.001, 0]} opacity={0.4} scale={6} blur={2} />
                      <OrbitControls
                        autoRotate
                        autoRotateSpeed={1.3}
                        target={[0, editDims.height * 0.45, 0]}
                      />
                    </Canvas>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                      <div className="w-14 h-14 rounded-2xl bg-slate-200/70 dark:bg-white/5 flex items-center justify-center mb-3">
                        <Box className="w-7 h-7 text-slate-400 dark:text-slate-500" />
                      </div>
                      <div className="text-sm font-medium text-slate-600 dark:text-slate-300">
                        {result ? 'No .GLB Mesh Generated Yet' : 'Real .GLB 3D Mesh Preview'}
                      </div>
                      <p className="text-xs text-slate-500 mt-1 max-w-[260px]">
                        {result
                          ? 'Pick another photo angle, switch to Shape Fast / another Space, or upload a .GLB file.'
                          : 'Paste any product URL or upload a photo — generates a true textured .GLB mesh directly.'}
                      </p>
                    </div>
                  )}

                  {modelUrl && (
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-600/90 text-white shadow">
                        {engineDisplayName} .GLB{durationMs ? ` · ${(durationMs / 1000).toFixed(0)}s` : ''}
                      </span>
                    </div>
                  )}

                  {modelUrl && (
                    <button
                      type="button"
                      onClick={() => setShowMeshEditor(true)}
                      className="absolute bottom-2.5 right-2.5 px-3 py-1.5 rounded-xl bg-black/75 hover:bg-indigo-600 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg transition"
                    >
                      <Crop className="w-3.5 h-3.5" /> Crop / Erase / Paint .GLB
                    </button>
                  )}
                </div>
              </div>

              {glbStatus && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-200 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {glbStatus.needsToken
                        ? `Hugging Face ZeroGPU hit its anonymous IP limit on ${selectedSpace}. Retry, switch Spaces, or optionally sign in with a free HF token in Settings.`
                        : glbStatus.text}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {displayPhotos.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryGlb}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold"
                      >
                        Retry
                      </button>
                    )}
                    {glbStatus.needsToken && onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold"
                      >
                        Settings
                      </button>
                    )}
                  </div>
                </div>
              )}

              {result && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="flex-1 bg-transparent font-semibold text-sm text-slate-900 dark:text-white focus:outline-none border-b border-transparent focus:border-indigo-500 pb-0.5"
                    />
                    {result.productMeta.price && (
                      <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                        {result.productMeta.price}
                      </span>
                    )}
                  </div>

                  {/* Active Real-World Dimensions (automatically shrink when cropped!) */}
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Dimensions ({unit === 'imperial' ? 'inches' : 'cm'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditDims({ ...result.dimensions })}
                      className="text-[11px] font-medium text-indigo-500 hover:text-indigo-400 hover:underline transition"
                    >
                      Reset to Product Dimensions
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['width', 'depth', 'height'] as const).map((dimKey) => (
                      <div
                        key={dimKey}
                        className="p-2 rounded-lg bg-white dark:bg-[#0e1017] border border-slate-200 dark:border-white/10"
                      >
                        <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-0.5">
                          {dimKey} ({unit === 'imperial' ? 'in' : 'cm'})
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="2"
                          value={formatDimInput(editDims[dimKey])}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (Number.isFinite(v) && v > 0) {
                              setEditDims((prev) => ({ ...prev, [dimKey]: parseDimInput(v) }));
                            }
                          }}
                          className="w-full bg-transparent text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-3">
                      {result.productMeta.url && (
                        <a
                          href={result.productMeta.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-indigo-500 hover:underline inline-flex items-center gap-1"
                        >
                          Product Page <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {displayPhotos.length > 1 && (
                        <button
                          type="button"
                          disabled={generatingGlb}
                          onClick={handleRetryGlb}
                          className="text-xs text-slate-500 hover:text-indigo-400 underline"
                        >
                          Use selected photo angle
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {modelUrl && (
                        <button
                          type="button"
                          onClick={() => setShowMeshEditor(true)}
                          className="px-3.5 py-2 rounded-xl border border-indigo-500/35 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-xs font-semibold flex items-center gap-1.5 transition"
                        >
                          <Crop className="w-3.5 h-3.5" /> Edit Mesh
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!modelUrl}
                        onClick={handlePlaceInRoom}
                        className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold shadow-lg shadow-emerald-600/25 flex items-center gap-1.5 transition"
                      >
                        <Check className="w-4 h-4" /> Place in Room
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Full Interactive 3D .GLB Mesh Editor (Crop + Proportional Box Update + Paint Bucket + Eraser!) */}
      {showMeshEditor && modelUrl && (
        <GlbEditorModal
          modelUrl={modelUrl}
          initialDimensions={editDims}
          unit={unit}
          activePalette={activePalette}
          autoTrimBottom={!skipAutoTrim}
          onClose={() => setShowMeshEditor(false)}
          onSave={({ modelUrl: nextUrl, dimensions: nextDims }) => {
            setModelUrl(nextUrl);
            setSkipAutoTrim(true);
            setEditDims(nextDims);
            setShowMeshEditor(false);
          }}
        />
      )}
    </>
  );
};
