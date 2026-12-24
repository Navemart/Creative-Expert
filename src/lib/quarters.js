// Quarterly scorecard: which quarters can be filled in, and when.
// A quarter opens on the 20th of its last month (20 Mar / 20 Jun / 20 Sep / 20 Dec), Israel time.
// The same rule is enforced in the database: server/migrations/quarterly_scorecards_open_date.sql.
// Change both together; server/services/test_quarters.mjs compares them.

const TIME_ZONE     = 'Asia/Jerusalem';
const OPEN_DAY      = 20;
const FIRST_QUARTER = { year: 2025, q: 1 };

const israelDate = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
});

/** Newest quarter that can be filled in at `now`, as 'YYYY-Qn'. */
export function latestOpenQuarter(now = new Date()) {
  const parts = Object.fromEntries(israelDate.formatToParts(now).map(p => [p.type, Number(p.value)]));
  const q = Math.ceil(parts.month / 3);
  const isOpen = parts.month === q * 3 && parts.day >= OPEN_DAY;
  if (isOpen) return `${parts.year}-Q${q}`;
  return q === 1 ? `${parts.year - 1}-Q4` : `${parts.year}-Q${q - 1}`;
}

/** Every quarter that can be filled in at `now`, newest first, back to 2025-Q1. */
export function openQuarters(now = new Date()) {
  let [year, q] = latestOpenQuarter(now).split('-Q').map(Number);
  const list = [];
  while (year > FIRST_QUARTER.year || (year === FIRST_QUARTER.year && q >= FIRST_QUARTER.q)) {
    list.push(`${year}-Q${q}`);
    q -= 1;
    if (q === 0) { q = 4; year -= 1; }
  }
  return list;
}
