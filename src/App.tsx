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
import { NewHouseModal } from './components/house/NewHouseModal';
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
  const [returnFromProjectId, setReturnFromProjectId] = useState<string | null>(null);
  const [returnCameraPose, setReturnCameraPose] = useState<{
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);
  const [transitionVeil, setTransitionVeil] = useState<{
    url: string;
    rect: { top: number; left: number; width: number; height: number };
  } | null>(null);
  const [showNewWizard, setShowNewWizard] = useState(false);
  const [showNewHouseModal, setShowNewHouseModal] = useState(false);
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
    setShowNewHouseModal(true);
  };

  const handleConfirmNewHouse = ({
    name,
    scenery,
  }: {
    name: string;
    scenery: import('../shared/types').SceneryConfig;
  }) => {
    const h = createHouse(name, projects);
    h.sceneSettings = {
      scenery,
      timeOfDay: scenery.timeOfDay,
    };
    setHouses((prev) => [h, ...prev]);
    setShowNewHouseModal(false);
    setActiveHouseId(h.id);
    setActiveProjectId(null);
    setReturnToHouseId(null);
  };

  const computeHousePlacements = useCallback(
    (houseData: House, projectList: Project[]) => {
      const floorH: Record<number, number> = {};
      for (const r of houseData.rooms) {
        const fl = r.floorLevel || 0;
        const p = projectList.find((pr) => pr.id === r.projectId);
        floorH[fl] = Math.max(floorH[fl] || 0, (p?.room.wallHeight || 2.74) + 0.16);
      }
      const map = new Map<
        string,
        { houseId: string; offsetX: number; offsetZ: number; baseY: number; rotationY: number }
      >();
      for (const r of houseData.rooms) {
        const fl = r.floorLevel || 0;
        let baseY = 0;
        for (let i = 0; i < fl; i++) baseY += floorH[i] || 2.9;
        map.set(r.projectId, {
          houseId: houseData.id,
          offsetX: r.offsetX,
          offsetZ: r.offsetZ,
          baseY,
          rotationY: r.rotationY,
        });
      }
      return map;
    },
    []
  );

  const syncHouseToRoomFiles = useCallback(
    (houseData: House, includeScenery = true) => {
      const hs = houseData.sceneSettings;
      setProjects((prev) => {
        const placements = computeHousePlacements(houseData, prev);
        if (placements.size === 0) return prev;
        let changed = false;
        const now = new Date().toISOString();
        const nextList = prev.map((p) => {
          const hp = placements.get(p.id);
          if (!hp) return p;
          const prevHp = p.housePlacement;
          const hpChanged =
            !prevHp ||
            prevHp.houseId !== hp.houseId ||
            prevHp.offsetX !== hp.offsetX ||
            prevHp.offsetZ !== hp.offsetZ ||
            prevHp.baseY !== hp.baseY ||
            prevHp.rotationY !== hp.rotationY;

          const wantScenery =
            includeScenery && hs && (Boolean(hs.scenery) || hs.timeOfDay !== undefined);
          const scChanged =
            wantScenery &&
            (JSON.stringify(p.sceneSettings?.scenery || null) !==
              JSON.stringify(hs!.scenery || null) ||
              (hs!.timeOfDay !== undefined && p.sceneSettings?.timeOfDay !== hs!.timeOfDay));

          if (!hpChanged && !scChanged) return p;
          changed = true;
          return {
            ...p,
            housePlacement: hp,
            ...(wantScenery
              ? {
                  sceneSettings: {
                    ...(p.sceneSettings || {}),
                    ...(hs!.scenery ? { scenery: hs!.scenery } : {}),
                    ...(hs!.timeOfDay !== undefined ? { timeOfDay: hs!.timeOfDay } : {}),
                    ...(hs!.environment ? { environment: hs!.environment } : {}),
                  },
                }
              : {}),
            updatedAt: now,
          };
        });
        return changed ? nextList : prev;
      });
    },
    [computeHousePlacements]
  );

  const syncHouseSceneryToRooms = useCallback(
    (houseData: House) => syncHouseToRoomFiles(houseData, true),
    [syncHouseToRoomFiles]
  );

  const handleUpdateHouse = (updated: House) => {
    setHouses((list) => list.map((h) => (h.id === updated.id ? updated : h)));
    // Automatically persist BOTH room positions AND house scenery into every room file inside that House!
    syncHouseToRoomFiles(updated, true);
  };

  const handleDeleteHouse = (id: string) => {
    setHouses((prev) => prev.filter((h) => h.id !== id));
    if (activeHouseId === id) setActiveHouseId(null);
    if (returnToHouseId === id) setReturnToHouseId(null);
  };

  const beginSeamlessVeil = useCallback(
    (
      capture?: {
        url: string;
        rect: { top: number; left: number; width: number; height: number };
      } | null
    ) => {
      if (!capture || !capture.url || capture.url.length < 200) return;
      setTransitionVeil(capture);
      // Failsafe clear if a canvas ever stalls
      window.setTimeout(() => {
        setTransitionVeil((cur) => (cur?.url === capture.url ? null : cur));
      }, 900);
    },
    []
  );

  const releaseSeamlessVeil = useCallback(() => {
    setTransitionVeil(null);
  }, []);

  const handleOpenRoomFromHouse = (
    projectId: string,
    captured?: {
      url: string;
      rect: { top: number; left: number; width: number; height: number };
    } | null
  ) => {
    if (captured) beginSeamlessVeil(captured);
    if (activeHouseId) {
      setReturnToHouseId(activeHouseId);
    }
    setActiveHouseId(null);
    setActiveProjectId(projectId);
  };

  // Ensure any room opened from House OR Dashboard persists its linked House's scenery & world position!
  useEffect(() => {
    if (!activeProjectId) return;
    const ownerHouse =
      (returnToHouseId ? houses.find((h) => h.id === returnToHouseId) : null) ||
      houses.find((h) => h.rooms.some((r) => r.projectId === activeProjectId));
    if (!ownerHouse) return;
    syncHouseToRoomFiles(ownerHouse, true);
  }, [activeProjectId, returnToHouseId, houses, syncHouseToRoomFiles]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const activeHouse = houses.find((h) => h.id === activeHouseId) || null;
  const returnHouse = houses.find((h) => h.id === returnToHouseId) || null;
  // ALWAYS resolve a linked House even when the room was opened directly from the Dashboard!
  const linkedHouseForActiveProject =
    returnHouse ||
    (activeProject ? houses.find((h) => h.rooms.some((r) => r.projectId === activeProject.id)) || null : null);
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
          enteredFromHouse={Boolean(returnHouse)}
          activeHouseId={linkedHouseForActiveProject?.id || null}
          activeHouseSceneSettings={linkedHouseForActiveProject?.sceneSettings}
          allHouses={houses}
          allProjects={projects}
          onCanvasReady={releaseSeamlessVeil}
          onPortalJump={(targetProjectId, houseId) => {
            setReturnToHouseId(houseId);
            setActiveHouseId(null);
            setActiveProjectId(targetProjectId);
          }}
          holdArrivalGhostFade={Boolean(transitionVeil)}
          onSelectSceneryHouse={(houseId) => {
            setReturnToHouseId(houseId);
            const targetH = houses.find((h) => h.id === houseId);
            if (targetH) syncHouseSceneryToRooms(targetH);
          }}
          onEnterHouse={(houseId, captured, exitPose) => {
            const exitingId = activeProject.id;
            const targetH = houses.find((h) => h.id === houseId);
            if (!targetH) return;
            if (captured) beginSeamlessVeil(captured);
            if (exitPose) {
              const inst = targetH.rooms.find((r) => r.projectId === exitingId);
              if (inst) {
                const fl = inst.floorLevel || 0;
                const floorH: Record<number, number> = {};
                for (const r of targetH.rooms) {
                  const rl = r.floorLevel || 0;
                  const p = projects.find((pr) => pr.id === r.projectId);
                  floorH[rl] = Math.max(floorH[rl] || 0, (p?.room.wallHeight || 2.74) + 0.16);
                }
                let baseY = 0;
                for (let i = 0; i < fl; i++) baseY += floorH[i] || 2.9;
                const c = Math.cos(inst.rotationY);
                const s = Math.sin(inst.rotationY);
                const toW = (v: [number, number, number]): [number, number, number] => [
                  inst.offsetX + v[0] * c + v[2] * s,
                  baseY + v[1],
                  inst.offsetZ - v[0] * s + v[2] * c,
                ];
                setReturnCameraPose({ pos: toW(exitPose.pos), target: toW(exitPose.target) });
              } else {
                setReturnCameraPose(null);
              }
            } else {
              setReturnCameraPose(null);
            }
            setActiveProjectId(null);
            setReturnFromProjectId(exitingId);
            setActiveHouseId(houseId);
            setReturnToHouseId(null);
          }}
          onUpdateProject={handleUpdateProject}
          onBack={(captured, exitPose) => {
            const exitingId = activeProject.id;
            if (returnToHouseId && captured) {
              beginSeamlessVeil(captured);
            }
            if (returnToHouseId && exitPose && returnHouse) {
              // Convert room-local exit pose into House world coordinates so the camera stays IDENTICAL across the swap!
              const inst = returnHouse.rooms.find((r) => r.projectId === exitingId);
              if (inst) {
                const fl = inst.floorLevel || 0;
                const floorH: Record<number, number> = {};
                for (const r of returnHouse.rooms) {
                  const rl = r.floorLevel || 0;
                  const p = projects.find((pr) => pr.id === r.projectId);
                  floorH[rl] = Math.max(floorH[rl] || 0, (p?.room.wallHeight || 2.74) + 0.16);
                }
                let baseY = 0;
                for (let i = 0; i < fl; i++) baseY += floorH[i] || 2.9;
                const c = Math.cos(inst.rotationY);
                const s = Math.sin(inst.rotationY);
                const toW = (v: [number, number, number]): [number, number, number] => [
                  inst.offsetX + v[0] * c + v[2] * s,
                  baseY + v[1],
                  inst.offsetZ - v[0] * s + v[2] * c,
                ];
                setReturnCameraPose({ pos: toW(exitPose.pos), target: toW(exitPose.target) });
              } else {
                setReturnCameraPose(null);
              }
            } else {
              setReturnCameraPose(null);
            }
            setActiveProjectId(null);
            if (returnToHouseId) {
              setReturnFromProjectId(exitingId);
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
          returnFromProjectId={returnFromProjectId}
          returnCameraPose={returnCameraPose}
          holdReturnReveal={Boolean(transitionVeil)}
          onCanvasReady={releaseSeamlessVeil}
          onReturnZoomDone={() => {
            setReturnFromProjectId(null);
            setReturnCameraPose(null);
          }}
          onUpdateHouse={handleUpdateHouse}
          onOpenRoom={handleOpenRoomFromHouse}
          onBack={() => {
            setActiveHouseId(null);
            setReturnToHouseId(null);
            setReturnFromProjectId(null);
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

      {showNewHouseModal && (
        <NewHouseModal
          defaultName={`House ${houses.length + 1}`}
          onClose={() => setShowNewHouseModal(false)}
          onConfirm={handleConfirmNewHouse}
        />
      )}

      {transitionVeil && (
        <img
          src={transitionVeil.url}
          alt=""
          className="fixed z-[70] pointer-events-none select-none"
          style={{
            top: transitionVeil.rect.top,
            left: transitionVeil.rect.left,
            width: transitionVeil.rect.width,
            height: transitionVeil.rect.height,
          }}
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
