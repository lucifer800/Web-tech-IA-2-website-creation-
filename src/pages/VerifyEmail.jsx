import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { api } from '../lib/api';
import './TeamPortal.css';

export default function VerifyEmail() {
  const { token } = useParams();
  const [state, setState] = useState({ status: 'checking' });
  const ran = useRef(false);

  useEffect(() => {
    // Verification consumes the token, so never fire it twice.
    if (ran.current) return;
    ran.current = true;

    api(`/api/verify/${token}`)
      .then(data => setState({ status: 'ok', data }))
      .catch(err => setState({ status: 'error', message: err.message }));
  }, [token]);

  return (
    <>
      <Navbar />
      <div className="team-page">
        <div className="team-wrap">
          <header className="team-header">
            <h1>Email <span>verification</span></h1>
          </header>

          <div className="team-card">
            {state.status === 'checking' && (
              <p className="team-muted">
                Verifying your email… the server may take up to a minute to wake up.
              </p>
            )}

            {state.status === 'ok' && (
              <>
                <h2>{state.data.alreadyVerified ? 'Already verified' : 'Email verified'}</h2>
                <p className="team-muted" style={{ marginTop: '0.6rem' }}>
                  {state.data.alreadyVerified
                    ? 'This address was confirmed earlier — nothing more to do.'
                    : 'Thanks. Your registration is now confirmed.'}
                </p>
                <div className="team-badges">
                  <span className="team-pill is-ok">{state.data.registrationId}</span>
                </div>
                {state.data.college && (
                  <p className="team-muted" style={{ marginTop: '0.8rem' }}>{state.data.college}</p>
                )}
                <Link
                  className="team-btn team-btn--primary"
                  to="/team"
                  style={{ display: 'inline-block', textDecoration: 'none' }}
                >
                  Open my team portal
                </Link>
              </>
            )}

            {state.status === 'error' && (
              <>
                <h2>Could not verify</h2>
                <div className="team-error">{state.message}</div>
                <p className="team-muted">
                  Verification links expire after 7 days and can only be used once.
                  Sign in to the team portal to send yourself a fresh one.
                </p>
                <Link
                  className="team-btn"
                  to="/team"
                  style={{ display: 'inline-block', textDecoration: 'none', marginTop: '0.8rem' }}
                >
                  Go to team portal
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
