-- ─────────────────────────────────────────────────────────────
-- POSI — Proof of Skill Implementation
-- Run this in Supabase SQL editor
-- ─────────────────────────────────────────────────────────────

-- 1. Questionnaires (one per module/stage)
create table if not exists posi_questionnaires (
  id          uuid primary key default gen_random_uuid(),
  module_key  text not null unique references training_modules(key) on delete cascade,
  title       text not null default 'הוכחת יישום',
  description text,
  version     int  not null default 1,
  published   boolean not null default false,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 2. Questions per questionnaire
create table if not exists posi_questions (
  id               uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references posi_questionnaires(id) on delete cascade,
  sort_order       int  not null default 0,
  question_type    text not null check (question_type in ('radio','checkbox','text')),
  question_text    text not null,
  options          jsonb,    -- [{id, text, correct?}] for radio/checkbox
  required         boolean not null default true,
  created_at       timestamptz default now()
);

-- 3. Student submissions (one per student per module per attempt)
create table if not exists posi_submissions (
  id                    uuid primary key default gen_random_uuid(),
  user_id               text not null,
  module_key            text not null references training_modules(key) on delete cascade,
  questionnaire_id      uuid references posi_questionnaires(id),
  questionnaire_version int  not null default 1,
  status                text not null default 'draft'
                          check (status in ('draft','submitted','approved','rejected')),
  answers               jsonb not null default '{}',
  questions_snapshot    jsonb,     -- frozen copy of questions at submit time
  attempt_number        int  not null default 1,
  submitted_at          timestamptz,
  approved_at           timestamptz,
  approved_by           text,
  feedback              text,
  created_at            timestamptz default now(),
  updated_at            timestamptz default now()
);

create index if not exists posi_submissions_user_module on posi_submissions (user_id, module_key);
create index if not exists posi_submissions_status on posi_submissions (status) where status = 'submitted';

-- 4. Module access — which students can open which modules
--    If a student has NO rows here at all → legacy/pre-POSI user, sees everything.
--    If they have at least one row → POSI system is enforced for them.
create table if not exists module_access (
  id             uuid primary key default gen_random_uuid(),
  user_id        text not null,
  module_key     text not null references training_modules(key) on delete cascade,
  granted_at     timestamptz default now(),
  granted_by     text not null default 'system',
  granted_reason text not null default 'manual',   -- 'initial','posi_approval','manual','migration'
  unique (user_id, module_key)
);

create index if not exists module_access_user on module_access (user_id);

-- ── RLS policies ──────────────────────────────────────────────

alter table posi_questionnaires enable row level security;
alter table posi_questions       enable row level security;
alter table posi_submissions     enable row level security;
alter table module_access        enable row level security;

-- Service-role key (server-side) bypasses RLS — these policies cover direct frontend reads.

do $$ begin
  if not exists (select 1 from pg_policies where tablename='posi_questionnaires' and policyname='read published questionnaires') then
    create policy "read published questionnaires" on posi_questionnaires
      for select using (auth.role() = 'authenticated' and published = true);
  end if;
  if not exists (select 1 from pg_policies where tablename='posi_questions' and policyname='read questions of published') then
    create policy "read questions of published" on posi_questions
      for select using (
        auth.role() = 'authenticated' and
        exists (select 1 from posi_questionnaires q where q.id = questionnaire_id and q.published = true)
      );
  end if;
  if not exists (select 1 from pg_policies where tablename='posi_submissions' and policyname='own submissions select') then
    create policy "own submissions select" on posi_submissions
      for select using (auth.uid()::text = user_id);
  end if;
  if not exists (select 1 from pg_policies where tablename='posi_submissions' and policyname='own submissions insert') then
    create policy "own submissions insert" on posi_submissions
      for insert with check (auth.uid()::text = user_id);
  end if;
  if not exists (select 1 from pg_policies where tablename='posi_submissions' and policyname='own submissions update draft') then
    create policy "own submissions update draft" on posi_submissions
      for update using (auth.uid()::text = user_id and status in ('draft','rejected'));
  end if;
  if not exists (select 1 from pg_policies where tablename='module_access' and policyname='own module access select') then
    create policy "own module access select" on module_access
      for select using (auth.uid()::text = user_id);
  end if;
end $$;
