import { useEffect, useRef, useState } from 'react';
import { explainOutcome } from '../lib/outcomes';
import { Link } from 'react-router-dom';
import { useLiveResults } from '../hooks/useLiveResults';
import './ResultPopup.css';

const SEEN_KEY = 'energy-cup-last-result';

/** How long the popup stays on screen before retiring itself. */
const VISIBLE_MS = 10000;

/**
 * On a first page load, only a result this fresh is worth announcing.
 *
 * Without this, anyone arriving days later would be greeted by a popup about
 * a match that finished last Tuesday, which reads as a bug. With it, a
 * visitor who opens the site minutes after a final still gets the news, and
 * everyone else just sees the scoreboard.
 */
const FRESH_MS = 10 * 60 * 1000;

function readSeen() {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    // Private browsing can refuse storage. The popup still works for this
    // page view; it just cannot remember across reloads.
    return null;
  }
}

function writeSeen(id) {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    /* see readSeen */
  }
}

function ResultPopup() {
  const { data } = useLiveResults();
  const [shown, setShown] = useState(null);
  const hideTimer = useRef(null);

  const result = data?.latestResult || null;

  useEffect(() => {
    if (!result?.id) return;

    const seen = readSeen();
    if (seen === result.id) return;

    // Whether or not it gets announced, it counts as seen from here on, so a
    // reload does not replay it.
    writeSeen(result.id);

    const finishedAt = result.finishedAt ? Date.parse(result.finishedAt) : 0;
    const isFresh = Date.now() - finishedAt < FRESH_MS;

    // `seen === null` is a first-ever visit: announce only genuine news.
    // Once a visitor has a stored id, any newer result arrived while they
    // were on the site, which is exactly what they asked to be told about.
    if (seen === null && !isFresh) return;

    setShown(result);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShown(null), VISIBLE_MS);
  }, [result]);

  useEffect(() => () => clearTimeout(hideTimer.current), []);

  if (!shown) return null;

  const { teamA, teamB, winner, sportName, roundLabel, note, outcome } = shown;
  const headline = winner ? `${winner} win` : 'Full time';

  // A winner announced over a level scoreline -- 30-30, or a 1-1 final -- reads
  // as a mistake unless it says why. The secretary's own note wins where there
  // is one; this is the fallback so the popup is never unexplainable.
  const explanation = explainOutcome({ note, outcome });

  return (
    // role="status" rather than "alert": this is news, not a problem, so a
    // screen reader announces it at the next pause instead of interrupting.
    <div className="result-pop" role="status" aria-live="polite">
      <div className="result-pop__bar" />
      <div className="result-pop__body">
        <p className="result-pop__kicker">
          <span className="result-pop__dot" aria-hidden="true" />
          {sportName} · {roundLabel}
        </p>

        <p className="result-pop__headline">{headline}</p>

        <div className="result-pop__score">
          <span className={winner === teamA.name ? 'is-winner' : undefined}>{teamA.name}</span>
          <strong>
            {teamA.score ?? '–'}–{teamB.score ?? '–'}
          </strong>
          <span className={winner === teamB.name ? 'is-winner' : undefined}>{teamB.name}</span>
        </div>

        {explanation && <p className="result-pop__note">{explanation}</p>}

        <Link className="result-pop__link" to="/live" onClick={() => setShown(null)}>
          All results →
        </Link>
      </div>

      <button
        type="button"
        className="result-pop__close"
        onClick={() => setShown(null)}
        aria-label="Dismiss this result"
      >
        ×
      </button>
    </div>
  );
}

export default ResultPopup;
