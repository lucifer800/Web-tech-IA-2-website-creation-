const { logger } = require('./logger');

// Error tracking is opt-in. With no SENTRY_DSN set nothing is loaded, nothing
// is sent, and no third party sees a single request — which is also why the
// SDK is required lazily rather than at the top of the file.

let Sentry = null;

function initMonitoring() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    logger.debug('Sentry disabled (no SENTRY_DSN)');
    return false;
  }

  try {
    Sentry = require('@sentry/node');
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV || 'development',
      // Registrants' names, emails and phone numbers are not ours to ship to
      // a third party just because something threw.
      sendDefaultPii: false,
      // Sample traces lightly; the free tier has a modest quota and this is a
      // small event site, not a service that needs performance profiling.
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0.1),
      beforeSend(event) {
        // Belt and braces: strip anything that could carry a secret or a
        // registrant's details if a future handler attaches them.
        if (event.request) {
          delete event.request.data;
          delete event.request.cookies;
          if (event.request.headers) {
            delete event.request.headers.authorization;
            delete event.request.headers.cookie;
          }
        }
        return event;
      },
    });
    logger.info({ environment: process.env.NODE_ENV }, 'Sentry enabled');
    return true;
  } catch (err) {
    // A monitoring failure must never stop the server from serving.
    logger.error({ err }, 'Sentry failed to initialise; continuing without it');
    Sentry = null;
    return false;
  }
}

function captureException(err, context) {
  if (!Sentry) return;
  try {
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
    /* never let the reporter throw inside an error handler */
  }
}

module.exports = { initMonitoring, captureException };
