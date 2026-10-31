import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGuestResponseHandler, type RpcClient } from './handler';

const token = 'a'.repeat(48);
const optionId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function setup(responses: Array<{ data: unknown; error: { code?: string } | null }> = []) {
  const calls: Array<{ name: string; params: Record<string, unknown> }> = [];
  const rpc = vi.fn(async (name: string, params: Record<string, unknown>) => {
    calls.push({ name, params });
    return responses.shift() ?? { data: { allowed: true, retry_after_seconds: 1 }, error: null };
  });
  const handler = createGuestResponseHandler({
    getEnv: (name) => name === 'SUPABASE_URL' ? 'https://db.example.test' : 'service-secret',
    createAdmin: () => ({ rpc }) as unknown as RpcClient,
  });
  const request = (action: string, extra: Record<string, unknown> = {}) => new Request('https://edge.example.test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10' },
    body: JSON.stringify({ action, ...extra }),
  });
  return { handler, rpc, calls, request };
}

afterEach(() => vi.restoreAllMocks());

describe('guest response action integration', () => {
  it('allows browser preflight for the public submit/edit/load endpoint', async () => {
    const { handler } = setup();
    const response = await handler(new Request('https://edge.example.test', { method: 'OPTIONS' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('content-type');
  });

  it.each(['submit', 'edit', 'load'] as const)('rate limits %s globally and per plan before its database action', async (action) => {
    const { handler, calls, request } = setup();
    const payload = action === 'load' ? { p_public_token: token, p_edit_token: token } : {
      p_public_token: token,
      p_edit_token: token,
      p_submission_key: token,
      p_guest_name: 'Guest',
      p_budget_max_minor: 100,
      p_availability: { [optionId]: 'yes', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb': 'no' },
    };
    const response = await handler(request(action, payload));
    expect(response.status).toBe(200);
    expect(calls.slice(0, 2).map((call) => call.name)).toEqual(['check_guest_rate_limit', 'check_guest_rate_limit']);
    expect(calls.slice(0, 2).map((call) => call.params.p_action)).toEqual([action, action]);
    expect(calls[2].name).toBe(action === 'load' ? 'get_guest_response' : action === 'edit' ? 'edit_guest_response_v2' : 'submit_guest_response_v2');
  });

  it('restores a guest response and does not return any other RPC fields', async () => {
    const { handler, request } = setup([
      { data: { allowed: true, retry_after_seconds: 4 }, error: null },
      { data: { allowed: true, retry_after_seconds: 4 }, error: null },
      { data: { response: { guest_name: 'Sam', note: 'late', availability: { [optionId]: 'maybe' }, private_budget_max_minor: 900, edit_token_hash: 'secret' } }, error: null },
    ]);
    const response = await handler(request('load', { p_public_token: token, p_edit_token: token }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.response.guest_name).toBe('Sam');
    expect(body.response).toEqual({ guest_name: 'Sam', note: 'late', availability: { [optionId]: 'maybe' } });
    expect(JSON.stringify(body)).not.toContain('private_budget_max_minor');
    expect(JSON.stringify(body)).not.toContain('edit_token_hash');
  });

  it.each([2, 3, 4, 5])('submits and edits %i options with all three response states', async (count) => {
    const availability = Object.fromEntries(Array.from({ length: count }, (_, index) => [
      `${String(index).padStart(8, '0')}-aaaa-aaaa-aaaa-aaaaaaaaaaaa`,
      ['yes', 'maybe', 'no'][index % 3],
    ]));
    for (const action of ['submit', 'edit']) {
      const { handler, request, calls } = setup([
        { data: { allowed: true }, error: null },
        { data: { allowed: true }, error: null },
        { data: { response_id: optionId, duplicate: action === 'submit', updated: action === 'edit' }, error: null },
      ]);
      const response = await handler(request(action, {
        p_public_token: token, p_edit_token: token, p_submission_key: token,
        p_guest_name: 'Disposable test guest', p_budget_max_minor: 0,
        p_availability: availability, p_guest_note: 'Test only',
      }));
      expect(response.status).toBe(200);
      expect(calls[2].params.p_availability).toEqual(availability);
      expect(calls[2].params.p_guest_note).toBe('Test only');
      expect((await response.json()).updated).toBe(action === 'edit');
    }
  });

  it.each([{}, { [optionId]: true }, { [optionId]: ['yes'] }, { invalid: 'yes' }])('rejects malformed availability without calling the response RPC', async (availability) => {
    const { handler, request, calls } = setup();
    const response = await handler(request('submit', {
      p_public_token: token, p_edit_token: token, p_submission_key: token,
      p_guest_name: 'Disposable test guest', p_budget_max_minor: 100,
      p_availability: availability,
    }));
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it.each(['P0001', 'P0003', '23505'])('preserves closed, full, and duplicate conflicts (%s)', async (code) => {
    const { handler, request } = setup([
      { data: { allowed: true }, error: null },
      { data: { allowed: true }, error: null },
      { data: null, error: { code } },
    ]);
    const response = await handler(request('edit', {
      p_public_token: token, p_edit_token: token,
      p_guest_name: 'Disposable test guest', p_budget_max_minor: 100,
      p_availability: { [optionId]: 'yes', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb': 'no' },
    }));
    expect(response.status).toBe(409);
  });

  it('returns 429 and Retry-After when any action rate limit is exceeded', async () => {
    const { handler, request } = setup([{ data: { allowed: false, retry_after_seconds: 17 }, error: null }]);
    const response = await handler(request('load', { p_public_token: token, p_edit_token: token }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('17');
  });

  it('returns 503 if the load rate-limit RPC rejects the action instead of bypassing it', async () => {
    const { handler, request, calls } = setup([{ data: null, error: { code: '22023' } }]);
    const response = await handler(request('load', { p_public_token: token, p_edit_token: token }));
    expect(response.status).toBe(503);
    expect(calls).toHaveLength(1);
  });

  it('rejects invalid edit credentials before a plan-scoped RPC', async () => {
    const { handler, request, calls } = setup();
    const response = await handler(request('load', { p_public_token: token, p_edit_token: 'short' }));
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(1);
  });
});
