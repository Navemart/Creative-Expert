// When saving the project window is refused because the project changed elsewhere (stale write),
// the window stays open and what the user typed is kept as a draft. This decides the draft
// the user sees before trying again on purpose:
// - A field the user changed here stays as the user typed it.
// - A field the user did not touch takes the value that is saved now, so trying again
//   never brings back an old value over a change made elsewhere.
// - Money (deal amount, what was received, the installment plan) is never combined:
//   if it changed elsewhere and the user did not touch it, the draft shows the saved values;
//   if it changed elsewhere AND the user changed it here, the draft keeps the user's values
//   and finConflict is true: saving stays blocked until the user chooses to load the saved values.
// base = the form as it was opened, draft = the form now, fresh = the form built from the saved project.
export const FIN_FIELDS = ['total_amount', 'received_amount', 'installment_plan'];

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function resolveEditConflict(base, draft, fresh) {
  const fields = Object.keys(fresh);
  const changedElsewhere = fields.filter(f => !same(base[f], fresh[f]));
  const form = { ...draft };
  const keptMine = [];
  for (const f of changedElsewhere) {
    if (FIN_FIELDS.includes(f)) continue;
    if (same(draft[f], base[f])) form[f] = fresh[f];   // not touched here → the saved value
    else keptMine.push(f);                              // changed in both places → what the user typed
  }
  const finElsewhere = FIN_FIELDS.some(f => !same(base[f], fresh[f]));
  const finMine      = FIN_FIELDS.some(f => !same(draft[f], base[f]));
  const finConflict  = finElsewhere && finMine;
  if (finElsewhere && !finMine) for (const f of FIN_FIELDS) form[f] = fresh[f];
  return { form, changedElsewhere, keptMine, finConflict };
}

// The user's explicit choice: replace the money part of the draft with the saved values
export function takeSavedFinancials(draft, fresh) {
  const form = { ...draft };
  for (const f of FIN_FIELDS) form[f] = fresh[f];
  return form;
}
