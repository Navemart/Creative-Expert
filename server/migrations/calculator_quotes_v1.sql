-- =============================================================================
-- calculator_quotes_v1.sql: saved quotes of the pricing calculator, on the signed-in user.
-- =============================================================================
-- Run in DEV first. PRODUCTION only after Nave's separate explicit approval.
--
-- * New table only: no existing table, row or policy is touched.
-- * anon gets nothing. authenticated reaches only its own rows (user_id = the token's sub).
-- * legacy_id: the id a quote had in the previous calculator (browser storage), so moving
--   old quotes twice never creates duplicates.
--
-- ROLLBACK: deploy the previous page. Leave the table in place, it holds users' quotes.
-- =============================================================================

BEGIN;

CREATE TABLE public.calculator_quotes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text        NOT NULL,
  legacy_id  text,
  name       text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  price      numeric,
  data       jsonb       NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 100000),
  saved_at   timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, legacy_id)
);

CREATE INDEX calculator_quotes_user_saved_idx ON public.calculator_quotes (user_id, saved_at DESC);

ALTER TABLE public.calculator_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.calculator_quotes FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calculator_quotes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calculator_quotes TO service_role;

CREATE POLICY "own rows" ON public.calculator_quotes FOR ALL TO authenticated
  USING (user_id = (auth.jwt() ->> 'sub'))
  WITH CHECK (user_id = (auth.jwt() ->> 'sub'));

-- Effective privileges, one per call; any surprise stops the migration.
DO $$
DECLARE p text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.calculator_quotes'::regclass) THEN
    RAISE EXCEPTION 'RLS is off on calculator_quotes, aborting';
  END IF;
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF has_table_privilege('anon', 'public.calculator_quotes', p) THEN
      RAISE EXCEPTION 'anon holds % on calculator_quotes, aborting', p;
    END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.calculator_quotes', p)
       OR NOT has_table_privilege('service_role', 'public.calculator_quotes', p) THEN
      RAISE EXCEPTION 'missing % on calculator_quotes, aborting', p;
    END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF has_table_privilege('authenticated', 'public.calculator_quotes', p) THEN
      RAISE EXCEPTION 'authenticated holds % on calculator_quotes, aborting', p;
    END IF;
  END LOOP;
END $$;

COMMIT;
