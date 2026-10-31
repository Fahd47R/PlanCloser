import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildIcs } from '../_shared/ics.ts';
import { calendarAppOrigin } from '../_shared/calendar-origin.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...cors, Allow: 'GET, OPTIONS' } });
  try {
    const token = new URL(request.url).searchParams.get('token');
    if (!token || token.length < 32 || token.length > 256) return new Response('Missing or invalid plan token', { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } });
    const key = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
    const url = Deno.env.get('SUPABASE_URL');
    if (!key || !url) return new Response('Service unavailable', { status: 503, headers: cors });
    const client = createClient(url, key);
    const { data, error } = await client.rpc('get_confirmed_plan', { p_public_token: token });
    if (error || !data?.winner) return new Response('Confirmed plan not found', { status: 404, headers: cors });
    const start = new Date(data.winner.starts_at);
    const end = new Date(start.getTime() + 90 * 60 * 1000);
    const appUrl = calendarAppOrigin(Deno.env.get('APP_URL'), request.headers.get('origin'), url);
    if (!appUrl) return new Response('Calendar application URL is not configured.', { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } });
    const confirmationUrl = `${appUrl.replace(/\/$/, '')}/plan/${encodeURIComponent(token)}/confirmed`;
    const calendar = buildIcs({
      id: data.id,
      title: data.title,
      description: data.description,
      location: data.winner.location ?? data.default_location,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      confirmationUrl,
    });
    return new Response(calendar, { headers: { ...cors, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="plancloser-confirmed.ics"', 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return new Response('Unable to generate calendar export', { status: 500, headers: { ...cors, 'Cache-Control': 'no-store' } });
  }
});
