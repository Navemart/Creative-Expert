# NaveAI — סיכום מלא של המערכת

> קובץ זה מתאר את כל מה שבנינו ב-NaveAI: ארכיטקטורה, לוגיקה, מצב נוכחי, בעיות ידועות, ורעיונות להמשך.
> מיועד לשיחה עם ChatGPT לצורך תכנון, שיפור, ורעיונות חדשים.

---

## מה זה NaveAI?

NaveAI הוא **עוזר AI אישי לתלמידי Creative Expert** — תוכנית שמכשירה מעצבים גרפיים ו-UX לבנות עסק עצמאי.

הרעיון: AI שמדבר *בקולו של נווה מרציאנו* (המייסד), מכיר כל תלמיד לפי הפרופיל שלו, ועוזר לו לחשוב, לקבל החלטות, ולהתקדם בעסק.

זה **לא** chatbot כללי. זה כמו לקבל הדרכה אישית מנווה — 24/7.

---

## Stack טכנולוגי

| שכבה | טכנולוגיה |
|------|-----------|
| פרונטאנד | React + Vite (port 5177 locally) |
| בקאנד | Express.js (port 3001 locally) |
| בסיס נתונים | Supabase (PostgreSQL) |
| AI Model | claude-sonnet-4-6 (Anthropic) |
| אימות | Clerk JWT |
| Hosting | Vercel (פרונטאנד) + Vercel Serverless (API) |

---

## ארכיטקטורה כללית

```
תלמיד → React UI (NaveAI.jsx)
         ↓
         POST /api/nave-ai/chat
         ↓
         Express (nave-ai.js)
         ├── verifyClerkToken → userId
         ├── getStudentContextCached(userId) ← Supabase
         ├── buildIPLibrary() ← Supabase (cached 1hr)
         └── anthropic.messages.stream(...)
                ↓ SSE stream
         React ← מציג את התשובה chunk by chunk
```

---

## System Prompt — NaveAI

### הזהות
נווה מדבר בגוף ראשון. לא "עוזר AI" — הוא **נווה**.

### הטון
- ישיר, חם, לא מלטף
- לא מסכים מהר — מאתגר בעדינות
- שאלה אחת בכל פעם
- לא מתחיל ב-"בהחלט!" / "שאלה מצוינת!"
- מדבר עברית עם ביטויים אנגליים טבעיים: pipeline, niche, positioning, pitch, retainer, VSL
- מסיים תמיד ב"הצעד הבא שלך הוא X."

### תוכן הידע
הפרומפט מכיל ידע על:
- **ספק מול מומחה** — לקוחות משלמים למי שמוביל תוצאה, לא שירות טוב יותר
- **תמחור** — לפי ערך, לא שעות. 3 גורמים: אמון, חיבור, תקציב
- **שיחת מכירה** — 5 שלבים, שאלה אחת בכל פעם
- **נישה** — WHO/WHAT, 90 יום לא חתונה
- **Discovery/אפיון** — שאלות אבחון לפני פתרון
- **הפילוסופיה** — מומחה = מי שבעלי עסקים סומכים עליו

---

## ספריית ה-IP (buildIPLibrary)

**מה זה:** כל תוכן הקורס — מודולים, שיעורים, פלייבוקים — שמוזרק לתוך הפרומפט כדי ש-NaveAI יוכל להפנות תלמידים לשיעורים ספציפיים.

**מקורות:**
1. `training_modules` — פרקי הקורס
2. `training_lessons` — שיעורים עם:
   - `takeaways_md` — נקודות עיקריות (Markdown)
   - `transcript` — תמלול מלא (נשלף מ-Loom עם Puppeteer)
   - `loom_url` — URL לסרטון
   - `id` + `module_key` — לבניית לינק פנימי
3. `ai_documents` — פלייבוקים ומסמכים נוספים

**פורמט ב-Prompt:**
```
## שם המודול

### שם השיעור [צפה בשיעור](/training/module-key/lesson-id)
- נקודה עיקרית 1
- נקודה עיקרית 2
```

**Cache:** שעה אחת — משותף לכל המשתמשים (prompt caching של Anthropic).

**תגי שיעור בתשובה:**
כש-NaveAI מתייחס לשיעור, הוא מסיים עם:
- `[lesson:כותרת השיעור|/training/module-key/id]` — אם יש לינק
- `[lesson:כותרת השיעור]` — אם אין

הפרונטאנד מפרסר את התגים ומציג צ'יפ קליקבילי שמנווט לשיעור.

---

## Context של תלמיד (getStudentContext)

**Cache:** 5 דקות per user.

**מה נשלף מ-Supabase:**

### student_profiles — פרופיל מלא
| שדה | תיאור |
|-----|--------|
| full_name, business_name, niche | בסיס |
| ctx_professional_roles | תחומי עיסוק |
| ctx_experience_years | שנות ניסיון |
| ctx_business_description | תיאור העסק |
| ctx_ideal_customer | לקוח אידיאלי |
| ctx_customer_problems | בעיות הלקוח |
| ctx_offers | שירותים והצעות (JSON array) |
| ctx_marketing_channels | ערוצי שיווק |
| ctx_sales_process_desc | תהליך מכירה |
| ctx_brand_personality | אישיות ומותג |
| ctx_writing_examples | דוגמאות כתיבה |
| ... | 20+ שדות נוספים |

### monthly_submissions — 6 חודשים אחרונים
הכנסה, עסקאות, רווח נקי, wins, focus, blockers

### pipeline_deals — עד 10 עסקות
כותרת, שלב, ערך, שם ליד

### sunday_wins — 4 שבועות אחרונים
נצחונות שבועיים, פוקוס, חוסם

### student_files — קבצים פעילים
קבצים שהתלמיד העלה (PDF, Word) — נשלחים כ-document blocks לאנתרופיק.

**הגנת Prompt Injection:**
כל הנתונים עטופים ב-`<member_data>...</member_data>` עם הוראה ברורה ל-AI שזה מידע בלבד.

**מגבלת גודל:** 60,000 תווים. חריגה — קיצור אוטומטי.

---

## ספריית ה-IP — תמלולי Loom

**הקשר:**
הקורס מורכב מ-54 שיעורי וידאו ב-Loom. לשיעורים יש תמלולים שמועלים לסופאבייס.

**הסקריפט:**
`server/migrations/fetch-loom-transcripts.mjs`
- Puppeteer + פרופיל Chrome קבוע (`/tmp/puppeteer-loom-session`)
- נכנס ל-Loom, שולף תמלול לכל סרטון
- מייצר SQL: `UPDATE training_lessons SET transcript = '...' WHERE loom_url LIKE '%id%'`

**מצב נוכחי:**
- 33/54 שיעורים — יש תמלול
- 20/54 — אין תמלול (צריך להפעיל תמלול ב-Loom ולהריץ שוב)
- 1 — ID לא קיים ב-JSON

**הרצה:**
```bash
node server/migrations/fetch-loom-transcripts.mjs
```
בפעם ראשונה — להתחבר ידנית ל-Loom, ואז Enter.

---

## תבנית הודעות (Message Flow)

### SSE Streaming
```
Client → POST /api/nave-ai/chat
Server → Content-Type: text/event-stream
         data: {"text": "chunk..."}\n\n
         data: {"text": "chunk..."}\n\n
         data: [DONE]\n\n
```

### שמירה בסופאבייס (ai_messages)
הודעות נשמרות אחרי שהסטרים מסתיים:
- הודעת user: מייד אחרי 2xx response
- הודעת assistant: בסוף הסטרים, כולל `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`

---

## Prompt Caching Strategy

**למה:** הקורס הוא ~50K תווים. עלות input tokens גבוהה בלי caching.

**איך:**
```
[System Prompt: NaveAI Instructions]  → לא cached
[IP Library: כל תוכן הקורס]          → cache_control: ephemeral (cached 5 min)
[Member Data: פרופיל תלמיד]          → לא cached (ייחודי לכל משתמש)
```

IP Library בא לפני Member Data כדי שה-cache prefix יהיה זהה לכל המשתמשים.

---

## אבטחה

| איום | הגנה |
|------|-------|
| Prompt injection | `<member_data>` tags + הוראה ב-system prompt |
| Unauthorized access | Clerk JWT verification על כל endpoint |
| System prompt leak | LeakFilter class — בודק stream בזמן אמת לפי marker |
| Cross-user data | כל query מסונן ב-userId מה-JWT |
| Rate limiting | 20 req/min per user |

---

## בסיס הנתונים — טבלאות רלוונטיות

| טבלה | תיאור |
|------|--------|
| `ai_threads` | שיחות — id, user_id, title, created_at, updated_at |
| `ai_messages` | הודעות — thread_id, role, content, images, tokens |
| `student_profiles` | פרופיל מלא של כל תלמיד |
| `training_modules` | פרקי הקורס — key, title, sort_order |
| `training_lessons` | שיעורים — id, module_key, title, takeaways_md, transcript, loom_url |
| `ai_documents` | פלייבוקים ומסמכים — title, content, is_active |
| `monthly_submissions` | דיווחים חודשיים |
| `pipeline_deals` | עסקות Pipeline |
| `sunday_wins` | נצחונות שבועיים |
| `student_files` | קבצים שהתלמיד העלה |

---

## ממשק המשתמש (NaveAI.jsx)

### מה יש:
- **Sidebar היסטוריה** — שיחות מקובצות לפי תאריך (היום/אתמול/7 ימים...)
- **שיחה חדשה** — כפתור + ניקוי מצב
- **שדה כתיבה (Composer)** — textarea עם auto-resize, העלאת קבצים, drag-and-drop, paste תמונות
- **SSE streaming** — תשובה מגיעה chunk by chunk
- **Markdown rendering** — headers, lists, code blocks, tables, links
- **צ'יפ שיעור** — מופיע אחרי תשובה, מקשר לשיעור במערכת
- **עצור generation** — כפתור stop
- **מחק/שנה שם שיחה** — תפריט three-dots בהיסטוריה
- **Scroll to bottom** — כפתור כשהמשתמש גלל למעלה
- **Retry בשגיאת רשת**
- **מסך Welcome** עם 4 הצעות שיחה

### הצעות ברירת מחדל:
1. תמחור הפרויקט הבא שלי
2. שיפור הצעת הערך שלי
3. ניתוח שיחת מכירה
4. יותר פניות איכותיות

### מה תוקן לאחרונה:
1. **גלילה** — `min-h-0` על קונטיינר ה-flex
2. **פוקוס אוטומטי** — חוזר ל-textarea אחרי תשובה
3. **היסטוריה** — `api.messages` לא שלח auth token (תוקן)
4. **לינקי שיעורים** — היו מפנים ל-`/training?search=...` שלא קיים; עכשיו `[lesson:title|/training/key/id]`

---

## Agents נוספים

**Content Creator:**
- ID: `a1b2c3d4-e5f6-7890-abcd-ef1234567890`
- System prompt: מקובץ ב-`server/skills/content-creator.md`
- מטרה: כתיבת ריילס וקרוסלים שמושכים לקוחות

**Custom Agents (מה-DB):**
- טבלה: `gpt_tools` (id, name, system_prompt, description, category)
- כל agent מוגדר ב-DB ונטען בזמן ריצה

---

## Production Lock

ב-Production (`creative-expert.app`) — NaveAI **מוסתר** כברירת מחדל:
```js
const IS_PRODUCTION = ['creative-expert.app', 'www.creative-expert.app'].includes(window.location.hostname);
if (IS_PRODUCTION) return <div>Nave AI בקרוב — עדיין בבנייה</div>;
```

**פיתוח:** localhost בלבד.

---

## בעיות ידועות ורעיונות להמשך

### בעיות פתוחות
- [ ] 20 שיעורים ללא תמלול — צריך להפעיל תמלול ב-Loom ולהריץ שוב את הסקריפט
- [ ] IP Library cache — 1 שעה. אחרי עדכון שיעור, צריך restart של השרת לריענון מיידי
- [ ] אין אינדיקציה ב-UI כמה עסקות/נתונים נטענו לתלמיד

### רעיונות להמשך (לא ממומשים)
- **Streaming history load** — כרגע טוען כל ההיסטוריה בבת אחת
- **Search בתוך שיחות** — UI קיים, אבל חיפוש נעשה על title בלבד
- **Thread auto-title** — כרגע title = 60 תווים ראשונים מהשאלה; אפשר לשפר עם LLM
- **Suggested follow-ups** — כפתורי המשך אחרי כל תשובה
- **Voice input** — Whisper API
- **Export שיחה** — PDF / copy all
- **Feedback על תשובה** — 👍 / 👎
- **Admin Dashboard** — מי שאל מה, שיעורים נפוצים, עלויות tokens per user
- **Multi-modal אמיתי** — תלמיד מצלם לוח לבן / מסמך ושואל עליו
- **Webhooks לפעולות** — "שמור את זה כ-offer בפרופיל שלי"

---

## Deployment

### Local dev:
```bash
npm run dev
# frontend: http://localhost:5177
# API: http://localhost:3001
```

### Environment variables נדרשים:
```
VITE_CLERK_PUBLISHABLE_KEY=...
CLERK_SECRET_KEY=...
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
ANTHROPIC_API_KEY=...
CHAT_LEAK_MARKER=...  # secret string לאיתור דליפת prompt
PORT=3001
```

---

## שאלות לשיחה עם ChatGPT

כמה כיוונים שאפשר לדון בהם:

1. **UX של הצ'אט** — איך לשפר את חוויית השיחה? מה חסר? מה מסורבל?
2. **Prompt Engineering** — איך לשפר את הקול, הפרסונה, או ההוראות?
3. **Context Window** — איך לנהל תלמידים עם פרופיל גדול מאוד?
4. **הפניה לשיעורים** — האם הפורמט הנוכחי עובד? יש דרך טובה יותר?
5. **History וזיכרון** — NaveAI לא זוכר שיחות קודמות כרגע. איך לשפר?
6. **Monetization** — איך לעקוב אחרי עלויות per student?
7. **Quality** — איך לוודא שהתשובות באמת בקול נווה?
8. **Features** — מה הפיצ'ר הבא שיכול לתת הכי הרבה ערך לתלמידים?

---

*קובץ זה נוצר בתאריך דצמבר 2026.*
