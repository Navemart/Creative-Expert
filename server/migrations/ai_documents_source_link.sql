-- NaveAI source links (2026-12-14, approved by Nave).
-- Each knowledge-library document gets an optional link and a type, entered by the admin
-- (/admin/nave-ai → "מקורות וקישורים", server route PUT /api/admin/nave-ai/sources/:id).
-- A document with a link becomes a source button in the mentor's answers; without one it stays plain text.
--   source_url  — https://… or an in-app path (/…); NULL = no link. Same rule as isSafeSourceUrl() in server/lib/lessonRefs.js.
--   source_kind — 'playbook' | 'workshop'.
-- ai_documents is read and written only by the server (service role): every privilege of anon / authenticated
-- is revoked here (no frontend code reads it). Existing rows and data are unchanged.
--
-- Rollback:
--   BEGIN;
--   ALTER TABLE public.ai_documents DROP CONSTRAINT IF EXISTS ai_documents_source_url_check,
--     DROP CONSTRAINT IF EXISTS ai_documents_source_kind_check;
--   ALTER TABLE public.ai_documents DROP COLUMN IF EXISTS source_url, DROP COLUMN IF EXISTS source_kind;
--   COMMIT;
--   (the server keeps working without the columns: no document links)

BEGIN;

ALTER TABLE public.ai_documents
  ADD COLUMN IF NOT EXISTS source_url  text,
  ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT 'playbook';

ALTER TABLE public.ai_documents
  DROP CONSTRAINT IF EXISTS ai_documents_source_url_check,
  ADD  CONSTRAINT ai_documents_source_url_check
       CHECK (source_url IS NULL OR source_url ~ '^(https://[^]|[:space:]]+|/[^]/|[:space:]][^]|[:space:]]*|/)$'),
  DROP CONSTRAINT IF EXISTS ai_documents_source_kind_check,
  ADD  CONSTRAINT ai_documents_source_kind_check
       CHECK (source_kind IN ('playbook', 'workshop'));

ALTER TABLE public.ai_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_documents FROM anon, authenticated, PUBLIC;

DO $$
DECLARE r text; p text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.ai_documents', p) THEN
        RAISE EXCEPTION 'ai_documents: % still has %', r, p;
      END IF;
    END LOOP;
    IF has_column_privilege(r, 'public.ai_documents', 'source_url', 'UPDATE') THEN
      RAISE EXCEPTION 'ai_documents.source_url: % can update', r;
    END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['SELECT', 'UPDATE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.ai_documents', p) THEN
      RAISE EXCEPTION 'ai_documents: service_role lacks %', p;
    END IF;
  END LOOP;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ai_documents'::regclass) THEN
    RAISE EXCEPTION 'ai_documents: RLS is off';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ai_documents WHERE source_url IS NOT NULL) THEN
    RAISE NOTICE 'ai_documents: some rows already have a link';
  END IF;
END $$;

COMMIT;
