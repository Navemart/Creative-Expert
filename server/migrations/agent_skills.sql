-- agent_skills: ספריית סקילים לתלמידי Creative Expert
create table if not exists agent_skills (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  description    text,
  full_content   text,
  author         text not null default 'Nave Martziano',
  tags           text[] default '{}',
  file_url       text,
  featured       boolean default false,
  published      boolean default true,
  download_count integer default 0,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

-- רק סקיל אחד featured בכל פעם (enforced בapplication layer)
-- RLS: משתמשים מחוברים קוראים published, service role כותב
alter table agent_skills enable row level security;

create policy "anyone_read" on agent_skills
  for select using (auth.role() = 'authenticated' and published = true);
