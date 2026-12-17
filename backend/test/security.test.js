// A key must exist before services/tokens is required, and it must not be
// the placeholder the module rejects.
process.env.JWT_SECRET = 'test-secret-not-used-anywhere-real-0123456789abcdef';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPassCode, verifyPassCode } = require('../services/tokens');
const { resolveUri, databaseName, redact } = require('../config/database');
const { maskEmail, maskPhone } = require('../services/logger');

// ---- venue passes -------------------------------------------------------
// The QR on an invoice is what gets a contingent through the gate. These
// tests are the difference between a pass and a drawing of a pass.

test('a genuine pass round-trips', () => {
  const id = 'EC27-ABCDEFGH-123456';
  assert.equal(verifyPassCode(createPassCode(id)), id);
});

test('the same registration always yields the same code', () => {
  // So a reprinted or re-emailed invoice is still valid at the gate.
  const id = 'EC27-ABCDEFGH-123456';
  assert.equal(createPassCode(id), createPassCode(id));
});

test('a forged signature is rejected', () => {
  const id = 'EC27-ABCDEFGH-123456';
  assert.equal(verifyPassCode(`${id}.${'0'.repeat(20)}`), null);
  assert.equal(verifyPassCode(`${id}.deadbeefdeadbeefdead`), null);
});

test('a real signature cannot be replayed for another team', () => {
  const mine = createPassCode('EC27-ABCDEFGH-123456');
  const signature = mine.split('.')[1];
  assert.equal(verifyPassCode(`EC27-SOMEONEELSE-999.${signature}`), null);
});

test('malformed input is rejected, never thrown on', () => {
  for (const bad of ['', '   ', 'hello', 'EC27-ABC', 'EC27-ABC.', '.abc', null,
    undefined, 42, {}, [], "'; DROP TABLE--", 'EC27-ABC.' + 'z'.repeat(20)]) {
    assert.equal(verifyPassCode(bad), null, `accepted ${JSON.stringify(bad)}`);
  }
});

test('a pass is case-insensitive, as a scanner or typist may send it', () => {
  const id = 'EC27-ABCDEFGH-123456';
  assert.equal(verifyPassCode(createPassCode(id).toLowerCase()), id);
});

// ---- database guard -----------------------------------------------------
// This is the guard that stops a laptop writing into real registrations.

const PROD = 'mongodb+srv://u:p@c0.mongodb.net/energy-cup';
const DEV = 'mongodb+srv://u:p@c0.mongodb.net/energy-cup-dev';

test('development is refused the production database', () => {
  assert.throws(() => resolveUri({ MONGODB_URI: PROD, NODE_ENV: 'development' }),
    /Refusing to use the production database/);
  // An unset NODE_ENV is the dangerous default, and must be refused too.
  assert.throws(() => resolveUri({ MONGODB_URI: PROD }),
    /Refusing to use the production database/);
});

test('production, dev databases and the explicit override are allowed', () => {
  assert.equal(resolveUri({ MONGODB_URI: PROD, NODE_ENV: 'production' }).name, 'energy-cup');
  assert.equal(resolveUri({ MONGODB_URI: DEV, NODE_ENV: 'development' }).name, 'energy-cup-dev');
  assert.equal(
    resolveUri({ MONGODB_URI: PROD, NODE_ENV: 'development', ALLOW_PROD_DB: 'yes' }).name,
    'energy-cup'
  );
});

test('with nothing configured it falls back to a local dev database', () => {
  const r = resolveUri({});
  assert.equal(r.name, 'energy-cup-dev');
  assert.match(r.uri, /^mongodb:\/\/localhost/);
});

test('database names are read correctly, query string and all', () => {
  assert.equal(databaseName(PROD + '?retryWrites=true&w=majority'), 'energy-cup');
  assert.equal(databaseName('mongodb://localhost:27017/plain'), 'plain');
  assert.equal(databaseName('not a uri'), '');
  assert.equal(databaseName(undefined), '');
});

test('credentials never survive into a log line', () => {
  const out = redact('mongodb+srv://realuser:hunter2@c0.mongodb.net/energy-cup');
  assert.ok(!out.includes('hunter2'), 'password leaked');
  assert.ok(!out.includes('realuser'), 'username leaked');
  assert.ok(out.includes('c0.mongodb.net'), 'host should still be visible');
});

// ---- personal data in logs ---------------------------------------------

test('emails and phones are masked before logging', () => {
  assert.equal(maskEmail('captain@college.edu'), 'c***@college.edu');
  assert.equal(maskEmail('not-an-email'), '');
  assert.equal(maskEmail(''), '');
  assert.equal(maskPhone('9825012345'), '***2345');
  assert.equal(maskPhone('+91 98250 12345'), '***2345');
  assert.equal(maskPhone('12'), '');
});
