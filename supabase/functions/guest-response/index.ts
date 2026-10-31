import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createGuestResponseHandler, type RpcClient } from './handler.ts';

Deno.serve(createGuestResponseHandler({
  getEnv: (name) => Deno.env.get(name),
  createAdmin: (url, serviceRoleKey) => createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as RpcClient,
}));
