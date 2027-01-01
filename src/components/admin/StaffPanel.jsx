import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { sports } from '../../data/sports';
import './StaffPanel.css';

// The same checks the server makes (backend/routes/staffAdmin.js), so a bad
// value is caught next to its box instead of coming back as a banner.
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_DESIGNATION = 'Sports Secretary';

// The lengths the server keeps. Name, designation and phone are cut to these
// on save and an over-long email is refused, so the boxes stop at them.
const MAX = { name: 80, username: 32, designation: 60, phone: 20, email: 120 };

const COLUMNS = 6;
const SPORT_ORDER = sports.map(s => s.slug);
const SPORT_NAME = Object.fromEntries(sports.map(s => [s.slug, s.name]));

const NO_SPORT_WARNING =
  'No sport ticked. This login can sign in, but it cannot edit anything until a sport is ticked for it.';

const blankDraft = () => ({
  name: '',
  username: '',
  designation: '',
  phone: '',
  email: '',
  sports: [],
});

/** "Priya R. Shah" -> "priya.r.shah": a starting point the admin can change. */
function suggestUsername(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .slice(0, MAX.username)
    .replace(/\.+$/, '');
}

/** An expired organiser session signs the whole desk out, as the rest of it does. */
const authFailed = (err, onUnauthorized) => {
  if (err?.status === 401 && onUnauthorized) {
    onUnauthorized();
    return true;
  }
  return false;
};

/** Slugs in the order the sports are listed, whatever order they were ticked. */
const inSportOrder = list => {
  const chosen = new Set(list);
  return SPORT_ORDER.filter(slug => chosen.has(slug));
};

const sameSports = (a, b) => {
  const x = inSportOrder(a);
  const y = inSportOrder(b);
  return x.length === y.length && x.every((slug, i) => slug === y[i]);
};

function emailError(value) {
  const email = value.trim();
  if (!email) return '';
  if (email.length > MAX.email) return 'That email address is too long.';
  if (!EMAIL_PATTERN.test(email)) return "That email address doesn't look right.";
  return '';
}

function validate(draft, { withUsername }) {
  const errors = {};
  if (!draft.name.trim()) errors.name = "Enter the person's name.";
  if (withUsername) {
    const username = draft.username.trim().toLowerCase();
    if (!username) errors.username = 'Choose a username.';
    else if (!USERNAME_PATTERN.test(username)) {
      errors.username = 'Use 3 to 32 characters: lowercase letters, digits, dot, underscore or hyphen. No spaces.';
    }
  }
  const email = emailError(draft.email);
  if (email) errors.email = email;
  return errors;
}

/**
 * Only the fields that differ from the server copy, so a Save never rewrites
 * something the admin did not touch.
 */
function changesFrom(sec, edit) {
  const out = {};

  const name = edit.name.trim();
  if (name !== (sec.name || '')) out.name = name;

  // A blank designation means the default, exactly as it does on create, so
  // the public page never lists someone under an empty title.
  const designation = edit.designation.trim() || DEFAULT_DESIGNATION;
  if (designation !== (sec.designation || DEFAULT_DESIGNATION)) out.designation = designation;

  const phone = edit.phone.trim();
  if (phone !== (sec.phone || '')) out.phone = phone;

  const email = edit.email.trim().toLowerCase();
  if (email !== (sec.email || '')) out.email = email;

  if (!sameSports(edit.sports, sec.sports || [])) out.sports = inSportOrder(edit.sports);

  return out;
}

const seedFrom = sec => ({
  name: sec.name || '',
  designation: sec.designation || '',
  phone: sec.phone || '',
  email: sec.email || '',
  sports: inSportOrder(sec.sports || []),
});

/**
 * One labelled box, with a note saying whether what goes in it is published.
 * The note is tied to the input, so a screen reader hears it as well.
 */
function Field({ id, label, required, visibility, hint, error, inputRef, ...input }) {
  const noteId = `${id}-note`;
  const hintId = hint ? `${id}-hint` : null;
  const errorId = error ? `${id}-error` : null;
  const isPublic = visibility === 'public';

  return (
    <div className="staff__field">
      <label htmlFor={id}>
        {label}
        {required && (
          <span className="staff__req" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        id={id}
        ref={inputRef}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={[noteId, hintId, errorId].filter(Boolean).join(' ')}
        {...input}
      />
      <span id={noteId} className={`staff__vis staff__vis--${isPublic ? 'public' : 'private'}`}>
        {isPublic ? 'Shown on the public sport page' : 'Private, never shown publicly'}
      </span>
      {hint && (
        <span id={hintId} className="staff__field-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className="staff__field-error">
          {error}
        </span>
      )}
    </div>
  );
}

/** The fourteen sports as checkboxes. Ticking one is what grants editing it. */
function SportsPicker({ idBase, value, onChange, disabled }) {
  const chosen = new Set(value);
  const none = value.length === 0;
  const hintId = `${idBase}-hint`;
  const warnId = `${idBase}-none`;

  const toggle = (slug, on) => {
    const next = new Set(chosen);
    if (on) next.add(slug);
    else next.delete(slug);
    onChange(inSportOrder([...next]));
  };

  return (
    <fieldset
      className="staff__sports"
      disabled={disabled}
      aria-describedby={none ? `${hintId} ${warnId}` : hintId}
    >
      <legend>Sports this login can edit</legend>
      <p id={hintId} className="staff__hint">
        While the login is active, the name, designation and phone above are listed on the public
        page of every sport ticked here.
      </p>
      <div className="staff__sport-grid">
        {sports.map(s => {
          const id = `${idBase}-${s.slug}`;
          return (
            <label key={s.slug} className="staff__sport" htmlFor={id}>
              <input
                type="checkbox"
                id={id}
                checked={chosen.has(s.slug)}
                onChange={e => toggle(s.slug, e.target.checked)}
              />
              <span>{s.name}</span>
            </label>
          );
        })}
      </div>
      {none && (
        <p id={warnId} className="staff__warn">
          {NO_SPORT_WARNING}
        </p>
      )}
    </fieldset>
  );
}

/**
 * The one moment a temporary password is visible.
 *
 * It lives only in React state for as long as this card is open: never in
 * storage, a URL or the console. The sign-in link is plain text on purpose;
 * following it from here would leave the page and lose the password.
 */
function Handover({ info, onDone }) {
  const cardRef = useRef(null);
  const boxRef = useRef(null);
  const uid = useId();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);

  const link = `${window.location.origin}/secretary`;
  const message =
    "Energy Cup '27 — your secretary login\n" +
    `Sign in: ${link}\n` +
    `Username: ${info.username}\n` +
    `Temporary password: ${info.password}\n` +
    "You'll be asked to choose your own password the first time you sign in.";

  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  const selectBox = () => {
    const box = boxRef.current;
    if (!box) return false;
    box.focus();
    box.select();
    return true;
  };

  // The box only exists once copying has failed, so it is selected as soon
  // as it appears.
  useEffect(() => {
    if (manual) selectBox();
  }, [manual]);

  const copy = async () => {
    setCopied(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      if (!selectBox()) setManual(true);
    }
  };

  const reset = info.reason === 'reset';

  return (
    <div
      className="staff-card"
      ref={cardRef}
      tabIndex={-1}
      role="region"
      aria-live="polite"
      aria-labelledby={`${uid}-title`}
    >
      <h3 id={`${uid}-title`}>
        {reset ? `New temporary password for ${info.name}` : `Login created for ${info.name}`}
      </h3>

      <dl className="staff-card__facts">
        <div>
          <dt>Name</dt>
          <dd>{info.name}</dd>
        </div>
        <div>
          <dt>Sign in at</dt>
          <dd className="staff-card__mono">{link}</dd>
        </div>
        <div>
          <dt>Username</dt>
          <dd className="staff-card__mono">{info.username}</dd>
        </div>
        <div>
          <dt>Temporary password</dt>
          <dd>
            <code className="staff-card__password">{info.password}</code>
          </dd>
        </div>
      </dl>

      <p className="staff-card__warn">
        <strong>This password is shown only once and cannot be looked up later.</strong> If it is
        lost, use Reset password on their row to issue a new one.
      </p>
      {reset && (
        <p className="staff-card__note">
          Their old password has stopped working and they have been signed out.
        </p>
      )}
      {info.active === false && (
        <p className="staff-card__note">
          This login is suspended. Reactivate it before they try to sign in.
        </p>
      )}
      <p className="staff-card__note">
        Send it to them directly, not in a group chat. They will choose their own password the
        first time they sign in.
      </p>

      {manual && (
        <div className="staff-card__manual">
          <label htmlFor={`${uid}-message`}>
            This browser blocked copying. The message is selected below: press Ctrl+C (⌘C on a Mac)
            to copy it.
          </label>
          <textarea
            id={`${uid}-message`}
            ref={boxRef}
            readOnly
            rows={5}
            value={message}
            onFocus={e => e.target.select()}
          />
        </div>
      )}

      <div className="staff-card__actions">
        <button type="button" className="btn--accent" onClick={copy}>
          {copied ? 'Copied' : 'Copy message'}
        </button>
        <button type="button" className="btn--ghost" onClick={onDone}>
          Done
        </button>
        {copied && <span className="staff-card__copied">Copied to the clipboard.</span>}
      </div>
    </div>
  );
}

function AddForm({ token, onCreated, onRefresh, onUnauthorized }) {
  const uid = useId();
  const [draft, setDraft] = useState(blankDraft);
  // Once the admin types a username themselves, the name stops overwriting it.
  const [ownUsername, setOwnUsername] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);
  const usernameRef = useRef(null);
  const emailRef = useRef(null);

  const update = (field, value) => {
    setDraft(d => ({ ...d, [field]: value }));
    setErrors(x => ({ ...x, [field]: undefined }));
  };

  const changeName = e => {
    const name = e.target.value;
    setDraft(d => ({ ...d, name, username: ownUsername ? d.username : suggestUsername(name) }));
    setErrors(x => ({ ...x, name: undefined, username: ownUsername ? x.username : undefined }));
  };

  const changeUsername = e => {
    const username = e.target.value.toLowerCase();
    // Emptying the box hands it back to the suggestion.
    setOwnUsername(username !== '');
    update('username', username);
  };

  const submit = async e => {
    e.preventDefault();
    const found = validate(draft, { withUsername: true });
    setErrors(found);
    // Focus the first box that needs fixing, in the order they appear.
    const firstBad = [
      [found.name, nameRef],
      [found.username, usernameRef],
      [found.email, emailRef],
    ].find(([message]) => message);
    if (firstBad) {
      firstBad[1].current?.focus();
      return;
    }

    const body = {
      name: draft.name.trim(),
      username: draft.username.trim().toLowerCase(),
      sports: inSportOrder(draft.sports),
    };
    if (draft.designation.trim()) body.designation = draft.designation.trim();
    if (draft.phone.trim()) body.phone = draft.phone.trim();
    if (draft.email.trim()) body.email = draft.email.trim().toLowerCase();

    setBusy(true);
    setError('');
    try {
      const data = await api('/api/admin/secretaries', { method: 'POST', token, body });
      setDraft(blankDraft());
      setOwnUsername(false);
      setErrors({});
      onCreated(
        {
          name: data.secretary?.name || body.name,
          username: data.secretary?.username || body.username,
          password: data.temporaryPassword,
          reason: 'created',
          active: true,
        },
        nameRef.current
      );
    } catch (err) {
      if (authFailed(err, onUnauthorized)) return;
      if (err.status === 409) {
        setErrors(x => ({
          ...x,
          username:
            'That username already exists. If you just created it, it is in the list below: use Reset password there to get a new temporary password.',
        }));
        usernameRef.current?.focus();
        onRefresh();
      } else if (err.status === 0) {
        // A timeout or a dropped connection: the login may have been made
        // anyway, so the list is fetched before anyone presses Create again.
        setError(`${err.message} Check the list below before trying again: the login may already exist.`);
        onRefresh();
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const noSuggestion = !ownUsername && draft.name.trim() !== '' && draft.username.length < 3;
  const usernameHint = ownUsername
    ? '3 to 32 characters: a-z, 0-9, dot, underscore, hyphen.'
    : noSuggestion
      ? 'A username could not be made from this name. Type one: 3 to 32 characters, a-z, 0-9, dot, underscore, hyphen.'
      : 'Suggested from the name; change it if you like. It cannot be changed later. 3 to 32 characters: a-z, 0-9, dot, underscore, hyphen.';

  return (
    <form className="staff__new" onSubmit={submit} noValidate aria-labelledby={`${uid}-title`}>
      <h3 id={`${uid}-title`}>Add a secretary</h3>
      <p className="staff__note">Fields marked * are required.</p>

      <div className="staff__fields">
        <Field
          id={`${uid}-name`}
          label="Name"
          required
          visibility="public"
          inputRef={nameRef}
          value={draft.name}
          onChange={changeName}
          disabled={busy}
          maxLength={MAX.name}
          autoComplete="off"
          error={errors.name}
        />
        <Field
          id={`${uid}-username`}
          label="Username"
          required
          visibility="private"
          inputRef={usernameRef}
          value={draft.username}
          onChange={changeUsername}
          disabled={busy}
          maxLength={MAX.username}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          hint={usernameHint}
          error={errors.username}
        />
        <Field
          id={`${uid}-designation`}
          label="Designation"
          visibility="public"
          value={draft.designation}
          onChange={e => update('designation', e.target.value)}
          disabled={busy}
          placeholder={DEFAULT_DESIGNATION}
          maxLength={MAX.designation}
          autoComplete="off"
        />
        <Field
          id={`${uid}-phone`}
          label="Phone"
          visibility="public"
          type="tel"
          value={draft.phone}
          onChange={e => update('phone', e.target.value)}
          disabled={busy}
          maxLength={MAX.phone}
          autoComplete="off"
        />
        <Field
          id={`${uid}-email`}
          label="Email"
          visibility="private"
          type="email"
          inputRef={emailRef}
          value={draft.email}
          onChange={e => update('email', e.target.value)}
          disabled={busy}
          maxLength={MAX.email}
          autoComplete="off"
          error={errors.email}
        />
      </div>

      <SportsPicker
        idBase={`${uid}-sports`}
        value={draft.sports}
        onChange={v => update('sports', v)}
        disabled={busy}
      />

      {error && (
        <div className="admin-error" role="alert">
          {error}
        </div>
      )}

      <div className="staff__submit">
        <button type="submit" className="btn--accent" disabled={busy}>
          {busy ? 'Creating…' : 'Create login'}
        </button>
      </div>
    </form>
  );
}

function SecretaryRow({ sec, token, onChanged, onHandover, onUnauthorized }) {
  const uid = useId();
  // null while the editor is closed; otherwise the values it opened with
  // (seed) and the ones in the boxes now. Changes are measured against the
  // seed, never against a newer server copy, so a reload that lands while it
  // is open cannot turn a Save into a write-back of old values.
  const [edit, setEdit] = useState(null);
  const [seenSec, setSeenSec] = useState(sec);
  if (sec !== seenSec) {
    setSeenSec(sec);
    // An editor with nothing typed in it follows the fresh copy.
    if (edit && !Object.keys(changesFrom(edit.seed, edit.values)).length) {
      const fresh = seedFrom(sec);
      setEdit({ seed: fresh, values: fresh });
    }
  }
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [rowError, setRowError] = useState('');
  const editButton = useRef(null);
  const nameInput = useRef(null);
  const emailInput = useRef(null);
  const wasOpen = useRef(false);
  const refocus = useRef(null);

  const open = edit !== null;
  const detailId = `${uid}-edit`;
  const dirty = open && Object.keys(changesFrom(edit.seed, edit.values)).length > 0;

  // Opening the editor puts the cursor in it; closing it (Save or Cancel)
  // puts focus back on Edit instead of dropping it to the top of the page.
  useEffect(() => {
    if (open && !wasOpen.current) nameInput.current?.focus();
    if (!open && wasOpen.current) editButton.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // A button that was disabled while its request ran loses focus; give it
  // back once the row is usable again, unless something else took it.
  useEffect(() => {
    if (busy) return;
    const el = refocus.current;
    refocus.current = null;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (el && el.isConnected && lost) el.focus();
  }, [busy]);

  const names = (sec.sports || []).map(slug => SPORT_NAME[slug] || slug);

  const toggleEdit = () => {
    setRowError('');
    if (open) {
      setEdit(null);
      return;
    }
    setErrors({});
    const seed = seedFrom(sec);
    setEdit({ seed, values: seed });
  };

  const updateEdit = (field, value) => {
    setEdit(d => ({ ...d, values: { ...d.values, [field]: value } }));
    setErrors(x => ({ ...x, [field]: undefined }));
  };

  const save = async e => {
    e.preventDefault();
    const found = validate(edit.values, { withUsername: false });
    setErrors(found);
    if (found.name) {
      nameInput.current?.focus();
      return;
    }
    if (found.email) {
      emailInput.current?.focus();
      return;
    }

    const changes = changesFrom(edit.seed, edit.values);
    if (!Object.keys(changes).length) {
      setEdit(null);
      return;
    }

    setBusy(true);
    setRowError('');
    try {
      await api(`/api/admin/secretaries/${sec.id}`, { method: 'PATCH', token, body: changes });
      setEdit(null);
      onChanged();
    } catch (err) {
      if (!authFailed(err, onUnauthorized)) setRowError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async e => {
    const from = e.currentTarget;
    const ok = window.confirm(
      `Reset the password for ${sec.name} (${sec.username})?\n\n` +
        'They will be signed out straight away, their current password will stop working, ' +
        'and they will need the new temporary password to sign in again.'
    );
    if (!ok) return;

    setBusy(true);
    setRowError('');
    try {
      const data = await api(`/api/admin/secretaries/${sec.id}/password`, {
        method: 'POST',
        token,
      });
      onHandover(
        {
          name: sec.name,
          username: sec.username,
          password: data.temporaryPassword,
          reason: 'reset',
          active: sec.active,
        },
        from
      );
      onChanged();
    } catch (err) {
      if (!authFailed(err, onUnauthorized)) setRowError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (active, el) => {
    if (!active) {
      const ok = window.confirm(
        `Suspend ${sec.name} (${sec.username})?\n\n` +
          'They will be signed out at once and taken off the public sport page. ' +
          'You can reactivate the login later.'
      );
      if (!ok) return;
    }

    refocus.current = el;
    setBusy(true);
    setRowError('');
    try {
      await api(`/api/admin/secretaries/${sec.id}`, { method: 'PATCH', token, body: { active } });
      onChanged();
    } catch (err) {
      if (!authFailed(err, onUnauthorized)) setRowError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <tr className={busy ? 'row--busy' : undefined} aria-busy={busy || undefined}>
        <td>
          <div className="staff__who">
            <strong>{sec.name}</strong>
            <div className="muted">{sec.designation || DEFAULT_DESIGNATION}</div>
          </div>
        </td>
        <td className="staff__username">{sec.username}</td>
        <td>
          <div className="staff__sport-list">
            {names.length ? (
              names.join(', ')
            ) : (
              <span className="staff__none">None ticked: this login cannot edit anything</span>
            )}
          </div>
        </td>
        <td>
          <div className="staff__status">
            <span className={`pill ${sec.active ? 'pill--ok' : 'pill--warn'}`}>
              {sec.active ? 'Active' : 'Suspended'}
            </span>
            {sec.mustChangePassword && (
              <span className="pill staff__pill-temp">Temporary password</span>
            )}
          </div>
        </td>
        <td className="staff__when">
          {sec.lastLoginAt ? (
            new Date(sec.lastLoginAt).toLocaleString('en-IN')
          ) : (
            <span className="staff__never">Never</span>
          )}
        </td>
        <td>
          <div className="staff__actions">
            <button
              type="button"
              ref={editButton}
              onClick={toggleEdit}
              disabled={busy}
              aria-expanded={open}
              aria-controls={open ? detailId : undefined}
              aria-label={`Edit ${sec.name}`}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={resetPassword}
              disabled={busy}
              aria-label={`Reset password for ${sec.name}`}
            >
              Reset password
            </button>
            <button
              type="button"
              className="btn--ghost"
              onClick={e => setActive(!sec.active, e.currentTarget)}
              disabled={busy}
              aria-label={`${sec.active ? 'Suspend' : 'Reactivate'} ${sec.name}`}
            >
              {sec.active ? 'Suspend' : 'Reactivate'}
            </button>
          </div>
        </td>
      </tr>

      {rowError && (
        <tr className="row--detail">
          <td colSpan={COLUMNS}>
            <div className="admin-error staff__row-error" role="alert">
              {rowError}
            </div>
          </td>
        </tr>
      )}

      {open && (
        <tr className="row--detail" id={detailId}>
          <td colSpan={COLUMNS}>
            <form
              className="staff-edit"
              onSubmit={save}
              noValidate
              aria-label={`Edit ${sec.name}`}
            >
              <div className="staff__fields">
                <Field
                  id={`${uid}-name`}
                  label="Name"
                  required
                  visibility="public"
                  inputRef={nameInput}
                  value={edit.values.name}
                  onChange={e => updateEdit('name', e.target.value)}
                  maxLength={MAX.name}
                  autoComplete="off"
                  error={errors.name}
                />
                <Field
                  id={`${uid}-designation`}
                  label="Designation"
                  visibility="public"
                  value={edit.values.designation}
                  onChange={e => updateEdit('designation', e.target.value)}
                  placeholder={DEFAULT_DESIGNATION}
                  maxLength={MAX.designation}
                  autoComplete="off"
                />
                <Field
                  id={`${uid}-phone`}
                  label="Phone"
                  visibility="public"
                  type="tel"
                  value={edit.values.phone}
                  onChange={e => updateEdit('phone', e.target.value)}
                  maxLength={MAX.phone}
                  autoComplete="off"
                />
                <Field
                  id={`${uid}-email`}
                  label="Email"
                  visibility="private"
                  type="email"
                  inputRef={emailInput}
                  value={edit.values.email}
                  onChange={e => updateEdit('email', e.target.value)}
                  maxLength={MAX.email}
                  autoComplete="off"
                  error={errors.email}
                />
              </div>

              <p className="staff-edit__user">
                Username <code>{sec.username}</code> cannot be changed.
              </p>

              <SportsPicker
                idBase={`${uid}-sports`}
                value={edit.values.sports}
                onChange={v => updateEdit('sports', v)}
                disabled={busy}
              />

              <div className="staff__submit">
                <button type="submit" className="btn--accent" disabled={busy || !dirty}>
                  {busy ? 'Saving…' : 'Save'}
                </button>
                <button type="button" className="btn--ghost" onClick={toggleEdit} disabled={busy}>
                  Cancel
                </button>
              </div>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * Sports secretary logins.
 *
 * Each secretary gets an account of their own, scoped to the sports ticked
 * for it, so the organiser login never has to leave this desk.
 */
export default function StaffPanel({ token, onUnauthorized }) {
  const uid = useId();
  const [list, setList] = useState([]);
  const [loaded, setLoaded] = useState(false);
  // True from the start: the first request goes out as soon as this mounts.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Newest first. Each card stays until its own Done, so creating logins in a
  // row never throws away a password nobody has copied yet.
  const [handovers, setHandovers] = useState([]);
  const handoverCount = useRef(0);
  const returnTo = useRef(new Map());
  // Only the newest list request may write: an older answer arriving late
  // must not put back a row the admin has just changed.
  const latest = useRef(0);
  const heading = useRef(null);

  const fetchList = useCallback(() => api('/api/admin/secretaries', { token }), [token]);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const data = await fetchList();
      if (id !== latest.current) return;
      setList(data.secretaries || []);
      setLoaded(true);
      setError('');
    } catch (err) {
      if (id !== latest.current || authFailed(err, onUnauthorized)) return;
      setError(err.message);
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [fetchList, onUnauthorized]);

  // The first load. State is only set once the answer arrives, and not at
  // all if the panel has gone (signed out) by then.
  useEffect(() => {
    const id = ++latest.current;
    fetchList()
      .then(data => {
        if (id !== latest.current) return;
        setList(data.secretaries || []);
        setLoaded(true);
        setError('');
      })
      .catch(err => {
        if (id !== latest.current || authFailed(err, onUnauthorized)) return;
        setError(err.message);
      })
      .finally(() => {
        if (id === latest.current) setLoading(false);
      });
    // Gone (signed out) before the answer came: moving the counter on makes
    // that answer stale, so it writes nothing.
    return () => {
      latest.current += 1;
    };
  }, [fetchList, onUnauthorized]);

  const showHandover = (info, from) => {
    handoverCount.current += 1;
    const key = handoverCount.current;
    returnTo.current.set(key, from || null);
    setHandovers(h => [{ ...info, key }, ...h]);
  };

  const dismissHandover = key => {
    const el = returnTo.current.get(key);
    returnTo.current.delete(key);
    setHandovers(h => h.filter(x => x.key !== key));
    // Once the card has gone, back to where the admin was working.
    requestAnimationFrame(() => {
      if (el && el.isConnected && !el.disabled) el.focus();
      else heading.current?.focus();
    });
  };

  const suspended = list.filter(s => !s.active).length;

  return (
    <section className="staff" aria-labelledby={`${uid}-title`}>
      <header className="staff__bar">
        <h2 id={`${uid}-title`} ref={heading} tabIndex={-1}>
          Staff logins
        </h2>
        <div className="staff__bar-actions">
          <button type="button" className="btn--ghost" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <p className="staff__hint staff__intro">
        Each sports secretary gets their own login, limited to the sports ticked for them. Never
        hand out the organiser login: it can change everything on this desk.
      </p>

      {error && (
        <div className="admin-error admin-error--banner" role="alert">
          {error}
        </div>
      )}

      {handovers.map(h => (
        <Handover key={h.key} info={h} onDone={() => dismissHandover(h.key)} />
      ))}

      <AddForm
        token={token}
        onRefresh={load}
        onUnauthorized={onUnauthorized}
        onCreated={(info, from) => {
          showHandover(info, from);
          load();
        }}
      />

      {loaded && list.length > 0 && (
        <p className="staff__count">
          {list.length} login{list.length === 1 ? '' : 's'}
          {suspended > 0 ? `, ${suspended} suspended` : ''}
        </p>
      )}

      <div className="table-wrap">
        <table className="admin-table staff__table">
          <caption className="staff__sr">Secretary logins</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Username</th>
              <th scope="col">Sports</th>
              <th scope="col">Status</th>
              <th scope="col">Last sign-in</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!loaded && (loading || !error) && (
              <tr>
                <td colSpan={COLUMNS} className="empty">
                  Loading secretary logins…
                </td>
              </tr>
            )}
            {!loaded && error && !loading && (
              <tr>
                <td colSpan={COLUMNS} className="empty">
                  The list could not be loaded. Press Refresh to try again.
                </td>
              </tr>
            )}
            {loaded && list.length === 0 && (
              <tr>
                <td colSpan={COLUMNS} className="empty">
                  No secretary logins yet. Add the first one above.
                </td>
              </tr>
            )}
            {list.map(sec => (
              <SecretaryRow
                key={sec.id}
                sec={sec}
                token={token}
                onChanged={load}
                onHandover={showHandover}
                onUnauthorized={onUnauthorized}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
