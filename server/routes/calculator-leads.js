import { Router } from 'express';
import { sbService } from '../lib/supabase.js';

const router = Router();

// POST /api/calculator-leads
// Saves a lead from the public profit calculator, optionally syncs to Kit (ConvertKit).
router.post('/', async (req, res) => {
  const { name, email, consent, source = 'Real Profit Calculator', utm } = req.body || {};

  if (!name || !email) return res.status(400).json({ error: 'name and email are required' });

  const emailLower = email.trim().toLowerCase();
  const nameTrimmed = name.trim();

  // ── 1. Upsert into Supabase ─────────────────────────────────────────────────
  let supabase;
  try { supabase = sbService(); } catch (e) {
    console.error('[calculator-leads] Supabase unavailable:', e.message);
  }

  if (supabase) {
    try {
      // Check for duplicate
      const { data: existing } = await supabase
        .from('calculator_leads')
        .select('id, calc_completed, meeting_clicked')
        .eq('email', emailLower)
        .maybeSingle();

      if (existing) {
        // Update UTM + timestamp but preserve completion flags
        await supabase
          .from('calculator_leads')
          .update({
            name: nameTrimmed,
            consent_marketing: consent ?? existing.consent_marketing,
            utm: utm ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
      } else {
        await supabase.from('calculator_leads').insert({
          name: nameTrimmed,
          email: emailLower,
          consent_marketing: consent ?? false,
          source,
          utm: utm ?? null,
        });
      }
    } catch (e) {
      console.error('[calculator-leads] Supabase insert error:', e.message);
    }
  }

  // ── 2. Sync to Kit (ConvertKit) — only if consented ─────────────────────────
  const KIT_API_KEY = process.env.KIT_API_KEY || process.env.CONVERTKIT_API_KEY;
  const KIT_FORM_ID = process.env.KIT_CALCULATOR_FORM_ID;

  if (consent && KIT_API_KEY && KIT_FORM_ID) {
    try {
      const payload = {
        api_key: KIT_API_KEY,
        email: emailLower,
        first_name: nameTrimmed,
        tags: ['Real Profit Calculator'],
        fields: { source },
      };
      if (utm) payload.fields.utm_source = utm.utm_source || '';

      const kitRes = await fetch(`https://api.convertkit.com/v3/forms/${KIT_FORM_ID}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!kitRes.ok) {
        const text = await kitRes.text();
        console.error('[calculator-leads] Kit error:', kitRes.status, text);
      }
    } catch (e) {
      console.error('[calculator-leads] Kit sync failed:', e.message);
    }
  }

  res.json({ ok: true });
});

// PATCH /api/calculator-leads/event  — track calc_completed or meeting_clicked
router.patch('/event', async (req, res) => {
  const { email, event } = req.body || {};
  if (!email || !['calc_completed', 'meeting_clicked'].includes(event)) {
    return res.status(400).json({ error: 'invalid' });
  }

  let supabase;
  try { supabase = sbService(); } catch {}
  if (supabase) {
    try {
      await supabase.from('calculator_leads')
        .update({ [event]: true, updated_at: new Date().toISOString() })
        .eq('email', email.trim().toLowerCase());
    } catch (e) {
      console.error('[calculator-leads] event update error:', e.message);
    }
  }
  res.json({ ok: true });
});

export default router;
