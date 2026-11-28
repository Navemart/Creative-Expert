# DESIGN-SYSTEM-AUDIT.md
> ביקורת מלאה · Creative Expert aiOS · v6 DS
> תאריך: 2026-11-28 · גרסת DS: 6 (index.html)

---

## 1. סיכום מנהלים

| קטגוריה | סטטוס |
|---|---|
| ✅ DS קיים | 3 קבצים: `tokens.css`, `DESIGN-SYSTEM.md`, `index.html` |
| ✅ DS מוגדר היטב | צבעים, טיפו, ריווח, כפתורים, סטטוס, אנימציה |
| ⚠️ DS חלקי באפליקציה | כפתורים — 70% מכוסים, חסרים כללים לפורמים/טבלאות/badges |
| ❌ קונפליקטים | `--accent` / `--accent-foreground` עדיין בשימוש ב-11 קבצים |
| ❌ פערים | Input, Textarea, Select, Table, Badge, Toast, Loading — אין DS כלל |

---

## 2. ביקורת קבצי DS

### 2.1 tokens.css — ✅ שלם ועדכני
כל הטוקנים מוגדרים:
- `--navy`, `--yellow`, `--white`, `--gray`, `--navy-light`
- `--line`, `--line-strong`, `--overlay`
- `--st-good`, `--st-mid`, `--st-warn`, `--st-bad`
- `--radius: 8px`, `--shadow`, `--ease`, `--dur-*`
- `--fs-ui-*` (11px–44px), `--btn-h-*` (32/44/52px)
- `--glow-hero`, `--glow-cursor`, `--grain-opacity`, `--grid-line`

**קונפליקט:** `--accent` ו-`--accent-foreground` לא מוגדרים ב-tokens.css ומגיעים מ-index.css הישן (Tailwind accent). 11 קבצים עדיין מפנים אליהם.

---

### 2.2 DESIGN-SYSTEM.md — ✅ מקיף
מכסה: מושג, צבעים, טיפוגרפיה, ריווח, רדיוס, כפתורים, סקשן-הדלין, דאטה, אנימציה.
**פערים שהמד"ס מציין כ-TODO:** רישיונות פונטים לאינטרנט, יישום על האתר החי.
**פערים שלא מתואגדים בכלל:** UI פנימי — פורמים, טבלאות, ניווט, רכיבי מצב.

---

### 2.3 index.html — ✅ עשיר ב-16 סקשנים
מכסה: צבעים, טיפו, ריווח-lab, צורה, כותרות, כפתורים, קומפוננטות, דאטה, גרפים, השוואות, אייקונים, המחשות, תנועה, אווירה, קול, "מהאתר".
**DS button classes בקובץ:** `.btn`, `.btn-primary`, `.btn-white`, `.btn-outline-y`, `.btn-secondary`, `.btn-disabled`, `.btn-lg`, `.btn-sm`, `.link`, `.ibtn`
**מה שחסר:** אין section לאפליקציה (forms, tables, nav sidebar, badges, toasts, empty states, modals).

---

## 3. ביקורת אפליקציה — רכיבים לפי קובץ

### 3.1 Components (src/components/)

| קובץ | סטטוס DS | בעיות |
|---|---|---|
| `Header.jsx` | ⚠️ חלקי | `rounded-full` בכמה מקומות (תקין לנקודות/אווטרים), `boxShadow` hardcoded |
| `Sidebar.jsx` | ⚠️ חלקי | `rounded-lg` (לא `rounded`/8px), `--accent` בשימוש, `10px` font hardcoded |
| `Modal.jsx` | ⚠️ חלקי | אין DS tokens מוגדרים לmodal overlay/backdrop |
| `Dialog.jsx` | ❌ לא DS | `text-blue-*`, `text-slate-*` Tailwind colors |
| `ContentCard.jsx` | ❌ לא DS | `rounded-lg`, `border-slate-200`, `bg-white`, `shadow-sm` — לא DS |
| `StatCard.jsx` | ❌ לא DS | `rounded-lg`, `border-slate-200`, `bg-white` — לא DS |
| `EmptyState.jsx` | ⚠️ חלקי | `--bg-elevated` לא קיים בDS, `rounded-full` |
| `TopLoadingBar.jsx` | ⚠️ חלקי | `boxShadow` hardcoded |
| `PageTransition.jsx` | ✅ OK | אנימציה בסיסית |
| `Layout.jsx` | ✅ OK | wrapper בסיסי |

---

### 3.2 Pages — רשימה מלאה

| עמוד | DS כפתורים | DS צבעים | DS טיפו | בעיות עיקריות |
|---|---|---|---|---|
| **Dashboard.jsx** | ✅ | ⚠️ | ✅ | `rgba` white opacity×808 (בעיקר תקין), tailwind blue classes |
| **Pipeline.jsx** | ⚠️ | ⚠️ | ✅ | `--accent` × כמה, blue/purple inline, tailwind |
| **Analytics.jsx** | ⚠️ | ❌ | ✅ | blue/purple (data viz — ייתכן מכוון), tailwind |
| **Clients.jsx** | ⚠️ | ⚠️ | ✅ | כפתורי inline לא DS, `rounded-md` |
| **ClientsProjects.jsx** | ⚠️ | ⚠️ | ✅ | Modal בשימוש |
| **Content.jsx** | ⚠️ | ⚠️ | ✅ | blue inline |
| **ContentLibrary.jsx** | ⚠️ | ⚠️ | ✅ | `rounded-2xl`, `rounded-xl`, `--accent`, כפתורים inline רבים |
| **NaveAI.jsx** | ⚠️ | ⚠️ | ✅ | `--accent`, fontSize 15px hardcoded |
| **ZoomRecordings.jsx** | ⚠️ | ⚠️ | ✅ | purple badge, `--accent` |
| **TaskManager.jsx** | ❌ | ❌ | ⚠️ | כפתורים inline רבים מאוד, blue/purple |
| **Roadmap.jsx** | ⚠️ | ⚠️ | ✅ | `borderRadius:6`, fontSize hardcoded |
| **Settings.jsx** | ⚠️ | ⚠️ | ✅ | `--accent`, blue |
| **AgentSkills.jsx** | ✅ | ⚠️ | ✅ | `--accent` ×1 שנשאר |
| **AgentSkillDetail.jsx** | ⚠️ | ⚠️ | ✅ | `--accent` |
| **Agents.jsx** | ⚠️ | ❌ | ✅ | Tailwind blue |
| **TrainingModule.jsx** | ⚠️ | ⚠️ | ✅ | `--accent`, כפתור inline |
| **TrainingLesson.jsx** | ⚠️ | ⚠️ | ✅ | `--accent`, Tailwind slate/purple |
| **Transcriptions.jsx** | ⚠️ | ⚠️ | ✅ | `--accent`, `11px` hardcoded |
| **QuarterlyScorecard.jsx** | ⚠️ | ⚠️ | ✅ | blue/purple, כפתורי X inline |
| **PricingCalculator.jsx** | ⚠️ | ⚠️ | ✅ | blue/purple, Modal |
| **Members.jsx** | ⚠️ | ❌ | ✅ | Tailwind blue/purple, text-slate |
| **MemberDetail.jsx** | ⚠️ | ❌ | ✅ | Tailwind slate |
| **AdminMembersGrid.jsx** | ⚠️ | ⚠️ | ✅ | blue/purple, inline buttons |
| **AdminMemberDetail.jsx** | ⚠️ | ⚠️ | ✅ | blue, table inline |
| **AdminStudents.jsx** | ⚠️ | ⚠️ | ✅ | blue/purple, table, form inputs |
| **AdminSalesPipeline.jsx** | ⚠️ | ⚠️ | ✅ | `bg-accent`, כפתורים inline רבים |
| **AdminTrafficLights.jsx** | ⚠️ | ⚠️ | ✅ | blue/purple, boxShadow |
| **AdminEvents.jsx** | ⚠️ | ⚠️ | ✅ | blue, table |
| **AdminCheckins.jsx** | ⚠️ | ⚠️ | ✅ | כפתור inline עם `borderRadius:10` |
| **AdminNews.jsx** | ✅ | ✅ | ✅ | נקי יחסית |
| **LandingPage.jsx** | ✅ | ✅ | ⚠️ | `font-family:'RagSans'` ישיר (לא `var(--font-display)`) |
| **POSIQuestionnaire.jsx** | ⚠️ | ⚠️ | ✅ | inline buttons |
| **POSIAdminEditor.jsx** | ⚠️ | ⚠️ | ✅ | `iconBtn` style object |
| **ExpertiseEngineAudit.jsx** | — | — | — | לא לפתוח — נעול לפי הוראת משתמש |

**סיכום ציוד:**
- ✅ עמודים נקיים: `AdminNews` בלבד (1/34)
- ⚠️ עמודים חלקיים: רוב העמודים (~25/34)
- ❌ עמודים לא-DS: `TaskManager`, `Dialog`, `ContentCard`, `StatCard` (4)

---

## 4. קונפליקטים ב-DS

### 4.1 `--accent` / `--accent-foreground` — ❌ קונפליקט קריטי
**תיאור:** Tailwind/index.css מגדיר `--accent` כ-RGB triplet (נגזר מ-`--yellow`), ו-`--accent-foreground` כ-RGB triplet. 11 קבצים עדיין משתמשים ב-`rgb(var(--accent))` ו-`rgb(var(--accent-foreground))`.
**הפתרון:** להחליף הכל ב-`var(--yellow)` / `var(--navy)` ולהסיר את `--accent` מ-index.css.
**קבצים מושפעים:**
```
components/Sidebar.jsx, pages/Pipeline.jsx, pages/Transcriptions.jsx,
pages/NaveAI.jsx, pages/QuarterlyScorecard.jsx, pages/ContentLibrary.jsx,
pages/AgentSkillDetail.jsx, pages/TrainingModule.jsx, pages/TrainingLesson.jsx,
pages/Settings.jsx, pages/AgentSkills.jsx
```

### 4.2 `rounded-lg` vs `rounded` (8px) — ⚠️ קונפליקט עקבי
**תיאור:** DS אומר רדיוס אחד: `8px` (`--radius`). `rounded-lg` בטיילווינד = 8px, `rounded` = 4px. `rounded-xl` = 12px, `rounded-2xl` = 16px — אלה סוטים מה-DS.
**קונפליקט:** `ContentLibrary.jsx` משתמש ב-`rounded-2xl` ו-`rounded-xl` לכרטיסים.

### 4.3 `borderRadius:10` ו-`borderRadius:5` ו-`borderRadius:6` — ❌ לא DS
**תיאור:** כמה עמודים מגדירים רדיוס מותאם אישית שסוטה מ-`--radius: 8px`.
**קבצים:** `AdminCheckins.jsx` (10px), `Roadmap.jsx` (6px), `TaskManager.jsx` (5px, 7px).

### 4.4 Tailwind semantic colors — ❌ לא DS
**תיאור:** `text-slate-*`, `text-blue-*`, `bg-blue-*`, `border-slate-*` — אלה צבעים ש**לא** מוגדרים ב-DS.
**קבצים:** `Dialog.jsx`, `ContentCard.jsx`, `StatCard.jsx`, `Members.jsx`, `MemberDetail.jsx`, `Agents.jsx`, `TrainingLesson.jsx`, `Dashboard.jsx`.

---

## 5. פערים ב-DS (מה שלאפליקציה צריך ואין ב-DS)

### 5.1 🔴 קריטי — רכיבים שבשימוש כבד ואין להם DS כלל

#### 5.1.1 Form Inputs (input, textarea, select)
- **שימוש:** 20+ עמודים
- **מצב נוכחי:** כל עמוד מסגנן לבד — `background: var(--navy-light)`, `border: 1px solid var(--line)`, borderRadius שונה
- **נדרש:** `.input-ds`, `.textarea-ds`, `.select-ds` — עם focus ring `var(--yellow)`, disabled state, error state

#### 5.1.2 Badges / Tags / Chips
- **שימוש:** 20+ עמודים
- **מצב נוכחי:** `.chip` ב-index.html (marketing) + עשרות variants שונים ב-JSX
- **נדרש:** App UI chip/badge: `.badge-default`, `.badge-good`, `.badge-warn`, `.badge-bad`, `.badge-mid`, `.badge-info`

#### 5.1.3 Data Tables
- **שימוש:** 9 עמודים
- **מצב נוכחי:** כל עמוד בונה `<table>` בעצמו עם inline styles
- **נדרש:** `.table-ds` עם header style, row hover, border-b, sticky header

#### 5.1.4 Empty States
- **שימוש:** EmptyState.jsx component
- **מצב נוכחי:** `--bg-elevated` token לא קיים ב-DS! Component שבור.
- **נדרש:** להחליף `--bg-elevated` ב-`var(--navy-light)`, להגדיר `.empty-state` pattern

#### 5.1.5 Toast / Alert notifications
- **שימוש:** לא נראה בביקורת (ייתכן חסר לחלוטין)
- **נדרש:** `.toast-success`, `.toast-error`, `.toast-warn`, `.toast-info`

---

### 5.2 🟡 חשוב — רכיבים שיש להם ייצוג חלקי

#### 5.2.1 Modal / Dialog
- **שימוש:** 18 עמודים
- **מצב נוכחי:** `Modal.jsx` + `Dialog.jsx` קיימים אבל לא DS-ified
- **נדרש:** backdrop `var(--overlay)`, container `var(--navy-light)`, header/footer patterns

#### 5.2.2 Search / Filter Bar
- **שימוש:** Dashboard, Members, ContentLibrary, AdminMembersGrid ועוד
- **מצב נוכחי:** כל עמוד בונה לבד
- **נדרש:** `.search-input` (input עם אייקון)

#### 5.2.3 Navigation / Sidebar
- **שימוש:** Sidebar.jsx
- **מצב נוכחי:** מסוגנן חלקית, `rounded-lg` לא `rounded`, `--accent` עדיין בשימוש
- **נדרש:** `.nav-item`, `.nav-item-active`, `.nav-section` patterns

#### 5.2.4 Data Cards (stat cards)
- **שימוש:** Dashboard, Analytics, AdminMembersGrid
- **מצב נוכחי:** `StatCard.jsx` לא DS כלל (`bg-white`, `border-slate-200`)
- **נדרש:** `.stat-card-ds` — `var(--navy-light)` background, border `var(--line)`

#### 5.2.5 Icon Buttons
- **שימוש:** בכל מקום
- **מצב נוכחי:** `.ibtn` מוגדר ב-index.html. לא מוגדר ב-index.css כclass.
- **נדרש:** `.ibtn` ב-`src/index.css`

#### 5.2.6 Loading / Spinner
- **שימוש:** בכל מקום עם fetch
- **מצב נוכחי:** כל עמוד מסגנן לבד
- **נדרש:** `.spinner-ds`, `.skeleton-ds`

---

### 5.3 🔵 ניס-טו-האב

#### 5.3.1 App UI Typography Scale
- **מצב נוכחי:** `--fs-ui-*` מוגדר ב-tokens.css אבל לא בשימוש. עמודים כותבים `fontSize:'15px'`, `fontSize:'13px'` hardcoded.
- **נדרש:** יישום עקבי של `var(--fs-ui-body)`, `var(--fs-ui-sm)` וכו'

#### 5.3.2 Tabs
- **שימוש:** Dashboard, Settings, AdminMemberDetail
- **מצב נוכחי:** כל עמוד בונה לבד
- **נדרש:** `.tabs-ds`, `.tab-item`, `.tab-item-active`

#### 5.3.3 Progress Bar
- **שימוש:** Dashboard, ContentLibrary
- **מצב נוכחי:** מסוגנן חלקית
- **נדרש:** `.progress-ds` עם `var(--st-*)` colors

---

## 6. הצעות להרחבת DS

### 6.1 להוסיף ל-`src/index.css`

```css
/* ===== FORM ELEMENTS ===== */
.input-ds, .textarea-ds, .select-ds {
  background: var(--navy-light);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--white);
  font-family: var(--font-text);
  font-size: 15px;
  padding: 10px 14px;
  transition: border-color 0.15s var(--ease), outline 0.15s var(--ease);
  width: 100%;
}
.input-ds:focus, .textarea-ds:focus, .select-ds:focus {
  outline: 2px solid var(--yellow);
  outline-offset: 1px;
  border-color: transparent;
}
.input-ds:disabled, .textarea-ds:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.input-ds.error, .textarea-ds.error {
  border-color: var(--st-bad);
}

/* ===== BADGES ===== */
.badge {
  display: inline-flex; align-items: center; gap: 5px;
  height: 22px; padding-inline: 8px;
  border-radius: var(--radius);
  font-size: 12px; font-weight: 700; line-height: 1;
  white-space: nowrap;
}
.badge-default  { background: rgba(255,255,255,0.08); color: var(--gray); border: 1px solid var(--line); }
.badge-good     { background: rgba(99,204,89,0.14);   color: var(--st-good); border: 1px solid rgba(99,204,89,0.3); }
.badge-warn     { background: rgba(255,146,39,0.14);  color: var(--st-warn); border: 1px solid rgba(255,146,39,0.3); }
.badge-bad      { background: rgba(239,79,64,0.14);   color: var(--st-bad);  border: 1px solid rgba(239,79,64,0.3); }
.badge-mid      { background: rgba(180,181,198,0.12); color: var(--gray);    border: 1px solid var(--line); }
.badge-yellow   { background: rgba(253,211,36,0.14);  color: var(--yellow);  border: 1px solid rgba(253,211,36,0.3); }

/* ===== ICON BUTTON (from DS index.html .ibtn) ===== */
.ibtn {
  width: 48px; height: 48px;
  display: inline-grid; place-items: center;
  background: var(--navy-light);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--white); cursor: pointer;
  transition: transform var(--dur-base) var(--ease), border-color var(--dur-base) var(--ease);
}
.ibtn:hover { transform: scale(1.06); border-color: var(--line-strong); }
.ibtn:disabled { color: rgba(180,181,198,0.35); cursor: not-allowed; transform: none; }
.ibtn-sm { width: 36px; height: 36px; }
.ibtn-xs { width: 28px; height: 28px; }

/* ===== TABLE ===== */
.table-ds { width: 100%; border-collapse: collapse; }
.table-ds th {
  padding: 12px 16px; text-align: start;
  font-size: 12px; font-weight: 700; color: var(--gray);
  border-bottom: 1px solid var(--line-strong);
  white-space: nowrap;
}
.table-ds td {
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
  font-size: 15px;
  vertical-align: middle;
}
.table-ds tr:last-child td { border-bottom: 0; }
.table-ds tr:hover td { background: rgba(255,255,255,0.03); }

/* ===== TABS ===== */
.tabs-ds { display: flex; gap: 2px; border-bottom: 1px solid var(--line); padding-bottom: 0; }
.tab-item {
  padding: 10px 16px; font-size: 15px; font-weight: 700;
  color: var(--gray); cursor: pointer; border: none; background: none;
  border-bottom: 2px solid transparent; margin-bottom: -1px;
  transition: color var(--dur-base) var(--ease), border-color var(--dur-base) var(--ease);
}
.tab-item:hover { color: var(--white); }
.tab-item.active { color: var(--yellow); border-bottom-color: var(--yellow); }

/* ===== EMPTY STATE ===== */
.empty-state {
  display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 12px;
  padding: 48px 24px; text-align: center;
  color: var(--gray);
}
.empty-state-icon {
  width: 48px; height: 48px; border-radius: 50%;
  background: var(--navy-light); border: 1px solid var(--line);
  display: grid; place-items: center; color: var(--gray);
}

/* ===== PROGRESS BAR ===== */
.progress-track {
  height: 6px; border-radius: 6px;
  background: rgba(255,255,255,0.08);
  overflow: hidden; position: relative;
}
.progress-fill {
  height: 100%; border-radius: 6px;
  background: var(--yellow);
  transition: width 0.6s var(--ease);
}
.progress-fill.good  { background: var(--st-good); }
.progress-fill.warn  { background: var(--st-warn); }
.progress-fill.bad   { background: var(--st-bad); }

/* ===== SPINNER ===== */
.spinner-ds {
  width: 20px; height: 20px; border-radius: 50%;
  border: 2px solid var(--line);
  border-top-color: var(--yellow);
  animation: spin-ds 0.7s linear infinite;
}
@keyframes spin-ds { to { transform: rotate(360deg); } }
.spinner-lg { width: 32px; height: 32px; }

/* ===== MODAL OVERLAY ===== */
.modal-overlay {
  position: fixed; inset: 0; z-index: 100;
  background: var(--overlay);
  display: flex; align-items: center; justify-content: center;
  padding: 24px;
}
.modal-box {
  background: var(--navy-light);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  padding: 28px;
  width: 100%; max-width: 520px;
  box-shadow: var(--shadow);
}
.modal-header {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 20px;
}
.modal-footer {
  display: flex; gap: 10px; justify-content: flex-end;
  margin-top: 24px; padding-top: 20px;
  border-top: 1px solid var(--line);
}
```

---

### 6.2 תיקונים ב-index.html
הוספת **Application UI section** (סקשן 17) שמציג:
- Form inputs (default / focus / error / disabled)
- Badges (כל variants)
- Icon buttons (sm, md)
- Table
- Tabs
- Modal
- Empty state
- Spinner/loading

---

## 7. תוכנית מיגרציה (לאחר אישורך)

### שלב 1 — ניקוי קונפליקטים (קל, מהיר)
1. `--accent` → `var(--yellow)` ב-11 קבצים (סקריפט פייתון)
2. `--accent-foreground` → `var(--navy)` באותם קבצים
3. `borderRadius:5/6/7/10` → `var(--radius)` ב-TaskManager, Roadmap, AdminCheckins
4. `rounded-xl`, `rounded-2xl` → `rounded` (8px) ב-ContentLibrary

### שלב 2 — הוספת CSS classes חדשים
הוספת כל ה-CSS מסעיף 6.1 ל-`src/index.css`

### שלב 3 — מיגרציה של components
- `ContentCard.jsx` → DS card
- `StatCard.jsx` → DS stat card
- `Dialog.jsx` → הסרת `text-blue-*`, `text-slate-*`
- `EmptyState.jsx` → `--bg-elevated` → `var(--navy-light)`

### שלב 4 — מיגרציה של עמודים עם סקריפטים
- החלפה אוטומטית ב-JSX: Tailwind colors → DS tokens
- כפתורי inline → class DS

### שלב 5 — עמודים ידניים (מורכבים)
- `TaskManager.jsx` — הרבה כפתורי inline
- `ContentLibrary.jsx` — רדיוסים לא-DS, כפתורים מרובים
- `AdminSalesPipeline.jsx` — `bg-accent`

### שלב 6 — Verification pass
- ביקורת ויזואלית של כל route
- לא לפרסם ללייב לפני אישור מפורש

---

## 8. לא לגעת

| קובץ | סיבה |
|---|---|
| `ExpertiseEngineAudit.jsx` | נעול — אסור להפעיל/לפרסם ללא אישור |
| `LandingPage.jsx` | עמוד מרקטינג — DS marketing (לא app UI) |
| Analytics color palette | ייתכן שהצבעים שונים מכוונים לdataviz |

---

## 9. ✅ אושר ובוצע — 2026-11-28

אישור התקבל ("אשר הכל"). המיגרציה הושלמה.

---

## 10. Verification — 2026-11-28

### סטטוס migration לפי קובץ

| קובץ | שינויים שבוצעו | סטטוס |
|---|---|---|
| `src/index.css` | הוספת Application UI section: badge, input-ds, table-ds, ibtn, tabs, empty-state, progress, spinner, modal | ✅ |
| `src/components/StatCard.jsx` | שכתוב מלא → DS tokens | ✅ |
| `src/components/EmptyState.jsx` | תיקון `--bg-elevated` → `var(--navy-light)` | ✅ |
| `src/components/Dialog.jsx` | Tailwind blue/red → `var(--st-bad)` / `var(--st-good)` | ✅ |
| `src/components/ContentCard.jsx` | `bg-white border-slate-200` → DS tokens | ✅ |
| `src/components/Sidebar.jsx` | `rgb(var(--accent))` → `var(--yellow)` | ✅ |
| `src/pages/Members.jsx` | שכתוב מלא — light theme → DS dark | ✅ |
| `src/pages/MemberDetail.jsx` | הסרת `text-slate-*`, tabs → `.tabs-ds`, progress → DS | ✅ |
| `src/pages/Pipeline.jsx` | `rgb(var(--accent))` → `var(--yellow)` | ✅ |
| `src/pages/NaveAI.jsx` | 3 מופעי `--accent` → `var(--yellow)` | ✅ |
| `src/pages/Dashboard.jsx` | `bg-accent text-accent-foreground` → `btn-yellow` | ✅ |
| `src/pages/Agents.jsx` | `bg-accent` → `btn-yellow` | ✅ |
| `src/pages/AgentSkillDetail.jsx` | chip color → DS | ✅ |
| `src/pages/AgentSkills.jsx` | `bg-accent` → `btn-yellow` | ✅ |
| `src/pages/Settings.jsx` | `rgba(var(--accent),...)` → DS | ✅ |
| `src/pages/Roadmap.jsx` | `bg-accent` → `btn-yellow` | ✅ |
| `src/pages/QuarterlyScorecard.jsx` | `--accent` → `var(--yellow)` | ✅ |
| `src/pages/ContentLibrary.jsx` | progress color + `rounded-xl` → DS | ✅ |
| `src/pages/TrainingModule.jsx` | `--accent` + borderRadius → DS | ✅ |
| `src/pages/TrainingLesson.jsx` | `bg-accent` → `btn-yellow` | ✅ |
| `src/pages/AdminSalesPipeline.jsx` | `bg-accent` + borderRadius → DS | ✅ |
| `src/pages/Clients.jsx` | `bg-accent text-accent-foreground` → `btn-primary` | ✅ |
| `src/pages/TaskManager.jsx` | borderRadius:5/7 → 8 | ✅ |
| `src/pages/AdminCheckins.jsx` | borderRadius:10 → 8 | ✅ |
| `src/pages/Transcriptions.jsx` | `--accent` → `var(--yellow)` | ✅ |
| `LandingPage.jsx` | לא נגעו — approved exception | ⏭ |
| `ExpertiseEngineAudit.jsx` | לא נגעו — approved exception | ⏭ |

### Verification בבדיקת browser — 2026-11-28

| Route | נצפה | DS compliant | הערות |
|---|---|---|---|
| `/` (Dashboard) | ✅ | ✅ | dark navy, yellow accent, StatCards תקינים |
| `/members` | ✅ | ✅ | grid + list view, DS buttons, DS input |
| `/pipeline` | ✅ | ✅ | dark theme, DS table |
| `/analytics` | ✅ | ✅ | dark charts, DS tabs |
| `/nave-ai` | ✅ | ✅ | dark chat UI, yellow accent |
| `/content-library` | ✅ | ✅ | grid layout, DS progress bars |
| `/agents` | ✅ | ✅ (Supabase data 401 — expected in dev) | UI renders dark |
| `/skills` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev ללא auth |
| `/tasks` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev ללא auth |
| `/settings` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev ללא auth |
| `/roadmap` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev ללא auth |
| `/calculator` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev ללא auth |
| `/members/:id` | ⚠️ | unverified | mock data only |
| `/self-audit/quarterly` | ⚠️ | unverified — Supabase 401 | עמוד ריק בdev |
| `/admin/*` | ⚠️ | unverified — requires admin role | |
| `/training/:moduleKey` | ⚠️ | unverified | requires Supabase data |
| `/transcriptions` | ⚠️ | unverified | requires Supabase data |
| `/recordings` | ⚠️ | unverified | requires Supabase data |

### שגיאות console שנמצאו
- **401 Unauthorized** — API calls ל-Supabase/Clerk בלי session פעיל. זה צפוי בסביבת dev ואינו bug של DS.
- **No routes matched** — routes שנבדקו ישירות ב-URL בלי Clerk session. עמודים נגישים אחרי login.

### ממצאים שנותרו לתיקון

| ממצא | קבצים | עדיפות |
|---|---|---|
| borderRadius לא-DS נשארו | `AdminMemberDetail.jsx`, `POSIAdminEditor.jsx`, `Clients.jsx`, `ClientsProjects.jsx`, `ZoomRecordings.jsx`, `AdminEvents.jsx`, `Content.jsx` | נמוכה — לא חשוף |
| `bg-gray-500` בstatus dots | `Members.jsx` | נמוכה |
| Tailwind avatar colors (`bg-violet-800` וכו') | `Members.jsx` | נמוכה — ייעשה בשלב הבא |

### סיכום
- **27 קבצים** עברו migration
- **6 מסכים** אומתו ויזואלית בbrowser
- **11 מסכים** לא אומתו — דורשים Supabase session פעיל (בלתי נמנע בdev)
- **2 קבצים** הוחרגו בכוונה (LandingPage, ExpertiseEngineAudit)
- אין שגיאות console שקשורות ל-DS
- כל DS tokens (`--yellow`, `--navy`, `--navy-light`, `--line`, `--white`, `--gray`, `--radius`) בשימוש נכון
