// Everything in this file is pure: plain objects in, plain objects out, no
// database and no clock of its own (callers pass `now`). That is deliberate.
// The interesting logic here is the medal tally, the bracket grouping and the
// highlight window, and all of it can be unit tested without a MongoDB to
// hand. The route files stay thin wrappers that fetch documents and call in.

// Pure too: per-sport field definitions and the arithmetic that turns a
// score sheet into the one number the table ranks on. No database, no clock.
const { hasSpec, validateDetail, deriveScore, mirrorKey } = require('./scoring');

/** Knockout progression, weakest round first. Order drives bracket layout. */
const ROUNDS = ['league', 'r32', 'r16', 'qf', 'sf', 'bronze', 'final'];

const ROUND_LABELS = {
  league: 'League',
  r32: 'Round of 32',
  r16: 'Round of 16',
  qf: 'Quarter-final',
  sf: 'Semi-final',
  bronze: 'Bronze medal match',
  final: 'Final',
};

const STATUSES = ['scheduled', 'live', 'finished', 'cancelled'];
const CATEGORIES = ['men', 'women', 'mixed'];

/**
 * Points a medal is worth on the university leaderboard.
 *
 * One scheme for every sport. A per-sport weighting (cricket worth more than
 * chess, say) is a committee decision, not a technical one, so it is not
 * invented here; change these numbers if the committee rules otherwise.
 */
const MEDAL_POINTS = { gold: 5, silver: 3, bronze: 1 };

/** Matches finished within this window count as "today's highlights". */
const HIGHLIGHT_WINDOW_MS = 24 * 60 * 60 * 1000;

const asArray = v => (Array.isArray(v) ? v : []);
const time = v => (v ? new Date(v).getTime() || 0 : 0);

/**
 * Public shape of a match. Mongoose documents carry __v, internal ids and
 * whatever else the schema grows later; the public feed should not leak
 * fields by accident, so the projection is explicit.
 */
function toCard(match) {
  if (!match) return null;
  const m = typeof match.toObject === 'function' ? match.toObject() : match;
  return {
    id: String(m._id || m.id || ''),
    sport: m.sport,
    sportName: m.sportName || m.sport,
    category: m.category,
    round: m.round,
    roundLabel: ROUND_LABELS[m.round] || m.round,
    status: m.status,
    // The outcome travels with the card because a scoreline cannot say it:
    // a 1-1 final that went to penalties reads as a draw without it.
    outcome: m.outcome || 'played',
    wonBy: m.wonBy || null,
    // The score sheet behind the two numbers, so the match centre can print
    // "25-20, 23-25, 15-11" under a volleyball result. Safe to publish: it is
    // what goes on the printed sheet pinned to the noticeboard.
    teamA: { name: m.teamA?.name || '', score: m.teamA?.score ?? null, detail: m.teamA?.detail || {} },
    teamB: { name: m.teamB?.name || '', score: m.teamB?.score ?? null, detail: m.teamB?.detail || {} },
    detail: m.detail || {},
    venue: m.venue || '',
    note: m.note || '',
    startsAt: m.startsAt ? new Date(m.startsAt).toISOString() : null,
    finishedAt: m.finishedAt ? new Date(m.finishedAt).toISOString() : null,
  };
}

/**
 * Winner of a finished match, or null for a draw, an unfinished match or one
 * where a score is missing. Used for bracket progression and highlight text.
 */
// How a fixture ended, which is not the same question as what the scoreboard
// read. A side that is ahead when it forfeits has the better score and still
// loses the match; before this existed, winnerOf compared the two numbers and
// published the forfeiting side as the winner.
const OUTCOMES = ['played', 'tieBreak', 'walkover', 'conceded', 'awarded', 'noResult'];

// True when the result was decided by something other than the final score,
// so the scoreline describes the match but does not settle it.
function isAwarded(outcome) {
  return outcome === 'walkover' || outcome === 'conceded' || outcome === 'awarded';
}

// Played out in full to a level scoreline, then settled by a penalty
// shootout, a super over, a free-throw decider or a shoot-off. Unlike a
// walkover this has a real scoreline that belongs in the table; it simply
// does not name the winner. A knockout tie that finishes 1-1 is the case
// comparing two numbers can never express, and the alternative -- adding a
// phantom goal to the winner -- puts a goal in the scored column that nobody
// kicked.
function isTieBreak(outcome) {
  return outcome === 'tieBreak';
}

// Every result whose winner is recorded rather than worked out by comparing
// the two scores.
function winnerIsRecorded(outcome) {
  return isAwarded(outcome) || isTieBreak(outcome);
}

function winnerOf(match) {
  if (!match || match.status !== 'finished') return null;

  const outcome = match.outcome || 'played';

  // Abandoned with nothing decided. Not a draw: a draw is a result both
  // sides earned, and this is the absence of one.
  if (outcome === 'noResult') return null;

  // Walkover, concession, or a committee ruling. The winner is recorded,
  // never inferred, because the side that walks off is often the side in
  // front: a kabaddi team leading 28-14 that refuses to continue has lost.
  if (winnerIsRecorded(outcome)) {
    if (match.wonBy === 'A') return match.teamA?.name || null;
    if (match.wonBy === 'B') return match.teamB?.name || null;
    // Recorded as decided, but nobody said to whom. Refuse to guess: for a
    // tie-break the two scores are level by definition, so the comparison
    // below would call a settled knockout tie a draw.
    return null;
  }

  const a = match.teamA?.score;
  const b = match.teamB?.score;
  if (a == null || b == null || a === b) return null;
  return a > b ? match.teamA?.name || null : match.teamB?.name || null;
}

/**
 * University leaderboard, built from recorded medals rather than inferred
 * from match results.
 *
 * Inferring would mean guessing each sport's bronze rule — some award it to
 * the beaten semi-finalists, some play a third-place match, and athletics
 * hands out medals per event with no bracket at all. The committee records
 * the three medallists per event; this only counts them.
 */
function standingsFrom(medals) {
  const table = new Map();

  const add = (name, medal) => {
    const key = String(name || '').trim();
    if (!key) return;
    const row = table.get(key) || { name: key, gold: 0, silver: 0, bronze: 0, points: 0 };
    row[medal] += 1;
    row.points += MEDAL_POINTS[medal];
    table.set(key, row);
  };

  for (const m of asArray(medals)) {
    add(m.gold, 'gold');
    add(m.silver, 'silver');
    add(m.bronze, 'bronze');
  }

  const rows = [...table.values()].sort(
    (x, y) =>
      y.points - x.points ||
      y.gold - x.gold ||
      y.silver - x.silver ||
      y.bronze - x.bronze ||
      x.name.localeCompare(y.name)
  );

  // Universities level on every tiebreak genuinely share a rank, so the next
  // one down skips numbers the way a real medal table does: 1, 2, 2, 4.
  let lastKey = null;
  let lastRank = 0;
  return rows.map((row, i) => {
    const key = `${row.points}|${row.gold}|${row.silver}|${row.bronze}`;
    if (key !== lastKey) {
      lastRank = i + 1;
      lastKey = key;
    }
    return { ...row, rank: lastRank };
  });
}

/**
 * Knockout tree for one sport and category, as ordered rounds.
 *
 * League fixtures are returned under their own round rather than dropped:
 * several sports here run a group stage before the knockouts, and a bracket
 * that silently omitted them would look like missing data.
 */
function bracketFrom(matches) {
  const byRound = new Map();

  for (const match of asArray(matches)) {
    const round = ROUNDS.includes(match.round) ? match.round : 'league';
    if (!byRound.has(round)) byRound.set(round, []);
    byRound.get(round).push(match);
  }

  return ROUNDS.filter(r => byRound.has(r)).map(round => ({
    round,
    label: ROUND_LABELS[round],
    matches: byRound
      .get(round)
      .slice()
      .sort((a, b) => time(a.startsAt) - time(b.startsAt))
      .map(m => ({ ...toCard(m), winner: winnerOf(m) })),
  }));
}

/**
 * One line per notable result from the last day, newest first.
 *
 * A match the committee flagged is always included; otherwise a result has to
 * be recent to qualify. Without the window, "daily highlights" would slowly
 * become "every result since the fest began".
 */
function highlightsFrom(matches, now = Date.now()) {
  const cutoff = now - HIGHLIGHT_WINDOW_MS;

  return asArray(matches)
    .filter(m => m.status === 'finished')
    .filter(m => m.highlight || time(m.finishedAt) >= cutoff)
    .sort((a, b) => time(b.finishedAt) - time(a.finishedAt))
    .map(m => {
      const card = toCard(m);
      const winner = winnerOf(m);
      return {
        ...card,
        winner,
        headline: winner
          ? `${winner} win ${card.sportName} ${card.roundLabel.toLowerCase()}`
          : `${card.teamA.name} and ${card.teamB.name} draw`,
        flagged: Boolean(m.highlight),
      };
    });
}

/**
 * The single payload the public site polls.
 *
 * It is one request rather than six because the frontend refreshes it on a
 * timer: six endpoints on the same timer would multiply the load on a free
 * backend tier for no benefit. Brackets are deliberately NOT here — they are
 * per-sport and large, and they change far less often than a score.
 */
function feedFrom({ matches, medals, now = Date.now(), upcomingLimit = 8, recentLimit = 6 }) {
  const all = asArray(matches);

  const live = all
    .filter(m => m.status === 'live')
    .sort((a, b) => time(a.startsAt) - time(b.startsAt))
    .map(toCard);

  const upcoming = all
    .filter(m => m.status === 'scheduled' && time(m.startsAt) >= now)
    .sort((a, b) => time(a.startsAt) - time(b.startsAt))
    .slice(0, upcomingLimit)
    .map(toCard);

  const finished = all
    .filter(m => m.status === 'finished')
    .sort((a, b) => time(b.finishedAt) - time(a.finishedAt));

  const recent = finished.slice(0, recentLimit).map(m => ({ ...toCard(m), winner: winnerOf(m) }));

  return {
    updatedAt: new Date(now).toISOString(),
    live,
    upcoming,
    recent,
    // Drives the result popup. The client compares this id against the last
    // one it showed, so it must be the single newest finished match.
    latestResult: recent[0] || null,
    standings: standingsFrom(medals),
    highlights: highlightsFrom(all, now),
  };
}

/**
 * Trim and cap a free-text field.
 * Returns null when a required field is missing or blank, undefined when an
 * optional field was simply not sent, and the cleaned string otherwise.
 */
function cleanText(value, { max = 120, required = false } = {}) {
  if (typeof value !== 'string') return required ? null : undefined;
  const trimmed = value.trim().slice(0, max);
  if (required && !trimmed) return null;
  return trimmed;
}

/**
 * Read a score off admin input.
 *
 * Three outcomes, kept distinct on purpose. `skip` means the field was not
 * sent and the stored value stands. `value: null` means the committee cleared
 * it back to "no score recorded", which is different from zero. `error` means
 * they typed something that is not a score — reported rather than ignored,
 * because an admin who types a score and sees no complaint will assume the
 * scoreboard updated.
 */
function readScore(value) {
  if (typeof value === 'undefined') return { skip: true };
  if (value === null || value === '') return { value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return { error: 'Invalid score' };
  return { value: Math.round(n) };
}

/**
 * Copy the editable fields of admin input onto a match, validating as it
 * goes. Returns an error string, or null when everything applied.
 *
 * Deliberately field-by-field rather than Object.assign: the client must not
 * be able to set sportName or finishedAt, which the model derives, nor add
 * fields the schema does not know about.
 */
/**
 * What a fixture looked like, for the audit trail.
 *
 * Deliberately includes `outcome`, `wonBy` and both score sheets, none of
 * which the first version recorded. Without them a real change can persist as
 * a row whose before and after are identical: reassigning a walkover from one
 * side to the other moves the published winner without touching either score,
 * and correcting a set the sheet got wrong often leaves "sets won" where it
 * was. An audit row that cannot show those is worse than none, because it
 * looks like evidence that nothing happened.
 */
function matchSnapshot(match) {
  if (!match) return null;
  const side = s => ({
    name: s?.name ?? null,
    score: s?.score ?? null,
    // The sheet is the thing a secretary actually edits; the score is worked
    // out from it. Recording only the score records only the symptom.
    detail: s?.detail ? JSON.parse(JSON.stringify(s.detail)) : {},
  });
  return {
    status: match.status,
    round: match.round,
    outcome: match.outcome || 'played',
    wonBy: match.wonBy ?? null,
    teamA: side(match.teamA),
    teamB: side(match.teamB),
    detail: match.detail ? JSON.parse(JSON.stringify(match.detail)) : {},
    note: match.note || '',
  };
}

// Mongoose does not notice a replaced Mixed object on its own. Tests hand
// this module plain objects, which have no markModified, hence the guard.
function touch(doc, path) {
  if (doc && typeof doc.markModified === 'function') doc.markModified(path);
}

function applyMatchInput(match, body, { sportSlugs }) {
  const b = body || {};

  if (typeof b.sport === 'string') {
    if (!sportSlugs.includes(b.sport)) return 'Unknown sport';
    match.sport = b.sport;
  }
  if (typeof b.category === 'string') {
    if (!CATEGORIES.includes(b.category)) return 'Unknown category';
    match.category = b.category;
  }
  if (typeof b.round === 'string') {
    if (!ROUNDS.includes(b.round)) return 'Unknown round';
    match.round = b.round;
  }
  if (typeof b.status === 'string') {
    if (!STATUSES.includes(b.status)) return 'Unknown status';
    match.status = b.status;
  }
  if (typeof b.outcome === 'string') {
    if (!OUTCOMES.includes(b.outcome)) return 'Unknown outcome';
    match.outcome = b.outcome;
  }
  if ('wonBy' in b) {
    if (b.wonBy !== 'A' && b.wonBy !== 'B' && b.wonBy !== null) {
      return 'wonBy must be "A", "B" or null';
    }
    match.wonBy = b.wonBy;
  }

  // An awarded match that names no winner would publish no winner at all and
  // silently drop out of the league table, which looks identical to a fixture
  // nobody has got round to entering. Refuse it at the door instead.
  if (winnerIsRecorded(match.outcome) && match.status === 'finished' && !match.wonBy) {
    return isTieBreak(match.outcome)
      ? 'A match decided on a tie-break must say which side won it'
      : 'A walkover, concession or awarded match must say which side won';
  }
  // The reverse: a side named as the winner of a match that was played out
  // means someone changed the outcome back and left the field behind.
  if (!winnerIsRecorded(match.outcome) && match.wonBy) {
    match.wonBy = null;
  }

  for (const side of ['teamA', 'teamB']) {
    const incoming = b[side];
    if (!incoming) continue;

    if ('name' in incoming) {
      const name = cleanText(incoming.name, { max: 80, required: true });
      if (name === null) return `${side === 'teamA' ? 'The first' : 'The second'} team needs a name`;
      match[side].name = name;
    }

    const points = readScore(incoming.score);
    if (points.error) return points.error;
    if (!points.skip) match[side].score = points.value;
  }

  // The score sheet. Validated against the sport's own fields, then used to
  // work out the canonical score, so the number the league table ranks on
  // and the detail printed beneath it can never disagree.
  if (hasSpec(match.sport)) {
    if ('detail' in b) {
      const checked = validateDetail(match.sport, 'match', b.detail);
      if (checked.error) return checked.error;
      match.detail = { ...(match.detail || {}), ...checked.value };
      touch(match, 'detail');
    }

    for (const side of ['teamA', 'teamB']) {
      const incoming = b[side];
      if (!incoming || !('detail' in incoming)) continue;
      const checked = validateDetail(match.sport, 'side', incoming.detail);
      if (checked.error) return checked.error;
      match[side].detail = { ...(match[side].detail || {}), ...checked.value };
      touch(match, `${side}.detail`);
    }

    // Worked out from everything now on the fixture, not just what this
    // request carried: a secretary correcting set two alone still gets the
    // right "sets won" out of all three. A sport with nothing entered yet
    // derives null, which leaves a directly typed score alone -- that is
    // what keeps the existing admin screen working.
    const derivedA = deriveScore(match.sport, match.teamA?.detail, match.teamB?.detail);
    const derivedB = deriveScore(match.sport, match.teamB?.detail, match.teamA?.detail);
    if (derivedA !== null) match.teamA.score = derivedA;
    if (derivedB !== null) match.teamB.score = derivedB;

    // Keep the sheet's own restatement of the total honest. Whatever was
    // typed into "sets won" is replaced by what the set points actually say,
    // so the two can never be read against each other and disagree.
    const mirror = mirrorKey(match.sport);
    if (mirror) {
      if (derivedA !== null) {
        match.teamA.detail = { ...(match.teamA.detail || {}), [mirror]: derivedA };
        touch(match, 'teamA.detail');
      }
      if (derivedB !== null) {
        match.teamB.detail = { ...(match.teamB.detail || {}), [mirror]: derivedB };
        touch(match, 'teamB.detail');
      }
    }
  }

  if (typeof b.venue === 'string') match.venue = cleanText(b.venue, { max: 120});
  if (typeof b.note === 'string') match.note = cleanText(b.note, { max: 160 });
  if (typeof b.highlight === 'boolean') match.highlight = b.highlight;

  if (typeof b.startsAt === 'string') {
    const when = new Date(b.startsAt);
    if (Number.isNaN(when.getTime())) return 'Invalid start time';
    match.startsAt = when;
  }

  return null;
}

/**
 * India Standard Time, fixed at UTC+05:30. India has never observed daylight
 * saving, so this never needs a timezone database.
 *
 * The offset is applied before reading the date because the alternative --
 * grouping by the server's own clock, or by UTC -- files an early-morning
 * fixture under the wrong day. A 00:30 IST match on 10 February is 19:00 UTC
 * on the 9th, and a schedule that lists it under Day 1 sends people to a
 * ground on the day nobody is playing. Render runs in UTC; a laptop in
 * Gandhinagar does not. Neither should decide which day a match belongs to.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function istDayKey(value) {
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

/**
 * The whole fixture list, grouped into the days people actually read it by.
 *
 * Separate from feedFrom because the two answer different questions. The feed
 * says "what is happening right now", so it caps upcoming at eight and drops
 * anything already played. A schedule says "what is on this week", which means
 * every fixture, finished ones included -- a visitor looking up Thursday
 * wants to see that Thursday's volleyball ended 2-1, not a gap where it was.
 *
 * Days are whatever days have fixtures, numbered in order, rather than a fixed
 * five. If the organisers add a qualifier on the 8th, it becomes Day 1 by
 * itself; nothing here needs changing.
 */
function scheduleFrom({ matches, now = Date.now() }) {
  const cards = asArray(matches)
    .filter(m => m && m.status !== 'cancelled')
    .map(m => {
      const day = istDayKey(m.startsAt);
      return day ? { ...toCard(m), day } : null;
    })
    .filter(Boolean)
    .sort((a, b) => time(a.startsAt) - time(b.startsAt));

  const byDay = new Map();
  for (const card of cards) {
    if (!byDay.has(card.day)) byDay.set(card.day, []);
    byDay.get(card.day).push(card);
  }

  const days = [...byDay.keys()].sort().map((date, i) => ({
    date,
    number: i + 1,
    fixtures: byDay.get(date),
  }));

  // Only the sports that actually appear, so the filter never offers a sport
  // with nothing behind it.
  const sports = [...new Set(cards.map(c => c.sportName).filter(Boolean))].sort();

  return { updatedAt: new Date(now).toISOString(), total: cards.length, days, sports };
}

module.exports = {
  OUTCOMES,
  matchSnapshot,
  isAwarded,
  isTieBreak,
  winnerIsRecorded,
  cleanText,
  readScore,
  applyMatchInput,
  ROUNDS,
  ROUND_LABELS,
  STATUSES,
  CATEGORIES,
  MEDAL_POINTS,
  HIGHLIGHT_WINDOW_MS,
  toCard,
  winnerOf,
  standingsFrom,
  bracketFrom,
  highlightsFrom,
  feedFrom,
  scheduleFrom,
  istDayKey,
};
