const test = require('node:test');
const assert = require('node:assert/strict');

const {
  standingsFrom,
  bracketFrom,
  highlightsFrom,
  feedFrom,
  winnerOf,
  readScore,
  cleanText,
  applyMatchInput,
  MEDAL_POINTS,
} = require('../services/results');

const SPORTS = { sportSlugs: ['cricket', 'football', 'chess'] };

/** A match as the admin routes hand it to applyMatchInput. */
function editable() {
  return {
    sport: 'cricket',
    category: 'men',
    round: 'league',
    status: 'scheduled',
    teamA: { name: 'PDEU', score: null },
    teamB: { name: 'GNLU', score: null },
    venue: '',
    note: '',
    highlight: false,
    startsAt: new Date(NOW),
  };
}

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2027-02-10T12:00:00+05:30');

function match(over = {}) {
  return {
    _id: over.id || 'm1',
    sport: 'cricket',
    sportName: 'Cricket',
    category: 'men',
    round: 'final',
    status: 'finished',
    teamA: { name: 'PDEU', score: 2 },
    teamB: { name: 'Nirma University', score: 1 },
    startsAt: new Date(NOW - 2 * HOUR),
    finishedAt: new Date(NOW - HOUR),
    ...over,
  };
}

test('winnerOf returns the higher score, and null when it cannot say', () => {
  assert.equal(winnerOf(match()), 'PDEU');
  assert.equal(winnerOf(match({ teamA: { name: 'PDEU', score: 1 } })), null, 'a draw has no winner');
  assert.equal(winnerOf(match({ status: 'live' })), null, 'an unfinished match has no winner');
  assert.equal(
    winnerOf(match({ teamB: { name: 'Nirma University', score: null } })),
    null,
    'a missing score has no winner'
  );
  assert.equal(winnerOf(null), null);
});

test('standingsFrom tallies medals and ranks by points', () => {
  const rows = standingsFrom([
    { gold: 'PDEU', silver: 'Nirma University', bronze: 'GNLU' },
    { gold: 'PDEU', silver: 'GNLU', bronze: 'DAU' },
    { gold: 'Nirma University', silver: 'DAU', bronze: 'PDEU' },
  ]);

  const pdeu = rows.find(r => r.name === 'PDEU');
  assert.deepEqual(
    { gold: pdeu.gold, silver: pdeu.silver, bronze: pdeu.bronze },
    { gold: 2, silver: 0, bronze: 1 }
  );
  assert.equal(pdeu.points, 2 * MEDAL_POINTS.gold + MEDAL_POINTS.bronze);
  assert.equal(pdeu.rank, 1, 'most points ranks first');

  const points = rows.map(r => r.points);
  assert.deepEqual(points, [...points].sort((a, b) => b - a), 'sorted by points throughout');
});

test('standingsFrom breaks a points tie on gold, then silver, then bronze', () => {
  // Both reach 5 points: one gold vs one silver plus two bronze.
  const rows = standingsFrom([
    { gold: 'Alpha', silver: 'Beta', bronze: 'Beta' },
    { gold: null, silver: null, bronze: 'Beta' },
  ]);

  assert.equal(rows[0].name, 'Alpha', 'gold outranks the same points made of lesser medals');
  assert.equal(rows[0].points, rows[1].points, 'the two really are level on points');
});

test('standingsFrom gives genuinely level universities the same rank, then skips', () => {
  const rows = standingsFrom([{ gold: 'Alpha' }, { gold: 'Beta' }, { bronze: 'Gamma' }]);

  assert.deepEqual(
    rows.map(r => [r.name, r.rank]),
    [
      ['Alpha', 1],
      ['Beta', 1],
      ['Gamma', 3],
    ],
    'two tied firsts are both rank 1 and the next is rank 3, as a medal table reads'
  );
});

test('standingsFrom ignores blank and missing medallists', () => {
  const rows = standingsFrom([
    { gold: 'PDEU', silver: '   ', bronze: null },
    { gold: undefined },
  ]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'PDEU');
});

test('standingsFrom on no medals is an empty table, not a crash', () => {
  assert.deepEqual(standingsFrom([]), []);
  assert.deepEqual(standingsFrom(undefined), []);
});

test('bracketFrom orders rounds from league to final, not alphabetically', () => {
  const tree = bracketFrom([
    match({ id: 'a', round: 'final' }),
    match({ id: 'b', round: 'league' }),
    match({ id: 'c', round: 'sf' }),
    match({ id: 'd', round: 'qf' }),
  ]);

  assert.deepEqual(
    tree.map(r => r.round),
    ['league', 'qf', 'sf', 'final']
  );
  assert.equal(tree.at(-1).label, 'Final');
});

test('bracketFrom keeps league fixtures rather than dropping them', () => {
  const tree = bracketFrom([match({ round: 'league' })]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].round, 'league');
});

test('bracketFrom files an unknown round under league instead of losing the match', () => {
  const tree = bracketFrom([match({ round: 'who-knows' })]);
  assert.equal(tree.length, 1, 'the match still appears somewhere');
  assert.equal(tree[0].round, 'league');
});

test('bracketFrom marks the winner of each decided match', () => {
  const [round] = bracketFrom([match()]);
  assert.equal(round.matches[0].winner, 'PDEU');
});

test('highlightsFrom keeps recent results and drops stale ones', () => {
  const items = highlightsFrom(
    [
      match({ id: 'fresh', finishedAt: new Date(NOW - 2 * HOUR) }),
      match({ id: 'stale', finishedAt: new Date(NOW - 48 * HOUR) }),
    ],
    NOW
  );

  assert.deepEqual(
    items.map(i => i.id),
    ['fresh']
  );
});

test('highlightsFrom always keeps a flagged result, however old', () => {
  const items = highlightsFrom(
    [match({ id: 'old-but-flagged', finishedAt: new Date(NOW - 72 * HOUR), highlight: true })],
    NOW
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].flagged, true);
});

test('highlightsFrom ignores matches that have not finished', () => {
  const items = highlightsFrom([match({ status: 'live' }), match({ status: 'scheduled' })], NOW);
  assert.deepEqual(items, []);
});

test('highlightsFrom writes a headline for a win and for a draw', () => {
  const [win] = highlightsFrom([match()], NOW);
  assert.equal(win.headline, 'PDEU win Cricket final');

  const [draw] = highlightsFrom([match({ teamA: { name: 'PDEU', score: 1 } })], NOW);
  assert.equal(draw.headline, 'PDEU and Nirma University draw');
});

test('highlightsFrom returns newest first', () => {
  const items = highlightsFrom(
    [
      match({ id: 'older', finishedAt: new Date(NOW - 5 * HOUR) }),
      match({ id: 'newer', finishedAt: new Date(NOW - 1 * HOUR) }),
    ],
    NOW
  );

  assert.deepEqual(
    items.map(i => i.id),
    ['newer', 'older']
  );
});

test('feedFrom splits matches by status', () => {
  const feed = feedFrom({
    matches: [
      match({ id: 'live-1', status: 'live' }),
      match({ id: 'done-1', status: 'finished' }),
      match({ id: 'next-1', status: 'scheduled', startsAt: new Date(NOW + 3 * HOUR) }),
      match({ id: 'off-1', status: 'cancelled' }),
    ],
    medals: [],
    now: NOW,
  });

  assert.deepEqual(
    feed.live.map(m => m.id),
    ['live-1']
  );
  assert.deepEqual(
    feed.recent.map(m => m.id),
    ['done-1']
  );
  assert.deepEqual(
    feed.upcoming.map(m => m.id),
    ['next-1']
  );
  assert.ok(
    !JSON.stringify(feed).includes('off-1'),
    'a cancelled match belongs in none of the public lists'
  );
});

test('feedFrom omits fixtures whose start time has passed', () => {
  const feed = feedFrom({
    matches: [match({ id: 'gone', status: 'scheduled', startsAt: new Date(NOW - HOUR) })],
    medals: [],
    now: NOW,
  });

  assert.deepEqual(feed.upcoming, [], 'a scheduled match in the past is not "upcoming"');
});

test('feedFrom picks the newest finished match as the popup result', () => {
  const feed = feedFrom({
    matches: [
      match({ id: 'older', finishedAt: new Date(NOW - 4 * HOUR) }),
      match({ id: 'newest', finishedAt: new Date(NOW - 10 * 60 * 1000) }),
    ],
    medals: [],
    now: NOW,
  });

  assert.equal(feed.latestResult.id, 'newest');
  assert.equal(feed.latestResult.winner, 'PDEU');
});

test('feedFrom reports no popup result when nothing has finished', () => {
  const feed = feedFrom({ matches: [match({ status: 'live' })], medals: [], now: NOW });
  assert.equal(feed.latestResult, null);
});

test('feedFrom honours the upcoming limit and keeps the soonest', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    match({ id: `s${i}`, status: 'scheduled', startsAt: new Date(NOW + (i + 1) * HOUR) })
  );

  const feed = feedFrom({ matches: many, medals: [], now: NOW, upcomingLimit: 3 });
  assert.equal(feed.upcoming.length, 3);
  assert.deepEqual(
    feed.upcoming.map(m => m.id),
    ['s0', 's1', 's2']
  );
});

test('feedFrom survives empty input', () => {
  const feed = feedFrom({ matches: [], medals: [], now: NOW });
  assert.deepEqual(feed.live, []);
  assert.deepEqual(feed.standings, []);
  assert.equal(feed.latestResult, null);
  assert.equal(typeof feed.updatedAt, 'string');
});

test('readScore tells "not sent" apart from "cleared" and from zero', () => {
  assert.deepEqual(readScore(undefined), { skip: true }, 'absent leaves the stored score alone');
  assert.deepEqual(readScore(''), { value: null }, 'blank clears it');
  assert.deepEqual(readScore(null), { value: null });
  assert.deepEqual(readScore(0), { value: 0 }, 'nil-nil is a real score, not a missing one');
  assert.deepEqual(readScore('3'), { value: 3 }, 'form fields arrive as strings');
});

test('readScore reports junk instead of silently dropping it', () => {
  // The bug this guards: an admin types a score, nothing complains, and the
  // public scoreboard keeps showing the old one.
  assert.ok(readScore('abc').error, 'a non-number is an error');
  assert.ok(readScore(-1).error, 'a negative score is an error');
  assert.ok(readScore(Infinity).error);
  assert.ok(readScore(1e9).error, 'an absurd score is an error');
});

test('cleanText trims, caps and distinguishes missing from blank', () => {
  assert.equal(cleanText('  PDEU  '), 'PDEU');
  assert.equal(cleanText('x'.repeat(200), { max: 10 }).length, 10);
  assert.equal(cleanText(undefined), undefined, 'optional and not sent');
  assert.equal(cleanText('   ', { required: true }), null, 'required but blank');
  assert.equal(cleanText(undefined, { required: true }), null);
});

test('applyMatchInput writes through the fields the committee may set', () => {
  const m = editable();
  const problem = applyMatchInput(
    m,
    {
      status: 'finished',
      round: 'final',
      teamA: { score: 3 },
      teamB: { score: 1 },
      note: 'won on penalties',
      highlight: true,
    },
    SPORTS
  );

  assert.equal(problem, null);
  assert.equal(m.status, 'finished');
  assert.equal(m.round, 'final');
  assert.equal(m.teamA.score, 3);
  assert.equal(m.teamB.score, 1);
  assert.equal(m.note, 'won on penalties');
  assert.equal(m.highlight, true);
  assert.equal(m.teamA.name, 'PDEU', 'a field not sent is left alone');
});

test('applyMatchInput rejects values outside the allowed sets', () => {
  for (const [field, body] of [
    ['sport', { sport: 'quidditch' }],
    ['category', { category: 'juniors' }],
    ['round', { round: 'playoffs' }],
    ['status', { status: 'abandoned' }],
    ['startsAt', { startsAt: 'not a date' }],
  ]) {
    const problem = applyMatchInput(editable(), body, SPORTS);
    assert.ok(problem, `${field} should be refused`);
  }
});

test('applyMatchInput refuses a blank team name rather than storing one', () => {
  const problem = applyMatchInput(editable(), { teamA: { name: '   ' } }, SPORTS);
  assert.ok(problem);
  assert.match(problem, /first team needs a name/);
});

test('applyMatchInput surfaces a bad score instead of ignoring it', () => {
  const m = editable();
  const problem = applyMatchInput(m, { teamA: { score: 'three' } }, SPORTS);

  assert.ok(problem, 'the admin is told');
  assert.equal(m.teamA.score, null, 'and nothing was written');
});

test('applyMatchInput will not let a client set derived fields', () => {
  const m = editable();
  applyMatchInput(
    m,
    { sportName: 'Totally Made Up', finishedAt: '2020-01-01T00:00:00Z', _id: 'hijack' },
    SPORTS
  );

  assert.notEqual(m.sportName, 'Totally Made Up', 'the model derives the display name');
  assert.ok(!m.finishedAt, 'the model stamps the finish time');
  assert.notEqual(m._id, 'hijack');
});

test('applyMatchInput can clear a score back to not-recorded', () => {
  const m = editable();
  m.teamA.score = 5;
  const problem = applyMatchInput(m, { teamA: { score: '' } }, SPORTS);

  assert.equal(problem, null);
  assert.equal(m.teamA.score, null);
});

test('the public card does not leak internal document fields', () => {
  const feed = feedFrom({
    matches: [match({ __v: 7, internalNote: 'do not publish' })],
    medals: [],
    now: NOW,
  });

  const json = JSON.stringify(feed);
  assert.ok(!json.includes('internalNote'), 'unknown fields are not copied through');
  assert.ok(!json.includes('__v'), 'mongoose version key is not published');
});
