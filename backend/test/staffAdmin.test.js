// A key must exist before services/tokens is required, and it must not be
// the placeholder the module rejects.
process.env.JWT_SECRET = 'test-secret-not-used-anywhere-real-0123456789abcdef';

const test = require('node:test');
const { before, after, afterEach } = test;
const assert = require('node:assert/strict');
const util = require('node:util');
const { once } = require('node:events');

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const loggerModule = require('../services/logger');
const { signAdminToken, signSecretaryToken, signTeamToken } = require('../services/tokens');
const Secretary = require('../models/Secretary');
const { SPORTS } = require('../config/event');

// ---- watching everything that gets written down ----------------------------
//
// Installed BEFORE the router is required: it destructures { logger, audit }
// at load time, so swapping the export afterwards would watch nothing. The
// real audit still runs (its store skips the write with no connection), so
// the pino line it emits is captured too.

const calls = [];      // this test's logger/audit calls
const allCalls = [];   // every call in the file, for the final sweep
const issuedPasswords = new Set();

const record = (via, args) => {
  const entry = { via, args };
  calls.push(entry);
  allCalls.push(entry);
};

const { logger } = loggerModule;
const LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];
const realLevels = Object.fromEntries(LEVELS.map(level => [level, logger[level]]));
for (const level of LEVELS) logger[level] = (...args) => record(`logger.${level}`, args);

const realAudit = loggerModule.audit;
loggerModule.audit = (...args) => {
  record('audit', args);
  return realAudit(...args);
};

const router = require('../routes/staffAdmin');

/**
 * Everything an argument could say once it reaches a log line: util.inspect
 * shows an Error's message and stack, JSON.stringify whatever toJSON exposes.
 */
function deepString(value) {
  const inspected = util.inspect(value, {
    depth: null, maxArrayLength: null, maxStringLength: null, breakLength: Infinity,
  });
  let json = '';
  try {
    json = JSON.stringify(value, (_key, v) => (v instanceof Error
      ? { name: v.name, message: v.message, stack: v.stack, ...v }
      : v));
  } catch {
    // Circular: inspect has already covered it.
  }
  return `${inspected}\n${json}`;
}

const leaks = (entries, secret) => entries.filter(e => deepString(e.args).includes(secret));

function assertNotLogged(secret) {
  const found = leaks(calls, secret);
  assert.equal(found.length, 0, `a temporary password reached ${found.map(f => f.via).join(', ')}`);
}

const auditCalls = action => calls.filter(c => c.via === 'audit' && c.args[0] === action);

// ---- an in-memory Secretary collection ---------------------------------------
//
// The statics the router reaches are replaced; hashPassword stays real, since
// it is plain bcrypt and what it produces is part of what is under test.
// Documents are real Secretary documents, so toSelf() and the schema's own
// validation run exactly as they would against Atlas. Only the round trip to
// the database is faked.

const restorers = [];

function stub(obj, key, value) {
  const own = Object.prototype.hasOwnProperty.call(obj, key);
  const original = obj[key];
  obj[key] = value;
  restorers.push(() => {
    if (own) obj[key] = original;
    else delete obj[key];
  });
}

afterEach(() => {
  while (restorers.length) restorers.pop()();
  calls.length = 0;
});

const FAKE_HASH = `$2b$12$${'N'.repeat(53)}`;

function fakeDb(seed = []) {
  const docs = new Map();
  const counts = { find: 0, findOne: 0, findById: 0, create: 0, save: 0 };
  const db = { docs, counts, sortedBy: null, createError: null };

  const track = doc => {
    // An own property shadows Model.prototype.save for this document only.
    doc.save = async function save() {
      counts.save += 1;
      await this.validate();
      docs.set(String(this._id), this);
      return this;
    };
    docs.set(String(doc._id), doc);
    return doc;
  };

  db.seed = data => track(new Secretary({ passwordHash: FAKE_HASH, ...data }));
  for (const data of seed) db.seed(data);
  db.get = id => docs.get(String(id));

  stub(Secretary, 'find', () => {
    counts.find += 1;
    return {
      sort: async spec => {
        db.sortedBy = spec;
        return [...docs.values()].sort((a, b) => a.name.localeCompare(b.name));
      },
    };
  });

  stub(Secretary, 'findOne', async filter => {
    counts.findOne += 1;
    const match = [...docs.values()].find(d =>
      Object.entries(filter).every(([key, value]) => d[key] === value));
    return match || null;
  });

  // Mongoose casts the id before it queries and throws a CastError on one it
  // cannot cast. Doing the same here is what makes the 404 tests mean
  // something: without the route's own check they would come back 500.
  stub(Secretary, 'findById', async id => {
    counts.findById += 1;
    if (!mongoose.isValidObjectId(id)) throw new mongoose.Error.CastError('ObjectId', id, '_id');
    return docs.get(String(id)) || null;
  });

  stub(Secretary, 'create', async data => {
    counts.create += 1;
    if (db.createError) throw db.createError;
    const doc = new Secretary(data);
    await doc.validate();
    return track(doc);
  });

  return db;
}

// ---- the server --------------------------------------------------------------

let server;
let base;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', router);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/admin`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  for (const level of LEVELS) logger[level] = realLevels[level];
  loggerModule.audit = realAudit;
});

const ADMIN = signAdminToken('sportscomm');

async function call(method, path, { token = ADMIN, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (json && typeof json.temporaryPassword === 'string') issuedPasswords.add(json.temporaryPassword);
  return { status: res.status, body: json, text };
}

const HANDOVER = /^[A-Za-z0-9_-]{12}$/;
const newId = () => new mongoose.Types.ObjectId().toString();
const validCreate = extra => ({ username: 'volley.sec', name: 'Riya Shah', ...extra });

// Keep the fixtures honest: the tests below lean on these slugs existing.
test('the slugs these tests use are real sports', () => {
  const slugs = SPORTS.map(s => s.slug);
  for (const s of ['cricket', 'football', 'kabaddi', 'volleyball', 'chess']) assert.ok(slugs.includes(s), s);
});

// ---- who may call it at all ----------------------------------------------------

test('no token is 401, and nothing is read or written', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  const id = [...db.docs.keys()][0];

  for (const [method, path, body] of [
    ['GET', '/secretaries'],
    ['POST', '/secretaries', validCreate()],
    ['PATCH', `/secretaries/${id}`, { active: false }],
    ['POST', `/secretaries/${id}/password`],
  ]) {
    const res = await call(method, path, { token: null, body });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.deepEqual(res.body, { error: 'Authentication required' });
  }
  assert.deepEqual(db.counts, { find: 0, findOne: 0, findById: 0, create: 0, save: 0 });
});

test('a secretary, a team, or a forged admin token is refused', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  const id = [...db.docs.keys()][0];

  const refused = {
    // The very account being managed: a secretary must not reset their own
    // colleague's password or hand themselves another sport.
    secretary: signSecretaryToken({ _id: id, passwordChangedAt: new Date() }),
    team: signTeamToken({ registrationId: 'EC27-ABCDEFGH-123456', email: 'c@college.edu' }),
    forged: jwt.sign({ sub: 'sportscomm', role: 'admin' }, 'some-other-secret'),
  };

  for (const [who, token] of Object.entries(refused)) {
    for (const [method, path, body] of [
      ['GET', '/secretaries'],
      ['POST', '/secretaries', validCreate()],
      ['PATCH', `/secretaries/${id}`, { sports: ['cricket'] }],
      ['POST', `/secretaries/${id}/password`],
    ]) {
      const res = await call(method, path, { token, body });
      assert.equal(res.status, 401, `${who}: ${method} ${path}`);
      assert.deepEqual(res.body, { error: 'Invalid or expired session' });
    }
  }
  assert.deepEqual(db.counts, { find: 0, findOne: 0, findById: 0, create: 0, save: 0 });
});

// ---- the list --------------------------------------------------------------------

test('the list never carries a password hash', async () => {
  const hashes = [`$2b$12$${'A'.repeat(53)}`, `$2b$12$${'B'.repeat(53)}`];
  const db = fakeDb([
    { username: 'zsec', name: 'Zoya', passwordHash: hashes[0], active: false, sports: ['chess'] },
    { username: 'asec', name: 'Aman', passwordHash: hashes[1], email: 'aman@college.edu' },
  ]);

  const res = await call('GET', '/secretaries');
  assert.equal(res.status, 200);
  assert.deepEqual(db.sortedBy, { name: 1 });
  assert.deepEqual(res.body.secretaries.map(s => s.name), ['Aman', 'Zoya']);

  for (const s of res.body.secretaries) {
    assert.deepEqual(Object.keys(s).sort(), [
      'active', 'designation', 'email', 'id', 'lastLoginAt', 'mustChangePassword',
      'name', 'phone', 'sports', 'username',
    ]);
  }
  for (const hash of hashes) assert.equal(res.text.includes(hash), false, 'a hash was served');
  assert.equal(/passwordHash/i.test(res.text), false);
  assert.equal(res.body.secretaries[1].active, false);
});

test('a database failure on the list is a plain 500', async () => {
  fakeDb();
  stub(Secretary, 'find', () => ({
    sort: async () => {
      throw new Error('connection reset');
    },
  }));
  const res = await call('GET', '/secretaries');
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: 'Could not load secretaries' });
});

// ---- creating an account ---------------------------------------------------------

test('create refuses a username outside the pattern', async () => {
  const db = fakeDb();
  for (const username of ['', 'ab', 'a'.repeat(33), 'has space', 'semi;colon', 'émile', '<b>x</b>', undefined]) {
    const res = await call('POST', '/secretaries', { body: validCreate({ username }) });
    assert.equal(res.status, 400, JSON.stringify(username));
    assert.deepEqual(res.body, { error: 'Username: 3-32 characters, letters, digits, . _ -' });
  }
  assert.equal(db.counts.findOne + db.counts.create, 0);
});

test('create refuses a blank name', async () => {
  const db = fakeDb();
  for (const name of ['', '   ', undefined, null]) {
    const res = await call('POST', '/secretaries', { body: validCreate({ name }) });
    assert.equal(res.status, 400, JSON.stringify(name));
    assert.deepEqual(res.body, { error: 'A name is required' });
  }
  assert.equal(db.counts.create, 0);
});

test('create refuses an unknown sport, or sports that are not a list', async () => {
  const db = fakeDb();
  for (const sports of [['cricket', 'quidditch'], ['CRICKET'], 'cricket', { 0: 'cricket' }, [{}]]) {
    const res = await call('POST', '/secretaries', { body: validCreate({ sports }) });
    assert.equal(res.status, 400, JSON.stringify(sports));
    assert.deepEqual(res.body, { error: 'Unknown sport in the list' });
  }
  assert.equal(db.counts.create, 0);
});

test('create refuses an email that does not look like an address', async () => {
  const db = fakeDb();
  const tooLong = `${'a'.repeat(110)}@college.edu`; // 122 characters
  for (const email of ['not-an-email', 'a@b', 'a b@college.edu', '@college.edu', 'riya@', 'riya@@college.edu', 9825012345, tooLong]) {
    const res = await call('POST', '/secretaries', { body: validCreate({ email }) });
    assert.equal(res.status, 400, JSON.stringify(email));
    assert.deepEqual(res.body, { error: "That email address doesn't look right" });
  }
  assert.equal(db.counts.create, 0);
});

test('create answers 409 when the username already exists', async () => {
  const db = fakeDb([{ username: 'volley.sec', name: 'Someone Else' }]);
  // Normalised before it is looked up, so case and padding do not dodge it.
  const res = await call('POST', '/secretaries', { body: validCreate({ username: '  Volley.Sec ' }) });
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'That username is taken' });
  assert.equal(db.counts.create, 0);
});

test('create answers 409, not 500, when the username is taken between the check and the write', async () => {
  const db = fakeDb();
  db.createError = Object.assign(
    new Error('E11000 duplicate key error collection: energy-cup.secretaries index: username_1 dup key: { username: "volley.sec" }'),
    { name: 'MongoServerError', code: 11000, keyValue: { username: 'volley.sec' } }
  );

  const res = await call('POST', '/secretaries', { body: validCreate() });
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'That username is taken' });
  assert.equal(db.counts.create, 1, 'the race is at create, after findOne said it was free');
  assert.equal(calls.filter(c => c.via === 'logger.error').length, 0, 'a lost race is not a server fault');
  assert.equal(auditCalls('secretary.create').length, 0);
});

test('create turns a validation error into a 400 that names the field, not the value', async () => {
  const db = fakeDb();
  const longName = `Riya ${'Shah'.repeat(20)}`; // 85 characters; the schema allows 80

  const res = await call('POST', '/secretaries', { body: validCreate({ name: longName }) });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'That name is too long' });
  assert.equal(res.text.includes('Shah'), false, 'the rejected value was echoed back');
  assert.equal(db.docs.size, 0);

  // Logged as a rejection, by field name only: the value is personal data.
  const warned = calls.filter(c => c.via === 'logger.warn');
  assert.equal(warned.length, 1);
  assert.deepEqual(warned[0].args[0], { fields: ['name'] });
  assert.equal(leaks(calls, 'ShahShah').length, 0);
  assert.equal(calls.filter(c => c.via === 'logger.error').length, 0);
});

test('create issues a 12-character handover password and keeps only its hash', async () => {
  const db = fakeDb();
  const startedAt = Date.now();

  const res = await call('POST', '/secretaries', {
    body: {
      username: ' Volley.Sec ',
      name: '  Riya Shah ',
      designation: ' Volleyball Secretary ',
      phone: ' 98250 12345 ',
      email: ' Riya@College.EDU ',
      sports: ['volleyball', 'volleyball', 'chess', 'volleyball'],
    },
  });
  assert.equal(res.status, 201);

  const password = res.body.temporaryPassword;
  assert.match(password, HANDOVER);

  // What the admin sees.
  assert.equal('passwordHash' in res.body.secretary, false);
  assert.equal(res.body.secretary.username, 'volley.sec');
  assert.equal(res.body.secretary.name, 'Riya Shah');
  assert.equal(res.body.secretary.email, 'riya@college.edu');
  assert.equal(res.body.secretary.mustChangePassword, true);
  assert.deepEqual(res.body.secretary.sports, ['volleyball', 'chess']);

  // What is kept.
  assert.equal(db.docs.size, 1);
  const stored = db.get(res.body.secretary.id);
  assert.ok(stored, 'the response id is the stored id');
  assert.notEqual(stored.passwordHash, password);
  assert.equal(stored.passwordHash.includes(password), false);
  assert.match(stored.passwordHash, /^\$2[aby]\$12\$/);
  assert.equal(await bcrypt.compare(password, stored.passwordHash), true);
  assert.equal(stored.mustChangePassword, true);
  assert.ok(stored.passwordChangedAt instanceof Date, 'passwordChangedAt is set');
  assert.ok(stored.passwordChangedAt.getTime() >= startedAt - 1000);
  assert.ok(stored.passwordChangedAt.getTime() <= Date.now());
  assert.deepEqual([...stored.sports], ['volleyball', 'chess']);
  assert.equal(stored.designation, 'Volleyball Secretary');
  assert.equal(stored.phone, '98250 12345');
  assert.equal(stored.active, true);

  const audited = auditCalls('secretary.create');
  assert.equal(audited.length, 1);
  assert.deepEqual(audited[0].args[1], {
    by: 'sportscomm', username: 'volley.sec', sports: ['volleyball', 'chess'],
  });
  assertNotLogged(password);
});

test('create with no email, designation or sports stores the defaults', async () => {
  const db = fakeDb();
  const res = await call('POST', '/secretaries', { body: { username: 'chess.sec', name: 'Dev' } });
  assert.equal(res.status, 201);
  const stored = db.get(res.body.secretary.id);
  assert.equal(stored.email, '');
  assert.equal(stored.designation, 'Sports Secretary');
  assert.deepEqual([...stored.sports], []);
  assertNotLogged(res.body.temporaryPassword);
});

// ---- changing an account ---------------------------------------------------------

test('update changes the sports and suspends', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', sports: ['cricket'] }]);
  const id = [...db.docs.keys()][0];

  const res = await call('PATCH', `/secretaries/${id}`, {
    body: { sports: ['football', 'kabaddi', 'football'], active: false },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.secretary.sports, ['football', 'kabaddi']);
  assert.equal(res.body.secretary.active, false);
  assert.equal('passwordHash' in res.body.secretary, false);

  const stored = db.get(id);
  assert.deepEqual([...stored.sports], ['football', 'kabaddi']);
  assert.equal(stored.active, false);
  assert.equal(db.counts.save, 1);

  const audited = auditCalls('secretary.update');
  assert.equal(audited.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(audited[0].args[1])), {
    by: 'sportscomm',
    username: 'volleysec',
    before: { sports: ['cricket'], active: true },
    after: { sports: ['football', 'kabaddi'], active: false },
  });

  // And back again.
  const restored = await call('PATCH', `/secretaries/${id}`, { body: { active: true, sports: [] } });
  assert.equal(restored.status, 200);
  assert.equal(db.get(id).active, true);
  assert.deepEqual([...db.get(id).sports], []);
});

test('update edits contact details, clears an email, and ignores an active that is not a boolean', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', email: 'old@college.edu', active: true }]);
  const id = [...db.docs.keys()][0];

  const res = await call('PATCH', `/secretaries/${id}`, {
    body: { name: '  Riya S. ', phone: ' 9000000000 ', email: '   ', active: 'false' },
  });
  assert.equal(res.status, 200);
  const stored = db.get(id);
  assert.equal(stored.name, 'Riya S.');
  assert.equal(stored.phone, '9000000000');
  assert.equal(stored.email, '');
  assert.equal(stored.active, true, 'a string "false" must not suspend anyone');

  const next = await call('PATCH', `/secretaries/${id}`, { body: { email: ' New@College.edu ' } });
  assert.equal(next.status, 200);
  assert.equal(db.get(id).email, 'new@college.edu');
});

test('update refuses an unknown sport and leaves the account alone', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', sports: ['volleyball'] }]);
  const id = [...db.docs.keys()][0];

  for (const sports of [['volleyball', 'quidditch'], 'volleyball', null]) {
    const res = await call('PATCH', `/secretaries/${id}`, { body: { sports, name: 'Changed' } });
    assert.equal(res.status, 400, JSON.stringify(sports));
    assert.deepEqual(res.body, { error: 'Unknown sport in the list' });
  }
  assert.equal(db.counts.save, 0);
  assert.deepEqual([...db.get(id).sports], ['volleyball']);
  assert.equal(db.get(id).name, 'Riya', 'a refused request changed the document anyway');
});

test('update refuses a blank name before saving anything', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', active: true }]);
  const id = [...db.docs.keys()][0];

  for (const name of ['', '   ', '\t\n']) {
    const res = await call('PATCH', `/secretaries/${id}`, { body: { name, active: false } });
    assert.equal(res.status, 400, JSON.stringify(name));
    assert.deepEqual(res.body, { error: 'A name is required' });
  }
  assert.equal(db.counts.save, 0);
  assert.equal(db.get(id).name, 'Riya');
  assert.equal(db.get(id).active, true);
  assert.equal(auditCalls('secretary.update').length, 0);
});

test('update refuses an email that does not look like an address', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', email: 'riya@college.edu' }]);
  const id = [...db.docs.keys()][0];

  for (const email of ['riya', 'riya@college', 'riya @college.edu', `${'r'.repeat(110)}@college.edu`]) {
    const res = await call('PATCH', `/secretaries/${id}`, { body: { email } });
    assert.equal(res.status, 400, JSON.stringify(email));
    assert.deepEqual(res.body, { error: "That email address doesn't look right" });
  }
  assert.equal(db.counts.save, 0);
  assert.equal(db.get(id).email, 'riya@college.edu');
});

test('update of an id that is not an id is 404, not a CastError 500', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  for (const id of ['not-an-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz', 'hello-world!', '507f1f77bcf86cd79943901']) {
    const res = await call('PATCH', `/secretaries/${encodeURIComponent(id)}`, { body: { active: false } });
    assert.equal(res.status, 404, id);
    assert.deepEqual(res.body, { error: 'No such secretary' });
  }
  assert.equal(db.counts.findById, 0, 'a malformed id reached the database');
  assert.equal(calls.filter(c => c.via === 'logger.error').length, 0);
});

test('update of a secretary who does not exist is 404', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  const res = await call('PATCH', `/secretaries/${newId()}`, { body: { active: false } });
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'No such secretary' });
  assert.equal(db.counts.findById, 1);
  assert.equal(db.counts.save, 0);
});

test('update turns a validation error into a 400 that names the field', async () => {
  // An account saved before a limit was tightened: the stored designation is
  // over the schema's 60, so any save of it now fails validation, whatever
  // the organiser was changing.
  const db = fakeDb([{ username: 'volleysec', name: 'Riya', designation: `Head ${'x'.repeat(60)}` }]);
  const id = [...db.docs.keys()][0];

  const res = await call('PATCH', `/secretaries/${id}`, { body: { sports: ['chess'] } });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'That designation is too long' });
  assert.equal(/validation failed/i.test(res.text), false);
  assert.equal(calls.filter(c => c.via === 'logger.error').length, 0);
  assert.deepEqual(calls.find(c => c.via === 'logger.warn').args[0], { fields: ['designation'] });
  assert.equal(auditCalls('secretary.update').length, 0, 'an unsaved change was audited');
});

// ---- resetting a password --------------------------------------------------------

test('reset issues a fresh 12-character password and retires the old one', async () => {
  const oldPassword = 'the-old-one-1';
  const oldHash = await bcrypt.hash(oldPassword, 4);
  const oldEpoch = new Date(Date.now() - 60 * 60 * 1000);
  const db = fakeDb([{
    username: 'volleysec', name: 'Riya', passwordHash: oldHash,
    mustChangePassword: false, passwordChangedAt: oldEpoch,
  }]);
  const id = [...db.docs.keys()][0];
  const tokenBefore = jwt.decode(signSecretaryToken(db.get(id)));

  const res = await call('POST', `/secretaries/${id}/password`);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['temporaryPassword']);
  const first = res.body.temporaryPassword;
  assert.match(first, HANDOVER);

  const stored = db.get(id);
  assert.notEqual(stored.passwordHash, oldHash);
  assert.notEqual(stored.passwordHash, first);
  assert.equal(await bcrypt.compare(first, stored.passwordHash), true);
  assert.equal(await bcrypt.compare(oldPassword, stored.passwordHash), false);
  assert.equal(stored.mustChangePassword, true);
  assert.ok(stored.passwordChangedAt > oldEpoch, 'passwordChangedAt did not move forward');
  // That epoch is what ends every session issued before the reset.
  assert.notEqual(tokenBefore.pwAt, stored.passwordChangedAt.getTime());
  assert.equal(db.counts.save, 1);

  const audited = auditCalls('secretary.password.reset');
  assert.equal(audited.length, 1);
  assert.deepEqual(audited[0].args[1], { by: 'sportscomm', username: 'volleysec' });
  assertNotLogged(first);

  // A second reset, of an account still on its handover password, replaces
  // that one too and must again end the sessions issued under it.
  const firstEpoch = stored.passwordChangedAt.getTime();
  const tokenMid = jwt.decode(signSecretaryToken(db.get(id)));
  const again = await call('POST', `/secretaries/${id}/password`);
  assert.equal(again.status, 200);
  const second = again.body.temporaryPassword;
  assert.match(second, HANDOVER);
  assert.notEqual(second, first);
  assert.equal(await bcrypt.compare(second, db.get(id).passwordHash), true);
  assert.equal(await bcrypt.compare(first, db.get(id).passwordHash), false);
  assert.ok(db.get(id).passwordChangedAt.getTime() > firstEpoch, 'second reset did not move the epoch');
  assert.notEqual(tokenMid.pwAt, db.get(id).passwordChangedAt.getTime());
  assertNotLogged(second);
});

test('reset of an id that is not an id is 404, and of a missing one too', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  for (const id of ['not-an-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz']) {
    const res = await call('POST', `/secretaries/${id}/password`);
    assert.equal(res.status, 404, id);
    assert.deepEqual(res.body, { error: 'No such secretary' });
  }
  assert.equal(db.counts.findById, 0);

  const missing = await call('POST', `/secretaries/${newId()}/password`);
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: 'No such secretary' });
  assert.equal(db.counts.save, 0);
  assert.equal(auditCalls('secretary.password.reset').length, 0);
});

test('a failed save during a reset does not hand out a password', async () => {
  const db = fakeDb([{ username: 'volleysec', name: 'Riya' }]);
  const id = [...db.docs.keys()][0];
  let attempted = null;
  db.get(id).save = async function save() {
    attempted = this.passwordHash;
    throw new Error('write concern timeout');
  };

  const res = await call('POST', `/secretaries/${id}/password`);
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: 'Could not reset that password' });
  assert.ok(attempted, 'the save was reached');
  assert.equal(auditCalls('secretary.password.reset').length, 0);
});

// ---- nothing secret is written down ----------------------------------------------

test('the leak check itself notices a password, wherever it is hidden', () => {
  // Without this, a deepString that lost the nested value would pass every
  // assertNotLogged above while checking nothing.
  const secret = 'Zx9_-Qw3Er7T';
  const hidden = [
    [{ err: new Error(`bad password ${secret}`) }, 'failed'],
    [{ deep: { deeper: { list: [{ temporaryPassword: secret }] } } }],
    ['secretary.create', { before: { note: `was ${secret}` } }],
  ];
  for (const args of hidden) assert.equal(leaks([{ via: 'x', args }], secret).length, 1);
  assert.equal(leaks([{ via: 'x', args: [{ fine: true }] }], secret).length, 0);
});

test('no logger or audit call in this file ever carried a temporary password', () => {
  // Runs last: node:test runs a file's top-level tests in order.
  assert.ok(issuedPasswords.size >= 4, `only ${issuedPasswords.size} passwords were issued; the sweep is thin`);
  assert.ok(allCalls.some(c => c.via === 'audit'), 'no audit call was captured; the spy is not wired');
  assert.ok(allCalls.some(c => c.via === 'logger.info'), 'the audit pino line was not captured');
  for (const password of issuedPasswords) {
    const found = leaks(allCalls, password);
    assert.equal(found.length, 0, `a temporary password reached ${found.map(f => f.via).join(', ')}`);
  }
});
