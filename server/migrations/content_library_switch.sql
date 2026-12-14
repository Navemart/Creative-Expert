-- Content library switch (2026-12-14, approved by Nave). Independent of the NaveAI switch.
--   app_settings.content_library_open: 'true' = students may enter the library; anything else = closed.
--   Starts closed ('false'). The admin (public.is_admin()) always reads everything, whatever the switch.
--   When open, a student reads only the lessons of modules their own module_access allows
--   (no module_access rows = full access, the existing rule in server/routes/posi.js). Opening or closing
--   never changes module_access, completions or any other student data.
-- Replaces the "signed-in read" policies (USING true) on the library tables. Writes stay admin-only
-- (existing "admin insert/update/delete" policies, unchanged). The server and knowledge extraction use the
-- service role, so they are not affected.
--
-- Rollback (restores the previous open read):
--   BEGIN;
--   DROP POLICY IF EXISTS "library read" ON public.training_modules;
--   DROP POLICY IF EXISTS "library read" ON public.content_library;
--   DROP POLICY IF EXISTS "library read" ON public.training_lessons;
--   DROP POLICY IF EXISTS "library read" ON public.lesson_resources;
--   CREATE POLICY "signed-in read" ON public.training_modules FOR SELECT TO authenticated USING (true);
--   CREATE POLICY "signed-in read" ON public.content_library  FOR SELECT TO authenticated USING (true);
--   CREATE POLICY "signed-in read" ON public.training_lessons FOR SELECT TO authenticated USING (true);
--   CREATE POLICY "signed-in read" ON public.lesson_resources FOR SELECT TO authenticated USING (true);
--   DROP FUNCTION IF EXISTS public.can_open_module(text);
--   DROP FUNCTION IF EXISTS public.content_library_open();
--   COMMIT;

BEGIN;

INSERT INTO public.app_settings (key, value) VALUES ('content_library_open', 'false')
ON CONFLICT (key) DO NOTHING;

-- app_settings stays server-only; these two functions expose just the rule, not the table.
CREATE OR REPLACE FUNCTION public.content_library_open() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT value = 'true' FROM public.app_settings WHERE key = 'content_library_open'), false)
$$;

CREATE OR REPLACE FUNCTION public.can_open_module(p_module text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.is_admin() OR (
    public.content_library_open()
    AND coalesce(auth.jwt()->>'sub', '') <> ''
    AND (
      NOT EXISTS (SELECT 1 FROM public.module_access a WHERE a.user_id = auth.jwt()->>'sub')
      OR EXISTS (SELECT 1 FROM public.module_access a WHERE a.user_id = auth.jwt()->>'sub' AND a.module_key = p_module)
    )
  )
$$;

REVOKE ALL ON FUNCTION public.content_library_open() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_open_module(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.content_library_open() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_open_module(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "signed-in read" ON public.training_modules;
DROP POLICY IF EXISTS "signed-in read" ON public.content_library;
DROP POLICY IF EXISTS "signed-in read" ON public.training_lessons;
DROP POLICY IF EXISTS "signed-in read" ON public.lesson_resources;
DROP POLICY IF EXISTS "library read" ON public.training_modules;
DROP POLICY IF EXISTS "library read" ON public.content_library;
DROP POLICY IF EXISTS "library read" ON public.training_lessons;
DROP POLICY IF EXISTS "library read" ON public.lesson_resources;

CREATE POLICY "library read" ON public.training_modules FOR SELECT TO authenticated
  USING (public.is_admin() OR public.content_library_open());
CREATE POLICY "library read" ON public.content_library FOR SELECT TO authenticated
  USING (public.is_admin() OR public.content_library_open());
CREATE POLICY "library read" ON public.training_lessons FOR SELECT TO authenticated
  USING (public.can_open_module(module_key));
CREATE POLICY "library read" ON public.lesson_resources FOR SELECT TO authenticated
  USING (public.can_open_module((SELECT l.module_key FROM public.training_lessons l WHERE l.id = lesson_id)));

ALTER TABLE public.training_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_library  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_resources ENABLE ROW LEVEL SECURITY;

-- Checks before COMMIT: the only read policy on each library table is "library read", no policy is open to
-- anon or PUBLIC, RLS is on, anon cannot call the functions, the switch row exists.
DO $$
DECLARE t text; n int;
BEGIN
  FOREACH t IN ARRAY ARRAY['training_modules', 'content_library', 'training_lessons', 'lesson_resources'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN
      RAISE EXCEPTION '%: RLS is off', t;
    END IF;
    SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = t
      AND cmd IN ('SELECT', 'ALL') AND policyname <> 'library read';
    IF n > 0 THEN RAISE EXCEPTION '%: % other read policies would bypass the switch', t, n; END IF;
    SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = t
      AND (roles && ARRAY['anon', 'public']::name[]);
    IF n > 0 THEN RAISE EXCEPTION '%: a policy is open to anon/public', t; END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.content_library_open()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.can_open_module(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute the library functions';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE key = 'content_library_open') THEN
    RAISE EXCEPTION 'switch row missing';
  END IF;
END $$;

COMMIT;
