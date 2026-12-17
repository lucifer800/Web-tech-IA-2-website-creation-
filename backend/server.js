const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { logger, requestLogger } = require('./services/logger');
const { connect } = require('./config/database');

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
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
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

app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));

// Unknown /api path -> JSON, not Express's HTML error page.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Last line of defence: log the stack, tell the caller nothing useful.
app.use((err, _req, res, _next) => {
  logger.error({ err: err.message, stack: err.stack }, 'unhandled error');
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
});
process.on('uncaughtException', err => {
  logger.error({ err: err.message, stack: err.stack }, 'uncaught exception');
  process.exit(1);
});

// Render sends SIGTERM on deploy; finish in-flight requests first.
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down');
  server.close(() => process.exit(0));
});

module.exports = app;
