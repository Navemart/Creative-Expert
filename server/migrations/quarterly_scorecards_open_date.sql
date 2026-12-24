-- Quarterly scorecards: a quarter can be filled in only from the 20th of its last month
-- (20 Mar / 20 Jun / 20 Sep / 20 Dec), Israel time.
--
-- The page writes to this table straight from the browser, so the server-side check lives here.
-- Same rule as src/lib/quarters.js; server/services/test_quarters.mjs compares the two.
--
-- Existing rows are not read, changed or deleted, and editing a saved scorecard is never blocked:
-- the check runs only when a row is added or moved to another quarter.
-- Run on creative-expert-dev first. Safe to run again.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS quarterly_scorecards_open_date ON public.quarterly_scorecards;
--   DROP FUNCTION IF EXISTS public.enforce_quarter_open();
--   DROP FUNCTION IF EXISTS public.quarter_is_open(text, timestamptz);

BEGIN;

CREATE OR REPLACE FUNCTION public.quarter_is_open(p_quarter text, p_at timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_quarter ~ '^[0-9]{4}-Q[1-4]$' AND left(p_quarter, 4) <> '0000' THEN
      (p_at AT TIME ZONE 'Asia/Jerusalem')::date
        >= make_date(left(p_quarter, 4)::int, right(p_quarter, 1)::int * 3, 20)
    ELSE false
  END
$$;

CREATE OR REPLACE FUNCTION public.enforce_quarter_open()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.quarter IS NOT DISTINCT FROM OLD.quarter THEN
    RETURN NEW;
  END IF;
  IF NOT coalesce(public.quarter_is_open(NEW.quarter), false) THEN
    RAISE EXCEPTION 'הרבעון הזה עדיין לא נפתח למילוי' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.quarter_is_open(text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_quarter_open() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_is_open(text, timestamptz) TO authenticated, service_role;

DROP TRIGGER IF EXISTS quarterly_scorecards_open_date ON public.quarterly_scorecards;
CREATE TRIGGER quarterly_scorecards_open_date
  BEFORE INSERT OR UPDATE OF quarter ON public.quarterly_scorecards
  FOR EACH ROW EXECUTE FUNCTION public.enforce_quarter_open();

-- Verify inside the transaction: any unexpected result aborts the migration.
DO $$
BEGIN
  IF public.quarter_is_open('2026-Q4', '2026-12-19 23:59:59 Asia/Jerusalem')
     OR NOT public.quarter_is_open('2026-Q4', '2026-12-20 00:00:00 Asia/Jerusalem')
     OR public.quarter_is_open('2027-Q1', '2027-01-01 00:00:00 Asia/Jerusalem') THEN
    RAISE EXCEPTION 'verify: quarter_is_open returned an unexpected result';
  END IF;
  IF has_function_privilege('anon', 'public.quarter_is_open(text, timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'verify: anon can execute quarter_is_open';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.quarter_is_open(text, timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'verify: authenticated cannot execute quarter_is_open';
  END IF;
END $$;

COMMIT;
