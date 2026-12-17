const mongoose = require('mongoose');

// The database that holds real registrations. Anything not running with
// NODE_ENV=production is refused access to it, because the usual accident is
// a laptop or a stale dev server still pointed at Atlas: a test entry then
// lands among real teams, or a cleanup wipes rows that mattered.
const PRODUCTION_DB = process.env.PRODUCTION_DB_NAME || 'energy-cup';
const DEFAULT_URI = 'mongodb://localhost:27017/energy-cup-dev';

// mongodb+srv://user:pass@host/<name>?opts -> <name>
function databaseName(uri) {
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri || '');
  return match ? decodeURIComponent(match[1]) : '';
}

// Never let a connection string reach a log or an error message.
function redact(uri) {
  return String(uri || '').replace(/\/\/[^@]*@/, '//***:***@');
}

function resolveUri(env = process.env) {
  const uri = env.MONGODB_URI || DEFAULT_URI;
  const name = databaseName(uri);
  const isProduction = env.NODE_ENV === 'production';

  if (!isProduction && name === PRODUCTION_DB && env.ALLOW_PROD_DB !== 'yes') {
    throw new Error(
      `Refusing to use the production database "${name}" with NODE_ENV=` +
      `${env.NODE_ENV || 'undefined'}.\n` +
      `  Point MONGODB_URI at a development database (for example ` +
      `.../${PRODUCTION_DB}-dev), or set ALLOW_PROD_DB=yes if you really mean it.`
    );
  }

  return { uri, name, isProduction };
}

async function connect(log = console) {
  const { uri, name, isProduction } = resolveUri();

  // Always say which database this process is talking to. A stale server
  // pointed at the wrong one is otherwise invisible until damage is done.
  (log.info || console.log).call(log, `Connecting to MongoDB database "${name}" at ${redact(uri)}`);

  mongoose.connection.on('disconnected', () => {
    (log.warn || console.warn).call(log, 'MongoDB disconnected');
  });
  mongoose.connection.on('reconnected', () => {
    (log.info || console.log).call(log, 'MongoDB reconnected');
  });

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
    (log.info || console.log).call(log, `MongoDB connected (${name})`);
  } catch (err) {
    (log.error || console.error).call(log, `MongoDB connection failed: ${err.message}`);
    // In production a server that cannot reach its database can only serve
    // errors; failing fast lets the platform restart it.
    if (isProduction) process.exit(1);
  }

  return mongoose.connection;
}

module.exports = { connect, resolveUri, databaseName, redact, PRODUCTION_DB, DEFAULT_URI };
