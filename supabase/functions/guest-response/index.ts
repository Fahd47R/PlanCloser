import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const MAX_BODY_BYTES = 16 * 1024;

type Action = 'submit' | 'edit';

function json(body: Record<string, unknown>, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extra,
    },
  });
}

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function clientIp(request: Request) {
  const cloudflare = request.headers.get('cf-connecting-ip');
  if (cloudflare) return cloudflare.trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const hops = forwarded.split(',').map((hop) => hop.trim()).filter(Boolean);
    return hops[hops.length - 1] ?? 'unknown';
  }
  return 'unknown';
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new Error('request_too_large');
  }
  if (!request.body) throw new Error('missing_body');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('request_too_large');
    }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalid_json');
  }
  return parsed as Record<string, unknown>;
}

function validToken(value: unknown) {
  return typeof value === 'string' && value.length >= 32 && value.length <= 256;
}

function validAvailability(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length <= 3 && entries.every(([key, available]) =>
    key.length >= 32 && key.length <= 64 && typeof available === 'boolean'
  );
}

function validPayload(payload: Record<string, unknown>, action: Action) {
  const name = payload.p_guest_name;
  const budget = payload.p_budget_max_minor;
  const email = payload.p_notification_email;
  return validToken(payload.p_public_token)
    && validToken(payload.p_edit_token)
    && (action !== 'submit' || validToken(payload.p_submission_key))
    && typeof name === 'string'
    && name.trim().length >= 1
    && name.trim().length <= 120
    && typeof budget === 'number'
    && Number.isInteger(budget)
    && budget >= 0
    && budget <= 100000000
    && (email == null || (typeof email === 'string' && email.length <= 320))
    && validAvailability(payload.p_availability);
}

function safeRpcError(error: { code?: string } | null) {
  switch (error?.code) {
    case 'P0002': return { status: 404, body: { error: 'Invitation or edit link is invalid.' } };
    case 'P0001': return { status: 409, body: { error: 'Voting is closed and responses can no longer be changed.' } };
    case 'P0003': return { status: 409, body: { error: 'This plan has reached its response limit.' } };
    case '22023': return { status: 400, body: { error: 'Please check the response details and try again.' } };
    case '23505': return { status: 409, body: { error: 'This response was already submitted.' } };
    case '42501': return { status: 403, body: { error: 'This action is not authorized.' } };
    default: return { status: 500, body: { error: 'Unable to save the response right now.' } };
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceRoleKey) return json({ error: 'Service unavailable.' }, 503);

    const payload = await readJson(request);
    const action = payload?.action as Action;
    if (action !== 'submit' && action !== 'edit') return json({ error: 'Invalid response action.' }, 400);

    const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = clientIp(request);
    const globalLimitKey = await sha256(`${action}:global:${ip}`);
    const { data: globalLimit, error: globalLimitError } = await admin.rpc('check_guest_rate_limit', {
      p_key_hash: globalLimitKey,
      p_action: action,
      p_limit: action === 'submit' ? 30 : 40,
      p_window_seconds: 60,
    });
    if (globalLimitError || !globalLimit) return json({ error: 'Unable to process the response right now.' }, 503);
    if (!globalLimit.allowed) return json({ error: 'Too many attempts. Please wait before trying again.' }, 429, { 'Retry-After': String(globalLimit.retry_after_seconds ?? 60) });

    if (!validPayload(payload, action)) return json({ error: 'Invalid response details.' }, 400);
    const publicToken = payload.p_public_token as string;
    const editToken = payload.p_edit_token as string;

    const planLimitKey = await sha256(`${action}:plan:${publicToken}:${ip}`);
    const { data: planLimit, error: planLimitError } = await admin.rpc('check_guest_rate_limit', {
      p_key_hash: planLimitKey,
      p_action: action,
      p_limit: action === 'submit' ? 5 : 10,
      p_window_seconds: 60,
    });
    if (planLimitError || !planLimit) return json({ error: 'Unable to process the response right now.' }, 503);
    if (!planLimit.allowed) return json({ error: 'Too many attempts. Please wait before trying again.' }, 429, { 'Retry-After': String(planLimit.retry_after_seconds ?? 60) });

    const rpc = action === 'submit' ? 'submit_guest_response' : 'edit_guest_response';
    const params = action === 'submit'
      ? {
          p_public_token: publicToken,
          p_submission_key: payload.p_submission_key,
          p_edit_token: editToken,
          p_guest_name: payload.p_guest_name,
          p_budget_max_minor: payload.p_budget_max_minor,
          p_notification_email: payload.p_notification_email ?? null,
          p_availability: payload.p_availability,
        }
      : {
          p_public_token: publicToken,
          p_edit_token: editToken,
          p_guest_name: payload.p_guest_name,
          p_budget_max_minor: payload.p_budget_max_minor,
          p_notification_email: payload.p_notification_email ?? null,
          p_availability: payload.p_availability,
        };
    const { data, error } = await admin.rpc(rpc, params);
    if (error) {
      const safe = safeRpcError(error);
      return json(safe.body, safe.status);
    }
    return json({ response_id: data?.response_id, duplicate: data?.duplicate ?? false, updated: data?.updated ?? false });
  } catch (error) {
    if (error instanceof Error && error.message === 'request_too_large') {
      return json({ error: 'Response payload is too large.' }, 413);
    }
    return json({ error: 'Unable to process the response right now.' }, 400);
  }
});
