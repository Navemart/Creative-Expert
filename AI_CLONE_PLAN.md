# Nave AI — תוכנית בנייה מלאה

> **עודכן:** דצמבר 2025  
> **גרסא נוכחית:** V1 (בבנייה)  
> **יעד:** סוכן ייעוץ ל-Creative Expert students — ברמת Tom AI של Scale20

---

## מה מצאנו

### Stack
- **Frontend:** React + Vite (TypeScript)
- **Backend:** Express.js (Node.js)
- **DB:** Supabase (PostgreSQL)
- **Auth:** Clerk (JWT)
- **AI:** Anthropic SDK (`@anthropic-ai/sdk`) עם SSE streaming
- **Model נוכחי:** `claude-sonnet-4-6`

### IP Library — מה יש ומה חסר

| מקור | מה יש | גודל משוער |
|------|-------|------------|
| `training_modules` | 8 מודולים עם תיאורים | ~3K tokens |
| `training_lessons` (takeaways_md) | 1/114 שיעורים עם תוכן מלא | ~200 tokens |
| `ai_documents` (stubs) | 40 stubs ללא תוכן מלא | ~5K tokens |
| **Notion — פלייבוקים תוכנית** | **25 פלייבוקים קראנו** | **~35K tokens** |
| **סה"כ אחרי import** | | **~43K tokens** |

**מסקנה:** ספריית ה-IP כמעט ריקה כרגע. לאחר ייבוא הפלייבוקים תגדל פי 200+.

### Context של תלמיד — מה יש

| טבלה | מה מכיל | כמה טוקנים |
|------|---------|------------|
| `student_profiles` | 30+ שדות ctx_* | ~800 |
| `monthly_submissions` | נתונים כמותיים בלבד (חסרים wins/focus/blocker/notes) | ~400 |
| `pipeline_deals` | 10 עסקאות אחרונות | ~500 |
| `sunday_wins` | 4 שבועות אחרונים | ~300 |
| `student_files` | קבצים שהתלמיד העלה | ~200 |
| **סה"כ** | | **~2,200** |

---

## ארכיטקטורה — Load All (נכון)

```
System Prompt (NAVE_AI_SYSTEM_PROMPT)
        ↓
IP Library — כל הפלייבוקים [cache_control breakpoint]  ← 43K tokens, cached 1hr
        ↓
Member Data — data של תלמיד ספציפי                    ← 2.2K tokens
        ↓
Conversation History                                   ← גדל עם השיחה
```

**למה load-all?** הספרייה ~43K tokens — רחוקה מה-100K threshold שמצדיק RAG.  
**cache breakpoint:** אחרי הספרייה, לפני ה-member data — כך כל תלמיד חולק cache אחד.

---

## עלויות משוערות

**הנחות:** 10 תלמידים, 3 שיחות/יום, 8 הודעות/שיחה, ספרייה 43K tokens

| תרחיש | Sonnet 5.5 | Opus 5.5 |
|-------|-----------|---------|
| Cache hit (70%) | ~$35/חודש | ~$120/חודש |
| Cache hit (40%) | ~$75/חודש | ~$250/חודש |
| ממוצע צפוי | **~$50/חודש** | **~$180/חודש** |

**המלצה:** להתחיל עם Sonnet 5.5. לבדוק עם 20 שאלות אמיתיות מול Opus 5.5 — ולהחליט לפי איכות.

---

## באגים לתיקון לפני V1

### 🔴 קריטי — stream ReferenceError
**קובץ:** `server/routes/nave-ai.js` שורה 488  
**בעיה:** `const stream` מוגדר בתוך inner `try`, נקרא בשורה 508 מחוצה לו  
**תיקון:**
```js
// לפני ה-try הראשון:
let stream;
// ולאחר מכן:
stream = await anthropic.messages.stream(...);
```

### 🔴 קריטי — monthly_submissions חסרים שדות
**קובץ:** `server/routes/nave-ai.js` שורה 56  
**בעיה:** הquery מביא רק שדות כמותיים. חסרים: `wins`, `focus`, `blocker`, `notes`  
**תיקון:** להוסיף לשדות ב-SELECT

### 🟡 אבטחה — POST /threads עם userId מה-body
**קובץ:** `server/routes/nave-ai.js` שורה 562  
**בעיה:** `userId` מגיע מה-request body, לא מה-JWT המאומת  
**תיקון:** להשתמש ב-`req.userId` שמגיע מה-middleware

### 🟡 ביצועים — cache TTL קצר מדי
**קובץ:** `server/routes/nave-ai.js` שורה 202  
**בעיה:** `CACHE_TTL = 5 * 60 * 1000` (5 דקות). צריך שעה  
**תיקון:** `CACHE_TTL = 60 * 60 * 1000`

### 🟢 אבטחה — Prompt Injection
**בעיה:** free text מתלמידים (wins, focus, blocker, notes) מוכנס לפרומפט בלי הגנה  
**תיקון:** לעטוף ב-`<member_data>` tags ולציין בסיסטם פרומפט שזה data, לא instructions

---

## IP Library — מצב ייבוא

### ✅ בוצע — migration file מוכן
**קובץ:** `server/migrations/ai_documents_v2.sql`  
**מה כולל:**
- תיקון סכמה: הוספת `sort_order` ו-`is_active` (נדרשים על ידי nave-ai.js)
- מחיקת stubs הקיימים
- 25 פלייבוקים עם תוכן מלא מ-Notion (תוכן קרוא ישירות מ-Notion ב-session זה)

**⚠️ לא הורץ עדיין — לבדוק ולהריץ ב-Supabase SQL Editor**

### פלייבוקים שנכנסו (25):
| sort_order | כותרת |
|-----------|-------|
| 10 | הזהות החדשה שלכם |
| 11 | מודל האישיות המושכת |
| 12 | חיוביות קיצונית™ |
| 13 | ארגז הכלים לגרסא 2.0 |
| 20 | הגדרת מטרות |
| 21 | מחזורי משימה רבעוניים |
| 22 | עיצוב השבוע המושלם™ |
| 23 | החזון העתידי שלכם |
| 30 | The 5P's — מיצוב |
| 40 | מודלים של תמחור |
| 41 | תמחור ההצעה וגביית תשלום |
| 42 | מסמך סיכום ההצעה |
| 50 | פלייבוק | תיק עבודות שמוכר (Microwave Portfolio™) |
| 51 | פלייבוק: מהודעות לשיחות אבחון |
| 52 | איך לאסוף הוכחות |
| 60 | שיחת האבחון — Discovery Call |
| 61 | ניהול לקוחות ותהליך עבודה |
| 70 | ניהול פיננסי לעצמאי |
| 71 | מדדים לעסק בריא |
| 80 | הרחבת ההכנסות |
| 81 | נטוורקינג ובניית קשרים |
| 90 | כלים ותוכנות לעצמאי |
| 100 | המפה של Creative Expert |
| 101 | ה-Creative Expert Ranking System |

---

## סדר עדיפויות לפני V1

### שלב 0: DB (לפני כל בדיקה)
1. [x] פלייבוקים ב-ai_documents — 25 עודכנו/נוספו (10 updated, 14 inserted + 30 קיימים)
2. [x] ספרייה: ~6,400 טוקנים מ-54 מסמכים

### שלב 1: תיקוני קוד (ב-nave-ai.js)
3. [x] תיקון stream ReferenceError — `let stream;` לפני try
4. [x] הוספת wins/focus/blocker/notes לquery של monthly_submissions
5. [x] cache TTL שונה ל-1 שעה (60 * 60 * 1000)
6. [x] `<member_data>` protection — free text עטוף בתגים + הוראה בסיסטם פרומפט
7. [x] POST /threads מביא userId מ-JWT (req.userId) לא מה-body

### שלב 2: בדיקות
8. [ ] `npm run dev` + פתח Nave AI
9. [ ] שאל 5 שאלות — ודא שהסוכן מזכיר ספציפית מתוכן הפלייבוקים
10. [ ] בדוק context תלמיד — ודא שהסוכן מכיר את הנתונים שלך
11. [ ] בדוק error handling — שלח הודעה ארוכה מאד

### שלב 3: שיפורים עתידיים
- [ ] Background job לכותרות threads (Haiku 5.5)
- [ ] בדיקה: Sonnet 5.5 vs Opus 5.5 על 20 שאלות
- [ ] ייבוא פלייבוקי סדנאות (16 נוספים)
- [ ] Agent selector UI (בחירת agent לפי שלב)

---

## מה עדיין חסר ב-IP

| מקור | מה חסר | אומדן |
|------|--------|-------|
| training_lessons | 113/114 שיעורים ללא takeaways | ~90K tokens פוטנציאלי |
| פלייבוקי סדנאות | 16 פלייבוקים לא נקראו | ~20K tokens |
| Q&A ורשמים | אין FAQ של שאלות נפוצות | בינוני |

**עדיפות גבוהה:** takeaways לשיעורים — זה ה-IP הכי עמוק של נוי.
