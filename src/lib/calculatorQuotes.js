import { supabase } from './supabase.js';

// Saved quotes of the pricing calculator, one row per quote in calculator_quotes.
// RLS lets a user reach only their own rows; the user_id filters here are a second line of defence.

const TABLE = 'calculator_quotes';
const COLUMNS = 'id, name, price, data, saved_at';

const toQuote = row => ({
  id: row.id,
  name: row.name,
  price: row.price == null ? null : Number(row.price),
  data: row.data,
  savedAt: new Date(row.saved_at).getTime(),
});

const cleanName = name => String(name || '').trim().slice(0, 120) || 'הצעה בלי שם';

export async function listQuotes(userId) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS)
    .eq('user_id', userId).order('saved_at', { ascending: false }).limit(300);
  if (error) throw error;
  return data.map(toQuote);
}

export async function insertQuote(userId, { name, price, data }) {
  const { data: row, error } = await supabase.from(TABLE)
    .insert({ user_id: userId, name: cleanName(name), price, data })
    .select(COLUMNS).single();
  if (error) throw error;
  return toQuote(row);
}

// .single() makes this fail, instead of passing silently, when no row was updated
export async function updateQuote(userId, id, { name, price, data }) {
  const { data: row, error } = await supabase.from(TABLE)
    .update({ name: cleanName(name), price, data, saved_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId)
    .select(COLUMNS).single();
  if (error) throw error;
  return toQuote(row);
}

export async function removeQuote(userId, id) {
  const { error } = await supabase.from(TABLE).delete().eq('id', id).eq('user_id', userId);
  if (error) throw error;
}

// ── Quotes from the previous calculator ─────────────────────────────────────
// It kept them only in the browser, under `pricingQuotes`. They move to the account when the user
// asks for it. The browser copy is never deleted, only marked as moved.

const OLD_KEY = 'pricingQuotes';
const MOVED_KEY = 'pricingQuotesMoved';

export function legacyQuotes() {
  try {
    if (localStorage.getItem(MOVED_KEY)) return [];
    const list = JSON.parse(localStorage.getItem(OLD_KEY) || '[]');
    return Array.isArray(list) ? list.filter(q => q && q.id != null && q.data) : [];
  } catch {
    return [];
  }
}

export async function moveLegacyQuotes(userId, quotes) {
  const rows = quotes.map(q => {
    const when = new Date(q.date);
    const price = q.finalPrice ?? q.data.finalPrice;
    return {
      user_id: userId,
      legacy_id: String(q.id),
      name: cleanName(q.name),
      price: Number.isFinite(price) ? price : null,
      data: q.data,
      saved_at: (Number.isNaN(when.getTime()) ? new Date() : when).toISOString(),
    };
  });
  // the same quote never moves twice, even if an earlier attempt stopped half way
  const { error } = await supabase.from(TABLE)
    .upsert(rows, { onConflict: 'user_id,legacy_id', ignoreDuplicates: true });
  if (error) throw error;
  try { localStorage.setItem(MOVED_KEY, new Date().toISOString()); } catch { /* storage blocked */ }
}
