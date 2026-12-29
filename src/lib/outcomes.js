// Why a result is not simply the higher of two numbers.
//
// A win announced over a level scoreline -- kabaddi 30-30, a 1-1 final --
// reads as a mistake unless it says why, and the two cases a reader cannot
// tell apart (a tie-break and a genuine draw) look identical on the
// scoreboard. The secretary's own note always wins where there is one; this
// is the fallback so such a result is never left unexplained.
const WHY = {
  tieBreak: 'Level at full time, won on a tie-break',
  walkover: 'Won by walkover',
  conceded: 'Conceded by the opposition',
  awarded: 'Awarded by the committee',
  noResult: 'Abandoned — no result',
};

/** The line to print under a scoreline, or '' when it speaks for itself. */
export function explainOutcome(match) {
  if (!match) return '';
  return match.note || WHY[match.outcome] || '';
}

export default WHY;
