import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { sports } from '../../data/sports';
import { ACTION_WORDS, diffSnapshots, stateOf, summarise, summariseState } from '../../lib/auditDiff';
import './AuditPanel.css';

const PAGE = 25;

// Ordered for the desk, not alphabetically: the first thing anybody comes
// here for is a disputed score.
const FILTERS = [
  ['match.update', 'Fixture changed'],
  ['match.delete', 'Fixture deleted'],
  ['match.create', 'Fixture added'],
  ['medal.set', 'Podium set'],
  ['registration.update', 'Registration changed'],
  ['checkin', 'Checked in'],
  ['payment.paid', 'Payment received'],
  ['payment.failed', 'Payment failed'],
  ['secretary.create', 'Secretary added'],
  ['secretary.update', 'Secretary changed'],
  ['secretary.password.reset', 'Password reset'],
  ['secretary.login', 'Secretary signed in'],
  ['sport.profile.update', 'Sport page edited'],
];

const WHO = {
  secretary: 'sport secretary',
  admin: 'organiser',
  system: 'automatic',
};

const stamp = iso => {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
};

function Health({ health }) {
  if (!health) return null;
  // A failed write is the one number that matters here: it means the history
  // on screen has a hole in it, and the screen is the wrong place to find
  // that out quietly.
  const broken = health.failed > 0;
  return (
    <div className={`au-health ${broken ? 'au-health--bad' : ''}`}>
      {broken ? (
        <>
          <strong>{health.failed}</strong> event{health.failed === 1 ? '' : 's'} could not be
          saved since the server last restarted — this history is incomplete.
        </>
      ) : (
        <>{health.written} event{health.written === 1 ? '' : 's'} recorded since the server last restarted.</>
      )}
    </div>
  );
}

function Change({ row }) {
  return (
    <tr className={row.headline ? 'au-change au-change--lead' : 'au-change'}>
      <th scope="row">
        {row.label}
        {row.side && <span className="au-change__side">{row.side}</span>}
        {row.derived && <span className="au-change__auto">worked out by the server</span>}
      </th>
      <td className="au-change__from">{row.from}</td>
      <td className="au-change__to">{row.to}</td>
    </tr>
  );
}

function Event({ event, form, onTrace }) {
  const [open, setOpen] = useState(false);

  const snapA = event.after || event.before || null;
  const teamA = snapA?.teamA?.name || event.before?.teamA?.name;
  const teamB = snapA?.teamB?.name || event.before?.teamB?.name;
  const isFixture = Boolean(teamA || teamB);

  // A deletion has a before and no after. Shown as a diff it reads as every
  // field changing to nothing; what it has to answer is what was deleted.
  const gone = Boolean(event.before) && !event.after;
  const ctx = { form, teamA, teamB };

  const rows = gone || !(event.before || event.after)
    ? []
    : diffSnapshots(event.before, event.after, ctx);
  const was = gone ? stateOf(event.before, ctx) : [];

  const expandable = rows.length > 0 || was.length > 0 || Boolean(event.details);

  return (
    <li className={`au-event ${open ? 'au-event--open' : ''}`}>
      <div className="au-event__head">
        <div className="au-event__when">
          <time dateTime={event.at}>{stamp(event.at)}</time>
          {event.sport && <span className="au-event__sport">{event.sport.replace(/-/g, ' ')}</span>}
        </div>

        <div className="au-event__what">
          <span className="au-event__action">{ACTION_WORDS[event.action] || event.action}</span>
          {isFixture && (
            <span className="au-event__teams">{teamA || '?'} v {teamB || '?'}</span>
          )}
          {rows.length > 0 && <span className="au-event__summary">{summarise(rows)}</span>}
          {gone && <span className="au-event__summary">{summariseState(was)}</span>}
          {!gone && !rows.length && (event.before || event.after) && (
            <span className="au-event__summary au-event__summary--none">No field changed</span>
          )}
        </div>

        <div className="au-event__who">
          <strong>{event.actor || 'unknown'}</strong>
          <span>{WHO[event.actorKind] || event.actorKind}</span>
        </div>

        <div className="au-event__tools">
          {event.subjectId && (
            <button
              type="button"
              className="au-linkish"
              onClick={() => onTrace(event.subjectId)}
              title="Show everything that happened to this one"
            >
              trace
            </button>
          )}
          {expandable && (
            <button type="button" className="au-linkish" onClick={() => setOpen(o => !o)}>
              {open ? 'hide' : 'detail'}
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="au-event__body">
          {rows.length > 0 && (
            <table className="au-changes">
              <thead>
                <tr><th scope="col">Field</th><th scope="col">Was</th><th scope="col">Became</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => <Change key={`${r.label}-${r.side || ''}-${i}`} row={r} />)}
              </tbody>
            </table>
          )}

          {was.length > 0 && (
            <table className="au-changes au-changes--state">
              <thead>
                <tr><th scope="col">Field</th><th scope="col">Value when it was deleted</th></tr>
              </thead>
              <tbody>
                {was.map((r, i) => (
                  <tr className="au-change" key={`${r.label}-${r.side || ''}-${i}`}>
                    <th scope="row">
                      {r.label}
                      {r.side && <span className="au-change__side">{r.side}</span>}
                    </th>
                    <td className="au-change__to">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {event.details && (
            <dl className="au-extra">
              {Object.entries(event.details).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {event.retainUntil && (
            <p className="au-expiry">
              Kept until {new Date(event.retainUntil).toLocaleDateString('en-IN')}, then removed.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * The history of every change anybody made.
 *
 * Not a log viewer: the question it is built to answer is "who changed this
 * fixture's score, and what was it before", which is why a row shows the
 * change itself rather than a timestamp and an action name.
 */
export default function AuditPanel({ token }) {
  const [events, setEvents] = useState([]);
  const [total, setTotal] = useState(0);
  const [health, setHealth] = useState(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('match.update');
  const [sport, setSport] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [from, setFrom] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  // Score sheets differ per sport, so a row can only be labelled once its
  // sport's sheet is known. Fetched once per sport and kept.
  const [forms, setForms] = useState({});
  const wanted = useRef(new Set());

  const load = useCallback(async () => {
    if (!token || !open) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE) });
      if (action) params.set('action', action);
      if (sport) params.set('sport', sport);
      if (subjectId) params.set('subjectId', subjectId.trim());
      if (from) params.set('from', new Date(from).toISOString());

      const data = await api(`/api/admin/audit?${params}`, { token });
      setEvents(data.events || []);
      setTotal(data.total || 0);
      setHealth(data.health || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, open, page, action, sport, subjectId, from]);

  useEffect(() => { load(); }, [load]);

  // Fetch the score sheet for each sport on screen, once.
  useEffect(() => {
    const missing = [...new Set(events.map(e => e.sport).filter(Boolean))]
      .filter(s => !forms[s] && !wanted.current.has(s));
    if (!missing.length) return;
    missing.forEach(s => wanted.current.add(s));
    Promise.all(missing.map(s =>
      api(`/api/sports/${s}/scoring`)
        .then(d => [s, d.form])
        // A sport with no sheet is not an error: the row then shows raw keys,
        // which is worse to read but still true.
        .catch(() => [s, null])
    )).then(pairs => {
      setForms(f => ({ ...f, ...Object.fromEntries(pairs) }));
    });
  }, [events, forms]);

  const trace = id => {
    setAction('');
    setSport('');
    setSubjectId(id);
    setPage(1);
  };

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const filtered = Boolean(action || sport || subjectId || from);

  return (
    <section className="au">
      <div className="au__bar">
        <div>
          <h2>History</h2>
          <p className="au__hint">
            Every change to a score, a fixture, a podium or a registration, with who made it.
          </p>
        </div>
        <div className="au__bar-actions">
          {open && (
            <button onClick={load} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          )}
          <button className="btn--ghost" onClick={() => setOpen(o => !o)}>
            {open ? 'Close' : 'Open history'}
          </button>
        </div>
      </div>

      {open && (
        <>
          <Health health={health} />

          <div className="au__filters">
            <label>
              <span>Kind of change</span>
              <select value={action} onChange={e => { setPage(1); setAction(e.target.value); }}>
                <option value="">Everything</option>
                {FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>

            <label>
              <span>Sport</span>
              <select value={sport} onChange={e => { setPage(1); setSport(e.target.value); }}>
                <option value="">All sports</option>
                {sports.map(s => <option key={s.slug} value={s.slug}>{s.name}</option>)}
              </select>
            </label>

            <label>
              <span>Since</span>
              <input
                type="date"
                value={from}
                onChange={e => { setPage(1); setFrom(e.target.value); }}
              />
            </label>

            <label className="au__filter-id">
              <span>One fixture or registration</span>
              <input
                placeholder="paste an id, or press trace on a row"
                value={subjectId}
                onChange={e => { setPage(1); setSubjectId(e.target.value); }}
              />
            </label>

            {filtered && (
              <button
                type="button"
                className="au-linkish au__clear"
                onClick={() => {
                  setAction(''); setSport(''); setSubjectId(''); setFrom(''); setPage(1);
                }}
              >
                clear filters
              </button>
            )}
          </div>

          {error && <div className="admin-error admin-error--banner">{error}</div>}

          <p className="au__count">
            {total} event{total === 1 ? '' : 's'}
            {subjectId ? ' for this one' : ''}
          </p>

          <ul className="au__list">
            {events.map(e => (
              <Event
                key={e._id}
                event={e}
                form={e.sport ? forms[e.sport] : null}
                onTrace={trace}
              />
            ))}
          </ul>

          {!events.length && !loading && (
            <p className="au__empty">
              {filtered
                ? 'Nothing recorded under this filter yet.'
                : 'Nothing has been recorded yet.'}
            </p>
          )}

          {total > PAGE && (
            <div className="pager">
              <button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
