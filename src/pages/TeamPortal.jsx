import { useCallback, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { api, teamToken, rupees, ApiError } from '../lib/api';
import './TeamPortal.css';

const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise(resolve => {
    const s = document.createElement('script');
    s.src = RAZORPAY_SRC;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

function Login({ onAuthed }) {
  const [registrationId, setRegistrationId] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { token, team, qr } = await api('/api/team/login', {
        method: 'POST',
        body: { registrationId, email },
      });
      teamToken.set(token);
      onAuthed(token, team, qr);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="team-card team-login" onSubmit={submit}>
      <h2>Team login</h2>
      <p className="team-muted">
        Use the Registration ID from your confirmation email, plus the email address you registered with.
      </p>

      <label htmlFor="team-id">Registration ID</label>
      <input
        id="team-id"
        placeholder="EC27-XXXXXXXX-XXXXXX"
        value={registrationId}
        onChange={e => setRegistrationId(e.target.value)}
        required
      />

      <label htmlFor="team-email">Email address</label>
      <input
        id="team-email"
        type="email"
        value={email}
        onChange={e => setEmail(e.target.value)}
        autoComplete="email"
        required
      />

      {error && <div className="team-error">{error}</div>}

      <button type="submit" className="team-btn team-btn--primary" disabled={busy}>
        {busy ? 'Checking…' : 'View my registration'}
      </button>
    </form>
  );
}

function Dashboard({ team, qr, token, onReload, onSignOut }) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gateway, setGateway] = useState(null);

  useEffect(() => {
    api('/api/payment/config').then(setGateway).catch(() => setGateway({ enabled: false }));
  }, []);

  const due = Math.max(0, (team.totalFee || 0) - (team.amountPaid || 0));

  const resend = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await api('/api/team/resend-verification', { method: 'POST', token });
      setNotice(r.alreadyVerified
        ? 'This email is already verified.'
        : 'Verification email sent — check your inbox.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const pay = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const ok = await loadRazorpay();
      if (!ok) throw new ApiError('Could not load the payment window. Check your connection.', 0);

      const order = await api('/api/payment/order', {
        method: 'POST',
        body: { registrationId: team.registrationId, email: team.email },
      });

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: "Energy Cup '27",
        description: `Registration ${order.registrationId}`,
        prefill: { name: order.name, email: order.email, contact: order.phone },
        theme: { color: '#f26522' },
        handler: async response => {
          try {
            await api('/api/payment/verify', { method: 'POST', body: response });
            setNotice('Payment received. Your receipt is on its way by email.');
            onReload();
          } catch (err) {
            setError(`Payment went through but confirmation failed: ${err.message} The organising team will reconcile it.`);
          }
        },
        modal: { ondismiss: () => setNotice('Payment window closed — nothing was charged.') },
      });

      rzp.on('payment.failed', res => {
        setError(res?.error?.description || 'The payment did not go through.');
      });

      rzp.open();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="team-card">
        <div className="team-head">
          <div>
            <div className="team-id">{team.registrationId}</div>
            <h2>{team.college}</h2>
            <p className="team-muted">{team.city}</p>
          </div>
          <button className="team-btn" onClick={onSignOut}>Sign out</button>
        </div>

        <div className="team-badges">
          <span className={`team-pill ${team.emailVerified ? 'is-ok' : 'is-warn'}`}>
            {team.emailVerified ? 'Email verified' : 'Email not verified'}
          </span>
          <span className={`team-pill ${team.paymentStatus === 'paid' ? 'is-ok' : 'is-warn'}`}>
            Payment: {team.paymentStatus}
          </span>
          {team.checkedIn && <span className="team-pill is-ok">Checked in</span>}
        </div>

        {notice && <div className="team-notice">{notice}</div>}
        {error && <div className="team-error">{error}</div>}

        {!team.emailVerified && (
          <div className="team-action">
            <p>Verify your email so we can treat this entry as confirmed.</p>
            <button className="team-btn" onClick={resend} disabled={busy}>
              {busy ? 'Working…' : 'Resend verification email'}
            </button>
          </div>
        )}
      </div>

      {qr?.dataUrl && (
        <div className="team-card team-pass">
          <div className="team-pass__text">
            <h3>Entry pass</h3>
            <p className="team-muted">
              {team.checkedIn
                ? 'Your contingent is already checked in at the venue.'
                : 'Show this at the registration desk on arrival. It is also on page 2 of your invoice email.'}
            </p>
            <p className="team-pass__id">{team.registrationId}</p>
            <a
              className="team-btn"
              href={qr.dataUrl}
              download={`energy-cup-27-pass-${team.registrationId}.png`}
            >
              Download pass
            </a>
          </div>
          <img
            className="team-pass__qr"
            src={qr.dataUrl}
            alt={`Entry pass QR code for ${team.registrationId}`}
            width="180"
            height="180"
          />
        </div>
      )}

      <div className="team-grid">
        <div className="team-card">
          <h3>Contact</h3>
          <dl className="team-dl">
            <dt>Team lead</dt><dd>{team.leader}</dd>
            {team.designation && <><dt>Role</dt><dd>{team.designation}</dd></>}
            <dt>Email</dt><dd>{team.email}</dd>
            <dt>Phone</dt><dd>{team.phone}</dd>
            <dt>Registered</dt><dd>{new Date(team.createdAt).toLocaleString('en-IN')}</dd>
          </dl>
        </div>

        <div className="team-card">
          <h3>Fees</h3>
          <dl className="team-dl">
            <dt>Total billed</dt><dd>{rupees(team.totalFee)}</dd>
            <dt>Discount applied</dt><dd>{rupees(team.discount)}</dd>
            <dt>Accommodation</dt><dd>{team.accommodation || 0} night(s)</dd>
            <dt>Paid so far</dt><dd>{rupees(team.amountPaid)}</dd>
            <dt>Still due</dt><dd><strong>{rupees(due)}</strong></dd>
          </dl>

          {due > 0 && gateway?.enabled && (
            <button className="team-btn team-btn--primary" onClick={pay} disabled={busy}>
              {busy ? 'Opening…' : `Pay ${rupees(due)} now`}
            </button>
          )}
          {due > 0 && gateway && !gateway.enabled && (
            <p className="team-muted team-offline">
              Online payment is not switched on yet. Pay by bank transfer and the organising team
              will mark it received — email sportscomm@pdeu.ac.in for the account details.
            </p>
          )}
          {due === 0 && <p className="team-muted">Nothing outstanding. See you at PDEU.</p>}
        </div>
      </div>

      <div className="team-card">
        <h3>Sports entered ({team.sports?.length || 0})</h3>
        <div className="team-sports">
          {(team.sports || []).map(s => (
            <div key={s.slug} className="team-sport">
              <div className="team-sport__name">{s.name}</div>
              <div className="team-muted">Squad of {s.squad ?? '—'} · {rupees(s.fee)}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export default function TeamPortal() {
  const [token, setToken] = useState(teamToken.get());
  const [team, setTeam] = useState(null);
  const [qr, setQr] = useState(null);
  const [loading, setLoading] = useState(!!teamToken.get());
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const { team: t, qr: q } = await api('/api/team/me', { token });
      setTeam(t);
      setQr(q || null);
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        teamToken.clear();
        setToken(null);
        setTeam(null);
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const signOut = () => {
    teamToken.clear();
    setToken(null);
    setTeam(null);
  };

  return (
    <>
      <Navbar />
      <div className="team-page">
        <div className="team-wrap">
          <header className="team-header">
            <h1>Team <span>portal</span></h1>
            <p>Check your entry, verify your email and settle the registration fee.</p>
          </header>

          {!token && (
            <Login
              onAuthed={(t, data, q) => {
                setToken(t);
                setTeam(data);
                setQr(q || null);
                setLoading(false);
              }}
            />
          )}

          {token && loading && !team && (
            <div className="team-card team-muted">
              Loading your registration… the server may take up to a minute to wake up.
            </div>
          )}

          {token && error && !team && (
            <div className="team-card">
              <div className="team-error">{error}</div>
              <div className="team-head">
                <button className="team-btn" onClick={load}>Try again</button>
                <button className="team-btn" onClick={signOut}>Use a different ID</button>
              </div>
            </div>
          )}

          {token && team && (
            <Dashboard team={team} qr={qr} token={token} onReload={load} onSignOut={signOut} />
          )}

          <p className="team-foot team-muted">
            Trouble signing in? Email sportscomm@pdeu.ac.in with your college name.
          </p>
        </div>
      </div>
    </>
  );
}
