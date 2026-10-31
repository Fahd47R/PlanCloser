-- ==============================================================================
-- PlanCloser 2.0 Consolidated Production Database Migration
-- Target: Supabase Production Database
-- Execution Mode: Transactional, Idempotent, Zero Data Loss
--
-- Consolidates all October 25, 2026 additions and hotfixes:
--   1. 20261025000000_release_a_core.sql (5 options, 3-state availability, guest recovery, scoring)
--   2. 20261025110000_plancloser_2_unified_features.sql (venue metadata, featured locations, decision events)
--   3. 20261025120000_fix_place_provider_option_insert.sql (per-option provider loop assignment)
--   4. 20261025123000_authorized_terminal_reopen.sql (reopen RPC lifecycle authorization)
--   5. 20261025124000_fix_reopen_trigger_null_guard.sql (coalesce GUC null-guard)
--   6. 20261025125000_authorized_override_transition.sql (host override lifecycle transition)
--   7. 20261025212304_allow_multiple_finalization_runs.sql (replaces unique index with non-unique index)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. PLAN OPTIONS: 5-option support and venue discovery metadata
-- ------------------------------------------------------------------------------
ALTER TABLE public.plan_options DROP CONSTRAINT IF EXISTS plan_options_sort_order_check;
ALTER TABLE public.plan_options ADD CONSTRAINT plan_options_sort_order_check
  CHECK (sort_order BETWEEN 0 AND 4);

ALTER TABLE public.plan_options
  ADD COLUMN IF NOT EXISTS place_name text,
  ADD COLUMN IF NOT EXISTS place_category text,
  ADD COLUMN IF NOT EXISTS place_provider text,
  ADD COLUMN IF NOT EXISTS place_provider_id text,
  ADD COLUMN IF NOT EXISTS place_latitude double precision,
  ADD COLUMN IF NOT EXISTS place_longitude double precision,
  ADD COLUMN IF NOT EXISTS place_price_level text;

ALTER TABLE public.plan_options DROP CONSTRAINT IF EXISTS plan_options_place_metadata_check;
ALTER TABLE public.plan_options ADD CONSTRAINT plan_options_place_metadata_check CHECK (
  (place_name IS NULL OR char_length(place_name) BETWEEN 1 AND 200)
  AND (place_category IS NULL OR char_length(place_category) <= 100)
  AND (place_provider IS NULL OR place_provider IN ('google','openstreetmap'))
  AND (place_provider_id IS NULL OR char_length(place_provider_id) BETWEEN 1 AND 256)
  AND (place_latitude IS NULL OR place_latitude BETWEEN -90 AND 90)
  AND (place_longitude IS NULL OR place_longitude BETWEEN -180 AND 180)
  AND (place_price_level IS NULL OR place_price_level IN ('FREE','INEXPENSIVE','MODERATE','EXPENSIVE','VERY_EXPENSIVE','UNSPECIFIED'))
  AND (place_provider IS DISTINCT FROM 'google' OR
    (place_name IS NULL AND place_latitude IS NULL AND place_longitude IS NULL AND place_price_level IS NULL))
);

-- ------------------------------------------------------------------------------
-- 2. GUEST AVAILABILITY & RESPONSES: Yes/Maybe/No and Guest Notes
-- ------------------------------------------------------------------------------
ALTER TABLE public.availability ADD COLUMN IF NOT EXISTS choice text;
UPDATE public.availability SET choice = CASE WHEN available THEN 'yes' ELSE 'no' END
  WHERE choice IS NULL;
ALTER TABLE public.availability ALTER COLUMN choice SET DEFAULT 'no';
ALTER TABLE public.availability ALTER COLUMN choice SET NOT NULL;
ALTER TABLE public.availability DROP CONSTRAINT IF EXISTS availability_choice_check;
ALTER TABLE public.availability ADD CONSTRAINT availability_choice_check
  CHECK (choice IN ('yes', 'maybe', 'no'));

ALTER TABLE public.responses ADD COLUMN IF NOT EXISTS guest_note text;
ALTER TABLE public.responses DROP CONSTRAINT IF EXISTS responses_guest_note_length_check;
ALTER TABLE public.responses ADD CONSTRAINT responses_guest_note_length_check
  CHECK (guest_note IS NULL OR char_length(guest_note) <= 500);

-- ------------------------------------------------------------------------------
-- 3. GUEST RATE LIMITS: submit, edit, load, place_search
-- ------------------------------------------------------------------------------
ALTER TABLE public.guest_rate_limit_buckets DROP CONSTRAINT IF EXISTS guest_rate_limit_buckets_action_check;
ALTER TABLE public.guest_rate_limit_buckets ADD CONSTRAINT guest_rate_limit_buckets_action_check
  CHECK (action IN ('submit','edit','load','place_search'));

CREATE OR REPLACE FUNCTION public.check_guest_rate_limit(
  p_key_hash text,
  p_action text,
  p_limit integer DEFAULT 10,
  p_window_seconds integer DEFAULT 60
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_bucket public.guest_rate_limit_buckets%rowtype;
  v_now timestamptz := now();
  v_reset timestamptz;
  v_allowed boolean;
BEGIN
  IF p_key_hash IS NULL OR char_length(p_key_hash) <> 64
    OR p_action IS NULL OR p_action NOT IN ('submit','edit','load','place_search')
    OR p_limit IS NULL OR p_limit < 1
    OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'invalid_rate_limit_request' USING errcode='22023';
  END IF;

  INSERT INTO public.guest_rate_limit_buckets(key_hash,action,window_started_at,request_count,updated_at)
    VALUES(p_key_hash,p_action,v_now,1,v_now)
  ON CONFLICT (key_hash,action) DO UPDATE SET
    request_count = CASE
      WHEN public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now THEN 1
      ELSE public.guest_rate_limit_buckets.request_count + 1
    END,
    window_started_at = CASE
      WHEN public.guest_rate_limit_buckets.window_started_at + make_interval(secs => p_window_seconds) <= v_now THEN v_now
      ELSE public.guest_rate_limit_buckets.window_started_at
    END,
    updated_at = v_now
  RETURNING * INTO v_bucket;

  v_reset := v_bucket.window_started_at + make_interval(secs => p_window_seconds);
  v_allowed := v_bucket.request_count <= p_limit;
  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'request_count', v_bucket.request_count,
    'limit', p_limit,
    'retry_after_seconds', greatest(1, ceil(extract(epoch FROM (v_reset - v_now)))::integer)
  );
END $$;
REVOKE ALL ON FUNCTION public.check_guest_rate_limit(text,text,integer,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_guest_rate_limit(text,text,integer,integer) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. NEW TABLES: Idempotency, Decision Events, and Featured Locations
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_creation_requests (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK (char_length(request_key) BETWEEN 32 AND 256),
  plan_id uuid NOT NULL UNIQUE REFERENCES public.plans(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id, request_key)
);
ALTER TABLE public.plan_creation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_creation_requests FROM public, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.plan_decision_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('finalize','reopen','override')),
  from_status text,
  to_status text,
  selected_option_id uuid REFERENCES public.plan_options(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_decision_events_plan_created_idx
  ON public.plan_decision_events(plan_id, created_at DESC);
ALTER TABLE public.plan_decision_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plan_decision_events FROM public, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.featured_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('google','openstreetmap')),
  provider_place_id text NOT NULL CHECK (char_length(provider_place_id) BETWEEN 1 AND 256),
  sponsor_label text NOT NULL CHECK (char_length(trim(sponsor_label)) BETWEEN 1 AND 100),
  is_active boolean NOT NULL DEFAULT false,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT featured_locations_window_check CHECK (ends_at > starts_at),
  UNIQUE(provider, provider_place_id, starts_at)
);
CREATE INDEX IF NOT EXISTS featured_locations_active_window_idx
  ON public.featured_locations(provider, is_active, starts_at, ends_at);
ALTER TABLE public.featured_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.featured_locations FROM public, anon, authenticated;
GRANT SELECT ON TABLE public.featured_locations TO service_role;

-- ------------------------------------------------------------------------------
-- 5. FINALIZATION RUNS: Allow Multiple Runs (Drop unique index, add non-unique)
-- ------------------------------------------------------------------------------
DROP INDEX IF EXISTS public.finalization_runs_one_per_plan_idx;
CREATE INDEX IF NOT EXISTS finalization_runs_plan_finalized_idx
  ON public.finalization_runs(plan_id, finalized_at DESC);

-- ------------------------------------------------------------------------------
-- 6. RPC: create_plan_with_options & create_plan_with_options_idempotent
-- (With per-option provider assignment fix and AED currency support)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_plan_with_options(
  p_title text, p_description text, p_location text, p_currency text,
  p_expected_participants integer, p_timezone text, p_closes_at timestamptz,
  p_options jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_item jsonb;
  v_order integer := 0;
  v_starts_at timestamptz;
  v_cost integer;
  v_place_provider text;
  v_place_id text;
  v_latitude double precision;
  v_longitude double precision;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING errcode='42501'; END IF;
  IF p_title IS NULL OR char_length(trim(p_title)) NOT BETWEEN 1 AND 200
    OR char_length(coalesce(p_description,'')) > 2000
    OR char_length(coalesce(p_location,'')) > 240
    OR p_closes_at IS NULL OR p_closes_at <= now()
  THEN RAISE EXCEPTION 'invalid_plan' USING errcode='22023'; END IF;
  IF upper(trim(coalesce(p_currency,''))) NOT IN ('SAR','AED','USD','EUR','GBP') THEN
    RAISE EXCEPTION 'invalid_currency' USING errcode='22023'; END IF;
  IF p_expected_participants IS NULL OR p_expected_participants NOT BETWEEN 2 AND 500 THEN
    RAISE EXCEPTION 'invalid_expected_participants' USING errcode='22023'; END IF;
  IF p_timezone IS NULL OR char_length(p_timezone) NOT BETWEEN 1 AND 100
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone)
  THEN RAISE EXCEPTION 'invalid_timezone' USING errcode='22023'; END IF;
  IF p_options IS NULL OR jsonb_typeof(p_options) <> 'array'
    OR jsonb_array_length(p_options) NOT BETWEEN 2 AND 5
  THEN RAISE EXCEPTION 'two_to_five_options_required' USING errcode='22023'; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_options) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN RAISE EXCEPTION 'invalid_option' USING errcode='22023'; END IF;
    BEGIN
      v_starts_at := (v_item->>'starts_at')::timestamptz;
      v_cost := (v_item->>'estimated_cost_minor')::integer;
      v_latitude := nullif(v_item->>'place_latitude','')::double precision;
      v_longitude := nullif(v_item->>'place_longitude','')::double precision;
    EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'invalid_option' USING errcode='22023'; END;
    v_place_provider := nullif(v_item->>'place_provider','');
    v_place_id := nullif(v_item->>'place_provider_id','');
    IF v_starts_at IS NULL OR v_cost IS NULL OR v_starts_at <= now()
      OR p_closes_at >= v_starts_at OR v_cost NOT BETWEEN 0 AND 100000000
      OR char_length(coalesce(v_item->>'location','')) > 240
      OR char_length(coalesce(v_item->>'place_name','')) > 200
      OR char_length(coalesce(v_item->>'place_category','')) > 100
      OR (v_place_provider IS NOT NULL AND v_place_provider NOT IN ('google','openstreetmap'))
      OR (v_place_provider='google' AND (nullif(v_item->>'place_name','') IS NOT NULL
        OR nullif(v_item->>'place_latitude','') IS NOT NULL OR nullif(v_item->>'place_longitude','') IS NOT NULL
        OR nullif(v_item->>'place_price_level','') IS NOT NULL))
      OR (v_place_id IS NOT NULL AND (char_length(v_place_id) < 1 OR char_length(v_place_id) > 256))
      OR (v_latitude IS NOT NULL AND v_latitude NOT BETWEEN -90 AND 90)
      OR (v_longitude IS NOT NULL AND v_longitude NOT BETWEEN -180 AND 180)
      OR coalesce(v_item->>'place_price_level','UNSPECIFIED') NOT IN ('FREE','INEXPENSIVE','MODERATE','EXPENSIVE','VERY_EXPENSIVE','UNSPECIFIED')
    THEN RAISE EXCEPTION 'invalid_option' USING errcode='22023'; END IF;
  END LOOP;

  INSERT INTO public.profiles(id, display_name)
  VALUES(auth.uid(), left(coalesce(nullif(auth.jwt()->>'email',''),'PlanCloser organizer'),120))
  ON CONFLICT(id) DO NOTHING;
  INSERT INTO public.plans(
    id,owner_id,public_token,title,description,default_location,currency,
    default_estimated_cost_minor,expected_participants,timezone,closes_at,status
  ) VALUES (
    v_plan_id,auth.uid(),v_token,trim(p_title),nullif(trim(p_description),''),
    nullif(trim(p_location),''),upper(trim(p_currency)),
    (p_options->0->>'estimated_cost_minor')::integer,p_expected_participants,
    p_timezone,p_closes_at,'DRAFT'
  );
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_options) LOOP
    v_place_provider := nullif(v_item->>'place_provider','');
    INSERT INTO public.plan_options(
      plan_id,sort_order,starts_at,location,estimated_cost_minor,place_name,place_category,
      place_provider,place_provider_id,place_latitude,place_longitude,place_price_level
    ) VALUES (
      v_plan_id,v_order,(v_item->>'starts_at')::timestamptz,
      nullif(trim(v_item->>'location'),''),(v_item->>'estimated_cost_minor')::integer,
      nullif(trim(v_item->>'place_name'),''),nullif(trim(v_item->>'place_category'),''),
      v_place_provider,nullif(v_item->>'place_provider_id',''),
      nullif(v_item->>'place_latitude','')::double precision,
      nullif(v_item->>'place_longitude','')::double precision,
      CASE WHEN v_place_provider='google' THEN null ELSE coalesce(nullif(v_item->>'place_price_level',''),'UNSPECIFIED') END
    );
    v_order := v_order + 1;
  END LOOP;
  UPDATE public.plans SET status='OPEN',updated_at=now() WHERE id=v_plan_id;
  RETURN jsonb_build_object('id',v_plan_id,'public_token',v_token);
END $$;
REVOKE ALL ON FUNCTION public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_plan_with_options(text,text,text,text,integer,text,timestamptz,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_plan_with_options_idempotent(
  p_request_key text, p_title text, p_description text, p_location text,
  p_currency text, p_expected_participants integer, p_timezone text,
  p_closes_at timestamptz, p_options jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan_id uuid; v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 32 AND 256 THEN
    RAISE EXCEPTION 'invalid_request_key' USING errcode='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || p_request_key, 0));
  SELECT r.plan_id INTO v_plan_id FROM public.plan_creation_requests r
  WHERE r.owner_id=auth.uid() AND r.request_key=p_request_key;
  IF v_plan_id IS NOT NULL THEN
    SELECT jsonb_build_object('id',p.id,'public_token',p.public_token) INTO v_result
    FROM public.plans p WHERE p.id=v_plan_id;
    RETURN v_result;
  END IF;
  v_result := public.create_plan_with_options(p_title,p_description,p_location,p_currency,
    p_expected_participants,p_timezone,p_closes_at,p_options);
  INSERT INTO public.plan_creation_requests(owner_id,request_key,plan_id)
  VALUES(auth.uid(),p_request_key,(v_result->>'id')::uuid);
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.create_plan_with_options_idempotent(text,text,text,text,text,integer,text,timestamptz,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_plan_with_options_idempotent(text,text,text,text,text,integer,text,timestamptz,jsonb) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. RPC: GUEST SUBMISSIONS & RECOVERY (v2)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_guest_response_v2(
  p_public_token text, p_submission_key text, p_edit_token text,
  p_guest_name text, p_budget_max_minor integer, p_notification_email text,
  p_availability jsonb, p_guest_note text DEFAULT null
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan public.plans%rowtype; v_response_id uuid; v_edit_hash text;
  v_submission_hash text; v_option record; v_choice text; v_count integer;
  v_name text;
BEGIN
  v_name := regexp_replace(trim(p_guest_name), '\s+', ' ', 'g');
  IF p_public_token IS NULL OR char_length(p_public_token) NOT BETWEEN 32 AND 256
    OR p_submission_key IS NULL OR char_length(p_submission_key) NOT BETWEEN 32 AND 256
    OR p_edit_token IS NULL OR char_length(p_edit_token) NOT BETWEEN 32 AND 256
    OR v_name IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 120
    OR p_budget_max_minor IS NULL OR p_budget_max_minor NOT BETWEEN 0 AND 100000000
    OR char_length(coalesce(p_notification_email,'')) > 320
    OR char_length(coalesce(p_guest_note,'')) > 500
    OR p_availability IS NULL OR jsonb_typeof(p_availability) <> 'object'
    OR (SELECT count(*) FROM jsonb_each(p_availability)) > 5
  THEN RAISE EXCEPTION 'invalid_response' USING errcode='22023'; END IF;
  SELECT * INTO v_plan FROM public.plans WHERE public_token=p_public_token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_invitation' USING errcode='P0002'; END IF;
  IF v_plan.status <> 'OPEN' OR v_plan.closes_at <= now() THEN RAISE EXCEPTION 'voting_closed' USING errcode='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_availability) e
    WHERE jsonb_typeof(e.value) <> 'string' OR e.value#>>'{}' NOT IN ('yes','maybe','no')
      OR NOT EXISTS(SELECT 1 FROM public.plan_options o WHERE o.plan_id=v_plan.id AND o.id::text=e.key))
  THEN RAISE EXCEPTION 'invalid_availability' USING errcode='22023'; END IF;
  v_submission_hash := encode(extensions.digest(p_submission_key,'sha256'),'hex');
  v_edit_hash := encode(extensions.digest(p_edit_token,'sha256'),'hex');
  SELECT id INTO v_response_id FROM public.responses WHERE plan_id=v_plan.id AND submission_key_hash=v_submission_hash;
  IF v_response_id IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.responses WHERE id=v_response_id AND edit_token_hash=v_edit_hash) THEN
      RAISE EXCEPTION 'duplicate_submission_key' USING errcode='23505'; END IF;
    RETURN jsonb_build_object('response_id',v_response_id,'duplicate',true);
  END IF;
  SELECT count(*) INTO v_count FROM public.responses WHERE plan_id=v_plan.id;
  IF v_count >= v_plan.expected_participants THEN RAISE EXCEPTION 'response_capacity_reached' USING errcode='P0003'; END IF;
  INSERT INTO public.responses(plan_id,guest_name,private_budget_max_minor,notification_email,
    edit_token_hash,submission_key_hash,guest_note)
  VALUES(v_plan.id,v_name,p_budget_max_minor,nullif(trim(p_notification_email),''),v_edit_hash,v_submission_hash,nullif(trim(p_guest_note),''))
  RETURNING id INTO v_response_id;
  FOR v_option IN SELECT id FROM public.plan_options WHERE plan_id=v_plan.id LOOP
    v_choice := coalesce(p_availability->>v_option.id::text,'no');
    INSERT INTO public.availability(plan_id,response_id,option_id,available,choice)
    VALUES(v_plan.id,v_response_id,v_option.id,v_choice='yes',v_choice);
  END LOOP;
  RETURN jsonb_build_object('response_id',v_response_id,'duplicate',false);
END $$;

CREATE OR REPLACE FUNCTION public.edit_guest_response_v2(
  p_public_token text,p_edit_token text,p_guest_name text,p_budget_max_minor integer,
  p_notification_email text,p_availability jsonb,p_guest_note text DEFAULT null
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan public.plans%rowtype; v_response public.responses%rowtype;
  v_option record; v_choice text; v_name text;
BEGIN
  v_name := regexp_replace(trim(p_guest_name), '\s+', ' ', 'g');
  IF p_public_token IS NULL OR char_length(p_public_token) NOT BETWEEN 32 AND 256
    OR p_edit_token IS NULL OR char_length(p_edit_token) NOT BETWEEN 32 AND 256
    OR v_name IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 120
    OR p_budget_max_minor IS NULL OR p_budget_max_minor NOT BETWEEN 0 AND 100000000
    OR char_length(coalesce(p_notification_email,'')) > 320
    OR char_length(coalesce(p_guest_note,'')) > 500
    OR p_availability IS NULL OR jsonb_typeof(p_availability) <> 'object'
    OR (SELECT count(*) FROM jsonb_each(p_availability)) > 5
  THEN RAISE EXCEPTION 'invalid_response' USING errcode='22023'; END IF;
  SELECT r.* INTO v_response FROM public.responses r JOIN public.plans p ON p.id=r.plan_id
  WHERE p.public_token=p_public_token AND r.edit_token_hash=encode(extensions.digest(p_edit_token,'sha256'),'hex')
  FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_edit_token' USING errcode='P0002'; END IF;
  SELECT * INTO v_plan FROM public.plans WHERE id=v_response.plan_id FOR SHARE;
  IF v_plan.status <> 'OPEN' OR v_plan.closes_at <= now() THEN RAISE EXCEPTION 'voting_closed' USING errcode='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_availability) e
    WHERE jsonb_typeof(e.value) <> 'string' OR e.value#>>'{}' NOT IN ('yes','maybe','no')
      OR NOT EXISTS(SELECT 1 FROM public.plan_options o WHERE o.plan_id=v_plan.id AND o.id::text=e.key))
  THEN RAISE EXCEPTION 'invalid_availability' USING errcode='22023'; END IF;
  UPDATE public.responses SET guest_name=v_name,private_budget_max_minor=p_budget_max_minor,
    notification_email=nullif(trim(p_notification_email),''),guest_note=nullif(trim(p_guest_note),''),updated_at=now()
  WHERE id=v_response.id;
  DELETE FROM public.availability WHERE response_id=v_response.id;
  FOR v_option IN SELECT id FROM public.plan_options WHERE plan_id=v_plan.id LOOP
    v_choice := coalesce(p_availability->>v_option.id::text,'no');
    INSERT INTO public.availability(plan_id,response_id,option_id,available,choice)
    VALUES(v_plan.id,v_response.id,v_option.id,v_choice='yes',v_choice);
  END LOOP;
  RETURN jsonb_build_object('response_id',v_response.id,'updated',true);
END $$;

CREATE OR REPLACE FUNCTION public.get_guest_response(p_public_token text,p_edit_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_response public.responses%rowtype; v_plan_id uuid;
BEGIN
  IF p_public_token IS NULL OR char_length(p_public_token) NOT BETWEEN 32 AND 256
    OR p_edit_token IS NULL OR char_length(p_edit_token) NOT BETWEEN 32 AND 256 THEN
    RAISE EXCEPTION 'invalid_response' USING errcode='22023'; END IF;
  SELECT r.* INTO v_response FROM public.responses r JOIN public.plans p ON p.id=r.plan_id
  WHERE p.public_token=p_public_token AND r.edit_token_hash=encode(extensions.digest(p_edit_token,'sha256'),'hex');
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_edit_token' USING errcode='P0002'; END IF;
  v_plan_id := v_response.plan_id;
  RETURN jsonb_build_object('response',jsonb_build_object(
    'guest_name',v_response.guest_name,'note',v_response.guest_note,
    'availability',(SELECT coalesce(jsonb_object_agg(a.option_id,a.choice),'{}'::jsonb)
      FROM public.availability a WHERE a.response_id=v_response.id AND a.plan_id=v_plan_id)));
END $$;

REVOKE ALL ON FUNCTION public.submit_guest_response_v2(text,text,text,text,integer,text,jsonb,text) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.edit_guest_response_v2(text,text,text,integer,text,jsonb,text) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_guest_response(text,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_guest_response_v2(text,text,text,text,integer,text,jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.edit_guest_response_v2(text,text,text,integer,text,jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_guest_response(text,text) TO service_role;

-- ------------------------------------------------------------------------------
-- 8. PLAN LIFECYCLE TRIGGER: GUC Null-Guard & Authorized Transitions
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_plan_lifecycle()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_authorized_reopen boolean :=
    coalesce(current_setting('plancloser.allow_terminal_reopen', true) = 'true', false)
    AND auth.uid() IS NOT NULL AND auth.uid() = old.owner_id
    AND old.status IN ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS')
    AND new.status = 'OPEN' AND new.closes_at > now()
    AND new.winning_option_id IS NULL AND new.finalized_at IS NULL;
  v_authorized_override boolean :=
    coalesce(current_setting('plancloser.allow_host_override', true) = 'true', false)
    AND auth.uid() IS NOT NULL AND auth.uid() = old.owner_id
    AND old.status IN ('OPEN','NO_CONSENSUS')
    AND new.status = 'CONFIRMED'
    AND new.winning_option_id IS NOT NULL AND new.finalized_at IS NOT NULL;
BEGIN
  IF old.owner_id IS DISTINCT FROM new.owner_id
    OR old.public_token IS DISTINCT FROM new.public_token
    OR old.algorithm_version IS DISTINCT FROM new.algorithm_version
  THEN RAISE EXCEPTION 'immutable_plan_identity' USING errcode = '42501'; END IF;

  IF old.status IN ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS','CANCELLED')
    AND new IS DISTINCT FROM old AND NOT (v_authorized_reopen OR v_authorized_override)
  THEN RAISE EXCEPTION 'terminal_plan_is_immutable' USING errcode = '55000'; END IF;

  IF old.status = 'DRAFT' AND new.status NOT IN ('DRAFT','OPEN','CANCELLED') THEN
    RAISE EXCEPTION 'invalid_plan_transition' USING errcode = '55000';
  ELSIF old.status = 'OPEN' AND new.status NOT IN ('OPEN','FINALIZING','CANCELLED') AND NOT v_authorized_override THEN
    RAISE EXCEPTION 'invalid_plan_transition' USING errcode = '55000';
  ELSIF old.status = 'FINALIZING' AND new.status NOT IN ('FINALIZING','CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') THEN
    RAISE EXCEPTION 'invalid_plan_transition' USING errcode = '55000';
  END IF;

  IF new.status = 'CONFIRMED'
    AND (new.winning_option_id IS NULL OR new.finalized_at IS NULL)
  THEN RAISE EXCEPTION 'confirmed_plan_requires_winner' USING errcode = '23514';
  ELSIF new.status = 'CLOSED_NO_RESPONSES'
    AND (new.winning_option_id IS NOT NULL OR new.finalized_at IS NULL)
  THEN RAISE EXCEPTION 'invalid_empty_plan_finalization' USING errcode = '23514';
  ELSIF new.status = 'NO_CONSENSUS'
    AND (new.winning_option_id IS NOT NULL OR new.finalized_at IS NULL)
  THEN RAISE EXCEPTION 'no_consensus_plan_has_winner' USING errcode = '23514';
  ELSIF new.status IN ('DRAFT','OPEN','FINALIZING','CANCELLED')
    AND (new.winning_option_id IS NOT NULL OR new.finalized_at IS NOT NULL)
  THEN RAISE EXCEPTION 'unfinished_plan_has_final_result' USING errcode = '23514';
  END IF;
  RETURN new;
END $$;

-- ------------------------------------------------------------------------------
-- 9. RPC: SCORING & FINALIZATION (Integer units: Yes=5, Maybe=3, No=0)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_plan_release_a(p_plan_id uuid,p_due_only boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan public.plans%rowtype; v_option record; v_total integer; v_yes integer;
  v_maybe integer; v_eligible_yes integer;
  v_budget integer; v_score_units integer; v_best_score_units integer := -1;
  v_best_yes integer := -1; v_best_budget integer := -1;
  v_best_cost integer := 2147483647; v_best_order integer := 32767; v_best_id uuid;
  v_results jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_plan FROM public.plans WHERE id=p_plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  IF p_due_only AND (v_plan.status <> 'OPEN' OR v_plan.closes_at > now()) THEN
    RETURN jsonb_build_object('status',v_plan.status); END IF;
  IF NOT p_due_only AND (auth.uid() IS NULL OR v_plan.owner_id <> auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING errcode='42501'; END IF;
  IF v_plan.status IN ('CONFIRMED','CLOSED_NO_RESPONSES','NO_CONSENSUS') THEN
    RETURN jsonb_build_object('status',v_plan.status,'winning_option_id',v_plan.winning_option_id); END IF;
  IF v_plan.status='CANCELLED' THEN
    IF p_due_only THEN RETURN jsonb_build_object('status','CANCELLED'); END IF;
    RAISE EXCEPTION 'plan_cancelled' USING errcode='P0001'; END IF;
  IF NOT p_due_only AND v_plan.status <> 'OPEN' THEN
    RAISE EXCEPTION 'plan_not_open' USING errcode='P0001'; END IF;
  UPDATE public.plans SET status='FINALIZING',updated_at=now() WHERE id=p_plan_id;
  SELECT count(*) INTO v_total FROM public.responses WHERE plan_id=p_plan_id;
  FOR v_option IN SELECT * FROM public.plan_options WHERE plan_id=p_plan_id ORDER BY sort_order LOOP
    SELECT count(*) FILTER(WHERE a.choice='yes'),
      count(*) FILTER(WHERE a.choice='maybe'),
      count(*) FILTER(WHERE a.choice='yes' AND r.private_budget_max_minor >= v_option.estimated_cost_minor),
      count(*) FILTER(WHERE r.private_budget_max_minor >= v_option.estimated_cost_minor),
      coalesce(sum(CASE WHEN a.choice='yes' AND r.private_budget_max_minor >= v_option.estimated_cost_minor THEN 5
        WHEN a.choice='maybe' AND r.private_budget_max_minor >= v_option.estimated_cost_minor THEN 3 ELSE 0 END),0)
    INTO v_yes,v_maybe,v_eligible_yes,v_budget,v_score_units
    FROM public.responses r LEFT JOIN public.availability a
      ON a.response_id=r.id AND a.option_id=v_option.id WHERE r.plan_id=p_plan_id;
    v_yes := coalesce(v_yes,0); v_maybe := coalesce(v_maybe,0);
    v_eligible_yes := coalesce(v_eligible_yes,0);
    v_budget := coalesce(v_budget,0); v_score_units := coalesce(v_score_units,0);
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'option_id',v_option.id,'fit_score',v_score_units::numeric / 5,'fit_score_units',v_score_units,'yes_count',v_yes,'maybe_count',v_maybe,
      'availability_count',v_yes,'budget_compatible_count',v_budget,'total_responses',v_total));
    IF v_score_units > v_best_score_units OR (v_score_units=v_best_score_units AND v_eligible_yes>v_best_yes)
      OR (v_score_units=v_best_score_units AND v_eligible_yes=v_best_yes AND v_budget>v_best_budget)
      OR (v_score_units=v_best_score_units AND v_eligible_yes=v_best_yes AND v_budget=v_best_budget
        AND v_option.estimated_cost_minor<v_best_cost)
      OR (v_score_units=v_best_score_units AND v_eligible_yes=v_best_yes AND v_budget=v_best_budget
        AND v_option.estimated_cost_minor=v_best_cost AND v_option.sort_order<v_best_order)
    THEN
      v_best_id:=v_option.id; v_best_score_units:=v_score_units; v_best_yes:=v_eligible_yes;
      v_best_budget:=v_budget; v_best_cost:=v_option.estimated_cost_minor; v_best_order:=v_option.sort_order;
    END IF;
  END LOOP;
  IF v_total=0 THEN
    UPDATE public.plans SET status='CLOSED_NO_RESPONSES',finalized_at=now(),updated_at=now() WHERE id=p_plan_id;
  ELSE
    INSERT INTO public.finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
    VALUES(p_plan_id,'release-a-v3',CASE WHEN v_best_score_units>0 THEN v_best_id ELSE null END,v_total,v_results);
    UPDATE public.plans SET status=CASE WHEN v_best_score_units>0 THEN 'CONFIRMED'::public.plan_status ELSE 'NO_CONSENSUS'::public.plan_status END,
      winning_option_id=CASE WHEN v_best_score_units>0 THEN v_best_id ELSE null END,finalized_at=now(),updated_at=now()
    WHERE id=p_plan_id;
  END IF;
  RETURN jsonb_build_object('status',CASE WHEN v_total=0 THEN 'CLOSED_NO_RESPONSES' WHEN v_best_score_units>0 THEN 'CONFIRMED' ELSE 'NO_CONSENSUS' END,
    'winning_option_id',CASE WHEN v_best_score_units>0 THEN v_best_id ELSE null END,'total_responses',v_total);
END $$;
REVOKE ALL ON FUNCTION public.finalize_plan_release_a(uuid,boolean) FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.finalize_plan(p_plan_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.finalize_plan_release_a(p_plan_id,false)
$$;
CREATE OR REPLACE FUNCTION public.finalize_due_plan(p_plan_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.finalize_plan_release_a(p_plan_id,true)
$$;
REVOKE ALL ON FUNCTION public.finalize_plan(uuid) FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.finalize_due_plan(uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_plan(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. RPC: ORGANIZER CONTROLS (reopen_plan_v2 & override_plan_option)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reopen_plan_v2(p_plan_id uuid,p_confirmed boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.plans%rowtype; v_next_deadline timestamptz; v_first_option timestamptz;
BEGIN
  SELECT * INTO v_plan FROM public.plans WHERE id=p_plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  IF auth.uid() IS NULL OR auth.uid()<>v_plan.owner_id THEN RAISE EXCEPTION 'not_authorized' USING errcode='42501'; END IF;
  IF v_plan.status NOT IN ('CONFIRMED','NO_CONSENSUS','CLOSED_NO_RESPONSES') THEN RAISE EXCEPTION 'plan_not_reopenable' USING errcode='P0001'; END IF;
  IF v_plan.status='CONFIRMED' AND p_confirmed IS NOT TRUE THEN RAISE EXCEPTION 'confirmation_required' USING errcode='22023'; END IF;
  v_next_deadline := now()+interval '24 hours';
  SELECT min(starts_at) INTO v_first_option FROM public.plan_options WHERE plan_id=p_plan_id;
  IF v_first_option IS NULL OR v_first_option <= v_next_deadline THEN RAISE EXCEPTION 'options_too_soon_to_reopen' USING errcode='22023'; END IF;
  PERFORM set_config('plancloser.allow_terminal_reopen','true',true);
  UPDATE public.plans SET status='OPEN',closes_at=v_next_deadline,winning_option_id=null,finalized_at=null,updated_at=now()
    WHERE id=p_plan_id;
  PERFORM set_config('plancloser.allow_terminal_reopen','false',true);
  INSERT INTO public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,details)
    VALUES(p_plan_id,auth.uid(),'reopen',v_plan.status::text,'OPEN',jsonb_build_object('new_closes_at',v_next_deadline));
  RETURN jsonb_build_object('id',p_plan_id,'status','OPEN','closes_at',v_next_deadline);
END $$;
REVOKE ALL ON FUNCTION public.reopen_plan_v2(uuid,boolean) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_plan_v2(uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.override_plan_option(p_plan_id uuid,p_option_id uuid,p_confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.plans%rowtype; v_total integer; v_results jsonb;
BEGIN
  IF p_confirmed IS NOT TRUE THEN RAISE EXCEPTION 'confirmation_required' USING errcode='22023'; END IF;
  SELECT * INTO v_plan FROM public.plans WHERE id=p_plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  IF auth.uid() IS NULL OR auth.uid()<>v_plan.owner_id THEN RAISE EXCEPTION 'not_authorized' USING errcode='42501'; END IF;
  IF v_plan.status NOT IN ('OPEN','NO_CONSENSUS') THEN RAISE EXCEPTION 'plan_not_overridable' USING errcode='P0001'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.plan_options WHERE id=p_option_id AND plan_id=p_plan_id AND starts_at>now()) THEN
    RAISE EXCEPTION 'invalid_override_option' USING errcode='22023'; END IF;
  SELECT count(*) INTO v_total FROM public.responses WHERE plan_id=p_plan_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('option_id',o.id,'place_name',o.place_name,
    'selected_by_organizer',o.id=p_option_id) ORDER BY o.sort_order),'[]'::jsonb)
    INTO v_results FROM public.plan_options o WHERE o.plan_id=p_plan_id;
  INSERT INTO public.finalization_runs(plan_id,algorithm_version,selected_option_id,input_response_count,results_json)
    VALUES(p_plan_id,'host-override-v1',p_option_id,v_total,v_results);
  PERFORM set_config('plancloser.allow_host_override','true',true);
  UPDATE public.plans SET status='CONFIRMED',winning_option_id=p_option_id,finalized_at=now(),updated_at=now()
    WHERE id=p_plan_id;
  PERFORM set_config('plancloser.allow_host_override','false',true);
  RETURN jsonb_build_object('id',p_plan_id,'status','CONFIRMED','winning_option_id',p_option_id,
    'decision_source','organizer_override','input_response_count',v_total);
END $$;
REVOKE ALL ON FUNCTION public.override_plan_option(uuid,uuid,boolean) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.override_plan_option(uuid,uuid,boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 11. RPC: PUBLIC & HOST VIEWS (get_public_plan, get_host_plan_summary, get_confirmed_plan)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_plan(p_public_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_result jsonb; v_plan_id uuid; v_status public.plan_status; v_closes_at timestamptz;
BEGIN
  IF p_public_token IS NULL OR char_length(p_public_token) NOT BETWEEN 32 AND 256 THEN RETURN null; END IF;
  SELECT id,status,closes_at INTO v_plan_id,v_status,v_closes_at FROM public.plans WHERE public_token=p_public_token;
  IF v_plan_id IS NOT NULL AND v_status='OPEN' AND v_closes_at <= now() THEN PERFORM public.finalize_due_plan(v_plan_id); END IF;
  SELECT jsonb_build_object(
    'id',p.id,'title',p.title,'description',p.description,'location',p.default_location,'currency',p.currency,
    'timezone',p.timezone,'closes_at',p.closes_at,'status',p.status,
    'options',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',o.id,'sort_order',o.sort_order,'starts_at',o.starts_at,'location',o.location,
      'estimated_cost_minor',o.estimated_cost_minor,'place_name',o.place_name,'place_category',o.place_category,
      'place_provider',o.place_provider,'place_provider_id',o.place_provider_id,
      'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,'place_price_level',o.place_price_level
    ) ORDER BY o.sort_order) FROM public.plan_options o WHERE o.plan_id=p.id),'[]'::jsonb)
  ) INTO v_result FROM public.plans p WHERE p.public_token=p_public_token;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.get_public_plan(text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_plan(text) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_host_plan_summary(p_plan_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.plans%rowtype; v_result jsonb; v_total integer; v_algorithm text;
BEGIN
  SELECT * INTO v_plan FROM public.plans WHERE id=p_plan_id AND owner_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  SELECT count(*) INTO v_total FROM public.responses WHERE plan_id=v_plan.id;
  SELECT algorithm_version INTO v_algorithm FROM public.finalization_runs WHERE plan_id=v_plan.id ORDER BY finalized_at DESC LIMIT 1;
  SELECT jsonb_build_object(
    'id',v_plan.id,'public_token',v_plan.public_token,'title',v_plan.title,'status',v_plan.status,
    'closes_at',v_plan.closes_at,'expected_participants',v_plan.expected_participants,'total_responses',v_total,
    'winning_option_id',v_plan.winning_option_id,
    'decision_source',CASE WHEN v_algorithm='host-override-v1' THEN 'organizer_override' WHEN v_algorithm IS NOT NULL THEN 'algorithm' ELSE null END,
    'respondents',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'guest_name',r.guest_name,
      'note',r.guest_note,'availability',(SELECT coalesce(jsonb_object_agg(a.option_id,a.choice),'{}'::jsonb)
        FROM public.availability a WHERE a.response_id=r.id),'created_at',r.created_at) ORDER BY r.created_at)
      FROM public.responses r WHERE r.plan_id=v_plan.id),'[]'::jsonb),
    'options',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',o.id,'starts_at',o.starts_at,'location',o.location,'estimated_cost_minor',o.estimated_cost_minor,
      'place_name',o.place_name,'place_category',o.place_category,'place_provider',o.place_provider,
      'place_provider_id',o.place_provider_id,'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,
      'place_price_level',o.place_price_level,
      'availability_count',(SELECT count(*) FROM public.availability a WHERE a.option_id=o.id AND a.choice='yes'),
      'maybe_count',(SELECT count(*) FROM public.availability a WHERE a.option_id=o.id AND a.choice='maybe')) ORDER BY o.sort_order)
      FROM public.plan_options o WHERE o.plan_id=v_plan.id),'[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.get_host_plan_summary(uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_host_plan_summary(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_confirmed_plan(p_public_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.plans%rowtype; v_winner jsonb; v_run jsonb; v_version text;
BEGIN
  IF p_public_token IS NULL OR char_length(p_public_token) NOT BETWEEN 32 AND 256 THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  SELECT * INTO v_plan FROM public.plans WHERE public_token=p_public_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found' USING errcode='P0002'; END IF;
  IF v_plan.status NOT IN ('CONFIRMED','NO_CONSENSUS') THEN RAISE EXCEPTION 'plan_not_confirmed' USING errcode='P0001'; END IF;
  SELECT jsonb_build_object('id',o.id,'starts_at',o.starts_at,'location',o.location,
    'estimated_cost_minor',o.estimated_cost_minor,'place_name',o.place_name,'place_category',o.place_category,
    'place_provider',o.place_provider,'place_provider_id',o.place_provider_id,
    'place_latitude',o.place_latitude,'place_longitude',o.place_longitude,'place_price_level',o.place_price_level)
  INTO v_winner FROM public.plan_options o WHERE o.plan_id=v_plan.id AND o.id=v_plan.winning_option_id;
  SELECT algorithm_version INTO v_version FROM public.finalization_runs WHERE plan_id=v_plan.id ORDER BY finalized_at DESC LIMIT 1;
  IF v_version='host-override-v1' THEN
    SELECT jsonb_build_object('algorithm_version',f.algorithm_version,'decision_source','organizer_override',
      'selected_option_id',f.selected_option_id,'input_response_count',f.input_response_count,
      'results',f.results_json,'finalized_at',f.finalized_at)
    INTO v_run FROM public.finalization_runs f WHERE f.plan_id=v_plan.id ORDER BY f.finalized_at DESC LIMIT 1;
  ELSE
    SELECT jsonb_build_object('algorithm_version',f.algorithm_version,'decision_source','algorithm',
      'input_response_count',f.input_response_count,
      'results',(SELECT coalesce(jsonb_agg(jsonb_build_object('option_id',item->'option_id',
        'availability_count',item->'availability_count','yes_count',item->'yes_count','maybe_count',item->'maybe_count',
        'total_responses',item->'total_responses')),'[]'::jsonb) FROM jsonb_array_elements(f.results_json) item),
      'finalized_at',f.finalized_at)
    INTO v_run FROM public.finalization_runs f WHERE f.plan_id=v_plan.id ORDER BY f.finalized_at DESC LIMIT 1;
  END IF;
  RETURN jsonb_build_object('id',v_plan.id,'title',v_plan.title,'description',v_plan.description,
    'default_location',v_plan.default_location,'currency',v_plan.currency,'timezone',v_plan.timezone,
    'status',v_plan.status,'finalized_at',v_plan.finalized_at,'winner',v_winner,
    'decision_source',CASE WHEN v_version='host-override-v1' THEN 'organizer_override' ELSE 'algorithm' END,'finalization',v_run);
END $$;
REVOKE ALL ON FUNCTION public.get_confirmed_plan(text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_confirmed_plan(text) TO anon,authenticated,service_role;

-- ------------------------------------------------------------------------------
-- 12. TRIGGERS: DECISION AUDIT EVENTS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_plan_finalization_event()
RETURNS trigger LANGUAGE plpgsql security definer set search_path = public as $$
DECLARE v_from_status text;
BEGIN
  IF new.algorithm_version='host-override-v1' THEN
    SELECT status::text INTO v_from_status FROM public.plans WHERE id=new.plan_id;
  ELSE
    v_from_status := 'OPEN';
  END IF;
  INSERT INTO public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,selected_option_id,details)
  VALUES(new.plan_id,auth.uid(),CASE WHEN new.algorithm_version='host-override-v1' THEN 'override' ELSE 'finalize' END,
    v_from_status,CASE WHEN new.selected_option_id IS NULL THEN 'NO_CONSENSUS' ELSE 'CONFIRMED' END,
    new.selected_option_id,jsonb_build_object('algorithm_version',new.algorithm_version));
  RETURN new;
END $$;
DROP TRIGGER IF EXISTS plan_decision_finalization_event ON public.finalization_runs;
CREATE TRIGGER plan_decision_finalization_event AFTER INSERT ON public.finalization_runs
FOR EACH ROW EXECUTE FUNCTION public.record_plan_finalization_event();
REVOKE ALL ON FUNCTION public.record_plan_finalization_event() FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.record_empty_finalization_event()
RETURNS trigger LANGUAGE plpgsql security definer set search_path = public as $$
BEGIN
  IF old.status='FINALIZING' AND new.status='CLOSED_NO_RESPONSES'
    AND NOT EXISTS(SELECT 1 FROM public.plan_decision_events e
      WHERE e.plan_id=new.id AND e.action='finalize' AND e.created_at=transaction_timestamp()) THEN
    INSERT INTO public.plan_decision_events(plan_id,actor_id,action,from_status,to_status,details)
      VALUES(new.id,auth.uid(),'finalize','OPEN','CLOSED_NO_RESPONSES',jsonb_build_object('algorithm_version',new.algorithm_version));
  END IF;
  RETURN new;
END $$;
DROP TRIGGER IF EXISTS plan_decision_empty_finalization_event ON public.plans;
CREATE TRIGGER plan_decision_empty_finalization_event AFTER UPDATE OF status ON public.plans
FOR EACH ROW EXECUTE FUNCTION public.record_empty_finalization_event();
REVOKE ALL ON FUNCTION public.record_empty_finalization_event() FROM public,anon,authenticated;

-- ------------------------------------------------------------------------------
-- 13. MIGRATION LEDGER SYNC: Register all 7 migration versions in Supabase ledger
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'supabase_migrations' AND table_name = 'schema_migrations'
  ) THEN
    INSERT INTO supabase_migrations.schema_migrations(version)
    VALUES
      ('20261025000000'),
      ('20261025110000'),
      ('20261025120000'),
      ('20261025123000'),
      ('20261025124000'),
      ('20261025125000'),
      ('20261025212304')
    ON CONFLICT (version) DO NOTHING;
  END IF;
END $$;

COMMIT;
