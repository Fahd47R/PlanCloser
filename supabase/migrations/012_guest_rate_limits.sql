create table if not exists public.guest_rate_limit_buckets (
  key_hash text not null,
  action text not null check (action in ('submit','edit')),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (key_hash, action)
);

alter table public.guest_rate_limit_buckets enable row level security;
revoke all on table public.guest_rate_limit_buckets from public, anon, authenticated;

create or replace function public.check_guest_rate_limit(
  p_key_hash text,
  p_action text,
  p_limit integer default 10,
  p_window_seconds integer default 60
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_bucket public.guest_rate_limit_buckets%rowtype;
  v_now timestamptz := now();
  v_reset timestamptz;
  v_allowed boolean;
begin
  if p_key_hash is null or char_length(p_key_hash) <> 64 or p_action not in ('submit','edit') or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid_rate_limit_request' using errcode='22023';
  end if;

  insert into public.guest_rate_limit_buckets(key_hash,action,window_started_at,request_count,updated_at)
    values(p_key_hash,p_action,v_now,1,v_now)
  on conflict (key_hash,action) do update set
    request_count = case
      when public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now then 1
      else public.guest_rate_limit_buckets.request_count + 1
    end,
    window_started_at = case
      when public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now then v_now
      else public.guest_rate_limit_buckets.window_started_at
    end,
    updated_at = v_now
  returning * into v_bucket;

  v_reset := v_bucket.window_started_at + make_interval(secs => p_window_seconds);
  v_allowed := v_bucket.request_count <= p_limit;
  return jsonb_build_object(
    'allowed', v_allowed,
    'request_count', v_bucket.request_count,
    'limit', p_limit,
    'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_reset - v_now)))::integer)
  );
end $$;

revoke all on function public.check_guest_rate_limit(text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.check_guest_rate_limit(text,text,integer,integer) to service_role;

revoke all on function public.submit_guest_response(text,text,text,text,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.edit_guest_response(text,text,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.submit_guest_response(text,text,text,text,integer,text,jsonb) to service_role;
grant execute on function public.edit_guest_response(text,text,text,integer,text,jsonb) to service_role;
