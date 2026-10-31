-- Staging-only baseline prerequisite; this is not an application migration.
-- The connected production database has this platform-managed RLS event
-- trigger, but it is absent from the versioned migration history. Recreate it
-- on a fresh isolated project before applying migration 016 so the staging
-- schema matches that existing baseline. This file must never be run in prod.

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  cmd record;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name is not null
      and cmd.schema_name in ('public')
      and cmd.schema_name not in ('pg_catalog', 'information_schema')
      and cmd.schema_name not like 'pg_toast%'
      and cmd.schema_name not like 'pg_temp%' then
      begin
        execute format('alter table if exists %s enable row level security', cmd.object_identity);
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception when others then
        raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log 'rls_auto_enable: skip % (system schema or schema not enforced)', cmd.object_identity;
    end if;
  end loop;
end;
$function$;

do $setup$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    execute 'create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable()';
  end if;
end;
$setup$;
