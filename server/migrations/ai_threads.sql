-- AI chat threads & messages persistence
-- Run once in Supabase SQL editor

CREATE TABLE IF NOT EXISTS ai_threads (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text NOT NULL,
  title       text NOT NULL DEFAULT 'שיחה חדשה',
  created_at  timestamptz DEFAULT now(),
  updated_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_threads_user_id_idx ON ai_threads (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  uuid NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text NOT NULL DEFAULT '',
  images     jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_messages_thread_id_idx ON ai_messages (thread_id, created_at ASC);

-- Auto-update updated_at on ai_threads when messages are inserted
CREATE OR REPLACE FUNCTION touch_thread_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ai_threads SET updated_at = now() WHERE id = NEW.thread_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_messages_touch_thread ON ai_messages;
CREATE TRIGGER ai_messages_touch_thread
  AFTER INSERT ON ai_messages
  FOR EACH ROW EXECUTE FUNCTION touch_thread_updated_at();

-- RLS
ALTER TABLE ai_threads  ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_messages ENABLE ROW LEVEL SECURITY;

-- Service key (server-side) bypasses RLS — these policies cover client-side reads if needed
CREATE POLICY "threads own" ON ai_threads  FOR ALL USING (auth.uid()::text = user_id);
CREATE POLICY "messages via thread" ON ai_messages FOR ALL
  USING (EXISTS (SELECT 1 FROM ai_threads WHERE id = thread_id AND user_id = auth.uid()::text));
