import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser, House, Project } from '../shared/types';
import {
  createHouse,
  createSampleProject,
  loadHouses,
  loadProjects,
  loadTheme,
  loadUserApiKey,
  saveHouses,
  saveProjects,
  saveTheme,
} from './lib/storage';
import { checkApiHealth } from './lib/api';
import {
  apiAuthStatus,
  apiFetchAccountHouses,
  apiFetchAccountProjects,
  apiGetMe,
  apiLogout,
  apiSaveAccountHouses,
  apiSaveAccountProjects,
  clearAuthSession,
  loadAuthToken,
  loadCachedUser,
  loadUserLocalHousesCache,
  loadUserLocalProjectsCache,
  saveAuthSession,
  saveUserLocalHousesCache,
  saveUserLocalProjectsCache,
  type AuthStorageMode,
} from './lib/authApi';
import { Dashboard } from './components/Dashboard';
import { NewRoomWizard } from './components/wizard/NewRoomWizard';
import { StudioEditor } from './components/editor/StudioEditor';
import { HouseEditor } from './components/house/HouseEditor';
import { SettingsModal } from './components/SettingsModal';
import { AuthModal } from './components/AuthModal';

function mergeById<T extends { id: string; updatedAt: string }>(primary: T[], secondary: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) map.set(item.id, item);
  for (const item of primary) {
    const existing = map.get(item.id);
    if (!existing || new Date(item.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      map.set(item.id, item);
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
  const [houses, setHouses] = useState<House[]>(() => {
    const cached = loadAuthToken() ? loadCachedUser() : null;
    if (cached) return loadUserLocalHousesCache(cached.id);
    return loadHouses();
  });
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeHouseId, setActiveHouseId] = useState<string | null>(null);
  const [returnToHouseId, setReturnToHouseId] = useState<string | null>(null);
  const [showNewWizard, setShowNewWizard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hasServerKey, setHasServerKey] = useState(false);
  const [hasUserKey, setHasUserKey] = useState(() => Boolean(loadUserApiKey()));

  // Guard so initial hydrate from server doesn't immediately re-PUT back
  const hydratedAccountRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const houseSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    checkApiHealth().then((h) => setHasServerKey(h.hasServerKey));
  }, []);

  // Validate saved session (via Bearer token OR HttpOnly cookie) & load account projects on startup
  useEffect(() => {
    let active = true;
    (async () => {
      const status = await apiAuthStatus();
      if (!active) return;
      if (status.ok) setStorageMode(status.storageMode);

      const token = loadAuthToken();
      const me = await apiGetMe(token || undefined);
      if (!active) return;
      if (!me.ok || !me.user) {
        if (token) clearAuthSession();
        setUser(null);
        setProjects(loadProjects());
        setHouses(loadHouses());
        return;
      }

      const [res, housesRes] = await Promise.all([
        apiFetchAccountProjects(token || undefined),
        apiFetchAccountHouses(token || undefined),
      ]);
      if (!active) return;
      const serverProjs = res.ok && Array.isArray(res.projects) ? res.projects : [];
      const localCache = loadUserLocalProjectsCache(me.user.id);
      const merged =
        res.storageMode === 'ephemeral'
          ? mergeById(serverProjs, localCache)
          : serverProjs;

      const serverHouses = housesRes.ok && Array.isArray(housesRes.houses) ? housesRes.houses : [];
      const localHouseCache = loadUserLocalHousesCache(me.user.id);
      const mergedHouses =
        housesRes.storageMode === 'ephemeral'
          ? mergeById(serverHouses, localHouseCache)
          : serverHouses;

      hydratedAccountRef.current = me.user.id;
      if (me.storageMode) setStorageMode(me.storageMode);
      setUser(me.user);
      setProjects(merged);
      setHouses(mergedHouses);
      saveUserLocalProjectsCache(me.user.id, merged);
      saveUserLocalHousesCache(me.user.id, mergedHouses);
      setSyncStatus('saved');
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

  // Persist modular houses (Guest -> localStorage; Signed-In -> local user cache + debounced server PUT)
  useEffect(() => {
    if (!user) {
      saveHouses(houses);
      return;
    }

    saveUserLocalHousesCache(user.id, houses);
    if (hydratedAccountRef.current !== user.id) return;

    setSyncStatus('saving');
    if (houseSyncTimerRef.current) window.clearTimeout(houseSyncTimerRef.current);
    houseSyncTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await apiSaveAccountHouses(houses);
        if (res.ok) {
          setSyncStatus('saved');
        } else {
          setSyncStatus('error');
        }
      } catch {
        setSyncStatus('error');
      }
    }, 650);

    return () => {
      if (houseSyncTimerRef.current) window.clearTimeout(houseSyncTimerRef.current);
    };
  }, [houses, user]);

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
      setStorageMode(mode);
      setShowAuthModal(null);

      // Fetch account projects & houses FIRST BEFORE updating user state (prevents race overwriting server data!)
      const guestProjs = importGuestProjects ? loadProjects() : [];
      const guestHouses = importGuestProjects ? loadHouses() : [];
      const [fetched, fetchedHouses] = await Promise.all([
        apiFetchAccountProjects(token),
        apiFetchAccountHouses(token),
      ]);
      const serverProjs = fetched.ok && Array.isArray(fetched.projects) ? fetched.projects : [];
      const localUserCache = loadUserLocalProjectsCache(nextUser.id);
      const base =
        mode === 'ephemeral' ? mergeById(serverProjs, localUserCache) : serverProjs;
      const merged = importGuestProjects ? mergeById(guestProjs, base) : base;

      const serverHouses =
        fetchedHouses.ok && Array.isArray(fetchedHouses.houses) ? fetchedHouses.houses : [];
      const localHouseCache = loadUserLocalHousesCache(nextUser.id);
      const baseHouses =
        mode === 'ephemeral' ? mergeById(serverHouses, localHouseCache) : serverHouses;
      const mergedHouses = importGuestProjects ? mergeById(guestHouses, baseHouses) : baseHouses;

      hydratedAccountRef.current = nextUser.id;
      saveUserLocalProjectsCache(nextUser.id, merged);
      saveUserLocalHousesCache(nextUser.id, mergedHouses);
      setUser(nextUser);
      setProjects(merged);
      setHouses(mergedHouses);

      if (importGuestProjects && (guestProjs.length > 0 || guestHouses.length > 0)) {
        setSyncStatus('saving');
        try {
          await Promise.all([
            apiSaveAccountProjects(merged, token),
            apiSaveAccountHouses(mergedHouses, token),
          ]);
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
      const [res, houseRes] = await Promise.all([
        apiSaveAccountProjects(projects),
        apiSaveAccountHouses(houses),
      ]);
      if (res.ok && houseRes.ok) {
        if (res.storageMode) setStorageMode(res.storageMode);
        setSyncStatus('saved');
      } else {
        setSyncStatus('error');
      }
    } catch {
      setSyncStatus('error');
    }
  }, [user, projects, houses]);

  const handleSignOut = useCallback(() => {
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    if (houseSyncTimerRef.current) window.clearTimeout(houseSyncTimerRef.current);
    clearAuthSession();
    void apiLogout();
    hydratedAccountRef.current = null;
    setUser(null);
    setActiveProjectId(null);
    setActiveHouseId(null);
    setReturnToHouseId(null);
    setSyncStatus('idle');
    setProjects(loadProjects());
    setHouses(loadHouses());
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

  const handleImportProject = (imported: Project) => {
    setProjects((prev) => [imported, ...prev]);
    setActiveProjectId(imported.id);
    setActiveHouseId(null);
    setReturnToHouseId(null);
  };

  const handleCreateHouse = () => {
    const h = createHouse(`House ${houses.length + 1}`, projects);
    setHouses((prev) => [h, ...prev]);
    setActiveHouseId(h.id);
    setActiveProjectId(null);
    setReturnToHouseId(null);
  };

  const handleUpdateHouse = (updated: House) => {
    setHouses((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
  };

  const handleDeleteHouse = (id: string) => {
    setHouses((prev) => prev.filter((h) => h.id !== id));
    if (activeHouseId === id) setActiveHouseId(null);
    if (returnToHouseId === id) setReturnToHouseId(null);
  };

  const handleOpenRoomFromHouse = (projectId: string) => {
    if (activeHouseId) {
      setReturnToHouseId(activeHouseId);
    }
    setActiveHouseId(null);
    setActiveProjectId(projectId);
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const activeHouse = houses.find((h) => h.id === activeHouseId) || null;
  const returnHouse = houses.find((h) => h.id === returnToHouseId) || null;
  const hasAiKey = hasServerKey || hasUserKey;
  const guestProjectCount = user ? 0 : loadProjects().length;

  return (
    <>
      {activeProject ? (
        <StudioEditor
          project={activeProject}
          theme={theme}
          hasAiKey={hasAiKey}
          backLabel={returnHouse ? `Back to ${returnHouse.name}` : 'Back to Projects'}
          onUpdateProject={handleUpdateProject}
          onBack={() => {
            setActiveProjectId(null);
            if (returnToHouseId) {
              setActiveHouseId(returnToHouseId);
              setReturnToHouseId(null);
            }
          }}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setShowSettings(true)}
        />
      ) : activeHouse ? (
        <HouseEditor
          house={activeHouse}
          projects={projects}
          theme={theme}
          onUpdateHouse={handleUpdateHouse}
          onOpenRoom={handleOpenRoomFromHouse}
          onBack={() => {
            setActiveHouseId(null);
            setReturnToHouseId(null);
          }}
          onToggleTheme={handleToggleTheme}
        />
      ) : (
        <Dashboard
          projects={projects}
          houses={houses}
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
          onOpenProject={(id) => {
            setReturnToHouseId(null);
            setActiveHouseId(null);
            setActiveProjectId(id);
          }}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onImportProject={handleImportProject}
          onCreateHouse={handleCreateHouse}
          onOpenHouse={(id) => {
            setActiveProjectId(null);
            setReturnToHouseId(null);
            setActiveHouseId(id);
          }}
          onDeleteHouse={handleDeleteHouse}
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
