import { useEffect, useState } from 'react';
import { explainOutcome } from '../lib/outcomes';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { useLiveResults, POLL_MS } from '../hooks/useLiveResults';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { sports } from '../data/sports';
import { API_URL } from '../lib/api';
import './LiveResults.css';

const IST = { timeZone: 'Asia/Kolkata' };

const clock = iso =>
  iso
    ? new Date(iso).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit' })
    : '';

const day = iso =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { ...IST, day: '2-digit', month: 'short' }) : '';

/** Shown wherever a list is empty, so a section never looks broken. */
function Empty({ children }) {
  return <p className="live__empty">{children}</p>;
}

function Score({ match, showScore = true }) {
  const { teamA, teamB, winner } = match;
  return (
    <div className="live__score">
      <span className={winner === teamA.name ? 'is-winner' : undefined}>{teamA.name}</span>
      {showScore ? (
        <strong>
          {teamA.score ?? '–'}–{teamB.score ?? '–'}
        </strong>
      ) : (
        <strong className="live__vs">v</strong>
      )}
      <span className={winner === teamB.name ? 'is-winner' : undefined}>{teamB.name}</span>
    </div>
  );
}

function MatchCard({ match, kind }) {
  return (
    <article className={`live__card live__card--${kind}`}>
      <p className="live__card-top">
        <span>
          {match.sportName} · {match.roundLabel}
        </span>
        {kind === 'live' && (
          <span className="live__badge">
            <span className="live__dot" aria-hidden="true" />
            Live
          </span>
        )}
        {kind === 'upcoming' && (
          <span className="live__time">
            {day(match.startsAt)} · {clock(match.startsAt)}
          </span>
        )}
        {kind === 'recent' && <span className="live__time">{clock(match.finishedAt)}</span>}
      </p>

      <Score match={match} showScore={kind !== 'upcoming'} />

      {(match.venue || explainOutcome(match)) && (
        <p className="live__card-note">{explainOutcome(match) || match.venue}</p>
      )}
    </article>
  );
}

/**
 * The knockout tree for one event, fetched on demand.
 *
 * Kept out of the polled feed because it is large and per-sport: pulling
 * every sport's bracket every 25 seconds would cost far more than it is
 * worth, and a bracket changes only when a match finishes.
 */
function Brackets() {
  const [sport, setSport] = useState('cricket');
  const [category, setCategory] = useState('men');
  const [rounds, setRounds] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    setRounds(null);

    fetch(`${API_URL}/api/results/brackets?sport=${sport}&category=${category}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Could not load the bracket'))))
      .then(d => !cancelled && setRounds(d.rounds))
      .catch(e => !cancelled && setError(e.message));

    // A quick run through the sport list must not let an earlier, slower
    // response overwrite the one the reader is actually waiting for.
    return () => {
      cancelled = true;
    };
  }, [sport, category]);

  return (
    <section className="live__section">
      <h2 className="live__h2">Tournament brackets</h2>

      <div className="live__filters">
        <label>
          <span className="live__label">Sport</span>
          <select value={sport} onChange={e => setSport(e.target.value)}>
            {sports.map(s => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="live__label">Category</span>
          <select value={category} onChange={e => setCategory(e.target.value)}>
            <option value="men">Men</option>
            <option value="women">Women</option>
            <option value="mixed">Mixed</option>
          </select>
        </label>
      </div>

      {error && <Empty>{error}</Empty>}
      {!error && !rounds && <Empty>Loading the bracket…</Empty>}
      {!error && rounds?.length === 0 && (
        <Empty>No matches have been scheduled for this event yet.</Empty>
      )}

      {rounds?.length > 0 && (
        <div className="live__bracket">
          {rounds.map(round => (
            <div className="live__round" key={round.round}>
              <h3 className="live__round-title">{round.label}</h3>
              {round.matches.map(m => (
                <div className="live__tie" key={m.id}>
                  <Score match={m} showScore={m.status !== 'scheduled'} />
                  <p className="live__tie-meta">
                    {m.status === 'scheduled'
                      ? `${day(m.startsAt)} · ${clock(m.startsAt)}`
                      : m.status === 'live'
                        ? 'In play'
                        : 'Full time'}
                  </p>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function LiveResults() {
  useDocumentMeta('/live');
  const { data, error, loading } = useLiveResults();

  const live = data?.live || [];
  const upcoming = data?.upcoming || [];
  const recent = data?.recent || [];
  const standings = data?.standings || [];
  const highlights = data?.highlights || [];

  return (
    <div className="live">
      <Navbar />

      <header className="live__hero">
        <p className="live__kicker">Energy Cup '27 · 9–13 Feb</p>
        <h1 className="live__title">
          Live <span>scores</span>
        </h1>
        <p className="live__sub">
          {loading
            ? 'Loading the scoreboard…'
            : error
              ? 'Showing the last scores we could load.'
              : `Updated ${clock(data?.updatedAt)} · refreshes every ${Math.round(POLL_MS / 1000)}s`}
        </p>
      </header>

      <main className="live__main">
        <section className="live__section">
          <h2 className="live__h2">
            Live now
            {live.length > 0 && <span className="live__count">{live.length}</span>}
          </h2>
          {live.length === 0 ? (
            <Empty>No match is in play right now. Fixtures are below.</Empty>
          ) : (
            <div className="live__grid">
              {live.map(m => (
                <MatchCard key={m.id} match={m} kind="live" />
              ))}
            </div>
          )}
        </section>

        <section className="live__section">
          <h2 className="live__h2">Upcoming fixtures</h2>
          {upcoming.length === 0 ? (
            <Empty>No fixtures scheduled yet.</Empty>
          ) : (
            <div className="live__grid">
              {upcoming.map(m => (
                <MatchCard key={m.id} match={m} kind="upcoming" />
              ))}
            </div>
          )}
        </section>

        <section className="live__section">
          <h2 className="live__h2">Latest results</h2>
          {recent.length === 0 ? (
            <Empty>No results in yet.</Empty>
          ) : (
            <div className="live__grid">
              {recent.map(m => (
                <MatchCard key={m.id} match={m} kind="recent" />
              ))}
            </div>
          )}
        </section>

        <section className="live__section">
          <h2 className="live__h2">Medal tally</h2>
          {standings.length === 0 ? (
            <Empty>No medals awarded yet.</Empty>
          ) : (
            <div className="live__table-wrap">
              <table className="live__table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">University</th>
                    <th scope="col" className="num">
                      <abbr title="Gold">G</abbr>
                    </th>
                    <th scope="col" className="num">
                      <abbr title="Silver">S</abbr>
                    </th>
                    <th scope="col" className="num">
                      <abbr title="Bronze">B</abbr>
                    </th>
                    <th scope="col" className="num">
                      Pts
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map(row => (
                    <tr key={row.name}>
                      <td className="live__rank">{row.rank}</td>
                      <th scope="row">{row.name}</th>
                      <td className="num">{row.gold}</td>
                      <td className="num">{row.silver}</td>
                      <td className="num">{row.bronze}</td>
                      <td className="num live__pts">{row.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="live__section">
          <h2 className="live__h2">Today's highlights</h2>
          {highlights.length === 0 ? (
            <Empty>Highlights appear here once results start coming in.</Empty>
          ) : (
            <ul className="live__highlights">
              {highlights.map(h => (
                <li key={h.id}>
                  <span className="live__hl-time">{clock(h.finishedAt)}</span>
                  <span className="live__hl-text">
                    {h.headline}
                    <em>
                      {' '}
                      {h.teamA.name} {h.teamA.score ?? '–'}–{h.teamB.score ?? '–'} {h.teamB.name}
                    </em>
                  </span>
                  {h.flagged && <span className="live__hl-flag">Pick of the day</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <Brackets />
      </main>

      <Footer />
    </div>
  );
}

export default LiveResults;
