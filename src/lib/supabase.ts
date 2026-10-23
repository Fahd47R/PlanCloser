import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

const stripOpaqueBearer: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const authorization = headers.get('Authorization');
  if (authorization?.startsWith('Bearer sb_')) headers.delete('Authorization');
  return fetch(input, { ...init, headers });
};

export const supabase = url && publishableKey
  ? createClient(url, publishableKey, { global: { fetch: stripOpaqueBearer } })
  : null;

export function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local.');
  return supabase;
}
