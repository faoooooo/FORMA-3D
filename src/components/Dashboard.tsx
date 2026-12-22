import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Sun,
  Moon,
  Trash2,
  Copy,
  Box,
  ArrowUpRight,
  KeyRound,
  Layers,
  Download,
  User,
  LogOut,
  Cloud,
  RefreshCw,
  CheckCircle2,
  Upload,
  FileDown,
  Home,
} from 'lucide-react';
import type { AuthUser, House, Project } from '../../shared/types';
import type { AuthStorageMode } from '../lib/authApi';
import { formatArea, formatLength, polygonArea, polygonBounds } from '../../shared/geometry';
import { exportRoomToJson, importRoomFromJson } from '../lib/roomExport';
import {
  HouseThumbnailQueue,
  RoomThumbnailQueue,
  getCachedHouseThumb,
  getCachedRoomThumb,
} from './three/PreviewThumbnailGenerator';

interface DashboardProps {
  projects: Project[];
  houses: House[];
  theme: 'dark' | 'light';
  hasAiKey: boolean;
  user: AuthUser | null;
  storageMode: AuthStorageMode;
  syncStatus: 'idle' | 'saving' | 'saved' | 'error';
  onOpenAuth: (mode: 'login' | 'register') => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onNewProject: () => void;
  onLoadSample: () => void;
  onOpenProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onImportProject: (project: Project) => void;
  onCreateHouse: () => void;
  onOpenHouse: (id: string) => void;
  onDeleteHouse: (id: string) => void;
}

const FloorplanMiniSvg: React.FC<{ project: Project }> = ({ project }) => {
  const pts = project.room.points;
  const bounds = polygonBounds(pts);
  const pad = 0.6;
  const w = Math.max(1, bounds.width + pad * 2);
  const h = Math.max(1, bounds.depth + pad * 2);
  const vb = `${bounds.minX - pad} ${bounds.minY - pad} ${w} ${h}`;
  const path =
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') + ' Z';

  return (
    <svg viewBox={vb} className="w-full h-full">
      <path
        d={path}
        fill={project.room.floorColor}
        fillOpacity="0.28"
        stroke="#71717a"
        strokeOpacity="0.7"
        strokeWidth={Math.max(w, h) * 0.022}
        strokeLinejoin="round"
      />
      {project.items
        .filter((it) => it.mountType === 'floor')
        .map((it) => (
          <rect
            key={it.id}
            x={it.position[0] - it.dimensions.width / 2}
            y={it.position[2] - it.dimensions.depth / 2}
            width={it.dimensions.width}
            height={it.dimensions.depth}
            rx={0.06}
            fill={it.color}
            fillOpacity="0.7"
            transform={`rotate(${(-it.rotationY * 180) / Math.PI} ${it.position[0]} ${it.position[2]})`}
          />
        ))}
    </svg>
  );
};

const HouseMiniSvg: React.FC<{ house: House; projects: Project[] }> = ({ house, projects }) => {
  const projectMap = new Map<string, Project>();
  for (const p of projects) projectMap.set(p.id, p);

  const shapes: Array<{
    key: string;
    path: string;
    color: string;
    tx: number;
    tz: number;
    rotDeg: number;
  }> = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const inst of house.rooms) {
    const p = projectMap.get(inst.projectId);
    if (!p || p.room.points.length < 3) continue;
    const cos = Math.cos(inst.rotationY);
    const sin = Math.sin(inst.rotationY);
    for (const pt of p.room.points) {
      const wx = inst.offsetX + pt.x * cos + pt.y * sin;
      const wz = inst.offsetZ - pt.x * sin + pt.y * cos;
      minX = Math.min(minX, wx);
      maxX = Math.max(maxX, wx);
      minZ = Math.min(minZ, wz);
      maxZ = Math.max(maxZ, wz);
    }
    const path = p.room.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ') + ' Z';
    shapes.push({
      key: inst.id,
      path,
      color: p.room.floorColor,
      tx: inst.offsetX,
      tz: inst.offsetZ,
      rotDeg: (-inst.rotationY * 180) / Math.PI,
    });
  }

  if (shapes.length === 0 || !Number.isFinite(minX)) {
    return (
      <div className="w-full h-full flex items-center justify-center text-slate-400">
        <Home className="w-10 h-10 opacity-40" />
      </div>
    );
  }

  const pad = 0.9;
  const w = Math.max(2, maxX - minX + pad * 2);
  const h = Math.max(2, maxZ - minZ + pad * 2);
  const vb = `${minX - pad} ${minZ - pad} ${w} ${h}`;

  return (
    <svg viewBox={vb} className="w-full h-full">
      {shapes.map((s) => (
        <g key={s.key} transform={`translate(${s.tx} ${s.tz}) rotate(${s.rotDeg})`}>
          <path
            d={s.path}
            fill={s.color}
            fillOpacity="0.34"
            stroke="#71717a"
            strokeOpacity="0.8"
            strokeWidth={Math.max(w, h) * 0.02}
            strokeLinejoin="round"
          />
        </g>
      ))}
    </svg>
  );
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const Dashboard: React.FC<DashboardProps> = ({
  projects,
  houses,
  theme,
  hasAiKey,
  user,
  storageMode,
  syncStatus,
  onOpenAuth,
  onSignOut,
  onSyncNow,
  onToggleTheme,
  onOpenSettings,
  onNewProject,
  onLoadSample,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onImportProject,
  onCreateHouse,
  onOpenHouse,
  onDeleteHouse,
}) => {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [activeTab, setActiveTab] = useState<'rooms' | 'houses'>('rooms');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [roomThumbs, setRoomThumbs] = useState<Record<string, string>>({});
  const [houseThumbs, setHouseThumbs] = useState<Record<string, string>>({});
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleRoomThumbReady = useCallback((projectId: string, dataUrl: string) => {
    setRoomThumbs((prev) => ({ ...prev, [projectId]: dataUrl }));
  }, []);
  const handleHouseThumbReady = useCallback((houseId: string, dataUrl: string) => {
    setHouseThumbs((prev) => ({ ...prev, [houseId]: dataUrl }));
  }, []);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportError(null);
    try {
      const imported = await importRoomFromJson(file);
      onImportProject(imported);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import room JSON.');
    } finally {
      setImporting(false);
    }
  };

  const initials = user
    ? user.name
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : '';

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#f5f5f3] dark:bg-[#101012] text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 dark:border-white/[0.07] bg-white/85 dark:bg-[#141417]/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-zinc-900 dark:bg-zinc-100 flex items-center justify-center shrink-0">
              <Box className="w-4 h-4 text-white dark:text-zinc-950" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold tracking-tight text-[15px] leading-none truncate">FORMA 3D</div>
              <div className="hidden sm:block text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                Interior Space Studio
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-zinc-50 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition"
                title="Install FORMA 3D as a Desktop / Home Screen App"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1.5 transition ${
                hasAiKey
                  ? 'border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/[0.08]'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300'
              }`}
              title={hasAiKey ? 'API Key Connected' : 'Connect Gemini Key'}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  hasAiKey ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <KeyRound className="w-3.5 h-3.5 shrink-0 sm:hidden" />
              <span className="hidden md:inline">
                {hasAiKey ? 'API Ready' : 'API Key'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 transition"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onNewProject}
              className="px-3.5 sm:px-4 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New Room</span>
              <span className="sm:hidden">New</span>
            </button>

            {/* Account Sign In / Profile Sync Menu */}
            {user ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAccountMenu((s) => !s)}
                  className="pl-1.5 pr-2.5 py-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-2 transition"
                  title={`${user.name} (${user.email})`}
                >
                  <span className="w-7 h-7 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-[11px] font-semibold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <div className="hidden md:block text-left leading-tight">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white max-w-[100px] truncate">
                      {user.name}
                    </div>
                    <div className="text-[10px] text-emerald-500 flex items-center gap-1">
                      <Cloud className="w-2.5 h-2.5" />
                      {syncStatus === 'saving'
                        ? 'Saving...'
                        : syncStatus === 'error'
                          ? 'Sync retry'
                          : 'Synced'}
                    </div>
                  </div>
                </button>

                {showAccountMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setShowAccountMenu(false)}
                    />
                    <div className="absolute right-0 mt-2 w-60 z-40 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#131620] shadow-2xl p-3 flex flex-col gap-2">
                      <div className="pb-2 border-b border-slate-200 dark:border-white/10">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {user.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {user.email}
                        </div>
                        <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-[10px] font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          {storageMode === 'cloud_kv'
                            ? 'Cloud KV Vault Active'
                            : storageMode === 'local_disk'
                              ? 'Local Account Vault Active'
                              : 'Account Sync Active'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSyncNow();
                          setShowAccountMenu(false);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 transition"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-indigo-400" /> Sync Projects Now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAccountMenu(false);
                          onSignOut();
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/10 text-xs font-medium text-rose-500 flex items-center gap-2 transition"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Sign Out
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-2.5 sm:px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <User className="w-3.5 h-3.5 text-indigo-400" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-10">
        {/* Hero Header */}
        <div className="mb-7 sm:mb-9 flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {user
                ? `${user.name.split(' ')[0]}'s ${activeTab === 'houses' ? 'Houses' : 'Rooms'}`
                : activeTab === 'houses'
                  ? 'Houses'
                  : 'Rooms'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-xl leading-relaxed">
              {activeTab === 'houses' ? (
                'Combine saved rooms in one 3D space. Touching doors merge across walls automatically.'
              ) : user ? (
                <>
                  Signed in as <strong className="font-medium text-zinc-800 dark:text-zinc-200">{user.email}</strong> — projects sync automatically.
                </>
              ) : (
                <>
                  Draft floorplans, place real products, export JSON, or{' '}
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="text-zinc-900 dark:text-zinc-100 font-medium underline underline-offset-4 decoration-zinc-400 hover:decoration-zinc-900 dark:hover:decoration-white transition"
                  >
                    sign in
                  </button>{' '}
                  to sync across devices.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'rooms' ? (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.forma3d.json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => importInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] hover:bg-zinc-50 dark:hover:bg-white/[0.08] disabled:opacity-60 text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition"
                >
                  <Upload className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                  {importing ? 'Importing...' : 'Import'}
                </button>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] hover:bg-zinc-50 dark:hover:bg-white/[0.08] text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition"
                >
                  <Layers className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Demo
                </button>
                <button
                  type="button"
                  onClick={onNewProject}
                  className="px-4 sm:px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
                >
                  <Plus className="w-4 h-4" /> New Room
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onCreateHouse}
                className="px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs sm:text-sm font-medium flex items-center gap-2 transition"
              >
                <Plus className="w-4 h-4" /> New House
              </button>
            )}
          </div>
        </div>

        {/* Rooms / Houses Segmented Switcher */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-full bg-zinc-200/70 dark:bg-white/[0.05] border border-zinc-200/80 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setActiveTab('rooms')}
              className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium flex items-center gap-1.5 transition ${
                activeTab === 'rooms'
                  ? 'bg-white dark:bg-[#232328] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Box className="w-3.5 h-3.5" /> Rooms ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('houses')}
              className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium flex items-center gap-1.5 transition ${
                activeTab === 'houses'
                  ? 'bg-white dark:bg-[#232328] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Home className="w-3.5 h-3.5" /> Houses ({houses.length})
            </button>
          </div>

          {importError && (
            <div className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-medium">
              {importError}
            </div>
          )}
        </div>

        {/* Houses Grid */}
        {activeTab === 'houses' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
            <button
              type="button"
              onClick={onCreateHouse}
              className="group min-h-[268px] rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 hover:border-zinc-500 dark:hover:border-white/30 bg-white/50 dark:bg-white/[0.015] hover:bg-white dark:hover:bg-white/[0.03] p-6 flex flex-col items-center justify-center text-center transition-all"
            >
              <div className="w-11 h-11 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] flex items-center justify-center mb-3.5 transition group-hover:scale-105">
                <Home className="w-5 h-5 text-zinc-700 dark:text-zinc-200" />
              </div>
              <div className="font-medium text-sm text-zinc-900 dark:text-white">
                New House
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-[200px] leading-relaxed">
                Place rooms side by side. Shared doors connect automatically.
              </p>
            </button>

            {houses.map((house) => {
              const hThumb = houseThumbs[house.id] || getCachedHouseThumb(house, projects);
              return (
              <div
                key={house.id}
                onClick={() => onOpenHouse(house.id)}
                className="group cursor-pointer rounded-2xl border border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#161619] hover:border-zinc-400/70 dark:hover:border-white/20 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30 overflow-hidden flex flex-col transition-all"
              >
                <div className="relative h-44 bg-zinc-200/60 dark:bg-[#1c1c20] overflow-hidden border-b border-zinc-200/60 dark:border-white/[0.06]">
                  {hThumb ? (
                    <img
                      src={hThumb}
                      alt={`${house.name} exterior preview`}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full p-5 flex items-center justify-center opacity-75">
                      <HouseMiniSvg house={house} projects={projects} />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute top-3 left-3">
                    <span className="px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[11px] font-mono text-white">
                      {house.rooms.length} {house.rooms.length === 1 ? 'room' : 'rooms'}
                    </span>
                  </div>
                  <div className="absolute top-3 right-3 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteHouse(house.id);
                      }}
                      title="Delete house (keeps all original room files)"
                      className="p-1.5 rounded-lg bg-black/65 hover:bg-rose-600 text-white transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-base text-slate-900 dark:text-white group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition truncate">
                        {house.name}
                      </h3>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-400 shrink-0 mt-0.5 transition" />
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Updated {new Date(house.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Modular House</span>
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-white transition">
                      Open →
                    </span>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        ) : (
        /* Projects Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {/* Create New Card */}
          <button
            type="button"
            onClick={onNewProject}
            className="group min-h-[268px] rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 hover:border-zinc-500 dark:hover:border-white/30 bg-white/50 dark:bg-white/[0.015] hover:bg-white dark:hover:bg-white/[0.03] p-6 flex flex-col items-center justify-center text-center transition-all"
          >
            <div className="w-11 h-11 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] flex items-center justify-center mb-3.5 transition group-hover:scale-105">
              <Plus className="w-5 h-5 text-zinc-700 dark:text-zinc-200" />
            </div>
            <div className="font-medium text-sm text-zinc-900 dark:text-white">
              New Room
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-[200px] leading-relaxed">
              Sketch a floorplan, set finishes, then furnish in 3D.
            </p>
          </button>

          {/* Existing Project Cards */}
          {projects.map((proj) => {
            const area = polygonArea(proj.room.points);
            const activePal = proj.palettes.find((p) => p.id === proj.activePaletteId) || proj.palettes[0];
            const interiorThumb = roomThumbs[proj.id] || getCachedRoomThumb(proj);

            return (
              <div
                key={proj.id}
                onClick={() => onOpenProject(proj.id)}
                className="group cursor-pointer rounded-2xl border border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#161619] hover:border-zinc-400/70 dark:hover:border-white/20 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30 overflow-hidden flex flex-col transition-all"
              >
                {/* Real 3D Interior Preview */}
                <div className="relative h-44 bg-zinc-200/60 dark:bg-[#1c1c20] overflow-hidden border-b border-zinc-200/60 dark:border-white/[0.06]">
                  {interiorThumb ? (
                    <img
                      src={interiorThumb}
                      alt={`${proj.name} interior preview`}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full p-5 flex items-center justify-center opacity-70">
                      <FloorplanMiniSvg project={proj} />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[11px] font-mono text-white">
                      {formatArea(area, proj.unit)}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[11px] font-mono text-white">
                      H: {formatLength(proj.room.wallHeight, proj.unit)}
                    </span>
                  </div>
                  <div className="absolute top-3 right-3 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void exportRoomToJson(proj);
                      }}
                      title="Export room as JSON (.forma3d.json)"
                      className="p-1.5 rounded-lg bg-black/65 hover:bg-indigo-600 text-white transition"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateProject(proj.id);
                      }}
                      title="Duplicate project"
                      className="p-1.5 rounded-lg bg-black/65 hover:bg-black text-white transition"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(proj.id);
                      }}
                      title="Delete project"
                      className="p-1.5 rounded-lg bg-black/65 hover:bg-rose-600 text-white transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-base text-slate-900 dark:text-white group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition truncate">
                        {proj.name}
                      </h3>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-400 shrink-0 mt-0.5 transition" />
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                      <span>{proj.items.length} items placed</span>
                      <span>·</span>
                      <span>Updated {new Date(proj.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  {/* Surface / Palette Swatch Strip */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                    <div className="flex items-center gap-1">
                      {activePal ? (
                        activePal.colors.map((c, idx) => (
                          <span
                            key={idx}
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: c.hex }}
                            title={c.name}
                          />
                        ))
                      ) : (
                        <>
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: proj.room.wallColor }}
                            title="Wall"
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: proj.room.floorColor }}
                            title="Floor"
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: proj.room.ceilingColor }}
                            title="Ceiling"
                          />
                        </>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-white transition">
                      Open →
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </main>

      {/* Single-context offscreen 3D interior room preview generator (auto-unmounts when ready!) */}
      {activeTab === 'rooms' && projects.length > 0 && (
        <RoomThumbnailQueue projects={projects} onThumbReady={handleRoomThumbReady} />
      )}
      {activeTab === 'houses' && houses.length > 0 && (
        <HouseThumbnailQueue
          houses={houses}
          projects={projects}
          onThumbReady={handleHouseThumbReady}
        />
      )}
    </div>
  );
};
