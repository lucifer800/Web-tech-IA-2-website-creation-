import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import jsQR from 'jsqr';
import { api, adminToken, rupees } from '../lib/api';
import './CheckIn.css';

// How long a result stays on screen before the scanner will accept the same
// code again. Without this one steady hand at the gate fires it every frame.
const RESCAN_DELAY = 2500;

export default function CheckIn() {
  const [token] = useState(() => adminToken.get());
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [stats, setStats] = useState(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const lastRef = useRef({ code: '', at: 0 });
  const busyRef = useRef(false);

  const loadStats = useCallback(async () => {
    if (!token) return;
    try {
      const data = await api('/api/admin/stats', { token });
      setStats(data.totals);
    } catch {
      /* the counter is a nicety; a failure here must not block the gate */
    }
  }, [token]);

  useEffect(() => { loadStats(); }, [loadStats]);

  const submitCode = useCallback(async code => {
    const clean = String(code || '').trim();
    if (!clean || busyRef.current) return;

    // Ignore the same code re-read moments later.
    const now = Date.now();
    if (clean === lastRef.current.code && now - lastRef.current.at < RESCAN_DELAY) return;
    lastRef.current = { code: clean, at: now };

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/admin/checkin', {
        method: 'POST',
        body: { code: clean },
        token,
      });
      setResult(data);
      loadStats();
    } catch (err) {
      setResult(null);
      setError(err.message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [token, loadStats]);

  // Scan loop: runs only while the camera is on, and is torn down with it.
  useEffect(() => {
    if (!cameraOn) return undefined;
    let frame = 0;

    const scan = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w && h) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, w, h);
          const image = ctx.getImageData(0, 0, w, h);
          const found = jsQR(image.data, w, h, { inversionAttempts: 'dontInvert' });
          if (found?.data) submitCode(found.data);
        }
      }
      frame = requestAnimationFrame(scan);
    };

    frame = requestAnimationFrame(scan);
    return () => cancelAnimationFrame(frame);
  }, [cameraOn, submitCode]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('This browser cannot open a camera. Type the ID instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch (err) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission was refused. Allow it in the address bar, or type the ID instead.'
          : 'Could not open the camera. Type the ID instead.'
      );
    }
  }, []);

  // Release the camera when the page goes away.
  useEffect(() => stopCamera, [stopCamera]);

  if (!token) {
    return (
      <div className="checkin checkin--gate">
        <div className="checkin__card">
          <h1>Gate <span>check-in</span></h1>
          <p>Sign in as an organiser first.</p>
          <Link className="checkin__btn" to="/admin">Go to organiser login →</Link>
        </div>
      </div>
    );
  }

  const team = result?.team;
  const unpaid = team && team.paymentStatus !== 'paid';

  return (
    <div className="checkin">
      <header className="checkin__head">
        <div>
          <h1>Gate <span>check-in</span></h1>
          <p>Energy Cup '27 · PDEU Gandhinagar</p>
        </div>
        {stats && (
          <div className="checkin__count">
            <strong>{stats.checkedIn}</strong>
            <span>of {stats.registrations} arrived</span>
          </div>
        )}
      </header>

      <div className="checkin__grid">
        <section className="checkin__scanner">
          <div className={`checkin__video ${cameraOn ? 'is-live' : ''}`}>
            <video ref={videoRef} playsInline muted />
            <canvas ref={canvasRef} hidden />
            {!cameraOn && (
              <div className="checkin__videoIdle">
                <p>Camera is off</p>
                <button type="button" className="checkin__btn" onClick={startCamera}>
                  Start scanning
                </button>
              </div>
            )}
            {cameraOn && <div className="checkin__reticle" aria-hidden="true" />}
          </div>

          {cameraOn && (
            <button type="button" className="checkin__btn checkin__btn--ghost" onClick={stopCamera}>
              Stop camera
            </button>
          )}
          {cameraError && <p className="checkin__warn">{cameraError}</p>}

          <form
            className="checkin__manual"
            onSubmit={e => {
              e.preventDefault();
              submitCode(manual);
              setManual('');
            }}
          >
            <label htmlFor="checkin-manual">Or type the registration ID</label>
            <div className="checkin__manualRow">
              <input
                id="checkin-manual"
                value={manual}
                onChange={e => setManual(e.target.value)}
                placeholder="EC27-XXXXXXXX-XXXXXX"
                autoComplete="off"
                spellCheck="false"
              />
              <button type="submit" className="checkin__btn" disabled={busy || !manual.trim()}>
                {busy ? 'Checking…' : 'Check in'}
              </button>
            </div>
          </form>
        </section>

        <section className="checkin__result" aria-live="polite">
          {error && (
            <div className="checkin__panel checkin__panel--bad">
              <h2>Not found</h2>
              <p>{error}</p>
            </div>
          )}

          {!error && !team && (
            <div className="checkin__panel checkin__panel--idle">
              <h2>Ready</h2>
              <p>Point the camera at the QR on the team's entry pass.</p>
            </div>
          )}

          {team && (
            <div
              className={`checkin__panel ${
                result.alreadyCheckedIn ? 'checkin__panel--warn' : 'checkin__panel--good'
              }`}
            >
              <h2>{result.alreadyCheckedIn ? 'Already checked in' : 'Checked in'}</h2>
              <p className="checkin__college">{team.college}</p>
              <p className="checkin__city">{team.city}</p>

              {unpaid && (
                <p className="checkin__flag">
                  Payment is {team.paymentStatus} — {rupees(team.amountPaid)} of{' '}
                  {rupees(team.totalFee)} received. Collect the balance before admitting.
                </p>
              )}
              {result.manual && (
                <p className="checkin__note">Entered by hand, not scanned.</p>
              )}

              <dl className="checkin__facts">
                <div><dt>Registration</dt><dd className="mono">{team.registrationId}</dd></div>
                <div><dt>Leader</dt><dd>{team.leader}</dd></div>
                <div><dt>Phone</dt><dd className="mono">{team.phone}</dd></div>
                <div>
                  <dt>Accommodation</dt>
                  <dd>{team.accommodation ? `${team.accommodation} person(s)` : 'None'}</dd>
                </div>
              </dl>

              <ul className="checkin__sports">
                {(team.sports || []).map(s => (
                  <li key={s.name}>
                    {s.name}
                    {s.squad ? <span> · {s.squad}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <footer className="checkin__foot">
        <Link to="/admin">← Back to dashboard</Link>
      </footer>
    </div>
  );
}
