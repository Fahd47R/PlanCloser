create or replace function public.extend_plan_deadline(p_plan_id uuid,p_closes_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype;
begin
  select * into v_plan from plans where id=p_plan_id and owner_id=auth.uid() for update;
  if not found then raise exception 'plan_not_found' using errcode='P0002'; end if;
  if v_plan.status <> 'OPEN' or p_closes_at <= now() then raise exception 'invalid_deadline' using errcode='22023'; end if;
  update plans set closes_at=p_closes_at,updated_at=now() where id=p_plan_id;
  return jsonb_build_object('id',p_plan_id,'closes_at',p_closes_at);
end $$;

create or replace function public.cancel_plan(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from plans where id=p_plan_id and owner_id=auth.uid()) then raise exception 'plan_not_found' using errcode='P0002'; end if;
  update plans set status='CANCELLED',updated_at=now() where id=p_plan_id and status='OPEN';
  return jsonb_build_object('id',p_plan_id,'status','CANCELLED');
end $$;

revoke all on function public.extend_plan_deadline(uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.cancel_plan(uuid) from public, anon, authenticated;
grant execute on function public.extend_plan_deadline(uuid,timestamptz) to authenticated;
grant execute on function public.cancel_plan(uuid) to authenticated;
