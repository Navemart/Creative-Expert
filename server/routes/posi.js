/**
 * /api/posi — POSI (Proof of Skill Implementation) system
 *
 * Admin auth:  x-admin-id: <ADMIN_USER_ID>
 * Student auth: x-user-id: <clerk user id>
 *
 * Module locking logic:
 *   - Student with 0 module_access rows → legacy user, no restrictions.
 *   - Student with ≥1 module_access rows → POSI enforced.
 *   - New students get level-0 auto-granted on first login (via POST /api/posi/init).
 */

import express from 'express';
import { sbService } from '../lib/supabase.js';
import { extractAdminId, extractUserId } from '../lib/clerkAuth.js';
import { requireLibraryAccess } from '../lib/contentLibrary.js';

// The questionnaire is part of the content library: closed library / locked module → 403 (admin always passes).
const libraryModule = requireLibraryAccess((req) => req.params.moduleKey);

const router = express.Router();

const db = () => sbService();

async function isAdmin(req) {
  return !!(await extractAdminId(req));
}

async function userId(req) {
  return extractUserId(req);
}

// ════════════════════════════════════════════════════════
// STUDENT ENDPOINTS
// ════════════════════════════════════════════════════════

// POST /api/posi/init
// Called on first login — grants level-0 if user has no access rows yet.
router.post('/init', async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const supabase = db();

  // Check if already has any access
  const { data: existing } = await supabase
    .from('module_access').select('id').eq('user_id', uid).limit(1);

  if (existing && existing.length > 0) {
    return res.json({ initialized: false, message: 'already initialized' });
  }

  // Get the first module by sort_order
  const { data: firstModule, error } = await supabase
    .from('training_modules').select('key').order('sort_order').limit(1).single();

  if (error || !firstModule) {
    return res.status(500).json({ error: 'no modules found' });
  }

  await supabase.from('module_access').insert({
    user_id: uid,
    module_key: firstModule.key,
    granted_by: 'system',
    granted_reason: 'initial',
  });

  res.json({ initialized: true, unlockedModule: firstModule.key });
});

// GET /api/posi/my/access
// Returns list of module keys the student can access, or null = no restrictions (legacy).
router.get('/my/access', async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const supabase = db();
  const { data, error } = await supabase
    .from('module_access').select('module_key, granted_at, granted_reason')
    .eq('user_id', uid);

  if (error) return res.status(500).json({ error: error.message });

  if (!data || data.length === 0) {
    return res.json({ legacy: true, modules: null });
  }

  res.json({ legacy: false, modules: data.map(r => r.module_key) });
});

// GET /api/posi/questionnaire/:moduleKey
// Returns published questionnaire + questions for student view.
router.get('/questionnaire/:moduleKey', libraryModule, async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const { moduleKey } = req.params;
  const supabase = db();

  // Verify access
  const hasAccess = await checkAccess(supabase, uid, moduleKey);
  if (!hasAccess) return res.status(403).json({ error: 'no access to this module' });

  const { data: q, error } = await supabase
    .from('posi_questionnaires').select('*').eq('module_key', moduleKey).single();

  if (error || !q) return res.status(404).json({ error: 'questionnaire not found' });
  if (!q.published) return res.status(404).json({ error: 'questionnaire not published yet' });

  const { data: questions } = await supabase
    .from('posi_questions').select('*').eq('questionnaire_id', q.id).order('sort_order');

  // Strip correct answers from student view
  const safeQuestions = (questions || []).map(({ options, ...rest }) => ({
    ...rest,
    options: options ? options.map(({ correct: _c, ...o }) => o) : null,
  }));

  res.json({ questionnaire: q, questions: safeQuestions });
});

// GET /api/posi/my/submission/:moduleKey
// Returns the latest submission (any status) for this student+module.
router.get('/my/submission/:moduleKey', libraryModule, async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const { moduleKey } = req.params;
  const supabase = db();

  const { data, error } = await supabase
    .from('posi_submissions')
    .select('id, status, answers, attempt_number, submitted_at, feedback, updated_at')
    .eq('user_id', uid)
    .eq('module_key', moduleKey)
    .order('attempt_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return res.status(500).json({ error: error.message });
  res.json({ submission: data || null });
});

// PUT /api/posi/my/submission/:moduleKey
// Save/update draft answers. Creates if not exists.
router.put('/my/submission/:moduleKey', libraryModule, async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const { moduleKey } = req.params;
  const { answers, questionnaire_id } = req.body;
  const supabase = db();

  // Verify access
  const hasAccess = await checkAccess(supabase, uid, moduleKey);
  if (!hasAccess) return res.status(403).json({ error: 'no access to this module' });

  // Get latest submission
  const { data: existing } = await supabase
    .from('posi_submissions')
    .select('id, status, attempt_number')
    .eq('user_id', uid).eq('module_key', moduleKey)
    .order('attempt_number', { ascending: false }).limit(1).maybeSingle();

  if (existing && !['draft', 'rejected'].includes(existing.status)) {
    return res.status(409).json({ error: 'submission already submitted or approved' });
  }

  if (existing) {
    const { error } = await supabase.from('posi_submissions')
      .update({ answers, updated_at: new Date().toISOString() })
      .eq('id', existing.id);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ saved: true, id: existing.id });
  }

  const { data: created, error } = await supabase.from('posi_submissions').insert({
    user_id: uid, module_key: moduleKey,
    questionnaire_id, answers,
    status: 'draft', attempt_number: 1,
  }).select('id').single();

  if (error) return res.status(500).json({ error: error.message });
  res.json({ saved: true, id: created.id });
});

// POST /api/posi/my/submission/:moduleKey/submit
// Submit for review.
router.post('/my/submission/:moduleKey/submit', libraryModule, async (req, res) => {
  const uid = await userId(req);
  if (!uid) return res.status(400).json({ error: 'x-user-id header required' });

  const { moduleKey } = req.params;
  const { answers, questionnaire_id } = req.body;
  const supabase = db();

  const hasAccess = await checkAccess(supabase, uid, moduleKey);
  if (!hasAccess) return res.status(403).json({ error: 'no access to this module' });

  // Get questionnaire + questions for snapshot
  const { data: q } = await supabase
    .from('posi_questionnaires').select('*').eq('module_key', moduleKey).single();
  const { data: questions } = await supabase
    .from('posi_questions').select('*').eq('questionnaire_id', q?.id).order('sort_order');

  const now = new Date().toISOString();

  const { data: existing } = await supabase
    .from('posi_submissions')
    .select('id, status, attempt_number')
    .eq('user_id', uid).eq('module_key', moduleKey)
    .order('attempt_number', { ascending: false }).limit(1).maybeSingle();

  if (existing && existing.status === 'submitted') {
    return res.status(409).json({ error: 'already submitted and pending review' });
  }
  if (existing && existing.status === 'approved') {
    return res.status(409).json({ error: 'already approved' });
  }

  const nextAttempt = existing ? existing.attempt_number + (existing.status === 'rejected' ? 1 : 0) : 1;

  if (existing) {
    const { error } = await supabase.from('posi_submissions').update({
      answers, status: 'submitted', submitted_at: now, updated_at: now,
      questionnaire_id: q?.id, questionnaire_version: q?.version || 1,
      questions_snapshot: questions, attempt_number: nextAttempt, feedback: null,
    }).eq('id', existing.id);
    if (error) return res.status(500).json({ error: error.message });
  } else {
    const { error } = await supabase.from('posi_submissions').insert({
      user_id: uid, module_key: moduleKey,
      questionnaire_id: q?.id, questionnaire_version: q?.version || 1,
      status: 'submitted', answers,
      questions_snapshot: questions, attempt_number: 1, submitted_at: now,
    });
    if (error) return res.status(500).json({ error: error.message });
  }

  res.json({ submitted: true });
});

// ════════════════════════════════════════════════════════
// ADMIN ENDPOINTS
// ════════════════════════════════════════════════════════

// GET /api/posi/admin/questionnaire/:moduleKey
router.get('/admin/questionnaire/:moduleKey', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { moduleKey } = req.params;
  const supabase = db();

  const { data: q } = await supabase
    .from('posi_questionnaires').select('*').eq('module_key', moduleKey).maybeSingle();

  if (!q) return res.json({ questionnaire: null, questions: [] });

  const { data: questions } = await supabase
    .from('posi_questions').select('*').eq('questionnaire_id', q.id).order('sort_order');

  res.json({ questionnaire: q, questions: questions || [] });
});

// PUT /api/posi/admin/questionnaire/:moduleKey
// Create or update questionnaire + replace all questions.
router.put('/admin/questionnaire/:moduleKey', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { moduleKey } = req.params;
  const { title, description, published, questions } = req.body;
  const supabase = db();
  const now = new Date().toISOString();

  let qId;
  const { data: existing } = await supabase
    .from('posi_questionnaires').select('id, version').eq('module_key', moduleKey).maybeSingle();

  if (existing) {
    const newVersion = published && !existing.published ? existing.version + 1 : existing.version;
    const { error } = await supabase.from('posi_questionnaires')
      .update({ title, description, published: published ?? existing.published, version: newVersion, updated_at: now })
      .eq('id', existing.id);
    if (error) return res.status(500).json({ error: error.message });
    qId = existing.id;
  } else {
    const { data: created, error } = await supabase.from('posi_questionnaires')
      .insert({ module_key: moduleKey, title, description, published: published ?? false })
      .select('id').single();
    if (error) return res.status(500).json({ error: error.message });
    qId = created.id;
  }

  // Replace questions
  if (Array.isArray(questions)) {
    await supabase.from('posi_questions').delete().eq('questionnaire_id', qId);
    if (questions.length > 0) {
      const rows = questions.map((q, i) => ({
        questionnaire_id: qId,
        sort_order: i,
        question_type: q.question_type,
        question_text: q.question_text,
        options: q.options || null,
        required: q.required !== false,
      }));
      const { error } = await supabase.from('posi_questions').insert(rows);
      if (error) return res.status(500).json({ error: error.message });
    }
  }

  res.json({ saved: true, questionnaire_id: qId });
});

// GET /api/posi/admin/pending
// All submitted (pending review) submissions with student name from Clerk.
router.get('/admin/pending', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const supabase = db();

  const { data: submissions, error } = await supabase
    .from('posi_submissions')
    .select('id, user_id, module_key, attempt_number, submitted_at, status')
    .eq('status', 'submitted')
    .order('submitted_at');

  if (error) return res.status(500).json({ error: error.message });

  // Enrich with module titles
  const { data: modules } = await supabase.from('training_modules').select('key, title');
  const modMap = Object.fromEntries((modules || []).map(m => [m.key, m.title]));

  const enriched = (submissions || []).map(s => ({
    ...s,
    module_title: modMap[s.module_key] || s.module_key,
  }));

  res.json({ submissions: enriched });
});

// GET /api/posi/admin/student/:userId/submissions
router.get('/admin/student/:userId/submissions', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { userId: uid } = req.params;
  const supabase = db();

  const { data: modules } = await supabase.from('training_modules').select('key, title, sort_order').order('sort_order');
  const modMap = Object.fromEntries((modules || []).map(m => [m.key, m]));

  // Latest submission per module
  const { data: subs } = await supabase
    .from('posi_submissions')
    .select('id, module_key, status, attempt_number, submitted_at, approved_at, feedback, updated_at')
    .eq('user_id', uid)
    .order('attempt_number', { ascending: false });

  // Deduplicate: keep latest per module
  const latest = {};
  for (const s of subs || []) {
    if (!latest[s.module_key]) latest[s.module_key] = s;
  }

  // Add "not started" entries for modules with questionnaires
  const { data: questionnaires } = await supabase
    .from('posi_questionnaires').select('module_key').eq('published', true);

  const result = (questionnaires || []).map(q => {
    const sub = latest[q.module_key];
    const mod = modMap[q.module_key];
    return {
      module_key: q.module_key,
      module_title: mod?.title || q.module_key,
      sort_order: mod?.sort_order ?? 999,
      status: sub?.status || 'not_started',
      submission: sub || null,
    };
  }).sort((a, b) => a.sort_order - b.sort_order);

  res.json({ submissions: result });
});

// GET /api/posi/admin/submission/:id
router.get('/admin/submission/:id', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { id } = req.params;
  const supabase = db();

  const { data: sub, error } = await supabase
    .from('posi_submissions').select('*').eq('id', id).single();
  if (error || !sub) return res.status(404).json({ error: 'not found' });

  // Get questions with correct answers for admin view
  const { data: questions } = await supabase
    .from('posi_questions').select('*')
    .eq('questionnaire_id', sub.questionnaire_id).order('sort_order');

  // Get module title
  const { data: mod } = await supabase
    .from('training_modules').select('title').eq('key', sub.module_key).single();

  res.json({
    submission: sub,
    questions: questions || [],
    module_title: mod?.title || sub.module_key,
  });
});

// POST /api/posi/admin/submission/:id/approve
router.post('/admin/submission/:id/approve', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { id } = req.params;
  const adminId = process.env.ADMIN_USER_ID;
  const supabase = db();

  const { data: sub, error } = await supabase
    .from('posi_submissions').select('*').eq('id', id).single();
  if (error || !sub) return res.status(404).json({ error: 'submission not found' });

  if (sub.status === 'approved') return res.json({ approved: true, message: 'already approved' });

  const now = new Date().toISOString();

  // Approve the submission
  await supabase.from('posi_submissions').update({
    status: 'approved', approved_at: now, approved_by: adminId, updated_at: now,
  }).eq('id', id);

  // Find next module to unlock
  const { data: currentMod } = await supabase
    .from('training_modules').select('sort_order').eq('key', sub.module_key).single();

  const { data: nextMod } = await supabase
    .from('training_modules')
    .select('key')
    .gt('sort_order', currentMod?.sort_order ?? -1)
    .order('sort_order').limit(1).maybeSingle();

  let unlockedModule = null;
  if (nextMod) {
    const { error: grantError } = await supabase.from('module_access').insert({
      user_id: sub.user_id, module_key: nextMod.key,
      granted_by: adminId, granted_reason: 'posi_approval',
    });
    if (!grantError) unlockedModule = nextMod.key;
  }

  res.json({ approved: true, unlockedModule });
});

// POST /api/posi/admin/submission/:id/reject
router.post('/admin/submission/:id/reject', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { id } = req.params;
  const { feedback } = req.body;
  const supabase = db();

  const { data: sub } = await supabase
    .from('posi_submissions').select('id, status').eq('id', id).single();
  if (!sub) return res.status(404).json({ error: 'not found' });

  await supabase.from('posi_submissions').update({
    status: 'rejected', feedback: feedback || '', updated_at: new Date().toISOString(),
  }).eq('id', id);

  res.json({ rejected: true });
});

// GET /api/posi/admin/student/:userId/access
// Returns all module_access rows for a student + all modules (to know which are locked)
router.get('/admin/student/:userId/access', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { userId: uid } = req.params;
  const supabase = db();

  const [{ data: access }, { data: modules }] = await Promise.all([
    supabase.from('module_access').select('module_key, granted_at, granted_reason').eq('user_id', uid),
    supabase.from('training_modules').select('key, title, sort_order').order('sort_order'),
  ]);

  const legacy = !access || access.length === 0;
  res.json({
    legacy,
    grantedKeys: (access || []).map(r => r.module_key),
    access: access || [],
    modules: modules || [],
  });
});

// DELETE /api/posi/admin/grant/:userId/:moduleKey
// Revoke access
router.delete('/admin/grant/:userId/:moduleKey', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { userId: uid, moduleKey } = req.params;
  const supabase = db();

  const { error } = await supabase.from('module_access')
    .delete().eq('user_id', uid).eq('module_key', moduleKey);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ revoked: true });
});

// POST /api/posi/admin/grant/:userId/:moduleKey
// Manual access grant
router.post('/admin/grant/:userId/:moduleKey', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const { userId: uid, moduleKey } = req.params;
  const adminId = process.env.ADMIN_USER_ID;
  const supabase = db();

  const { error } = await supabase.from('module_access').upsert({
    user_id: uid, module_key: moduleKey,
    granted_by: adminId, granted_reason: 'manual',
    granted_at: new Date().toISOString(),
  }, { onConflict: 'user_id,module_key' });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ granted: true });
});

// GET /api/posi/admin/pending-count
router.get('/admin/pending-count', async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Forbidden' });
  const supabase = db();
  const { count, error } = await supabase
    .from('posi_submissions').select('id', { count: 'exact', head: true }).eq('status', 'submitted');
  if (error) return res.status(500).json({ error: error.message });
  res.json({ count: count || 0 });
});

// ── Helper ──────────────────────────────────────────────────
async function checkAccess(supabase, userId, moduleKey) {
  // Check if student has any module_access rows
  const { data: anyAccess } = await supabase
    .from('module_access').select('id').eq('user_id', userId).limit(1);

  if (!anyAccess || anyAccess.length === 0) return true; // legacy user

  const { data: specific } = await supabase
    .from('module_access').select('id').eq('user_id', userId).eq('module_key', moduleKey).maybeSingle();

  return !!specific;
}

export default router;
