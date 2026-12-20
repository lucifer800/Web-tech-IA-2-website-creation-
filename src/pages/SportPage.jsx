import { useEffect, useState, useCallback } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { api, rupees } from '../lib/api';
import { sports as sportList } from '../data/sports';
import sportImages from '../data/sportImages';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import './SportPage.css';

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'matches', label: 'Match Centre' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'bracket', label: 'Bracket' },
];

/**
 * Initials stand in for a photograph until there is somewhere to host one.
 * Render's disk does not survive a redeploy, so an uploaded file would
 * vanish; a monogram is honest about that rather than showing a broken image.
 */
function Monogram({ name }) {
  const initials = String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');
  return <div className="sport__avatar" aria-hidden="true">{initials}</div>;
}

/** Strip a phone number to digits so tel: and wa.me links are well formed. */
function digits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function SecretaryCard({ secretary }) {
  const num = digits(secretary.phone);
  // Indian numbers are stored as ten digits; WhatsApp wants the country code.
  const wa = num.length === 10 ? `91${num}` : num;
  return (
    <div className="sport__secretary">
      <Monogram name={secretary.name} />
      <div className="sport__secretary-body">
        <div className="sport__secretary-name">{secretary.name}</div>
        <div className="sport__secretary-role">{secretary.designation}</div>
        {num ? (
          <div className="sport__secretary-actions">
            <a className="sport__contact sport__contact--call" href={`tel:+${wa}`}>
              Call {secretary.phone}
            </a>
            <a
              className="sport__contact sport__contact--wa"
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
          </div>
        ) : (
          <div className="sport__secretary-role">Contact number to be announced</div>
        )}
      </div>
    </div>
  );
}

function MatchRow({ match }) {
  const score = s => (s == null ? '–' : s);
  return (
    <div className={`sport__match sport__match--${match.status}`}>
      <div className="sport__match-meta">
        <span className={`sport__status sport__status--${match.status}`}>
          {match.status === 'live' && <span className="sport__pulse" />}
          {match.status}
        </span>
        <span>{match.roundLabel}</span>
      </div>
      <div className="sport__match-teams">
        <span className="sport__team">{match.teamA.name}</span>
        <span className="sport__score">
          {score(match.teamA.score)} – {score(match.teamB.score)}
        </span>
        <span className="sport__team sport__team--right">{match.teamB.name}</span>
      </div>
      <div className="sport__match-meta">
        <span>
          {match.startsAt
            ? new Date(match.startsAt).toLocaleString('en-IN', {
                day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
              })
            : 'Time to be confirmed'}
        </span>
        {match.venue && <span>{match.venue}</span>}
      </div>
      {match.note && <div className="sport__match-note">{match.note}</div>}
    </div>
  );
}

function SportPage() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const section = SECTIONS.some(s => s.id === params.get('tab'))
    ? params.get('tab')
    : 'overview';

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // The canonical list is bundled, so the name and photo render immediately
  // while the live data is still in flight on a sleeping free-tier backend.
  const known = sportList.find(s => s.slug === slug);

  // Keyed by path, from the same routeMeta the prerender script reads, so the
  // static tags and the client-side ones cannot drift apart.
  useDocumentMeta(`/sports/${slug}`);

  const load = useCallback(() => {
    let cancelled = false;
    api(`/api/sports/${slug}`)
      .then(res => { if (!cancelled) { setData(res.sport); setError(''); } })
      .catch(err => { if (!cancelled) setError(err.message || 'Could not load this sport'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    return load();
  }, [load]);

  // The match centre is the only section where staleness matters, so only it
  // polls. Leaving a poll running on the rules tab would wake a sleeping
  // backend every half minute for text that never changes.
  useEffect(() => {
    if (section !== 'matches') return undefined;
    const id = setInterval(() => {
      api(`/api/sports/${slug}`).then(res => setData(res.sport)).catch(() => {});
    }, 30000);
    return () => clearInterval(id);
  }, [section, slug]);

  if (!known) {
    return (
      <main className="sport sport--missing">
        <h1>No such sport</h1>
        <p>Energy Cup '27 has fourteen events, and this is not one of them.</p>
        <Link to="/" className="sport__cta">Back to all sports</Link>
      </main>
    );
  }

  const photo = sportImages[slug];

  return (
    <main className="sport">
      <header className="sport__hero">
        {photo && <img src={photo} alt="" className="sport__hero-photo" />}
        <div className="sport__hero-shade" />
        <div className="sport__hero-body">
          <Link to="/#sports" className="sport__back">← All sports</Link>
          <h1 className="sport__title">{known.name}</h1>
          {data?.tagline && <p className="sport__tagline">{data.tagline}</p>}
          {/* Nothing here renders until the data is in. A placeholder would
              read as fact: "Rs 0 entry" and "Registration closed" are both
              false, and the second would turn people away. */}
          {data && (
            <div className="sport__facts">
              <span><b>{rupees(data.entryFee)}</b> entry</span>
              <span><b>{data.squad}</b> squad</span>
              {data.venue && <span>{data.venue}</span>}
              <span className={data.registrationOpen ? 'sport__open' : 'sport__closed'}>
                {data.registrationOpen ? 'Registration open' : 'Registration closed'}
              </span>
            </div>
          )}
        </div>
      </header>

      <nav className="sport__nav" aria-label={`${known.name} sections`}>
        {SECTIONS.map(s => (
          <button
            key={s.id}
            type="button"
            className={`sport__tab ${section === s.id ? 'is-active' : ''}`}
            aria-current={section === s.id ? 'page' : undefined}
            onClick={() => setParams(s.id === 'overview' ? {} : { tab: s.id }, { replace: true })}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {loading && <p className="sport__note">Loading {known.name}…</p>}
      {error && !loading && <p className="sport__note sport__note--error">{error}</p>}

      {data && (
        <div className="sport__body">
          {section === 'overview' && (
            <Overview sport={data} slug={slug} />
          )}

          {section === 'matches' && (
            <section className="sport__section">
              <h2>Match Centre</h2>
              {['live', 'upcoming', 'finished'].every(k => !data.matches[k].length) ? (
                <p className="sport__empty">No fixtures published yet.</p>
              ) : (
                ['live', 'upcoming', 'finished'].map(key =>
                  data.matches[key].length ? (
                    <div key={key} className="sport__group">
                      <h3 className="sport__group-title">
                        {key === 'live' ? 'In play' : key === 'upcoming' ? 'Upcoming' : 'Results'}
                      </h3>
                      <div className="sport__matches">
                        {data.matches[key].map(m => <MatchRow key={m.id} match={m} />)}
                      </div>
                    </div>
                  ) : null
                )
              )}
            </section>
          )}

          {section === 'leaderboard' && (
            <section className="sport__section">
              <h2>Leaderboard</h2>
              {data.table.length ? (
                <div className="sport__table-wrap">
                  <table className="sport__table">
                    <thead>
                      <tr>
                        <th>#</th><th>Team</th><th>P</th><th>W</th><th>L</th>
                        <th>D</th><th>+/−</th><th>Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.table.map(r => (
                        <tr key={r.name} className={r.qualified ? 'is-qualified' : ''}>
                          <td>{r.rank}</td>
                          <td className="sport__table-name">{r.name}</td>
                          <td>{r.played}</td><td>{r.won}</td><td>{r.lost}</td>
                          <td>{r.drawn}</td>
                          <td>{r.difference > 0 ? `+${r.difference}` : r.difference}</td>
                          <td><b>{r.points}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="sport__empty">The table appears once fixtures are published.</p>
              )}

              {data.medals.some(m => m.gold || m.silver || m.bronze) && (
                <div className="sport__medals">
                  <h3 className="sport__group-title">Medals</h3>
                  {data.medals.map(m => (
                    <div key={m.category} className="sport__medal-row">
                      <span className="sport__medal-cat">{m.category}</span>
                      <span className="sport__medal sport__medal--gold">{m.gold || '—'}</span>
                      <span className="sport__medal sport__medal--silver">{m.silver || '—'}</span>
                      <span className="sport__medal sport__medal--bronze">{m.bronze || '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {section === 'bracket' && <Bracket slug={slug} />}
        </div>
      )}
    </main>
  );
}

function Overview({ sport, slug }) {
  return (
    <>
      <section className="sport__section">
        <h2>Who to contact</h2>
        {sport.secretaries.length ? (
          <div className="sport__secretaries">
            {sport.secretaries.map(s => <SecretaryCard key={s.name} secretary={s} />)}
          </div>
        ) : (
          <p className="sport__empty">
            The secretary for this sport has not been published yet.
          </p>
        )}
      </section>

      <section className="sport__section">
        <h2>Taking part</h2>
        <div className="sport__fees">
          <div className="sport__fee">
            <span className="sport__fee-label">Entry fee</span>
            <span className="sport__fee-amount">{rupees(sport.entryFee)}</span>
            <span className="sport__fee-note">per squad, billed at registration</span>
          </div>
          {sport.fees.map(f => (
            <div key={f.label} className="sport__fee">
              <span className="sport__fee-label">{f.label}</span>
              <span className="sport__fee-amount">{rupees(f.amount)}</span>
              {f.note && <span className="sport__fee-note">{f.note}</span>}
            </div>
          ))}
        </div>

        <dl className="sport__facts-list">
          {sport.format && (<><dt>Format</dt><dd>{sport.format}</dd></>)}
          {sport.venue && (<><dt>Venue</dt><dd>{sport.venue}</dd></>)}
          {sport.scheduleNote && (<><dt>Schedule</dt><dd>{sport.scheduleNote}</dd></>)}
          <dt>Squad size</dt><dd>Up to {sport.squad} players</dd>
          <dt>Entries close</dt>
          <dd>
            {new Date(sport.registrationDeadline).toLocaleString('en-IN', {
              dateStyle: 'full', timeStyle: 'short',
            })}
          </dd>
        </dl>

        <Link to={`/register?sport=${slug}`} className="sport__cta">
          Register for {sport.name} →
        </Link>
      </section>

      {sport.about && (
        <section className="sport__section">
          <h2>About</h2>
          <p className="sport__prose">{sport.about}</p>
        </section>
      )}

      {sport.rules.length > 0 && (
        <section className="sport__section">
          <h2>Rules</h2>
          <ol className="sport__rules">
            {sport.rules.map((r, i) => <li key={i}>{r}</li>)}
          </ol>
        </section>
      )}
    </>
  );
}

/**
 * The bracket comes from its own endpoint rather than the sport payload:
 * it is per-category and considerably larger, and most visitors never open
 * this tab.
 */
function Bracket({ slug }) {
  const [rounds, setRounds] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api(`/api/results/brackets?sport=${slug}`)
      .then(res => { if (!cancelled) setRounds(res.rounds || res.brackets || []); })
      .catch(err => { if (!cancelled) setError(err.message || 'Could not load the bracket'); });
    return () => { cancelled = true; };
  }, [slug]);

  if (error) return <section className="sport__section"><p className="sport__note sport__note--error">{error}</p></section>;
  if (!rounds) return <section className="sport__section"><p className="sport__note">Loading the bracket…</p></section>;
  if (!rounds.length) {
    return (
      <section className="sport__section">
        <h2>Tournament bracket</h2>
        <p className="sport__empty">The bracket appears once knockout fixtures are drawn.</p>
      </section>
    );
  }

  return (
    <section className="sport__section">
      <h2>Tournament bracket</h2>
      <div className="sport__bracket">
        {rounds.map(round => (
          <div key={round.round} className="sport__round">
            <div className="sport__round-label">{round.label}</div>
            {round.matches.map(m => (
              <div key={m.id} className="sport__tie">
                {['teamA', 'teamB'].map(side => (
                  <div
                    key={side}
                    className={`sport__tie-side ${m.winner && m.winner === m[side].name ? 'is-winner' : ''}`}
                  >
                    <span>{m[side].name}</span>
                    <b>{m[side].score == null ? '–' : m[side].score}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export default SportPage;
