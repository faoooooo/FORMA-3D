import React, { useEffect, useState } from 'react';
import {
  Plus,
  Sun,
  Moon,
  Sparkles,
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
} from 'lucide-react';
import type { AuthUser, Project } from '../../shared/types';
import type { AuthStorageMode } from '../lib/authApi';
import { formatArea, formatLength, polygonArea, polygonBounds } from '../../shared/geometry';

interface DashboardProps {
  projects: Project[];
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
        fillOpacity="0.24"
        stroke={project.room.wallColor === '#ffffff' ? '#94a3b8' : '#818cf8'}
        strokeWidth={Math.max(w, h) * 0.025}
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

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const Dashboard: React.FC<DashboardProps> = ({
  projects,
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
}) => {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);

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
    <div className="min-h-[100dvh] bg-[#f4f5f8] dark:bg-[#090a0e] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-white/[0.07] bg-white/80 dark:bg-[#0c0e14]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
              <Box className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold tracking-tight text-base leading-none truncate">FORMA 3D</div>
              <div className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                AI Product-to-3D Room Studio
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold border border-indigo-500/35 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center gap-1.5 transition"
                title="Install FORMA 3D as a Desktop / Home Screen App"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition ${
                hasAiKey
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300'
              }`}
              title={hasAiKey ? 'Gemini AI Active' : 'Connect Gemini Key'}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">
                {hasAiKey ? 'Gemini AI Active' : 'Connect Gemini Key'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onNewProject}
              className="px-3 sm:px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New Project</span>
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
                  <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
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
        <div className="mb-8 sm:mb-10 flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-[11px] sm:text-xs font-medium mb-3">
              <Sparkles className="w-3.5 h-3.5 shrink-0" /> Paste any furniture link → real dimensions & 3D .GLB
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
              {user ? `${user.name.split(' ')[0]}'s Room Projects` : 'Your Room Projects'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-xl">
              {user ? (
                <>
                  Signed in as <strong className="text-slate-700 dark:text-slate-200">{user.email}</strong> — all rooms automatically save to your account.
                </>
              ) : (
                <>
                  Sketch your floorplan in 2D, customize walls & flooring in 3D, or{' '}
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="text-indigo-500 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    create an account
                  </button>{' '}
                  to store & sync projects.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onLoadSample}
              className="flex-1 sm:flex-none justify-center px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 transition"
            >
              <Layers className="w-4 h-4 text-indigo-400" /> Load Demo Studio
            </button>
            <button
              type="button"
              onClick={onNewProject}
              className="flex-1 sm:flex-none justify-center px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-600/25 flex items-center gap-2 transition"
            >
              <Plus className="w-4 h-4" /> New Room Project
            </button>
          </div>
        </div>

        {/* Projects Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {/* Create New Card */}
          <button
            type="button"
            onClick={onNewProject}
            className="group min-h-[270px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/12 hover:border-indigo-500 dark:hover:border-indigo-400/70 bg-white/60 dark:bg-white/[0.02] hover:bg-indigo-50/40 dark:hover:bg-indigo-500/[0.05] p-6 flex flex-col items-center justify-center text-center transition-all"
          >
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 group-hover:bg-indigo-500/20 border border-indigo-500/20 flex items-center justify-center mb-4 transition">
              <Plus className="w-7 h-7 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div className="font-semibold text-base text-slate-900 dark:text-white">
              Create New Room
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-[220px]">
              Sketch walls in 2D, set height, wallpaper & flooring, then jump straight into 3D.
            </p>
          </button>

          {/* Existing Project Cards */}
          {projects.map((proj) => {
            const area = polygonArea(proj.room.points);
            const activePal = proj.palettes.find((p) => p.id === proj.activePaletteId) || proj.palettes[0];

            return (
              <div
                key={proj.id}
                onClick={() => onOpenProject(proj.id)}
                className="group cursor-pointer rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12141b] hover:border-indigo-500/50 hover:shadow-xl hover:shadow-indigo-500/10 overflow-hidden flex flex-col transition-all"
              >
                {/* Floorplan SVG Preview */}
                <div className="relative h-44 bg-slate-100/90 dark:bg-[#0d0f15] p-5 border-b border-slate-200/70 dark:border-white/[0.06]">
                  <FloorplanMiniSvg project={proj} />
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
                    <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                      Open Studio →
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
};
