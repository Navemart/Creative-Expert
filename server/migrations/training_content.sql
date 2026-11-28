-- training_modules: one row per level/module
create table if not exists training_modules (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,   -- matches LEVELS key in ContentLibrary
  title       text not null,
  sort_order  int  not null default 0,
  created_at  timestamptz default now()
);

-- training_lessons: one row per lesson
create table if not exists training_lessons (
  id           uuid primary key default gen_random_uuid(),
  module_key   text not null references training_modules(key) on delete cascade,
  title        text not null,
  sort_order   int  not null default 0,
  skool_url    text,                  -- original Skool URL (kept as fallback)
  loom_url     text,                  -- Loom embed URL (filled in by admin)
  content_md   text,                  -- rich text / markdown body
  created_at   timestamptz default now()
);

-- lesson_resources: downloadable files per lesson
create table if not exists lesson_resources (
  id         uuid primary key default gen_random_uuid(),
  lesson_id  uuid not null references training_lessons(id) on delete cascade,
  label      text not null,
  file_url   text not null,
  kind       text not null default 'file',  -- 'pdf' | 'file' | 'link'
  created_at timestamptz default now()
);

-- RLS: authenticated users can read; only service role can write (via import script)
alter table training_modules  enable row level security;
alter table training_lessons  enable row level security;
alter table lesson_resources  enable row level security;

create policy "read training_modules"  on training_modules  for select using (auth.role() = 'authenticated');
create policy "read training_lessons"  on training_lessons  for select using (auth.role() = 'authenticated');
create policy "read lesson_resources"  on lesson_resources  for select using (auth.role() = 'authenticated');
