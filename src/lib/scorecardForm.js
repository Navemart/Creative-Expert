// Quarterly scorecard form: turning a saved row into form values and back.

const TEXT = ['fun_freedom', 'impact_win_1', 'impact_win_2', 'impact_win_3', 'vision_next', 'reward',
  'effort_short_note', 'effort_relations_note', 'effort_proposals_note', 'fun_month_1', 'fun_month_2', 'fun_month_3'];
const NUMBER = ['highest_cash_month', 'goal_cash_month', 'clients_to_sign'];
const EFFORT = ['effort_short', 'effort_relations', 'effort_proposals'];
const DEFAULT_EFFORT = 5;

/** Form values for a saved scorecard; with no record, a blank form. */
export function formFromRecord(record) {
  const form = { current_level: record?.current_level ?? null };
  for (const k of [...TEXT, ...NUMBER]) form[k] = String(record?.[k] ?? '');
  for (const k of EFFORT) form[k] = record?.[k] ?? DEFAULT_EFFORT;
  return form;
}

/** Column values for the database. */
export function rowFromForm(form) {
  const row = { current_level: form.current_level };
  for (const k of TEXT) row[k] = form[k];
  for (const k of NUMBER) row[k] = form[k] === '' ? null : Number(form[k]);
  for (const k of EFFORT) row[k] = form[k];
  return row;
}

/** Only the columns whose value differs from the saved record, so an update never rewrites the rest. */
export function changedColumns(form, record) {
  const same = (a, b) => (a === '' ? null : a) === (b === '' ? null : b ?? null);
  return Object.fromEntries(Object.entries(rowFromForm(form)).filter(([k, v]) => !same(v, record[k])));
}
