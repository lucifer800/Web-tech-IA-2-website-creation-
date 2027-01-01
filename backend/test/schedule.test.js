const test = require('node:test');
const assert = require('node:assert');

const { scheduleFrom, istDayKey } = require('../services/results');

/**
 * A fixture as Mongo hands it back: lean objects, ISO strings or Dates.
 */
const fixture = (over = {}) => ({
  _id: over.id || 'm1',
  sport: 'volleyball',
  sportName: 'Volleyball',
  category: 'men',
  round: 'league',
  status: 'scheduled',
  teamA: { name: 'PDEU', score: null, detail: {} },
  teamB: { name: 'Nirma University', score: null, detail: {} },
  venue: 'Volleyball Court',
  startsAt: '2027-02-09T04:30:00.000Z',
  ...over,
});

test('istDayKey reads the day in India, not in UTC', () => {
  // 19:00 UTC on the 9th is 00:30 IST on the 10th. Listing this under Day 1
  // would send a crowd to the ground a day early.
  assert.equal(istDayKey('2027-02-09T19:00:00.000Z'), '2027-02-10');
  // 18:29 UTC is 23:59 IST the same day -- the last minute that stays put.
  assert.equal(istDayKey('2027-02-09T18:29:00.000Z'), '2027-02-09');
  // 18:30 UTC is exactly midnight IST, so it belongs to the next day.
  assert.equal(istDayKey('2027-02-09T18:30:00.000Z'), '2027-02-10');
  // Early morning UTC is the same day in India, just later in the morning.
  assert.equal(istDayKey('2027-02-09T00:01:00.000Z'), '2027-02-09');
});

test('istDayKey returns null rather than a wrong day for missing input', () => {
  assert.equal(istDayKey(null), null);
  assert.equal(istDayKey(undefined), null);
  assert.equal(istDayKey(''), null);
  assert.equal(istDayKey('not a date'), null);
});

test('a midnight fixture is grouped under the day it is played', () => {
  const s = scheduleFrom({
    matches: [
      fixture({ id: 'late', startsAt: '2027-02-09T19:00:00.000Z' }),
      fixture({ id: 'early', startsAt: '2027-02-09T04:30:00.000Z' }),
    ],
  });
  assert.deepEqual(s.days.map(d => d.date), ['2027-02-09', '2027-02-10']);
  assert.equal(s.days[0].fixtures[0].id, 'early');
  assert.equal(s.days[1].fixtures[0].id, 'late');
});

test('finished fixtures stay on the schedule', () => {
  // The feed drops them; a schedule must not. Somebody reading Thursday wants
  // to see Thursday's result, not a gap where the match was.
  const s = scheduleFrom({
    matches: [fixture({ status: 'finished', teamA: { name: 'PDEU', score: 2, detail: {} } })],
  });
  assert.equal(s.total, 1);
  assert.equal(s.days[0].fixtures[0].status, 'finished');
  assert.equal(s.days[0].fixtures[0].teamA.score, 2);
});

test('cancelled fixtures are left out', () => {
  const s = scheduleFrom({
    matches: [fixture({ id: 'on' }), fixture({ id: 'off', status: 'cancelled' })],
  });
  assert.equal(s.total, 1);
  assert.equal(s.days[0].fixtures[0].id, 'on');
});

test('a fixture with no start time is dropped, not filed under a guess', () => {
  const s = scheduleFrom({ matches: [fixture({ id: 'nodate', startsAt: null })] });
  assert.equal(s.total, 0);
  assert.deepEqual(s.days, []);
});

test('days are numbered in date order however the input arrives', () => {
  const s = scheduleFrom({
    matches: [
      fixture({ id: 'c', startsAt: '2027-02-11T04:30:00.000Z' }),
      fixture({ id: 'a', startsAt: '2027-02-09T04:30:00.000Z' }),
      fixture({ id: 'b', startsAt: '2027-02-10T04:30:00.000Z' }),
    ],
  });
  assert.deepEqual(s.days.map(d => d.number), [1, 2, 3]);
  assert.deepEqual(s.days.map(d => d.fixtures[0].id), ['a', 'b', 'c']);
});

test('fixtures inside a day run in start order', () => {
  const s = scheduleFrom({
    matches: [
      fixture({ id: 'noon', startsAt: '2027-02-09T06:30:00.000Z' }),
      fixture({ id: 'dawn', startsAt: '2027-02-09T02:30:00.000Z' }),
      fixture({ id: 'dusk', startsAt: '2027-02-09T12:30:00.000Z' }),
    ],
  });
  assert.deepEqual(s.days[0].fixtures.map(f => f.id), ['dawn', 'noon', 'dusk']);
});

test('the sport filter lists only sports that have a fixture', () => {
  const s = scheduleFrom({
    matches: [
      fixture({ sport: 'volleyball', sportName: 'Volleyball' }),
      fixture({ id: 'k', sport: 'kabaddi', sportName: 'Kabaddi' }),
      fixture({ id: 'v2', sport: 'volleyball', sportName: 'Volleyball' }),
    ],
  });
  assert.deepEqual(s.sports, ['Kabaddi', 'Volleyball']);
});

test('an empty tournament is an empty schedule, not a crash', () => {
  const s = scheduleFrom({ matches: [] });
  assert.equal(s.total, 0);
  assert.deepEqual(s.days, []);
  assert.deepEqual(s.sports, []);
  assert.ok(s.updatedAt);
});

test('rubbish in the match list does not take the schedule down', () => {
  const s = scheduleFrom({ matches: [null, undefined, fixture()] });
  assert.equal(s.total, 1);
});

test('a non-array matches value is treated as empty', () => {
  assert.equal(scheduleFrom({ matches: null }).total, 0);
  assert.equal(scheduleFrom({ matches: undefined }).total, 0);
});

test('the card keeps what the grid has to print', () => {
  const s = scheduleFrom({ matches: [fixture()] });
  const f = s.days[0].fixtures[0];
  assert.equal(f.sportName, 'Volleyball');
  assert.equal(f.venue, 'Volleyball Court');
  assert.equal(f.teamA.name, 'PDEU');
  assert.equal(f.teamB.name, 'Nirma University');
  assert.equal(f.roundLabel, 'League');
  assert.ok(f.startsAt);
});
