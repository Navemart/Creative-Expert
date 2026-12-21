import 'dotenv/config';

// Warn on startup if critical env vars are missing
const REQUIRED_ENV = ['ADMIN_USER_ID', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'];
const missing = REQUIRED_ENV.filter(k => !process.env[k]);
if (missing.length) console.warn('[env] Missing required env vars:', missing.join(', '));

import * as Sentry from '@sentry/node';
import express from 'express';
import cron from 'node-cron';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.2,
  });
}

import healthRouter from './routes/health.js';
import contentRouter from './routes/content.js';
import analyticsRouter from './routes/analytics.js';
import slackRouter from './routes/slack.js';
import transcriptionsRouter from './routes/transcriptions.js';
import instagramRouter     from './routes/instagram.js';
import facebookRouter     from './routes/facebook.js';
import zoomRouter         from './routes/zoom.js';
import authRouter         from './routes/auth.js';
import adminRouter           from './routes/admin.js';
import instagramApifyRouter  from './routes/instagram-apify.js';
import cronRouter            from './routes/cron.js';
import eventsRouter          from './routes/events.js';
import submitRouter          from './routes/submit.js';
import pipelineRouter        from './routes/pipeline.js';
import trafficLightsRouter   from './routes/trafficLights.js';
import naveAiRouter          from './routes/nave-ai.js';
import adminNaveAiRouter from './routes/adminNaveAi.js';
import { startKnowledgeRealtimeListener } from './services/knowledgeRealtime.js';
import newsRouter            from './routes/news.js';
import skillsRouter          from './routes/skills.js';
import posiRouter            from './routes/posi.js';
import calculatorLeadsRouter from './routes/calculator-leads.js';
import lessonResourcesRouter from './routes/lessonResources.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 3001;

// Browser origins allowed to call the API. APP_URL is one address, but production is also served on
// the custom domains; without them, same-origin POSTs from those domains (e.g. /api/auth/supabase-token)
// were rejected with a 500, so the browser fell back to the anon key and RLS showed no data.
const ALLOWED_ORIGINS = new Set(
  [process.env.APP_URL, 'https://creative-expert.app', 'https://www.creative-expert.app'].filter(Boolean)
);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (/^http:\/\/localhost(:\d+)?$/.test(origin) || ALLOWED_ORIGINS.has(origin)) {
      return cb(null, true);
    }
    cb(new Error('Not allowed by CORS'));
  },
}));
app.use(express.json({ limit: '20mb' }));

// Health check — handy for deploys and uptime monitors.
app.use('/health', healthRouter);

// Placeholder API. Swap these out for real Supabase queries
// when you wire up the database (see CLAUDE.md).
app.use('/api/content', contentRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/slack', slackRouter);
app.use('/api/transcriptions', transcriptionsRouter);
// Meta (Instagram/Facebook Login) connection routes are DISABLED: the UI no longer uses them, they
// trust ?userId= without authentication, and they read/write the access-token tables with the anon
// key. They answer 410 unless META_CONNECT_ENABLED=true. Before re-enabling: verify the caller with
// extractUserId (server/lib/clerkAuth.js) instead of ?userId=, switch both routers to sbService,
// and keep facebook_connections / instagram_connections closed to anon and authenticated.
if (process.env.META_CONNECT_ENABLED === 'true') {
  app.use('/api/instagram',   instagramRouter);
  app.use('/api/facebook',    facebookRouter);
} else {
  const metaDisabled = (req, res) => res.status(410).json({ error: 'Instagram/Facebook connection is disabled' });
  app.use('/api/instagram',   metaDisabled);
  app.use('/api/facebook',    metaDisabled);
}
app.use('/api/zoom',          zoomRouter);
app.use('/api/auth',          authRouter);
app.use('/api/admin/nave-ai', adminNaveAiRouter);
app.use('/api/admin',         adminRouter);
app.use('/api/instagram-apify', instagramApifyRouter);
app.use('/api/cron',          cronRouter);
app.use('/api/events',        eventsRouter);
app.use('/api/submit',        submitRouter);
app.use('/api/pipeline',       pipelineRouter);
app.use('/api/traffic-lights', trafficLightsRouter);
app.use('/api/nave-ai',       naveAiRouter);
app.use('/api/news',          newsRouter);
app.use('/api/skills',        skillsRouter);
app.use('/api/posi',          posiRouter);
app.use('/api/calculator-leads', calculatorLeadsRouter);
app.use('/api/lesson-resources', lessonResourcesRouter);

// -----------------------------------------------------------------------------
// In production, serve the built frontend from /dist so everything runs on one
// port. In dev, Vite handles the frontend and proxies /api here.
// -----------------------------------------------------------------------------
if (process.env.NODE_ENV === 'production' && !process.env.VERCEL) {
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Sentry error handler — must be after all routes, before other error handlers
if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app);
}

// Only listen when running locally (not on Vercel serverless)
if (!process.env.VERCEL) {
  const server = app.listen(PORT, () => {
    console.log(`\n  API server listening on http://localhost:${PORT}\n`);
    // Start Supabase Realtime listener for auto knowledge extraction
    startKnowledgeRealtimeListener().catch(e =>
      console.warn('[knowledge-realtime] Failed to start listener:', e.message)
    );
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[server] Port ${PORT} already in use — another instance is likely running.`);
    } else {
      throw err;
    }
  });
}

export default app;

// ── Local-dev cron only ────────────────────────────────────────
// On Vercel, in-process timers like node-cron don't reliably fire because
// serverless functions don't stay alive between requests. In production,
// Vercel's native Cron Jobs (see vercel.json "crons") hit the /api/cron/*
// routes on schedule instead. These node-cron blocks exist purely so the
// same jobs still run automatically when developing locally with `npm run dev`.
if (!process.env.VERCEL) {
  if (process.env.NOTION_TOKEN) {
    cron.schedule('0 3 * * *', async () => {
      try {
        const { syncAllNotionSummaries } = await import('./routes/zoom.js');
        const count = await syncAllNotionSummaries();
        console.log(`[cron] Synced ${count} new summaries from Notion`);
      } catch (e) {
        console.error('[cron] Notion sync error:', e.message);
      }
    });
    console.log('  ⏰  Notion nightly sync scheduled locally (03:00)');
  }

  cron.schedule('0 6 * * *', async () => {
    try {
      const { dailyRefreshAll } = await import('./routes/instagram-apify.js');
      const count = await dailyRefreshAll();
      console.log(`[cron] Instagram refresh done — ${count} profiles updated`);
    } catch (e) {
      console.error('[cron] Instagram refresh error:', e.message);
    }
  });
  console.log('  ⏰  Instagram daily refresh scheduled locally (06:00)');

  cron.schedule('0 9 * * *', async () => {
    try {
      const { retrySlackPosts } = await import('./routes/cron.js');
      await retrySlackPosts();
    } catch (e) {
      console.error('[cron] Slack retry error:', e.message);
    }
  });
  console.log('  ⏰  Slack retry scheduled locally (09:00)');

  cron.schedule('0 4 * * *', async () => {
    try {
      const { runDbBackup } = await import('./routes/cron.js');
      await runDbBackup();
    } catch (e) {
      console.error('[cron] Backup error:', e.message);
    }
  });
  console.log('  ⏰  Daily DB backup scheduled locally (04:00)');
} else {
  console.log('  ⏰  Running on Vercel — cron jobs handled by vercel.json (see /api/cron/*)');
}
