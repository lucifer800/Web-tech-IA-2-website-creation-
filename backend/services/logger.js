const pino = require('pino');

const isProduction = process.env.NODE_ENV === 'production';

// JSON to stdout: Render ships it as-is, and it stays greppable.
const logger = pino({
  level: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
  // Belt and braces — nothing here should ever carry a secret, but a future
  // caller logging a whole request object must not leak one.
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'token',
      'body.password',
      'MONGODB_URI',
    ],
    censor: '[redacted]',
  },
  base: undefined, // drop pid/hostname; Render already labels the service
});

// Email addresses and phone numbers are personal data. When we log who did
// what, log enough to trace a problem and no more.
function maskEmail(email) {
  const s = String(email || '');
  const at = s.indexOf('@');
  if (at < 1) return '';
  return `${s[0]}***${s.slice(at)}`;
}

function maskPhone(phone) {
  const s = String(phone || '').replace(/\D/g, '');
  return s.length < 4 ? '' : `***${s.slice(-4)}`;
}

// One line per request, written when the response finishes so it carries the
// status and duration. Health checks are skipped; Render polls them often.
function requestLogger(req, res, next) {
  if (req.path === '/api/health') return next();

  const start = process.hrtime.bigint();
  // Express rewrites req.url/req.path as it dispatches into a mounted router,
  // so by the time 'finish' fires /api/admin/stats reads as /stats. Keep the
  // original here, and drop the query string: it can carry a search term.
  const method = req.method;
  const path = (req.originalUrl || req.url || '').split('?')[0];

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const entry = { method, path, status: res.statusCode, ms: Math.round(ms) };
    if (res.statusCode >= 500) logger.error(entry, 'request failed');
    else if (res.statusCode >= 400) logger.warn(entry, 'request rejected');
    else logger.info(entry, 'request');
  });

  next();
}

// Deliberate, separate stream for anything an organiser changes. When a row
// looks wrong later, this is what says who touched it and when.
//
// Written twice, on purpose. The pino line keeps the shape the call sites
// already use and stays greppable while the process lives; the stored row is
// the one still there after Render recycles the container, which is when a
// score dispute actually gets raised.
function audit(action, details) {
  logger.info({ audit: true, action, ...details }, `audit: ${action}`);

  // Required here rather than at the top of the file: this module is pulled
  // in by nearly everything, and the store reaches a Mongoose model, so a
  // top-level import would make the load order matter. Node caches it.
  try {
    // eslint-disable-next-line global-require
    require('./auditStore').record(action, details);
  } catch (err) {
    // The audit trail failing must never be the reason a save fails. The
    // store swallows its own errors; this guards the require itself.
    logger.error({ err: err?.name }, 'audit store unavailable');
  }
}

module.exports = { logger, requestLogger, audit, maskEmail, maskPhone };
