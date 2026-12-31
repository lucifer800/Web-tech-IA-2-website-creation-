const test = require('node:test');
const assert = require('node:assert');

const { formFor } = require('../services/scoring');

// The diff lives in the frontend (src/lib/auditDiff.js) because that is where
// it is rendered, but it is the logic an organiser uses to settle a protest,
// so it is tested here -- this is the repository's only test runner. The
// labels come from the real score-sheet specs, which is the point: the
// history must name a field the way the secretary saw it named.
let diffSnapshots, summarise, showValue, stateOf, summariseState;

test.before(async () => {
  ({ diffSnapshots, summarise, showValue, stateOf, summariseState } =
    await import('../../src/lib/auditDiff.js'));
});

const fixture = over => ({
  status: 'live', round: 'league', outcome: 'played', wonBy: null,
  teamA: { name: 'PDEU Gandhinagar', score: null, detail: {} },
  teamB: { name: 'Nirma University', score: null, detail: {} },
  detail: {}, note: '',
  ...over,
});

const ctx = sport => ({
  form: formFor(sport),
  teamA: 'PDEU Gandhinagar',
  teamB: 'Nirma University',
});

test('a corrected set reads as a sheet change, not as nothing', () => {
  // The case the whole snapshot design exists for: set three was keyed 11,
  // the sheet says 12. Sets won do not move, so the score does not move.
  const before = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { setPoints: [25, 23, 15], setsWon: 2 } },
    teamB: { name: 'Nirma University', score: 1, detail: { setPoints: [20, 25, 11], setsWon: 1 } },
  });
  const after = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { setPoints: [25, 23, 15], setsWon: 2 } },
    teamB: { name: 'Nirma University', score: 1, detail: { setPoints: [20, 25, 12], setsWon: 1 } },
  });
  const rows = diffSnapshots(before, after, ctx('volleyball'));
  assert.strictEqual(rows.length, 1, 'exactly one thing changed');
  assert.strictEqual(rows[0].label, 'Points in each set');
  assert.strictEqual(rows[0].side, 'Nirma University');
  assert.strictEqual(rows[0].from, '20, 25, 11');
  assert.strictEqual(rows[0].to, '20, 25, 12');
});

test('a reassigned walkover names the colleges, not A and B', () => {
  const rows = diffSnapshots(
    fixture({ outcome: 'walkover', wonBy: 'A' }),
    fixture({ outcome: 'walkover', wonBy: 'B' }),
    ctx('kabaddi')
  );
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].label, 'Won by');
  assert.strictEqual(rows[0].from, 'PDEU Gandhinagar');
  assert.strictEqual(rows[0].to, 'Nirma University');
});

test('a walkover taken away from everybody says so', () => {
  const rows = diffSnapshots(
    fixture({ wonBy: 'A' }), fixture({ wonBy: null }), ctx('kabaddi')
  );
  assert.strictEqual(rows[0].to, 'nobody');
});

test('both scores collapse into one scoreline', () => {
  const before = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 0, detail: { goals: 0 } },
    teamB: { name: 'Nirma University', score: 0, detail: { goals: 0 } },
  });
  const after = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { goals: 2 } },
    teamB: { name: 'Nirma University', score: 1, detail: { goals: 1 } },
  });
  const rows = diffSnapshots(before, after, ctx('football'));
  const score = rows.filter(r => r.label === 'Score');
  assert.strictEqual(score.length, 1, 'two score rows would read as two edits');
  assert.strictEqual(score[0].from, '0 – 0');
  assert.strictEqual(score[0].to, '2 – 1');
});

test('an empty sheet is a dash, never a zero', () => {
  const rows = diffSnapshots(
    fixture(),
    fixture({ teamA: { name: 'PDEU Gandhinagar', score: 3, detail: { goals: 3 } } }),
    ctx('frisbee')
  );
  const goals = rows.find(r => r.label === 'Goals');
  assert.strictEqual(goals.from, '—', 'nothing recorded must not read as nil');
});

test('a set not yet played stays a hole inside the list', () => {
  // [25, null, 15] is "set two was never keyed", not "Nirma scored nothing".
  assert.strictEqual(showValue([25, null, 15]), '25, –, 15');
  assert.strictEqual(showValue([]), '—');
  assert.strictEqual(showValue(0), '0', 'a real zero is a real zero');
  assert.strictEqual(showValue(false), 'no');
});

test('the derived field is marked as the server working, not a person typing', () => {
  const before = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 1, detail: { setPoints: [25], setsWon: 1 } },
  });
  const after = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { setPoints: [25, 25], setsWon: 2 } },
  });
  const rows = diffSnapshots(before, after, ctx('volleyball'));
  const won = rows.find(r => r.label === 'Sets won');
  assert.ok(won, 'the mirror field still shows');
  assert.strictEqual(won.derived, true);
});

test('how a match was decided is spelled out, not left as a code word', () => {
  const rows = diffSnapshots(
    fixture({ outcome: 'played' }), fixture({ outcome: 'tieBreak' }), ctx('kabaddi')
  );
  assert.strictEqual(rows[0].to, 'Level, won on a tie-break');
});

test('a field nobody has labelled still appears', () => {
  // A history that quietly drops what it does not recognise reads as
  // "nothing else was touched", which is the one thing it must never imply.
  const rows = diffSnapshots({ somethingNew: 'a' }, { somethingNew: 'b' }, ctx('cricket'));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].label, 'somethingNew');
  assert.strictEqual(rows[0].to, 'b');
});

test('a snapshot that is not a fixture still reads', () => {
  const rows = diffSnapshots(
    { paymentStatus: 'pending' }, { paymentStatus: 'paid', amountPaid: 2400 }, {}
  );
  assert.deepStrictEqual(
    rows.map(r => `${r.label}: ${r.from} → ${r.to}`),
    ['Amount paid: — → 2400', 'Payment: pending → paid']
  );
});

test('nothing changing produces no rows', () => {
  const f = fixture({ teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { goals: 2 } } });
  assert.deepStrictEqual(diffSnapshots(f, JSON.parse(JSON.stringify(f)), ctx('frisbee')), []);
});

test('an absent field and an empty one are not a change', () => {
  // Mongoose hands back a missing path as undefined and a cleared one as
  // null. Showing that as an edit would bury the real ones in noise.
  assert.deepStrictEqual(diffSnapshots({ note: undefined }, { note: null }, {}), []);
  assert.deepStrictEqual(diffSnapshots({}, { wonBy: null }, {}), []);
});

test('the one-line summary leads with the score', () => {
  const before = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 1, detail: { goals: 1 } }, status: 'live',
  });
  const after = fixture({
    teamA: { name: 'PDEU Gandhinagar', score: 2, detail: { goals: 2 } }, status: 'finished',
  });
  const summary = summarise(diffSnapshots(before, after, ctx('frisbee')));
  assert.match(summary, /^Score: 1 – — → 2 – —/);
  assert.match(summary, /\+\d+ more$/);
});

test('a collapsed summary says whose sheet was corrected', () => {
  // Without the college this line reads "a set was corrected" and leaves the
  // organiser to open the row to find out whose -- on the one kind of row
  // somebody is most likely to be protesting about.
  const before = fixture({
    teamB: { name: 'Nirma University', score: 1, detail: { setPoints: [20, 25, 11] } },
  });
  const after = fixture({
    teamB: { name: 'Nirma University', score: 1, detail: { setPoints: [20, 25, 12] } },
  });
  const summary = summarise(diffSnapshots(before, after, ctx('volleyball')));
  assert.strictEqual(summary, 'Points in each set (Nirma University): 20, 25, 11 → 20, 25, 12');
});

test('a summary of nothing says nothing changed', () => {
  assert.strictEqual(summarise([]), 'No field changed');
});

test('a deleted fixture reads as what it was, not as everything becoming nothing', () => {
  const deleted = fixture({
    status: 'finished', round: 'qf',
    teamA: { name: 'Nirma University', score: 5, detail: { boardResults: [2, 0, 1, 2] } },
    teamB: { name: 'GTU', score: 3, detail: { boardResults: [0, 2, 1, 0] } },
  });
  const rows = stateOf(deleted, { form: formFor('chess'), teamA: 'Nirma University', teamB: 'GTU' });

  const score = rows.find(r => r.label === 'Score');
  assert.strictEqual(score.value, '5 – 3', 'the scoreline it held when deleted');

  const boards = rows.filter(r => r.label.startsWith('Result on each board'));
  assert.strictEqual(boards.length, 2, 'both sides kept their sheet');

  // Nothing may read as "changed to nothing": there was no change, there was
  // a deletion, and the two mean different things in a protest.
  assert.ok(rows.every(r => r.value !== '—'));
  assert.match(summariseState(rows), /^Score was 5 – 3 · \d+ more fields$/);
});

test('an empty deleted fixture says so rather than listing blanks', () => {
  assert.strictEqual(summariseState(stateOf({}, {})), 'Nothing had been recorded on it');
});
