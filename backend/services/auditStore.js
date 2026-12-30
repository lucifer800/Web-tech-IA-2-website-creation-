const mongoose = require('mongoose');

const AuditEvent = require('../models/AuditEvent');

/**
 * Writing the audit trail down.
 *
 * Kept apart from logger.js because this one talks to the database and the
 * logger must not: logger.js is required by almost everything, and a model
 * import there is a load-order cycle waiting to happen.
 */

// Anything whose NAME looks like a secret, at any depth. A path list of the
// kind pino's redact takes cannot work here: `before` and `after` are
// arbitrary objects, and the next developer to write
// audit('secretary.password.reset', { temporaryPassword }) would not match
// any path anyone thought to list. Matching on the shape of the name
// catches the key nobody predicted, which is the only kind that leaks.
const SECRET_KEY = /pass|secret|token|hash|otp|auth|cookie|credential|razorpay|apikey|api_key/i;

// A snapshot is a few fields of a fixture. Anything far bigger is a mistake
// -- a whole request body, a populated document -- and storing it would put
// the collection's growth in the hands of whoever writes the next call site.
const MAX_DEPTH = 6;
const MAX_SERIALISED = 16 * 1024;

const REDACTED = '[redacted]';

/** Strip anything secret-looking, and refuse to recurse forever. */
function scrub(value, depth = 0) {
  if (value == null) return value;
  if (value instanceof Date) return value;

  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;

  // Past the cap, keep the fact that something was there without the shape.
  if (depth >= MAX_DEPTH) return '[too deep]';

  if (Array.isArray(value)) {
    if (value.length > 100) return `[${value.length} items]`;
    return value.map(v => scrub(v, depth + 1));
  }

  if (t !== 'object') return undefined;

  // A Mongoose document would otherwise serialise its whole internal state,
  // and structuredClone throws on one outright.
  const plain = typeof value.toObject === 'function' ? value.toObject() : value;

  const out = {};
  for (const [key, inner] of Object.entries(plain)) {
    if (key.startsWith('$') || key === '__v') continue;
    out[key] = SECRET_KEY.test(key) ? REDACTED : scrub(inner, depth + 1);
  }
  return out;
}

/** Keep a snapshot from growing without bound, whatever a caller passes. */
function capped(value) {
  const scrubbed = scrub(value);
  if (scrubbed === undefined) return undefined;
  let text;
  try {
    text = JSON.stringify(scrubbed);
  } catch {
    // Circular, or something that will not serialise. Better a marker than
    // a write that throws on the audit path.
    return '[unserialisable]';
  }
  if (text && text.length > MAX_SERIALISED) {
    return `[too large: ${text.length} bytes]`;
  }
  return scrubbed;
}

// Which call sites carry an identifier, and under which of their own names.
// Every site spells it differently; none of them is going to be rewritten to
// suit the schema.
const ID_KEYS = ['matchId', 'registrationId', 'secretaryId', 'id'];

const SUBJECT_BY_PREFIX = {
  match: 'match',
  registration: 'registration',
  secretary: 'secretary',
  sport: 'sport',
  medal: 'medal',
  checkin: 'registration',
};

// Events that are a record of when a named person was working rather than of
// a decision anyone can dispute. Kept long enough to investigate a break-in,
// not long enough to become a timesheet.
const SHORT_LIVED = new Set(['secretary.login', 'secretary.password.change']);
const SHORT_DAYS = 90;

/** Turn a call site's own shape into the columns the collection indexes. */
function normalise(action, details, now) {
  const d = details && typeof details === 'object' ? { ...details } : {};

  const actor = d.by != null ? String(d.by) : '';
  delete d.by;

  let actorKind = typeof d.as === 'string' ? d.as : '';
  delete d.as;
  if (!['admin', 'secretary', 'system'].includes(actorKind)) {
    // Only some routes pass `as`. Anything else that names an actor is an
    // organiser working through the shared admin credential. A kind the
    // caller states explicitly -- the payment webhook says 'system' -- is
    // kept, or Razorpay's automatic transitions would be filed as though an
    // organiser had made them by hand, which is the one distinction the
    // payment history exists to draw.
    actorKind = actor ? 'admin' : 'system';
  }

  let subjectId = '';
  for (const key of ID_KEYS) {
    if (d[key] != null && d[key] !== '') {
      subjectId = String(d[key]);
      delete d[key];
      break;
    }
  }

  const sport = d.sport != null ? String(d.sport) : '';
  // `sport` stays in details as well for medal.set, where it is the subject
  // rather than a label; the column is what the index needs.
  if (SUBJECT_BY_PREFIX[String(action).split('.')[0]] !== 'sport') delete d.sport;

  const before = capped(d.before);
  const after = capped(d.after);
  delete d.before;
  delete d.after;

  const rest = capped(d);
  const retainUntil = SHORT_LIVED.has(action)
    ? new Date(now.getTime() + SHORT_DAYS * 24 * 60 * 60 * 1000)
    : undefined;

  return {
    action: String(action),
    actor,
    actorKind,
    subjectType: SUBJECT_BY_PREFIX[String(action).split('.')[0]] || '',
    subjectId,
    sport,
    before,
    after,
    details: rest && Object.keys(rest).length ? rest : undefined,
    at: now,
    retainUntil,
  };
}

// A write that fails has nowhere good to complain to: stdout is the very
// thing this module exists to replace. So failures are counted, and the
// count is served on the health endpoint, where a silent total failure
// becomes something somebody can actually notice.
const stats = { written: 0, failed: 0, skipped: 0, lastError: null, lastErrorAt: null };

// Writes still in flight. Render sends SIGTERM on every deploy and
// server.close fires as soon as the last socket closes -- which is before a
// write started microseconds earlier has reached Atlas. Without this the
// record most worth keeping, the one from the last save before a deploy, is
// the one reliably lost.
const inFlight = new Set();

function record(action, details) {
  try {
    // A disconnected Mongoose buffers an operation for ten seconds and then
    // fails, holding the snapshot all the while. Better a counted skip.
    if (mongoose.connection.readyState !== 1) {
      stats.skipped += 1;
      return null;
    }

    const doc = normalise(action, details, new Date());

    const promise = AuditEvent.create(doc).then(
      () => {
        stats.written += 1;
      },
      err => {
        stats.failed += 1;
        // The name, never the message: a Mongoose cast error quotes the
        // offending value, and the offending value is what was being
        // redacted a moment ago.
        stats.lastError = err?.name || 'Error';
        stats.lastErrorAt = new Date();
      }
    );

    inFlight.add(promise);
    promise.finally(() => inFlight.delete(promise));
    return promise;
  } catch (err) {
    // Normalising, or constructing the model, threw. A .catch() on the
    // promise would never have seen this, and an audit write must not be
    // able to turn an already-saved score into a 500.
    stats.failed += 1;
    stats.lastError = err?.name || 'Error';
    stats.lastErrorAt = new Date();
    return null;
  }
}

/** Let in-flight writes land before the process goes away. */
async function flush(ms = 5000) {
  if (!inFlight.size) return;
  await Promise.race([
    Promise.allSettled([...inFlight]),
    new Promise(resolve => setTimeout(resolve, ms)),
  ]);
}

function auditStats() {
  return { ...stats, inFlight: inFlight.size };
}

module.exports = { record, flush, auditStats, normalise, scrub, capped, SHORT_LIVED };
