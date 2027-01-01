/**
 * The date arithmetic behind the fixture grid.
 *
 * Pulled out of the component for one reason: the server groups fixtures into
 * days and the client decides which of those days to open on, and if the two
 * ever disagree about what day it is in India, the page opens on the wrong
 * tab during the only week it matters. Keeping both halves of that rule in one
 * tested file is the only way to know they agree -- backend/test/schedule.test.js
 * imports this module and checks it against the server's own implementation.
 */

/** India Standard Time, fixed at UTC+05:30. India has never observed daylight
 *  saving, so this needs no timezone database and no maintenance. */
export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export const IST = 'Asia/Kolkata';

/**
 * The calendar day a moment falls on in India, as YYYY-MM-DD.
 *
 * Must stay byte-identical in behaviour to istDayKey in
 * backend/services/results.js. A 00:30 IST fixture on 10 February is 19:00 UTC
 * on the 9th; grouping by UTC would list it a day early and send a crowd to an
 * empty ground.
 */
export function istDayKey(value) {
  const t = value == null ? NaN : new Date(value).getTime();
  if (!Number.isFinite(t)) return null;
  const shifted = new Date(t + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  // Built from components rather than sliced out of toISOString(). Slicing
  // mis-keys an expanded year (+020270-02-09 becomes "+020270-02", which sorts
  // before every real day) and toISOString() throws outright near the edge of
  // the representable range, which on a public route is a 500. Reading the
  // components cannot throw: an out-of-range shift gives an Invalid Date whose
  // getUTCFullYear() is NaN, and that falls through to null.
  if (!Number.isFinite(year) || year < 1000 || year > 9999) return null;
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Today in India, in the same form the server groups by. */
export const todayInIndia = (now = Date.now()) => istDayKey(now);

/**
 * Which day tab to open on: today during the fest, the first day before it,
 * the last day after it. Opening on Day 1 on the Thursday of a five-day
 * tournament makes every visitor click twice to reach what is actually on.
 *
 * Takes day keys rather than an index so it works the same on the published
 * draw and on the provisional list.
 */
export function openingDay(dayKeys, now = Date.now()) {
  if (!Array.isArray(dayKeys) || !dayKeys.length) return 0;
  const today = todayInIndia(now);
  if (!today) return 0;
  const i = dayKeys.findIndex(d => d >= today);
  return i === -1 ? dayKeys.length - 1 : i;
}

/** 24-hour, zero-padded, in IST. en-GB rather than en-IN: it prints 00:30 for
 *  midnight where some engines give en-IN a 24:30. */
export function clock(iso) {
  // `iso == null` first, because new Date(null) is the epoch rather than an
  // invalid date: a fixture with no start time would otherwise print a
  // perfectly plausible 05:30 instead of saying it does not know.
  const t = iso == null ? NaN : new Date(iso).getTime();
  if (!Number.isFinite(t)) return '--:--';
  const d = new Date(t);
  try {
    return d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: IST,
    });
  } catch {
    // A browser built without full ICU rejects the timeZone option. Falling
    // back to the fixed offset is better than a blank column.
    return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(11, 16);
  }
}

/** "09 Feb · Tue", from a YYYY-MM-DD day key. Parsed at midday so that no
 *  timezone can nudge it onto the day before. */
export function dayStamp(dayKey) {
  const d = new Date(`${dayKey}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dayKey;
  try {
    const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: IST });
    const weekday = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: IST });
    return `${date} · ${weekday}`;
  } catch {
    return dayKey;
  }
}

/** What goes in the status column, and the class that colours it. */
export function statusOf(fixture) {
  if (!fixture) return { text: 'Upcoming', mod: '' };
  if (fixture.status === 'live') return { text: 'Live', mod: 'schedule__status--live' };
  if (fixture.status === 'finished') {
    const a = fixture.teamA?.score;
    const b = fixture.teamB?.score;
    if (a !== null && a !== undefined && b !== null && b !== undefined) {
      return { text: `${a}–${b}`, mod: 'schedule__status--done' };
    }
    return { text: 'Played', mod: 'schedule__status--done' };
  }
  return { text: 'Upcoming', mod: '' };
}

/**
 * The fixture column. Two named sides read as a fixture; anything less falls
 * back to the round, which is what an athletics heat actually is. The schema
 * requires both names, so the fallback is belt and braces.
 */
export function fixtureLabel(fixture) {
  const a = fixture?.teamA?.name?.trim();
  const b = fixture?.teamB?.name?.trim();
  if (a && b) return `${a} vs ${b}`;
  return a || b || fixture?.roundLabel || fixture?.round || '—';
}
