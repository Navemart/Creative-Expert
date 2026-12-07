-- מחשבון הרווח האמיתי — טבלת לידים ציבוריים
create table if not exists calculator_leads (
  id                 bigint generated always as identity primary key,
  name               text        not null,
  email              text        not null unique,
  consent_marketing  boolean     not null default false,
  source             text        not null default 'Real Profit Calculator',
  utm                jsonb,
  calc_completed     boolean     not null default false,
  meeting_clicked    boolean     not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- RLS: שרת בלבד (service key) — אין גישה ציבורית
alter table calculator_leads enable row level security;
-- אין policy ציבורית — רק service-role יכול לכתוב ולקרוא

-- אינדקס על מייל לחיפוש מהיר
create index if not exists calculator_leads_email_idx on calculator_leads(email);
