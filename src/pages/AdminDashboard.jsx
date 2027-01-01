import { useCallback, useEffect, useState } from 'react';
import { api, adminToken, download, rupees, ApiError } from '../lib/api';
import MatchesPanel from '../components/admin/MatchesPanel';
import StaffPanel from '../components/admin/StaffPanel';
import AuditPanel from '../components/admin/AuditPanel';
import './AdminDashboard.css';

const STATUSES = ['unpaid', 'pending', 'paid', 'refunded', 'failed'];

function LoginForm({ onAuthed }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { token } = await api('/api/admin/login', {
        method: 'POST',
        body: { username, password },
      });
      adminToken.set(token);
      onAuthed(token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-login">
      <form className="admin-login__card" onSubmit={submit}>
        <h1>Organiser <span>login</span></h1>
        <p>Energy Cup '27 registration desk</p>

        <label htmlFor="admin-user">Username</label>
        <input
          id="admin-user"
          value={username}
          onChange={e => setUsername(e.target.value)}
          autoComplete="username"
          required
        />

        <label htmlFor="admin-pass">Password</label>
        <input
          id="admin-pass"
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />

        {error && <div className="admin-error">{error}</div>}

        <button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

function StatCard({ label, value, tone }) {
  return (
    <div className={`stat-card ${tone ? `stat-card--${tone}` : ''}`}>
      <div className="stat-card__value">{value}</div>
      <div className="stat-card__label">{label}</div>
    </div>
  );
}

function Row({ reg, token, onChanged }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rowError, setRowError] = useState('');

  const patch = async payload => {
    setBusy(true);
    setRowError('');
    try {
      await api(`/api/admin/registrations/${reg.registrationId}`, {
        method: 'PATCH',
        body: payload,
        token,
      });
      onChanged();
    } catch (err) {
      setRowError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <tr className={busy ? 'row--busy' : ''}>
        <td>
          <button className="linkish" onClick={() => setOpen(o => !o)}>
            {reg.registrationId}
          </button>
        </td>
        <td>
          <strong>{reg.college}</strong>
          <div className="muted">{reg.city}</div>
        </td>
        <td>
          {reg.leader}
          <div className="muted">{reg.email}</div>
        </td>
        <td className="num">{(reg.selectedSports || []).length}</td>
        <td className="num">{rupees(reg.totalFee)}</td>
        <td>
          <select
            value={reg.paymentStatus || 'unpaid'}
            disabled={busy}
            onChange={e => patch({ paymentStatus: e.target.value })}
          >
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </td>
        <td>
          <span className={`pill ${reg.emailVerified ? 'pill--ok' : 'pill--warn'}`}>
            {reg.emailVerified ? 'verified' : 'unverified'}
          </span>
        </td>
        <td>
          <label className="check">
            <input
              type="checkbox"
              checked={!!reg.checkedIn}
              disabled={busy}
              onChange={e => patch({ checkedIn: e.target.checked })}
            />
            <span>in</span>
          </label>
        </td>
      </tr>
      {rowError && (
        <tr className="row--detail"><td colSpan={8}><div className="admin-error">{rowError}</div></td></tr>
      )}
      {open && (
        <tr className="row--detail">
          <td colSpan={8}>
            <div className="detail">
              <div>
                <h4>Contact</h4>
                <p>{reg.leader}{reg.designation ? ` · ${reg.designation}` : ''}</p>
                <p>{reg.email}</p>
                <p>{reg.phone}</p>
              </div>
              <div>
                <h4>Squads</h4>
                <ul>
                  {Object.entries(reg.squads || {}).map(([slug, n]) => (
                    <li key={slug}>{slug}: {n}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Money</h4>
                <p>Billed {rupees(reg.totalFee)} · discount {rupees(reg.discount)}</p>
                <p>Paid {rupees(reg.amountPaid)}</p>
                <p>Accommodation: {reg.accommodation || 0} nights</p>
                {reg.razorpayPaymentId && <p className="muted">ref {reg.razorpayPaymentId}</p>}
              </div>
              <div>
                <h4>Dates</h4>
                <p>Registered {new Date(reg.createdAt).toLocaleString('en-IN')}</p>
                {reg.paidAt && <p>Paid {new Date(reg.paidAt).toLocaleString('en-IN')}</p>}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export default function AdminDashboard() {
  const [token, setToken] = useState(adminToken.get());
  const [stats, setStats] = useState(null);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: '50' });
      if (search) params.set('search', search);
      if (status) params.set('paymentStatus', status);

      const [s, list] = await Promise.all([
        api('/api/admin/stats', { token }),
        api(`/api/admin/registrations?${params}`, { token }),
      ]);
      setStats(s);
      setRows(list.registrations);
      setTotal(list.total);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        adminToken.clear();
        setToken(null);
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [token, page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  if (!token) return <LoginForm onAuthed={setToken} />;

  const signOut = () => { adminToken.clear(); setToken(null); };

  const exportCsv = async () => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (status) params.set('paymentStatus', status);
    try {
      await download(
        `/api/admin/registrations.csv?${params}`,
        token,
        `energy-cup-27-registrations-${new Date().toISOString().slice(0, 10)}.csv`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const t = stats?.totals;
  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <div className="admin">
      <header className="admin__bar">
        <div>
          <h1>Energy Cup '27 <span>control desk</span></h1>
          <p>{total} registration{total === 1 ? '' : 's'} matching the current filter</p>
        </div>
        <div className="admin__bar-actions">
          <button onClick={load} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button>
          <button className="btn--accent" onClick={exportCsv}>Export CSV</button>
          <button className="btn--ghost" onClick={signOut}>Sign out</button>
        </div>
      </header>

      {error && <div className="admin-error admin-error--banner">{error}</div>}

      {t && (
        <section className="stat-grid">
          <StatCard label="Registrations" value={t.registrations} />
          <StatCard label="Paid" value={t.paid} tone="ok" />
          <StatCard label="Unpaid" value={t.unpaid} tone="warn" />
          <StatCard label="Email verified" value={t.verified} />
          <StatCard label="Collected" value={rupees(t.revenueCollected)} tone="ok" />
          <StatCard label="Billed" value={rupees(t.revenueBilled)} />
        </section>
      )}

      {stats?.sports && (
        <section className="capacity">
          <h2>Capacity by sport</h2>
          <div className="capacity__grid">
            {stats.sports.map(s => (
              <div key={s.slug} className={`cap ${s.spotsLeft === 0 ? 'cap--full' : ''}`}>
                <div className="cap__name">{s.name}</div>
                <div className="cap__bar">
                  <span style={{ width: `${Math.min(100, (s.teams / s.capacity) * 100)}%` }} />
                </div>
                <div className="cap__meta">
                  {s.teams}/{s.capacity}
                  {s.spotsLeft === 0 ? <strong> FULL</strong> : ` · ${s.spotsLeft} left`}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="filters">
        <input
          placeholder="Search college, leader, email or ID…"
          value={search}
          onChange={e => { setPage(1); setSearch(e.target.value); }}
        />
        <select value={status} onChange={e => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All payment statuses</option>
          {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </section>

      <div className="table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ID</th><th>College</th><th>Team lead</th><th>Sports</th>
              <th>Fee</th><th>Payment</th><th>Email</th><th>Check-in</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <Row key={r.registrationId} reg={r} token={token} onChanged={load} />
            ))}
            {!rows.length && !loading && (
              <tr><td colSpan={8} className="empty">No registrations match this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {total > 50 && (
        <div className="pager">
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</button>
        </div>
      )}

      <MatchesPanel token={token} />

      <StaffPanel token={token} onUnauthorized={signOut} />

      <AuditPanel token={token} />
    </div>
  );
}
