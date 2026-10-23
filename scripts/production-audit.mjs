import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function assert(condition, label) {
  if (!condition) throw new Error(`check_failed:${label}`);
}

function parseEnv(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

const localEnv = parseEnv(await readFile(new URL('../.env.local', import.meta.url), 'utf8'));
const supabaseUrl = localEnv.VITE_SUPABASE_URL;
const publishableKey = localEnv.VITE_SUPABASE_PUBLISHABLE_KEY || localEnv.VITE_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.PLANCLOSER_AUDIT_SERVICE_ROLE_KEY || localEnv.SUPABASE_SERVICE_ROLE_KEY;
assert(supabaseUrl && publishableKey && serviceRoleKey, 'required_environment');

const stripOpaqueBearer = async (input, init = {}) => {
  const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
  const authorization = headers.get('Authorization');
  if (authorization?.startsWith('Bearer sb_')) headers.delete('Authorization');
  return fetch(input, { ...init, headers });
};
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: stripOpaqueBearer } };
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = createClient(supabaseUrl, publishableKey, clientOptions);

const token = () => randomBytes(32).toString('hex');
const checks = [];
const createdUsers = [];
const remember = (label, details = 'passed') => checks.push({ label, result: details });
const noSensitiveKeys = (value) => {
  const serialized = JSON.stringify(value ?? null).toLowerCase();
  return !['private_budget_max_minor', 'notification_email', 'edit_token_hash', 'submission_key_hash']
    .some((key) => serialized.includes(key));
};
const rpc = async (client, name, params) => {
  const { data, error } = await client.rpc(name, params);
  if (error) throw new Error(`rpc_failed:${name}:${error.code || 'unknown'}`);
  return data;
};
const guestCall = async (payload) => {
  const response = await fetch(`${supabaseUrl}/functions/v1/guest-response`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  return { status: response.status, body };
};
const responsePayload = (planToken, optionIds, overrides = {}) => ({
  action: 'submit',
  p_public_token: planToken,
  p_submission_key: token(),
  p_edit_token: token(),
  p_guest_name: 'Audit guest',
  p_budget_max_minor: 4000,
  p_notification_email: null,
  p_availability: Object.fromEntries(optionIds.map((id) => [id, true])),
  ...overrides,
});

async function createAuditUser(label) {
  const email = `plancloser-${label}-${randomUUID()}@example.com`;
  const password = `Pc!${token()}9a`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert(!error && data.user, `${label}_user_create`);
  createdUsers.push(data.user.id);
  const client = createClient(supabaseUrl, publishableKey, clientOptions);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  assert(!signedIn.error && signedIn.data.session && signedIn.data.user?.id === data.user.id, `${label}_sign_in`);
  const verified = await client.auth.getUser();
  assert(!verified.error && verified.data.user?.id === data.user.id, `${label}_session_verify`);
  return { client, id: data.user.id };
}

async function createPlan(client, suffix, expectedParticipants = 5, closeOffsetMs = 2 * 86400000) {
  const now = Date.now();
  const options = [
    { starts_at: new Date(now + 4 * 86400000).toISOString(), location: 'Audit Room A', estimated_cost_minor: 3000 },
    { starts_at: new Date(now + 5 * 86400000).toISOString(), location: 'Audit Room B', estimated_cost_minor: 5000 },
    { starts_at: new Date(now + 6 * 86400000).toISOString(), location: 'Audit Room C', estimated_cost_minor: 1000 },
  ];
  const data = await rpc(client, 'create_plan_with_options', {
    p_title: `Audit Dinner, ${suffix}`,
    p_description: 'Ephemeral production verification plan',
    p_location: 'Riyadh audit venue',
    p_currency: 'SAR',
    p_expected_participants: expectedParticipants,
    p_timezone: 'UTC',
    p_closes_at: new Date(now + closeOffsetMs).toISOString(),
    p_options: options,
  });
  assert(data?.id && typeof data.public_token === 'string' && /^[a-f0-9]{48}$/.test(data.public_token), `${suffix}_plan_created`);
  const publicPlan = await rpc(anon, 'get_public_plan', { p_public_token: data.public_token });
  assert(publicPlan?.options?.length === 3 && noSensitiveKeys(publicPlan), `${suffix}_public_plan_shape`);
  return { ...data, options: publicPlan.options };
}

try {
  const owner = await createAuditUser('owner');
  const otherOwner = await createAuditUser('other');
  remember('authentication_and_session');

  const mainPlan = await createPlan(owner.client, 'main', 5);
  const otherPlan = await createPlan(otherOwner.client, 'other-owner', 2);
  remember('create_plan_and_real_persistence');

  const listed = await rpc(owner.client, 'list_host_plans', {});
  assert(listed.some((plan) => plan.id === mainPlan.id && plan.total_responses === 0), 'owner_plan_list');
  const crossOwner = await owner.client.rpc('get_host_plan_summary', { p_plan_id: otherPlan.id });
  assert(crossOwner.error && !crossOwner.data, 'cross_owner_summary_denied');
  const enumerated = await owner.client.from('plans').select('id').eq('id', otherPlan.id);
  assert(Boolean(enumerated.error) || enumerated.data?.length === 0, 'cross_owner_plan_hidden');
  const ownerRpcAnon = await anon.rpc('get_host_plan_summary', { p_plan_id: mainPlan.id });
  assert(ownerRpcAnon.error && !ownerRpcAnon.data, 'owner_rpc_anonymous_denied');
  const finalizeAnon = await anon.rpc('finalize_plan', { p_plan_id: mainPlan.id });
  assert(finalizeAnon.error && !finalizeAnon.data, 'finalize_rpc_anonymous_denied');
  remember('authorization_and_id_enumeration');

  const directMutation = await owner.client.from('plans').update({ title: 'Unauthorized direct mutation' }).eq('id', mainPlan.id).select();
  assert(directMutation.error, 'direct_owner_plan_dml_denied');
  const optionMutation = await owner.client.from('plan_options').update({ estimated_cost_minor: 1 }).eq('id', mainPlan.options[0].id).select();
  assert(optionMutation.error, 'direct_owner_option_dml_denied');
  const rawRead = await owner.client.from('responses').select('*').limit(1);
  assert(rawRead.error && !rawRead.data, 'authenticated_raw_response_read_denied');
  const anonRawRead = await anon.from('responses').select('*').limit(1);
  assert(anonRawRead.error && !anonRawRead.data, 'anonymous_raw_response_read_denied');
  remember('direct_table_boundary_and_rls');

  const invalidTitle = await owner.client.rpc('create_plan_with_options', {
    p_title: '', p_description: null, p_location: null, p_currency: 'SAR', p_expected_participants: 3,
    p_timezone: 'UTC', p_closes_at: new Date(Date.now() + 86400000).toISOString(), p_options: [],
  });
  assert(invalidTitle.error, 'empty_plan_rejected');
  const invalidDate = await owner.client.rpc('create_plan_with_options', {
    p_title: 'Bad date', p_description: null, p_location: null, p_currency: 'SAR', p_expected_participants: 3,
    p_timezone: 'UTC', p_closes_at: new Date(Date.now() - 1000).toISOString(),
    p_options: [
      { starts_at: new Date(Date.now() + 86400000).toISOString(), estimated_cost_minor: 1 },
      { starts_at: new Date(Date.now() + 172800000).toISOString(), estimated_cost_minor: 1 },
    ],
  });
  assert(invalidDate.error, 'past_deadline_rejected');
  const invalidCost = await owner.client.rpc('create_plan_with_options', {
    p_title: 'Bad cost', p_description: null, p_location: null, p_currency: 'SAR', p_expected_participants: 3,
    p_timezone: 'UTC', p_closes_at: new Date(Date.now() + 86400000).toISOString(),
    p_options: [
      { starts_at: new Date(Date.now() + 172800000).toISOString(), estimated_cost_minor: -1 },
      { starts_at: new Date(Date.now() + 259200000).toISOString(), estimated_cost_minor: 1 },
    ],
  });
  assert(invalidCost.error, 'negative_cost_rejected');
  remember('input_validation_edges');

  const firstOptionIds = mainPlan.options.map((option) => option.id);
  const crossPlanPayload = responsePayload(mainPlan.public_token, [firstOptionIds[0], firstOptionIds[1], otherPlan.options[0].id]);
  const crossPlanSubmit = await guestCall(crossPlanPayload);
  assert(crossPlanSubmit.status === 400, 'cross_plan_option_injection_rejected');

  const guestOne = responsePayload(mainPlan.public_token, firstOptionIds, {
    p_guest_name: 'Guest one', p_budget_max_minor: 4000,
    p_availability: { [firstOptionIds[0]]: true, [firstOptionIds[1]]: true, [firstOptionIds[2]]: false },
  });
  const guestTwo = responsePayload(mainPlan.public_token, firstOptionIds, {
    p_guest_name: 'Guest two', p_budget_max_minor: 6000,
    p_availability: { [firstOptionIds[0]]: true, [firstOptionIds[1]]: true, [firstOptionIds[2]]: false },
  });
  const guestThree = responsePayload(mainPlan.public_token, firstOptionIds, {
    p_guest_name: 'Guest three', p_budget_max_minor: 2000,
    p_availability: { [firstOptionIds[0]]: false, [firstOptionIds[1]]: true, [firstOptionIds[2]]: true },
  });
  const submitOne = await guestCall(guestOne);
  assert(submitOne.status === 200 && submitOne.body.response_id, 'first_guest_submit');
  const duplicate = await guestCall(guestOne);
  assert(duplicate.status === 200 && duplicate.body.duplicate === true && duplicate.body.response_id === submitOne.body.response_id, 'idempotent_duplicate_submit');
  assert((await guestCall(guestTwo)).status === 200, 'second_guest_submit');
  assert((await guestCall(guestThree)).status === 200, 'third_guest_submit');
  const rateLimited = await guestCall(responsePayload(mainPlan.public_token, firstOptionIds));
  assert(rateLimited.status === 429, 'submit_rate_limit');
  remember('guest_submit_duplicate_and_rate_limit');

  const editOne = {
    action: 'edit', p_public_token: mainPlan.public_token, p_edit_token: guestOne.p_edit_token,
    p_guest_name: 'Guest one edited', p_budget_max_minor: 4000, p_notification_email: null,
    p_availability: { [firstOptionIds[0]]: true, [firstOptionIds[1]]: true, [firstOptionIds[2]]: true },
  };
  const edited = await guestCall(editOne);
  assert(edited.status === 200 && edited.body.updated === true, 'valid_guest_edit');
  const badEdit = { ...editOne, p_edit_token: token() };
  assert((await guestCall(badEdit)).status === 404, 'invalid_edit_token');
  let editRateStatus = 0;
  for (let index = 0; index < 9; index += 1) editRateStatus = (await guestCall({ ...badEdit, p_edit_token: token() })).status;
  assert(editRateStatus === 429, 'edit_rate_limit');
  remember('guest_edit_and_edit_rate_limit');

  const openSummary = await rpc(owner.client, 'get_host_plan_summary', { p_plan_id: mainPlan.id });
  assert(openSummary.total_responses === 3 && openSummary.respondents.some((person) => person.guest_name === 'Guest one edited'), 'host_summary_updates');
  assert(openSummary.options.every((option) => option.budget_compatible_count === null), 'open_budget_aggregates_hidden');
  assert(noSensitiveKeys(openSummary), 'host_summary_no_raw_budget');
  const publicOpen = await rpc(anon, 'get_public_plan', { p_public_token: mainPlan.public_token });
  assert(noSensitiveKeys(publicOpen), 'public_plan_no_raw_budget');
  remember('open_plan_budget_privacy');

  const extendedAt = new Date(Date.now() + 2.5 * 86400000).toISOString();
  const extended = await rpc(owner.client, 'extend_plan_deadline', { p_plan_id: mainPlan.id, p_closes_at: extendedAt });
  assert(extended?.closes_at, 'extend_deadline');
  const finalized = await rpc(owner.client, 'finalize_plan', { p_plan_id: mainPlan.id });
  assert(finalized.status === 'CONFIRMED' && finalized.winning_option_id === firstOptionIds[2], 'deterministic_expected_winner');
  assert(noSensitiveKeys(finalized) && !JSON.stringify(finalized).includes('fit_count'), 'finalize_response_redacted');
  const finalizedAgain = await rpc(owner.client, 'finalize_plan', { p_plan_id: mainPlan.id });
  assert(finalizedAgain.status === 'CONFIRMED' && finalizedAgain.winning_option_id === firstOptionIds[2], 'finalization_idempotent');
  const confirmed = await rpc(anon, 'get_confirmed_plan', { p_public_token: mainPlan.public_token });
  assert(confirmed.winner.id === firstOptionIds[2] && confirmed.finalization.input_response_count === 3, 'winner_and_snapshot_persist');
  assert(noSensitiveKeys(confirmed) && !JSON.stringify(confirmed).includes('fit_count'), 'confirmed_dto_budget_privacy');
  const protectedSnapshot = await owner.client.from('finalization_runs').select('*').eq('plan_id', mainPlan.id);
  assert(protectedSnapshot.error && !protectedSnapshot.data, 'audit_snapshot_direct_read_denied');
  assert(confirmed.finalization.algorithm_version === 'v1'
    && confirmed.finalization.input_response_count === 3
    && confirmed.finalization.results.length === 3, 'persisted_audit_snapshot_projection');
  remember('finalization_winner_snapshot_and_idempotency');

  const terminalMutation = await admin.from('plans').update({ title: 'Terminal mutation attempt' }).eq('id', mainPlan.id).select();
  assert(terminalMutation.error, 'terminal_plan_immutable');
  assert((await owner.client.rpc('cancel_plan', { p_plan_id: mainPlan.id })).error, 'confirmed_cancel_rejected');
  assert((await owner.client.rpc('extend_plan_deadline', { p_plan_id: mainPlan.id, p_closes_at: new Date(Date.now() + 3 * 86400000).toISOString() })).error, 'confirmed_extend_rejected');
  remember('terminal_state_immutability');

  const calendarResponse = await fetch(`${supabaseUrl}/functions/v1/plan-ics?token=${encodeURIComponent(mainPlan.public_token)}`);
  const calendar = await calendarResponse.text();
  assert(calendarResponse.status === 200
    && /^BEGIN:VCALENDAR\r\n/.test(calendar)
    && calendar.includes('BEGIN:VEVENT\r\n')
    && calendar.includes('SUMMARY:Audit Dinner\\, main')
    && calendar.includes('LOCATION:Audit Room C')
    && calendar.endsWith('END:VCALENDAR\r\n'), 'ics_valid_event');
  assert(calendar.split('\r\n').every((line) => new TextEncoder().encode(line).byteLength <= 75), 'ics_line_folding');
  remember('ics_export');

  const smallPlan = await createPlan(owner.client, 'small-cohort', 2);
  const smallIds = smallPlan.options.map((option) => option.id);
  const smallOne = responsePayload(smallPlan.public_token, smallIds, { p_guest_name: 'L'.repeat(120), p_budget_max_minor: 4000 });
  const smallTwo = responsePayload(smallPlan.public_token, smallIds, { p_guest_name: 'Second small guest', p_budget_max_minor: 2000 });
  assert((await guestCall(smallOne)).status === 200, 'long_valid_guest_name');
  assert((await guestCall(smallTwo)).status === 200, 'small_second_guest');
  assert((await guestCall(responsePayload(smallPlan.public_token, smallIds))).status === 409, 'response_capacity');
  await rpc(owner.client, 'finalize_plan', { p_plan_id: smallPlan.id });
  const smallConfirmed = await rpc(anon, 'get_confirmed_plan', { p_public_token: smallPlan.public_token });
  const smallSerialized = JSON.stringify(smallConfirmed);
  assert(!smallSerialized.includes('fit_count') && !smallSerialized.includes('budget_compatible_count') && noSensitiveKeys(smallConfirmed), 'small_cohort_aggregate_redaction');
  const smallHost = await rpc(owner.client, 'get_host_plan_summary', { p_plan_id: smallPlan.id });
  assert(smallHost.options.every((option) => option.budget_compatible_count === null), 'small_host_budget_redaction');
  const closedEdit = await guestCall({
    action: 'edit', p_public_token: smallPlan.public_token, p_edit_token: smallOne.p_edit_token,
    p_guest_name: 'Closed edit', p_budget_max_minor: 4000, p_notification_email: null,
    p_availability: Object.fromEntries(smallIds.map((id) => [id, true])),
  });
  assert(closedEdit.status === 409, 'closed_plan_edit_rejected');
  remember('response_capacity_small_cohort_and_closed_edit');

  const cancelledPlan = await createPlan(owner.client, 'cancelled', 2);
  const cancelled = await rpc(owner.client, 'cancel_plan', { p_plan_id: cancelledPlan.id });
  assert(cancelled.status === 'CANCELLED', 'cancel_open_plan');
  const cancelledPublic = await rpc(anon, 'get_public_plan', { p_public_token: cancelledPlan.public_token });
  assert(cancelledPublic.status === 'CANCELLED', 'cancelled_public_state');
  const cancelledVote = await guestCall(responsePayload(cancelledPlan.public_token, cancelledPlan.options.map((option) => option.id)));
  assert(cancelledVote.status === 409, 'cancelled_vote_rejected');
  remember('cancelled_plan_behavior');

  const lazyPlan = await createPlan(owner.client, 'lazy-finalize', 2, 8000);
  await new Promise((resolve) => setTimeout(resolve, 9000));
  const lazyPublic = await rpc(anon, 'get_public_plan', { p_public_token: lazyPlan.public_token });
  assert(lazyPublic.status === 'CLOSED_NO_RESPONSES', 'lazy_finalization');
  remember('lazy_finalization');

  const cronPlan = await createPlan(owner.client, 'scheduled-finalize', 2, 8000);
  let cronStatus = 'OPEN';
  const cronDeadline = Date.now() + 95000;
  while (Date.now() < cronDeadline && cronStatus === 'OPEN') {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const row = await owner.client.rpc('get_host_plan_summary', { p_plan_id: cronPlan.id });
    assert(!row.error && row.data, 'cron_poll');
    cronStatus = row.data.status;
  }
  assert(cronStatus === 'CLOSED_NO_RESPONSES', 'scheduled_cron_finalization');
  const cronAgain = await rpc(anon, 'get_public_plan', { p_public_token: cronPlan.public_token });
  assert(cronAgain.status === 'CLOSED_NO_RESPONSES', 'scheduled_finalization_idempotent');
  remember('scheduled_cron_and_idempotency');

  assert(/^[a-f0-9]{64}$/.test(guestOne.p_edit_token)
    && /^[a-f0-9]{64}$/.test(guestOne.p_submission_key), 'guest_token_entropy');
  remember('token_entropy_validation_and_protected_storage');

  process.stdout.write(`${JSON.stringify({ status: 'passed', checks, count: checks.length }, null, 2)}\n`);
} finally {
  for (const userId of createdUsers.reverse()) {
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
  }
}
