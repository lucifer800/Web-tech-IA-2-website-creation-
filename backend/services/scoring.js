const { SCORING } = require('../config/scoring');

// Per-sport score entry: what a secretary types, and how the one number the
// rest of the site ranks on is worked out from it.
//
// The canonical `score` on a side is never typed where it can be derived.
// Deriving it is the whole point: a volleyball secretary types the set
// points she has on the sheet in front of her, and "sets won" falls out of
// them. Asking for both invites a 25-20, 23-25, 15-11 scoreline saved next
// to a typed total of 3-0, and no later reader can tell which half is wrong.

/** Does this sport have an entry form defined? */
function hasSpec(sport) {
  return Object.prototype.hasOwnProperty.call(SCORING, sport);
}

function specFor(sport) {
  return SCORING[sport] || null;
}

const sum = list => (Array.isArray(list) ? list : []).reduce((t, n) => t + (Number(n) || 0), 0);

// How many units (sets, games) this side won, read off the two lists side by
// side. Only a unit both sides have a number for, and whose numbers differ,
// counts: an unfinished or unentered set is not a set anybody won, and a
// level one never happens in a completed set.
function unitsWon(own, opp) {
  const a = Array.isArray(own) ? own : [];
  const b = Array.isArray(opp) ? opp : [];
  let won = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i];
    const y = b[i];
    if (x == null || y == null) continue;
    if (Number(x) > Number(y)) won += 1;
  }
  return won;
}

// Fest placing points: 5 for a win, 3 for second, 1 for third, nothing
// below. A scratch, a false start or a no-height scores nothing however fast
// the heat was, so the status gate comes first.
function placingPoints(detail) {
  const status = String(detail.status || 'ok');
  if (status !== 'ok') return 0;
  const place = Number(detail.placing);
  if (place === 1) return 5;
  if (place === 2) return 3;
  if (place === 3) return 1;
  return 0;
}

// One derivation per sport, each taking this side's detail and the
// opponent's. Returning null means "cannot be derived from what has been
// entered yet", which leaves the score alone rather than writing a zero.
const DERIVE = {
  // A running tally is already the result: nothing to roll up.
  frisbee: own => numberOr(own.goals),
  // Shootout kicks are not goals and deliberately stay out of this.
  football: own => numberOr(own.goals),
  cricket: own => numberOr(own.runs),
  'tug-of-war': own => numberOr(own.pullsWon),
  basketball: own => {
    if (!Array.isArray(own.quarterPoints) || !own.quarterPoints.length) return null;
    return sum(own.quarterPoints) + sum(own.otPoints);
  },
  // An all-out is worth two points, which is why this cannot be a plain sum
  // of the columns the secretary types.
  kabaddi: own => {
    const raid = numberOr(own.raidPoints);
    const tackle = numberOr(own.tacklePoints);
    if (raid === null || tackle === null) return null;
    return raid + tackle + 2 * numberOr0(own.allOutsInflicted) + numberOr0(own.extraPoints);
  },
  athletics: own => {
    // An empty sheet is not a scratch. Both score nothing, but only one of
    // them is a result: with no placing and no status recorded there is
    // nothing to score yet, and writing a 0 would overwrite a score that was
    // typed in directly on the admin screen.
    if (own.placing == null && own.status == null) return null;
    return placingPoints(own);
  },
  volleyball: (own, opp) => countedOrNull(own.setPoints, opp.setPoints),
  'lawn-tennis': (own, opp) => countedOrNull(own.gamesPerSet, opp.gamesPerSet),
  pickleball: (own, opp) => countedOrNull(own.gamePoints, opp.gamePoints),
  // A rubber conceded without play still counts to the side that gets it.
  badminton: own => {
    const won = numberOr(own.rubbersWon);
    return won === null ? null : won + numberOr0(own.rubbersAwarded);
  },
  'table-tennis': own => numberOr(own.rubbersWon),
  // Half-points doubled, so a 2.5-1.5 tie stores as 5-3 and stays integral.
  chess: own =>
    Array.isArray(own.boardResults) && own.boardResults.length ? sum(own.boardResults) : null,
  'rifle-shooting': own =>
    Array.isArray(own.seriesScores) && own.seriesScores.length ? sum(own.seriesScores) : null,
};

// Three sports ask for the headline number as a field of its own as well as
// the units behind it: volleyball's "sets won" next to its set points,
// basketball's "points" next to its quarters. Both are on the paper sheet, so
// both are worth showing -- but only one of them can be authoritative. The
// server fills these in from the derivation and the form shows them locked,
// because a typed 3 sitting beside a derived 2 is the exact disagreement
// this module exists to prevent.
const MIRRORS = {
  volleyball: 'setsWon',
  basketball: 'points',
  pickleball: 'gamesWon',
};

/** The field, if any, that merely restates this sport's derived score. */
function mirrorKey(sport) {
  return MIRRORS[sport] || null;
}

function numberOr(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function numberOr0(value) {
  return numberOr(value) ?? 0;
}
// Units can only be counted once both sides have put something in.
function countedOrNull(own, opp) {
  const a = Array.isArray(own) ? own : [];
  const b = Array.isArray(opp) ? opp : [];
  if (!a.length && !b.length) return null;
  return unitsWon(a, b);
}

/**
 * The canonical score for one side, or null when the detail entered so far
 * cannot produce one. Sports with no derivation keep whatever was typed.
 */
function deriveScore(sport, ownDetail, oppDetail) {
  const derive = DERIVE[sport];
  if (!derive) return null;
  return derive(ownDetail || {}, oppDetail || {});
}

/** Sports whose score is worked out rather than typed. */
function isDerived(sport) {
  return Boolean(DERIVE[sport]);
}

// --- validation -----------------------------------------------------------

function checkOne(field, raw) {
  if (raw == null || raw === '') return { skip: true };

  if (field.type === 'bool') {
    if (typeof raw !== 'boolean') return { error: `${field.label} must be yes or no` };
    return { value: raw };
  }

  if (field.type === 'string') {
    const text = String(raw).trim();
    if (text.length > 200) return { error: `${field.label} is too long` };
    return text ? { value: text } : { skip: true };
  }

  if (field.type === 'int' || field.type === 'decimal') {
    const n = Number(raw);
    if (!Number.isFinite(n)) return { error: `${field.label} must be a number` };
    if (field.type === 'int' && !Number.isInteger(n)) {
      return { error: `${field.label} must be a whole number` };
    }
    if (typeof field.min === 'number' && n < field.min) {
      return { error: `${field.label} cannot be below ${field.min}` };
    }
    if (typeof field.max === 'number' && n > field.max) {
      return { error: `${field.label} cannot be above ${field.max}` };
    }
    return { value: n };
  }

  if (field.type === 'intList') {
    if (!Array.isArray(raw)) return { error: `${field.label} must be a list` };
    if (raw.length > 40) return { error: `${field.label} has too many entries` };
    const out = [];
    for (const item of raw) {
      // A blank inside a list is a unit not yet played, not a zero. Keeping
      // the hole matters: the set-counting above pairs the two lists by
      // position, so collapsing them would shift every later set.
      if (item == null || item === '') {
        out.push(null);
        continue;
      }
      const n = Number(item);
      if (!Number.isInteger(n)) return { error: `${field.label} must be whole numbers` };
      if (n < 0) return { error: `${field.label} cannot be negative` };
      if (n > 2000) return { error: `${field.label} has an implausible entry` };
      out.push(n);
    }
    return { value: out };
  }

  return { error: `${field.label} has an unsupported type` };
}

/**
 * Check one detail object against its sport's fields. Returns either
 * { error } or { value }, where value holds only the keys the spec names:
 * anything else the client sent is dropped rather than stored, so the shape
 * of what is saved stays something the form can render back.
 */
function validateDetail(sport, which, input) {
  const spec = specFor(sport);
  if (!spec) return { error: 'That sport has no score sheet' };
  if (input == null) return { value: {} };
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Score detail must be an object' };
  }

  const fields = which === 'match' ? spec.matchFields : spec.fields;
  const value = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(input, field.key)) continue;
    const checked = checkOne(field, input[field.key]);
    if (checked.error) return { error: checked.error };
    if (!checked.skip) value[field.key] = checked.value;
  }
  return { value };
}

/**
 * The entry form for a sport, safe to hand to the browser: labels, bounds
 * and help text, with nothing about how the score is worked out.
 */
function formFor(sport) {
  const spec = specFor(sport);
  if (!spec) return null;
  const mirror = mirrorKey(sport);
  return {
    sport,
    headline: spec.headline,
    drawPossible: spec.drawPossible,
    derived: isDerived(sport),
    // `computed` tells the form to show the field but not let anyone type in
    // it: the server writes it from the derivation on every save.
    fields: spec.fields.map(f => (f.key === mirror ? { ...f, computed: true } : f)),
    matchFields: spec.matchFields,
  };
}

module.exports = {
  SCORING,
  hasSpec,
  specFor,
  formFor,
  validateDetail,
  deriveScore,
  isDerived,
  mirrorKey,
  unitsWon,
  placingPoints,
};
