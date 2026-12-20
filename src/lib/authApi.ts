import type { AuthUser, House, Project } from '../../shared/types';

const TOKEN_KEY = 'forma3d_auth_token_v1';
const USER_KEY = 'forma3d_auth_user_v1';

export type AuthStorageMode = 'cloud_kv' | 'local_disk' | 'ephemeral';

export function loadAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function saveAuthSession(token: string, user: AuthUser) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function loadCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && p.id && p.email ? (p as AuthUser) : null;
  } catch {
    return null;
  }
}

export function loadUserLocalProjectsCache(userId: string): Project[] {
  try {
    const raw = localStorage.getItem(`forma3d_user_projects_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Project[]) : [];
  } catch {
    return [];
  }
}

export function saveUserLocalProjectsCache(userId: string, projects: Project[]) {
  try {
    localStorage.setItem(`forma3d_user_projects_${userId}`, JSON.stringify(projects));
  } catch {
    // ignore quota errors
  }
}

export function loadUserLocalHousesCache(userId: string): House[] {
  try {
    const raw = localStorage.getItem(`forma3d_user_houses_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as House[]) : [];
  } catch {
    return [];
  }
}

export function saveUserLocalHousesCache(userId: string, houses: House[]) {
  try {
    localStorage.setItem(`forma3d_user_houses_${userId}`, JSON.stringify(houses));
  } catch {
    // ignore quota errors
  }
}

function authHeaders(token?: string): HeadersInit {
  const t = token !== undefined ? token : loadAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (t) headers['Authorization'] = `Bearer ${t}`;
  return headers;
}

export async function apiAuthStatus(): Promise<{
  ok: boolean;
  storageMode: AuthStorageMode;
  persistent: boolean;
}> {
  try {
    const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
    if (!res.ok) return { ok: false, storageMode: 'ephemeral', persistent: false };
    return await res.json();
  } catch {
    return { ok: false, storageMode: 'ephemeral', persistent: false };
  }
}

export async function apiRegister(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{
  ok: boolean;
  user?: AuthUser;
  token?: string;
  storageMode?: AuthStorageMode;
  error?: string;
}> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return await res.json();
}

export async function apiLogin(payload: {
  email: string;
  password: string;
}): Promise<{
  ok: boolean;
  user?: AuthUser;
  token?: string;
  storageMode?: AuthStorageMode;
  error?: string;
}> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return await res.json();
}

export async function apiLogout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    // ignore
  }
}

export async function apiGetMe(token?: string): Promise<{
  ok: boolean;
  user?: AuthUser;
  storageMode?: AuthStorageMode;
}> {
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      headers: authHeaders(token),
    });
    if (!res.ok) return { ok: false };
    return await res.json();
  } catch {
    return { ok: false };
  }
}

export async function apiFetchAccountProjects(token?: string): Promise<{
  ok: boolean;
  projects?: Project[];
  storageMode?: AuthStorageMode;
  error?: string;
}> {
  const res = await fetch('/api/projects', {
    credentials: 'same-origin',
    headers: authHeaders(token),
  });
  return await res.json();
}

export async function apiSaveAccountProjects(
  projects: Project[],
  token?: string
): Promise<{ ok: boolean; count?: number; storageMode?: AuthStorageMode; error?: string }> {
  const res = await fetch('/api/projects', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: authHeaders(token),
    body: JSON.stringify({ projects }),
  });
  return await res.json();
}

export async function apiFetchAccountHouses(token?: string): Promise<{
  ok: boolean;
  houses?: House[];
  storageMode?: AuthStorageMode;
  error?: string;
}> {
  const res = await fetch('/api/houses', {
    credentials: 'same-origin',
    headers: authHeaders(token),
  });
  return await res.json();
}

export async function apiSaveAccountHouses(
  houses: House[],
  token?: string
): Promise<{ ok: boolean; count?: number; storageMode?: AuthStorageMode; error?: string }> {
  const res = await fetch('/api/houses', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: authHeaders(token),
    body: JSON.stringify({ houses }),
  });
  return await res.json();
}
