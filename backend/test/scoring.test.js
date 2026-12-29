const test = require('node:test');
const assert = require('node:assert');

const {
  SCORING, formFor, validateDetail, deriveScore, isDerived, hasSpec,
} = require('../services/scoring');
const { winnerOf, applyMatchInput, OUTCOMES, isTieBreak, isAwarded } = require('../services/results');
const { tableFrom } = require('../services/sports');
const { SPORTS } = require('../config/event');

const SLUGS = SPORTS.map(s => s.slug);

// --- the forms themselves ---------------------------------------------

test('every sport the committee runs has a score sheet', () => {
  for (const slug of SLUGS) {
    assert.ok(hasSpec(slug), `${slug} has no scoring spec`);
    const form = formFor(slug);
    assert.ok(form.fields.length > 0, `${slug} has no side fields`);
    assert.ok(form.headline, `${slug} has no headline label`);
  }
});

test('no spec names a sport the committee does not run', () => {
  for (const slug of Object.keys(SCORING)) {
    assert.ok(SLUGS.includes(slug), `${slug} is not a real sport`);
  }
});

test('every field is renderable: key, label and a known type', () => {
  const types = new Set(['int', 'decimal', 'string', 'bool', 'intList']);
  for (const slug of SLUGS) {
    const { fields, matchFields } = formFor(slug);
    for (const f of [...fields, ...matchFields]) {
      assert.ok(f.key, `${slug} has a field with no key`);
      assert.ok(f.label, `${slug}.${f.key} has no label`);
      assert.ok(types.has(f.type), `${slug}.${f.key} has type ${f.type}`);
    }
  }
});

// --- the worked examples the specs were verified against ---------------

test('kabaddi counts an all-out as two points, not one column', () => {
  // Quarter-final worked example: 19 raid + 11 tackle + 2 all-outs + 1 extra.
  const a = { raidPoints: 19, tacklePoints: 11, allOutsInflicted: 2, extraPoints: 1 };
  const b = { raidPoints: 16, tacklePoints: 9, allOutsInflicted: 1, extraPoints: 0 };
  assert.strictEqual(deriveScore('kabaddi', a, b), 35);
  assert.strictEqual(deriveScore('kabaddi', b, a), 27);
});

test('chess stores board points doubled so a 2.5-1.5 stays whole', () => {
  const pdeu = { boardResults: [0, 2, 1, 2] };
  const nirma = { boardResults: [2, 0, 1, 0] };
  const a = deriveScore('chess', pdeu, nirma);
  const b = deriveScore('chess', nirma, pdeu);
  assert.strictEqual(a, 5);
  assert.strictEqual(b, 3);
  // The checksum that catches a mistyped board: two points per board, always.
  assert.strictEqual(a + b, 2 * 4);
});

test('volleyball counts sets won, never the points inside them', () => {
  const pdeu = { setPoints: [25, 23, 15] };
  const nirma = { setPoints: [20, 25, 11] };
  assert.strictEqual(deriveScore('volleyball', pdeu, nirma), 2);
  assert.strictEqual(deriveScore('volleyball', nirma, pdeu), 1);
});

test('an unfinished set belongs to nobody', () => {
  // Set three is in progress: one side has entered nothing for it yet.
  const a = { setPoints: [25, 20, 12] };
  const b = { setPoints: [20, 25, null] };
  assert.strictEqual(deriveScore('volleyball', a, b), 1);
  assert.strictEqual(deriveScore('volleyball', b, a), 1);
});

test('basketball adds overtime to the quarters', () => {
  const a = { quarterPoints: [14, 11, 18, 15], otPoints: [9] };
  const b = { quarterPoints: [16, 13, 10, 19], otPoints: [6] };
  assert.strictEqual(deriveScore('basketball', a, b), 67);
  assert.strictEqual(deriveScore('basketball', b, a), 64);
});

test('athletics scores the placing, not the time', () => {
  assert.strictEqual(deriveScore('athletics', { status: 'ok', placing: 1 }, {}), 5);
  assert.strictEqual(deriveScore('athletics', { status: 'ok', placing: 2 }, {}), 3);
  assert.strictEqual(deriveScore('athletics', { status: 'ok', placing: 3 }, {}), 1);
  assert.strictEqual(deriveScore('athletics', { status: 'ok', placing: 4 }, {}), 0);
});

test('a scratched athlete scores nothing however fast the heat was', () => {
  // A disqualification does not keep the placing it crossed the line in.
  assert.strictEqual(deriveScore('athletics', { status: 'dq', placing: 1, timeSeconds: 10.9 }, {}), 0);
});

test('a conceded badminton rubber still counts to the side given it', () => {
  assert.strictEqual(deriveScore('badminton', { rubbersWon: 2, rubbersAwarded: 1 }, {}), 3);
});

// --- derivation as a contract ------------------------------------------

test('nothing entered derives nothing, so a typed score survives', () => {
  // This is what keeps the existing admin screen working: it sends a score
  // and no detail, and must not have it overwritten with a zero.
  for (const slug of SLUGS) {
    if (!isDerived(slug)) continue;
    assert.strictEqual(deriveScore(slug, {}, {}), null, `${slug} invented a score from nothing`);
  }
});

test('a typed score is replaced once the detail behind it is entered', () => {
  const match = {
    sport: 'kabaddi', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: 99, detail: {} },
    teamB: { name: 'Nirma', score: 99, detail: {} },
  };
  const problem = applyMatchInput(match, {
    teamA: { detail: { raidPoints: 19, tacklePoints: 11, allOutsInflicted: 2, extraPoints: 1 } },
    teamB: { detail: { raidPoints: 16, tacklePoints: 9, allOutsInflicted: 1, extraPoints: 0 } },
  }, { sportSlugs: SLUGS });
  assert.strictEqual(problem, null);
  assert.strictEqual(match.teamA.score, 35);
  assert.strictEqual(match.teamB.score, 27);
});

test('correcting one set re-derives from all of them, not just the change', () => {
  const match = {
    sport: 'volleyball', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: null, detail: { setPoints: [25, 23, 15] } },
    teamB: { name: 'Nirma', score: null, detail: { setPoints: [20, 25, 11] } },
  };
  // Set two was typed as 23 but the sheet says it was level; only teamA moves.
  const problem = applyMatchInput(match, {
    teamA: { detail: { setPoints: [25, 25, 15] } },
  }, { sportSlugs: SLUGS });
  assert.strictEqual(problem, null);
  // Set two is now level, so it counts for neither: 2-0 on completed sets.
  assert.strictEqual(match.teamA.score, 2);
  assert.strictEqual(match.teamB.score, 0);
});

// --- validation ---------------------------------------------------------

test('a score outside the plausible range is refused with a message', () => {
  const bad = validateDetail('frisbee', 'side', { goals: 500 });
  assert.ok(bad.error);
  assert.match(bad.error, /cannot be above/);
});

test('a whole-number field refuses a fraction', () => {
  const bad = validateDetail('frisbee', 'side', { goals: 7.5 });
  assert.ok(bad.error);
  assert.match(bad.error, /whole number/);
});

test('a negative score is refused', () => {
  assert.ok(validateDetail('frisbee', 'side', { goals: -1 }).error);
});

test('keys the sport does not define are dropped, not stored', () => {
  const ok = validateDetail('frisbee', 'side', { goals: 11, sneaked: 'anything' });
  assert.deepStrictEqual(ok.value, { goals: 11 });
});

test('a blank inside a list stays a hole so later units keep their place', () => {
  const ok = validateDetail('volleyball', 'side', { setPoints: [25, '', 15] });
  assert.deepStrictEqual(ok.value.setPoints, [25, null, 15]);
});

test('a list of words is refused, and so is a list that is not one', () => {
  assert.ok(validateDetail('volleyball', 'side', { setPoints: ['twenty'] }).error);
  assert.ok(validateDetail('volleyball', 'side', { setPoints: 25 }).error);
});

test('a bad score sheet stops the write instead of saving half of it', () => {
  const match = {
    sport: 'frisbee', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: 5, detail: { goals: 5 } },
    teamB: { name: 'Nirma', score: 3, detail: { goals: 3 } },
  };
  const problem = applyMatchInput(match, {
    teamA: { detail: { goals: 9999 } },
  }, { sportSlugs: SLUGS });
  assert.ok(problem, 'an impossible entry was accepted');
  assert.strictEqual(match.teamA.score, 5, 'the old score was overwritten anyway');
});

// --- the tie-break outcome ---------------------------------------------

test('tieBreak is a known outcome and is not an awarded one', () => {
  assert.ok(OUTCOMES.includes('tieBreak'));
  assert.strictEqual(isTieBreak('tieBreak'), true);
  // The distinction the league table turns on: an awarded match has no
  // scoreline, a tie-break has a real one.
  assert.strictEqual(isAwarded('tieBreak'), false);
});

test('a knockout tie level at full time is won by the side recorded', () => {
  // 1-1 after extra time, PDEU win on penalties. Comparing the two numbers
  // calls this a draw; a final cannot be a draw.
  const match = {
    sport: 'football', status: 'finished', outcome: 'tieBreak', wonBy: 'A', round: 'final',
    teamA: { name: 'PDEU', score: 1 },
    teamB: { name: 'Nirma', score: 1 },
  };
  assert.strictEqual(winnerOf(match), 'PDEU');
});

test('a tie-break with nobody named is refused at the write, not guessed', () => {
  const match = {
    sport: 'football', status: 'finished', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: 1 }, teamB: { name: 'Nirma', score: 1 },
  };
  const problem = applyMatchInput(match, { outcome: 'tieBreak' }, { sportSlugs: SLUGS });
  assert.ok(problem);
  assert.match(problem, /tie-break/);
});

test('a tie-break keeps its real scoreline in the table, unlike a walkover', () => {
  const tie = tableFrom([{
    status: 'finished', round: 'league', outcome: 'tieBreak', wonBy: 'A',
    teamA: { name: 'PDEU', score: 1 }, teamB: { name: 'Nirma', score: 1 },
  }]);
  const pdeu = tie.find(r => r.name === 'PDEU');
  const nirma = tie.find(r => r.name === 'Nirma');
  // The goals were really scored, so they count...
  assert.strictEqual(pdeu.scored, 1);
  assert.strictEqual(pdeu.conceded, 1);
  assert.strictEqual(pdeu.difference, 0);
  // ...but the tie is not a draw: one side won it.
  assert.strictEqual(pdeu.won, 1);
  assert.strictEqual(pdeu.drawn, 0);
  assert.strictEqual(nirma.lost, 1);
  assert.strictEqual(nirma.drawn, 0);
});

test('a walkover still adds no scoreline, so the two stay distinguishable', () => {
  const wo = tableFrom([{
    status: 'finished', round: 'league', outcome: 'walkover', wonBy: 'A',
    teamA: { name: 'PDEU', score: 1 }, teamB: { name: 'Nirma', score: 0 },
  }]);
  const pdeu = wo.find(r => r.name === 'PDEU');
  assert.strictEqual(pdeu.won, 1);
  assert.strictEqual(pdeu.scored, 0, 'a walkover put a goal in the scored column');
  assert.strictEqual(pdeu.difference, 0);
});

test('a tie-break awarded to nobody counts for nobody', () => {
  const rows = tableFrom([{
    status: 'finished', round: 'league', outcome: 'tieBreak', wonBy: null,
    teamA: { name: 'PDEU', score: 1 }, teamB: { name: 'Nirma', score: 1 },
  }]);
  assert.strictEqual(rows.find(r => r.name === 'PDEU').played, 0);
});

test('a typed "sets won" cannot disagree with the sets actually played', () => {
  const match = {
    sport: 'volleyball', status: 'live', outcome: 'played', wonBy: null,
    teamA: { name: 'PDEU', score: null, detail: {} },
    teamB: { name: 'Nirma', score: null, detail: {} },
  };
  // The secretary types the set points correctly but fat-fingers the total.
  const problem = applyMatchInput(match, {
    teamA: { detail: { setPoints: [25, 23, 15], setsWon: 3 } },
    teamB: { detail: { setPoints: [20, 25, 11], setsWon: 0 } },
  }, { sportSlugs: SLUGS });
  assert.strictEqual(problem, null);
  assert.strictEqual(match.teamA.score, 2);
  assert.strictEqual(match.teamB.score, 1);
  // The sheet's own restatement is corrected rather than kept as typed.
  assert.strictEqual(match.teamA.detail.setsWon, 2);
  assert.strictEqual(match.teamB.detail.setsWon, 1);
});

test('the form marks a restated total as not for typing', () => {
  const volley = formFor('volleyball').fields.find(f => f.key === 'setsWon');
  assert.strictEqual(volley.computed, true);
  // A field that is genuinely typed is not marked.
  const points = formFor('volleyball').fields.find(f => f.key === 'setPoints');
  assert.strictEqual(points.computed, undefined);
});

test('basketball and pickleball restate their totals too', () => {
  assert.strictEqual(formFor('basketball').fields.find(f => f.key === 'points').computed, true);
  assert.strictEqual(formFor('pickleball').fields.find(f => f.key === 'gamesWon').computed, true);
});

test('a published card carries the sheet and how the match ended', () => {
  const { toCard } = require('../services/results');
  const card = toCard({
    _id: 'x', sport: 'volleyball', status: 'finished',
    outcome: 'tieBreak', wonBy: 'A',
    teamA: { name: 'PDEU', score: 2, detail: { setPoints: [25, 23, 15] } },
    teamB: { name: 'Nirma', score: 1, detail: { setPoints: [20, 25, 11] } },
    startsAt: new Date(0),
  });
  // Without the outcome a level scoreline on a card reads as a draw.
  assert.strictEqual(card.outcome, 'tieBreak');
  assert.strictEqual(card.wonBy, 'A');
  // And the sheet is what lets the match centre print the set scores.
  assert.deepStrictEqual(card.teamA.detail.setPoints, [25, 23, 15]);
});

test('a card for a match with no sheet still has somewhere to look', () => {
  const { toCard } = require('../services/results');
  const card = toCard({ _id: 'y', sport: 'chess', teamA: { name: 'A' }, teamB: { name: 'B' } });
  assert.deepStrictEqual(card.teamA.detail, {});
  assert.strictEqual(card.outcome, 'played');
});
