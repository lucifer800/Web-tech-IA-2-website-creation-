import { useCallback, useEffect, useState } from 'react';
import { api, staffToken } from '../lib/api';
import './SecretaryDashboard.css';

// How a fixture ended. Kept in step with OUTCOMES on the server; the labels
// are the words a secretary at the mat side would actually use.
const OUTCOMES = [
  { value: 'played', label: 'Played out' },
  { value: 'tieBreak', label: 'Level, won on a tie-break' },
  { value: 'walkover', label: 'Walkover' },
  { value: 'conceded', label: 'Conceded' },
  { value: 'awarded', label: 'Awarded by the committee' },
  { value: 'noResult', label: 'Abandoned, no result' },
];

const STATUSES = ['scheduled', 'live', 'finished', 'cancelled'];

// Outcomes where the winner is recorded rather than read off the scoreline.
const RECORDS_WINNER = new Set(['tieBreak', 'walkover', 'conceded', 'awarded']);

function Login({ onAuthed, notice }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { token } = await api('/api/secretary/login', {
        method: 'POST',
        body: { username, password },
      });
      staffToken.set(token);
      onAuthed(token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sec-login">
      <form className="sec-login__card" onSubmit={submit}>
        <h1>Secretary <span>login</span></h1>
        <p>Energy Cup '27 score entry</p>

        <label htmlFor="sec-user">Username</label>
        <input
          id="sec-user"
          value={username}
          onChange={e => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          required
        />

        <label htmlFor="sec-pass">Password</label>
        <input
          id="sec-pass"
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />

        {!error && notice && <div className="sec-notice">{notice}</div>}
        {error && <div className="sec-error">{error}</div>}

        <button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

/** One field of a score sheet, drawn from the sport's own spec. */
function Field({ field, value, onChange }) {
  const id = `f-${field.key}`;

  if (field.type === 'bool') {
    return (
      <label className="sec-field sec-field--check" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={e => onChange(field.key, e.target.checked)}
        />
        <span>
          {field.label}
          {field.help && <small>{field.help}</small>}
        </span>
      </label>
    );
  }

  // A list is typed as the scoresheet reads it: 25, 23, 15. Kept as text
  // while being edited so a half-typed "25, " is not thrown away mid-keystroke.
  if (field.type === 'intList') {
    return (
      <div className="sec-field">
        <label htmlFor={id}>
          {field.label}
          {field.required && <b aria-hidden="true"> *</b>}
        </label>
        <input
          id={id}
          inputMode="numeric"
          placeholder="25, 23, 15"
          value={value ?? ''}
          onChange={e => onChange(field.key, e.target.value)}
        />
        {field.help && <small>{field.help}</small>}
      </div>
    );
  }

  const numeric = field.type === 'int' || field.type === 'decimal';
  return (
    <div className={`sec-field${field.computed ? ' sec-field--computed' : ''}`}>
      <label htmlFor={id}>
        {field.label}
        {field.required && !field.computed && <b aria-hidden="true"> *</b>}
      </label>
      <input
        id={id}
        type={numeric ? 'number' : 'text'}
        inputMode={numeric ? 'numeric' : undefined}
        step={field.type === 'decimal' ? '0.01' : undefined}
        min={typeof field.min === 'number' ? field.min : undefined}
        max={typeof field.max === 'number' ? field.max : undefined}
        value={value ?? ''}
        /* The server works this one out from the units above it and writes it
           back on every save. Left visible because it is on the paper sheet
           too, but not typeable: two editable copies of one number is how a
           scoreboard ends up arguing with itself. */
        readOnly={field.computed}
        onChange={field.computed ? undefined : e => onChange(field.key, e.target.value)}
      />
      {field.help && <small>{field.help}</small>}
    </div>
  );
}

// What the form holds is text; what the server wants is numbers and lists.
// Blank stays blank rather than becoming zero, which is the difference
// between "nothing entered" and "nil".
function toPayload(fields, draft) {
  const out = {};
  for (const field of fields) {
    if (field.computed) continue;
    const raw = draft[field.key];
    if (raw === undefined || raw === '') continue;

    if (field.type === 'bool') {
      out[field.key] = Boolean(raw);
    } else if (field.type === 'intList') {
      // A trailing comma is how a half-typed list looks, not an empty set.
      out[field.key] = String(raw)
        .split(',')
        .map(part => part.trim())
        .filter((part, i, all) => part !== '' || i < all.length - 1)
        .map(part => (part === '' ? null : Number(part)));
    } else if (field.type === 'int' || field.type === 'decimal') {
      out[field.key] = Number(raw);
    } else {
      out[field.key] = String(raw);
    }
  }
  return out;
}

// The stored detail, turned back into something the inputs can hold.
function toDraft(detail) {
  const out = {};
  for (const [key, value] of Object.entries(detail || {})) {
    out[key] = Array.isArray(value)
      ? value.map(v => (v == null ? '' : v)).join(', ')
      : value;
  }
  return out;
}

function ScoreSheet({ token, form, match, onSaved, onClose }) {
  const [a, setA] = useState(() => toDraft(match.teamA?.detail));
  const [b, setB] = useState(() => toDraft(match.teamB?.detail));
  const [meta, setMeta] = useState(() => toDraft(match.detail));
  const [status, setStatus] = useState(match.status);
  const [outcome, setOutcome] = useState(match.outcome || 'played');
  const [wonBy, setWonBy] = useState(match.wonBy || '');
  const [note, setNote] = useState(match.note || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const editA = (k, v) => setA(d => ({ ...d, [k]: v }));
  const editB = (k, v) => setB(d => ({ ...d, [k]: v }));
  const editMeta = (k, v) => setMeta(d => ({ ...d, [k]: v }));

  const save = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { match: saved } = await api(`/api/secretary/matches/${match._id}`, {
        method: 'PATCH',
        token,
        body: {
          status,
          outcome,
          wonBy: RECORDS_WINNER.has(outcome) && wonBy ? wonBy : null,
          note,
          detail: toPayload(form.matchFields, meta),
          teamA: { detail: toPayload(form.fields, a) },
          teamB: { detail: toPayload(form.fields, b) },
        },
      });
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sec-sheet" onSubmit={save}>
      <header className="sec-sheet__top">
        <div>
          <h3>
            {match.teamA?.name} <span>v</span> {match.teamB?.name}
          </h3>
          <p>{form.headline} decides this sport</p>
        </div>
        <button type="button" className="sec-close" onClick={onClose}>
          Close
        </button>
      </header>

      {/* The score as the server last worked it out. It is deliberately not
          recomputed here: the arithmetic lives in one place, and a second
          copy in the browser is a second copy to disagree with. */}
      <div className="sec-score" aria-live="polite">
        <span>{match.teamA?.score ?? '–'}</span>
        <small>{form.derived ? 'worked out from the sheet' : 'as entered'}</small>
        <span>{match.teamB?.score ?? '–'}</span>
      </div>

      <div className="sec-row">
        <div className="sec-field">
          <label htmlFor="sec-status">State</label>
          <select id="sec-status" value={status} onChange={e => setStatus(e.target.value)}>
            {STATUSES.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="sec-field">
          <label htmlFor="sec-outcome">How it ended</label>
          <select id="sec-outcome" value={outcome} onChange={e => setOutcome(e.target.value)}>
            {OUTCOMES.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Only asked for when the scoreline cannot answer it. A side that
          concedes while ahead still loses, so this is never guessed. */}
      {RECORDS_WINNER.has(outcome) && (
        <div className="sec-field sec-field--won">
          <label htmlFor="sec-wonby">Won by</label>
          <select id="sec-wonby" value={wonBy} onChange={e => setWonBy(e.target.value)}>
            <option value="">Say which side</option>
            <option value="A">{match.teamA?.name}</option>
            <option value="B">{match.teamB?.name}</option>
          </select>
          <small>
            {outcome === 'tieBreak'
              ? 'The scoreline is level, so it cannot say who went through.'
              : 'A side that forfeits while ahead keeps the better score and still loses.'}
          </small>
        </div>
      )}

      <div className="sec-sides">
        <fieldset>
          <legend>{match.teamA?.name}</legend>
          {form.fields.map(f => (
            <Field key={f.key} field={f} value={a[f.key]} onChange={editA} />
          ))}
        </fieldset>
        <fieldset>
          <legend>{match.teamB?.name}</legend>
          {form.fields.map(f => (
            <Field key={f.key} field={f} value={b[f.key]} onChange={editB} />
          ))}
        </fieldset>
      </div>

      {form.matchFields.length > 0 && (
        <fieldset className="sec-meta">
          <legend>About the fixture</legend>
          {form.matchFields.map(f => (
            <Field key={f.key} field={f} value={meta[f.key]} onChange={editMeta} />
          ))}
        </fieldset>
      )}

      <div className="sec-field">
        <label htmlFor="sec-note">Note shown with the result</label>
        <input
          id="sec-note"
          value={note}
          maxLength={160}
          onChange={e => setNote(e.target.value)}
          placeholder="Won on the universal point"
        />
      </div>

      {error && <div className="sec-error">{error}</div>}

      <button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save the sheet'}
      </button>
    </form>
  );
}

function SportPanel({ token, slug, name, onCountsStale }) {
  const [form, setForm] = useState(null);
  const [matches, setMatches] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [spec, list] = await Promise.all([
        api(`/api/sports/${slug}/scoring`),
        api(`/api/secretary/sports/${slug}/matches`, { token }),
      ]);
      setForm(spec.form);
      setMatches(list.matches || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [slug, token]);

  useEffect(() => {
    load();
  }, [load]);

  const onSaved = saved => {
    setMatches(list => list.map(m => (m._id === saved._id ? saved : m)));
    setOpenId(null);
    // The tab above still shows the counts from sign-in. A fixture just
    // marked finished would otherwise keep being advertised as live.
    onCountsStale?.();
  };

  if (loading) return <p className="sec-muted">Loading {name}…</p>;
  if (error) return <div className="sec-error">{error}</div>;

  return (
    <div className="sec-panel">
      {matches.length === 0 && (
        <p className="sec-muted">No fixtures yet for {name}.</p>
      )}

      <ul className="sec-fixtures">
        {matches.map(m => (
          <li key={m._id} className={`sec-fixture sec-fixture--${m.status}`}>
            <button type="button" className="sec-fixture__head" onClick={() => setOpenId(id => (id === m._id ? null : m._id))}>
              <span className="sec-fixture__teams">
                {m.teamA?.name} v {m.teamB?.name}
              </span>
              <span className="sec-fixture__score">
                {m.teamA?.score ?? '–'} : {m.teamB?.score ?? '–'}
              </span>
              <span className="sec-fixture__state">{m.status}</span>
            </button>

            {openId === m._id && form && (
              <ScoreSheet
                token={token}
                form={form}
                match={m}
                onSaved={onSaved}
                onClose={() => setOpenId(null)}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Choosing a password.
 *
 * Rendered as an overlay rather than as a screen of its own, so that when an
 * admin resets the password of somebody halfway through typing a score, the
 * score sheet underneath survives and is still there when this closes.
 */
function ChangePassword({ token, forced, onDone, onClose }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async e => {
    e.preventDefault();
    if (next !== again) {
      setError('The two new passwords are not the same');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/secretary/me/password', {
        method: 'POST',
        token,
        body: { currentPassword: current, newPassword: next },
      });
      // The server hands back a fresh token: the one in storage was tied to
      // the old password and stopped working the moment this succeeded.
      if (res.token) staffToken.set(res.token);
      onDone(res.token || token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sec-modal" role="dialog" aria-modal="true" aria-labelledby="sec-pw-title">
      <form className="sec-modal__card" onSubmit={submit}>
        <h2 id="sec-pw-title">
          {forced ? 'Choose your own password' : 'Change your password'}
        </h2>
        {forced && (
          <p className="sec-modal__why">
            You are still using the password the committee handed you. Pick one
            only you know before entering any scores.
          </p>
        )}

        <label htmlFor="pw-current">
          {forced ? 'The password you were given' : 'Current password'}
        </label>
        <input
          id="pw-current"
          type={show ? 'text' : 'password'}
          value={current}
          onChange={e => setCurrent(e.target.value)}
          autoComplete="current-password"
          autoCapitalize="none"
          required
        />

        <label htmlFor="pw-next">New password</label>
        <input
          id="pw-next"
          type={show ? 'text' : 'password'}
          value={next}
          onChange={e => setNext(e.target.value)}
          autoComplete="new-password"
          autoCapitalize="none"
          required
        />
        {/* The rule is shown before she types, not discovered by failing. */}
        <p className="sec-modal__rule">
          At least 10 characters, and not the one you
          {forced ? ' were given' : ' have now'}.
        </p>

        <label htmlFor="pw-again">New password again</label>
        <input
          id="pw-again"
          type={show ? 'text' : 'password'}
          value={again}
          onChange={e => setAgain(e.target.value)}
          autoComplete="new-password"
          autoCapitalize="none"
          required
        />

        <label className="sec-modal__show">
          <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />
          <span>Show what I am typing</span>
        </label>

        {error && <div className="sec-error">{error}</div>}

        <div className="sec-modal__actions">
          {!forced && (
            <button type="button" className="sec-modal__cancel" onClick={onClose}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save password'}
          </button>
        </div>
      </form>
    </div>
  );
}

function SecretaryDashboard() {
  const [token, setToken] = useState(() => staffToken.get());
  const [me, setMe] = useState(null);
  const [sports, setSports] = useState([]);
  const [active, setActive] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mustChange, setMustChange] = useState(false);
  const [changing, setChanging] = useState(false);

  const bounce = useCallback(message => {
    staffToken.clear();
    setToken(null);
    setMe(null);
    setSports([]);
    setActive(null);
    setMustChange(false);
    setNotice(message || '');
  }, []);

  const load = useCallback(async t => {
    try {
      // /me is asked first and on its own, because it is one of the two
      // routes that stay open while a password change is outstanding. Asking
      // it alongside /my-sports would mean the ordinary first-login path
      // arrived as a rejected promise, and the screen she needs would be
      // reached through an error handler.
      const who = await api('/api/secretary/me', { token: t });
      setMe(who);
      setError('');

      if (who.kind === 'secretary' && who.mustChangePassword) {
        setMustChange(true);
        return;
      }
      setMustChange(false);

      const mine = await api('/api/secretary/my-sports', { token: t });
      setSports(mine.sports || []);
      setActive(current => current || mine.sports?.[0]?.slug || null);
    } catch (err) {
      // Read the reason before the status. A refusal that says what to do
      // about it must not be mistaken for a session running out.
      if (err.body?.code === 'PASSWORD_CHANGE_REQUIRED') {
        setMustChange(true);
        return;
      }
      if (err.status === 401 || err.status === 403) {
        // Carry the server's sentence to the login form when it has one --
        // suspended, or a password reset out from under her. An unexplained
        // return to the login screen reads as "the app lost my work".
        bounce(err.body?.code ? err.message : '');
        return;
      }
      setError(err.message);
    }
  }, [bounce]);

  // Refreshing the tab counts happens after a save that already succeeded.
  // It must never be able to sign her out or show an error over a score that
  // was recorded: the worst honest outcome is a stale count.
  const refreshCounts = useCallback(async t => {
    try {
      const mine = await api('/api/secretary/my-sports', { token: t });
      setSports(mine.sports || []);
    } catch (err) {
      if (err.body?.code === 'PASSWORD_CHANGE_REQUIRED') setMustChange(true);
    }
  }, []);

  useEffect(() => {
    if (token) load(token);
  }, [token, load]);

  if (!token) {
    return <Login onAuthed={t => { setNotice(''); setToken(t); }} notice={notice} />;
  }

  const signOut = () => bounce('');

  const afterChange = fresh => {
    setMustChange(false);
    setChanging(false);
    // The token held in state is the one every panel below is using. The old
    // one died the instant the password changed, so writing the fresh one to
    // storage is not enough: it has to reach the tree, or the first thing she
    // sees after doing what she was told is "your sign-in has ended".
    // Setting it re-runs the load effect, so there is no second fetch here.
    if (fresh && fresh !== token) setToken(fresh);
    else load(token);
  };

  return (
    <main className="sec">
      <header className="sec__top">
        <div>
          <h1>Score entry</h1>
          <p>
            {me ? `${me.name || me.username}` : 'Signing in…'}
            {me?.allSports && ' — all sports'}
          </p>
        </div>
        <div className="sec__top-actions">
          {me?.kind === 'secretary' && !mustChange && (
            <button type="button" onClick={() => setChanging(true)}>Password</button>
          )}
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>

      {error && <div className="sec-error">{error}</div>}

      <nav className="sec__tabs" aria-label="Your sports">
        {sports.map(s => (
          <button
            key={s.slug}
            type="button"
            className={s.slug === active ? 'is-active' : ''}
            onClick={() => setActive(s.slug)}
          >
            {s.name}
            <small>
              {s.matches.live > 0 && <b>{s.matches.live} live</b>}
              {s.matches.live === 0 && `${s.matches.finished}/${
                s.matches.scheduled + s.matches.live + s.matches.finished
              }`}
            </small>
          </button>
        ))}
      </nav>

      {active && (
        <SportPanel
          key={active}
          token={token}
          slug={active}
          name={sports.find(s => s.slug === active)?.name || active}
          onCountsStale={() => refreshCounts(token)}
        />
      )}

      {(mustChange || changing) && (
        <ChangePassword
          token={token}
          forced={mustChange}
          onDone={afterChange}
          onClose={() => setChanging(false)}
        />
      )}
    </main>
  );
}

export default SecretaryDashboard;
