import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser, Project } from '../shared/types';
import {
  createSampleProject,
  loadProjects,
  loadTheme,
  loadUserApiKey,
  saveProjects,
  saveTheme,
} from './lib/storage';
import { checkApiHealth } from './lib/api';
import {
  apiFetchAccountProjects,
  apiGetMe,
  apiSaveAccountProjects,
  clearAuthSession,
  loadAuthToken,
  loadCachedUser,
  loadUserLocalProjectsCache,
  saveAuthSession,
  saveUserLocalProjectsCache,
  type AuthStorageMode,
} from './lib/authApi';
import { Dashboard } from './components/Dashboard';
import { NewRoomWizard } from './components/wizard/NewRoomWizard';
import { StudioEditor } from './components/editor/StudioEditor';
import { SettingsModal } from './components/SettingsModal';
import { AuthModal } from './components/AuthModal';

function mergeProjectsById(primary: Project[], secondary: Project[]): Project[] {
  const map = new Map<string, Project>();
  for (const p of secondary) map.set(p.id, p);
  for (const p of primary) {
    const existing = map.get(p.id);
    if (!existing || new Date(p.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      map.set(p.id, p);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const t = loadTheme();
    document.documentElement.classList.toggle('dark', t === 'dark');
    return t;
  });

  const [user, setUser] = useState<AuthUser | null>(() =>
    loadAuthToken() ? loadCachedUser() : null
  );
  const [storageMode, setStorageMode] = useState<AuthStorageMode>('local_disk');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [showAuthModal, setShowAuthModal] = useState<'login' | 'register' | null>(null);

  const [projects, setProjects] = useState<Project[]>(() => {
    const cached = loadAuthToken() ? loadCachedUser() : null;
    if (cached) return loadUserLocalProjectsCache(cached.id);
    return loadProjects();
  });
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [showNewWizard, setShowNewWizard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hasServerKey, setHasServerKey] = useState(false);
  const [hasUserKey, setHasUserKey] = useState(() => Boolean(loadUserApiKey()));

  // Guard so initial hydrate from server doesn't immediately re-PUT back
  const hydratedAccountRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    checkApiHealth().then((h) => setHasServerKey(h.hasServerKey));
  }, []);

  // Validate saved session & load account projects on app startup
  useEffect(() => {
    const token = loadAuthToken();
    if (!token) return;
    let active = true;
    (async () => {
      const me = await apiGetMe(token);
      if (!active) return;
      if (!me.ok || !me.user) {
        clearAuthSession();
        setUser(null);
        setProjects(loadProjects());
        return;
      }
      setUser(me.user);
      if (me.storageMode) setStorageMode(me.storageMode);

      const res = await apiFetchAccountProjects(token);
      if (!active) return;
      if (res.ok && Array.isArray(res.projects)) {
        const localCache = loadUserLocalProjectsCache(me.user.id);
        const merged =
          res.storageMode === 'ephemeral'
            ? mergeProjectsById(res.projects, localCache)
            : res.projects;
        hydratedAccountRef.current = me.user.id;
        setProjects(merged);
        saveUserLocalProjectsCache(me.user.id, merged);
        setSyncStatus('saved');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist projects (Guest -> localStorage; Signed-In -> local user cache + debounced server PUT)
  useEffect(() => {
    if (!user) {
      saveProjects(projects);
      return;
    }

    saveUserLocalProjectsCache(user.id, projects);

    // Wait until initial hydration completes for this user before pushing changes
    if (hydratedAccountRef.current !== user.id) return;

    setSyncStatus('saving');
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await apiSaveAccountProjects(projects);
        if (res.ok) {
          if (res.storageMode) setStorageMode(res.storageMode);
          setSyncStatus('saved');
        } else {
          setSyncStatus('error');
        }
      } catch {
        setSyncStatus('error');
      }
    }, 650);

    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [projects, user]);

  const handleAuthSuccess = useCallback(
    async ({
      user: nextUser,
      token,
      storageMode: mode,
      importGuestProjects,
    }: {
      user: AuthUser;
      token: string;
      storageMode: AuthStorageMode;
      importGuestProjects: boolean;
    }) => {
      saveAuthSession(token, nextUser);
      setUser(nextUser);
      setStorageMode(mode);
      setShowAuthModal(null);

      const guestProjs = importGuestProjects ? loadProjects() : [];
      const fetched = await apiFetchAccountProjects(token);
      const serverProjs = fetched.ok && Array.isArray(fetched.projects) ? fetched.projects : [];
      const localUserCache = loadUserLocalProjectsCache(nextUser.id);
      const base =
        mode === 'ephemeral' ? mergeProjectsById(serverProjs, localUserCache) : serverProjs;
      const merged = importGuestProjects ? mergeProjectsById(guestProjs, base) : base;

      hydratedAccountRef.current = nextUser.id;
      setProjects(merged);
      saveUserLocalProjectsCache(nextUser.id, merged);

      if (importGuestProjects && guestProjs.length > 0) {
        setSyncStatus('saving');
        try {
          await apiSaveAccountProjects(merged, token);
          setSyncStatus('saved');
        } catch {
          setSyncStatus('error');
        }
      } else {
        setSyncStatus('saved');
      }
    },
    []
  );

  const handleManualSync = useCallback(async () => {
    if (!user) return;
    setSyncStatus('saving');
    try {
      const res = await apiSaveAccountProjects(projects);
      if (res.ok) {
        if (res.storageMode) setStorageMode(res.storageMode);
        setSyncStatus('saved');
      } else {
        setSyncStatus('error');
      }
    } catch {
      setSyncStatus('error');
    }
  }, [user, projects]);

  const handleSignOut = useCallback(() => {
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    clearAuthSession();
    hydratedAccountRef.current = null;
    setUser(null);
    setActiveProjectId(null);
    setSyncStatus('idle');
    setProjects(loadProjects());
  }, []);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    saveTheme(next);
  };

  const handleCreateProject = (newProj: Project) => {
    setProjects((prev) => [newProj, ...prev]);
    setShowNewWizard(false);
    setActiveProjectId(newProj.id);
  };

  const handleLoadSample = () => {
    const sample = createSampleProject();
    setProjects((prev) => [sample, ...prev]);
    setActiveProjectId(sample.id);
  };

  const handleDuplicateProject = (id: string) => {
    const orig = projects.find((p) => p.id === id);
    if (!orig) return;
    const now = new Date().toISOString();
    const dup: Project = {
      ...orig,
      id: `proj-${Date.now()}`,
      name: `${orig.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    setProjects((prev) => [dup, ...prev]);
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) setActiveProjectId(null);
  };

  const handleUpdateProject = (updated: Project) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const hasAiKey = hasServerKey || hasUserKey;
  const guestProjectCount = user ? 0 : loadProjects().length;

  return (
    <>
      {activeProject ? (
        <StudioEditor
          project={activeProject}
          theme={theme}
          hasAiKey={hasAiKey}
          onUpdateProject={handleUpdateProject}
          onBack={() => setActiveProjectId(null)}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setShowSettings(true)}
        />
      ) : (
        <Dashboard
          projects={projects}
          theme={theme}
          hasAiKey={hasAiKey}
          user={user}
          storageMode={storageMode}
          syncStatus={syncStatus}
          onOpenAuth={(mode) => setShowAuthModal(mode)}
          onSignOut={handleSignOut}
          onSyncNow={handleManualSync}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setShowSettings(true)}
          onNewProject={() => setShowNewWizard(true)}
          onLoadSample={handleLoadSample}
          onOpenProject={(id) => setActiveProjectId(id)}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
        />
      )}

      {showNewWizard && (
        <NewRoomWizard
          onClose={() => setShowNewWizard(false)}
          onConfirm={handleCreateProject}
        />
      )}

      {showSettings && (
        <SettingsModal
          hasServerKey={hasServerKey}
          onClose={() => setShowSettings(false)}
          onKeyUpdated={() => setHasUserKey(Boolean(loadUserApiKey()))}
        />
      )}

      {showAuthModal && (
        <AuthModal
          initialMode={showAuthModal}
          guestProjectCount={guestProjectCount}
          onClose={() => setShowAuthModal(null)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </>
  );
};

export default App;
