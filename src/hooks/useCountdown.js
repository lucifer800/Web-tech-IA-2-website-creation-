import { useState, useEffect } from 'react';

const TARGET = new Date('2027-02-08T08:00:00+05:30').getTime();

function pad(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

/**
 * Countdown to the opening ceremony.
 *
 * The first render deliberately produces "--" rather than the current time.
 * These routes are pre-rendered at build time, so seeding state with
 * Date.now() baked the build machine's clock into the HTML; the browser then
 * rendered a different number and hydration failed with a text mismatch,
 * taking the whole page's interactivity down with it.
 *
 * Returning a constant makes the server and the client agree on render one.
 * The real digits arrive on the first effect, a frame later.
 */
export default function useCountdown() {
  const [now, setNow] = useState(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (now === null) {
    return [
      { value: '--', label: 'DAYS' },
      { value: '--', label: 'HRS' },
      { value: '--', label: 'MIN' },
      { value: '--', label: 'SEC' },
    ];
  }

  const diff = Math.max(0, (TARGET - now) / 1000);

  return [
    { value: pad(diff / 86400), label: 'DAYS' },
    { value: pad((diff % 86400) / 3600), label: 'HRS' },
    { value: pad((diff % 3600) / 60), label: 'MIN' },
    { value: pad(diff % 60), label: 'SEC' },
  ];
}
