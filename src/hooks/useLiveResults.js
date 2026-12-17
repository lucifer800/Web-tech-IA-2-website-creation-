import { useEffect, useState } from 'react';
import { API_URL } from '../lib/api';

/** How often the feed is refetched while someone is looking at the page. */
export const POLL_MS = 25000;

/*
 * One poll for the whole app.
 *
 * Both the site-wide result popup and the live results page want this feed.
 * If each called fetch on its own timer, a visitor on the live page would be
 * making two identical requests every 25 seconds — twice the load on a free
 * backend tier for identical data. So the timer and the last response live
 * here at module scope, and components subscribe to them.
 */
let state = { data: null, error: null, loading: true };
const subscribers = new Set();
let timer = null;
let inFlight = false;

function publish(next) {
  state = { ...state, ...next };
  for (const fn of subscribers) fn(state);
}

async function load() {
  // A slow response must not stack up behind the interval.
  if (inFlight) return;
  inFlight = true;
  try {
    const res = await fetch(`${API_URL}/api/results/feed`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Feed returned ${res.status}`);
    publish({ data: await res.json(), error: null, loading: false });
  } catch (err) {
    // Keep showing the last good feed. A dropped poll on a flaky phone
    // connection should not blank a scoreboard someone is reading.
    publish({ error: err.message, loading: false });
  } finally {
    inFlight = false;
  }
}

function startPolling() {
  if (timer) return;
  load();
  timer = setInterval(load, POLL_MS);
}

function stopPolling() {
  clearInterval(timer);
  timer = null;
}

/**
 * Polling a backend nobody is watching wastes the free tier's request budget
 * and the reader's battery, so a hidden tab stops. Coming back refetches at
 * once rather than waiting out the interval, because the first thing someone
 * returning wants to know is whether the score moved.
 */
function handleVisibility() {
  if (document.visibilityState === 'visible') {
    if (subscribers.size > 0) startPolling();
  } else {
    stopPolling();
  }
}

export function useLiveResults() {
  const [local, setLocal] = useState(state);

  useEffect(() => {
    subscribers.add(setLocal);
    setLocal(state);

    if (subscribers.size === 1) {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    if (document.visibilityState === 'visible') startPolling();

    return () => {
      subscribers.delete(setLocal);
      if (subscribers.size === 0) {
        stopPolling();
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

  return local;
}
