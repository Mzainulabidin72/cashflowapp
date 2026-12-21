-- Payment lifecycle hardening (additive only).
--
-- Prerequisites:
--   * The existing subscription_payments_status_check must already permit
--     pending, verified, rejected, expired, and failed. Legacy paid records
--     are accepted for history compatibility.
--   * Existing payment statuses must be one of those values or legacy paid.
--   * The required tables/columns and RLS must exist; no active DML triggers
--     may rewrite payment/subscription rows during these transitions.
--   * There must be no duplicate pending payment for a subscription.
--
-- This migration does not update or delete existing rows, or replace existing
-- constraints, policies, triggers, tables, or columns. It adds a compatibility
-- check, a partial unique index, and a service-role-only transactional RPC.
-- It intentionally aborts if its preflight assumptions are not met.
--
-- Manual execution: review the preflight findings and schema first, back up
-- the project, then run this complete file in the Supabase SQL Editor only
-- after explicit approval. Do not run it via application startup.
--
-- Rollback (only after stopping new payment requests): remove only the objects
-- introduced here, in this order:
--   DROP FUNCTION public.verify_subscription_payment(uuid, uuid, jsonb);
--   DROP INDEX public.subscription_payments_one_pending_per_subscription;
--   ALTER TABLE public.subscription_payments
--     DROP CONSTRAINT subscription_payments_status_standard_check;
-- Existing data and the original status constraint remain untouched.

BEGIN;

DO $preflight$
DECLARE
  payment_table regclass := to_regclass('public.subscription_payments');
  table_name text;
  required_column record;
  status_attnum smallint;
  status_type text;
  constraint_row record;
  status_value text;
  accepted boolean;
  found_status_check boolean := false;
  duplicate_exists boolean;
  policy_exists boolean;
  relation_oid regclass;
BEGIN
  IF payment_table IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.subscription_payments does not exist';
  END IF;

  FOR required_column IN
    SELECT * FROM (VALUES
      ('subscription_payments', 'id'),
      ('subscription_payments', 'user_id'),
      ('subscription_payments', 'subscription_id'),
      ('subscription_payments', 'status'),
      ('subscription_payments', 'amount'),
      ('subscription_payments', 'payment_method'),
      ('subscription_payments', 'note'),
      ('subscription_payments', 'paid_at'),
      ('subscription_payments', 'provider'),
      ('subscription_payments', 'provider_order_id'),
      ('subscription_payments', 'provider_payload'),
      ('subscriptions', 'id'),
      ('subscriptions', 'user_id'),
      ('subscriptions', 'plan_id'),
      ('subscriptions', 'status'),
      ('subscriptions', 'starts_at'),
      ('subscriptions', 'ends_at'),
      ('subscriptions', 'updated_at'),
      ('subscription_plans', 'id'),
      ('subscription_plans', 'price'),
      ('subscription_plans', 'duration_days'),
      ('profiles', 'id'),
      ('profiles', 'role')
    ) AS expected(table_name, column_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = required_column.table_name
        AND c.column_name = required_column.column_name
    ) THEN
      RAISE EXCEPTION 'Preflight failed: missing column public.%.%',
        required_column.table_name, required_column.column_name;
    END IF;
  END LOOP;

  SELECT a.attnum, format_type(a.atttypid, a.atttypmod)
  INTO status_attnum, status_type
  FROM pg_attribute a
  WHERE a.attrelid = payment_table
    AND a.attname = 'status'
    AND NOT a.attisdropped;

  IF status_attnum IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: subscription_payments.status is not a live column';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND (
        (c.table_name = 'subscription_payments' AND c.column_name IN ('id', 'user_id', 'subscription_id')
          AND c.data_type <> 'uuid')
        OR (c.table_name = 'subscriptions' AND c.column_name IN ('id', 'user_id', 'plan_id')
          AND c.data_type <> 'uuid')
        OR (c.table_name = 'subscription_plans' AND c.column_name = 'id'
          AND c.data_type <> 'uuid')
        OR (c.table_name = 'profiles' AND c.column_name = 'id'
          AND c.data_type <> 'uuid')
        OR (c.table_name = 'profiles' AND c.column_name = 'role'
          AND c.data_type NOT IN ('text', 'character varying', 'character'))
        OR (c.table_name = 'subscription_payments' AND c.column_name IN ('provider', 'provider_order_id', 'payment_method', 'note')
          AND c.data_type NOT IN ('text', 'character varying', 'character'))
        OR (c.table_name = 'subscription_payments' AND c.column_name = 'provider_payload'
          AND c.data_type <> 'jsonb')
        OR (c.table_name = 'subscription_payments' AND c.column_name = 'paid_at'
          AND c.data_type <> 'timestamp with time zone')
        OR (c.table_name = 'subscriptions' AND c.column_name IN ('starts_at', 'ends_at', 'updated_at')
          AND c.data_type <> 'timestamp with time zone')
        OR (c.table_name IN ('subscription_payments', 'subscription_plans')
          AND c.column_name IN ('amount', 'price')
          AND c.data_type NOT IN ('numeric', 'smallint', 'integer', 'bigint'))
        OR (c.table_name = 'subscription_plans' AND c.column_name = 'duration_days'
          AND c.data_type NOT IN ('smallint', 'integer', 'bigint'))
      )
  ) THEN
    RAISE EXCEPTION 'Preflight failed: one or more payment IDs, amounts, or plan durations use an unsupported data type';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = payment_table
      AND c.conname = 'subscription_payments_status_check'
      AND c.contype = 'c'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: expected check constraint subscription_payments_status_check was not found';
  END IF;

  FOR constraint_row IN
    SELECT c.conname, c.conkey, pg_get_expr(c.conbin, c.conrelid) AS expression
    FROM pg_constraint c
    WHERE c.conrelid = payment_table
      AND c.contype = 'c'
      AND status_attnum = ANY(c.conkey)
  LOOP
    IF constraint_row.conname = 'subscription_payments_status_check' THEN
      found_status_check := true;
    END IF;
    IF constraint_row.conkey IS DISTINCT FROM ARRAY[status_attnum]::smallint[] THEN
      RAISE EXCEPTION 'Preflight failed: status check constraint % also depends on other columns; review it manually',
        constraint_row.conname;
    END IF;
    FOREACH status_value IN ARRAY ARRAY['pending', 'verified', 'rejected', 'expired', 'failed']
    LOOP
      EXECUTE format(
        'SELECT COALESCE((%s), false) FROM (SELECT $1::text::%s AS status) AS candidate',
        constraint_row.expression,
        status_type
      )
      INTO accepted
      USING status_value;
      IF NOT accepted THEN
        RAISE EXCEPTION 'Preflight failed: existing status check % does not permit status %; no existing constraint will be replaced',
          constraint_row.conname, status_value;
      END IF;
    END LOOP;
  END LOOP;

  IF NOT found_status_check THEN
    RAISE EXCEPTION 'Preflight failed: the named payment status check does not constrain status';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.subscription_payments p
    WHERE p.status IS NULL
       OR p.status::text NOT IN ('pending', 'verified', 'rejected', 'expired', 'failed', 'paid')
  ) THEN
    RAISE EXCEPTION 'Preflight failed: payment history contains NULL or unrecognized statuses; rows were not changed';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.subscription_payments p
    WHERE p.status::text = 'pending'
      AND p.subscription_id IS NOT NULL
      AND p.user_id IS NOT NULL
    GROUP BY p.subscription_id, p.user_id
    HAVING count(*) > 1
  )
  INTO duplicate_exists;
  IF duplicate_exists THEN
    RAISE EXCEPTION 'Preflight failed: duplicate pending payments exist; resolve them without deleting history before adding the unique index';
  END IF;

  FOREACH table_name IN ARRAY ARRAY['subscription_payments', 'subscriptions', 'profiles', 'subscription_plans']
  LOOP
    relation_oid := to_regclass(format('public.%I', table_name));
    IF NOT EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE c.oid = relation_oid
        AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'Preflight failed: row-level security is not enabled on public.%', table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_policy p
      WHERE p.polrelid = relation_oid
    ) THEN
      RAISE EXCEPTION 'Preflight failed: no RLS policies exist on public.%; review access rules first', table_name;
    END IF;
  END LOOP;

  SELECT EXISTS (
    SELECT 1
    FROM pg_policy p
    WHERE p.polrelid = payment_table
      AND p.polpermissive
      AND p.polcmd IN ('r', '*')
      AND (
        (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'authenticated') = ANY(p.polroles)
        OR 0 = ANY(p.polroles)
      )
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%auth.uid%'
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%user_id%'
  )
  INTO policy_exists;
  IF NOT policy_exists THEN
    RAISE EXCEPTION 'Preflight failed: no authenticated owner-scoped SELECT policy was found on subscription_payments';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_policy p
    WHERE p.polrelid = to_regclass('public.subscriptions')
      AND p.polpermissive
      AND p.polcmd IN ('r', '*')
      AND (
        (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'authenticated') = ANY(p.polroles)
        OR 0 = ANY(p.polroles)
      )
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%auth.uid%'
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%user_id%'
  )
  INTO policy_exists;
  IF NOT policy_exists THEN
    RAISE EXCEPTION 'Preflight failed: no authenticated owner-scoped SELECT policy was found on subscriptions';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_policy p
    WHERE p.polrelid = to_regclass('public.profiles')
      AND p.polpermissive
      AND p.polcmd IN ('r', '*')
      AND (
        (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'authenticated') = ANY(p.polroles)
        OR 0 = ANY(p.polroles)
      )
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%auth.uid%'
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%id%'
  )
  INTO policy_exists;
  IF NOT policy_exists THEN
    RAISE EXCEPTION 'Preflight failed: no authenticated self-scoped SELECT policy was found on profiles';
  END IF;

  FOREACH table_name IN ARRAY ARRAY['subscription_payments', 'subscriptions', 'profiles', 'subscription_plans']
  LOOP
    relation_oid := to_regclass(format('public.%I', table_name));
    SELECT EXISTS (
      SELECT 1
      FROM pg_policy p
      WHERE p.polrelid = relation_oid
        AND p.polpermissive
        AND p.polcmd IN ('r', '*')
        AND (
          (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'authenticated') = ANY(p.polroles)
          OR 0 = ANY(p.polroles)
        )
        AND (
          lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%super_admin%'
          OR lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%is_admin%'
          OR lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%has_role%'
        )
    )
    INTO policy_exists;
    IF NOT policy_exists THEN
      RAISE EXCEPTION 'Preflight failed: no recognizable admin-scoped SELECT policy was found on public.%', table_name;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger t
    WHERE t.tgrelid IN (
      to_regclass('public.subscription_payments'),
      to_regclass('public.subscriptions')
    )
      AND NOT t.tgisinternal
      AND t.tgenabled <> 'D'
      AND ((t.tgtype & 4) = 4 OR (t.tgtype & 16) = 16)
  ) THEN
    RAISE EXCEPTION 'Preflight failed: an active INSERT/UPDATE trigger exists on payments or subscriptions; inspect it before proceeding';
  END IF;

  IF to_regprocedure('public.verify_subscription_payment(uuid,uuid,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: verify_subscription_payment already exists; it will not be overwritten';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'subscription_payments_one_pending_per_subscription'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: the pending-payment index name is already in use; it will not be overwritten';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = payment_table
      AND c.conname = 'subscription_payments_status_standard_check'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: the standard-status constraint name is already in use; it will not be overwritten';
  END IF;

  IF EXISTS (
    SELECT expected.role_name
    FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS expected(role_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = expected.role_name)
  ) THEN
    RAISE EXCEPTION 'Preflight failed: one or more expected Supabase database roles do not exist';
  END IF;
END
$preflight$;

ALTER TABLE public.subscription_payments
  ADD CONSTRAINT subscription_payments_status_standard_check
  CHECK (status::text IN ('pending', 'verified', 'rejected', 'expired', 'failed', 'paid'))
  NOT VALID;

ALTER TABLE public.subscription_payments
  VALIDATE CONSTRAINT subscription_payments_status_standard_check;

CREATE UNIQUE INDEX subscription_payments_one_pending_per_subscription
  ON public.subscription_payments (subscription_id, user_id)
  WHERE status = 'pending';

CREATE FUNCTION public.verify_subscription_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_provider_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor_role text;
  v_payment record;
  v_subscription record;
  v_plan record;
  v_duration_days integer;
  v_now timestamptz := transaction_timestamp();
BEGIN
  IF p_actor_id IS NULL THEN
    IF p_provider_payload IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUPER_ADMIN_REQUIRED';
    END IF;
  ELSE
    SELECT p.role INTO v_actor_role
    FROM public.profiles p
    WHERE p.id = p_actor_id;
    IF v_actor_role IS DISTINCT FROM 'super_admin' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUPER_ADMIN_REQUIRED';
    END IF;
  END IF;

  SELECT p.id, p.user_id, p.subscription_id, p.status, p.amount, p.provider, p.provider_order_id
  INTO v_payment
  FROM public.subscription_payments p
  WHERE p.id = p_payment_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_NOT_FOUND';
  END IF;
  IF v_payment.status::text <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_NOT_PENDING';
  END IF;
  IF p_actor_id IS NULL AND v_payment.provider IS DISTINCT FROM 'midtrans' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PAYMENT_PROVIDER';
  END IF;
  IF v_payment.subscription_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_SUBSCRIPTION_MISSING';
  END IF;

  SELECT s.id, s.user_id, s.plan_id, s.status
  INTO v_subscription
  FROM public.subscriptions s
  WHERE s.id = v_payment.subscription_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_SUBSCRIPTION_MISMATCH';
  END IF;
  IF v_subscription.user_id IS DISTINCT FROM v_payment.user_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_SUBSCRIPTION_MISMATCH';
  END IF;
  IF v_subscription.plan_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_PLAN_MISSING';
  END IF;

  SELECT sp.price::numeric AS price, sp.duration_days::integer AS duration_days
  INTO v_plan
  FROM public.subscription_plans sp
  WHERE sp.id = v_subscription.plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_PLAN_MISSING';
  END IF;
  IF v_plan.price IS NULL OR v_payment.amount::numeric IS DISTINCT FROM v_plan.price THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_AMOUNT_MISMATCH';
  END IF;
  IF p_actor_id IS NULL AND (
    p_provider_payload->>'order_id' IS DISTINCT FROM v_payment.provider_order_id
    OR p_provider_payload->>'gross_amount' IS NULL
    OR (p_provider_payload->>'gross_amount')::numeric IS DISTINCT FROM v_payment.amount::numeric
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_AMOUNT_MISMATCH';
  END IF;

  v_duration_days := COALESCE(NULLIF(v_plan.duration_days, 0), 30);
  IF v_duration_days < 1 OR v_duration_days > 3650 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PLAN_DURATION';
  END IF;

  UPDATE public.subscription_payments
  SET status = 'verified',
      paid_at = v_now,
      provider_payload = COALESCE(p_provider_payload, provider_payload)
  WHERE id = v_payment.id;

  IF v_subscription.status::text <> 'active' THEN
    UPDATE public.subscriptions
    SET status = 'active',
        starts_at = v_now,
        ends_at = v_now + make_interval(days => v_duration_days),
        updated_at = v_now
    WHERE id = v_subscription.id;
  END IF;

  RETURN jsonb_build_object(
    'payment_id', v_payment.id,
    'subscription_id', v_subscription.id,
    'status', 'verified',
    'duration_days', v_duration_days
  );
END
$function$;

REVOKE ALL ON FUNCTION public.verify_subscription_payment(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_subscription_payment(uuid, uuid, jsonb)
  TO service_role;

COMMIT;
