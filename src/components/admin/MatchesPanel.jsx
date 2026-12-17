import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { sports } from '../../data/sports';
import './MatchesPanel.css';

const ROUNDS = [
  ['league', 'League'],
  ['r32', 'Round of 32'],
  ['r16', 'Round of 16'],
  ['qf', 'Quarter-final'],
  ['sf', 'Semi-final'],
  ['bronze', 'Bronze match'],
  ['final', 'Final'],
];

const STATUSES = [
  ['scheduled', 'Scheduled'],
  ['live', 'Live'],
  ['finished', 'Finished'],
  ['cancelled', 'Cancelled'],
];

const CATEGORIES = [
  ['men', 'Men'],
  ['women', 'Women'],
  ['mixed', 'Mixed'],
];

const blankDraft = () => ({
  sport: 'cricket',
  category: 'men',
  round: 'league',
  teamA: '',
  teamB: '',
  startsAt: '',
  venue: '',
});

/**
 * One editable match.
 *
 * Local state is seeded from the server copy and only sent on Save, so a
 * half-typed score never reaches the public feed — an admin typing "12" would
 * otherwise publish "1" on the way.
 */
function MatchRow({ match, token, onChanged, onError }) {
  const [a, setA] = useState(match.teamA.score ?? '');
  const [b, setB] = useState(match.teamB.score ?? '');
  const [status, setStatus] = useState(match.status);
  const [note, setNote] = useState(match.note || '');
  const [highlight, setHighlight] = useState(Boolean(match.highlight));
  const [busy, setBusy] = useState(false);

  const dirty =
    String(a) !== String(match.teamA.score ?? '') ||
    String(b) !== String(match.teamB.score ?? '') ||
    status !== match.status ||
    note !== (match.note || '') ||
    highlight !== Boolean(match.highlight);

  const save = async () => {
    setBusy(true);
    onError('');
    try {
      await api(`/api/admin/matches/${match.id}`, {
        method: 'PATCH',
        token,
        body: { teamA: { score: a }, teamB: { score: b }, status, note, highlight },
      });
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    // Deleting takes the match out of the public feed and the bracket, so it
    // asks first.
    const ok = window.confirm(
      `Delete ${match.teamA.name} v ${match.teamB.name}? This cannot be undone.`
    );
    if (!ok) return;

    setBusy(true);
    try {
      await api(`/api/admin/matches/${match.id}`, { method: 'DELETE', token });
      onChanged();
    } catch (err) {
      onError(err.message);
      setBusy(false);
    }
  };

  return (
    <tr className={busy ? 'row--busy' : undefined}>
      <td>
        <strong className="mp__sport">{match.sportName}</strong>
        <span className="mp__meta">
          {match.roundLabel} · {match.category}
        </span>
      </td>

      <td className="mp__team">{match.teamA.name}</td>
      <td>
        <input
          className="mp__score"
          type="number"
          min="0"
          value={a}
          onChange={e => setA(e.target.value)}
          aria-label={`${match.teamA.name} score`}
        />
      </td>
      <td>
        <input
          className="mp__score"
          type="number"
          min="0"
          value={b}
          onChange={e => setB(e.target.value)}
          aria-label={`${match.teamB.name} score`}
        />
      </td>
      <td className="mp__team">{match.teamB.name}</td>

      <td>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Match status">
          {STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </td>

      <td>
        <input
          className="mp__note"
          value={note}
          placeholder="note"
          maxLength={160}
          onChange={e => setNote(e.target.value)}
          aria-label="Result note"
        />
      </td>

      <td className="mp__center">
        <input
          type="checkbox"
          checked={highlight}
          onChange={e => setHighlight(e.target.checked)}
          aria-label="Feature in highlights"
        />
      </td>

      <td className="mp__actions">
        <button className="btn--accent" onClick={save} disabled={busy || !dirty}>
          {busy ? '…' : 'Save'}
        </button>
        <button className="btn--ghost" onClick={remove} disabled={busy}>
          Delete
        </button>
      </td>
    </tr>
  );
}

function MatchesPanel({ token }) {
  const [matches, setMatches] = useState([]);
  const [medals, setMedals] = useState([]);
  const [draft, setDraft] = useState(blankDraft);
  const [adding, setAdding] = useState(false);
  const [podium, setPodium] = useState({
    sport: 'cricket',
    category: 'men',
    gold: '',
    silver: '',
    bronze: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const primed = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, d] = await Promise.all([
        api('/api/admin/matches', { token }),
        api('/api/admin/medals', { token }),
      ]);
      const list = d.medals || [];
      setMatches(m.matches || []);
      setMedals(list);
      setError('');

      // Prime the podium boxes once, for whichever event the form opens on.
      // Without this the first event would show blank boxes even when it
      // already has a podium recorded, and saving would erase it. Only the
      // first load does this, so a reload after a save never overwrites names
      // the organiser is still typing.
      if (!primed.current) {
        primed.current = true;
        setPodium(p => {
          const found = list.find(x => x.sport === p.sport && x.category === p.category);
          return found
            ? { ...p, gold: found.gold || '', silver: found.silver || '', bronze: found.bronze || '' }
            : p;
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // Show whatever podium is already recorded for the selected event, so
  // editing one a second time does not start from blank boxes and quietly
  // wipe the medals that were there.
  //
  // This runs when the organiser picks a different event, not as an effect on
  // `medals`. Reacting to `medals` meant the reload after every save could
  // overwrite names being typed at that moment; choosing an event is the only
  // thing that should ever replace what is in the three boxes.
  const selectEvent = (sport, category) => {
    const found = medals.find(m => m.sport === sport && m.category === category);
    setPodium({
      sport,
      category,
      gold: found?.gold || '',
      silver: found?.silver || '',
      bronze: found?.bronze || '',
    });
  };

  const createMatch = async e => {
    e.preventDefault();
    setError('');
    try {
      await api('/api/admin/matches', {
        method: 'POST',
        token,
        body: {
          sport: draft.sport,
          category: draft.category,
          round: draft.round,
          teamA: { name: draft.teamA },
          teamB: { name: draft.teamB },
          startsAt: new Date(draft.startsAt).toISOString(),
          venue: draft.venue,
        },
      });
      setDraft(blankDraft());
      setAdding(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const saveMedals = async e => {
    e.preventDefault();
    setError('');
    try {
      await api('/api/admin/medals', { method: 'PUT', token, body: podium });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="mp">
      <header className="mp__bar">
        <h2>Matches &amp; results</h2>
        <div className="mp__bar-actions">
          <button className="btn--ghost" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button className="btn--accent" onClick={() => setAdding(v => !v)}>
            {adding ? 'Cancel' : 'Add match'}
          </button>
        </div>
      </header>

      <p className="mp__hint">
        Saving a score publishes it to the live page within 25 seconds. Marking a match finished
        also announces it to everyone reading the site.
      </p>

      {error && <div className="admin-error admin-error--banner">{error}</div>}

      {adding && (
        <form className="mp__new" onSubmit={createMatch}>
          <label>
            <span>Sport</span>
            <select
              value={draft.sport}
              onChange={e => setDraft({ ...draft, sport: e.target.value })}
            >
              {sports.map(s => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Category</span>
            <select
              value={draft.category}
              onChange={e => setDraft({ ...draft, category: e.target.value })}
            >
              {CATEGORIES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Round</span>
            <select
              value={draft.round}
              onChange={e => setDraft({ ...draft, round: e.target.value })}
            >
              {ROUNDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Team A</span>
            <input
              required
              value={draft.teamA}
              onChange={e => setDraft({ ...draft, teamA: e.target.value })}
            />
          </label>
          <label>
            <span>Team B</span>
            <input
              required
              value={draft.teamB}
              onChange={e => setDraft({ ...draft, teamB: e.target.value })}
            />
          </label>
          <label>
            <span>Starts</span>
            <input
              required
              type="datetime-local"
              value={draft.startsAt}
              onChange={e => setDraft({ ...draft, startsAt: e.target.value })}
            />
          </label>
          <label>
            <span>Venue</span>
            <input
              value={draft.venue}
              onChange={e => setDraft({ ...draft, venue: e.target.value })}
            />
          </label>
          <button className="btn--accent" type="submit">
            Create
          </button>
        </form>
      )}

      <div className="table-wrap">
        <table className="admin-table mp__table">
          <thead>
            <tr>
              <th scope="col">Event</th>
              <th scope="col">Team A</th>
              <th scope="col" className="mp__center">
                Score
              </th>
              <th scope="col" className="mp__center">
                Score
              </th>
              <th scope="col">Team B</th>
              <th scope="col">Status</th>
              <th scope="col">Note</th>
              <th scope="col" className="mp__center">
                Pick
              </th>
              <th scope="col" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {matches.length === 0 && !loading && (
              <tr>
                <td colSpan={9} className="mp__empty">
                  No matches yet. Add one to start the live scoreboard.
                </td>
              </tr>
            )}
            {matches.map(m => (
              <MatchRow key={m.id} match={m} token={token} onChanged={load} onError={setError} />
            ))}
          </tbody>
        </table>
      </div>

      <form className="mp__medals" onSubmit={saveMedals}>
        <h3>Medals</h3>
        <p className="mp__hint">
          The university leaderboard is counted from these rather than guessed from results — every
          sport settles third place differently.
        </p>
        <div className="mp__medal-row">
          <label>
            <span>Sport</span>
            <select
              value={podium.sport}
              onChange={e => selectEvent(e.target.value, podium.category)}
            >
              {sports.map(s => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Category</span>
            <select
              value={podium.category}
              onChange={e => selectEvent(podium.sport, e.target.value)}
            >
              {CATEGORIES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Gold</span>
            <input
              value={podium.gold}
              onChange={e => setPodium({ ...podium, gold: e.target.value })}
            />
          </label>
          <label>
            <span>Silver</span>
            <input
              value={podium.silver}
              onChange={e => setPodium({ ...podium, silver: e.target.value })}
            />
          </label>
          <label>
            <span>Bronze</span>
            <input
              value={podium.bronze}
              onChange={e => setPodium({ ...podium, bronze: e.target.value })}
            />
          </label>
          <button className="btn--accent" type="submit">
            Save medals
          </button>
        </div>
      </form>
    </section>
  );
}

export default MatchesPanel;
