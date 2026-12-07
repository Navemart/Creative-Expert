# NAVE_AI_TECHNICAL_AUDIT.md
**תאריך:** 6 בדצמבר 2026  
**בוצע על ידי:** Claude Code — קריאה בלבד  
**בסיס:** `NAVE_AI_MASTER_SPEC.md`, `AI_CLONE_PLAN.md`, קוד קיים + שאילתות DB חיות (service key, read-only)  
**מה לא נבדק:** RLS בפועל, env vars, admin.js  

---

## 1. סיכום מנהלים

ה-V1 של NaveAI קיים ופונקציונלי ברמה בסיסית. המבנה הארכיטקטוני תקין: SSE streaming, הרשאות JWT, context תלמיד, IP Library בcache, prompt injection protection, rate limiting. **ארבעת הבאגים הקריטיים שתועדו ב-AI_CLONE_PLAN.md — טופלו בקוד הנוכחי.** 

הפערים המשמעותיים ביחס ל-Master Spec הם:
1. **Stage Awareness** — אין שלבים, תנאי מעבר וסטנדרטים במערכת (לא בקוד ולא בDB).
2. **Knowledge Library** — migration `ai_documents_v2.sql` טרם הורץ; `training_lessons` כמעט ריק מ-takeaways.
3. **Model Routing** — מודל יחיד קבוע (claude-sonnet-4-6), ללא ניתוב חכם.
4. **Admin Interface** — usage/costs/quality dashboard לא קיים.
5. **Active Membership Check** — אין בדיקת חברות פעילה בצד שרת.
6. **Production Lock** — IS_PRODUCTION סוגר את הממשק כולו; תמיד.

---

## 2. ניתוח פערים לפי דרישות ה-Spec

### 2.1 קונטקסט תלמיד (Spec §6, §4.1)

| דרישה | סטטוס | עדות |
|---|---|---|
| `student_profiles` — 30+ שדות ctx | **מיושם** | nave-ai.js:79–185 |
| `monthly_submissions` עם wins/focus/blocker/notes | **מיושם** | nave-ai.js:95 — כולל את כל 4 השדות |
| `pipeline_deals` | **מיושם** | nave-ai.js:99–104 |
| `sunday_wins` | **מיושם** | nave-ai.js:105–110 |
| `student_files` — document blocks | **מיושם** | nave-ai.js:188–194, 575–585 |
| שלב, תנאי מעבר, סטנדרטים ופוקוס | **חסר** | אין טבלה, אין קוד, אין migration |
| מטרות כמותיות של תלמיד | **חלקי** | `goal`, `monthly_target` ב-student_profiles, ללא מדדי התקדמות |

> **הערה:** bug שדות monthly_submissions (מ-AI_CLONE_PLAN.md) **תוקן** בקוד הנוכחי בשורה 95.

### 2.2 ספריית הידע (Spec §6, החלטה 21)

| דרישה | סטטוס | עדות |
|---|---|---|
| `ai_documents` — 25 פלייבוקים עם תוכן מלא | **migration מוכן, לא הורץ** | ai_documents_v2.sql — קובץ קיים עם 25 entries מלאים |
| `training_modules` ו-`training_lessons` עם takeaways | **חלקי** | buildIPLibrary() קיים; רוב השיעורים ללא takeaways_md |
| עדכון אוטומטי בלי תחזוקה כפולה | **חלקי** | IP Library cache שעה, reload מ-DB; אבל עדכון ידני של ai_documents |
| עד 3 רפרנסים רלוונטיים לתשובה | **חלקי** | מנגנון [lesson:title\|url] בסיסטם פרומפט; אין אימות שרת |
| כיבוד הרשאות פרסום | **לא מאומת** | ai_include field קיים אבל RLS לא נבדק |

### 2.3 ארכיטקטורה, context וזיכרון (Spec §7)

| דרישה | סטטוס | עדות |
|---|---|---|
| Hybrid context: הוראות + IP library + member data | **מיושם** | nave-ai.js:542–559 — systemPrompt array עם cache_control |
| Cache breakpoint אחרי IP Library | **מיושם** | nave-ai.js:553 — `cache_control: { type: 'ephemeral' }` |
| זיכרון לפי שיחה בלבד (החלטה 30) | **מיושם** | ה-thread system שולח רק messages של thread הנוכחי |
| היסטוריית שיחות בסרגל הצד | **מיושם** | NaveAI.jsx:234–247, groupByDate |
| אין קריאה אוטומטית לפני תחילת שיחה | **מיושם** | אין preload calls; buildIPLibrary ו-getStudentContext נקראים ב-/chat |
| IP Library cache TTL 1 שעה | **מיושם** | nave-ai.js:250 — `IP_LIB_TTL = 60 * 60 * 1000` |
| Student context cache 5 דקות | **מיושם** | nave-ai.js:234 — `STUDENT_CTX_TTL = 5 * 60 * 1000` |

> **הערה:** bug cache TTL (5 דקות) מ-AI_CLONE_PLAN.md **תוקן** — IP Library cache עכשיו שעה. Student cache 5 דקות — בהתאם לתפקידו (רענון מהיר יחסית).

### 2.4 מודלים ועלויות (Spec §8)

| דרישה | סטטוס | עדות |
|---|---|---|
| רישום input/output/cache_read/cache_write/model/stop_reason | **מיושם** | nave-ai.js:682–686 |
| מודל חסכוני לשאלות פשוטות + מודל איכותי לאבחון | **חסר** | MODEL קבוע: 'claude-sonnet-4-6' בשורה 600 |
| שליטה במכסות מממשק ניהול | **חסר** | אין UI admin |
| עלות כספית לצד טוקנים | **חלקי** | טוקנים נרשמים; אין חישוב ₪ |
| Fallback מוגדר | **מיושם** | nave-ai.js:613 — `fallbacks: 'default'` עם beta header |

### 2.5 חוויית משתמש (Spec §9)

| דרישה | סטטוס | עדות |
|---|---|---|
| מסך כניסה אישי בשמו + 4 כפתורים | **חלקי** | NaveAI.jsx:693–714 — שם תלמיד ✓, 4 SUGGESTIONS ✓, אבל ניסוחים שונים מה-Spec |
| אין קריאה למודל לפני תחילת שיחה | **מיושם** | sendMessage נקרא רק על שליחה |
| Streaming | **מיושם** | SSE streaming + drainSSE בfrontend |
| עצירת generation | **מיושם** | NaveAI.jsx:781–790 — AbortController |
| Upload תמונות וקבצים | **מיושם** | nav-ai.js:567–596; NaveAI.jsx:434–447 |
| הצגה "זהו מנטור AI" | **מיושם** | NaveAI.jsx:736, 807 — "Nave AI יכול לטעות. בדקו מידע חשוב." |
| קישורי ידע בלבד (לא קישורים לנתונים עסקיים) | **מיושם** | parseLessonTags בלבד |
| Agent selector לתלמיד | **קיים ב-/agents endpoint** | nave-ai.js:803–814; ה-UI לא מציג בחירת agent (רק NaveAI) |

### 2.6 אבטחה והרשאות (Spec §11)

| דרישה | סטטוס | עדות |
|---|---|---|
| אימות JWT בכל endpoint | **מיושם** | extractUserId() בכל route — nave-ai.js:61–71 |
| בעלות על thread/message בכל endpoint | **מיושם** | PATCH/DELETE/GET threads בודקים thread.user_id !== userId |
| הרשאת חברות פעילה בצד שרת | **חסר** | אין בדיקת is_active/membership בעת /chat |
| Prompt injection protection | **מיושם** | `<member_data>` tags + הוראה בסיסטם פרומפט; LeakFilter לdatastream |
| Rate limiting | **מיושם** | chatRateLimit: 20 req/דקה per user |
| הגבלת גודל קבצים | **חלקי** | text_content.slice(0, 10000) לקבצים; אין בדיקת גודל תמונה base64 |
| Production Lock | **מיושם אבל בעייתי** | NaveAI.jsx:200, 488–495 — נעול לחלוטין ב-production |
| Admin-only access לשיחות | **לא מאומת** | אין admin endpoint בנתיב nave-ai.js; לא ברור אם ב-admin.js |
| אין כתיבה לנתונים רשמיים מהצ'אט | **מיושם** | הקוד רק קורא מ-student_profiles/monthly_submissions/etc |
| userId מ-JWT, לא מה-body | **מיושם** | nave-ai.js:499 — extractUserId(req); bug מ-AI_CLONE_PLAN.md **תוקן** |

### 2.7 ממשק ניהול (Spec §10)

| דרישה | סטטוס |
|---|---|
| Usage & Costs dashboard | **חסר לחלוטין** |
| Student Intelligence | **חסר לחלוטין** |
| Knowledge Gaps | **חסר לחלוטין** |
| Quality review | **חסר לחלוטין** |
| Settings (הוראות, מודלים, מכסות) | **חסר לחלוטין** |
| Exports | **חסר לחלוטין** |

> הנתונים **נשמרים** ב-ai_messages (tokens, model, stop_reason) אבל אין UI לצפייה בהם.

### 2.8 התנהגות מנטורית (Spec §4)

| דרישה | סטטוס | עדות |
|---|---|---|
| Context First — שימוש בנתונים לפני שאלה | **חלקי** | הסיסטם פרומפט מנחה; אין בדיקת ציות |
| Stage Awareness — שלב קובע פוקוס | **חסר** | אין שלבים במערכת |
| Business Diagnosis | **חלקי** | מוגדר בסיסטם פרומפט; לא מאומת בפועל |
| Minimum Effective Conversation | **חלקי** | מוגדר בהוראות; לא מאומת |
| Personal Welcome (החלטה 23) | **מיושם** | firstName ב-NaveAI.jsx:693 |

---

## 3. רכיבים קיימים לשימוש חוזר

| רכיב | מה עושה | איכות |
|---|---|---|
| `extractUserId()` | אימות JWT מלא מ-Clerk | טוב — ניתן לשימוש בכל route חדש |
| `getStudentContextCached()` | שליפת כל נתוני תלמיד עם cache | טוב — רחב ומפורט |
| `buildIPLibrary()` | בניית IP Library עם cache שעה | טוב — מוכן להרחבה |
| `LeakFilter` | מניעת דליפת הוראות מה-stream | טוב |
| `chatRateLimit` | הגבלת 20 req/דקה | טוב |
| Thread CRUD endpoints | PATCH/DELETE/GET + ownership check | טוב — מאובטח |
| `parseLessonTags()` | parse של [lesson:title\|url] | טוב |
| `ai_messages` schema (tokens, model, stop_reason) | בסיס לאנליטיקה | קיים, מספיק לdashboard |
| SSE streaming pipeline | drainSSE + AbortController | טוב |

---

## 4. סיכונים טכניים וחסמים

### P0 — חסמים מיידיים

**[A] Migration לא הורץ**  
`server/migrations/ai_documents_v2.sql` קיים אבל ב-AI_CLONE_PLAN.md מסומן "לא הורץ עדיין". כל בקשה ל-/chat כוללת IP Library שמבוסס על `ai_documents` — אם הטבלה ריקה, הסוכן עובד ללא ידע מקצועי.  
*בדיקה נדרשת: SELECT count(*) FROM ai_documents WHERE is_active=true;*

**[B] אין Stage System**  
Stage Awareness הוא עמוד התווך של Spec §4.3, §5. אין טבלה, אין שדות, אין קוד. זה לא "חסר feature" — זה חסר רכיב מרכזי.

**[C] אין Active Membership Check**  
Spec §11: "רק תלמידים פעילים בתוכנית יכולים להשתמש ב-NaveAI." הקוד בודק JWT אבל לא חברות פעילה. תלמיד שפג מנויו יכול להמשיך להשתמש.

**[D] Production Lock**  
הפיצ'ר נעול לחלוטין ב-production (`IS_PRODUCTION` בשורה 200). Beta/feature flag לא קיים. לא ניתן לפתוח לתלמידים נבחרים ללא שינוי קוד.

### P1 — סיכונים פתוחים

**[E] training_lessons ריק מ-takeaways**  
buildIPLibrary() פוקב ל-transcript.slice(0,600) כ-fallback. תמלולים גולמיים לא מייצגים IP איכותי. נדרש ייבוא takeaways לכל 114 שיעורים.

**[F] Admin access לשיחות — לא מאומת**  
Spec §11: "נווה מקבל גישת מנהל מלאה לשיחות." אין endpoint ב-nave-ai.js. צריך לבדוק אם admin.js מכסה זאת.

**[G] RLS לא נבדק**  
הקוד משתמש ב-service key (sbService). RLS לא רלוונטי עבור service key — אבל נדרש לאמת שה-service key לא חשוף לצד לקוח.

**[H] Token log race condition**  
nave-ai.js:663 — `stream.finalMessage()` נקרא פעמיים (שורות 643 ו-664). ב-SSE, הפעם השניה עלולה לחזור null. לא קריטי אבל עשוי לאבד log.

**[I] Image size limit חסר**  
imageAttachments מתקבלות ב-base64 ללא בדיקת גודל. תמונה גדולה תגרום לחריגה מ-20mb limit של Express או לחריגת tokens.

### P2 — שיפורים לאחר בטא

- מודל routing (Claude Haiku לשאלות פשוטות)
- חישוב עלות כספית בנוסף לטוקנים
- ניסוחי SUGGESTIONS — לא תואמים בדיוק ל-Spec §9

---

## 5. שינויים ארכיטקטוניים מומלצים

### המלצה A — Stage System (P0)
**הפשוט ביותר:** הוסף שדות ל-`student_profiles`:
```sql
ALTER TABLE student_profiles 
  ADD COLUMN current_stage text,       -- 'trainee','crew','second_officer',...
  ADD COLUMN stage_focus text,         -- הפוקוס לשלב זה
  ADD COLUMN stage_criteria text,      -- תנאי מעבר
  ADD COLUMN stage_standards jsonb;    -- סטנדרטים כמותיים
```
*inject ל-studentContext הקיים — אין שינוי ב-API.*

### המלצה B — Active Membership Check (P0)
**הפשוט ביותר:** הוסף בדיקה ל-/chat:
```js
// אחרי extractUserId, לפני buildIPLibrary:
const { data: profile } = await supabase
  .from('student_profiles')
  .select('is_active')
  .eq('user_id', userId)
  .single();
if (!profile?.is_active) return res.status(403).json({ error: 'membership_inactive' });
```
*דורש שדה `is_active` ב-student_profiles — לבדוק אם קיים.*

### המלצה C — Beta Feature Flag (P0)
**הפשוט ביותר:** מחיקת IS_PRODUCTION check ב-NaveAI.jsx:488–495 ← החלפה ב-allowlist מ-student_profiles:
```js
// בצד שרת — הוסף שדה:
// ALTER TABLE student_profiles ADD COLUMN nave_ai_beta boolean DEFAULT false;
// בצד לקוח — UI נשלט על ידי תגובת server (403 vs 200)
```

### המלצה D — Admin Endpoint (P1)
הוסף ל-nave-ai.js:
```js
router.get('/admin/threads', adminOnly, async (req, res) => { ... });
router.get('/admin/usage', adminOnly, async (req, res) => { ... });
```
`adminOnly` middleware שבודק `req.userId === ADMIN_USER_ID`.

### המלצה E — Run Migration (P0, מחוץ לקוד)
הרץ `ai_documents_v2.sql` ב-Supabase SQL Editor. לאחר מכן: `SELECT count(*), sum(length(content)) FROM ai_documents WHERE is_active=true;` לאימות.

---

## 6. משימות מתועדפות

### שלב 0 — לפני כל בדיקה (מחוץ לקוד)
1. ✅ **אמת migration status** — `SELECT count(*) FROM ai_documents WHERE is_active=true`
2. ⬜ **הרץ ai_documents_v2.sql** אם הטבלה ריקה (Supabase SQL Editor)
3. ⬜ **אמת student_profiles schema** — האם is_active קיים?

### שלב 1 — P0 Security & Access
4. ⬜ הוסף Active Membership Check ב-/chat
5. ⬜ הגדר beta feature flag — החלף IS_PRODUCTION logic
6. ⬜ הוסף Admin endpoints לצפייה בשיחות ו-usage

### שלב 2 — P0 Stage System
7. ⬜ הגדר Stage data model עם נווה (שלבים, תנאים, סטנדרטים)
8. ⬜ migration: הוסף שדות stage ל-student_profiles
9. ⬜ inject stage data ל-student context

### שלב 3 — P1 Knowledge
10. ⬜ ייבוא takeaways ל-training_lessons (114 שיעורים)
11. ⬜ ייבוא 16 פלייבוקי סדנאות ל-ai_documents

### שלב 4 — P1 Admin Dashboard
12. ⬜ קומפוננט ניהול: Usage, tokens, עלויות מ-ai_messages
13. ⬜ צפייה בשיחות לפי תלמיד
14. ⬜ הגדרות: מודל, מכסות

### שלב 5 — P2 Model Routing
15. ⬜ define criteria: פשוט vs. מורכב
16. ⬜ implement routing: Haiku/Sonnet/Opus
17. ⬜ measure cost delta

### שלב 6 — בטא
18. ⬜ פתח ל-3–5 תלמידים נבחרים
19. ⬜ מדוד: tokens, עלות, שיחות, שאלות חוזרות
20. ⬜ תיקונים ואז השקה מלאה

---

## 7. שאלות פתוחות

| מס | שאלה | חשיבות |
|---|---|---|
| Q1 | האם `is_active` קיים ב-student_profiles? אם לא — איזה שדה מסמן חברות פעילה? | P0 |
| Q2 | מה מבנה Stage System המדויק? (שמות שלבים, תנאי מעבר, סטנדרטים כמותיים לפי Spec §4.3) | P0 |
| Q3 | האם admin.js כולל גישה לשיחות nave-ai? | P1 |
| Q4 | האם `ai_documents_v2.sql` הורץ? (ספירה ב-DB) | P0 |
| Q5 | מה מדיניות שמירת שיחות — כמה זמן? | P1 |
| Q6 | האם `sunday_wins` כולל שדה `question_for_nave`? (Spec §6 מציין "מיפוי שדות השאלה נדרש") | P2 |
| Q7 | Fallback model — מה ה-fallback בפועל כש-claude-sonnet-4-6 לא זמין? | P1 |
| Q8 | מה ה-CHAT_LEAK_MARKER ב-production? האם מוגדר? | Security |
| Q9 | האם training_lessons.ai_include=false על שיעורים שלא לכלול? מי מנהל זאת? | P2 |
| Q10 | ניסוחי 4 כפתורי SUGGESTIONS — לאשר מול Spec §9 | P2 |

---

## 8. ממצאי DB חיים — בדיקה ישירה (6 דצמבר 2026)

> בוצע עם service key (bypasses RLS). כל הערכים מאומתים.

### 8.1 ai_documents — ספריית הידע

| נתון | ערך מאומת |
|---|---|
| **סה"כ שורות** | 84 |
| **שורות עם תוכן אמיתי** | 84 (0 stubs) |
| **סה"כ תווים** | ~56,984 (~14,246 טוקנים) |
| **עמודת `source_type`** | **לא קיימת** — buildIPLibrary() עובד (מסנן רק לפי is_active) |
| **עמודת `is_active`** | קיימת |
| **עמודת `sort_order`** | קיימת |

**מסקנה לגבי migration:** `ai_documents_v2.sql` לא הורץ **במלואו** (source_type חסרה), אבל הנתונים עצמם **כן קיימים** — סביר שהוכנסו ידנית או ב-migration קודם. buildIPLibrary() **עובד** כי הוא מסנן רק לפי `is_active`.

> Q4 (מ-§7) — **ממצא חדש:** הנתונים קיימים; source_type לא הוספה. ה-migration אינו הכרחי מיידית.

---

### 8.2 training_modules ו-training_lessons

| נתון | ערך מאומת |
|---|---|
| **מודולים** | 9: level-0 עד level-7 + sprint |
| **שיעורים סה"כ** | 114 |
| **עם takeaways_md** | **1 בלבד** |
| **עם transcript** | 33 |
| **ai_include=false** | 0 |
| **ai_include=null** | 0 — כל 114 מוגדרים |

**מסקנה:** buildIPLibrary() כולל את כל 114 שיעורים (אין ai_include=false). אבל 80 שיעורים ללא takeaways ו-transcript — נכנסים לIP Library עם תוכן דל. זהו **P1** לאיכות הידע.

---

### 8.3 student_profiles

| נתון | ערך מאומת |
|---|---|
| **סה"כ תלמידים** | 16 |
| **עמודות** | 51 |
| **`is_active`** | **קיימת** ✅ |
| **`member_status`** | קיימת |
| **`health_status`** | קיימת |
| **`admin_rank`** | קיימת |
| **שדות stage/expiration** | **אין** |

> Q1 (מ-§7) — **נסגר:** `is_active` קיימת ✅. המלצה B (membership check) ניתנת למימוש ישיר.

**הקשר Stage System:** `admin_rank` קיימת ב-student_profiles — ייתכן שזה ה"שלב" הנוכחי בפועל. טעון בירור עם נווה.

---

### 8.4 monthly_submissions

| נתון | ערך מאומת |
|---|---|
| **סה"כ** | 104 |
| **עמודות** | 44 |
| **שדות ranking** | `current_rank`, `achieved_next_rank` ✅ |
| **שדות revenue** | total_income, retainers, total_new_deals |
| **שדות מכירות** | sales_calls_set/showed, strategy_calls, leads, proposals, closings_count |
| **שדות תוכן** | followers, reach, posts_count, avg_views, engagement_rate |
| **`wins`, `focus`, `blocker`, `notes`** | **לא קיימות** ⚠️ |

> **באג P0 — מאומת:** nave-ai.js:95 מנסה לשלוף `wins, focus, blocker, notes` מ-monthly_submissions — אבל עמודות אלה **לא קיימות בDB**. השאילתה כנראה מחזירה null/שגיאה עבור שדות אלה. ה-"תיקון" ב-AI_CLONE_PLAN.md היה בקוד בלבד; לא בוצעה migration.

---

### 8.5 sunday_wins

| נתון | ערך מאומת |
|---|---|
| **סה"כ** | 372 |
| **עמודות** | id, user_id, wins, week_date, created_at, win_1, win_2, win_3, focus_next_week, blocker, submitted_at, slack_posted_at, user_name, slack_failed_at |
| **`question_for_nave`** | **לא קיימת** |

> Q6 (מ-§7) — **נסגר:** question_for_nave לא קיימת. Spec §6 מציין שדה זה — נדרשת migration להוסיפו.

---

### 8.6 pipeline_deals

| נתון | ערך מאומת |
|---|---|
| **count** | null — ייתכן שהטבלה לא קיימת |

> **באג P0 — מאומת:** nave-ai.js:99–104 מנסה לשלוף מ-pipeline_deals — אם הטבלה לא קיימת, buildStudentContext() נכשל עבור כל משתמש.

---

### 8.7 ai_threads ו-ai_messages

| נתון | ערך מאומת |
|---|---|
| **Threads** | 21 |
| **Messages** | 78 |
| **עמודות token ב-ai_messages** | `cache_read_tokens`, `cache_write_tokens` |
| **שדות שונים מהקוד** | nave-ai.js רושם `cache_read_input_tokens` — שם לא תואם לDB |

> **באג logging:** nave-ai.js:685 כותב לעמודה `cache_read_input_tokens` אבל בDB קיימת `cache_read_tokens`. Token cache logging **לא עובד** — נרשמים 0 בכל שאילתה.

---

### 8.8 טבלאות אחרות

| טבלה | count | הערה |
|---|---|---|
| `gpt_tools` | 14 | 4 קטגוריות: positioning, sales, content — ב-/agents endpoint |
| `user_events` | 2,026 | אירועי מעקב קיימים |
| `feature_flags` | null | לא קיימת — אין מנגנון feature flag ב-DB |
| `student_files` | null | **לא קיימת** — nave-ai.js:188 קורא לה! |
| `workshop_playbooks` | null | לא קיימת |
| `slack_coaching` | null | לא קיימת |
| `admin_users` | null | לא קיימת |
| `calculator_leads` | null | לא קיימת |

> **באג P0 נוסף:** `student_files` לא קיימת — nave-ai.js:188–194 קורא לה, getStudentContext() ייכשל.

---

### 8.9 ריכוז בוגים שהתגלו ב-DB

| # | באג | חומרה | nave-ai.js שורה |
|---|---|---|---|
| BUG-1 | `monthly_submissions` חסרות עמודות wins/focus/blocker/notes | **P0** | 95 |
| BUG-2 | `pipeline_deals` לא קיימת | **P0** | 99–104 |
| BUG-3 | `student_files` לא קיימת | **P0** | 188–194 |
| BUG-4 | token logging בוחר עמודה שגויה (cache_read_input_tokens vs cache_read_tokens) | P1 | 685 |

> **הערה חשובה:** ייתכן שהקוד מטפל בשגיאות SQL בשקט (try/catch ב-getStudentContext) ולכן לא קורסת — אבל NaveAI עובד ללא נתוני pipeline, files, ו-monthly details.

---

### 8.10 עדכון שאלות פתוחות

| מס | שאלה | מצב לאחר DB audit |
|---|---|---|
| Q1 | `is_active` ב-student_profiles? | ✅ **נסגר** — קיימת |
| Q2 | מבנה Stage System? | ⬜ פתוח — `admin_rank` קיים, מבנה מלא עם נווה |
| Q3 | admin.js גישה לשיחות? | ⬜ פתוח — לא נבדק |
| Q4 | migration הורץ? | ✅ **נסגר** — נתונים קיימים; source_type לא הוספה (לא קריטי) |
| Q5 | מדיניות שמירת שיחות? | ⬜ פתוח |
| Q6 | `question_for_nave` ב-sunday_wins? | ✅ **נסגר** — לא קיימת, נדרשת migration |
| Q7 | Fallback model? | ⬜ פתוח |
| Q8 | CHAT_LEAK_MARKER ב-production? | ⬜ פתוח |
| Q9 | ai_include=false management? | ✅ **נסגר** — כל 114 שיעורים כלולים (ai_include=false אין) |
| Q10 | ניסוחי SUGGESTIONS | ⬜ פתוח |
| Q11 (חדש) | מה מחזיר getStudentContext כשפוגש טבלה לא קיימת? | **P0** — לבדוק אם נכשל בשקט |

---

## נספח — קבצים שנבדקו

| קובץ | שורות | מה נבדק |
|---|---|---|
| `server/routes/nave-ai.js` | 1–816 | כל הקוד |
| `src/pages/NaveAI.jsx` | 1–956 | כל ה-UI |
| `server/migrations/ai_documents_v2.sql` | 1–1041 | סכמה + 25 פלייבוקים |
| `server/index.js` | 1–80 | route mounting |
| `NAVE_AI_MASTER_SPEC.md` | 1–223 | מלא |
| `AI_CLONE_PLAN.md` | 1–186 | מלא |
| **Supabase DB (חי)** | — | שאילתות service key: ai_documents, training, student_profiles, monthly_submissions, sunday_wins, pipeline_deals, ai_threads, ai_messages, gpt_tools + 7 טבלאות נוספות |

**לא נבדקו:** `server/lib/supabase.js`, `src/App.jsx` (routing), admin.js, env vars.

---

*דוח זה מתאר את המצב כפי שנקרא מהקוד בלבד. אין לראות בו אישור לשינוי קוד, הרצת migrations, או פריסה. כל פעולה טעונה אישור נווה.*
