create or replace function public.list_host_plans()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'status', p.status,
        'closes_at', p.closes_at,
        'public_token', p.public_token,
        'created_at', p.created_at
      )
      order by p.created_at desc
    ),
    '[]'::jsonb
  )
  from plans p
  where p.owner_id = auth.uid();
$$;

revoke all on function public.list_host_plans() from public, anon, authenticated;
grant execute on function public.list_host_plans() to authenticated;
