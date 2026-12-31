/**
 * Turns two stored snapshots into the list of things that actually changed.
 *
 * The audit collection stores whole fixtures rather than just the score,
 * because a score is derived from a score sheet: correcting a mis-keyed set
 * can leave the score identical while still being the change somebody is
 * disputing. That makes the rows correct but unreadable — settling an
 * argument should not mean comparing two JSON blobs by eye. This turns a row
 * into "Points in each set (Nirma): 20, 25, 11 → 20, 25, 12".
 *
 * Everything here is pure. It is tested from backend/test/auditDiff.test.js,
 * because that is where the repository's only test runner lives and this is
 * the logic an organiser will lean on to settle a protest.
 */

const DASH = '—';

export const ACTION_WORDS = {
  'match.create': 'Fixture added',
  'match.update': 'Fixture changed',
  'match.delete': 'Fixture deleted',
  'medal.set': 'Podium set',
  'registration.update': 'Registration changed',
  checkin: 'Checked in',
  'secretary.create': 'Secretary added',
  'secretary.update': 'Secretary changed',
  'secretary.password.reset': 'Password reset by an organiser',
  'secretary.password.change': 'Password changed by its owner',
  'secretary.login': 'Secretary signed in',
  'sport.profile.update': 'Sport page edited',
  'payment.pending': 'Payment started',
  'payment.paid': 'Payment received',
  'payment.failed': 'Payment failed',
};

const OUTCOME_WORDS = {
  played: 'Played out',
  tieBreak: 'Level, won on a tie-break',
  walkover: 'Walkover',
  conceded: 'Conceded',
  awarded: 'Awarded by the committee',
  noResult: 'Abandoned, no result',
};

const PLAIN_LABELS = {
  status: 'Status',
  round: 'Round',
  note: 'Note',
  outcome: 'How it was decided',
  'teamA.name': 'Team A',
  'teamB.name': 'Team B',
  paymentStatus: 'Payment',
  amountPaid: 'Amount paid',
  checkedIn: 'Checked in',
  emailVerified: 'Email verified',
};

/** A blank box in a score sheet is stored as null, never as zero. */
const blank = v => v === null || v === undefined || v === '';

export function showValue(v) {
  if (blank(v)) return DASH;
  if (Array.isArray(v)) {
    if (!v.length) return DASH;
    // A hole inside a list is a set or board not yet played, which is not the
    // same as a zero and must not be shown as one.
    return v.map(x => (blank(x) ? '–' : String(x))).join(', ');
  }
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

const isLeaf = v => v === null || typeof v !== 'object' || Array.isArray(v);

export function flatten(value, prefix = '', out = {}) {
  if (isLeaf(value)) {
    if (prefix) out[prefix] = value;
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    flatten(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

function same(x, y) {
  if (blank(x) && blank(y)) return true;
  if (Array.isArray(x) && Array.isArray(y)) {
    return x.length === y.length && x.every((v, i) => same(v, y[i]) || v === y[i]);
  }
  return x === y;
}

export function changedPaths(before, after) {
  const a = flatten(before || {});
  const b = flatten(after || {});
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return keys
    .filter(k => !same(a[k], b[k]))
    .map(k => ({ path: k, from: a[k], to: b[k] }));
}

const fieldByKey = (fields, key) => (fields || []).find(f => f.key === key);

function sideName(which, ctx) {
  if (which === 'A') return ctx.teamA || 'Team A';
  if (which === 'B') return ctx.teamB || 'Team B';
  return 'nobody';
}

const scoreline = (snap, _ctx) =>
  `${showValue(snap?.teamA?.score)} – ${showValue(snap?.teamB?.score)}`;

function describe({ path, from, to }, ctx) {
  const onSide = /^team([AB])\.detail\.(.+)$/.exec(path);
  if (onSide) {
    const field = fieldByKey(ctx.form?.fields, onSide[2]);
    return {
      label: field?.label || onSide[2],
      side: sideName(onSide[1], ctx),
      // A computed field is the server's own derivation, so a change to it is
      // a consequence of the sheet above it, not an edit somebody made.
      derived: Boolean(field?.computed),
      from: showValue(from),
      to: showValue(to),
    };
  }

  const onMatch = /^detail\.(.+)$/.exec(path);
  if (onMatch) {
    const field = fieldByKey(ctx.form?.matchFields, onMatch[1]);
    return { label: field?.label || onMatch[1], from: showValue(from), to: showValue(to) };
  }

  if (path === 'wonBy') {
    return {
      label: 'Won by',
      decisive: true,
      from: sideName(from, ctx),
      to: sideName(to, ctx),
    };
  }

  if (path === 'outcome') {
    return {
      label: PLAIN_LABELS.outcome,
      decisive: true,
      from: OUTCOME_WORDS[from] || showValue(from),
      to: OUTCOME_WORDS[to] || showValue(to),
    };
  }

  // A path this file has no label for still shows, under its own key. A
  // history that quietly drops what it does not recognise is worse than an
  // ugly one, because it reads as "nothing else was touched".
  return { label: PLAIN_LABELS[path] || path, from: showValue(from), to: showValue(to) };
}

/**
 * ctx: { form, teamA, teamB } — the sport's score-sheet definition and the
 * two team names, so a sheet key becomes the label the secretary typed into
 * and 'A' becomes a college.
 */
export function diffSnapshots(before, after, ctx = {}) {
  const changes = changedPaths(before, after);
  const rows = [];

  // Both sides' scores collapse into one line: "0 – 0 → 2 – 1" is the thing
  // being argued about, and two separate rows for it read as two edits.
  if (changes.some(c => c.path === 'teamA.score' || c.path === 'teamB.score')) {
    rows.push({
      label: 'Score',
      headline: true,
      from: scoreline(before, ctx),
      to: scoreline(after, ctx),
    });
  }

  for (const c of changes) {
    if (c.path === 'teamA.score' || c.path === 'teamB.score') continue;
    rows.push(describe(c, ctx));
  }

  return rows;
}

/**
 * A deleted fixture has a before and no after, so diffing it produces every
 * field "changing" to nothing. That is true and useless: what an organiser
 * needs from a deletion is what the fixture was, so this reads the snapshot
 * as a state instead of as a change.
 */
export function stateOf(snapshot, ctx = {}) {
  return diffSnapshots({}, snapshot, ctx)
    .filter(r => r.to !== DASH)
    .map(r => ({ ...r, value: r.to }));
}

/** One line for a collapsed row: the change that matters, or how many there were. */
export function summarise(rows) {
  if (!rows.length) return 'No field changed';
  const lead = rows.find(r => r.headline) || rows.find(r => r.decisive) || rows[0];
  const rest = rows.length - 1;
  // The side has to be in the collapsed line. "Points in each set:
  // 20, 25, 11 -> 20, 25, 12" is the exact row somebody is protesting about,
  // and without a college it does not say whose set was corrected.
  const whose = lead.side ? ` (${lead.side})` : '';
  const head = `${lead.label}${whose}: ${lead.from} → ${lead.to}`;
  return rest > 0 ? `${head} · +${rest} more` : head;
}

/** The same, for a row that records a state rather than a change. */
export function summariseState(rows) {
  if (!rows.length) return 'Nothing had been recorded on it';
  const lead = rows.find(r => r.headline) || rows[0];
  const whose = lead.side ? ` (${lead.side})` : '';
  const rest = rows.length - 1;
  const head = `${lead.label}${whose} was ${lead.value}`;
  return rest > 0 ? `${head} · ${rest} more field${rest === 1 ? '' : 's'}` : head;
}
