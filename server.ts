import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  assertSameOriginOrCustomHeader,
  authenticateDemoUser,
  clearSessionCookie,
  fetchOrCreateSupabaseProfile,
  getDemoUserById,
  getOrCreateDemoQuickUser,
  registerDemoUser,
  resolveRequestAuth,
  setSessionCookie,
  updateDemoUserProfile,
  type RequestAuthContext,
} from './server/auth.ts';
import {
  GeminiServiceError,
  generateDailyRecommendationsWithGemini,
  generateStudyPlanWithGemini,
  getGeminiQuotaStatus,
  prioritizeTasksWithGemini,
} from './server/gemini.ts';
import {
  getSupabaseAnonClient,
  getSupabaseConfig,
  getSupabaseUserClient,
  isSupabaseConfigured,
} from './server/supabase.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface AuthenticatedRequest extends express.Request {
  auth?: RequestAuthContext;
}

function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function sanitizeString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function resolveEmailRedirectUrl(req: express.Request): string | undefined {
  const candidates: string[] = [];
  const origin = req.get('origin')?.trim();
  if (origin) candidates.push(origin);
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && !appUrl.includes('MY_APP_URL')) candidates.push(appUrl);
  const host = (req.get('x-forwarded-host') || req.get('host'))?.trim();
  if (host) {
    const proto =
      req.get('x-forwarded-proto')?.split(',')[0].trim() || (req.secure ? 'https' : 'http');
    candidates.push(`${proto}://${host}`);
  }
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}/signin?confirmed=1`;
      }
    } catch {
      // skip invalid candidate
    }
  }
  return undefined;
}

function sendGeminiErrorResponse(res: express.Response, error: unknown, fallbackMessage: string) {
  if (error instanceof GeminiServiceError) {
    return res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
      quotaExhausted: error.quotaExhausted,
      retryAfterSeconds: error.retryAfterSeconds,
    });
  }
  const errObj = error as Error & { statusCode?: number };
  return res.status(errObj?.statusCode || 500).json({
    error: errObj?.message || fallbackMessage,
    code: 'UNKNOWN_ERROR',
    quotaExhausted: false,
    retryAfterSeconds: 0,
  });
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const auth = await resolveRequestAuth(req, res);
    if (!auth) {
      return res.status(401).json({
        error: 'Authentication required. Please sign in to continue.',
        code: 'UNAUTHORIZED',
      });
    }
    req.auth = auth;
    return next();
  } catch {
    return res.status(401).json({
      error: 'Your session has expired. Please sign in again.',
      code: 'UNAUTHORIZED',
    });
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Enforce Origin / custom header CSRF protection on all state-changing /api requests
  app.use('/api', (req, res, next) => {
    if (!assertSameOriginOrCustomHeader(req)) {
      return res.status(403).json({
        error: 'Blocked cross-origin state-changing request.',
      });
    }
    return next();
  });

  // Health & integration status endpoint (never exposes secrets)
  app.get('/api/health', (_req, res) => {
    const { diagnostics } = getSupabaseConfig();
    res.json({
      ok: true,
      mode: diagnostics.configured ? 'supabase' : 'demo',
      supabaseConfigured: diagnostics.configured,
      supabaseError: diagnostics.errorMessage,
      missingSupabaseVars: diagnostics.missingVars,
      geminiConfigured: isGeminiConfigured(),
      aiStatus: getGeminiQuotaStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      geminiConfigured: isGeminiConfigured(),
      ...getGeminiQuotaStatus(),
    });
  });

  // ---------------------------------------------------------------------------
  // Authentication & Profile Routes
  // ---------------------------------------------------------------------------
  app.get('/api/auth/session', async (req, res) => {
    const { diagnostics } = getSupabaseConfig();
    const supabaseConfigured = diagnostics.configured;
    const authMode = supabaseConfigured ? 'supabase' : 'demo';

    try {
      const auth = await resolveRequestAuth(req, res);
      if (!auth) {
        return res.json({
          authenticated: false,
          authMode,
          supabaseConfigured,
          supabaseError: diagnostics.errorMessage,
          missingSupabaseVars: diagnostics.missingVars,
          user: null,
          profile: null,
        });
      }

      if (auth.user.authMode === 'supabase' && auth.accessToken) {
        let profile = null;
        let schemaError: string | null = null;
        try {
          profile = await fetchOrCreateSupabaseProfile({
            accessToken: auth.accessToken,
            userId: auth.user.id,
            email: auth.user.email,
            fallbackFullName: auth.user.fullName,
          });
        } catch (err) {
          schemaError = err instanceof Error ? err.message : 'Unable to load Supabase profile.';
        }

        const resolvedFullName = profile?.fullName || auth.user.fullName;
        return res.json({
          authenticated: true,
          authMode: 'supabase',
          supabaseConfigured: true,
          supabaseError: schemaError,
          missingSupabaseVars: [],
          user: {
            ...auth.user,
            fullName: resolvedFullName,
          },
          profile,
        });
      }

      const demoRecord = getDemoUserById(auth.user.id);
      return res.json({
        authenticated: true,
        authMode: 'demo',
        supabaseConfigured: false,
        supabaseError: diagnostics.errorMessage,
        missingSupabaseVars: diagnostics.missingVars,
        user: auth.user,
        profile: {
          id: auth.user.id,
          fullName: demoRecord?.fullName || auth.user.fullName,
          email: demoRecord?.email || auth.user.email,
          university: demoRecord?.university || 'CampusFlow University',
          major: demoRecord?.major || 'Undergraduate Studies',
          currentSemester: demoRecord?.currentSemester || 'Current Semester',
          dailyGoalHours: demoRecord?.dailyGoalHours ?? 4,
          avatarUrl: '',
        },
      });
    } catch {
      return res.json({
        authenticated: false,
        authMode,
        supabaseConfigured,
        supabaseError: diagnostics.errorMessage,
        missingSupabaseVars: diagnostics.missingVars,
        user: null,
        profile: null,
      });
    }
  });

  app.post('/api/auth/signup', async (req, res) => {
    const { diagnostics } = getSupabaseConfig();
    if (!diagnostics.configured) {
      return res.status(503).json({
        error:
          diagnostics.errorMessage ||
          'Supabase authentication is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
        code: 'SUPABASE_NOT_CONFIGURED',
        missingSupabaseVars: diagnostics.missingVars,
      });
    }

    const fullName = sanitizeString(req.body?.fullName, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const anon = getSupabaseAnonClient();
    if (!anon) {
      return res.status(503).json({
        error: 'Supabase authentication client is unavailable.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
    }

    const emailRedirectTo = resolveEmailRedirectUrl(req);
    const { data, error } = await anon.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
        ...(emailRedirectTo ? { emailRedirectTo } : {}),
      },
    });

    if (error) {
      const status = /already registered|already exists/i.test(error.message) ? 409 : 400;
      return res.status(status).json({ error: error.message });
    }

    if (!data.user) {
      return res.status(400).json({ error: 'Unable to complete registration. Please try again.' });
    }

    // Supabase returns a user with empty identities array when email already exists and confirmation is enabled
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return res.status(409).json({
        error: 'An account with this email address already exists. Please sign in instead.',
      });
    }

    if (!data.session) {
      return res.status(201).json({
        authenticated: false,
        requiresEmailConfirmation: true,
        authMode: 'supabase',
        message:
          'Account created! Please check your email inbox to confirm your address before signing in.',
      });
    }

    let profile = null;
    let schemaError: string | null = null;
    try {
      profile = await fetchOrCreateSupabaseProfile({
        accessToken: data.session.access_token,
        userId: data.user.id,
        email: data.user.email || email,
        fallbackFullName: fullName,
      });
    } catch (err) {
      schemaError =
        err instanceof Error
          ? err.message
          : 'Supabase database schema is not initialized. Please run supabase/schema.sql.';
    }

    const fallbackProfile = {
      id: data.user.id,
      fullName,
      email: data.user.email || email,
      university: '',
      major: '',
      currentSemester: 'Current Semester',
      dailyGoalHours: 4,
      avatarUrl: '',
    };
    const finalProfile = profile || fallbackProfile;
    const resolvedName = finalProfile.fullName || fullName;

    setSessionCookie(req, res, {
      mode: 'supabase',
      userId: data.user.id,
      email: data.user.email || email,
      fullName: resolvedName,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    return res.status(201).json({
      authenticated: true,
      requiresEmailConfirmation: false,
      authMode: 'supabase',
      supabaseConfigured: true,
      supabaseError: schemaError,
      user: {
        id: data.user.id,
        email: data.user.email || email,
        fullName: resolvedName,
        authMode: 'supabase',
      },
      profile: finalProfile,
    });
  });

  app.post('/api/auth/resend-confirmation', async (req, res) => {
    const { diagnostics } = getSupabaseConfig();
    if (!diagnostics.configured) {
      return res.status(503).json({
        error:
          diagnostics.errorMessage ||
          'Supabase authentication is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
    }

    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const anon = getSupabaseAnonClient();
    if (!anon) {
      return res.status(503).json({
        error: 'Supabase authentication client is unavailable.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
    }

    const emailRedirectTo = resolveEmailRedirectUrl(req);
    const { error } = await anon.auth.resend({
      type: 'signup',
      email,
      options: emailRedirectTo ? { emailRedirectTo } : undefined,
    });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    return res.json({
      ok: true,
      message:
        'A fresh confirmation email has been sent. Please check your inbox and spam folder, then sign in.',
    });
  });

  app.post('/api/auth/signin', async (req, res) => {
    const { diagnostics } = getSupabaseConfig();
    if (!diagnostics.configured) {
      return res.status(503).json({
        error:
          diagnostics.errorMessage ||
          'Supabase authentication is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
        code: 'SUPABASE_NOT_CONFIGURED',
        missingSupabaseVars: diagnostics.missingVars,
      });
    }

    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Please enter your password.' });
    }

    const anon = getSupabaseAnonClient();
    if (!anon) {
      return res.status(503).json({
        error: 'Supabase authentication client is unavailable.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
    }

    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      const msg = error?.message || 'Invalid email address or password.';
      const isUnconfirmed =
        /email not confirmed/i.test(msg) ||
        (error as { code?: string } | null)?.code === 'email_not_confirmed';
      return res.status(401).json({
        error: isUnconfirmed
          ? 'Your email address is not confirmed yet. Please click the confirmation link in your email or resend a new link below.'
          : msg,
        ...(isUnconfirmed ? { code: 'EMAIL_NOT_CONFIRMED' } : {}),
      });
    }

    const fallbackName =
      (data.user.user_metadata?.full_name as string | undefined)?.trim() ||
      data.user.email?.split('@')[0] ||
      'Student';

    let profile = null;
    let schemaError: string | null = null;
    try {
      profile = await fetchOrCreateSupabaseProfile({
        accessToken: data.session.access_token,
        userId: data.user.id,
        email: data.user.email || email,
        fallbackFullName: fallbackName,
      });
    } catch (err) {
      schemaError =
        err instanceof Error
          ? err.message
          : 'Supabase database schema is not initialized. Please run supabase/schema.sql.';
    }

    const fallbackProfile = {
      id: data.user.id,
      fullName: fallbackName,
      email: data.user.email || email,
      university: '',
      major: '',
      currentSemester: 'Current Semester',
      dailyGoalHours: 4,
      avatarUrl: '',
    };
    const finalProfile = profile || fallbackProfile;
    const resolvedName = finalProfile.fullName || fallbackName;

    setSessionCookie(req, res, {
      mode: 'supabase',
      userId: data.user.id,
      email: data.user.email || email,
      fullName: resolvedName,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    return res.json({
      authenticated: true,
      authMode: 'supabase',
      supabaseConfigured: true,
      supabaseError: schemaError,
      user: {
        id: data.user.id,
        email: data.user.email || email,
        fullName: resolvedName,
        authMode: 'supabase',
      },
      profile: finalProfile,
    });
  });

  app.post('/api/auth/demo', (req, res) => {
    if (isSupabaseConfigured()) {
      return res.status(403).json({
        error: 'Demo sign-in is disabled while Supabase Authentication is configured.',
      });
    }

    const demoUser = getOrCreateDemoQuickUser();
    setSessionCookie(req, res, {
      mode: 'demo',
      userId: demoUser.id,
      email: demoUser.email,
      fullName: demoUser.fullName,
    });

    return res.json({
      authenticated: true,
      authMode: 'demo',
      supabaseConfigured: false,
      user: {
        id: demoUser.id,
        email: demoUser.email,
        fullName: demoUser.fullName,
        authMode: 'demo',
      },
      profile: {
        id: demoUser.id,
        fullName: demoUser.fullName,
        email: demoUser.email,
        university: demoUser.university,
        major: demoUser.major,
        currentSemester: demoUser.currentSemester,
        dailyGoalHours: demoUser.dailyGoalHours,
        avatarUrl: '',
      },
    });
  });

  app.post('/api/auth/signout', async (req, res) => {
    try {
      const auth = await resolveRequestAuth(req, res);
      if (auth?.user.authMode === 'supabase' && auth.accessToken) {
        const userClient = getSupabaseUserClient(auth.accessToken);
        await userClient?.auth.signOut();
      }
    } catch {
      // Always clear local session cookie even if upstream signOut fails
    }
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const fullName = sanitizeString(req.body?.fullName, 100);
    const university =
      req.body?.university !== undefined ? sanitizeString(req.body.university, 140) : undefined;
    const major = req.body?.major !== undefined ? sanitizeString(req.body.major, 140) : undefined;
    const currentSemester =
      req.body?.currentSemester !== undefined
        ? sanitizeString(req.body.currentSemester, 80)
        : undefined;
    const dailyGoalHours =
      req.body?.dailyGoalHours !== undefined ? Number(req.body.dailyGoalHours) : undefined;

    if (req.body?.fullName !== undefined && fullName.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    if (
      dailyGoalHours !== undefined &&
      (!Number.isFinite(dailyGoalHours) || dailyGoalHours < 1 || dailyGoalHours > 16)
    ) {
      return res.status(400).json({ error: 'Daily study goal must be between 1 and 16 hours.' });
    }

    if (auth.user.authMode === 'supabase' && auth.accessToken) {
      const client = getSupabaseUserClient(auth.accessToken);
      if (!client) {
        return res.status(503).json({ error: 'Supabase profile client is unavailable.' });
      }

      const updates: Record<string, unknown> = {
        user_id: auth.user.id,
        email: auth.user.email,
        updated_at: new Date().toISOString(),
      };
      if (fullName) updates.full_name = fullName;
      if (university !== undefined) updates.university = university;
      if (major !== undefined) updates.major = major;
      if (currentSemester !== undefined) updates.current_semester = currentSemester;
      if (dailyGoalHours !== undefined) {
        updates.daily_goal_hours = Math.min(16, Math.max(1, dailyGoalHours));
      }

      const { data, error } = await client
        .from('profiles')
        .upsert(updates, { onConflict: 'user_id' })
        .select('*')
        .maybeSingle();

      if (error) {
        return res.status(500).json({ error: error.message });
      }
      if (!data) {
        return res.status(404).json({ error: 'Profile not found.' });
      }

      if (fullName) {
        await client.auth.updateUser({
          data: { full_name: fullName },
        });
      }

      const nextName = String(data.full_name || auth.user.fullName);
      setSessionCookie(req, res, {
        mode: 'supabase',
        userId: auth.user.id,
        email: auth.user.email,
        fullName: nextName,
        accessToken: auth.tokens?.accessToken || auth.accessToken,
        refreshToken: auth.tokens?.refreshToken,
      });

      return res.json({
        user: {
          ...auth.user,
          fullName: nextName,
        },
        profile: {
          id: String(data.user_id || data.id),
          fullName: nextName,
          email: String(data.email || auth.user.email),
          university: String(data.university || ''),
          major: String(data.major || ''),
          currentSemester: String(data.current_semester || 'Current Semester'),
          dailyGoalHours: Number(data.daily_goal_hours || 4),
          avatarUrl: data.avatar_url ? String(data.avatar_url) : '',
        },
      });
    }

    // Demo mode profile update
    const updatedDemo = updateDemoUserProfile(auth.user.id, {
      ...(fullName ? { fullName } : {}),
      ...(university !== undefined ? { university } : {}),
      ...(major !== undefined ? { major } : {}),
      ...(currentSemester !== undefined ? { currentSemester } : {}),
      ...(dailyGoalHours !== undefined ? { dailyGoalHours } : {}),
    });

    if (!updatedDemo) {
      return res.status(404).json({ error: 'Profile not found.' });
    }

    setSessionCookie(req, res, {
      mode: 'demo',
      userId: updatedDemo.id,
      email: updatedDemo.email,
      fullName: updatedDemo.fullName,
    });

    return res.json({
      user: {
        ...auth.user,
        fullName: updatedDemo.fullName,
      },
      profile: {
        id: updatedDemo.id,
        fullName: updatedDemo.fullName,
        email: updatedDemo.email,
        university: updatedDemo.university,
        major: updatedDemo.major,
        currentSemester: updatedDemo.currentSemester,
        dailyGoalHours: updatedDemo.dailyGoalHours,
        avatarUrl: '',
      },
    });
  });

  // ---------------------------------------------------------------------------
  // Subjects REST API (User-scoped & RLS-enforced)
  // ---------------------------------------------------------------------------
  app.get('/api/subjects', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const { data, error } = await supabase
      .from('subjects')
      .select('*')
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: true });
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.post('/api/subjects', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const name = sanitizeString(req.body?.name, 120);
    const code = sanitizeString(req.body?.code, 32);
    const description = sanitizeString(req.body?.description, 500);
    const color = sanitizeString(req.body?.color, 32) || '#879B79';
    const semester = sanitizeString(req.body?.semester, 64) || 'Fall Semester';
    const credits = Math.min(12, Math.max(1, Number(req.body?.credits) || 3));
    const instructor = sanitizeString(req.body?.instructor, 120);

    if (!name || !code) {
      return res.status(400).json({ error: 'Subject name and code are required.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({
        mode: 'demo',
        data: { name, code, description, color, semester, credits, instructor },
      });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    const { data, error } = await supabase
      .from('subjects')
      .insert([{ user_id: auth.user.id, name, code, description, color, semester, credits, instructor }])
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ mode: 'supabase', data });
  });

  app.put('/api/subjects/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    const name = sanitizeString(req.body?.name, 120);
    const code = sanitizeString(req.body?.code, 32);
    if (!id || !name || !code) {
      return res.status(400).json({ error: 'Valid subject id, name, and code are required.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: { id, ...req.body } });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    const { data, error } = await supabase
      .from('subjects')
      .update({
        name,
        code,
        description: sanitizeString(req.body?.description, 500),
        color: sanitizeString(req.body?.color, 32) || '#879B79',
        semester: sanitizeString(req.body?.semester, 64),
        credits: Math.min(12, Math.max(1, Number(req.body?.credits) || 3)),
        instructor: sanitizeString(req.body?.instructor, 120),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select()
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }
    if (!data) {
      return res.status(404).json({ error: 'Subject not found.' });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.delete('/api/subjects/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    if (!id) {
      return res.status(400).json({ error: 'Subject ID is required.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', deleted: id });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    const { error } = await supabase
      .from('subjects')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', deleted: id });
  });

  // ---------------------------------------------------------------------------
  // Tasks REST API (User-scoped & RLS-enforced)
  // ---------------------------------------------------------------------------
  app.get('/api/tasks', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('user_id', auth.user.id)
      .order('due_date', { ascending: true });
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.post('/api/tasks', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const title = sanitizeString(req.body?.title, 180);
    const subjectId = sanitizeString(req.body?.subjectId, 80);
    const dueDate = sanitizeString(req.body?.dueDate, 20);
    const priority = req.body?.priority;
    const status = req.body?.status || 'Pending';
    const rawEstimated = Number(req.body?.estimatedMinutes ?? 60);
    const estimatedMinutes = Number.isFinite(rawEstimated)
      ? Math.min(1440, Math.max(5, Math.round(rawEstimated)))
      : 60;

    if (!title || !subjectId || !dueDate) {
      return res.status(400).json({ error: 'Title, subjectId, and dueDate are required.' });
    }
    if (!['Low', 'Medium', 'High'].includes(priority)) {
      return res.status(400).json({ error: 'Priority must be Low, Medium, or High.' });
    }
    if (!['Pending', 'In Progress', 'Completed'].includes(status)) {
      return res.status(400).json({ error: 'Status must be Pending, In Progress, or Completed.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: req.body });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    const { data: ownedSubject } = await supabase
      .from('subjects')
      .select('id')
      .eq('id', subjectId)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (!ownedSubject) {
      return res.status(400).json({ error: 'Selected subject was not found in your account.' });
    }

    const { data, error } = await supabase
      .from('tasks')
      .insert([
        {
          user_id: auth.user.id,
          title,
          description: sanitizeString(req.body?.description, 1000),
          subject_id: subjectId,
          priority,
          status,
          due_date: dueDate,
          estimated_minutes: estimatedMinutes,
          completed_at: status === 'Completed' ? new Date().toISOString() : null,
        },
      ])
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ mode: 'supabase', data });
  });

  app.patch('/api/tasks/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    if (!id) {
      return res.status(400).json({ error: 'Task ID is required.' });
    }

    if (req.body?.priority !== undefined && !['Low', 'Medium', 'High'].includes(req.body.priority)) {
      return res.status(400).json({ error: 'Priority must be Low, Medium, or High.' });
    }
    if (
      req.body?.status !== undefined &&
      !['Pending', 'In Progress', 'Completed'].includes(req.body.status)
    ) {
      return res.status(400).json({ error: 'Status must be Pending, In Progress, or Completed.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: { id, ...req.body } });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    if (req.body?.subjectId !== undefined) {
      const nextSubjectId = sanitizeString(req.body.subjectId, 80);
      const { data: ownedSubject } = await supabase
        .from('subjects')
        .select('id')
        .eq('id', nextSubjectId)
        .eq('user_id', auth.user.id)
        .maybeSingle();
      if (!ownedSubject) {
        return res.status(400).json({ error: 'Selected subject was not found in your account.' });
      }
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (req.body?.title !== undefined) updates.title = sanitizeString(req.body.title, 180);
    if (req.body?.description !== undefined) updates.description = sanitizeString(req.body.description, 1000);
    if (req.body?.subjectId !== undefined) updates.subject_id = sanitizeString(req.body.subjectId, 80);
    if (req.body?.priority !== undefined) updates.priority = req.body.priority;
    if (req.body?.status !== undefined) {
      updates.status = req.body.status;
      updates.completed_at = req.body.status === 'Completed' ? new Date().toISOString() : null;
    }
    if (req.body?.dueDate !== undefined) updates.due_date = sanitizeString(req.body.dueDate, 20);
    if (req.body?.estimatedMinutes !== undefined) {
      const mins = Number(req.body.estimatedMinutes);
      if (!Number.isFinite(mins) || mins < 5 || mins > 1440) {
        return res.status(400).json({ error: 'Estimated minutes must be between 5 and 1440.' });
      }
      updates.estimated_minutes = Math.round(mins);
    }

    const { data, error } = await supabase
      .from('tasks')
      .update(updates)
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select()
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }
    if (!data) {
      return res.status(404).json({ error: 'Task not found.' });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.delete('/api/tasks/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    if (!id) {
      return res.status(400).json({ error: 'Task ID is required.' });
    }

    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', deleted: id });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }

    const { error } = await supabase
      .from('tasks')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', deleted: id });
  });

  // ---------------------------------------------------------------------------
  // Calendar Events & Study Plans REST API (User-scoped & RLS-enforced)
  // ---------------------------------------------------------------------------
  app.get('/api/calendar-events', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const { data, error } = await supabase
      .from('calendar_events')
      .select('*')
      .eq('user_id', auth.user.id)
      .order('event_date', { ascending: true });
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.post('/api/calendar-events', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const title = sanitizeString(req.body?.title, 180);
    const date = sanitizeString(req.body?.date, 20);
    if (!title || !date) {
      return res.status(400).json({ error: 'Event title and date are required.' });
    }
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: req.body });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }
    const subjectId = req.body?.subjectId ? sanitizeString(req.body.subjectId, 80) : null;
    if (subjectId) {
      const { data: ownedSubject } = await supabase
        .from('subjects')
        .select('id')
        .eq('id', subjectId)
        .eq('user_id', auth.user.id)
        .maybeSingle();
      if (!ownedSubject) {
        return res.status(400).json({ error: 'Selected subject was not found in your account.' });
      }
    }

    const { data, error } = await supabase
      .from('calendar_events')
      .insert([
        {
          user_id: auth.user.id,
          title,
          description: sanitizeString(req.body?.description, 500),
          event_type: sanitizeString(req.body?.eventType, 32) || 'study_session',
          event_date: date,
          start_time: sanitizeString(req.body?.startTime, 10) || '09:00',
          end_time: sanitizeString(req.body?.endTime, 10) || '10:30',
          subject_id: subjectId,
          location: sanitizeString(req.body?.location, 120),
        },
      ])
      .select()
      .single();
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ mode: 'supabase', data });
  });

  app.delete('/api/calendar-events/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', deleted: id });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }
    const { error } = await supabase
      .from('calendar_events')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', deleted: id });
  });

  app.get('/api/study-plans', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(200).json({ mode: 'demo', data: [] });
    }
    const { data, error } = await supabase
      .from('study_plans')
      .select('*')
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false });
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', data });
  });

  app.post('/api/study-plans', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const title = sanitizeString(req.body?.title, 180);
    if (!title || !req.body?.plan) {
      return res.status(400).json({ error: 'Study plan title and payload are required.' });
    }
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', data: req.body });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }
    const { data, error } = await supabase
      .from('study_plans')
      .insert([
        {
          user_id: auth.user.id,
          title,
          inputs: req.body.inputs || {},
          plan_data: req.body.plan,
        },
      ])
      .select()
      .single();
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ mode: 'supabase', data });
  });

  app.delete('/api/study-plans/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 80);
    if (auth.user.authMode !== 'supabase' || !auth.accessToken) {
      return res.status(200).json({ mode: 'demo', deleted: id });
    }
    const supabase = getSupabaseUserClient(auth.accessToken);
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase client is unavailable.' });
    }
    const { error } = await supabase
      .from('study_plans')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json({ mode: 'supabase', deleted: id });
  });

  // ---------------------------------------------------------------------------
  // Gemini AI API Routes (Server-side only, authenticated users only)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/study-plan', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const {
        currentDate,
        availableHoursPerDay,
        sessionDurationMinutes,
        breakDurationMinutes,
        focusNotes,
        subjects,
        tasks,
        exams,
      } = req.body ?? {};

      if (!Array.isArray(subjects) || subjects.length === 0) {
        return res.status(400).json({ error: 'Please select at least one subject to study.' });
      }
      const hours = Number(availableHoursPerDay);
      const sessionMin = Number(sessionDurationMinutes);
      const breakMin = Number(breakDurationMinutes);

      if (!Number.isFinite(hours) || hours < 1 || hours > 16) {
        return res.status(400).json({ error: 'Available study hours per day must be between 1 and 16.' });
      }
      if (!Number.isFinite(sessionMin) || sessionMin < 15 || sessionMin > 180) {
        return res.status(400).json({ error: 'Study session duration must be between 15 and 180 minutes.' });
      }
      if (!Number.isFinite(breakMin) || breakMin < 5 || breakMin > 60) {
        return res.status(400).json({ error: 'Break duration must be between 5 and 60 minutes.' });
      }

      const plan = await generateStudyPlanWithGemini({
        currentDate: sanitizeString(currentDate, 20) || new Date().toISOString().slice(0, 10),
        availableHoursPerDay: hours,
        sessionDurationMinutes: sessionMin,
        breakDurationMinutes: breakMin,
        focusNotes: sanitizeString(focusNotes, 400),
        subjects,
        tasks: Array.isArray(tasks) ? tasks : [],
        exams: Array.isArray(exams) ? exams : [],
      });

      return res.json({ plan, generatedAt: new Date().toISOString() });
    } catch (error) {
      return sendGeminiErrorResponse(res, error, 'Failed to generate study plan.');
    }
  });

  app.post('/api/ai/prioritize', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentDate, tasks } = req.body ?? {};
      if (!Array.isArray(tasks) || tasks.length === 0) {
        return res.status(400).json({
          error:
            'You have no pending tasks to prioritize. Add an assignment or mark a completed task as pending.',
        });
      }

      const sanitizedTasks = tasks
        .filter((t) => t && typeof t === 'object' && sanitizeString(t.title, 200))
        .map((t, index) => ({
          id: sanitizeString(t.id, 80) || `task_${index + 1}`,
          title: sanitizeString(t.title, 200),
          description: sanitizeString(t.description, 1000),
          subjectName: sanitizeString(t.subjectName, 120) || 'General',
          priority: sanitizeString(t.priority, 20) || 'Medium',
          status: sanitizeString(t.status, 30) || 'Pending',
          dueDate: sanitizeString(t.dueDate, 20) || new Date().toISOString().slice(0, 10),
          estimatedMinutes: Math.max(5, Number(t.estimatedMinutes) || 60),
        }));

      if (sanitizedTasks.length === 0) {
        return res.status(400).json({
          error: 'No valid tasks were provided for prioritization.',
        });
      }

      const analysis = await prioritizeTasksWithGemini({
        currentDate: sanitizeString(currentDate, 20) || new Date().toISOString().slice(0, 10),
        tasks: sanitizedTasks,
      });

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).json({ ...analysis, generatedAt: new Date().toISOString() });
    } catch (error) {
      return sendGeminiErrorResponse(res, error, 'Failed to prioritize assignments.');
    }
  });

  app.post('/api/ai/recommendations', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentDate, stats, upcomingTasks, upcomingExams } = req.body ?? {};
      if (!stats || typeof stats.total !== 'number') {
        return res.status(400).json({ error: 'Valid student task statistics are required.' });
      }

      const result = await generateDailyRecommendationsWithGemini({
        currentDate: sanitizeString(currentDate, 20) || new Date().toISOString().slice(0, 10),
        stats,
        upcomingTasks: Array.isArray(upcomingTasks) ? upcomingTasks : [],
        upcomingExams: Array.isArray(upcomingExams) ? upcomingExams : [],
      });

      return res.status(200).json({ ...result, generatedAt: new Date().toISOString() });
    } catch (error) {
      return sendGeminiErrorResponse(res, error, 'Failed to generate daily recommendations.');
    }
  });

  // Never let unmatched /api/* requests or API errors fall through to Vite/SPA HTML (200)
  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    '/api',
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err?.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
      return res.status(err?.status || 500).json({
        error: err?.message || 'Internal server error.',
      });
    }
  );

  // ---------------------------------------------------------------------------
  // Vite Dev Middleware or Static Production Build
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusFlow server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start CampusFlow server:', err);
  process.exit(1);
});
