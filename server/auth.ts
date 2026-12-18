import crypto from 'crypto';
import type express from 'express';
import { getSupabaseAnonClient, getSupabaseUserClient, isSupabaseConfigured } from './supabase.ts';

export type AuthMode = 'supabase' | 'demo';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  authMode: AuthMode;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken?: string;
}

export interface RequestAuthContext {
  user: AuthenticatedUser;
  accessToken?: string;
  tokens?: SessionTokens;
}

interface SessionCookiePayload {
  mode: AuthMode;
  userId: string;
  email: string;
  fullName: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt: number;
}

export const SESSION_COOKIE_NAME = 'cf_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// In-memory fallback session secret when SESSION_SECRET env var is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSessionKey(): Buffer {
  const raw = process.env.SESSION_SECRET?.trim();
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return EPHEMERAL_SECRET;
}

function encryptSessionPayload(payload: SessionCookiePayload): string {
  const key = getSessionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSessionPayload(token: string): SessionCookiePayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;

    const key = getSessionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as SessionCookiePayload;
    if (!parsed || !parsed.userId || !parsed.email || !parsed.expiresAt) return null;
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  if (req.secure) return true;
  const origin = req.get('origin');
  if (origin && origin.toLowerCase().startsWith('https://')) return true;
  const referer = req.get('referer');
  if (referer && referer.toLowerCase().startsWith('https://')) return true;
  const host = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
  if (host.endsWith('.run.app')) return true;
  return false;
}

function buildCookieString(req: express.Request, value: string, maxAgeSeconds: number): string {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setSessionCookie(
  req: express.Request,
  res: express.Response,
  payload: Omit<SessionCookiePayload, 'expiresAt'>
) {
  const sealed = encryptSessionPayload({
    ...payload,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  res.setHeader('Set-Cookie', buildCookieString(req, sealed, Math.floor(SESSION_TTL_MS / 1000)));
}

export function clearSessionCookie(req: express.Request, res: express.Response) {
  res.setHeader('Set-Cookie', buildCookieString(req, '', 0));
}

export function assertSameOriginOrCustomHeader(req: express.Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const customHeader = req.get('x-requested-with');
  if (customHeader === 'CampusFlow') {
    return true;
  }
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  // Allow non-browser API clients without cookies/origin if Bearer token is used
  if (!req.get('cookie') && req.get('authorization')?.startsWith('Bearer ')) {
    return true;
  }
  return false;
}

// =============================================================================
// Demo Authentication Store (Active ONLY when Supabase is not configured)
// =============================================================================

interface DemoAccountRecord {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  university: string;
  major: string;
  currentSemester: string;
  dailyGoalHours: number;
  createdAt: string;
  updatedAt: string;
}

const demoUsersByEmail = new Map<string, DemoAccountRecord>();
const demoUsersById = new Map<string, DemoAccountRecord>();

function hashDemoPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyDemoPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function makeDemoUserId(email: string): string {
  const digest = crypto.createHash('sha256').update(email.toLowerCase().trim()).digest('hex').slice(0, 12);
  return `demo_usr_${digest}`;
}

export function getOrCreateDemoQuickUser(): DemoAccountRecord {
  const email = 'demo.student@campusflow.local';
  const existing = demoUsersByEmail.get(email);
  if (existing) return existing;

  const now = new Date().toISOString();
  const record: DemoAccountRecord = {
    id: 'student_demo_01',
    email,
    fullName: 'Demo Student',
    // Random per-process credential for quick demo showcase login
    passwordHash: hashDemoPassword(crypto.randomBytes(24).toString('hex')),
    university: 'State Institute of Technology',
    major: 'B.S. Computer Science',
    currentSemester: 'Semester 5 · Fall',
    dailyGoalHours: 4,
    createdAt: now,
    updatedAt: now,
  };
  demoUsersByEmail.set(email, record);
  demoUsersById.set(record.id, record);
  return record;
}

export function registerDemoUser(params: {
  fullName: string;
  email: string;
  password: string;
}): { user?: DemoAccountRecord; error?: string } {
  const normalizedEmail = params.email.toLowerCase().trim();
  if (demoUsersByEmail.has(normalizedEmail)) {
    return { error: 'An account with this email address already exists.' };
  }
  const now = new Date().toISOString();
  const id = makeDemoUserId(normalizedEmail);
  const record: DemoAccountRecord = {
    id,
    email: normalizedEmail,
    fullName: params.fullName.trim(),
    passwordHash: hashDemoPassword(params.password),
    university: 'CampusFlow University',
    major: 'Undergraduate Studies',
    currentSemester: 'Current Semester',
    dailyGoalHours: 4,
    createdAt: now,
    updatedAt: now,
  };
  demoUsersByEmail.set(normalizedEmail, record);
  demoUsersById.set(record.id, record);
  return { user: record };
}

export function authenticateDemoUser(params: {
  email: string;
  password: string;
}): { user?: DemoAccountRecord; error?: string } {
  const normalizedEmail = params.email.toLowerCase().trim();
  const existing = demoUsersByEmail.get(normalizedEmail);
  if (!existing || !verifyDemoPassword(params.password, existing.passwordHash)) {
    return { error: 'Invalid email address or password.' };
  }
  return { user: existing };
}

export function getDemoUserById(userId: string): DemoAccountRecord | null {
  return demoUsersById.get(userId) || null;
}

export function restoreDemoUserFromSession(session: SessionCookiePayload): DemoAccountRecord {
  const existing = demoUsersById.get(session.userId);
  if (existing) return existing;
  const now = new Date().toISOString();
  const restored: DemoAccountRecord = {
    id: session.userId,
    email: session.email,
    fullName: session.fullName,
    passwordHash: hashDemoPassword(crypto.randomBytes(24).toString('hex')),
    university: session.userId === 'student_demo_01' ? 'State Institute of Technology' : 'CampusFlow University',
    major: session.userId === 'student_demo_01' ? 'B.S. Computer Science' : 'Undergraduate Studies',
    currentSemester: session.userId === 'student_demo_01' ? 'Semester 5 · Fall' : 'Current Semester',
    dailyGoalHours: 4,
    createdAt: now,
    updatedAt: now,
  };
  demoUsersByEmail.set(restored.email.toLowerCase(), restored);
  demoUsersById.set(restored.id, restored);
  return restored;
}

export function updateDemoUserProfile(
  userId: string,
  updates: Partial<Pick<DemoAccountRecord, 'fullName' | 'university' | 'major' | 'currentSemester' | 'dailyGoalHours'>>
): DemoAccountRecord | null {
  const record = demoUsersById.get(userId);
  if (!record) return null;
  if (typeof updates.fullName === 'string' && updates.fullName.trim()) {
    record.fullName = updates.fullName.trim();
  }
  if (typeof updates.university === 'string') record.university = updates.university.trim();
  if (typeof updates.major === 'string') record.major = updates.major.trim();
  if (typeof updates.currentSemester === 'string') record.currentSemester = updates.currentSemester.trim();
  if (typeof updates.dailyGoalHours === 'number' && Number.isFinite(updates.dailyGoalHours)) {
    record.dailyGoalHours = Math.min(16, Math.max(1, updates.dailyGoalHours));
  }
  record.updatedAt = new Date().toISOString();
  return record;
}

// =============================================================================
// Session Resolution Middleware (Supabase Auth + Demo Mode)
// =============================================================================

export async function resolveRequestAuth(
  req: express.Request,
  res: express.Response
): Promise<RequestAuthContext | null> {
  const supabaseConfigured = isSupabaseConfigured();
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  const bearerHeader = req.get('authorization');
  const bearerToken = bearerHeader?.startsWith('Bearer ') ? bearerHeader.slice(7).trim() : '';

  if (supabaseConfigured) {
    const anon = getSupabaseAnonClient();
    if (!anon) return null;

    const sessionPayload = rawCookie ? decryptSessionPayload(rawCookie) : null;
    const candidateAccessToken =
      bearerToken || (sessionPayload?.mode === 'supabase' ? sessionPayload.accessToken : undefined);

    if (!candidateAccessToken) {
      if (rawCookie) {
        clearSessionCookie(req, res);
      }
      return null;
    }

    const { data: userRes, error: userErr } = await anon.auth.getUser(candidateAccessToken);
    if (!userErr && userRes?.user) {
      const fullName =
        (userRes.user.user_metadata?.full_name as string | undefined)?.trim() ||
        userRes.user.email?.split('@')[0] ||
        'Student';
      return {
        user: {
          id: userRes.user.id,
          email: userRes.user.email || '',
          fullName,
          authMode: 'supabase',
        },
        accessToken: candidateAccessToken,
        tokens: {
          accessToken: candidateAccessToken,
          refreshToken: sessionPayload?.refreshToken,
        },
      };
    }

    // Attempt refresh token rotation if cookie has a refreshToken
    if (sessionPayload?.mode === 'supabase' && sessionPayload.refreshToken) {
      const { data: refreshRes, error: refreshErr } = await anon.auth.refreshSession({
        refresh_token: sessionPayload.refreshToken,
      });
      if (!refreshErr && refreshRes.session && refreshRes.user) {
        const fullName =
          (refreshRes.user.user_metadata?.full_name as string | undefined)?.trim() ||
          refreshRes.user.email?.split('@')[0] ||
          'Student';
        setSessionCookie(req, res, {
          mode: 'supabase',
          userId: refreshRes.user.id,
          email: refreshRes.user.email || '',
          fullName,
          accessToken: refreshRes.session.access_token,
          refreshToken: refreshRes.session.refresh_token,
        });
        return {
          user: {
            id: refreshRes.user.id,
            email: refreshRes.user.email || '',
            fullName,
            authMode: 'supabase',
          },
          accessToken: refreshRes.session.access_token,
          tokens: {
            accessToken: refreshRes.session.access_token,
            refreshToken: refreshRes.session.refresh_token,
          },
        };
      }
    }

    if (rawCookie) {
      clearSessionCookie(req, res);
    }
    return null;
  }

  // Demo Authentication Mode (only when explicitly initiated via /api/auth/demo while Supabase is unconfigured)
  if (!rawCookie) return null;
  const sessionPayload = decryptSessionPayload(rawCookie);
  if (!sessionPayload || sessionPayload.mode !== 'demo') return null;

  const demoUser = restoreDemoUserFromSession(sessionPayload);
  return {
    user: {
      id: demoUser.id,
      email: demoUser.email,
      fullName: demoUser.fullName,
      authMode: 'demo',
    },
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    Boolean(error.message && /relation .* does not exist|could not find the table/i.test(error.message))
  );
}

export async function fetchOrCreateSupabaseProfile(params: {
  accessToken: string;
  userId: string;
  email: string;
  fallbackFullName: string;
}) {
  const client = getSupabaseUserClient(params.accessToken);
  if (!client) return null;

  const { data: existing, error: selectErr } = await client
    .from('profiles')
    .select('*')
    .eq('user_id', params.userId)
    .maybeSingle();

  if (selectErr && isMissingTableError(selectErr)) {
    throw new Error(
      'Supabase database tables are not initialized. Please run supabase/schema.sql in your Supabase SQL Editor.'
    );
  }

  if (existing) {
    return {
      id: String(existing.user_id || existing.id),
      fullName: String(existing.full_name || params.fallbackFullName),
      email: String(existing.email || params.email),
      university: String(existing.university || ''),
      major: String(existing.major || ''),
      currentSemester: String(existing.current_semester || 'Current Semester'),
      dailyGoalHours: Number(existing.daily_goal_hours || 4),
      avatarUrl: existing.avatar_url ? String(existing.avatar_url) : '',
    };
  }

  const { data: inserted, error: upsertErr } = await client
    .from('profiles')
    .upsert(
      {
        user_id: params.userId,
        full_name: params.fallbackFullName,
        email: params.email,
        university: '',
        major: '',
        current_semester: 'Current Semester',
        daily_goal_hours: 4,
      },
      { onConflict: 'user_id' }
    )
    .select('*')
    .maybeSingle();

  if (upsertErr && isMissingTableError(upsertErr)) {
    throw new Error(
      'Supabase database tables are not initialized. Please run supabase/schema.sql in your Supabase SQL Editor.'
    );
  }

  if (inserted) {
    return {
      id: String(inserted.user_id || inserted.id),
      fullName: String(inserted.full_name || params.fallbackFullName),
      email: String(inserted.email || params.email),
      university: String(inserted.university || ''),
      major: String(inserted.major || ''),
      currentSemester: String(inserted.current_semester || 'Current Semester'),
      dailyGoalHours: Number(inserted.daily_goal_hours || 4),
      avatarUrl: inserted.avatar_url ? String(inserted.avatar_url) : '',
    };
  }

  return {
    id: params.userId,
    fullName: params.fallbackFullName,
    email: params.email,
    university: '',
    major: '',
    currentSemester: 'Current Semester',
    dailyGoalHours: 4,
    avatarUrl: '',
  };
}
