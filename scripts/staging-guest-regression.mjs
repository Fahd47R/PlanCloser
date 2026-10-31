// Creates disposable records ONLY in the isolated staging project.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = 'https://etkbcgbhseyivfzjbdwu.supabase.co';
const key = 'sb_publishable_pyRbD_rCgK7g2p_iLISyoQ_mCGrAx2z';
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const credential = () => randomBytes(32).toString('hex');
const { data: auth, error: authError } = await client.auth.signInAnonymously();
assert.equal(authError, null);
const manifest = { project: 'etkbcgbhseyivfzjbdwu', owner: auth.user.id, plans: [], checks: [] };
await mkdir('.tmp', { recursive: true });
const saveManifest = () => writeFile('.tmp/staging-regression.json', JSON.stringify(manifest, null, 2));
await saveManifest();
const rpc = async (name, args) => {
  const result = await client.rpc(name, args);
  assert.equal(result.error, null, `${name}: ${result.error?.message}`);
  return result.data;
};
const respond = async (action, payload, expected = 200) => {
  const response = await fetch(`${url}/functions/v1/guest-response`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }) });
  const body = await response.json();
  assert.equal(response.status, expected, `${action}: ${body.error ?? response.status}`);
  return body;
};
for (const count of [2, 3, 4, 5]) {
  const created = await rpc('create_plan_with_options_idempotent', {
    p_request_key: credential(), p_title: `Disposable staging regression — ${count} options`,
    p_description: 'Automated test fixture. Delete after testing.', p_location: null,
    p_currency: 'SAR', p_expected_participants: 10, p_timezone: 'Asia/Riyadh',
    p_closes_at: new Date(Date.now() + 86400000).toISOString(),
    p_options: Array.from({ length: count }, (_, index) => ({ starts_at: new Date(Date.now() + (7 + index) * 86400000).toISOString(), location: null, estimated_cost_minor: index * 3500 })),
  });
  manifest.plans.push(created.id);
  await saveManifest();
  const plan = await rpc('get_public_plan', { p_public_token: created.public_token });
  const answers = Object.fromEntries(plan.options.map((option, index) => [option.id, ['yes', 'maybe', 'no'][index % 3]]));
  const payload = { p_public_token: created.public_token, p_edit_token: credential(), p_submission_key: credential(), p_guest_name: 'Disposable staging guest', p_budget_max_minor: 10000, p_availability: answers, p_guest_note: 'Test fixture' };
  const first = await respond('submit', payload);
  const retry = await respond('submit', payload);
  assert.equal(retry.response_id, first.response_id);
  assert.equal(retry.duplicate, true);
  const recovered = await respond('load', payload);
  assert.deepEqual(recovered.response.availability, answers);
  assert.equal('private_budget_max_minor' in recovered.response, false);
  const changed = { ...answers, [plan.options[0].id]: 'no' };
  await respond('edit', { ...payload, p_availability: changed, p_budget_max_minor: 6500 });
  const summary = await rpc('get_host_plan_summary', { p_plan_id: created.id });
  assert.equal(summary.total_responses, 1);
  assert.deepEqual(summary.respondents[0].availability, changed);
  assert.equal(JSON.stringify(summary).includes('private_budget_max_minor'), false);
  await rpc('finalize_plan', { p_plan_id: created.id });
  await respond('edit', payload, 409);
  const confirmed = await rpc('get_confirmed_plan', { p_public_token: created.public_token });
  assert.ok(confirmed.winner);
  const calendar = await fetch(`${url}/functions/v1/plan-ics?token=${created.public_token}`, { headers: { apikey: key, Origin: process.env.PLANCLOSER_STAGING_APP_ORIGIN ?? 'https://plancloser-ddfpzrxam-fahd47rs-projects.vercel.app' } });
  const ics = await calendar.text();
  assert.equal(calendar.status, 200, ics);
  assert.ok(ics.includes('BEGIN:VCALENDAR') && ics.includes('DTSTART'));
  manifest.checks.push(`${count} options: create, submit, duplicate retry, load, edit, organizer response, budget privacy, finalization, closed edit rejection, calendar`);
  await saveManifest();
}
await client.auth.signOut();
console.log(`${manifest.checks.length} live staging journeys passed. Cleanup IDs saved locally.`);
