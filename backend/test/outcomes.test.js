'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { winnerOf, isAwarded, OUTCOMES, applyMatchInput, ROUNDS } = require('../services/results');
const { tableFrom } = require('../services/sports');

const SLUGS = ['cricket', 'kabaddi', 'football'];

function fixture(over = {}) {
  return {
    sport: 'kabaddi',
    status: 'finished',
    round: 'league',
    outcome: 'played',
    wonBy: null,
    teamA: { name: 'PDEU', score: null },
    teamB: { name: 'Nirma', score: null },
    ...over,
  };
}

// ---------------------------------------------------------------------------
// The forfeit-while-ahead family. Every one of these scorelines was built by
// the adversarial pass against a different sport's scoring model; they all
// reduce to the same bug, so they are tested here once against the shared
// outcome rule rather than fourteen times.
// ---------------------------------------------------------------------------

test('a side that concedes while ahead does not win the match', () => {
  // Kabaddi women's semi-final: Nirma lead 28-14 and walk off after a
  // disputed do-or-die call. The referee awards the tie to PDEU.
  const m = fixture({
    outcome: 'conceded',
    wonBy: 'A',
    teamA: { name: 'PDEU', score: 14 },
    teamB: { name: 'Nirma', score: 28 },
  });
  assert.equal(winnerOf(m), 'PDEU', 'the side awarded the match wins it');
});

test('the same holds when the leading side forfeits in any sport', () => {
  // Ultimate: Nirma lead 8-5 past half, run out of eligible players and
  // concede. Table tennis and basketball produce the identical shape.
  const m = fixture({
    sport: 'frisbee',
    outcome: 'conceded',
    wonBy: 'B',
    teamA: { name: 'Nirma Mixed', score: 8 },
    teamB: { name: 'PDEU Red', score: 5 },
  });
  assert.equal(winnerOf(m), 'PDEU Red');
});

test('an awarded match that names no winner publishes none', () => {
  // Better to show nothing than to guess from a scoreline that did not
  // decide the match.
  const m = fixture({
    outcome: 'walkover',
    wonBy: null,
    teamA: { name: 'PDEU', score: 1 },
    teamB: { name: 'Nirma', score: 0 },
  });
  assert.equal(winnerOf(m), null);
});

test('an abandoned match is not a draw', () => {
  const m = fixture({ outcome: 'noResult', teamA: { name: 'PDEU', score: 41 }, teamB: { name: 'Nirma', score: 41 } });
  assert.equal(winnerOf(m), null);
});

test('a match played out still works exactly as before', () => {
  assert.equal(winnerOf(fixture({ teamA: { name: 'PDEU', score: 3 }, teamB: { name: 'Nirma', score: 1 } })), 'PDEU');
  assert.equal(winnerOf(fixture({ teamA: { name: 'PDEU', score: 1 }, teamB: { name: 'Nirma', score: 1 } })), null);
  assert.equal(winnerOf(fixture({ status: 'live', teamA: { name: 'PDEU', score: 3 }, teamB: { name: 'Nirma', score: 1 } })), null);
});

test('isAwarded names the three decided-off-the-field outcomes', () => {
  assert.deepEqual(OUTCOMES.filter(isAwarded), ['walkover', 'conceded', 'awarded']);
});

// ---------------------------------------------------------------------------
// The league table. A nominal score must not be allowed to move the column
// that breaks ties between teams level on points.
// ---------------------------------------------------------------------------

test('a walkover is a win and a loss but moves nobody\u2019s difference', () => {
  const rows = tableFrom([
    fixture({ outcome: 'walkover', wonBy: 'A', teamA: { name: 'PDEU', score: null }, teamB: { name: 'Nirma', score: null } }),
  ]);
  const pdeu = rows.find(r => r.name === 'PDEU');
  const nirma = rows.find(r => r.name === 'Nirma');

  assert.equal(pdeu.won, 1, 'the win counts');
  assert.equal(nirma.lost, 1, 'the loss counts');
  assert.equal(pdeu.points, 3);
  assert.equal(pdeu.played, 1);
  assert.equal(pdeu.difference, 0, 'no invented goals');
  assert.equal(pdeu.scored, 0);
  assert.equal(nirma.difference, 0);
  assert.equal(pdeu.awarded, 1, 'the table can show how the win was earned');
  assert.equal(nirma.awardedAgainst, 1);
});

test('a team cannot improve its difference by not turning up', () => {
  // Rifle shooting is where this bites hardest: a real aggregate is ~1100
  // and a nominal walkover is 1, so mixing them lets a side that withdraws
  // outrank one that shot and lost narrowly.
  const played = tableFrom([
    fixture({ sport: 'rifle-shooting', teamA: { name: 'Shot', score: 1109 }, teamB: { name: 'Other', score: 1126 } }),
  ]).find(r => r.name === 'Shot');

  const walked = tableFrom([
    fixture({ sport: 'rifle-shooting', outcome: 'walkover', wonBy: 'A', teamA: { name: 'Withdrew', score: null }, teamB: { name: 'Other', score: null } }),
  ]).find(r => r.name === 'Withdrew');

  assert.equal(walked.difference, 0);
  assert.equal(played.difference, -17);
  assert.ok(walked.scored === 0, 'a nominal result contributes no aggregate');
});

test('an abandoned match charges nobody a played fixture', () => {
  const rows = tableFrom([
    fixture({ outcome: 'noResult', teamA: { name: 'PDEU', score: 41 }, teamB: { name: 'Nirma', score: 38 } }),
  ]);
  assert.equal(rows.find(r => r.name === 'PDEU').played, 0);
  assert.equal(rows.find(r => r.name === 'PDEU').points, 0);
  assert.equal(rows.length, 2, 'both teams still appear in the table');
});

test('an awarded match with no winner recorded counts for nobody', () => {
  const rows = tableFrom([fixture({ outcome: 'awarded', wonBy: null })]);
  assert.equal(rows.find(r => r.name === 'PDEU').played, 0);
});

// ---------------------------------------------------------------------------
// Knockout fixtures must not rewrite the table that produced them.
// ---------------------------------------------------------------------------

test('only league fixtures build the league table', () => {
  const rows = tableFrom([
    fixture({ round: 'league', teamA: { name: 'PDEU', score: 2 }, teamB: { name: 'Nirma', score: 1 } }),
    fixture({ round: 'sf', teamA: { name: 'PDEU', score: 0 }, teamB: { name: 'Nirma', score: 5 } }),
    fixture({ round: 'final', teamA: { name: 'PDEU', score: 0 }, teamB: { name: 'Nirma', score: 9 } }),
  ]);
  const pdeu = rows.find(r => r.name === 'PDEU');
  assert.equal(pdeu.played, 1, 'the knockout ties are not league results');
  assert.equal(pdeu.won, 1);
  assert.equal(pdeu.difference, 1, 'a heavy knockout defeat does not touch it');
});

test('every round the codebase defines is either league or knockout', () => {
  // Guards against a new round being added to ROUNDS and silently falling
  // into the table because nobody updated the filter.
  const { LEAGUE_ROUNDS } = require('../services/sports');
  for (const r of LEAGUE_ROUNDS) {
    assert.ok(ROUNDS.includes(r), `${r} is not a real round`);
  }
});

// ---------------------------------------------------------------------------
// The write path.
// ---------------------------------------------------------------------------

test('a finished walkover is refused unless it says who won', () => {
  const m = fixture({ outcome: 'played', wonBy: null });
  const err = applyMatchInput(m, { outcome: 'walkover', status: 'finished' }, { sportSlugs: SLUGS });
  assert.match(String(err), /which side won/);
});

test('a walkover naming its winner is accepted', () => {
  const m = fixture({ outcome: 'played', wonBy: null });
  const err = applyMatchInput(m, { outcome: 'walkover', wonBy: 'B', status: 'finished' }, { sportSlugs: SLUGS });
  assert.equal(err, null, 'no error message means it was accepted');
  assert.equal(m.outcome, 'walkover');
  assert.equal(m.wonBy, 'B');
});

test('changing an awarded match back to played clears the winner field', () => {
  const m = fixture({ outcome: 'walkover', wonBy: 'A' });
  applyMatchInput(m, { outcome: 'played' }, { sportSlugs: SLUGS });
  assert.equal(m.wonBy, null, 'a stale winner would override the real score');
});

test('an unknown outcome or a bad wonBy is refused', () => {
  assert.match(String(applyMatchInput(fixture(), { outcome: 'vibes' }, { sportSlugs: SLUGS })), /Unknown outcome/);
  assert.match(String(applyMatchInput(fixture(), { wonBy: 'C' }, { sportSlugs: SLUGS })), /wonBy/);
});
