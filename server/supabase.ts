import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    !value ||
    lower.includes('your-project-id') ||
    lower.includes('your_supabase') ||
    lower.includes('my_supabase') ||
    lower === 'placeholder' ||
    lower.startsWith('my_')
  );
}

function diagnoseSupabaseUrl(rawUrl: string): {
  valid: boolean;
  normalizedOrigin: string;
  reason: string | null;
} {
  if (isPlaceholderValue(rawUrl)) {
    return { valid: false, normalizedOrigin: '', reason: 'still contains a placeholder value' };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedOrigin: '',
        reason: `uses protocol "${parsed.protocol}" instead of "https:"`,
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, normalizedOrigin: '', reason: 'does not contain a valid hostname' };
    }
    if (parsed.hostname === 'supabase.com' || parsed.hostname.endsWith('.supabase.com')) {
      return {
        valid: false,
        normalizedOrigin: '',
        reason:
          'points to the Supabase web dashboard (supabase.com) instead of your Project API URL (https://<project-ref>.supabase.co found under Project Settings → API)',
      };
    }
    if (parsed.hostname.endsWith('.supabase.co')) {
      return { valid: true, normalizedOrigin: parsed.origin, reason: null };
    }
    if (parsed.pathname && parsed.pathname !== '/') {
      return {
        valid: false,
        normalizedOrigin: '',
        reason: 'contains an extra URL path (use only the base https://<project-ref>.supabase.co URL)',
      };
    }
    return { valid: true, normalizedOrigin: parsed.origin, reason: null };
  } catch {
    if (/^[a-z0-9-]+\.supabase\.co$/i.test(rawUrl)) {
      return { valid: false, normalizedOrigin: '', reason: 'is missing the "https://" prefix' };
    }
    return { valid: false, normalizedOrigin: '', reason: 'is not a valid URL' };
  }
}

export interface SupabaseEnvDiagnostics {
  configured: boolean;
  hasUrl: boolean;
  urlValid: boolean;
  hasAnonKey: boolean;
  anonKeyValid: boolean;
  urlSource: string | null;
  keySource: string | null;
  missingVars: string[];
  errorMessage: string | null;
}

function resolveEnvWithSource(candidates: string[]): {
  value: string;
  source: string | null;
  isPlaceholder: boolean;
} {
  let placeholderMatch: { value: string; source: string } | null = null;
  for (const name of candidates) {
    const raw = process.env[name];
    if (!raw) continue;
    const cleaned = stripWrappingQuotes(raw);
    if (!cleaned) continue;
    if (isPlaceholderValue(cleaned)) {
      if (!placeholderMatch) placeholderMatch = { value: cleaned, source: name };
      continue;
    }
    return { value: cleaned, source: name, isPlaceholder: false };
  }
  if (placeholderMatch) {
    return { value: placeholderMatch.value, source: placeholderMatch.source, isPlaceholder: true };
  }
  return { value: '', source: null, isPlaceholder: false };
}

export function getSupabaseConfig(): {
  url: string;
  anonKey: string;
  diagnostics: SupabaseEnvDiagnostics;
} {
  const urlMatch = resolveEnvWithSource([
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
  ]);
  const keyMatch = resolveEnvWithSource([
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
  ]);

  const rawUrl = urlMatch.isPlaceholder ? '' : urlMatch.value.replace(/\/+$/, '');
  const anonKey = keyMatch.isPlaceholder ? '' : keyMatch.value;

  const hasUrl = Boolean(rawUrl);
  const urlCheck = hasUrl
    ? diagnoseSupabaseUrl(rawUrl)
    : { valid: false, normalizedOrigin: '', reason: null };
  const urlValid = hasUrl && urlCheck.valid;
  const hasAnonKey = Boolean(anonKey);
  const anonKeyValid = hasAnonKey && !isPlaceholderValue(anonKey) && anonKey.length >= 20;

  const missingVars: string[] = [];
  if (!hasUrl) missingVars.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!hasAnonKey) missingVars.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');

  let errorMessage: string | null = null;
  if (!hasUrl || !hasAnonKey) {
    errorMessage = `Supabase authentication is not configured. Missing environment variable${
      missingVars.length > 1 ? 's' : ''
    }: ${missingVars.join(' and ')}.`;
  } else if (!urlValid) {
    errorMessage = `Invalid Supabase URL configured in ${urlMatch.source}: ${urlCheck.reason}.`;
  } else if (!anonKeyValid) {
    errorMessage = `Invalid Supabase anon/publishable key configured in ${keyMatch.source}.`;
  }

  return {
    url: urlValid ? urlCheck.normalizedOrigin : '',
    anonKey: anonKeyValid ? anonKey : '',
    diagnostics: {
      configured: urlValid && anonKeyValid,
      hasUrl,
      urlValid,
      hasAnonKey,
      anonKeyValid,
      urlSource: urlMatch.isPlaceholder ? null : urlMatch.source,
      keySource: keyMatch.isPlaceholder ? null : keyMatch.source,
      missingVars,
      errorMessage,
    },
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().diagnostics.configured;
}

/**
 * Public anon client used strictly for Supabase Auth flows
 * (signUp, signInWithPassword, getUser, refreshSession, resend).
 * Creates a fresh stateless client per call to avoid shared in-memory GoTrue session state across requests.
 * Never uses or exposes the service role key.
 */
export function getSupabaseAnonClient(): SupabaseClient | null {
  const { url, anonKey, diagnostics } = getSupabaseConfig();
  if (!diagnostics.configured || !url || !anonKey) {
    return null;
  }
  try {
    return createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  } catch {
    return null;
  }
}

/**
 * Per-request user-scoped Supabase client forwarding the authenticated user's Bearer JWT
 * along with the public anon/publishable key so PostgreSQL Row Level Security (auth.uid() = user_id)
 * is enforced natively on every database query.
 */
export function getSupabaseUserClient(accessToken: string): SupabaseClient | null {
  const { url, anonKey, diagnostics } = getSupabaseConfig();
  if (!diagnostics.configured || !url || !anonKey || !accessToken) {
    return null;
  }
  try {
    return createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  } catch {
    return null;
  }
}
