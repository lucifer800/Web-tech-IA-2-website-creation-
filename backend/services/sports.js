// Pure helpers behind the per-sport pages: plain objects in, plain objects
// out, no database and no clock of its own. Same shape as services/results.js
// and for the same reason — the league table and the input validation are the
// parts worth testing, and neither should need a MongoDB to run.

const { SPORTS, SPORTS_BY_SLUG, DEADLINE } = require('../config/event');
const { cleanText, toCard, winnerOf, isAwarded, isTieBreak } = require('./results');

const DEFAULT_POINTS = { win: 3, draw: 1, loss: 0 };

/** The four sections of a sport page, in the order the nav shows them. */
// The round whose results build the league table. Every other value in
// ROUNDS (r32, r16, qf, sf, bronze, final) is a knockout tie, played by the
// teams the table produced, so counting it would let a semi-final rewrite
// the standings that decided who reached it.
const LEAGUE_ROUNDS = ['league'];

const SECTIONS = ['overview', 'matches', 'leaderboard', 'bracket'];

const asArray = v => (Array.isArray(v) ? v : []);

/**
 * League table for one sport, derived from its finished matches.
 *
 * Only finished matches count. A live match has a score on the board but no
 * result, and counting it would make the table flicker between states while
 * people are watching it.
 */
function tableFrom(matches, points = DEFAULT_POINTS, leagueRounds = LEAGUE_ROUNDS) {
  const rule = { ...DEFAULT_POINTS, ...(points || {}) };
  const table = new Map();

  const row = name => {
    const key = String(name || '').trim();
    if (!key) return null;
    if (!table.has(key)) {
      table.set(key, {
        name: key, played: 0, won: 0, lost: 0, drawn: 0,
        scored: 0, conceded: 0, points: 0,
        awarded: 0, awardedAgainst: 0,
      });
    }
    return table.get(key);
  };

  for (const m of asArray(matches)) {
    // Everyone with a fixture belongs in the table, so it shows the full
    // field on nil points before a ball is bowled rather than appearing a
    // team at a time as results arrive. Cancelled fixtures prove nothing.
    if (m.status === 'cancelled') continue;

    const a = row(m.teamA?.name);
    const b = row(m.teamB?.name);
    if (!a || !b) continue;

    // A league table ranks the group stage. Knockout fixtures are played by
    // the teams the table produced, so counting them would let a semi-final
    // rewrite the standings that decided who reached it. They still appear
    // in the match centre and the bracket.
    if (leagueRounds && !leagueRounds.includes(m.round || 'league')) continue;

    if (m.status !== 'finished') continue;

    const outcome = m.outcome || 'played';

    // Abandoned with nothing settled: both sides stay listed, neither is
    // charged a played match.
    if (outcome === 'noResult') continue;

    // Walkover, concession or committee ruling. The win and loss are real
    // and count, but no score is added: there is no scoreline to add. A
    // nominal 1-0 would otherwise sit in the same scored/conceded columns
    // as a shooting aggregate near 1100, and a side could improve its
    // difference by not turning up.
    if (isAwarded(outcome)) {
      const winner = m.wonBy === 'A' ? a : m.wonBy === 'B' ? b : null;
      // Awarded to nobody is not a result. Refuse to invent one.
      if (!winner) continue;
      const loser = winner === a ? b : a;
      a.played += 1; b.played += 1;
      winner.won += 1; loser.lost += 1;
      winner.points += rule.win; loser.points += rule.loss;
      winner.awarded += 1; loser.awardedAgainst += 1;
      continue;
    }

    // Decided on a penalty shootout, a super over, a free-throw decider or a
    // shoot-off. Opposite case to the one above: the scoreline here is real
    // -- both sides scored those goals over 90 minutes -- so it belongs in
    // the scored and conceded columns. What it cannot do is name a winner,
    // because a tie-break only happens when the two numbers are level. So
    // the score is added and the winner is read from the record, instead of
    // falling through to the comparison below, which would file a settled
    // knockout tie as a draw and hand both sides a point.
    if (isTieBreak(outcome)) {
      const ta = m.teamA?.score;
      const tb = m.teamB?.score;
      if (ta == null || tb == null) continue;
      const winner = m.wonBy === 'A' ? a : m.wonBy === 'B' ? b : null;
      if (!winner) continue;
      const loser = winner === a ? b : a;
      a.played += 1; b.played += 1;
      a.scored += ta; a.conceded += tb;
      b.scored += tb; b.conceded += ta;
      winner.won += 1; loser.lost += 1;
      winner.points += rule.win; loser.points += rule.loss;
      continue;
    }

    const sa = m.teamA?.score;
    const sb = m.teamB?.score;
    // A finished match with no score recorded is not a result yet; counting
    // it as a draw would hand both sides a point they never earned.
    if (sa == null || sb == null) continue;

    a.played += 1; b.played += 1;
    a.scored += sa; a.conceded += sb;
    b.scored += sb; b.conceded += sa;

    if (sa === sb) {
      a.drawn += 1; b.drawn += 1;
      a.points += rule.draw; b.points += rule.draw;
    } else {
      const [winner, loser] = sa > sb ? [a, b] : [b, a];
      winner.won += 1; loser.lost += 1;
      winner.points += rule.win; loser.points += rule.loss;
    }
  }

  const rows = [...table.values()]
    .map(r => ({ ...r, difference: r.scored - r.conceded }))
    .sort(
      (x, y) =>
        y.points - x.points ||
        y.difference - x.difference ||
        y.scored - x.scored ||
        y.won - x.won ||
        x.name.localeCompare(y.name)
    );

  // Teams level on every tiebreak share a rank, and the next one down skips
  // the numbers taken, the way a published table does: 1, 2, 2, 4.
  let lastKey = null;
  let lastRank = 0;
  return rows.map((r, i) => {
    const key = `${r.points}|${r.difference}|${r.scored}|${r.won}`;
    if (key !== lastKey) {
      lastRank = i + 1;
      lastKey = key;
    }
    return { ...r, rank: lastRank };
  });
}

/**
 * Mark the top `qualifiers` rows of a table as through to the next round.
 *
 * Zero or an unset count marks nobody, which is the right default: most
 * events have not decided their qualification cut when the table first
 * appears, and inventing one would highlight the wrong teams.
 */
function withQualification(rows, qualifiers = 0) {
  const cut = Number(qualifiers) || 0;
  return asArray(rows).map(r => ({ ...r, qualified: cut > 0 && r.rank <= cut }));
}

/**
 * The public payload for one sport page.
 *
 * A sport with no profile row still returns a usable page built from the
 * canonical sport list, so a page never 404s merely because the committee
 * has not filled it in yet.
 */
function sportPageFrom({ sport, profile, secretaries, matches, medals, now = Date.now() }) {
  const config = SPORTS_BY_SLUG[sport];
  if (!config) return null;

  const p = profile && typeof profile.toObject === 'function' ? profile.toObject() : profile;
  const all = asArray(matches);

  const deadline = p?.registrationDeadline || DEADLINE;

  return {
    slug: config.slug,
    name: config.name,
    squad: config.squad,
    capacity: config.capacity,
    // The authoritative entry fee, from the same source that bills it.
    entryFee: config.fee,

    tagline: p?.tagline || '',
    about: p?.about || '',
    format: p?.format || '',
    rules: asArray(p?.rules),
    venue: p?.venue || '',
    scheduleNote: p?.scheduleNote || '',
    fees: asArray(p?.fees).map(f => ({ label: f.label, amount: f.amount, note: f.note || '' })),

    registrationDeadline: new Date(deadline).toISOString(),
    registrationOpen: now <= new Date(deadline).getTime(),
    published: Boolean(p?.published),

    secretaries: asArray(secretaries).map(s =>
      typeof s.toPublic === 'function' ? s.toPublic() : s
    ),

    matches: {
      live: all.filter(m => m.status === 'live').map(toCard),
      upcoming: all
        .filter(m => m.status === 'scheduled')
        .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
        .map(toCard),
      finished: all
        .filter(m => m.status === 'finished')
        .sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt))
        .map(m => ({ ...toCard(m), winner: winnerOf(m) })),
    },

    table: withQualification(tableFrom(all, p?.points), p?.qualifiers),
    medals: asArray(medals).map(m => ({
      category: m.category,
      gold: m.gold || '',
      silver: m.silver || '',
      bronze: m.bronze || '',
    })),
  };
}

/**
 * Copy an admin's edits onto a profile, validating field by field.
 * Returns an error string, or null when everything applied.
 *
 * Field-by-field rather than Object.assign so the client cannot set `sport`,
 * `sportName` or `updatedAt`, which are derived or identifying.
 */
function applyProfileInput(profile, body) {
  const b = body || {};

  for (const [field, max] of [
    ['tagline', 140], ['about', 1200], ['format', 300],
    ['venue', 120], ['scheduleNote', 200],
  ]) {
    if (typeof b[field] === 'string') profile[field] = cleanText(b[field], { max });
  }

  if ('rules' in b) {
    if (!Array.isArray(b.rules)) return 'Rules must be a list';
    if (b.rules.length > 40) return 'That is too many rules (40 at most)';
    const rules = [];
    for (const r of b.rules) {
      if (typeof r !== 'string') return 'Every rule must be text';
      const text = r.trim().slice(0, 300);
      if (text) rules.push(text);
    }
    profile.rules = rules;
  }

  if ('fees' in b) {
    if (!Array.isArray(b.fees)) return 'Fees must be a list';
    if (b.fees.length > 12) return 'That is too many fee lines (12 at most)';
    const fees = [];
    for (const f of b.fees) {
      if (!f || typeof f !== 'object') return 'Each fee needs a label and an amount';
      const label = cleanText(f.label, { max: 40, required: true });
      if (label === null) return 'Each fee needs a label';
      const amount = Number(f.amount);
      if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) {
        return `Invalid amount for "${label}"`;
      }
      fees.push({ label, amount: Math.round(amount), note: cleanText(f.note, { max: 80 }) || '' });
    }
    profile.fees = fees;
  }

  if ('points' in b) {
    const pts = b.points || {};
    const next = { ...DEFAULT_POINTS, ...(profile.points || {}) };
    for (const key of ['win', 'draw', 'loss']) {
      if (!(key in pts)) continue;
      const n = Number(pts[key]);
      if (!Number.isFinite(n) || n < 0 || n > 100) return `Invalid points for a ${key}`;
      next[key] = Math.round(n);
    }
    profile.points = next;
  }

  if ('qualifiers' in b) {
    const n = Number(b.qualifiers);
    if (!Number.isFinite(n) || n < 0 || n > 64) return 'Invalid number of qualifiers';
    profile.qualifiers = Math.round(n);
  }

  if ('registrationDeadline' in b) {
    if (b.registrationDeadline === null || b.registrationDeadline === '') {
      profile.registrationDeadline = null;
    } else {
      const when = new Date(b.registrationDeadline);
      if (Number.isNaN(when.getTime())) return 'Invalid registration deadline';
      profile.registrationDeadline = when;
    }
  }

  if (typeof b.published === 'boolean') profile.published = b.published;

  return null;
}

module.exports = {
  LEAGUE_ROUNDS,
  DEFAULT_POINTS,
  SECTIONS,
  SPORT_SLUGS: SPORTS.map(s => s.slug),
  tableFrom,
  withQualification,
  sportPageFrom,
  applyProfileInput,
};
