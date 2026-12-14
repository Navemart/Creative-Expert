-- One-time data fill (2026-12-14, approved by Nave): the public Notion page of each playbook in the
-- knowledge library, taken from sources already in the system, so they need not be typed by hand:
--   server/migrations/skool-resources.json (the playbook links of the Skool lessons), and the playbook
--   attachments of the workshop recordings (zoom_meta.attachments). 27 documents, each link checked
--   public (HTTP 200) on 2026-12-14. Matched by document id AND exact title; only an empty link is filled,
--   so nothing typed in the admin screen is overwritten. Other documents stay without a link (plain text)
--   until a link is added in /admin/nave-ai → מקורות וקישורים.
-- Requires ai_documents_source_link.sql. Rollback: UPDATE public.ai_documents SET source_url = NULL
--   WHERE (id, source_url) IN (SELECT id, url FROM <the list below>);

BEGIN;

CREATE TEMP TABLE _notion_links (id uuid, title text, url text) ON COMMIT DROP;
INSERT INTO _notion_links VALUES
  ('b58334b8-1af3-45bb-8ac9-08d045dc4781'::uuid, 'איך לאסוף הוכחות', 'https://frill-fireplant-052.notion.site/358fcb47a44180ea833df929e7ce00cf'),
  ('93f8f2e1-575d-4c2c-9dce-e4eb14ac6480'::uuid, 'איך לאסוף הוכחות (Case Studies וטסטמוניאלים)', 'https://frill-fireplant-052.notion.site/358fcb47a44180ea833df929e7ce00cf'),
  ('4dd64617-ca00-4fd4-b55a-88041457f102'::uuid, 'ארגז הכלים לגרסא 2.0', 'https://frill-fireplant-052.notion.site/2-0-2e4fcb47a44180c4a106eddd34d4d524'),
  ('befe4c7d-9a04-468f-9cd5-3447e6a41d1f'::uuid, 'בניית מפת דרכים', 'https://frill-fireplant-052.notion.site/3a0fcb47a44180bf995de6a865294953'),
  ('9d60728c-5255-4f6e-925e-a54fe3d33ecd'::uuid, 'הגדרת מטרות', 'https://frill-fireplant-052.notion.site/2e9fcb47a4418009a6f5e999ce1278aa'),
  ('990a7d88-8d56-4571-8b9f-dd28cb8d0bea'::uuid, 'הזהות החדשה שלכם', 'https://frill-fireplant-052.notion.site/2e7fcb47a44180a0a392d851cf9120a0'),
  ('d1ac17ff-fc85-4cb6-aa18-57c057e0c7ab'::uuid, 'החזון העתידי שלכם', 'https://frill-fireplant-052.notion.site/2e6fcb47a4418001837ce6abca6b5445'),
  ('3ed524d1-3bf3-4fc0-b60a-5f34b06bc1d1'::uuid, 'המודל הויזואלי™', 'https://frill-fireplant-052.notion.site/323fcb47a44180baa2cddb7c50b9f9c2'),
  ('222b57d9-9c2d-4a24-996b-710c5037d951'::uuid, 'הנישה האולטימטיבית', 'https://frill-fireplant-052.notion.site/31ffcb47a44180b8a2fcff6fee862cf6'),
  ('69f1cb08-7363-4742-96bf-ed84d2448860'::uuid, 'הפורמולה לתוכן קצר', 'https://www.notion.so/34afcb47a44180149442c940052c3bfd'),
  ('9e7c6924-1402-439a-8be1-8c05ce42c072'::uuid, 'הצעה מבוססת תוצאה™', 'https://frill-fireplant-052.notion.site/31bfcb47a441802e8803fd378f444bf9'),
  ('bf48d73e-320c-49ba-aa69-16f380dec5bb'::uuid, 'חיוביות קיצונית™', 'https://frill-fireplant-052.notion.site/2e8fcb47a44180249801efe2d7047785'),
  ('ed4f81a9-6beb-45a1-a862-e3084350bf69'::uuid, 'לדבר בשפה שלהם', 'https://frill-fireplant-052.notion.site/31ffcb47a44180aea980c48e026bf05e'),
  ('019c1bf6-fed0-4fe7-aeff-93d9ec2262ab'::uuid, 'מבנה היהלום', 'https://frill-fireplant-052.notion.site/37afcb47a44180709c3def6e9eed1bb0'),
  ('c2b0fddd-96a0-43c0-90e6-19e61b3916f6'::uuid, 'מהודעות לסגירה - אסטרטגיה', 'https://frill-fireplant-052.notion.site/32efcb47a44180adb04adc2915642e5b'),
  ('89bd9489-4b42-4acd-a043-363678e5ce84'::uuid, 'מהודעות לסגירה - טקטיקה', 'https://frill-fireplant-052.notion.site/359fcb47a44180a88812e06faffcfdcf'),
  ('65663961-0648-45ed-b79d-6228531513a7'::uuid, 'מהודעות לסגירה — אסטרטגיה', 'https://frill-fireplant-052.notion.site/32efcb47a44180adb04adc2915642e5b'),
  ('6363abf2-c5da-4297-a565-c1b1a3ac9d89'::uuid, 'מהודעות לסגירה — טקטיקה וסקריפט', 'https://frill-fireplant-052.notion.site/359fcb47a44180a88812e06faffcfdcf'),
  ('42369b0c-a0c2-438a-bd5f-1d0d82035ad2'::uuid, 'מודל האישיות המושכת', 'https://frill-fireplant-052.notion.site/3fafcb47a441813fb7c4e3c2d6d905bf'),
  ('ab023365-faaa-45d9-9f2e-26f6bea4d374'::uuid, 'מחזורי משימה רבעוניים', 'https://frill-fireplant-052.notion.site/0-2dcfcb47a4418050b50cf2b4c2ef32af'),
  ('a1f0ea33-abfc-45d4-a8b7-e6e187ba3da8'::uuid, 'מסמך סיכום ההצעה', 'https://frill-fireplant-052.notion.site/3a6fcb47a44180b48838c11430cd3af9'),
  ('9def3739-829a-48da-a296-846bfc9c2a0f'::uuid, 'נינג׳ה גריל', 'https://frill-fireplant-052.notion.site/3a7fcb47a441806eb10fe9a795eba039'),
  ('836d8f19-e67d-41e7-8bcd-7d62ee2f5dd4'::uuid, 'נינג׳ה גריל — VSL ונכסי המרה', 'https://frill-fireplant-052.notion.site/3a7fcb47a441806eb10fe9a795eba039'),
  ('bb92da7f-67b0-4e5c-b7d2-820ad29dcc65'::uuid, 'עיצוב השבוע המושלם™', 'https://frill-fireplant-052.notion.site/2e9fcb47a441809d940ee92a5982e070'),
  ('15617e3c-921a-4756-bed4-32b29b2bb7f0'::uuid, 'קילוף התנגדויות', 'https://frill-fireplant-052.notion.site/3bafcb47a441804cbf33e58cef109c26'),
  ('0b3e1e7b-5bd8-4a55-a19f-ae64d5f626bb'::uuid, 'קילוף התנגדויות — מניעה וטיפול', 'https://frill-fireplant-052.notion.site/3bafcb47a441804cbf33e58cef109c26'),
  ('b77f5e36-58d6-4ea9-b69d-c348b50cc9d9'::uuid, 'תמחור ההצעה וגביית תשלום', 'https://frill-fireplant-052.notion.site/365fcb47a441802a9037dc70bd58c0a0');

UPDATE public.ai_documents d SET source_url = n.url, source_kind = 'playbook'
FROM _notion_links n
WHERE d.id = n.id AND d.title = n.title AND d.source_url IS NULL;

DO $$
DECLARE linked int; missing int;
BEGIN
  SELECT count(*) INTO linked FROM public.ai_documents d JOIN _notion_links n ON n.id = d.id WHERE d.source_url = n.url;
  SELECT count(*) INTO missing FROM _notion_links n WHERE NOT EXISTS (SELECT 1 FROM public.ai_documents d WHERE d.id = n.id AND d.title = n.title);
  RAISE NOTICE 'notion links: % of 27 set (% documents not found by id+title, left unchanged)', linked, missing;
END $$;

COMMIT;
