export type GuestResponseAction = 'submit' | 'edit' | 'load';

type RpcError = { code?: string } | null;
export type RpcClient = {
  rpc(name: string, params: Record<string, unknown>): Promise<{ data: unknown; error: RpcError }>;
};

type Dependencies = {
  getEnv(name: string): string | undefined;
  createAdmin(url: string, serviceRoleKey: string): RpcClient;
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MAX_BODY_BYTES = 16 * 1024;

function json(body: Record<string, unknown>, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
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
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) throw new Error('request_too_large');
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
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_json');
  return parsed as Record<string, unknown>;
}

function validToken(value: unknown) {
  return typeof value === 'string' && value.length >= 32 && value.length <= 256;
}

function validAvailability(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length >= 2 && entries.length <= 5 && entries.every(([key, choice]) =>
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key)
    && (choice === 'yes' || choice === 'maybe' || choice === 'no')
  );
}

function validPayload(payload: Record<string, unknown>, action: GuestResponseAction) {
  if (action === 'load') return validToken(payload.p_public_token) && validToken(payload.p_edit_token);
  const name = payload.p_guest_name;
  const budget = payload.p_budget_max_minor;
  const email = payload.p_notification_email;
  const note = payload.p_guest_note;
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
    && (note == null || (typeof note === 'string' && note.length <= 500))
    && validAvailability(payload.p_availability);
}

function safeRpcError(error: RpcError) {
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

function sanitizeGuestResponse(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const response = value as Record<string, unknown>;
  const rawAvailability = response.availability;
  const availability: Record<string, 'yes' | 'maybe' | 'no'> = {};
  if (rawAvailability && typeof rawAvailability === 'object' && !Array.isArray(rawAvailability)) {
    for (const [optionId, choice] of Object.entries(rawAvailability)) {
      if (/^[a-f0-9-]{36}$/i.test(optionId) && (choice === 'yes' || choice === 'maybe' || choice === 'no')) {
        availability[optionId] = choice;
      }
    }
  }
  return {
    guest_name: typeof response.guest_name === 'string' ? response.guest_name : '',
    note: typeof response.note === 'string' ? response.note : null,
    availability,
  };
}

export function createGuestResponseHandler(dependencies: Dependencies) {
  return async function handleGuestResponse(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      const url = dependencies.getEnv('SUPABASE_URL');
      const serviceRoleKey = dependencies.getEnv('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !serviceRoleKey) return json({ error: 'Service unavailable.' }, 503);

      const payload = await readJson(request);
      const action = payload.action;
      if (action !== 'submit' && action !== 'edit' && action !== 'load') return json({ error: 'Invalid response action.' }, 400);

      const admin = dependencies.createAdmin(url, serviceRoleKey);
      const ip = clientIp(request);
      const hash = async (scope: string) => sha256(`${action}:${scope}:${ip}`);
      const checkLimit = async (key: string, limit: number) => admin.rpc('check_guest_rate_limit', {
        p_key_hash: key,
        p_action: action,
        p_limit: limit,
        p_window_seconds: 60,
      });

      const globalLimitResult = await checkLimit(await hash('global'), action === 'submit' ? 30 : action === 'edit' ? 40 : 60);
      const globalLimit = globalLimitResult.data as { allowed?: boolean; retry_after_seconds?: number } | null;
      if (globalLimitResult.error || !globalLimit) return json({ error: 'Unable to process the response right now.' }, 503);
      if (!globalLimit.allowed) return json({ error: 'Too many attempts. Please wait before trying again.' }, 429, { 'Retry-After': String(globalLimit.retry_after_seconds ?? 60) });

      if (!validPayload(payload, action)) return json({ error: 'Check your name, private budget (0–1,000,000), note (up to 500 characters), and answer every option. If this keeps happening, refresh the invitation.' }, 400);
      const publicToken = payload.p_public_token as string;
      const editToken = payload.p_edit_token as string;
      const planLimitResult = await checkLimit(await sha256(`${action}:plan:${publicToken}:${ip}`), action === 'submit' ? 5 : action === 'edit' ? 10 : 30);
      const planLimit = planLimitResult.data as { allowed?: boolean; retry_after_seconds?: number } | null;
      if (planLimitResult.error || !planLimit) return json({ error: 'Unable to process the response right now.' }, 503);
      if (!planLimit.allowed) return json({ error: 'Too many attempts. Please wait before trying again.' }, 429, { 'Retry-After': String(planLimit.retry_after_seconds ?? 60) });

      const rpc = action === 'submit' ? 'submit_guest_response_v2' : action === 'edit' ? 'edit_guest_response_v2' : 'get_guest_response';
      const params: Record<string, unknown> = action === 'load'
        ? { p_public_token: publicToken, p_edit_token: editToken }
        : {
            p_public_token: publicToken,
            p_edit_token: editToken,
            p_guest_name: payload.p_guest_name,
            p_budget_max_minor: payload.p_budget_max_minor,
            p_notification_email: payload.p_notification_email ?? null,
            p_availability: payload.p_availability,
            p_guest_note: payload.p_guest_note ?? null,
            ...(action === 'submit' ? { p_submission_key: payload.p_submission_key } : {}),
          };
      const { data, error } = await admin.rpc(rpc, params);
      if (error) {
        const safe = safeRpcError(error);
        return json(safe.body, safe.status);
      }
      if (action === 'load') {
        const response = (data as { response?: unknown } | null)?.response;
        return json({ response: sanitizeGuestResponse(response) });
      }
      const result = data as { response_id?: unknown; duplicate?: unknown; updated?: unknown } | null;
      return json({ response_id: result?.response_id, duplicate: result?.duplicate ?? false, updated: result?.updated ?? false });
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large') return json({ error: 'Response payload is too large.' }, 413);
      return json({ error: 'Unable to process the response right now.' }, 400);
    }
  };
}
