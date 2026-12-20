import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuthUser, Project } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_VERCEL = Boolean(process.env.VERCEL);

const KV_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(
  /\/+$/,
  ''
);
const KV_TOKEN = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const USE_KV = Boolean(KV_URL && KV_TOKEN);

const DATA_DIR = IS_VERCEL ? '/tmp/forma3d_data' : path.resolve(__dirname, 'data');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SECRET_FILE = path.join(DATA_DIR, '.secret');

export type AuthStorageMode = 'cloud_kv' | 'local_disk' | 'ephemeral';

export function getAuthStorageMode(): AuthStorageMode {
  if (USE_KV) return 'cloud_kv';
  if (!IS_VERCEL) return 'local_disk';
  return 'ephemeral';
}

function ensureLocalDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
}

// Persistent HMAC secret for signed session tokens
let cachedSecret: string | null = null;
function getAuthSecret(): string {
  if (cachedSecret) return cachedSecret;
  const fromEnv = (process.env.FORMA_AUTH_SECRET || process.env.AUTH_SECRET || '').trim();
  if (fromEnv) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  try {
    ensureLocalDirs();
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        cachedSecret = existing;
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, 'utf8');
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = 'forma3d-fallback-ephemeral-secret-key-change-in-prod';
    return cachedSecret;
  }
}

// Upstash / Vercel KV REST helpers (zero extra npm deps)
async function kvGet<T>(key: string): Promise<T | null> {
  const res = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { result?: string | null };
  if (!json.result) return null;
  try {
    return JSON.parse(json.result) as T;
  } catch {
    return null;
  }
}

async function kvSet(key: string, value: unknown): Promise<void> {
  const res = await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(JSON.stringify(value)),
  });
  if (!res.ok) {
    throw new Error(`KV storage error (${res.status})`);
  }
}

interface StoredUserRecord extends AuthUser {
  passwordHash: string;
  passwordSalt: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash: derived, salt: s };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Signed stateless Bearer token (30-day expiry)
interface TokenPayload {
  uid: string;
  email: string;
  name: string;
  createdAt: string;
  exp: number;
}

export function createSessionToken(user: AuthUser): string {
  const payload: TokenPayload = {
    uid: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token?: string): AuthUser | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const expected = crypto.createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.uid || !payload.email || Date.now() > payload.exp) return null;
    return {
      id: payload.uid,
      name: payload.name,
      email: payload.email,
      createdAt: payload.createdAt,
    };
  } catch {
    return null;
  }
}

// User store accessors
function readLocalUsers(): Record<string, StoredUserRecord> {
  try {
    ensureLocalDirs();
    if (!fs.existsSync(USERS_FILE)) return {};
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) as Record<string, StoredUserRecord>;
  } catch {
    return {};
  }
}

function writeLocalUsers(users: Record<string, StoredUserRecord>) {
  ensureLocalDirs();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

async function getUserByEmail(emailNorm: string): Promise<StoredUserRecord | null> {
  if (USE_KV) {
    return await kvGet<StoredUserRecord>(`forma3d:user:${emailNorm}`);
  }
  const all = readLocalUsers();
  return all[emailNorm] || null;
}

async function saveUserRecord(record: StoredUserRecord): Promise<void> {
  if (USE_KV) {
    await kvSet(`forma3d:user:${record.email}`, record);
    return;
  }
  const all = readLocalUsers();
  all[record.email] = record;
  writeLocalUsers(all);
}

export async function registerUser(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: true; user: AuthUser; token: string } | { ok: false; error: string }> {
  const name = params.name.trim();
  const email = normalizeEmail(params.email || '');
  const password = params.password || '';

  if (!name || name.length < 2) {
    return { ok: false, error: 'Please enter your name (at least 2 characters).' };
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const existing = await getUserByEmail(email);
  if (existing) {
    return { ok: false, error: 'An account with this email already exists. Please sign in.' };
  }

  const { hash, salt } = hashPassword(password);
  const record: StoredUserRecord = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    createdAt: new Date().toISOString(),
    passwordHash: hash,
    passwordSalt: salt,
  };

  await saveUserRecord(record);

  const user: AuthUser = {
    id: record.id,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
  };
  return { ok: true, user, token: createSessionToken(user) };
}

export async function loginUser(params: {
  email: string;
  password: string;
}): Promise<{ ok: true; user: AuthUser; token: string } | { ok: false; error: string }> {
  const email = normalizeEmail(params.email || '');
  const password = params.password || '';

  if (!email || !password) {
    return { ok: false, error: 'Please enter your email and password.' };
  }

  const record = await getUserByEmail(email);
  if (!record || !verifyPassword(password, record.passwordSalt, record.passwordHash)) {
    return { ok: false, error: 'Invalid email or password.' };
  }

  const user: AuthUser = {
    id: record.id,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
  };
  return { ok: true, user, token: createSessionToken(user) };
}

// Per-user projects persistence
function sanitizeUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function getUserProjects(userId: string): Promise<Project[]> {
  const safeId = sanitizeUserId(userId);
  if (!safeId) return [];

  if (USE_KV) {
    const saved = await kvGet<Project[]>(`forma3d:projects:${safeId}`);
    return Array.isArray(saved) ? saved : [];
  }

  try {
    ensureLocalDirs();
    const file = path.join(PROJECTS_DIR, `${safeId}.json`);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? (parsed as Project[]) : [];
  } catch {
    return [];
  }
}

export async function saveUserProjects(userId: string, projects: Project[]): Promise<void> {
  const safeId = sanitizeUserId(userId);
  if (!safeId) return;

  if (USE_KV) {
    await kvSet(`forma3d:projects:${safeId}`, projects);
    return;
  }

  ensureLocalDirs();
  const file = path.join(PROJECTS_DIR, `${safeId}.json`);
  fs.writeFileSync(file, JSON.stringify(projects, null, 2), 'utf8');
}

export async function deleteUserProject(userId: string, projectId: string): Promise<Project[]> {
  const existing = await getUserProjects(userId);
  const next = existing.filter((p) => p.id !== projectId);
  await saveUserProjects(userId, next);
  return next;
}
