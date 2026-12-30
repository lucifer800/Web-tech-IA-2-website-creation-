const test = require('node:test');
const assert = require('node:assert');

const { normalise, scrub, capped, SHORT_LIVED } = require('../services/auditStore');
const { matchSnapshot, applyMatchInput } = require('../services/results');
const { SPORTS } = require('../config/event');

const SLUGS = SPORTS.map(s => s.slug);
const NOW = new Date('2027-02-11T15:00:00.000Z');

// The payloads the fourteen call sites really pass, copied from the routes.
// This is the list that matters: the first design stored rows from these that
// named nobody and nothing, while looking perfectly healthy.
const REAL_CALLS = [
  ['match.update', { by: 'riya', as: 'secretary', sport: 'volleyball', matchId: 'm1', before: {}, after: {} }],
  ['match.update', { id: 'm2', sport: 'kabaddi', before: {}, after: {}, by: 'sportscomm' }],
  ['match.create', { id: 'm3', sport: 'cricket', by: 'sportscomm' }],
  ['match.create', { by: 'riya', as: 'secretary', sport: 'volleyball', matchId: 'm4' }],
  ['match.delete', { id: 'm5', sport: 'chess', before: {}, by: 'sportscomm' }],
  ['medal.set', { sport: 'chess', category: 'men', before: null, after: {}, by: 'sportscomm' }],
  ['registration.update', { by: 'sportscomm', registrationId: 'EC27-1', before: {}, after: {} }],
  ['checkin', { by: 'sportscomm', registrationId: 'EC27-2' }],
  ['secretary.create', { by: 'sportscomm', username: 'volleysec', sports: ['volleyball'] }],
  ['secretary.update', { by: 'sportscomm', username: 'volleysec' }],
  ['secretary.password.reset', { by: 'sportscomm', username: 'volleysec' }],
  ['secretary.login', { by: 'volleysec', sports: ['volleyball'] }],
  ['secretary.password.change', { by: 'volleysec' }],
  ['sport.profile.update', { by: 'riya', as: 'secretary', sport: 'volleyball', before: {}, after: {} }],
  ['payment.paid', { registrationId: 'EC27-3', before: {}, after: {}, by: 'razorpay', as: 'system' }],
];

test('every real call site produces a row that names who did it', () => {
  for (const [action, details] of REAL_CALLS) {
    const row = normalise(action, details, NOW);
    assert.ok(row.actor, `${action} stored no actor`);
    assert.strictEqual(row.action, action);
  }
});

test('every call site that names a subject keeps it in the indexed column', () => {
  // These are the actions a history is queried by: "show me this fixture".
  const withSubject = REAL_CALLS.filter(([, d]) =>
    d.matchId || d.id || d.registrationId
  );
  assert.ok(withSubject.length >= 7, 'test list drifted from the routes');
  for (const [action, details] of withSubject) {
    const row = normalise(action, details, NOW);
    assert.ok(row.subjectId, `${action} stored no subjectId`);
  }
});

test('an actor is attributed to the right kind of account', () => {
  assert.strictEqual(normalise('match.update', { by: 'riya', as: 'secretary' }, NOW).actorKind, 'secretary');
  assert.strictEqual(normalise('match.update', { by: 'sportscomm' }, NOW).actorKind, 'admin');
  assert.strictEqual(normalise('payment.paid', { by: 'razorpay', as: 'system' }, NOW).actorKind, 'system');
});

test('nothing a call site passes is silently thrown away', () => {
  // The keys that are not columns still have to land somewhere: a medal's
  // podium is the whole content of the event.
  const row = normalise('secretary.create', { by: 'a', username: 'volleysec', sports: ['volleyball'] }, NOW);
  assert.strictEqual(row.details.username, 'volleysec');
  assert.deepStrictEqual(row.details.sports, ['volleyball']);
});

test('a fixture is filed under its sport so one sport can be read alone', () => {
  assert.strictEqual(normalise('match.update', { sport: 'kabaddi', by: 'a' }, NOW).sport, 'kabaddi');
});

// --- redaction ---------------------------------------------------------

test('a secret is not stored however the key is spelled', () => {
  for (const key of ['password', 'temporaryPassword', 'newPassword', 'passwordHash',
                     'verifyTokenHash', 'apiKey', 'razorpayPaymentId', 'authToken']) {
    const row = normalise('x', { by: 'a', [key]: 'hunter2' }, NOW);
    assert.strictEqual(
      JSON.stringify(row).includes('hunter2'), false,
      `${key} leaked into the stored row`
    );
  }
});

test('a secret buried deep in a snapshot is still not stored', () => {
  const row = normalise('x', { by: 'a', before: { a: { b: { temporaryPassword: 'hunter2' } } } }, NOW);
  assert.strictEqual(JSON.stringify(row).includes('hunter2'), false);
});

test('a snapshot too deep to be a snapshot is cut off, not followed forever', () => {
  let deep = { end: 'bottom' };
  for (let i = 0; i < 40; i += 1) deep = { nest: deep };
  const out = capped(deep);
  assert.ok(JSON.stringify(out).includes('[too deep]'));
});

test('something circular is marked rather than thrown', () => {
  const loop = { name: 'a' };
  loop.self = loop;
  // Must not throw: an audit write cannot be allowed to break the save.
  assert.doesNotThrow(() => capped(loop));
});

test('an oversized payload is replaced by a note about its size', () => {
  const huge = { blob: 'x'.repeat(40000) };
  const out = capped(huge);
  assert.strictEqual(typeof out, 'string');
  assert.match(out, /too large/);
});

test('a Mongoose-style document is flattened rather than serialised whole', () => {
  const fake = { toObject: () => ({ name: 'PDEU', score: 2 }), $__: 'internal state' };
  assert.deepStrictEqual(scrub(fake), { name: 'PDEU', score: 2 });
});

// --- retention ----------------------------------------------------------

test('a score change is kept until somebody deletes it on purpose', () => {
  const row = normalise('match.update', { by: 'a', matchId: 'm1' }, NOW);
  assert.strictEqual(row.retainUntil, undefined);
});

test('a record of when a person was working is not kept indefinitely', () => {
  for (const action of SHORT_LIVED) {
    const row = normalise(action, { by: 'volleysec' }, NOW);
    assert.ok(row.retainUntil instanceof Date, `${action} has no expiry`);
    assert.ok(row.retainUntil > NOW);
  }
});

// --- the snapshot, which is the point of the whole thing ----------------

test('reassigning a walkover is visible in the record', () => {
  // The case the first design could not show: the published winner changes
  // and neither score moves, so a score-only snapshot records a no-op.
  const match = {
    sport: 'kabaddi', status: 'finished', outcome: 'walkover', wonBy: 'A',
    teamA: { name: 'PDEU', score: null, detail: {} },
    teamB: { name: 'Nirma', score: null, detail: {} },
  };
  const before = matchSnapshot(match);
  applyMatchInput(match, { wonBy: 'B' }, { sportSlugs: SLUGS });
  const after = matchSnapshot(match);
  assert.notDeepStrictEqual(before, after, 'the winner changed and the record did not');
  assert.strictEqual(before.wonBy, 'A');
  assert.strictEqual(after.wonBy, 'B');
});

test('correcting a sheet is visible even when the score does not move', () => {
  // Volleyball: set two was keyed 25-23, the sheet says 25-22. Sets won, and
  // therefore the score, are unchanged — but the record must still show it.
  const match = {
    sport: 'volleyball', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: null, detail: { setPoints: [25, 23, 15] } },
    teamB: { name: 'Nirma', score: null, detail: { setPoints: [20, 25, 11] } },
  };
  applyMatchInput(match, {}, { sportSlugs: SLUGS });
  const before = matchSnapshot(match);
  applyMatchInput(match, { teamB: { detail: { setPoints: [20, 25, 12] } } }, { sportSlugs: SLUGS });
  const after = matchSnapshot(match);
  assert.strictEqual(before.teamA.score, after.teamA.score, 'this test needs the score to be unchanged');
  assert.notDeepStrictEqual(before, after, 'the sheet changed and the record did not');
});

test('a snapshot is a copy, not a window onto the live document', () => {
  // Taken before a change and read after it: if it aliased the document the
  // before and after would be the same object and every row would be a no-op.
  const match = {
    sport: 'frisbee', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: 5, detail: { goals: 5 } },
    teamB: { name: 'Nirma', score: 3, detail: { goals: 3 } },
  };
  const before = matchSnapshot(match);
  applyMatchInput(match, { teamA: { detail: { goals: 9 } } }, { sportSlugs: SLUGS });
  assert.strictEqual(before.teamA.detail.goals, 5, 'the snapshot moved with the document');
  assert.strictEqual(match.teamA.score, 9);
});

test('a deleted fixture can still be described from its record', () => {
  const match = {
    sport: 'chess', status: 'finished', round: 'sf', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: 5, detail: { boardResults: [0, 2, 1, 2] } },
    teamB: { name: 'Nirma', score: 3, detail: { boardResults: [2, 0, 1, 0] } },
    note: '',
  };
  const row = normalise('match.delete', { id: 'm5', sport: 'chess', before: matchSnapshot(match), by: 'a' }, NOW);
  assert.strictEqual(row.before.teamA.score, 5);
  assert.deepStrictEqual(row.before.teamA.detail.boardResults, [0, 2, 1, 2]);
});

test('an empty sheet survives as an empty sheet', () => {
  // Mongoose strips empty objects out of a Mixed path by default, which makes
  // "the sheet was blank" indistinguishable from "nobody recorded the sheet".
  const row = normalise('match.update', { by: 'a', matchId: 'm', before: { teamA: { detail: {} } } }, NOW);
  assert.deepStrictEqual(row.before.teamA.detail, {});
});
