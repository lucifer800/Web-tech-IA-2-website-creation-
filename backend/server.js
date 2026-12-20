const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { logger, requestLogger } = require('./services/logger');
const { connect } = require('./config/database');
const { initMonitoring, captureException } = require('./services/monitoring');

// Before anything else, so a crash during startup is still reported.
initMonitoring();

const app = express();

app.use(requestLogger);

app.set('trust proxy', 1);

app.use(helmet());

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

function isAllowedOrigin(origin) {
  return allowedOrigins.some(entry => {
    if (entry === '*') return true;
    if (entry.includes('*')) {
      const pattern = '^' + entry.split('*').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
      return new RegExp(pattern).test(origin);
    }
    return entry === origin;
  });
}

app.use(cors({
  origin: (origin, cb) => cb(null, !origin || isAllowedOrigin(origin)),
  // PUT and DELETE are needed by the staff routes: medals are saved with
  // PUT, a fixture is removed with DELETE, and a sport profile is saved with
  // PUT. Leaving them out blocked those calls from a browser at the preflight
  // while curl, which never preflights, appeared to work.
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// The Razorpay webhook needs the untouched request bytes to check its
// signature, so this router is mounted before the JSON body parser.
app.use('/api/payment', require('./routes/payment'));

app.use(express.json({ limit: '100kb' }));

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again in 15 minutes.' },
});

// Refuses the production database unless NODE_ENV=production, and says which
// database it opened. Both exist because a stale dev server pointed at Atlas
// is otherwise invisible until it has already written to real data.
connect(logger).catch(err => {
  logger.error(err.message);
  process.exit(1);
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/meta', require('./routes/meta'));

app.post('/api/register', registerLimiter, require('./routes/register'));
app.get('/api/verify/:token', require('./routes/verifyEmail'));

// Public results. Every visitor polls this while the fest is on, so the limit
// is generous — it is here to stop a script hammering the free tier, not to
// ration ordinary readers refreshing a scoreboard.
const resultsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});
app.use('/api/results', resultsLimiter, require('./routes/results'));

app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));
// Secretary accounts are managed by the admin, so this sits alongside the
// admin routes and uses the same guard.
app.use('/api/admin', require('./routes/staffAdmin'));

// Staff area: admin or sports secretary, each scoped to what they run.
app.use('/api/secretary', require('./routes/secretary'));

// Public per-sport pages. Shares the results rate limit: it is polled by the
// same visitors for the same reason.
app.use('/api/sports', resultsLimiter, require('./routes/sports'));

// Unknown /api path -> JSON, not Express's HTML error page.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Last line of defence: log the stack, tell the caller nothing useful.
app.use((err, req, res, _next) => {
  logger.error({ err: err.message, stack: err.stack }, 'unhandled error');
  captureException(err, { path: req.originalUrl, method: req.method });
  if (res.headersSent) return;
  res.status(500).json({ error: 'Something went wrong on our end.' });
});

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  logger.info({ port: PORT, env: process.env.NODE_ENV || 'development' }, 'server listening');
});

// A crash that takes the process down should say why first.
process.on('unhandledRejection', reason => {
  logger.error({ reason: String(reason) }, 'unhandled promise rejection');
  captureException(reason instanceof Error ? reason : new Error(String(reason)));
});
process.on('uncaughtException', err => {
  logger.error({ err: err.message, stack: err.stack }, 'uncaught exception');
  captureException(err);
  // Give the reporter a moment to flush before the process goes down.
  setTimeout(() => process.exit(1), 1000).unref();
});

// Render sends SIGTERM on deploy; finish in-flight requests first.
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down');
  server.close(() => process.exit(0));
});

module.exports = app;
