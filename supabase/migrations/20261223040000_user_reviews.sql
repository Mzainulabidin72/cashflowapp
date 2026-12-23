-- User reviews and moderation.
--
-- This is additive and deliberately aborts if the target table/view/function
-- already exists or the inspected profiles/auth prerequisites do not match.
-- Review the project's live schema and back up the database before applying
-- manually in the Supabase SQL Editor. Never run this from application startup.
--
-- Rollback (only if review data is no longer needed):
--   DROP VIEW public.published_user_reviews;
--   DROP TABLE public.user_reviews;
--   DROP FUNCTION public.set_user_reviews_updated_at();

BEGIN;

DO $preflight$
DECLARE
  profile_id_type text;
  profile_role_type text;
  profile_rls_enabled boolean;
  owner_policy_exists boolean;
BEGIN
  IF to_regclass('public.user_reviews') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.user_reviews already exists; inspect it and do not overwrite existing data';
  END IF;
  IF to_regclass('public.published_user_reviews') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.published_user_reviews already exists; inspect it before proceeding';
  END IF;
  IF to_regprocedure('public.set_user_reviews_updated_at()') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: set_user_reviews_updated_at() already exists; it will not be overwritten';
  END IF;
  IF to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: auth.users does not exist';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users'
      AND column_name = 'id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Preflight failed: auth.users.id is missing or is not UUID';
  END IF;
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Preflight failed: public.profiles does not exist';
  END IF;

  SELECT data_type INTO profile_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id';
  SELECT data_type INTO profile_role_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role';
  IF profile_id_type IS DISTINCT FROM 'uuid'
      OR profile_role_type IS NULL
      OR profile_role_type NOT IN ('text', 'character varying', 'character') THEN
    RAISE EXCEPTION 'Preflight failed: profiles.id must be UUID and profiles.role must be text';
  END IF;

  SELECT c.relrowsecurity INTO profile_rls_enabled
  FROM pg_class c
  WHERE c.oid = to_regclass('public.profiles');
  IF profile_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Preflight failed: RLS is not enabled on public.profiles';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM pg_policy p
    WHERE p.polrelid = to_regclass('public.profiles')
      AND p.polpermissive
      AND p.polcmd IN ('r', '*')
      AND (
        (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'authenticated') = ANY(p.polroles)
        OR 0 = ANY(p.polroles)
      )
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%auth.uid%'
      AND lower(COALESCE(pg_get_expr(p.polqual, p.polrelid), '')) LIKE '%id%'
  ) INTO owner_policy_exists;
  IF NOT owner_policy_exists THEN
    RAISE EXCEPTION 'Preflight failed: profiles must have a recognizable self-scoped authenticated SELECT policy';
  END IF;

  IF EXISTS (
    SELECT expected.role_name
    FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS expected(role_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = expected.role_name)
  ) THEN
    RAISE EXCEPTION 'Preflight failed: expected Supabase database roles are missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'user_reviews_user_created_idx',
        'user_reviews_status_created_idx',
        'user_reviews_category_rating_idx',
        'user_reviews_set_updated_at'
      )
  ) THEN
    RAISE EXCEPTION 'Preflight failed: a user-review index or trigger name is already in use';
  END IF;
END
$preflight$;

CREATE TABLE public.user_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 5000),
  category text NOT NULL CHECK (category IN (
    'Pengalaman Penggunaan',
    'Fitur dan Fungsionalitas',
    'Tampilan dan Desain',
    'Performa Aplikasi',
    'Kritik dan Saran',
    'Lainnya'
  )),
  is_anonymous boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'published', 'hidden')),
  admin_response text,
  responded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_reviews_response_pair_check CHECK (
    (admin_response IS NULL AND responded_by IS NULL AND responded_at IS NULL)
    OR (admin_response IS NOT NULL AND char_length(btrim(admin_response)) > 0
      AND responded_at IS NOT NULL)
  )
);

CREATE INDEX user_reviews_user_created_idx
  ON public.user_reviews (user_id, created_at DESC);
CREATE INDEX user_reviews_status_created_idx
  ON public.user_reviews (status, created_at DESC);
CREATE INDEX user_reviews_category_rating_idx
  ON public.user_reviews (category, rating);

ALTER TABLE public.user_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_reviews_select_own
  ON public.user_reviews FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY user_reviews_select_staff
  ON public.user_reviews FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
  ));

CREATE POLICY user_reviews_insert_own
  ON public.user_reviews FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND admin_response IS NULL
    AND responded_by IS NULL
    AND responded_at IS NULL
  );

CREATE POLICY user_reviews_update_own_pending
  ON public.user_reviews FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status = 'pending')
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND admin_response IS NULL
    AND responded_by IS NULL
    AND responded_at IS NULL
  );

CREATE POLICY user_reviews_delete_own_pending
  ON public.user_reviews FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND status = 'pending');

CREATE POLICY user_reviews_moderate
  ON public.user_reviews FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
  ));

CREATE FUNCTION public.set_user_reviews_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.set_user_reviews_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER user_reviews_set_updated_at
  BEFORE UPDATE ON public.user_reviews
  FOR EACH ROW EXECUTE FUNCTION public.set_user_reviews_updated_at();

REVOKE ALL ON TABLE public.user_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.user_reviews TO authenticated;
GRANT INSERT (user_id, rating, title, content, category, is_anonymous)
  ON TABLE public.user_reviews TO authenticated;
GRANT UPDATE (rating, title, content, category, is_anonymous, status, admin_response, responded_by, responded_at)
  ON TABLE public.user_reviews TO authenticated;
GRANT ALL ON TABLE public.user_reviews TO service_role;

CREATE VIEW public.published_user_reviews WITH (security_barrier = true) AS
SELECT
  id,
  CASE WHEN is_anonymous THEN 'Pengguna Anonim' ELSE 'Pengguna Lanila' END AS author_label,
  rating,
  title,
  content,
  category,
  admin_response,
  responded_at,
  created_at
FROM public.user_reviews
WHERE status = 'published';

REVOKE ALL ON public.published_user_reviews FROM PUBLIC;
GRANT SELECT ON public.published_user_reviews TO anon, authenticated;

COMMIT;
