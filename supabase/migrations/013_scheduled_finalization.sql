create extension if not exists pg_cron with schema extensions;

create or replace function public.run_plancloser_finalizer()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_plan record;
  v_finalized integer := 0;
  v_failed integer := 0;
begin
  for v_plan in
    select id
    from public.plans
    where status = 'OPEN' and closes_at <= now()
    order by closes_at
    for update skip locked
  loop
    begin
      perform public.finalize_due_plan(v_plan.id);
      v_finalized := v_finalized + 1;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('finalized',v_finalized,'failed',v_failed,'ran_at',now());
end $$;

revoke all on function public.run_plancloser_finalizer() from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'plancloser-finalizer';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule('plancloser-finalizer','* * * * *','select public.run_plancloser_finalizer();');
end $$;
