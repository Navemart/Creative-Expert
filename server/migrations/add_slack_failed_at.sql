-- הוספת עמודת slack_failed_at לטבלאות sunday_wins ו-deals
-- מאפשרת מעקב אחרי פוסטים שנכשלו ב-Slack ולא עברו retry
-- הרץ ב-Supabase SQL Editor

ALTER TABLE sunday_wins
  ADD COLUMN IF NOT EXISTS slack_failed_at timestamptz DEFAULT NULL;

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS slack_failed_at timestamptz DEFAULT NULL;

-- אינדקס לשאילתות מהירות של unposted failures
CREATE INDEX IF NOT EXISTS idx_sunday_wins_slack_pending
  ON sunday_wins (slack_posted_at, slack_failed_at)
  WHERE slack_posted_at IS NULL AND slack_failed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deals_slack_pending
  ON deals (slack_posted_at, slack_failed_at)
  WHERE slack_posted_at IS NULL AND slack_failed_at IS NOT NULL;
