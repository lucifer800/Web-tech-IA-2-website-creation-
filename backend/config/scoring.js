// Per-sport scoring fields, one entry per sport the committee runs.
//
// These are DATA, not logic: what a secretary is asked to type for each
// sport, with the bounds a plausible entry falls inside. The canonical
// score is never typed directly where it can be derived from these -- see
// services/scoring.js -- because a typed total that disagrees with the
// detail behind it is a scoreboard nobody can audit.
//
// Generated from the per-sport scoring designs, then reviewed by hand.

const SCORING = {
  "frisbee": {
    headline: 'Goals',
    drawPossible: true,
    fields: [
      { key: 'goals', label: 'Goals', type: 'int', required: true, min: 0, max: 40, help: 'Goals this team scored. Goes straight to the scoreboard. Cannot exceed the point cap.' },
      { key: 'halfTimeGoals', label: 'At half', type: 'int', min: 0, max: 25, help: 'Score when half was called (cap/2). Blank if half was never reached. Cannot be more than Goals.' },
      { key: 'spiritScore', label: 'Spirit received', type: 'int', min: 0, max: 20, help: 'What the OPPONENT gave THIS team: five categories, 0-4 each, off the paper sheet. Enter after the game.' },
    ],
    matchFields: [
      { key: 'pointCap', label: 'Game to', type: 'int', help: 'Goals the game is played to. Fest default 13 in league, 15 from the quarter-finals. Neither side\'s goals may exceed it.' },
      { key: 'hardCapMinutes', label: 'Hard cap (min)', type: 'int', help: 'Minutes after which the game is stopped if the cap is not reached: 45 league, 60 knockout. Must be filled before a result below the point cap can be marked final.' },
      { key: 'resultStatus', label: 'How it finished', type: 'string', help: 'One of: normal, walkover, noShow, retired, abandonedScoreStands, abandonedNoResult. Defaults to normal; the other five disable the goal fields and drive the synthetic score.' },
      { key: 'universalPoint', label: 'Decided on universal point', type: 'bool', help: 'Tick when a level score at the hard cap was broken by one deciding point. Display only - that goal is already in the tally. Writes \'Won on the universal point\' into the existing match note.' },
      { key: 'stoppedNote', label: 'Why it stopped', type: 'string', help: 'Rain, light, injury, ground clash, team short. Required when status is retired or either abandoned value. Max 160 chars, copied into match.note.' },
    ],
  },
  "football": {
    headline: 'Goals',
    drawPossible: true,
    fields: [
      { key: 'goals', label: 'Goals', type: 'int', required: true, min: 0, max: 30, help: 'Goals at the final whistle. Do NOT add penalty shootout kicks here.' },
      { key: 'goalsNormalTime', label: 'Goals at full time', type: 'int', min: 0, max: 30, help: 'Only if extra time was played or the match was stopped early. Otherwise leave blank.' },
      { key: 'shootoutGoals', label: 'Penalties scored', type: 'int', min: 0, max: 20, help: 'Shootout kicks converted. Knockout only, and only when the scores are level.' },
      { key: 'scorerMinutes', label: 'Goal minutes', type: 'intList', min: 1, max: 130, help: 'Optional, for the live feed: minutes the goals went in, e.g. 12, 38, 55.' },
    ],
    matchFields: [
      { key: 'halfLengthMinutes', label: 'Half length (minutes)', type: 'int', help: 'Usually 30 at the fest, 45 for the final. Documents the format; does not affect the score.' },
      { key: 'decidedBy', label: 'Decided by', type: 'string', help: 'normalTime, extraTime, shootout, walkover, forfeit, awarded or abandoned. Drives the whole derivation - pick this first.' },
      { key: 'stoppedAtMinute', label: 'Stopped at minute', type: 'int', help: 'Only for rain, light or an abandonment: the minute play stopped. 1-130.' },
    ],
  },
  "kabaddi": {
    headline: 'Points',
    drawPossible: true,
    fields: [
      { key: 'raidPoints', label: 'Raid points', type: 'int', required: true, min: 0, max: 60, help: 'Touch + bonus points this side scored while raiding. Do NOT add the all-out bonus here.' },
      { key: 'tacklePoints', label: 'Tackle points', type: 'int', required: true, min: 0, max: 40, help: 'Points, not tackles: a super tackle is 2. A failed do-or-die raid counts here even though nobody touched the raider.' },
      { key: 'allOutsInflicted', label: 'All-outs inflicted', type: 'int', required: true, min: 0, max: 6, help: 'Times THIS side put all 7 opponents out. System adds 2 points each. Usually 0, 1 or 2.' },
      { key: 'extraPoints', label: 'Extra / technical points', type: 'int', min: 0, max: 15, help: 'Only what the referee awarded: out of bounds with no contact, late entry, 10-second or substitution infringement. Usually 0.' },
      { key: 'halfTimePoints', label: 'Score at half-time', type: 'int', min: 0, max: 100, help: 'Optional cross-check. Points are never deducted, so this can never exceed the full-time total.' },
    ],
    matchFields: [
      { key: 'halfMinutes', label: 'Minutes per half', type: 'int', help: '15 for men, 10 for women at this fest. Two halves, 5-minute interval. Pre-filled from the sport profile; change only if the referee shortened it.' },
      { key: 'outcome', label: 'How the match ended', type: 'string', help: 'normal | walkover | conceded | shortened | abandoned. Anything but \'normal\' makes the note mandatory.' },
      { key: 'tieBreakMethod', label: 'Tie decided by', type: 'string', help: 'none | golden-raid | second-golden-raid | toss. Required once both totals come out level, because a knockout tie cannot stand.' },
      { key: 'decidedSide', label: 'Match awarded to', type: 'string', help: '\'\' | A | B. Set only for a tie-break, a walkover or a concession. This, not the score, is what the bracket reads in those cases.' },
      { key: 'stoppageMinute', label: 'Minute play stopped', type: 'int', help: 'For \'shortened\' or \'abandoned\' only. Decides whether a half was complete and so whether the result stands.' },
    ],
  },
  "cricket": {
    headline: 'Runs',
    drawPossible: true,
    fields: [
      { key: 'runs', label: 'Runs', type: 'int', required: true, min: 0, max: 250, help: 'Total for the innings, extras included. Do not add extras again separately.' },
      { key: 'wickets', label: 'Wickets lost', type: 'int', required: true, min: 0, max: 10, help: '10 means all out. Never 11 — a retired-hurt batter is not a wicket.' },
      { key: 'oversCompleted', label: 'Overs', type: 'int', required: true, min: 0, max: 20, help: 'Whole overs faced. 14 if the full quota was bowled; lower if all out or the chase ended early.' },
      { key: 'ballsInOver', label: 'Balls', type: 'int', required: true, min: 0, max: 5, help: 'Legal balls past the last full over. Never 6 — six balls is another over.' },
      { key: 'tieBreakRuns', label: 'Super over / bowl-out', type: 'int', min: 0, max: 60, help: 'Only if the scores finished level. Super-over runs, or bowl-out hits out of 5. Leave blank otherwise.' },
    ],
    matchFields: [
      { key: 'oversPerSide', label: 'Overs a side', type: 'int', help: '14 at this fest. Lower it only when the umpires cut the game for rain or light, then re-check both sides\' overs.' },
      { key: 'battedFirst', label: 'Batted first', type: 'string', help: 'A or B. Needed to word the margin — runs if the side batting first won, wickets if the chase won.' },
      { key: 'resultMethod', label: 'How it finished', type: 'string', help: 'normal, reducedOvers, superOver, bowlOut, boundaryCount, walkover, conceded, toss or noResult. Anything but normal must carry a note.' },
      { key: 'revisedTarget', label: 'Revised target', type: 'int', help: 'Only for a rain-shortened chase: the target the umpires gave. Leave blank for a full game.' },
    ],
  },
  "tug-of-war": {
    headline: 'Pulls won',
    drawPossible: false,
    fields: [
      { key: 'pullsWon', label: 'Pulls won', type: 'int', required: true, min: 0, max: 3, help: 'Pulls this team won. Best of 3 finishes 2-0 or 2-1 - the winner is never above 2. Not points, not seconds.' },
      { key: 'pullersFielded', label: 'Pullers on the rope', type: 'int', min: 0, max: 10, help: '8 is standard. Fewer only if the other captain agreed to pull short. Enter 0 if the team never reported.' },
      { key: 'cautionsConceded', label: 'Cautions against', type: 'int', min: 0, max: 9, help: 'Sitting, locking the rope, hand below the knee. Three in one pull forfeits that pull - log that pull to the other side too.' },
      { key: 'combinedWeightKg', label: 'Weigh-in total (kg)', type: 'int', min: 150, max: 720, help: 'Combined squad weight from the weigh-in slip, whole kg. Not one puller\'s weight, not pounds. Blank for an open-category pull.' },
      { key: 'pullDurations', label: 'Winning pull times (sec)', type: 'intList', min: 1, max: 600, help: 'Whole seconds for each pull THIS team won, in order. 1:12 is 72. Optional - skip it while the match is still running.' },
    ],
    matchFields: [
      { key: 'bestOf', label: 'Best of', type: 'int', help: '3 for a normal knockout tie, 1 when the committee cuts early rounds to a single pull to save light, 5 only for the final. Sets the cap on pulls won.' },
      { key: 'pullOrder', label: 'Pull log', type: 'intList', help: 'Who won each pull, in order: 1 = teamA, 2 = teamB. Filled by tapping the winning team after each pull - this is what both scores are built from.' },
      { key: 'decision', label: 'How it ended', type: 'string', help: 'normal | walkover | no-show | retirement | caution-forfeit | conditions | disqualification | abandoned. Anything but \'normal\' needs a note.' },
      { key: 'weightCategory', label: 'Weight class', type: 'string', help: 'As printed in the fixture, e.g. \'Men 560 kg\', \'Women 480 kg\', \'Open\'. Decides whether the weigh-in totals are checked.' },
      { key: 'timeCapSeconds', label: 'Pull time cap (sec)', type: 'int', help: 'Usually 180. A pull still live at the cap is a null pull: re-pull once, then decide on marker advantage.' },
      { key: 'tossWonBy', label: 'Toss / end choice', type: 'string', help: 'Team that won the toss and chose the end. Ends swap every pull; record it because slope, sun and grip are the usual post-match complaint.' },
    ],
  },
  "athletics": {
    headline: 'Placing points',
    drawPossible: true,
    fields: [
      { key: 'athleteName', label: 'Athlete', type: 'string', required: true, min: 2, max: 60, help: 'Name as printed on the start list. For a relay, enter the squad, e.g. PDEU A.' },
      { key: 'bib', label: 'Bib no.', type: 'int', required: true, min: 1, max: 9999, help: 'Chest number. Check it against the start list before you save - the bib is how a disputed result is resolved.' },
      { key: 'lane', label: 'Lane', type: 'int', min: 1, max: 10, help: 'Track events only. Leave blank for jumps and throws.' },
      { key: 'status', label: 'Result', type: 'string', required: true, min: 2, max: 3, help: 'ok, dns, dnf, dq or nm. Anything other than ok scores zero, whatever the time says.' },
      { key: 'timeMinutes', label: 'Minutes', type: 'int', min: 0, max: 59, help: 'Whole minutes, for 800 m and longer only. Leave blank for sprints and hurdles.' },
      { key: 'timeSeconds', label: 'Seconds', type: 'decimal', min: 0, max: 59.99, help: 'Seconds to two decimals, e.g. 11.24. Never enter a whole 800 m time here - the minutes go in the field above.' },
      { key: 'markCentimetres', label: 'Mark (cm)', type: 'int', min: 50, max: 10000, help: 'Jumps and throws only, in whole centimetres. 7.21 m is 721. Do not type 7.21.' },
      { key: 'attemptsCm', label: 'Attempts (cm)', type: 'intList', min: 0, max: 10000, help: 'Optional, field events. Each legal attempt in cm, in the order taken; 0 for a foul. Only used for a countback tie.' },
      { key: 'placing', label: 'Place', type: 'int', min: 1, max: 64, help: 'Finishing position in THIS race or competition. This is the only field the scoreboard reads - get it right even if the time is provisional.' },
    ],
    matchFields: [
      { key: 'event', label: 'Event', type: 'string', help: 'As on the programme: 100m, 400m, 4x100m Relay, Long Jump, Shot Put. One Match is one event in one category.' },
      { key: 'discipline', label: 'Type', type: 'string', help: 'track, jump or throw. Decides whether the phone shows the time fields or the mark field - never both.' },
      { key: 'phase', label: 'Phase', type: 'string', help: 'heat, semi or final. heat and semi save as round \'league\'; final saves as round \'final\'.' },
      { key: 'heatNumber', label: 'Heat no.', type: 'int', help: 'Which heat this is. Leave blank for a final. Two heats of the same event are two separate Match documents.' },
      { key: 'timingMethod', label: 'Timing', type: 'string', help: 'hand or electronic. Hand timing is to the tenth here, which is why dead heats happen - the display should not imply hundredths it does not have.' },
      { key: 'windMs', label: 'Wind (m/s)', type: 'decimal', help: 'Sprints, hurdles and long/triple jump. Negative for a headwind. Leave blank if no gauge - blank means not measured, 0.0 means measured as still.' },
      { key: 'starters', label: 'Starters', type: 'int', help: 'How many actually started, across all universities. Tells the reader that a 5 - 3 came out of an eight-lane final, not a two-horse race.' },
      { key: 'deadHeat', label: 'Dead heat', type: 'string', help: 'yes or no. Must be yes before the system will accept the same placing on both sides.' },
      { key: 'decidedOn', label: 'Decided on', type: 'string', help: 'race, heatTimes, countback, walkover or toss. Anything other than race means the final was not run clean, and the note must say so.' },
    ],
  },
  "volleyball": {
    headline: 'Sets won',
    drawPossible: false,
    fields: [
      { key: 'setPoints', label: 'Points in each set', type: 'intList', required: true, min: 0, max: 40, help: 'One box per set, in the order played. Do not pre-fill sets not yet started.' },
      { key: 'setsWon', label: 'Sets won', type: 'int', min: 0, max: 3, help: 'Filled in from the set points. Read it back before you submit.' },
      { key: 'sideResult', label: 'This team', type: 'string', min: 0, max: 12, help: 'Leave blank normally. Pick no-show, retired or disqualified only if this team did not finish.' },
    ],
    matchFields: [
      { key: 'setsBestOf', label: 'Best of', type: 'int', help: '3 for early rounds, 5 only if the committee schedules it. Decides how many set boxes appear.' },
      { key: 'setTarget', label: 'Set to', type: 'int', help: '25 standard. Use 21 or 15 for shortened fest games. Win by 2.' },
      { key: 'decidingSetTarget', label: 'Last set to', type: 'int', help: '15 standard. Applies only to the final set of the format.' },
      { key: 'pointCap', label: 'Point cap', type: 'int', help: '0 = no cap, play on until 2 clear. Set 27 (or 17) only if the referee announced a cap.' },
      { key: 'resultType', label: 'How it ended', type: 'string', help: 'normal, walkover, retired, abandoned, awarded. Anything but normal needs a note.' },
    ],
  },
  "basketball": {
    headline: 'Points',
    drawPossible: true,
    fields: [
      { key: 'quarterPoints', label: 'Points by quarter', type: 'intList', required: true, min: 0, max: 60, help: 'That quarter\'s own points, not the running scoreboard total. Q1 first. Four numbers at full time.' },
      { key: 'otPoints', label: 'Overtime points', type: 'intList', min: 0, max: 30, help: 'One number per 3-minute overtime. Leave empty unless the scores were level at full time.' },
      { key: 'points', label: 'Final total', type: 'int', required: true, min: 0, max: 200, help: 'Added up for you from the quarters. Check it against the scoresheet before you save.' },
      { key: 'shootoutMakes', label: 'Free throws made', type: 'int', min: 0, max: 10, help: 'Only for a knockout tie settled by free throws instead of overtime. Does not change the score.' },
    ],
    matchFields: [
      { key: 'resultType', label: 'How the match ended', type: 'string', help: 'normal, overtime, free_throws, forfeit, default_short_squad, curtailed or abandoned. Defaults to normal; the secretary only touches it when something went wrong.' },
      { key: 'winnerSide', label: 'Winner', type: 'string', help: 'A or B. Only asked for when the points cannot say it: a walkover, a default, or a knockout tie settled on free throws.' },
      { key: 'periodMinutes', label: 'Minutes per quarter', type: 'int', help: '8 at this fest, not the FIBA 10. Set once per sport by the committee; the secretary never retypes it.' },
      { key: 'periodsPlanned', label: 'Quarters scheduled', type: 'int', help: '4. Used to decide when a match may be closed as finished.' },
      { key: 'periodsPlayed', label: 'Quarters completed', type: 'int', help: 'Only differs from 4 when lights, rain or an abandonment cut the game short.' },
    ],
  },
  "lawn-tennis": {
    headline: 'Sets won',
    drawPossible: false,
    fields: [
      { key: 'gamesPerSet', label: 'Games won in each set', type: 'intList', min: 0, max: 9, help: 'One box per set played, in order: 6, 4, 7. Games only, never points. Leave empty for a walkover or no-show.' },
      { key: 'matchTieBreakPoints', label: 'Match tie-break points', type: 'int', min: 0, max: 30, help: 'Only when the decider was a 10-point match tie-break. Points won (e.g. 10 or 8), not a set score.' },
    ],
    matchFields: [
      { key: 'eventType', label: 'Event', type: 'string', help: 'singles, doubles or mixed-doubles. Set when the fixture is created; the secretary should not need to touch it.' },
      { key: 'setsToWin', label: 'Sets needed to win', type: 'int', help: '2 for best-of-three, 1 for a single set or pro-set tie. Preset per round by the committee.' },
      { key: 'gamesToWinSet', label: 'Games in a set', type: 'int', help: '6 normally; 4 for short sets, 8 or 9 for a pro-set. Drives the games validation bounds.' },
      { key: 'deciderIsMatchTieBreak', label: 'Final set is a 10-point tie-break', type: 'string', help: 'yes or no. If yes, the decider goes in Match tie-break points, not in the games boxes.' },
      { key: 'decidedBy', label: 'How it ended', type: 'string', help: 'played (default), retired, walkover, noShow, decidingGame, conditionsToss or abandoned. Only change it when the tie did not finish normally.' },
      { key: 'winnerSide', label: 'Winner', type: 'string', help: 'A or B. Required for walkover, noShow, retired, decidingGame and conditionsToss. Leave blank for played and abandoned.' },
    ],
  },
  "badminton": {
    headline: 'Rubbers won',
    drawPossible: false,
    fields: [
      { key: 'rubbersWon', label: 'Rubbers won', type: 'int', required: true, min: 0, max: 5, help: 'Rubbers (individual matches) this team won — NOT points. A 2-0 tie is 2, never 42.' },
      { key: 'rubbersAwarded', label: 'Of those, won without play', type: 'int', min: 0, max: 5, help: 'Rubbers given because the other side was absent, withdrew or retired. Blank if every rubber was played out.' },
      { key: 'gamesWon', label: 'Games won (tie-break)', type: 'int', min: 0, max: 15, help: 'Total games across all rubbers. Needed only if the tie ends level on rubbers. Leave blank otherwise.' },
      { key: 'pointsFor', label: 'Total points (tie-break)', type: 'int', min: 0, max: 500, help: 'Only if rubbers AND games are level. Read it off the scoresheet; do not add it up in your head.' },
      { key: 'gameScores', label: 'Game scores, in rubber order', type: 'intList', min: 0, max: 30, help: 'This team\'s points in each game played, e.g. 21, 21, 19, 21, 17. Can be filled in later — the result is already correct without it.' },
    ],
    matchFields: [
      { key: 'rubbersInTie', label: 'Rubbers in this tie', type: 'int', help: '3 or 5. Set at the toss, before play — it bounds every other field, so get it right first.' },
      { key: 'gameFormat', label: 'Game format', type: 'string', help: 'bo3-21 (best of 3 to 21, cap 30), single-21 (one game to 21, common in early rounds to clear the schedule), bo3-15 (shortened, cap 21). Decides which game scores are legal.' },
      { key: 'rubberOrder', label: 'Rubber order', type: 'string', help: 'Order played, e.g. \'MS1, MD1, MS2, MD2, MS3\'. Lets the popup label each game score.' },
      { key: 'decidedBy', label: 'How the tie was decided', type: 'string', help: 'played | walkover | no-show | retirement | countback | toss | abandoned. Anything but \'played\' writes a note line on the public result.' },
      { key: 'deadRubbers', label: 'Rubbers not played', type: 'int', help: 'Rubbers skipped because the tie was already won (3-0 in a best of 5). Explains why the numbers do not add up to the tie size.' },
    ],
  },
  "pickleball": {
    headline: 'Games won',
    drawPossible: true,
    fields: [
      { key: 'gamePoints', label: 'Points in each game', type: 'intList', required: true, min: 0, max: 30, help: 'This pair\'s own points, game by game, in order: 11, 9, 11. One box per game actually played — leave the third box empty after a 2-0 win.' },
      { key: 'gamesWon', label: 'Games won', type: 'int', min: 0, max: 3, help: 'Filled in for you from the game scores, not typed. This is the number the league table uses — check it reads right before you save.' },
    ],
    matchFields: [
      { key: 'bestOf', label: 'Games in this match', type: 'int', help: '1 for the round-robin league (single game to 15), 3 for knockouts. Set when the fixture is created; the form then shows exactly this many score boxes per side.' },
      { key: 'gamesTo', label: 'Each game played to', type: 'int', help: '15 for the league single game, 11 for best-of-3 knockout games. Win by 2.' },
      { key: 'pointCap', label: 'Hard cap', type: 'int', help: 'The score at which win-by-2 stops and the next point takes the game: 21 for a game to 15, 15 for a game to 11. No entry above this is accepted.' },
      { key: 'resultType', label: 'How the match ended', type: 'string', help: 'normal, walkover, retired, timeCapped, abandoned or tossDecided. Anything but normal relaxes the score checks and makes the match note compulsory — the public card prints that note beside the scoreline.' },
    ],
  },
  "table-tennis": {
    headline: 'Rubbers won',
    drawPossible: false,
    fields: [
      { key: 'gamesPerRubber', label: 'Games won, rubber by rubber', type: 'intList', min: 0, max: 3, help: 'One number per rubber as it finishes: games this side won in R1, R2, R3... e.g. 2,1,2,0,2. Max 5 entries. Fills the two fields below for you.' },
      { key: 'rubbersWon', label: 'Rubbers won', type: 'int', required: true, min: 0, max: 5, help: 'THIS is the score on the site. Rubbers, not games, not points. First to 3 in a best-of-5 tie.' },
      { key: 'gamesWon', label: 'Games won (all rubbers)', type: 'int', required: true, min: 0, max: 15, help: 'Total games across the whole tie. Used only to split teams level on rubbers. 0 for a walkover.' },
      { key: 'rubbersConceded', label: 'Rubbers conceded unplayed', type: 'int', min: 0, max: 5, help: 'Only if a rubber was given away without play — no player, or injury before it started. Leave blank otherwise.' },
      { key: 'pointsWon', label: 'Total points', type: 'int', min: 0, max: 400, help: 'Leave blank. Only needed if a group ends level on both rubbers and games.' },
    ],
    matchFields: [
      { key: 'rubbersBestOf', label: 'Rubbers in this tie', type: 'int', help: '5 (S1, S2, Doubles, S3, S4) for QF onward; 3 (S1, Doubles, S2) for early rounds when tables are tight. Caps rubbersWon.' },
      { key: 'gamesBestOf', label: 'Games per rubber', type: 'int', help: '3 at this fest (first to 2 games). 5 only if the committee sets it for the final.' },
      { key: 'pointsPerGame', label: 'Points per game', type: 'int', help: '11, win by 2. Set 21 only if an old-format rubber was agreed before play.' },
      { key: 'deadRubbersPlayed', label: 'Dead rubbers played?', type: 'string', help: 'yes / no. Default no — the tie stops the moment one side reaches 3, so 3-0 and 3-1 ties have fewer entries in the list.' },
      { key: 'resultType', label: 'How the tie ended', type: 'string', help: 'One of: played, walkover, short-squad, retirement, deciding-game, curtailed, abandoned, awarded. Anything other than \'played\' must carry a note.' },
      { key: 'rubberOrder', label: 'Rubber order', type: 'string', help: 'Default \'S1, S2, D, S3, S4\'. Change only if the captains agreed a different order at the toss, so the list reads right later.' },
    ],
  },
  "chess": {
    headline: 'Board half-points',
    drawPossible: true,
    fields: [
      { key: 'boardResults', label: 'Result on each board (board 1 first)', type: 'intList', required: true, min: -1, max: 2, help: 'Tap W / D / L for each board - never type a number. Stored as 2 = win, 1 = draw, 0 = loss, -1 = game still running.' },
      { key: 'defaults', label: 'Boards lost by default', type: 'int', min: 0, max: 8, help: 'How many of this side\'s losses were walkovers - player absent or past the 30-minute default time. Leave 0 if everyone played.' },
      { key: 'womenBoards', label: 'Boards filled by women players', type: 'int', min: 0, max: 8, help: 'Mixed-team rule needs at least 1. Entering 0 does not change the score, it flags the match for the arbiter.' },
      { key: 'tiebreakPoint', label: 'Won the deciding blitz game', type: 'int', min: 0, max: 1, help: 'Playoff fixtures only (final, bronze, semi). 1 for the side that won the decider. Leave blank in Swiss rounds - a 2-2 there is a draw.' },
    ],
    matchFields: [
      { key: 'boards', label: 'Number of boards', type: 'int', help: 'Boards played in this tie, normally 4 from the squad of 6. Fixes the length of both sides\' result lists and the 2 x boards total check.' },
      { key: 'swissRound', label: 'Swiss round number', type: 'int', help: '1 to 7. Chess runs a Swiss, so every fixture sits in round \'league\' and this is the only way to tell round 3 from round 6 on the fixture list.' },
      { key: 'timeControl', label: 'Time control', type: 'string', help: 'As played, e.g. "15+5 rapid" or "10+0". Recorded because a fest shortens it between rounds to stay on schedule.' },
      { key: 'decider', label: 'How a level tie was settled', type: 'string', help: 'Playoffs only: "none", "blitz decider", "armageddon" or "board 1 count-back". Blank in Swiss rounds, where a draw stands.' },
    ],
  },
  "rifle-shooting": {
    headline: 'Ring aggregate',
    drawPossible: true,
    fields: [
      { key: 'outcome', label: 'How it finished', type: 'string', required: true, min: 4, max: 16, help: 'Tap one: shot / noshow / retired / curtailed. Only \'shot\' needs the series below.' },
      { key: 'seriesScores', label: 'Series (team total each)', type: 'intList', min: 0, max: 300, help: 'One box per series. Add the 3 counting shooters for THAT series: 95+94+95 = 284. Not one shooter\'s card.' },
      { key: 'innerTens', label: 'Inner tens (x)', type: 'int', min: 0, max: 120, help: 'Total inner tens across the counting cards. Decides ties - enter it even when the match looks won.' },
      { key: 'shootersCounted', label: 'Shooters counted', type: 'int', required: true, min: 1, max: 4, help: 'Normally 3 of the squad of 4. Lower it only if a shooter retired and no reserve fired.' },
      { key: 'shootOffShots', label: 'Shoot-off (tenths)', type: 'intList', min: 0, max: 109, help: 'Only on a knockout tie. Type 104 for 10.4 - no decimal point anywhere in this form.' },
    ],
    matchFields: [
      { key: 'eventName', label: 'Event', type: 'string', help: 'e.g. "10m Air Rifle - Men". Peep or open sight goes here; it changes nothing in the maths.' },
      { key: 'stage', label: 'Stage', type: 'string', help: 'qualification or final. The final is its own Match document with round=\'final\' - never overwrite the qualification fixture.' },
      { key: 'shotsPerSeries', label: 'Shots per series', type: 'int', help: '10 at this fest. Sets the per-series ceiling: shotsPerSeries x 10 x shootersCounted.' },
      { key: 'seriesPlanned', label: 'Series', type: 'int', help: '4 for qualification (40 shots), 2 for a shortened final. Must equal the boxes filled on BOTH sides.' },
      { key: 'scoringMode', label: 'Scoring', type: 'string', help: '\'integer\' on paper targets - the fest default and the only mode the aggregate accepts. Decimals exist only in a shoot-off, as tenths.' },
    ],
  },
};

module.exports = { SCORING };
