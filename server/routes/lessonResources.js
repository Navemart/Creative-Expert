import { Router } from 'express';
import multer from 'multer';
import { sbService } from '../lib/supabase.js';
// Admin = the verified Clerk token (the browser already sends it); a header the browser sets is not proof.
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireLibraryAccess } from '../lib/contentLibrary.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const moduleOfLesson = async (req) =>
  (await sbService().from('training_lessons').select('module_key').eq('id', req.params.lessonId).maybeSingle()).data?.module_key;

// GET /api/lesson-resources/yt-duration?url=... — שליפת משך סרטון YouTube
router.get('/yt-duration', requireAdmin, async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'url נדרש' });

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'YOUTUBE_API_KEY לא מוגדר' });

  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (!m) return res.status(400).json({ error: 'לא זוהה ID של סרטון YouTube' });

  const videoId = m[1];
  const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoId}&key=${apiKey}`;
  const response = await fetch(apiUrl);
  const data = await response.json();

  const iso = data.items?.[0]?.contentDetails?.duration;
  if (!iso) return res.status(404).json({ error: 'לא נמצא סרטון' });

  // המר ISO 8601 (PT1H2M3S) לפורמט קריא (1:02:03 או 02:03)
  const hMatch = iso.match(/(\d+)H/);
  const mMatch = iso.match(/(\d+)M/);
  const sMatch = iso.match(/(\d+)S/);
  const h = parseInt(hMatch?.[1] || '0');
  const min = parseInt(mMatch?.[1] || '0');
  const sec = parseInt(sMatch?.[1] || '0');
  const duration = h > 0
    ? `${h}:${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}`
    : `${min}:${String(sec).padStart(2,'0')}`;

  res.json({ duration, videoId });
});

// POST /api/lesson-resources/upload — העלאת קובץ ל-Supabase Storage (חייב לפני /:lessonId)
router.post('/upload', requireAdmin, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'קובץ חסר' });
  const ext = req.file.originalname.split('.').pop().toLowerCase();
  const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `lesson-resources/${Date.now()}_${safeName}`;
  const db = sbService();
  const { error } = await db.storage
    .from('lesson-files')
    .upload(path, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
  if (error) return res.status(500).json({ error: error.message });
  const { data } = db.storage.from('lesson-files').getPublicUrl(path);
  res.json({ url: data.publicUrl, name: req.file.originalname, ext });
});

// GET /api/lesson-resources/:lessonId
router.get('/:lessonId', requireLibraryAccess(moduleOfLesson), async (req, res) => {
  const { data, error } = await sbService()
    .from('lesson_resources')
    .select('*')
    .eq('lesson_id', req.params.lessonId)
    .order('created_at');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// POST /api/lesson-resources/:lessonId
router.post('/:lessonId', requireAdmin, async (req, res) => {
  const { label, file_url, kind = 'link' } = req.body;
  if (!label || !file_url) return res.status(400).json({ error: 'label ו-file_url נדרשים' });
  const { data, error } = await sbService()
    .from('lesson_resources')
    .insert({ lesson_id: req.params.lessonId, label, file_url, kind })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// PATCH /api/lesson-resources/:id — שינוי שם
router.patch('/:id', requireAdmin, async (req, res) => {
  const { label } = req.body;
  if (!label) return res.status(400).json({ error: 'label נדרש' });
  const { error } = await sbService()
    .from('lesson_resources')
    .update({ label })
    .eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// DELETE /api/lesson-resources/:id
router.delete('/:id', requireAdmin, async (req, res) => {
  const { error } = await sbService()
    .from('lesson_resources')
    .delete()
    .eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

export default router;
