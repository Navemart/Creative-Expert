# NaveAI — Phase 1 Report: Data Reliability & Bug Fixes

**עודכן:** 2026-12-06 (Phase 1.1)  
**קובץ ראשי שהשתנה:** `server/routes/nave-ai.js`  
**מצב:** Phase 1.1 הושלם. לא הופעל. ממתין לאישור לפני deploy.

---

## סיכום מנהלים

Phase 1 + 1.1 טיפלו ב-9 ממצאים ב-`server/routes/nave-ai.js`. כולם נבדקו מול ה-DB החי בסביבה מקומית בלבד. לא נוצרו טבלאות, לא נוספו dependencies, לא הופעל server.

---

## 1. באגים שתוקנו

### BUG-1: student_profiles — עמודות לא קיימות
**שאילתה עם `full_name`, `niche`, `goal`, `monthly_target`, `ctx_extra`** — 5 עמודות שלא קיימות.  
**תיקון:** הוחלפו ל-`display_name`, `first_name`, `last_name`, `business_type`, + כל `ctx_*` הקיימות.

### BUG-2: monthly_submissions — עמודות ופילטר שגויים (Phase 1)
**שאילתה עם `wins`, `focus`, `blocker`, `notes`** (לא קיימות) + פילטר `.eq('clerk_user_id', userId)` (עמודה לא קיימת).  
**תיקון Phase 1:** הוחלפו לעמודות הנכונות, פילטר תוקן ל-`user_id`.

### BUG-3: monthly_submissions — 11 עמודות מדדים עסקיים חסרו מה-SELECT (Phase 1.1)
**ממצא:** ה-SELECT כלל רק חלק מהעמודות. עמודות שנבדקו ונמצאו בטבלה (43 עמודות סה"כ) ולא נכללו:  
`leads`, `proposals`, `price_quotes_sent`, `price_quotes_approved`, `sales_calls_set`, `sales_calls_showed`, `closings_count`, `strategy_calls`, `followers`, `reach`, `posts_count`, `avg_views`, `engagement_rate`, `content_confidence`

**תיקון:** כל 14 העמודות החסרות נוספו ל-SELECT ומסורייאליזות לקונטקסט.

**הסרה:** חישוב "רווח" הוסר — הוא לא שדה מטופס אלא חישוב לא מאומת (הכנסה פחות הוצאות).

### BUG-4: pipeline_deals — טבלה לא קיימת (Phase 1)
**ממצא:** הטבלה `pipeline_deals` לא קיימת בסכמה.  
**ממצא Phase 1.1:** הטבלה האמיתית לעסקאות היא `deals` — 175 שורות, עמודות: `id, user_id, client_name, amount, total_amount, received_amount, next_rank, notes, created_at, user_name, slack_posted_at, slack_failed_at`.  
**תיקון:** הוחלפה לשאילתה על `deals` עם SELECT: `total_amount, received_amount, next_rank, notes, client_name, created_at`.

### BUG-5: student_files — טבלה לא קיימת (Phase 1)
**תיקון:** השאילתה הוסרה. `activeFiles = []` תמיד.

### BUG-6: token logging — קריאה כפולה ל-finalMessage() (Phase 1)
**תיקון:** `let finalMsg = null` לפני ה-try block. קריאה אחת בלבד עם `.catch()`.

### BUG-7: LeakFilter — assistantText ריק כאשר CHAT_LEAK_MARKER לא מוגדר (Phase 1.1)
**ממצא:** ב-`push()`, כאשר marker לא מוגדר, הקוד כתב ל-output אבל לא צבר ל-`_text`. `finish()` החזיר `_text` שהיה ריק תמיד.  
**תוצאה:** `assistantText = ''` בכל שיחה (ולא `null`), כלומר בסיס לתגובה מלא נשמר ל-DB, אבל בתוכן ריק.  
**תיקון:** `this._text += delta` הועבר לפני הבדיקת marker — `_text` מצטבר תמיד.

### BUG-8: Thread ownership missing in /chat logging (Phase 1.1)
**ממצא:** `/chat` לוגג הודעות ל-`thread_id` שמגיע מה-body — ללא בדיקת בעלות. משתמש יכול להעביר thread_id של משתמש אחר ולכתוב אליו.  
**תיקון:** לפני כל INSERT ל-`ai_messages`, מאמת `thread.user_id === userId`. אם הבדיקה נכשלת — לוגג שגיאה, מדלג על שמירה.

### BUG-9: Usage logging לא רץ על stream error/abort (Phase 1.1)
**ממצא:** `res.write('[DONE]')` ובלוק ה-token logging היו בתוך ה-try block. אם ה-stream נכשל, ה-outer catch ריצה ולא הגיע ל-logging.  
**תיקון:** בלוק ה-logging הועבר *מחוץ* ל-try/catch, עם guard `!res.writableEnded` לסגירת הresponse. לוגינג רץ לכל תוצאה: הצלחה, כישלון, abort, suppressed.

---

## 2. סדר ה-context בפועל (עדכני)

סדר הסקציות ב-context שנשלח ל-AI:

1. **פרטי תלמיד** — שם, עסק, דרגה, סטטוס (תמיד ראשון, לא נחתך לעולם)
2. **עסקאות אחרונות** — מ-`deals` table, 5 אחרונות
3. **נתונים חודשיים** — מ-`monthly_submissions`, 6 חודשים
   - כל חודש: הכנסה, רטיינרים, ספינת מכירה (leads→closings), שיווק, ביטחון, הצלחה, פוקוס
4. **נצחונות שבועיים** — מ-`sunday_wins`, 4 שבועות
5. **פרופיל מפורט** (ctx_* fields) — ממוקם אחרון, כך שאם יש חיתוך (60k תווים) — רק כאן

---

## 3. מיפוי מקורות מידע — מצב מאומת

| מקור | טבלה | מצב | עמודות מפתח |
|------|-------|------|-------------|
| פרופיל תלמיד | `student_profiles` | ✓ | `display_name`, `first_name`, `last_name`, `admin_rank`, `member_status`, כל `ctx_*` |
| דוחות חודשיים | `monthly_submissions` | ✓ | 14 עמודות מדדים כולל leads, proposals, followers, reach, posts_count |
| ניצחונות שבועיים | `sunday_wins` | ✓ | `win_1`, `win_2`, `win_3`, `focus_next_week`, `blocker`, `week_date` |
| עסקאות חדשות | `deals` | ✓ | `total_amount`, `received_amount`, `next_rank`, `client_name`, `created_at` |
| קבצי תלמיד | `student_files` | ✗ טבלה לא קיימת | — |
| ספריית IP | `ai_documents` | ✓ | 84 שורות, כולן עם content |
| מודולי הכשרה | `training_modules` | ✓ | 9 מודולים |
| שיעורי הכשרה | `training_lessons` | ✓ | 114 שיעורים (1 עם takeaways_md) |
| לוגים | `ai_messages` | ✓ | `cache_read_tokens`, `cache_write_tokens` |

---

## 4. מקור ה-flow לכל סוג נתון

| נתון | flow | טבלת DB |
|------|------|---------|
| הגשת עסקה חדשה | UI → `POST /api/submit/deal` → `deals` table + Slack | `deals` |
| דוח חודשי | UI → `POST /api/submit/monthly` → `monthly_submissions` | `monthly_submissions` |
| נצחונות שבועיים | UI → `POST /api/submit/wins` → `sunday_wins` table + Slack | `sunday_wins` |
| שאלה לנווה (question_for_nave) | **לא קיים** — אין שדה כזה בטופס ולא בDB | — |
| דרגה עסקית (admin_rank) | עמודה ב-`student_profiles` | `student_profiles.admin_rank` |

---

## 5. קבצים שהשתנו

| קובץ | שינויים |
|------|---------|
| `server/routes/nave-ai.js` | LeakFilter fix; getStudentContext: allSettled + deals + 14 עמודות חסרות + zero-values + reorder; thread ownership; logging outside try/catch |

**לא שונה:** `src/`, `server/index.js`, routes אחרים, migrations, `.env`.

---

## 6. בדיקות E2E שבוצעו

כל הבדיקות: DB חי, סביבה מקומית, ללא server מופעל, ללא כתיבת רשומות לייצור.

| בדיקה | תוצאה |
|--------|--------|
| student_profiles SELECT (כל ctx_*) | ✓ 0 שגיאות, 16 פרופילים |
| monthly_submissions SELECT (14 עמודות חדשות) | ✓ 0 שגיאות, leads/proposals/followers בתוצאה |
| Zero values preserved (price_quotes_sent=0) | ✓ אפס מוצג, null מושמט |
| No profit calculation | ✓ לא נמצא "רווח:" ב-context |
| deals table query | ✓ 0 שגיאות, 175 שורות, 1 עסקה לuser בדיקה |
| sunday_wins SELECT | ✓ 0 שגיאות |
| Promise.allSettled rejection isolation | ✓ rejected promise נלכד, sibling ממשיך |
| LeakFilter (no marker) | ✓ finish() = accumulated text |
| LeakFilter (marker, no leak) | ✓ finish() = full text |
| LeakFilter (marker, leak detected) | ✓ finish() = null |
| Cross-user thread ownership logic | ✓ שדה user_id !== attacker_id מזוהה |
| ai_messages column names | ✓ cache_read_tokens / cache_write_tokens קיימות |
| Context order: deals before ctx_* | ✓ סקציית עסקאות מופיעה לפני פרופיל מפורט |
| Token INSERT (live API) | בלוק — דורש server + API call חי, לא נבדק בלבד |
| Duplicate message persistence | בלוק — saveMessages קיים בפרונט ללא Authorization header; רצה 401 בשקט → כרגע אין dup, ראה §7 |

---

## 7. ממצאים שדורשים מעקב (ללא migration/כתיבה)

### TRACK-1: Duplicate message persistence — latent risk
**ממצא:** `NaveAI.jsx` קורא ל-`api.saveMessages()` אחרי כל שיחה (user message בשורה 401, assistant בשורה 419). קריאות אלו **חסרות Authorization header** ומחזירות 401 בשקט (`.catch(() => {})`). לכן כרגע — רק ה-server שומר הודעות, ואין duplicates.  
**סיכון:** אם מישהו יתקן את `saveMessages` להוסיף auth, ייווצרו duplicates — שמירה כפולה לכל הודעה.  
**פתרון מומלץ (Phase 2):** הוסף הערה לקוד או הסר את `saveMessages` לחלוטין מהפרונט ותן ל-server לנהל את כל השמירה. **לא שונה כרגע.**

### TRACK-2: question_for_nave — לא קיים
**ממצא:** לא קיים שדה "שאלה לנווה" בטופס `sunday_wins`, ולא בDB. הודעה זו לא מגיעה לנווה AI בשום צורה כרגע.  
**פתרון:** דורש הוספת שדה לטופס + migration לעמודה. **לא phase 1.**

### TRACK-3: student_files — לא קיים
**ממצא:** טבלה לא קיימת. `activeFiles = []` תמיד.

### TRACK-4: Token logging validation live
**בלוק:** לא ניתן לאמת INSERT של token data ללא server חי + API call. 78 הודעות קיימות ב-DB כולן null (לפני תיקון BUG-6+9). אמות לאחר deploy ראשון.

### TRACK-5: Profile data sparseness
**ממצא:** 15/16 פרופילים ללא `display_name`/`first_name`. רוב הטלמידים לא מילאו את ה-ctx_* fields. Context שנשלח ל-AI = מינימלי ל-15 תלמידים.

---

## 8. חסמים שדורשים אישור migration (Phase 2+)

| פריט | migration נדרש |
|------|---------------|
| question_for_nave | `ALTER TABLE sunday_wins ADD COLUMN question_for_nave TEXT` |
| student_files | יצירת טבלה מאפס + spec |
| Stage System | עמודות stage/expiration חסרות לחלוטין מ-student_profiles |
| Feature Flags | טבלה לא קיימת |

---

## סטטוס Phase 1 + 1.1

| פריט | סטטוס |
|------|--------|
| תיקוני שאילתה (5 BUGs) | ✅ |
| מדדים עסקיים מלאים (11 שדות) | ✅ |
| deals query | ✅ |
| zero-value handling | ✅ |
| context ordering | ✅ |
| LeakFilter bug | ✅ |
| Thread ownership in /chat | ✅ |
| Usage logging on error/abort | ✅ |
| Promise.allSettled | ✅ |
| E2E DB validation | ✅ |
| Token INSERT (live API) | ⏸ דורש server חי |
| Duplicate persistence (saveMessages) | ⏸ documented, לא שונה |
| deploy | 🔒 נעול |
| Phase 2 | ⏸ לא התחיל |
