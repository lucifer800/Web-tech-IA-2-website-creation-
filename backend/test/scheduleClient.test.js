const test = require('node:test');
const assert = require('node:assert');

const server = require('../services/results');

/**
 * The fixture grid's date logic lives in the frontend, which has no test
 * runner of its own -- package.json carries only vite and oxlint. It is tested
 * from here, the same way src/lib/auditDiff.js is, because the alternative is
 * shipping the arithmetic that decides which day a match is played on with no
 * tests at all.
 *
 * The point of most of these is the LAST one: the client decides which day tab
 * to open and the server decides which day a fixture belongs to, and if those
 * two ever disagree the grid opens on a day whose fixtures are filed elsewhere.
 */
let client;
test.before(async () => {
  client = await import('../../src/lib/schedule.js');
});

test('the client reads the day in India, not in UTC', () => {
  assert.equal(client.istDayKey('2027-02-09T19:00:00.000Z'), '2027-02-10');
  assert.equal(client.istDayKey('2027-02-09T18:29:00.000Z'), '2027-02-09');
  assert.equal(client.istDayKey('2027-02-09T18:30:00.000Z'), '2027-02-10');
});

test('the client and the server never disagree about the day', () => {
  // If these drift, the page opens on a tab whose fixtures live under another
  // key, and the grid looks empty on the busiest morning of the year.
  const instants = [
    '2027-02-09T00:00:00.000Z',
    '2027-02-09T18:29:59.999Z',
    '2027-02-09T18:30:00.000Z',
    '2027-02-09T19:00:00.000Z',
    '2027-02-13T23:59:59.999Z',
    '2026-12-31T19:30:00.000Z', // new year in India, still the old year in UTC
    '2027-03-14T02:00:00.000Z', // when a DST-observing country would shift
    null,
    undefined,
    '',
    'not a date',
    '+020270-02-09T04:30:00.000Z',
  ];
  for (const i of instants) {
    assert.equal(
      client.istDayKey(i),
      server.istDayKey(i),
      `client and server disagree about ${JSON.stringify(i)}`
    );
  }
});

test('neither side throws on a date at the edge of what a Date can hold', () => {
  // toISOString() raises RangeError here. On a public route that is a 500.
  const edge = new Date(8640000000000000);
  assert.doesNotThrow(() => client.istDayKey(edge));
  assert.doesNotThrow(() => server.istDayKey(edge));
  assert.equal(client.istDayKey(edge), server.istDayKey(edge));
});

test('an expanded year is refused rather than mis-keyed', () => {
  // Sliced out of toISOString() this became "+020270-02", which sorts before
  // every real day and would have pushed a bogus tab to the front of the grid.
  assert.equal(client.istDayKey('+020270-02-09T04:30:00.000Z'), null);
  assert.equal(server.istDayKey('+020270-02-09T04:30:00.000Z'), null);
});

test('openingDay lands on today while the fest is running', () => {
  const days = ['2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13'];
  // Midday IST on the 11th.
  assert.equal(client.openingDay(days, Date.parse('2027-02-11T06:30:00Z')), 2);
});

test('openingDay opens on the first day before the fest and the last after it', () => {
  const days = ['2027-02-09', '2027-02-10', '2027-02-11'];
  assert.equal(client.openingDay(days, Date.parse('2027-01-01T06:30:00Z')), 0);
  assert.equal(client.openingDay(days, Date.parse('2027-06-01T06:30:00Z')), days.length - 1);
});

test('openingDay treats the small hours as the day they belong to', () => {
  const days = ['2027-02-09', '2027-02-10'];
  // 19:00 UTC on the 9th is 00:30 IST on the 10th: the visitor is on day two.
  assert.equal(client.openingDay(days, Date.parse('2027-02-09T19:00:00Z')), 1);
});

test('openingDay survives an empty or broken day list', () => {
  assert.equal(client.openingDay([]), 0);
  assert.equal(client.openingDay(null), 0);
  assert.equal(client.openingDay(undefined), 0);
});

test('the clock prints IST regardless of where the reader is', () => {
  assert.equal(client.clock('2027-02-09T04:30:00.000Z'), '10:00');
  // The case en-IN gets wrong: midnight must not print as 24:30.
  assert.equal(client.clock('2027-02-09T18:30:00.000Z'), '00:00');
  assert.equal(client.clock('2027-02-09T19:00:00.000Z'), '00:30');
});

test('the clock shows a placeholder rather than Invalid Date', () => {
  assert.equal(client.clock('rubbish'), '--:--');
  assert.equal(client.clock(null), '--:--');
});

test('the day stamp names the right calendar day', () => {
  assert.equal(client.dayStamp('2027-02-09'), '09 Feb · Tue');
  assert.equal(client.dayStamp('2027-02-13'), '13 Feb · Sat');
});

test('the day stamp falls back to the key it was given', () => {
  assert.equal(client.dayStamp('nonsense'), 'nonsense');
});

test('status reads Live, a scoreline, or Upcoming', () => {
  assert.deepEqual(client.statusOf({ status: 'live' }), {
    text: 'Live',
    mod: 'schedule__status--live',
  });
  assert.equal(
    client.statusOf({ status: 'finished', teamA: { score: 2 }, teamB: { score: 1 } }).text,
    '2–1'
  );
  assert.equal(client.statusOf({ status: 'scheduled' }).text, 'Upcoming');
});

test('a finished fixture with no score says so instead of printing null', () => {
  assert.equal(client.statusOf({ status: 'finished', teamA: {}, teamB: {} }).text, 'Played');
  assert.equal(
    client.statusOf({ status: 'finished', teamA: { score: 0 }, teamB: { score: 0 } }).text,
    '0–0',
    'nil-nil is a real result, not a missing one'
  );
});

test('status copes with nothing at all', () => {
  assert.equal(client.statusOf(null).text, 'Upcoming');
  assert.equal(client.statusOf(undefined).text, 'Upcoming');
});

test('the fixture column names both sides', () => {
  assert.equal(
    client.fixtureLabel({ teamA: { name: 'PDEU' }, teamB: { name: 'Nirma University' } }),
    'PDEU vs Nirma University'
  );
});

test('the fixture column falls back to the round when a side is unnamed', () => {
  assert.equal(
    client.fixtureLabel({ teamA: { name: '  ' }, teamB: { name: '' }, roundLabel: 'Quarter-final' }),
    'Quarter-final'
  );
  assert.equal(client.fixtureLabel({}), '—');
  assert.equal(client.fixtureLabel(null), '—');
});
