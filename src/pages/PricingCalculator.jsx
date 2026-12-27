// מחשבון הרווח האמיתי™: גרסת המערכת. ההצעות נשמרות על המשתמש (src/lib/calculatorQuotes.js).
import { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useUser } from '@clerk/clerk-react';
import { listQuotes, insertQuote, updateQuote, removeQuote, legacyQuotes, moveLegacyQuotes } from '../lib/calculatorQuotes.js';
import './PricingCalculator.css';

// ─── Design tokens ─────────────────────────────────────────────────────────────
const C = {
  accent:   '#FDD324',
  green:    '#63CC59',
  purple:   '#6366f1',
  red:      '#EF4F40',
  muted:    '#B4B5C6',
  surface:  'rgb(44,46,67)',
  elevated: 'rgb(38,40,60)',
  chrome:   'rgb(28,29,46)',
  border:   'rgba(255,255,255,0.10)',
  border2:  'rgba(255,255,255,0.22)',
};

const PERCENTS = ['עלות', 20, 30, 40, 50, 60, 70, 80, 90, 100, 150, 200];

const STAR_COLORS = {
  red:    { background: 'rgba(239,79,64,0.12)', borderColor: 'rgba(239,79,64,0.5)',   color: '#EF4F40' },
  yellow: { background: 'rgba(253,211,36,0.12)', borderColor: 'rgba(253,211,36,0.5)', color: '#FDD324' },
  green:  { background: 'rgba(99,204,89,0.12)',  borderColor: 'rgba(99,204,89,0.5)',  color: '#63CC59' },
};

const demandColor = (v) => v <= 3 ? 'red' : v <= 7 ? 'yellow' : 'green';

let _uid = 0;
const uid = () => ++_uid;
function fmt(n) { return '₪' + Math.round(n).toLocaleString('he-IL'); }
function n(v) { return parseFloat(String(v)) || 0; }

// Fills in whatever a quote is missing (quotes from the previous calculator have fewer fields)
// and gives rows new ids, so rows added later never share an id with a saved one.
function fromSaved(raw) {
  const d = raw || {};
  const rows = (list, fallback) => (Array.isArray(list) && list.length ? list.map((x) => ({ ...x, id: uid() })) : fallback());
  return {
    workRows: rows(d.workRows, defaultWorkRows), expRows: rows(d.expRows, defaultExpRows), selectedPct: d.selectedPct ?? null,
    qVals: { 1:0, 2:0, demand:0, busy:0, ...(d.qVals || {}) }, clientType: d.clientType || null,
    workingWith: d.workingWith || 'direct', // quotes from before this question were all priced as direct work
    budgetMode: d.budgetMode || 'no', quotedRangeMode: d.quotedRangeMode || 'no',
    budgetAmount: d.budgetAmount || '', rangeMin: d.rangeMin || '', rangeMax: d.rangeMax || '',
    feMonthlyHours: d.feMonthlyHours || '160', feRows: rows(d.feRows, defaultFeRows),
  };
}

function defaultWorkRows() {
  return [
    { id: uid(), name: 'מבצע הפרויקט', rate: '', hours: '', fixed: true,  tip: 'myWork' },
    { id: uid(), name: 'מנהל פרויקט', rate: '', hours: '', fixed: true,  tip: 'pm' },
    { id: uid(), name: '',              rate: '', hours: '', fixed: false, tip: null },
  ];
}
function defaultExpRows() {
  return [
    { id: uid(), name: '', amount: '' },
    { id: uid(), name: '', amount: '' },
    { id: uid(), name: '', amount: '' },
  ];
}
function defaultFeRows() {
  return [
    { id: uid(), name: 'מיסים',          amount: '' },
    { id: uid(), name: 'Adobe / Figma',   amount: '' },
    { id: uid(), name: 'מחשב / ציוד',    amount: '' },
    { id: uid(), name: 'משרד / שכירות',  amount: '' },
    { id: uid(), name: 'הוצאה נוספת',    amount: '' },
  ];
}

// ─── Recommendation engine ─────────────────────────────────────────────────────
function computeRec({ qVals, clientType, workingWith, budgetMode, quotedRangeMode, budgetAmount, rangeMin, rangeMax, buffer }) {
  const { 1: q1, 2: q2, demand: qDemand, busy: qBusy } = qVals;
  const hasAny = q1||q2||qDemand||qBusy||clientType;
  if (!hasAny) return null;

  const allAnswered = q1>0 && q2>0 && qDemand>0 && qBusy>0 && budgetMode && quotedRangeMode && clientType && workingWith;
  if (!allAnswered) return { incomplete: true };

  const bAmt = n(budgetAmount), rMin = n(rangeMin), rMax = n(rangeMax);
  const hasBudget      = budgetMode === 'yes' && bAmt > 0;
  const hasQuotedRange = quotedRangeMode === 'yes' && (rMin>0||rMax>0);

  // 1. Profit % from the answers. 5 on a slider is neutral; busy weighs most, then demand, then how much they want it.
  //    A subcontractor gets 20-40%: the supplier has to profit too, so the answers move it inside that range (only known prices go above).
  const isSub = workingWith === 'sub';
  const who = isSub ? 'הספק' : 'הלקוח';
  const tempBase = isSub ? { referral_good:40, inbound:30, referral_weak:20, new:20 } : { referral_good:60, inbound:40, referral_weak:30, new:20 };
  const k = (v) => v >= 5 ? (v-5)/5 : (v-5)/4; // 1 → -1, 5 → 0, 10 → 1
  const w = (v, up, down) => k(v) >= 0 ? k(v)*up : k(v)*down;
  const parts = {
    busy:   w(qBusy, 30, 12),
    demand: w(qDemand, 25, 11),
    both:   20 * Math.max(0, k(qBusy)) * Math.max(0, k(qDemand)), // busy and in demand together
    want:   -w(q1, 10, 15),
    fit:    -w(q2, 6, 10),
  };
  const raw = Object.values(parts).reduce((sum, x) => sum + (isSub ? 0.5 : 1) * x, tempBase[clientType]);
  const allSteps = PERCENTS.filter((p) => p !== 'עלות');
  let steps = isSub ? allSteps.filter((p) => p <= 40) : allSteps;
  const nearest = (x) => steps.reduce((a, b) => Math.abs(b-x) < Math.abs(a-x) ? b : a);
  const priceOf = (pct) => buffer * (1 + pct/100);
  const atMost  = (price) => steps.filter(p => priceOf(p) <= price + 1).pop() ?? steps[0];
  const atLeast = (price) => steps.find(p => priceOf(p) >= price - 1) ?? steps[steps.length-1];
  const shekel  = (x) => `₪${Math.round(x).toLocaleString()}`;

  let rec = Math.min(150, nearest(raw));
  const notes = [];

  // The explanation gives a conclusion, not a list of what was marked: first the client, then your own position.
  const strongClient = clientType === 'referral_good' || clientType === 'inbound';
  const clientLine = (isSub ? {
    referral_good: 'הספק כבר מכיר אתכם וסומך עליכם, לכן יש לכם יותר מקום לעמוד על המחיר.',
    inbound: 'הספק ראה את העבודות שלכם ופנה בעצמו, לכן יש לכם בסיס טוב לשיחה על מחיר.',
    referral_weak: 'הספק עוד לא מכיר אתכם מספיק, לכן קשה יותר לבקש ממנו מחיר גבוה.',
    new: 'הספק לא מכיר אתכם, לכן קשה יותר לבקש ממנו מחיר גבוה.',
  } : {
    referral_good: 'הלקוח כבר סומך עליכם, לכן יהיה לו קל יותר לקבל מחיר גבוה.',
    inbound: 'הלקוח ראה את העבודות שלכם והגיע מוכן, לכן יש לכם בסיס טוב לשיחה על מחיר.',
    referral_weak: 'הלקוח עוד לא מכיר אתכם מספיק, לכן קשה יותר לגבות מחיר גבוה, אבל שיחה טובה יכולה לשנות את זה.',
    new: 'הלקוח לא מכיר אתכם, לכן יש לכם פחות כוח לגבות מחיר גבוה, אבל שיחה טובה יכולה לשנות את זה.',
  })[clientType];
  const isHigh = (v) => v >= 7, isLow = (v) => v <= 4;
  // [does it push the price up?, the sentence]; the first match wins
  const [pushesUp, ownLine] =
    isHigh(qBusy) && isLow(q1)       ? [true,  'אתם עמוסים ולא חייבים את הפרויקט, לכן קחו אותו רק אם הוא באמת משתלם לכם.']
    : isLow(q1) && isLow(qBusy) && isLow(qDemand) ? [null, 'יש לכם זמן פנוי, אבל אתם לא חייבים את הפרויקט. סגרו אותו רק אם הוא משתלם לכם.']
    : isHigh(qBusy) && isHigh(qDemand) ? [true,  'אתם עמוסים ומבוקשים, לכן הפרויקט צריך להשתלם מאוד כדי להצדיק את הזמן שלכם.']
    : isHigh(qBusy)                 ? [true,  'הזמן שלכם כמעט מלא, לכן הפרויקט צריך להיות שווה את המקום שהוא תופס.']
    : isHigh(qDemand)               ? [true,  'יש לכם עוד פניות, לכן אפשר לעמוד על המחיר גם אם הלקוח מתלבט.']
    : isLow(q1)                     ? [true,  'אתם לא חייבים את הפרויקט, לכן אפשר לעמוד על המחיר ולוותר אם הוא לא משתלם.']
    : isLow(qBusy) && isLow(qDemand) ? [false, 'יש לכם זמן פנוי ומעט פניות, לכן עדיף מחיר שקל יותר לסגור, בלי לוותר על הרווח.']
    : isLow(qBusy)                  ? [false, 'יש לכם מקום לעוד פרויקט, לכן אפשר להתגמש קצת במחיר, בלי לוותר על הרווח.']
    : isLow(qDemand)                ? [false, 'אין כרגע הרבה פניות, לכן כדאי מחיר שקל יותר לסגור, בלי לוותר על הרווח.']
    : isLow(q2)                     ? [true,  'זה לא סוג הפרויקט שתרצו ממנו עוד, לכן קחו אותו רק במחיר שמשתלם לכם.']
    : q1 >= 8                      ? [null,  ''] // the note about fear of losing the client says it
    : isHigh(q1) || isHigh(q2)       ? [false, 'הפרויקט הזה טוב לכם, לכן אפשר להתגמש קצת במחיר כדי לקבל אותו.']
    :                                [null,  'אין לחץ לסגור וגם אין עומס, לכן אפשר להישאר קרוב להמלצה.'];
  const reason = [clientLine, ownLine && pushesUp !== null && pushesUp !== strongClient ? `מצד שני, ${ownLine}` : ownLine].filter(Boolean).join(' ');

  if (q1 >= 8) notes.push('אל תורידו מחיר מתוך פחד להפסיד את הפרויקט. הגמישות כבר בתוך ההמלצה.');

  // 2. A range the client already knows (said in a call, or fixed prices) is a promise: stay inside it, unless it leaves no profit.
  //    It can take a subcontractor above 40%: there is no reason to go below prices the supplier already knows.
  steps = allSteps;
  let floor = steps[0], ceil = steps[steps.length-1]; // the steps the known range allows
  let known = 0; // the top price the client already knows, when it binds
  if (hasQuotedRange && buffer>0) {
    const top = Math.max(rMin, rMax), bottom = rMin>0 && rMax>0 ? Math.min(rMin, rMax) : top;
    const calc = priceOf(rec);
    if (top < priceOf(steps[0])) {
      notes.push(`הטווח ש${who} מכיר ${top < buffer ? 'נמוך מהעלות שלכם' : 'כמעט לא משאיר לכם רווח'}. הישארו במחיר של ${shekel(calc)}, והוסיפו לידו אופציה מצומצמת יותר שקרובה לטווח.`);
    } else {
      known = top; ceil = atMost(top); floor = Math.min(ceil, atLeast(bottom));
      if (calc > top + 1) {
        rec = ceil;
        notes.push(`לפי החישוב המחיר היה ${shekel(calc)}, אבל ${who} כבר מכיר מחיר של עד ${shekel(top)}, ולכן ההמלצה בקצה העליון של הטווח. בפעם הבאה תנו טווח רחב יותר, ואם זה הטווח הקבוע שלכם, כדאי לעדכן אותו. כדאי גם לעבור שוב על החישוב ולבדוק אם אפשר לחסוך איפשהו.`);
      } else if (calc < bottom - 1) {
        rec = floor;
        notes.push(`${who} כבר מכיר מחיר שמתחיל ב־${shekel(bottom)}, אז אין סיבה לרדת מתחתיו.`);
      } else notes.push(`ההמלצה בתוך הטווח ש${who} מכיר.`);
    }
  }

  // The range around the recommendation: one step to each side, or the whole 20-40% for a subcontractor.
  const i = steps.indexOf(rec);
  const inSub = isSub && rec <= 40;
  let low = inSub ? 20 : steps[Math.max(0, i-1)], high = inSub ? 40 : steps[Math.min(steps.length-1, i+1)];

  // 3. The budget never moves the recommendation. It opens the range towards the budget: up to 10% above it, or down to it when it is a bit low.
  if (hasBudget && buffer>0) {
    const calc = priceOf(rec), toWho = isSub ? 'לספק' : 'ללקוח';
    if (bAmt >= calc - 1) {
      const up = Math.max(rec, Math.min(ceil, atMost(bAmt*1.1)));
      if (up > rec) {
        low = rec; high = up;
        notes.push(`${toWho} יש תקציב של ${shekel(bAmt)}, לכן יש לכם מקום לעלות. כל מחיר בין ${shekel(calc)} ל־${shekel(priceOf(up))} אפשרי כאן.${bAmt >= calc*1.25 ? ' עברו שוב על החישוב ועל הפרויקט, אולי משהו לא נלקח בחשבון.' : ''}`);
      } else {
        high = rec;
        notes.push(known && bAmt > known ? `${toWho} יש תקציב של ${shekel(bAmt)}, אבל הוא כבר מכיר מחיר של עד ${shekel(known)}, לכן נשארים בתוך הטווח.` : `התקציב של ${who} (${shekel(bAmt)}) מכסה את ההמלצה.`);
      }
    } else if (bAmt < calc*0.9 || priceOf(steps[0]) > bAmt + 1) {
      notes.push(`התקציב של ${who} (${shekel(bAmt)}) נמוך ${bAmt < buffer ? 'אפילו מהעלות שלכם' : 'מההמלצה'}. הישארו במחיר של ${shekel(calc)} והציגו אותו כאופציה הנכונה והמשתלמת ביותר, ולידו אופציה מצומצמת יותר שקרובה לתקציב.`);
    } else {
      low = atMost(bAmt); high = rec;
      notes.push(`התקציב של ${who} (${shekel(bAmt)}) קצת נמוך מההמלצה. התחילו מ־${shekel(calc)}, ואם צריך להתגמש, אל תרדו מתחת ל־${shekel(Math.max(priceOf(low), known ? priceOf(floor) : 0))}.`);
    }
  }
  low = Math.min(rec, Math.max(low, floor)); high = Math.max(rec, Math.min(high, ceil));

  if (inSub && high <= 40) notes.unshift('כקבלני משנה, טווח הרווח הוא 20% עד 40%, כי גם הספק צריך להרוויח מהפרויקט.');
  return { recPct: rec, low, high, reason, notes, rangeLabel: low === high ? (known ? `לפי הטווח ש${who} מכיר` : 'לפי התקציב') : `טווח מומלץ: ${low}% עד ${high}%` };
}

// ─── Shared sub-components ─────────────────────────────────────────────────────
const blockMinus = (e) => { if (e.key === '-' || e.key === '+' || e.key === 'e') e.preventDefault(); };
const noScroll   = (e) => e.currentTarget.blur();

function TipBox({ type }) {
  const [show, setShow] = useState(false);
  const btn = useRef(null);
  const [pos, setPos] = useState({ left: 0, width: 320, maxHeight: 400 });
  const tips = {
    production: { title: '🧾 איך מחשבים את עלות הייצור?', body: 'עלות הייצור היא כמה עולה לכם לבצע את הפרויקט, עוד לפני הרווח.\n\n**תפקיד:** כל מי שעובד על הפרויקט, כולל אתם.\n**שעות:** כמה שעות הוא יעבוד על הפרויקט, מההתחלה ועד המסירה.\n**מחיר לשעה:** כמה עולה שעת עבודה אחת שלו.\n\nלדוגמה: 40 שעות × ₪230 לשעה = ₪9,200.' },
    myWork: { title: '💡 מבצע הפרויקט', body: 'זה יכול להיות אתם, או מישהו שאתם שוכרים. בכל מקרה, זה לא משנה את השאלה שאתם צריכים לשאול:\n\n**״אם היינו צריכים להעביר את העבודה למישהו ברמה שלנו או מישהו מנוסה, כמה הוא היה גובה על זה?״**\n\nהמטרה זה לפעול כאילו אתם שוכרים מישהו, גם אם אתם אלה שמבצעים את העבודה.\n\nאנחנו לא רוצים להיות תלויים תמיד בזמן שלנו, ואנחנו רוצים להיות מוכנים לרגע שנצטרך להעביר עבודה. ככה תוכלו לשכור מישהו טוב, ולא להתפשר.\n\n**מחיר שעתי נקי. ללא תוספות של הוצאות.**' },
    pm: { title: '📋 מנהל פרויקט', body: '**חובה להוסיף שעות ניהול פרויקט, גם אם אתם עושים הכול לבד.**\n\nתחשבו כמה זמן תשקיעו על פגישות, שיחות, הודעות ותפעול, ואולי גם על שיחות עם מי שתשכרו לעבוד איתכם.\n\n**מחיר לשעה:** מנהל פרויקט גובה בדרך כלל יותר ממי שמבצע, אז קחו את זה בחשבון.\n\nרק ככה תהיו מכוסים אם תביאו מישהו שיעזור לכם.' },
    expenses: { title: '💸 אילו הוצאות להכניס כאן?', body: '**כל הוצאה נחשבת.** כאן מכניסים רק את ההוצאות של העסק ואת ההוצאות בזמן הפרויקט. בלי עובדים, אותם כבר הכנסתם בחלק הראשון.\n\n**הוצאות קבועות:** מה שהעסק משלם כל חודש, כמו מיסים ותוכנות. מוסיפים אותן בכפתור ״הוסיפו הוצאות קבועות״.\n\n**הוצאות חד פעמיות לפרויקט:** פונטים, אחסון, תמונות, נסיעות אם היו, וכל דבר אחר שקניתם לטובת הפרויקט.' },
    fixed: { title: '⚡ איך מחשבים הוצאות קבועות?', body: 'אלה הוצאות שהעסק משלם בכל חודש, גם בלי הפרויקט הזה, כמו מיסים ותוכנות. המחשבון לוקח מהן רק את החלק של הפרויקט, לפי השעות.\n\n**מה למלא:** כמה שעות אתם עובדים בחודש, וכמה עולה לכם כל הוצאה בחודש.\n\n**לדוגמה:** תוכנות ב־₪400 בחודש, 160 שעות עבודה בחודש ופרויקט של 40 שעות. החלק של הפרויקט הוא ₪100.' },
    temp: { title: '🌡️ איך יודעים מה הטמפרטורה?', body: 'תחשבו איך הלקוח הגיע אליכם ומה הוא כבר יודע עליכם.\n\n**רותח:** עבד איתכם בעבר, עוקב הרבה זמן ומכיר אתכם, או הגיע מהמלצה חזקה.\n**חם:** ראה את האתר/פרויקטים או את התוכן שלכם ופנה בעצמו.\n**פושר:** עוקב חדש, נחשף אליכם לאחרונה, הגיע דרך המלצה חלשה, הגיע מלקוח שעשיתם לו פרויקט בזול.\n**קר:** לא מכיר אתכם בכלל - הגיע דרך מודעה/במקרה.\n\nככל שהלקוח חם יותר, יש לנו יכולת לגבות יותר.' },
    tempSub: { title: '🌡️ איך יודעים מה הטמפרטורה?', body: 'כאן הכוונה לספק ששכר אתכם, לא ללקוח הקצה.\n\n**רותח:** כבר עבדתם יחד, או שהוא נותן לכם עבודה באופן קבוע.\n**חם:** ראה עבודות שלכם ופנה בעצמו.\n**פושר:** היכרות קצרה או המלצה חלשה.\n**קר:** לא מכיר אתכם בכלל.\n\nככל שהספק מכיר אתכם יותר, אפשר להתקרב ל־40%.' },
    working: { title: '⚖️ לקוח ישיר או ספק, ולמה זה חשוב?', body: '**לקוח ישיר:** הלקוח שכר אתכם, ואתם עובדים מולו לאורך כל הפרויקט.\n\n**ספק:** מישהו אחר שכר אתכם לבצע את העבודה, כמו סטודיו או משרד פרסום, והוא זה שמתנהל מול הלקוח.\n\n**למה זה חשוב?** ככל שלוקחים פחות סיכון, המחיר שאפשר לגבות נמוך יותר.\n\nכשאתם עובדים מול לקוח ישיר, כל הסיכון עליכם. כשאתם עובדים מול ספק, אם משהו קורה, הוא סופג את זה. לכן המחיר שלכם יהיה נמוך יותר, כי גם הספק גוזר קופון.' },
    budget: { title: '💰 מתי לסמן ״כן״?', body: 'רק אם שיתפו איתכם את התקציב. אם אתם מנחשים, סמנו ״לא״.\n\n**התקציב גבוה מההמלצה:** ההמלצה נשארת, והטווח נפתח עד לתקציב ואפילו טיפה מעליו. ככה אתם יודעים כמה מקום יש לכם לעלות.\n\n**התקציב נמוך מדי:** ההמלצה נשארת, והמחשבון יציע להוסיף אופציה מצומצמת יותר.\n\nתקציב נמוך מהעלות שלכם הוא סימן לצמצם את הפרויקט, לא את הרווח.' },
    range: { title: '💬 איזה טווח להכניס?', body: '**נתתם טווח:** מה שאמרתם בשיחה או בהודעה. למשל: ״פרויקט כזה נע בין ₪12,000 ל־₪16,000״.\n\n**יש טווח קבוע:** מי ששכר אתכם כבר מכיר את המחירים שלכם, למשל ספק או לקוח שעבדתם איתו.\n\nאם הוא לא מכיר שום מחיר, סמנו ״לא״.\n\n**מה קורה כשממלאים:** ההמלצה נשארת בתוך הטווח, כדי שהמחיר הסופי לא יפתיע. אם הטווח לא מכסה את העלות שלכם, המחשבון יתריע.' },
    percent: { title: '📊 איזה אחוז לבחור?', body: 'האחוז הוא הרווח הנקי שהולך ישירות לעסק, אחרי שכיסינו את עלות ייצור הפרויקט וההוצאות.\n\nזה הרווח שיצטבר בחשבון העסקי וייתן לכם את האופציה לשלם על מחשב חדש, ציוד שהתקלקל, קורס או ליווי שאתם משקיעים עליו, או כל הוצאה עסקית אחרת. ככה אתם לעולם לא תמשכו מהכסף האישי שלכם ושל המשפחה שלכם.\n\n**ירוק:** ההמלצה המדויקת | **צהוב:** בתוך הטווח | **אדום:** לא מומלץ | **מחיר עלות:** ללא רווח. למקרים חריגים.' },
    final: { title: '🏁 מה עושים עם המחיר הזה?', body: 'זה המחיר הסופי ללקוח. ללא מע״מ כמובן.\nלעולם אל תשלחו ללקוח את החישוב. הוא קונה פתרון לבעיה שלו, לא שעות.\n\n**המחיר נראה לכם גבוה?** כנראה שעד היום תמחרתם לא נכון, וזה בסדר.\nבמקום להיכנס לפאניקה ולהוריד במחיר, תנסו להבין איך לגבות סכומים כאלה ולשמוע ״שלח לי חשבונית״.\n\nככה בונים סטודיו רווחי באמת.' },
  };
  const t = tips[type];

  // tap outside, Escape or scrolling closes it
  useEffect(() => {
    if (!show) return;
    const close = (e) => { if (!(e.target instanceof Node && (btn.current?.contains(e.target) || (e.target instanceof Element && e.target.closest('[role=tooltip]'))))) setShow(false); };
    const esc = (e) => { if (e.key === 'Escape') setShow(false); };
    const hide = (e) => { if (!(e.target instanceof Element && e.target.closest('[role=tooltip]'))) setShow(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc); window.addEventListener('scroll', hide, { passive: true, capture: true }); // capture: the page scrolls inside <main>
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', hide, { capture: true }); };
  }, [show]);

  if (!t) return null;
  // drawn on the body, so tables can't cut it off, and kept inside the screen
  function open() {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    const width = Math.min(340, window.innerWidth - 32);
    const below = window.innerHeight - b.bottom, up = b.top > below; // opens to the side with more room
    setPos({ width, ...(up ? { bottom: below + b.height + 10 } : { top: b.bottom + 10 }), maxHeight: Math.max(b.top, below) - 26, left: Math.min(Math.max(16, b.right - width), window.innerWidth - width - 16) });
    setShow(true);
  }
  return (
    <span style={{ display:'inline-flex', alignItems:'center' }}>
      <button ref={btn} type="button" aria-label={`הסבר: ${t.title.replace(/^\S+\s/, '')}`} aria-expanded={show}
        onPointerEnter={e=>{ if (e.pointerType==='mouse') open(); }} onPointerLeave={e=>{ if (e.pointerType==='mouse') setShow(false); }}
        onClick={()=>{ if (show && !window.matchMedia('(hover: hover)').matches) setShow(false); else open(); }}
        className="pc-tip-btn" style={{ width:20, height:20, padding:0, borderRadius:'50%', color:C.accent, fontSize:'0.8125rem', fontWeight:400, cursor:'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginRight:6, lineHeight:1 }}>?</button>
      {show && createPortal(
        <div role="tooltip" dir="rtl" style={{ position:'fixed', ...pos, overflowY:'auto', background:C.surface, border:'1px solid rgba(253,211,36,0.3)', borderRadius:8, padding:'18px 20px', zIndex:400, boxShadow:'0 8px 24px rgba(0,0,0,0.4)', textAlign:'right'}}>
          <div style={{ fontSize:'1.0625rem', fontWeight:600, color:C.accent, marginBottom:10, lineHeight:1.35 }}>{t.title}</div>
          <div style={{ fontSize:'1rem', color:'rgba(255,255,255,0.88)', lineHeight:1.6, whiteSpace:'pre-line', textWrap:'pretty' }}>
            {t.body.split('**').map((part, k) => k % 2 ? <strong key={k} style={{ color:'white', fontWeight:600 }}>{part}</strong> : part)}
          </div>
        </div>, document.body)}
    </span>
  );
}

function NumberInput({ value, onChange, placeholder='0', width=70, label, sign='₪' }) {
  // a <label>, so a tap anywhere in the box lands in the field
  return (
    <label className="pc-num-in" style={{ display:'inline-flex', alignItems:'center', gap:3, background:C.elevated, border:`1px solid ${C.border2}`, borderRadius:8, padding:'5px 8px' }}>
      {sign && <span style={{ fontSize:'0.9375rem', color:C.accent, fontWeight:600, flexShrink:0 }}>{sign}</span>}
      <input type="number" inputMode="decimal" enterKeyHint="next" min="0" value={value} aria-label={label}
        onChange={e => onChange(String(Math.max(0, parseFloat(e.target.value) || 0) || ''))}
        onKeyDown={blockMinus} onWheel={noScroll} placeholder={placeholder}
        style={{ width, background:'transparent', border:'none', fontSize:'1.0625rem', color:'rgba(255,255,255,0.92)', textAlign:'center', outline:'none' }} />
    </label>
  );
}

// Fast typing: Enter goes to the next field, and a number typed into an empty field moves on by itself
// after a short pause. Going back to fix a field never jumps.
function useFieldFlow() {
  const timer = useRef(null);
  const fresh = useRef(false);
  const stop = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => stop, []);
  const fieldsAfter = (root, el) => {
    const all = [...root.querySelectorAll('input')];
    return all.slice(all.indexOf(el) + 1);
  };
  return {
    onFocus: (e) => { stop(); fresh.current = e.target instanceof HTMLInputElement && e.target.value === ''; },
    onBlur: stop,
    onInput: (e) => {
      stop();
      const el = e.target, root = e.currentTarget;
      if (!(el instanceof HTMLInputElement) || el.type !== 'number' || !fresh.current || !(parseFloat(el.value) > 0)) return;
      const digits = el.value.length;
      timer.current = setTimeout(() => {
        if (document.activeElement !== el) return;
        // next empty field; an extra role without a name is skipped, it is optional
        fieldsAfter(root, el).find(f => f.value === '' && !f.closest('tr[data-unnamed]'))?.focus();
      }, digits >= 3 ? 900 : digits === 2 ? 1200 : 1900);
    },
    onKeyDown: (e) => {
      if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault(); stop();
      const next = fieldsAfter(e.currentTarget, e.target)[0];
      if (next) next.focus(); else e.target.blur();
    },
  };
}

function StepHeader({ number, title, subtitle, done }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:16, marginTop:8 }}>
      <div style={{ width:36, height:36, borderRadius:'50%', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', background: done ? 'rgba(99,204,89,0.15)' : 'rgba(253,211,36,0.12)', border: `2px solid ${done ? C.green : 'rgba(253,211,36,0.4)'}`, fontSize:'1.0625rem', fontWeight:600, color: done ? C.green : C.accent, transition:'all 0.3s' }}>
        {done ? '✓' : number}
      </div>
      <div>
        <div className="pc-d" style={{ fontSize:'1.375rem', fontWeight:600, color:'white', lineHeight:1.2 }}>{title}</div>
        {subtitle && <div style={{ fontSize:'0.9375rem', color:C.muted, marginTop:4 }}>{subtitle}</div>}
      </div>
    </div>
  );
}

function OptionCards({ title, tip, sub, columns, value, onChange, options }) {
  return (
    <div style={{ gridColumn:'1 / -1', display:'flex', flexDirection:'column', gap:10, background:C.elevated, borderRadius:8, padding:16 }}>
      <div style={{ fontSize:'1rem', fontWeight:600, color:'rgba(255,255,255,0.9)' }}>{title} <TipBox type={tip} /></div>
      <div style={{ fontSize:'0.9375rem', color:C.muted, marginTop:-6 }}>{sub}</div>
      <div className={columns}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" aria-pressed={on} className="temp-btn-r" style={on ? { borderColor:C.accent, boxShadow:`inset 0 0 0 1px ${C.accent}`, background:'rgba(253,211,36,0.08)' } : {}} onClick={() => onChange(on ? null : o.value)}>
              <span style={{ fontSize:'1.1875rem', lineHeight:1.2, fontWeight:600, color: on ? C.accent : 'rgba(255,255,255,0.95)' }}>{o.label}</span>
              <div style={{ fontSize:'0.9375rem', color:C.muted, lineHeight:1.4, textWrap:'balance' }}>{o.desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function PricingCalculator() {
  const { user } = useUser();
  const userId = user?.id;
  const [workRows,  setWorkRows]  = useState(defaultWorkRows);
  const [expRows,   setExpRows]   = useState(defaultExpRows);
  const [selectedPct, setSelectedPct] = useState(null);
  const [qVals, setQVals]         = useState({ 1:0, 2:0, demand:0, busy:0 });
  const [clientType, setClientType] = useState(null);
  const [workingWith, setWorkingWith] = useState('direct'); // always one of the two: direct | sub (hired by a supplier who runs the end client)
  const [budgetMode, setBudgetMode] = useState('no'); // most clients say nothing, so "no" is marked from the start
  const [quotedRangeMode, setQuotedRangeMode] = useState('no');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [rangeMin, setRangeMin]   = useState('');
  const [rangeMax, setRangeMax]   = useState('');
  const [showFeModal, setShowFeModal] = useState(false);
  const [feMonthlyHours, setFeMonthlyHours] = useState('160');
  const [feRows, setFeRows]       = useState(defaultFeRows);
  const priceRef = useRef(null);
  const fieldFlow = useFieldFlow();
  const pageRef = useRef(null);
  const [quotes, setQuotes]       = useState([]);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | error
  const [busy, setBusy]           = useState(false);
  const [legacy, setLegacy]       = useState(legacyQuotes); // quotes the previous calculator kept in this browser
  const [current, setCurrent]     = useState(null);
  const [quotesView, setQuotesView] = useState(null);
  const [quoteName, setQuoteName] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const [saveMsg, setSaveMsg]     = useState(null);

  const isSub = workingWith === 'sub';
  // The supplier is the project manager, so that row is hidden and not counted. It stays in workRows in case they switch back.
  const activeRows = isSub ? workRows.filter(r => r.tip !== 'pm') : workRows;
  const totalWork  = activeRows.reduce((s,r)=>s+n(r.rate)*n(r.hours), 0);
  const totalHours = activeRows.reduce((s,r)=>s+n(r.hours), 0);
  const totalExp   = expRows.reduce((s,r)=>s+n(r.amount), 0);
  const buffer     = (totalWork + totalExp) * 1.1;
  const finalPct   = selectedPct === 'עלות' ? 0 : (selectedPct||0);
  const finalProfit = buffer * finalPct / 100;
  const finalPrice  = buffer + finalProfit;

  const rec = useMemo(() => computeRec({ qVals, clientType, workingWith, budgetMode, quotedRangeMode, budgetAmount, rangeMin, rangeMax, buffer }),
    [qVals, clientType, workingWith, budgetMode, quotedRangeMode, budgetAmount, rangeMin, rangeMax, buffer]);

  const progressPct = useMemo(() => {
    let done = 0;
    if (qVals[1]>0) done++; if (qVals[2]>0) done++; if (qVals['demand']>0) done++; if (qVals['busy']>0) done++;
    if (clientType) done++;
    return Math.round((done/5)*100); // budget and range start on "no", so they are never missing
  }, [qVals, clientType]);

  const completionTracked = useRef(false);
  useEffect(() => {
    if (selectedPct !== null && buffer > 0 && !completionTracked.current) {
      completionTracked.current = true;
      // stop at the final price
      setTimeout(() => priceRef.current?.scrollIntoView({ behavior:'smooth', block:'start' }), 400);
    }
  }, [selectedPct, buffer]);

  function pillColor(pct) {
    if (!rec || rec.incomplete || !('low' in rec) || rec.low == null) return null;
    if (pct === rec.recPct) return 'green';
    if (typeof pct === 'number' && pct >= rec.low && pct <= rec.high) return 'yellow';
    return 'red';
  }
  function updateWorkRow(id, field, val) { setWorkRows(rows => rows.map(r => r.id===id ? {...r,[field]:val} : r)); }
  function updateExpRow(id, field, val)  { setExpRows(rows => rows.map(r => r.id===id ? {...r,[field]:val} : r)); }
  function setQ(q, v) { setQVals(prev => ({ ...prev, [q]: v })); }

  const feProjectHours = totalHours;
  function applyFixedExp() {
    const mh = n(feMonthlyHours)||160;
    if (feProjectHours<=0||mh<=0) return;
    const ratio = feProjectHours/mh;
    const toAdd = feRows.filter(r=>r.name.trim()&&n(r.amount)>0).map(r=>({ id:uid(), name:`${r.name} (יחסי)`, amount: String(Math.round(n(r.amount)*ratio)) }));
    if (toAdd.length>0) setExpRows(rows=>[...rows,...toAdd]);
    setShowFeModal(false);
  }

  const quoteData = { workRows, expRows, selectedPct, qVals, clientType, workingWith, budgetMode, quotedRangeMode, budgetAmount, rangeMin, rangeMax, feMonthlyHours, feRows };
  const currentQuote = current ? quotes.find(q => q.id === current.id) : undefined;
  const hasWork = buffer > 0 || !!clientType || workingWith !== 'direct' || Object.values(qVals).some(v => v > 0);
  const unsaved = current ? JSON.stringify(quoteData) !== current.snap : hasWork;

  useEffect(() => {
    if (!saveMsg) return;
    const t = setTimeout(() => setSaveMsg(null), 3500);
    return () => clearTimeout(t);
  }, [saveMsg]);

  async function loadQuotes() {
    if (!userId) return;
    setLoadState('loading');
    try { setQuotes(await listQuotes(userId)); setLoadState('ready'); }
    catch (e) { console.error('[calculator] load quotes', e); setLoadState('error'); }
  }
  useEffect(() => { loadQuotes(); }, [userId]); // eslint-disable-line

  async function saveQuote(name, id) {
    if (busy || !userId) return;
    const snap = JSON.stringify(quoteData); // what is saved now; edits made while saving stay marked as unsaved
    const fields = { name: name.trim() || 'הצעה בלי שם', price: selectedPct !== null && buffer > 0 ? finalPrice : null, data: quoteData };
    setBusy(true);
    try {
      const quote = id ? await updateQuote(userId, id, fields) : await insertQuote(userId, fields);
      setQuotes(list => [quote, ...list.filter(q => q.id !== quote.id)]);
      setCurrent({ id: quote.id, snap }); setQuotesView(null);
      setSaveMsg({ ok:true, text:`״${quote.name}״ נשמרה` });
    } catch (e) {
      console.error('[calculator] save quote', e);
      setSaveMsg({ ok:false, text:'השמירה לא הצליחה. ההצעה עדיין פתוחה כאן, נסו לשמור שוב.' });
    } finally { setBusy(false); }
  }
  function onSaveClick() {
    if (currentQuote) saveQuote(currentQuote.name, currentQuote.id);
    else { setQuoteName(''); setQuotesView('save'); }
  }
  function openQuote(q) {
    const d = fromSaved(q.data);
    completionTracked.current = true; // no jump to the price when a finished quote opens
    setWorkRows(d.workRows); setExpRows(d.expRows); setSelectedPct(d.selectedPct); setQVals(d.qVals); setClientType(d.clientType); setWorkingWith(d.workingWith);
    setBudgetMode(d.budgetMode); setQuotedRangeMode(d.quotedRangeMode); setBudgetAmount(d.budgetAmount); setRangeMin(d.rangeMin); setRangeMax(d.rangeMax);
    setFeMonthlyHours(d.feMonthlyHours); setFeRows(d.feRows);
    setCurrent({ id: q.id, snap: JSON.stringify(d) }); setQuotesView(null); setConfirmId(null);
    pageRef.current?.scrollIntoView({ block:'start' });
  }
  async function deleteQuote(id) {
    if (busy) return;
    setBusy(true);
    try {
      await removeQuote(userId, id);
      setQuotes(list => list.filter(q => q.id !== id));
      if (current?.id === id) setCurrent(null);
    } catch (e) {
      console.error('[calculator] delete quote', e);
      setSaveMsg({ ok:false, text:'המחיקה לא הצליחה. נסו שוב.' });
    } finally { setBusy(false); setConfirmId(null); }
  }
  async function moveOldQuotes() {
    if (busy || !userId) return;
    setBusy(true);
    try {
      await moveLegacyQuotes(userId, legacy);
      setLegacy([]);
      await loadQuotes();
      setSaveMsg({ ok:true, text:'ההצעות הקודמות עברו לחשבון שלכם' });
    } catch (e) {
      console.error('[calculator] move old quotes', e);
      setSaveMsg({ ok:false, text:'ההעברה לא הצליחה. ההצעות הקודמות עדיין בדפדפן, נסו שוב.' });
    } finally { setBusy(false); }
  }

  function resetAll() {
    if (current && unsaved && !window.confirm('יש שינויים שלא נשמרו. להתחיל הצעה חדשה בכל זאת?')) return;
    setCurrent(null);
    setWorkRows(defaultWorkRows()); setExpRows(defaultExpRows()); setSelectedPct(null);
    setQVals({1:0,2:0,demand:0,busy:0}); setClientType(null); setWorkingWith('direct'); setBudgetMode('no');
    setQuotedRangeMode('no'); setBudgetAmount(''); setRangeMin(''); setRangeMax('');
    completionTracked.current = false;
  }

  const cardStyle = { minWidth:0, background:C.surface, border:`1px solid ${C.border}`, borderRadius:10, padding:24 };
  const inputStyle = { background:C.elevated, border:`1px solid ${C.border2}`, borderRadius:8, padding:'7px 10px', fontSize:'1.0625rem', color:'rgba(255,255,255,0.92)', outline:'none', width:'100%', boxSizing:'border-box' };
  const btnPrimary = { padding:'9px 20px', borderRadius:8, background:C.accent, color:C.chrome, fontSize:'1rem', fontWeight:600, border:'none', cursor:'pointer' };
  const btnGhost   = { padding:'9px 20px', borderRadius:8, background:C.elevated, color:'rgba(255,255,255,0.85)', fontSize:'1rem', fontWeight:400, border:`1px solid ${C.border2}`, cursor:'pointer' };

  const recBarLeft  = rec && !rec.incomplete && 'low' in rec && rec.low != null ? ((rec.low-20)/(200-20)*100).toFixed(1) : '0';
  const recBarWidth = rec && !rec.incomplete && 'low' in rec && rec.low != null && 'high' in rec && rec.high != null ? ((rec.high-rec.low)/(200-20)*100).toFixed(1) : '0';

  return (
    <div ref={pageRef} className="pc-calc" style={{ scrollMarginTop:24 }}>
      <div className="pc-calc-in" style={{ maxWidth:1100, margin:'0 auto', paddingBottom:40 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:28, flexWrap:'wrap', gap:12 }}>
          <h1 style={{ fontSize:'2rem', color:'white', margin:0, fontWeight:600 }}>מחשבון הרווח האמיתי™</h1>
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <button type="button" onClick={()=>{ setConfirmId(null); setQuotesView('list'); }} style={btnGhost}>ההצעות שלי{quotes.length > 0 ? ` (${quotes.length})` : ''}</button>
            <button type="button" onClick={resetAll} style={btnGhost}>{current ? 'הצעה חדשה' : 'איפוס'}</button>
            <button type="button" onClick={onSaveClick} disabled={!hasWork || busy} style={{ ...btnPrimary, ...(hasWork && !busy ? {} : { opacity:0.4, cursor:'not-allowed' }) }}>{busy ? 'רגע…' : currentQuote ? 'שמירת שינויים' : 'שמירה'}</button>
          </div>
        </div>
        <div role="status" style={{ marginTop:-16, marginBottom: saveMsg || currentQuote ? 20 : 0, fontSize:'0.9375rem', lineHeight:1.5, color: saveMsg ? (saveMsg.ok ? C.green : C.red) : C.muted }}>
          {saveMsg ? saveMsg.text : currentQuote ? `${currentQuote.name}${unsaved ? ' · יש שינויים שלא נשמרו' : ''}` : ''}
        </div>

        <div style={{ marginBottom:28 }}>
          <OptionCards title="מול מי אתם עובדים בפרויקט הזה?" tip="working" sub="מתחילים מכאן, כי זה משנה את החישוב בהמשך" columns="cr-two" value={workingWith} onChange={v => v && setWorkingWith(v)} options={[
            { value:'direct', label:'ישירות מול הלקוח', desc:'הלקוח שכר אתכם ואתם מנהלים מולו את הפרויקט' },
            { value:'sub',    label:'כקבלני משנה',      desc:'ספק שכר אתכם, והוא מתנהל מול לקוח הקצה' },
          ]} />
        </div>

        {/* Step 1 */}
        <StepHeader number="1" title="עלות הפרויקט" subtitle="הוסיפו תפקידים, שעות והוצאות — המחשבון יחשב את עלות הבסיס" done={buffer > 0} />
        <div className="cr-halves" style={{ marginBottom:0 }} {...fieldFlow}>
          <div style={cardStyle}>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
              <div style={{ fontSize:'1.1875rem', fontWeight:600, color:'white' }}>חישוב עלות ייצור הפרויקט</div>
              <TipBox type="production" />
            </div>
            <div style={{ fontSize:'1rem', color:C.muted, marginBottom:20, textWrap:'balance' }}>{isSub ? 'הספק הוא מנהל הפרויקט, לכן אין כאן שעות ניהול' : 'ערכו את האנשים שיהיו מעורבים בפרויקט'}</div>
            <div style={{ overflowX:'auto', WebkitOverflowScrolling:'touch' }}>
              <table className="pc-work" style={{ width:'100%', borderCollapse:'collapse' }}>
                <thead><tr>{['תפקיד','שעות','מחיר לשעה','סה"כ',''].map((h,i)=>(
                  <th key={i} style={{ fontSize:'0.9375rem', fontWeight:600, color:C.muted, textAlign:i===0?'right':'center', padding:'0 6px 12px', borderBottom:`1px solid ${C.border}`, textTransform:'uppercase', letterSpacing:'0.04em' }}>{h}</th>
                ))}</tr></thead>
                <tbody>{activeRows.map(row=>{
                  const subtotal = n(row.rate)*n(row.hours);
                  return (<tr key={row.id} className={row.fixed ? undefined : 'pc-extra'} data-unnamed={!row.fixed && !row.name ? '' : undefined}>
                    <td style={{ padding:'8px 0', borderBottom:`1px solid ${C.border}`, textAlign:'right' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:6, padding:'0 4px' }}>
                        {row.fixed
                          ? <span style={{ fontSize:'1rem', color:'rgba(255,255,255,0.9)', fontWeight:400 }}>{row.name}</span>
                          : <input type="text" value={row.name} onChange={e=>updateWorkRow(row.id,'name',e.target.value)} placeholder="שם תפקיד" enterKeyHint="next" className="pc-name-in" />}
                        {row.tip && <TipBox type={row.tip} />}
                      </div>
                    </td>
                    <td data-l="שעות" style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center' }}>
                      <NumberInput value={row.hours} onChange={v=>updateWorkRow(row.id,'hours',v)} label={`שעות, ${row.name || 'תפקיד'}`} sign="" />
                    </td>
                    <td data-l="מחיר לשעה" style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center' }}>
                      <NumberInput value={row.rate} onChange={v=>updateWorkRow(row.id,'rate',v)} label={`מחיר לשעה, ${row.name || 'תפקיד'}`} />
                    </td>
                    <td data-l='סה"כ' style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center', color:C.accent, fontWeight:600, fontSize:'1rem' }}>{fmt(subtotal)}</td>
                    <td style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center' }}>
                      {!row.fixed && <button className="del-btn-r" type="button" onClick={()=>setWorkRows(rows=>rows.filter(r=>r.id!==row.id))}>×</button>}
                    </td>
                  </tr>);
                })}</tbody>
                <tfoot><tr>
                  <td style={{ padding:'12px 6px', color:C.muted, fontWeight:600, fontSize:'1rem' }}>סה&quot;כ</td>
                  <td style={{ padding:'12px 6px', textAlign:'center', fontWeight:600, color:C.accent, borderTop:`1px solid ${C.border2}` }}>{Math.round(totalHours)}<span className="pc-only-phone"> שעות</span></td><td style={{ borderTop:`1px solid ${C.border2}` }}></td>
                  <td style={{ padding:'12px 6px', textAlign:'center', fontWeight:600, color:C.accent, borderTop:`1px solid ${C.border2}`, fontSize:'1.125rem' }}>{fmt(totalWork)}</td>
                  <td style={{ borderTop:`1px solid ${C.border2}` }}></td>
                </tr></tfoot>
              </table>
            </div>
            {buffer === 0 && <div style={{ marginTop:14, padding:'12px 16px', borderRadius:8, background:'rgba(253,211,36,0.05)', border:'1px dashed rgba(253,211,36,0.2)', fontSize:'0.9375rem', color:C.muted, lineHeight:1.6 }}>💡 התחילו עם <strong style={{ color:'rgba(253,211,36,0.7)', fontWeight:600 }}>שעות × מחיר לשעה</strong> עבור כל תפקיד</div>}
            <button type="button" className="add-row-r" onClick={()=>setWorkRows(rows=>[...rows,{id:uid(),name:'',rate:'',hours:'',fixed:false,tip:null}])}><span style={{fontSize:'1.25rem'}}>+</span> הוסיפו תפקיד</button>
          </div>

          <div style={cardStyle}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10, marginBottom:4 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, whiteSpace:'nowrap' }}>
                <div style={{ fontSize:'1.1875rem', fontWeight:600, color:'white' }}>הוצאות לפרויקט</div>
                <TipBox type="expenses" />
              </div>
              <button type="button" onClick={()=>setShowFeModal(true)} style={{ ...btnGhost, fontSize:'0.875rem', padding:'6px 14px' }}>💰 הוסיפו הוצאות קבועות</button>
            </div>
            <div style={{ fontSize:'1rem', color:C.muted, marginBottom:20 }}>הוסיפו הוצאות ייעודיות לפרויקט</div>
            <div style={{ overflowX:'auto', WebkitOverflowScrolling:'touch' }}>
              <table className="pc-exp" style={{ width:'100%', borderCollapse:'collapse' }}>
                <thead><tr>{['סוג הוצאה','סכום ₪',''].map((h,i)=>(
                  <th key={i} style={{ fontSize:'0.9375rem', fontWeight:600, color:C.muted, textAlign:i===0?'right':'center', padding:'0 6px 12px', borderBottom:`1px solid ${C.border}`, textTransform:'uppercase', letterSpacing:'0.04em' }}>{h}</th>
                ))}</tr></thead>
                <tbody>{expRows.map(row=>(
                  <tr key={row.id}>
                    <td style={{ padding:'8px 0', borderBottom:`1px solid ${C.border}` }}>
                      <input type="text" value={row.name} onChange={e=>updateExpRow(row.id,'name',e.target.value)} placeholder="סוג הוצאה" enterKeyHint="next" className="pc-name-in" />
                    </td>
                    <td style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center' }}>
                      <NumberInput value={row.amount} onChange={v=>updateExpRow(row.id,'amount',v)} label={`סכום, ${row.name || 'הוצאה'}`} />
                    </td>
                    <td style={{ padding:'8px 6px', borderBottom:`1px solid ${C.border}`, textAlign:'center' }}>
                      <button className="del-btn-r" type="button" onClick={()=>setExpRows(rows=>rows.filter(r=>r.id!==row.id))}>×</button>
                    </td>
                  </tr>
                ))}</tbody>
                <tfoot><tr>
                  <td style={{ padding:'12px 6px', color:C.muted, fontWeight:600, fontSize:'1rem' }}>סה&quot;כ הוצאות</td>
                  <td style={{ padding:'12px 6px', textAlign:'center', fontWeight:600, color:C.accent, borderTop:`1px solid ${C.border2}`, fontSize:'1.125rem' }}>{fmt(totalExp)}</td>
                  <td style={{ borderTop:`1px solid ${C.border2}` }}></td>
                </tr></tfoot>
              </table>
            </div>
            {totalExp === 0 && <div style={{ marginTop:10, fontSize:'0.875rem', color:'rgba(239,79,64,0.75)' }}>⚠️ חובה להוסיף לפחות הוצאה אחת</div>}
            <button type="button" className="add-row-r" onClick={()=>setExpRows(rows=>[...rows,{id:uid(),name:'',amount:''}])}><span style={{fontSize:'1.25rem'}}>+</span> הוסיפו הוצאה</button>
          </div>
        </div>

        <div className="pc-sum" style={{ marginTop:12, marginBottom:16, background:'rgba(99,102,241,0.08)', border:'1px solid rgba(99,102,241,0.25)', borderRadius:10, padding:'20px 24px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:24, textAlign:'right' }}>
          <div>
            <div style={{ fontSize:'1.125rem', color:C.purple, fontWeight:600 }}>עלות פרויקט + 10% מקום לטעויות</div>
            <div style={{ fontSize:'0.9375rem', color:C.muted, lineHeight:1.5, marginTop:6, textWrap:'balance' }}>אף פעם החישוב לא מדויק, תמיד יש חריגות או הערכה לא נכונה. ה־10% נועד לחפות על זה.</div>
          </div>
          <div className="pc-d" style={{ fontSize:'2.75rem', fontWeight:600, color:C.purple, letterSpacing:-1 }}>{fmt(buffer)}</div>
        </div>

        {/* Step 2 */}
        <StepHeader number="2" title="עוזר המלצת רווח" subtitle="ענו על השאלות — נחשב בשבילכם את אחוז הרווח האופטימלי" done={!!(rec && !rec.incomplete)} />
        <div style={{ ...cardStyle, marginBottom:16 }}>
          <div style={{ fontSize:'1.1875rem', fontWeight:600, color:'white', marginBottom:4 }}>🎯 עוזר המלצת רווח</div>
          <div style={{ fontSize:'1rem', color:C.muted, marginBottom:16 }}>ענו על השאלות ונמליץ לכם על אחוז רווח מתאים</div>
          <div style={{ height:3, background:C.border, borderRadius:2, marginBottom:20, overflow:'hidden' }}>
            <div style={{ height:'100%', borderRadius:2, background:`linear-gradient(to left,${C.green},${C.accent})`, width:`${progressPct}%`, transition:'width 0.4s cubic-bezier(0.22,1,0.36,1)' }} />
          </div>
          <div className="cr-sliders">
            {([
              { key:'1',     label:'עד כמה אתם רוצים את הפרויקט הזה?', minLabel:'בכלל לא רוצים', maxLabel:'מאוד רוצים' },
              { key:'busy',  label:'עד כמה אתם עמוסים עכשיו בפרויקטים/בחיים?', minLabel:'פנויים לגמרי', maxLabel:'עמוסים מאוד' },
              { key:'demand',label:'עד כמה אתם מבוקשים עכשיו? (לידים ופניות)', minLabel:'בכלל לא מבוקשים', maxLabel:'מבוקשים מאוד' },
              { key:'2',     label:'עד כמה הפרויקט הזה הוא פרויקט שתרצו ממנו עוד?', minLabel:'בכלל לא', maxLabel:'מאוד' },
            ] ).map(({key,label,minLabel,maxLabel})=>{
              const val = qVals[key] || 0;
              const sliderColor = val > 0 ? STAR_COLORS.yellow.borderColor : 'rgba(255,255,255,0.25)';
              const fillPct = ((val - 1) / 9) * 100;
              return (
                <div key={key} style={{ display:'flex', flexDirection:'column', gap:10, background:C.elevated, borderRadius:8, padding:'14px 16px' }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:10 }}>
                    <div style={{ fontSize:'0.9375rem', fontWeight:600, color:'rgba(255,255,255,0.88)', lineHeight:1.4, textWrap:'balance' }}>{label}</div>
                    <div style={{ minWidth:38, height:38, borderRadius:8, flexShrink:0, background: val > 0 ? C.accent : 'rgba(255,255,255,0.05)', border: `1.5px solid ${val > 0 ? C.accent : C.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.25rem', fontWeight:600, color: val > 0 ? C.chrome : 'rgba(255,255,255,0.18)', transition:'all 0.2s' }}>
                      {val > 0 ? val : '—'}
                    </div>
                  </div>
                  <input type="range" min="1" max="10" step="1" value={val || 1} aria-label={label} onChange={e => setQ(key, parseInt(e.target.value))} onClick={e => { if (!val) setQ(key, parseInt(e.currentTarget.value)); }} className="rec-slider"
                    style={{ background: val > 0 ? `linear-gradient(to left, ${sliderColor} ${fillPct}%, ${C.border} ${fillPct}%)` : C.border, color: sliderColor }} />
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:'0.8125rem', color:C.muted, opacity:0.85, marginTop:-2 }}>
                    <span>1 — {minLabel}</span><span>{maxLabel} — 10</span>
                  </div>
                </div>
              );
            })}

            <div style={{ gridColumn:'1 / -1', display:'flex', flexDirection:'column', gap:10, background:C.elevated, borderRadius:8, padding:16 }}>
              <div style={{ fontSize:'1rem', fontWeight:600, color:'rgba(255,255,255,0.9)' }}>{isSub ? 'טמפרטורת הספק' : 'טמפרטורת הלקוח'} <TipBox type={isSub ? 'tempSub' : 'temp'} /></div>
              <div style={{ fontSize:'0.9375rem', color:C.muted, marginTop:-6 }}>{isSub ? 'כמה הספק מכיר אתכם ורגיל לעבוד איתכם' : 'כמה הלקוח מכיר אתכם ומוכן לשלם'}</div>
              <div className="cr-client">
                {[
                  { type:'referral_good', icon:'🔥', label:'רותח',  desc: isSub ? 'כבר עבדתם יחד' : 'לקוח חוזר או המלצה חזקה', labelColor:'#ff6b35', activeBorder:'#ff6b35', activeBg:'rgba(255,107,53,0.08)' },
                  { type:'inbound',       icon:'☀️',  label:'חם',    desc: isSub ? 'ראה עבודות ופנה בעצמו' : 'ראה עבודות, הגיע מוכן',   labelColor:C.accent, activeBorder:C.accent,   activeBg:'rgba(253,211,36,0.08)' },
                  { type:'referral_weak', icon:'🌤',  label:'פושר',  desc: isSub ? 'היכרות קצרה או המלצה חלשה' : 'עוקב חדש או המלצה חלשה', labelColor:'#8a9bbf', activeBorder:'#8a9bbf', activeBg:'rgba(138,155,191,0.08)' },
                  { type:'new',           icon:'🧊',  label:'קר',    desc:'לא מכיר אתכם בכלל',       labelColor:'#5b8dee', activeBorder:'#5b8dee', activeBg:'rgba(91,141,238,0.08)' },
                ].map(t=>(
                  <button key={t.type} type="button" className="temp-btn-r" style={ clientType===t.type ? { borderColor:t.activeBorder, boxShadow:`inset 0 0 0 1px ${t.activeBorder}`, background:t.activeBg } : {} } onClick={()=>setClientType(clientType===t.type?null:t.type)}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, lineHeight:1.2 }}>
                      <span aria-hidden="true" style={{ fontSize:'1.375rem' }}>{t.icon}</span>
                      <span style={{ fontSize:'1.4375rem', fontWeight:600, color:clientType===t.type?t.labelColor:'rgba(255,255,255,0.95)' }}>{t.label}</span>
                    </div>
                    <div style={{ fontSize:'0.9375rem', color:C.muted, lineHeight:1.4, textWrap:'balance' }}>{t.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="cr-budget" style={{ gridColumn:'1 / -1', borderTop:`1px solid ${C.border}`, paddingTop:24 }}>
              <div style={{ background:C.elevated, border:`1px solid ${C.border2}`, borderRadius:8, padding:'18px 20px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
                  <div><div style={{ fontSize:'0.9375rem', fontWeight:600, color:'rgba(255,255,255,0.9)' }}>{isSub ? 'הספק' : 'הלקוח'} שיתף תקציב? <TipBox type="budget" /></div><div style={{ fontSize:'0.8125rem', color:C.muted, marginTop:1 }}>הטווח ייפתח לכיוון התקציב</div></div>
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button type="button" className={`pill-btn-r ${budgetMode==='no'?'active':''}`} onClick={()=>setBudgetMode('no')}>לא</button>
                  <button type="button" className={`pill-btn-r ${budgetMode==='yes'?'active':''}`} onClick={()=>setBudgetMode('yes')}>כן</button>
                </div>
                {budgetMode==='yes' && (
                  <div style={{ marginTop:14 }}>
                    <div style={{ height:1, background:C.border, marginBottom:14 }} />
                    <div style={{ display:'flex', alignItems:'center', background:C.surface, border:'1px solid rgba(253,211,36,0.25)', borderRadius:8, padding:'10px 14px', gap:6 }}>
                      <span style={{ fontSize:'0.9375rem', fontWeight:600, color:C.accent }}>₪</span>
                      <input type="number" min="0" value={budgetAmount} onChange={e=>setBudgetAmount(String(Math.max(0,parseFloat(e.target.value)||0)||''))} onKeyDown={blockMinus} onWheel={noScroll} placeholder="0"
                        style={{ flex:1, background:'transparent', border:'none', fontSize:'1.25rem', fontWeight:600, color:C.accent, outline:'none', textAlign:'right', width:'100%' }} />
                    </div>
                  </div>
                )}
              </div>
              <div style={{ background:C.elevated, border:`1px solid ${C.border2}`, borderRadius:8, padding:'18px 20px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
                  <div><div style={{ fontSize:'0.9375rem', fontWeight:600, color:'rgba(255,255,255,0.9)' }}>נתתם טווח בשיחה, או שיש טווח קבוע {isSub ? 'שהספק' : 'שהלקוח'} מכיר? <TipBox type="range" /></div><div style={{ fontSize:'0.8125rem', color:C.muted, marginTop:1 }}>ההמלצה תישאר קרוב לטווח</div></div>
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button type="button" className={`pill-btn-r ${quotedRangeMode==='no'?'active':''}`} onClick={()=>setQuotedRangeMode('no')}>לא</button>
                  <button type="button" className={`pill-btn-r ${quotedRangeMode==='yes'?'active':''}`} onClick={()=>setQuotedRangeMode('yes')}>כן</button>
                </div>
                {quotedRangeMode==='yes' && (
                  <div style={{ marginTop:14 }}>
                    <div style={{ height:1, background:C.border, marginBottom:14 }} />
                    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                      <div style={{ flex:1, display:'flex', alignItems:'center', background:C.surface, border:'1px solid rgba(99,102,241,0.25)', borderRadius:8, padding:'10px 14px', gap:6 }}>
                        <span style={{ fontSize:'0.9375rem', fontWeight:600, color:C.purple }}>₪</span>
                        <input type="number" min="0" value={rangeMin} onChange={e=>setRangeMin(String(Math.max(0,parseFloat(e.target.value)||0)||''))} onKeyDown={blockMinus} onWheel={noScroll} placeholder="מינ׳"
                          style={{ flex:1, background:'transparent', border:'none', fontSize:'1.125rem', fontWeight:600, color:C.purple, outline:'none', textAlign:'right', width:'100%' }} />
                      </div>
                      <span style={{ color:C.muted, fontSize:'0.875rem', fontWeight:400, flexShrink:0 }}>עד</span>
                      <div style={{ flex:1, display:'flex', alignItems:'center', background:C.surface, border:'1px solid rgba(99,102,241,0.25)', borderRadius:8, padding:'10px 14px', gap:6 }}>
                        <span style={{ fontSize:'0.9375rem', fontWeight:600, color:C.purple }}>₪</span>
                        <input type="number" min="0" value={rangeMax} onChange={e=>setRangeMax(String(Math.max(0,parseFloat(e.target.value)||0)||''))} onKeyDown={blockMinus} onWheel={noScroll} placeholder="מקס׳"
                          style={{ flex:1, background:'transparent', border:'none', fontSize:'1.125rem', fontWeight:600, color:C.purple, outline:'none', textAlign:'right', width:'100%' }} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {rec && !rec.incomplete && 'recPct' in rec && (
            <div className="pc-rec" style={{ marginTop:20, borderRadius:8, padding:'18px 22px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:32, background:'rgba(99,204,89,0.07)', border:'1px solid rgba(99,204,89,0.2)' }}>
              <div style={{ minWidth:190, flexShrink:0 }}>
                <div style={{ fontSize:'0.9375rem', color:C.muted, marginBottom:4 }}>אחוז רווח מומלץ</div>
                <div className="pc-d" style={{ fontSize:'2.25rem', fontWeight:600, color:C.green, letterSpacing:-1 }}>{rec.recPct}%</div>
                <div style={{ fontSize:'0.9375rem', color:C.muted, marginTop:4 }}>{rec.rangeLabel}</div>
                {(
                  <div style={{ marginTop:10, height:6, background:'rgba(255,255,255,0.07)', borderRadius:6, position:'relative' }}>
                    <div style={{ position:'absolute', height:'100%', borderRadius:6, background:C.green, transition:'all 0.4s ease', right:`${recBarLeft}%`, width:`${recBarWidth}%` }} />
                  </div>
                )}
              </div>
              <div style={{ fontSize:'0.9375rem', color:'rgba(255,255,255,0.88)', lineHeight:1.6, width:380, maxWidth:'100%' }}>
                <div style={{ color:C.muted, lineHeight:'normal', marginBottom:8 }}>הסבר לבחירת הרווח:</div>
                <div style={{ textWrap:'balance' }}>{rec.reason}</div>
                {rec.notes?.map((t, j) => <div key={j} style={{ marginTop:10, paddingInlineStart:12, borderInlineStart:`2px solid ${C.accent}`, textWrap:'pretty' }}>{t}</div>)}
              </div>
            </div>
          )}
          {rec?.incomplete && (
            <div style={{ marginTop:20, borderRadius:8, padding:'18px 22px', background:'rgba(255,255,255,0.03)', border:`1px solid ${C.border2}`, display:'flex', alignItems:'center', gap:14 }}>
              <div style={{ fontSize:'1.875rem', flexShrink:0 }}>🔒</div>
              <div>
                <div style={{ textWrap:'balance', fontSize:'1rem', fontWeight:600, color:'rgba(255,255,255,0.95)', marginBottom:4 }}>ההמלצה תופיע כשכל השאלות יענו</div>
                <div style={{ fontSize:'0.9375rem', color:C.muted, lineHeight:1.5 }}>{`דרגו את כל השאלות ובחרו את טמפרטורת ${isSub ? 'הספק' : 'הלקוח'}.`}</div>
              </div>
            </div>
          )}
        </div>

        {/* Step 3 */}
        <StepHeader number="3" title="בחרו אחוז רווח" subtitle="ירוק: ההמלצה שלנו. צהוב: הטווח המומלץ." done={selectedPct !== null} />
        <div style={{ ...cardStyle, marginBottom:16 }}>
          <div style={{ fontSize:'1.1875rem', fontWeight:600, color:'white', marginBottom:4 }}>בחירת רווח <TipBox type="percent" /></div>
          <div style={{ fontSize:'1rem', color:C.muted }}>לחצו על אחוז הרווח הרצוי</div>
          <div className="cr-pills">
            {PERCENTS.map(pct=>{
              const isSelected = pct === selectedPct;
              const isSpecial  = pct === 'עלות';
              const numPcts = PERCENTS.filter((p) => p !== 'עלות');
              const maxP = Math.max(...numPcts);
              const barW = isSpecial ? 2 : Math.round((pct )/maxP*100);
              const color = isSelected && !isSpecial ? pillColor(pct) : null;
              let border = C.border, bg = 'transparent', textColor = 'rgba(255,255,255,0.85)', barColor = C.muted;
              if (isSelected) {
                if (isSpecial) { border='rgba(239,79,64,0.5)'; bg='rgba(239,79,64,0.07)'; textColor=C.red; }
                else if (color==='green')  { border=C.green;  bg='rgba(99,204,89,0.1)';  textColor=C.green;  barColor=C.green; }
                else if (color==='yellow') { border=C.accent; bg='rgba(253,211,36,0.1)'; textColor=C.accent; barColor=C.accent; }
                else if (color==='red')    { border=C.red;    bg='rgba(239,79,64,0.1)';  textColor=C.red;    barColor=C.red; }
                else                       { border=C.green;  bg='rgba(99,204,89,0.1)';  textColor=C.green;  barColor=C.green; }
              }
              // not selected yet: the recommendation is outlined in green, the rest of the recommended range in yellow
              const hint = !isSelected && !isSpecial ? pillColor(pct) : null;
              if (hint === 'green')  { border='rgba(99,204,89,0.6)';  barColor=C.green; }
              if (hint === 'yellow') { border='rgba(253,211,36,0.5)'; barColor=C.accent; }
              return (
                <div key={String(pct)} onClick={()=>setSelectedPct(pct)} style={{ borderRadius:8, padding:'12px 6px 10px', textAlign:'center', border:`${isSelected?'2px':'1px'} ${isSpecial&&isSelected?'dashed':'solid'} ${border}`, cursor:'pointer', background:bg, position:'relative', overflow:'hidden', transition:'all 0.15s', userSelect:'none' }}>
                  {isSpecial ? (
                    <><div style={{ fontSize:'0.875rem', fontWeight:600, color:textColor, lineHeight:1.3, position:'relative', zIndex:1 }}>פרויקט<br/>במחיר עלות</div><div style={{ marginTop:10, height:4, background:'rgba(255,255,255,0.07)', borderRadius:4, overflow:'hidden' }}><div style={{ height:'100%', borderRadius:4, background:isSelected?C.red:C.muted, width:'2%' }} /></div></>
                  ) : (
                    <><div style={{ fontSize:'1.25rem', fontWeight:600, color:isSelected?textColor:undefined, position:'relative', zIndex:1 }}>{pct}%</div><div style={{ marginTop:10, height:4, background:'rgba(255,255,255,0.07)', borderRadius:4, overflow:'hidden' }}><div style={{ height:'100%', borderRadius:4, background:barColor, width:`${barW}%`, transition:'width 0.3s ease' }} /></div></>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div ref={priceRef} className="cr-banner" style={{ scrollMarginTop:24, background:'linear-gradient(to left,rgba(253,211,36,0.22) 0%,rgba(253,211,36,0.06) 100%)', border:'1px solid rgba(253,211,36,0.3)', borderRadius:10 }}>
          <div className="cr-banner-side" style={{ display:'flex', gap:32 }}>
            <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-start' }}>
              <div className="cr-banner-k" style={{ fontSize:'1rem', color:C.muted, marginBottom:5 }}>רווח</div>
              <div className="cr-banner-v" style={{ fontSize:'1.875rem', fontWeight:600, color:C.accent }}>{selectedPct!==null ? fmt(finalProfit) : '—'}</div>
            </div>
            <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-start' }}>
              <div className="cr-banner-k" style={{ fontSize:'1rem', color:C.muted, marginBottom:5 }}>אחוז רווח</div>
              <div className="cr-banner-v" style={{ fontSize:'1.875rem', fontWeight:600, color:C.accent }}>{selectedPct!==null ? (selectedPct==='עלות' ? 'מחיר עלות' : `${selectedPct}%`) : '—'}</div>
            </div>
          </div>
          <div className="cr-banner-main" style={{ textAlign:'right' }}>
            <div className="cr-banner-t" style={{ fontSize:'1.125rem', color:C.muted, marginBottom:8 }}>מחיר סופי ללקוח <TipBox type="final" /></div>
            <div className="cr-banner-price pc-d" style={{ fontSize:'3.875rem', fontWeight:600, color:C.accent, letterSpacing:-2, lineHeight:1 }}>{selectedPct!==null ? fmt(finalPrice) : '—'}</div>
          </div>
        </div>

        <p style={{ margin:'12px 0 0', fontSize:'0.9375rem', lineHeight:1.5, color:C.muted, textAlign:'center', textWrap:'balance' }}>המחיר הזה הוא רק בגדר המלצה. ההחלטה הסופית למחיר היא באחריותכם בלבד.</p>

      </div>

      {/* Sticky price bar: same surface, border and corners as the cards above it */}
      <div className={`pc-bar${buffer > 0 ? ' show' : ''}`}>
        <div className="pc-calc-bar pc-bar-in">
          <div className="pc-chips">
            <ChipData label="שעות עבודה"  value={`${Math.round(totalHours)} ש׳`} />
            <ChipData label="עלות ייצור"  value={fmt(totalWork + totalExp)} />
            <ChipData label="+ 10% בטחון" value={fmt(buffer)} />
            {selectedPct !== null && <ChipData label={selectedPct === 'עלות' ? 'רווח' : `רווח ${selectedPct}%`} value={fmt(finalProfit)} color={C.green} />}
          </div>
          <div className="pc-bar-main">
            <div className="pc-bar-k">מחיר סופי ללקוח</div>
            {selectedPct !== null ? <div className="pc-bar-price pc-d">{fmt(finalPrice)}</div> : <div className="pc-bar-wait">בחרו אחוז רווח</div>}
          </div>
        </div>
      </div>

      {quotesView && createPortal(
        <div className="pc-calc" dir="rtl"><div onClick={(e)=>{ if(e.target===e.currentTarget) setQuotesView(null); }} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.65)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <div role="dialog" aria-modal="true" aria-label={quotesView === 'save' ? 'שמירת ההצעה' : 'ההצעות שלי'} onKeyDown={e=>{ if(e.key==='Escape') setQuotesView(null); }}
            style={{ background:C.surface, border:`1px solid ${C.border2}`, borderRadius:10, padding:24, width:'90%', maxWidth:520, maxHeight:'85vh', overflowY:'auto' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:6 }}>
              <div style={{ fontSize:'1.25rem', fontWeight:600, color:'white' }}>{quotesView === 'save' ? 'שמירת ההצעה' : 'ההצעות שלי'}</div>
              <button type="button" aria-label="סגירה" onClick={()=>setQuotesView(null)} style={{ background:'transparent', border:'none', cursor:'pointer', color:C.muted, display:'flex', alignItems:'center', padding:8 }}><X size={18}/></button>
            </div>
            <div style={{ fontSize:'0.9375rem', color:C.muted, lineHeight:1.5, marginBottom:18, textWrap:'pretty' }}>ההצעות נשמרות בחשבון שלכם, ואפשר לפתוח אותן מכל מכשיר.</div>
            {saveMsg && !saveMsg.ok && <div role="alert" style={{ marginBottom:16, fontSize:'0.9375rem', lineHeight:1.5, color:C.red }}>{saveMsg.text}</div>}
            {quotesView === 'list' && legacy.length > 0 && (
              <div style={{ background:'rgba(253,211,36,0.07)', border:'1px solid rgba(253,211,36,0.3)', borderRadius:8, padding:'14px 16px', marginBottom:14 }}>
                <div style={{ fontSize:'0.9375rem', lineHeight:1.5, color:'rgba(255,255,255,0.88)', textWrap:'pretty', marginBottom:12 }}>{legacy.length === 1 ? 'בדפדפן הזה יש הצעה אחת מהמחשבון הקודם.' : `בדפדפן הזה יש ${legacy.length} הצעות מהמחשבון הקודם.`} אפשר להעביר לחשבון שלכם ולהמשיך לעבוד איתן.</div>
                <button type="button" disabled={busy} onClick={moveOldQuotes} style={{ ...btnPrimary, padding:'8px 16px', fontSize:'0.9375rem' }}>{busy ? 'מעביר…' : 'העברה לחשבון שלי'}</button>
              </div>
            )}
            {quotesView === 'save' ? (
              <form onSubmit={e=>{ e.preventDefault(); saveQuote(quoteName); }}>
                <label htmlFor="pc-quote-name" style={{ display:'block', fontSize:'0.9375rem', fontWeight:600, color:'white', marginBottom:8 }}>שם הלקוח או הפרויקט</label>
                <input id="pc-quote-name" type="text" autoFocus maxLength={60} value={quoteName} onChange={e=>setQuoteName(e.target.value)} placeholder="למשל: מיתוג לבית קפה" style={{ ...inputStyle, padding:'11px 14px' }} />
                <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:18 }}>
                  <button type="button" onClick={()=>setQuotesView(null)} style={btnGhost}>ביטול</button>
                  <button type="submit" disabled={busy} style={btnPrimary}>{busy ? 'שומר…' : 'שמירה'}</button>
                </div>
              </form>
            ) : loadState === 'loading' ? (
              <div style={{ fontSize:'1rem', color:C.muted }}>טוען את ההצעות…</div>
            ) : loadState === 'error' ? (
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap', fontSize:'1rem', color:'rgba(255,255,255,0.88)' }}>
                <span>לא הצלחנו לטעון את ההצעות.</span>
                <button type="button" onClick={loadQuotes} style={btnGhost}>לנסות שוב</button>
              </div>
            ) : quotes.length === 0 ? (
              <div style={{ fontSize:'1rem', color:C.muted }}>אין כרגע הצעות שמורות.</div>
            ) : quotes.map(q => (
              <div key={q.id} style={{ background:C.elevated, border:`1px solid ${q.id === current?.id ? 'rgba(253,211,36,0.45)' : C.border}`, borderRadius:8, padding:'14px 16px', marginBottom:10 }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
                  <div style={{ minWidth:0, flex:'1 1 150px' }}>
                    <div style={{ fontSize:'1.0625rem', fontWeight:600, color:'white', overflowWrap:'anywhere' }}>{q.name}</div>
                    <div style={{ fontSize:'0.875rem', color:C.muted, marginTop:3 }}>{new Date(q.savedAt).toLocaleDateString('he-IL')} · {q.price != null ? fmt(q.price) : 'עוד בלי מחיר סופי'}</div>
                  </div>
                  <div style={{ display:'flex', gap:8 }}>
                    <button type="button" onClick={()=>setConfirmId({ id:q.id, act:'delete' })} style={{ ...btnGhost, padding:'8px 14px', fontSize:'0.9375rem' }}>מחיקה</button>
                    <button type="button" onClick={()=> unsaved ? setConfirmId({ id:q.id, act:'open' }) : openQuote(q)} style={{ ...btnPrimary, padding:'8px 16px', fontSize:'0.9375rem' }}>פתיחה</button>
                  </div>
                </div>
                {confirmId?.id === q.id && (
                  <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, flexWrap:'wrap', fontSize:'0.9375rem', color:'rgba(255,255,255,0.88)' }}>
                    <span>{confirmId.act === 'delete' ? 'למחוק את ההצעה? אי אפשר לשחזר.' : 'השינויים הנוכחיים לא נשמרו ויימחקו.'}</span>
                    <span style={{ display:'flex', gap:8 }}>
                      <button type="button" onClick={()=>setConfirmId(null)} style={{ ...btnGhost, padding:'6px 12px', fontSize:'0.875rem' }}>ביטול</button>
                      <button type="button" onClick={()=> confirmId.act === 'delete' ? deleteQuote(q.id) : openQuote(q)} style={{ ...btnGhost, padding:'6px 12px', fontSize:'0.875rem', color:C.red, borderColor:'rgba(239,79,64,0.5)' }}>{confirmId.act === 'delete' ? 'למחוק' : 'לפתוח בכל זאת'}</button>
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div></div>, document.body)}

      {showFeModal && createPortal(
        <div className="pc-calc" dir="rtl"><div onClick={(e)=>{ if(e.target===e.currentTarget) setShowFeModal(false); }} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.65)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <div style={{ background:C.surface, border:`1px solid ${C.border2}`, borderRadius:10, padding:28, width:'90%', maxWidth:520, maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:4 }}>
              <div style={{ fontSize:'1.25rem', fontWeight:600, color:'white' }}>⚡ חישוב הוצאות קבועות <TipBox type="fixed" /></div>
              <button type="button" onClick={()=>setShowFeModal(false)} style={{ background:'transparent', border:'none', cursor:'pointer', color:C.muted, display:'flex', alignItems:'center' }}><X size={18}/></button>
            </div>
            <div style={{ fontSize:'0.9375rem', color:C.muted, marginBottom:22, lineHeight:1.5 }}>הכניסו הוצאות קבועות חודשיות — המערכת תחלק לפי שעות הפרויקט ותוסיף לרשימה.</div>
            <div style={{ marginBottom:20 }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:18 }}>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  <div style={{ fontSize:'0.875rem', color:C.muted, fontWeight:600 }}>שעות עבודה בחודש</div>
                  <input type="number" min="1" value={feMonthlyHours} onChange={e=>setFeMonthlyHours(String(Math.max(1,parseFloat(e.target.value)||1)))} onKeyDown={blockMinus} onWheel={noScroll} placeholder="160" style={{ ...inputStyle }} />
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  <div style={{ fontSize:'0.875rem', color:C.muted, fontWeight:600 }}>שעות הפרויקט</div>
                  <div style={{ background:'rgba(253,211,36,0.07)', border:'1px solid rgba(253,211,36,0.25)', borderRadius:8, padding:'8px 14px', fontSize:'1.125rem', fontWeight:600, color:C.accent }}>{Math.round(feProjectHours)} שעות</div>
                </div>
              </div>
            </div>
            <div style={{ marginBottom:20 }}>
              <div style={{ fontSize:'0.875rem', fontWeight:600, color:C.muted, textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:10 }}>הוצאות חודשיות קבועות</div>
              {feRows.map(r=>(
                <div key={r.id} style={{ display:'grid', gridTemplateColumns:'1fr auto', gap:10, alignItems:'center', marginBottom:10 }}>
                  <input type="text" value={r.name} onChange={e=>setFeRows(rows=>rows.map(x=>x.id===r.id?{...x,name:e.target.value}:x))} placeholder="שם הוצאה" style={{ ...inputStyle }} />
                  <div style={{ display:'inline-flex', alignItems:'center', gap:3, background:C.elevated, border:`1px solid ${C.border2}`, borderRadius:8, padding:'5px 8px' }}>
                    <span style={{ fontSize:'0.9375rem', color:C.accent, fontWeight:600 }}>₪</span>
                    <input type="number" min="0" value={r.amount} onKeyDown={blockMinus} onWheel={noScroll} onChange={e=>setFeRows(rows=>rows.map(x=>x.id===r.id?{...x,amount:String(Math.max(0,parseFloat(e.target.value)||0)||'')}:x))} placeholder="0" style={{ width:70, background:'transparent', border:'none', fontSize:'1.0625rem', color:'rgba(255,255,255,0.92)', textAlign:'center', outline:'none' }} />
                  </div>
                </div>
              ))}
              <button type="button" className="add-row-r" style={{ marginTop:8 }} onClick={()=>setFeRows(r=>[...r,{id:uid(),name:'',amount:''}])}><span style={{fontSize:'1.25rem'}}>+</span> הוסיפו שורה</button>
            </div>
            {feProjectHours <= 0 && <div style={{ marginBottom:14, fontSize:'0.9375rem', color:C.accent, lineHeight:1.5, textWrap:'balance' }}>קודם ממלאים שעות בחלק הראשון, ואז אפשר לחשב.</div>}
            <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:4 }}>
              <button type="button" onClick={()=>setShowFeModal(false)} style={btnGhost}>ביטול</button>
              <button type="button" onClick={applyFixedExp} disabled={feProjectHours <= 0} style={{ ...btnPrimary, ...(feProjectHours <= 0 ? { opacity:0.4, cursor:'not-allowed' } : {}) }}>הוסיפו לרשימה ←</button>
            </div>
          </div>
        </div></div>, document.body)}
    </div>
  );
}

function ChipData({ label, value, color }) {
  return (
    <div>
      <div className="pc-bar-k">{label}</div>
      <div className="pc-bar-v" style={{ color }}>{value}</div>
    </div>
  );
}
