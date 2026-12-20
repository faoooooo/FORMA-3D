import React, { useState } from 'react';
import {
  X,
  KeyRound,
  CheckCircle2,
  ExternalLink,
  Sparkles,
  Loader2,
  AlertCircle,
  Zap,
  Box,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  loadMeshKeys,
  loadPreferredModel,
  loadUserApiKey,
  saveMeshKeys,
  savePreferredModel,
  saveUserApiKey,
} from '../lib/storage';
import { apiTestKey } from '../lib/api';

interface SettingsModalProps {
  hasServerKey: boolean;
  onClose: () => void;
  onKeyUpdated: () => void;
}

const MODEL_OPTIONS = [
  { id: 'auto', label: 'Auto (Fast Free-Tier Chain: 3.5 Flash-Lite → 3.1 Flash-Lite → 4 Hydrogen)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest, Free-Tier Friendly)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (High Throughput Free-Tier)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Highest Detail Vision)' },
];

export const GRADIO_3D_SPACES = [
  { id: 'tencent/Hunyuan3D-2.1', label: 'Hunyuan3D 2.1' },
  { id: 'tencent/Hunyuan3D-3.1', label: 'Hunyuan3D 3.1' },
  { id: 'facebook/sam-3d-objects', label: 'Meta SAM-3D' },
  { id: 'stepfun-ai/Step1X-3D', label: 'Step1X-3D' },
  { id: 'microsoft/TRELLIS.2', label: 'TRELLIS.2' },
  { id: 'VAST-AI/TripoSG', label: 'TripoSG' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  hasServerKey,
  onClose,
  onKeyUpdated,
}) => {
  const [apiKey, setApiKey] = useState(loadUserApiKey());
  const [model, setModel] = useState(loadPreferredModel());
  const [meshKeys, setMeshKeys] = useState(loadMeshKeys());
  const [showOptionalHf, setShowOptionalHf] = useState(Boolean(meshKeys.hfToken));
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    modelUsed?: string;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiTestKey(apiKey.trim(), model);
      setTestResult(res);
    } catch {
      setTestResult({ ok: false, error: 'Could not reach backend server.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveUserApiKey(apiKey);
    savePreferredModel(model);
    saveMeshKeys(meshKeys);
    setSaved(true);
    onKeyUpdated();
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 450);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-2 sm:p-4">
      <div className="w-full max-w-lg max-h-[94dvh] sm:max-h-[90dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#12141c] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
              AI & 3D Model Generator Settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 overflow-y-auto flex flex-col gap-4">
          {/* SECTION 1: GEMINI API (ONLY KEY REQUIRED) */}
          <div className="flex flex-col gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Gemini API Key (Only key required)
            </div>

            {hasServerKey && (
              <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Server `.env` GEMINI_API_KEY active.</span>
              </div>
            )}

            <div>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestResult(null);
                }}
                placeholder="AIza... (Gemini API Key)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0e1017] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-indigo-500 hover:underline mt-1"
              >
                Get free Gemini API key <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="flex flex-col gap-1">
              {MODEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModel(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-medium transition ${
                    model === opt.id
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/5'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {testResult && (
              <div
                className={`p-2.5 rounded-lg text-[11px] flex items-start gap-1.5 border ${
                  testResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>
                  {testResult.ok
                    ? `Connected! Active model: ${testResult.modelUsed} (${testResult.latencyMs}ms)`
                    : testResult.error}
                </span>
              </div>
            )}
          </div>

          {/* SECTION 2: PUBLIC GRADIO 3D ENGINE SELECTOR (NO EXTRA KEY REQUIRED) */}
          <div className="flex flex-col gap-3 p-3.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.06]">
            <div>
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200 flex items-center gap-1.5">
                <Box className="w-3.5 h-3.5 text-indigo-400" /> Default Public 3D Mesh Engine (via @gradio/client)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300/85 mt-1 leading-relaxed">
                Runs directly on public Hugging Face Gradio Spaces with no extra API keys required. Pick your preferred model or enter any Gradio Space ID:
              </p>
            </div>

            <div>
              <input
                type="text"
                value={meshKeys.preferredSpace}
                onChange={(e) => setMeshKeys({ ...meshKeys, preferredSpace: e.target.value })}
                placeholder="tencent/Hunyuan3D-2.1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0e1017] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {GRADIO_3D_SPACES.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setMeshKeys({ ...meshKeys, preferredSpace: sp.id })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                      meshKeys.preferredSpace === sp.id
                        ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                        : 'border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional HF token tucked quietly away */}
            <div className="pt-1 border-t border-indigo-500/15">
              <button
                type="button"
                onClick={() => setShowOptionalHf((s) => !s)}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-indigo-400 flex items-center gap-1"
              >
                {showOptionalHf ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                Optional: Hugging Face token (only if HF ZeroGPU rate-limits your IP)
              </button>
              {showOptionalHf && (
                <div className="mt-2">
                  <input
                    type="password"
                    value={meshKeys.hfToken}
                    onChange={(e) => setMeshKeys({ ...meshKeys, hfToken: e.target.value })}
                    placeholder="Optional hf_... token"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0e1017] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <a
                    href="https://huggingface.co/settings/tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline mt-1"
                  >
                    Create free Hugging Face token <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-400" />}
              Test Gemini Key
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 transition"
              >
                {saved ? 'Saved!' : 'Save Settings'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
