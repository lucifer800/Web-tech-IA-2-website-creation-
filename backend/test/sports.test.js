process.env.JWT_SECRET = 'test-secret-not-used-anywhere-real-0123456789abcdef';

const test = require('node:test');
const assert = require('node:assert/strict');

const { tableFrom, withQualification, applyProfileInput, sportPageFrom } = require('../services/sports');
const { canManageSport } = require('../middleware/auth');

const m = (a, sa, b, sb, status = 'finished') => ({
  status, teamA: { name: a, score: sa }, teamB: { name: b, score: sb },
});

// ---- who may touch which sport ------------------------------------------
// This is the boundary the whole secretary feature rests on: a cricket
// secretary must not be able to edit football, however they ask.

test('an admin may manage every sport', () => {
  const admin = { kind: 'admin', sports: null };
  for (const sport of ['cricket', 'football', 'chess']) {
    assert.equal(canManageSport(admin, sport), true);
  }
});

test('a secretary may manage only their assigned sports', () => {
  const cricketSec = { kind: 'secretary', sports: ['cricket'] };
  assert.equal(canManageSport(cricketSec, 'cricket'), true);
  assert.equal(canManageSport(cricketSec, 'football'), false);
  assert.equal(canManageSport(cricketSec, 'chess'), false);
});

test('a secretary with several sports may manage each of them', () => {
  const s = { kind: 'secretary', sports: ['chess', 'badminton'] };
  assert.equal(canManageSport(s, 'chess'), true);
  assert.equal(canManageSport(s, 'badminton'), true);
  assert.equal(canManageSport(s, 'cricket'), false);
});

test('an account with no sports, or no account at all, manages nothing', () => {
  assert.equal(canManageSport({ kind: 'secretary', sports: [] }, 'cricket'), false);
  assert.equal(canManageSport(null, 'cricket'), false);
  assert.equal(canManageSport(undefined, 'cricket'), false);
  // A malformed record must not accidentally grant access.
  assert.equal(canManageSport({ kind: 'secretary' }, 'cricket'), false);
  assert.equal(canManageSport({ kind: 'secretary', sports: 'cricket' }, 'cricket'), false);
});

test('an unrecognised role manages nothing, even with sports listed', () => {
  assert.equal(canManageSport({ kind: 'team', sports: ['cricket'] }, 'cricket'), false);
  assert.equal(canManageSport({ kind: '', sports: ['cricket'] }, 'cricket'), false);
});

// ---- the league table ---------------------------------------------------

test('points, and the table order they produce', () => {
  const rows = tableFrom([
    m('PDEU', 3, 'Indus', 1),
    m('PDEU', 2, 'DAU', 0),
    m('DAU', 2, 'Ahmedabad', 2),
    m('Indus', 1, 'Ahmedabad', 0),
  ]);
  assert.deepEqual(rows.map(r => r.name), ['PDEU', 'Indus', 'Ahmedabad', 'DAU']);
  assert.equal(rows[0].points, 6);
  assert.equal(rows[0].won, 2);
  assert.equal(rows[0].difference, 4);
  // Ahmedabad and DAU both drew one and lost one; goal difference splits them.
  assert.equal(rows[2].points, 1);
  assert.equal(rows[3].points, 1);
});

test('a custom points rule changes the table', () => {
  const games = [m('A', 1, 'B', 0), m('A', 1, 'C', 1)];
  assert.equal(tableFrom(games)[0].points, 4);                              // 3 + 1
  assert.equal(tableFrom(games, { win: 2, draw: 1, loss: 0 })[0].points, 3); // 2 + 1
});

test('only finished, scored matches count', () => {
  const rows = tableFrom([
    m('A', 5, 'B', 0, 'live'),        // in progress
    m('A', 9, 'B', 0, 'scheduled'),   // not played
    m('A', null, 'B', null),          // finished, score not entered
  ]);
  // Both teams are listed, because they have fixtures, but nobody has played.
  assert.deepEqual(rows.map(r => r.name), ['A', 'B']);
  assert.equal(rows[0].played, 0);
  assert.equal(rows[0].points, 0);
});

test('every team with a fixture appears before a ball is bowled', () => {
  const rows = tableFrom([m('A', null, 'B', null, 'scheduled')]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[1].rank, 1); // level on nothing: a shared rank
});

test('a cancelled fixture puts nobody in the table', () => {
  assert.equal(tableFrom([m('A', null, 'B', null, 'cancelled')]).length, 0);
});

test('teams level on every tiebreak share a rank, and the next one skips', () => {
  // Three winners and three losers: each trio is level on every tiebreak.
  const rows = tableFrom([
    m('A', 1, 'X', 0), m('B', 1, 'Y', 0), m('Z', 1, 'C', 0),
  ]);
  assert.deepEqual(rows.map(r => r.rank), [1, 1, 1, 4, 4, 4]);
  assert.deepEqual(rows.slice(0, 3).map(r => r.name), ['A', 'B', 'Z']);
});

test('qualification marks the top rows only, and nobody by default', () => {
  const rows = tableFrom([m('A', 3, 'B', 0), m('C', 2, 'D', 1)]);
  assert.equal(withQualification(rows, 2).filter(r => r.qualified).length, 2);
  assert.equal(withQualification(rows, 0).filter(r => r.qualified).length, 0);
  assert.equal(withQualification(rows).filter(r => r.qualified).length, 0);
});

// ---- what an admin may save --------------------------------------------

test('a valid profile applies', () => {
  const p = {};
  assert.equal(applyProfileInput(p, {
    tagline: 'Fourteen overs, one trophy',
    rules: ['  Whites only  ', '', 'No runners'],
    fees: [{ label: 'Squad', amount: 3000, note: 'up to 16' }],
    points: { win: 2, draw: 1 },
    qualifiers: 4,
    published: true,
  }), null);
  assert.equal(p.tagline, 'Fourteen overs, one trophy');
  assert.deepEqual(p.rules, ['Whites only', 'No runners']); // trimmed, blanks dropped
  assert.equal(p.fees[0].amount, 3000);
  assert.equal(p.points.win, 2);
  assert.equal(p.points.loss, 0); // untouched keys keep their default
  assert.equal(p.qualifiers, 4);
  assert.equal(p.published, true);
});

test('bad input is refused with a message, not silently dropped', () => {
  assert.match(applyProfileInput({}, { rules: 'not a list' }), /list/);
  assert.match(applyProfileInput({}, { fees: [{ label: 'Team' }] }), /Invalid amount/);
  assert.match(applyProfileInput({}, { fees: [{ label: '', amount: 10 }] }), /label/);
  assert.match(applyProfileInput({}, { fees: [{ label: 'T', amount: -5 }] }), /Invalid amount/);
  assert.match(applyProfileInput({}, { points: { win: 'lots' } }), /Invalid points/);
  assert.match(applyProfileInput({}, { qualifiers: -1 }), /qualifiers/);
  assert.match(applyProfileInput({}, { registrationDeadline: 'soon' }), /deadline/);
  assert.match(applyProfileInput({}, { rules: Array(41).fill('x') }), /too many/);
});

test('derived and identifying fields cannot be set by the client', () => {
  const p = { sport: 'cricket', sportName: 'Cricket', updatedAt: 'original' };
  applyProfileInput(p, { sport: 'football', sportName: 'Football', updatedAt: 'tampered' });
  assert.equal(p.sport, 'cricket');
  assert.equal(p.sportName, 'Cricket');
  assert.equal(p.updatedAt, 'original');
});

// ---- the public page ----------------------------------------------------

test('an unknown sport has no page', () => {
  assert.equal(sportPageFrom({ sport: 'quidditch' }), null);
});

test('a sport with no profile still renders from the canonical list', () => {
  const page = sportPageFrom({ sport: 'cricket' });
  assert.equal(page.name, 'Cricket');
  assert.equal(page.entryFee, 3000); // the fee that actually bills
  assert.equal(page.squad, 16);
  assert.equal(page.published, false);
  assert.deepEqual(page.rules, []);
  assert.deepEqual(page.secretaries, []);
});

test('a secretary is published with contact details but nothing private', () => {
  const page = sportPageFrom({
    sport: 'chess',
    secretaries: [{
      toPublic: () => ({ name: 'A Secretary', designation: 'Chess Secretary', phone: '9000000000' }),
    }],
  });
  assert.equal(page.secretaries[0].phone, '9000000000');
  assert.equal('email' in page.secretaries[0], false);
  assert.equal('username' in page.secretaries[0], false);
});

test('matches are split by state and results are newest first', () => {
  const page = sportPageFrom({
    sport: 'football',
    matches: [
      { status: 'live', teamA: { name: 'A', score: 1 }, teamB: { name: 'B', score: 1 }, startsAt: new Date() },
      { status: 'finished', teamA: { name: 'C', score: 2 }, teamB: { name: 'D', score: 0 },
        startsAt: new Date('2027-02-08'), finishedAt: new Date('2027-02-08T12:00:00Z') },
      { status: 'finished', teamA: { name: 'E', score: 3 }, teamB: { name: 'F', score: 1 },
        startsAt: new Date('2027-02-09'), finishedAt: new Date('2027-02-09T12:00:00Z') },
    ],
  });
  assert.equal(page.matches.live.length, 1);
  assert.equal(page.matches.finished.length, 2);
  assert.equal(page.matches.finished[0].teamA.name, 'E'); // newer first
  assert.equal(page.matches.finished[0].winner, 'E');
});
