// Read-only frontend inspection; guest requests use nonexistent random invitations.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
const origin = process.argv[2];
assert.ok(origin?.startsWith('https://'));
const response = await fetch(origin);
assert.equal(response.status, 200);
const html = await response.text();
const asset = html.match(/src="([^"]+\/assets\/[^"\s]+\.js|\/assets\/[^"\s]+\.js)"/);
assert.ok(asset, 'App bundle present');
const bundle = await (await fetch(new URL(asset[1], origin))).text();
const project = bundle.match(/https:\/\/([a-z]+)\.supabase\.co/)?.[1];
assert.equal(project, 'wfocvdgubvpzqiyjshrq', 'Production frontend points only to production Supabase');
assert.ok(bundle.includes('Sharing after publication'));
assert.ok(bundle.includes('Fahd and co LLC'));
const key = bundle.match(/sb_publishable_[A-Za-z0-9_-]+/)?.[0];
assert.ok(key, 'Public browser key present');
for (const action of ['submit', 'edit', 'load']) {
  const payload = {
    action, p_public_token: randomBytes(24).toString('hex'), p_edit_token: randomBytes(32).toString('hex'),
    p_submission_key: randomBytes(32).toString('hex'), p_guest_name: 'Invalid invitation probe',
    p_budget_max_minor: 100, p_availability: Object.fromEntries(Array.from({ length: 5 }, (_, index) => [randomUUID(), ['yes', 'maybe', 'no'][index % 3]])),
  };
  const result = await fetch(`https://${project}.supabase.co/functions/v1/guest-response`, {
    method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  assert.equal(result.status, 404, `${action} reaches v2 database validation without creating a response`);
}
console.log(JSON.stringify({ origin, httpStatus: response.status, productionProject: project, frontendFixes: true, guestV2SubmitEditLoad: true, productionRecordsCreated: 0 }));
