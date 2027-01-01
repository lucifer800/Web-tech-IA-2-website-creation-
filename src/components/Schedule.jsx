import { useCallback, useEffect, useState } from 'react';
import { dayLabels, fixtures as provisionalFixtures, sportOptions } from '../data/fixtures';
import { clock, dayStamp, fixtureLabel, openingDay, statusOf } from '../lib/schedule';
import { api } from '../lib/api';
import './Schedule.css';

const ALL = 'All sports';

function Schedule() {
  // null until the first answer, and it stays null only while no answer has
  // ever arrived: unknown is not the same as empty.
  const [live, setLive] = useState(null);
  // The day the visitor chose, held as its date rather than its position.
  // An index silently points at a different day if the list is reshaped --
  // cancel the opening day and "Day 3" keeps its label while showing the 12th.
  const [pickedDay, setPickedDay] = useState(null);
  const [activeSport, setActiveSport] = useState(ALL);
  // Shown only once a draw has been on screen and a refresh then failed.
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api('/api/results/schedule');
      setLive(data);
      setStale(false);
    } catch {
      // Deliberately does NOT clear what is already on screen. Replacing a
      // published draw with the provisional list would put hard-coded times
      // and venues under the words "final draw", which is how somebody ends
      // up at the wrong ground. A failed refresh means the page is out of
      // date, not that the tournament reverted to a guess.
      setLive(prev => {
        if (prev && prev.total > 0) setStale(true);
        return prev;
      });
    }
  }, []);

  useEffect(() => {
    load();
    // Refreshed when the tab comes back, not on a timer: this grid changes
    // when an organiser edits it, and a poll on the busiest page costs the
    // free backend tier more than it is worth. Live scores have their own page.
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const isLive = Boolean(live && live.total > 0);

  // Both paths are described the same way -- a label, a printed date, and the
  // day key that decides which tab opens -- so nothing below has to care which
  // of the two it is rendering.
  const days = isLive
    ? live.days.map(d => ({ label: `Day ${d.number}`, date: dayStamp(d.date), key: d.date }))
    : dayLabels;

  const keys = days.map(d => d.key);
  // A picked day that no longer exists falls back to the day this would have
  // opened on, rather than to whatever now sits at the old index.
  const picked = pickedDay ? keys.indexOf(pickedDay) : -1;
  const dayIndex = picked === -1 ? openingDay(keys) : picked;

  const rows = isLive
    ? (live.days[dayIndex]?.fixtures || []).map(f => ({
        key: f.id,
        time: clock(f.startsAt),
        sport: f.sportName,
        match: fixtureLabel(f),
        venue: f.venue || '—',
        status: statusOf(f),
      }))
    : (provisionalFixtures[dayIndex] || []).map((f, i) => ({
        key: `p${i}`,
        time: f.time,
        sport: f.sport,
        match: f.match,
        venue: f.venue,
        status: { text: 'Upcoming', mod: '' },
      }));

  const sports = isLive ? [ALL, ...live.sports] : sportOptions;

  // The sport list changes under the selection when the real draw arrives: the
  // provisional list offers Ceremony and all fourteen sports, the published one
  // offers only what has a fixture. Derived, not stored, so a filter can never
  // be applied that the dropdown is not also showing.
  const sport = sports.includes(activeSport) ? activeSport : ALL;
  const filtered = sport === ALL ? rows : rows.filter(r => r.sport === sport);

  return (
    <section id="schedule" className="schedule">
      <div className="schedule__header">
        <div>
          <div className="schedule__label">02 — FIXTURES</div>
          <h2 className="schedule__title">What's on</h2>
          <p className="schedule__subtitle">
            {isLive
              ? 'The published draw. Results appear here as they are confirmed.'
              : 'Provisional fixtures — final draw published after registrations close.'}
          </p>
          {stale && (
            <p className="schedule__stale">
              Couldn't refresh just now — showing the draw as it last loaded.
            </p>
          )}
        </div>
        <div className="schedule__actions">
          <select
            className="schedule__select"
            value={sport}
            onChange={e => setActiveSport(e.target.value)}
            aria-label="Filter fixtures by sport"
          >
            {sports.map(opt => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
          <a href="#" className="schedule__pdf">↓ PDF schedule</a>
        </div>
      </div>

      <div className="schedule__days">
        {days.map((d, i) => (
          <button
            key={d.key || d.label}
            className={`schedule__day ${dayIndex === i ? 'schedule__day--active' : ''}`}
            onClick={() => setPickedDay(d.key)}
            aria-pressed={dayIndex === i}
          >
            <div className="schedule__day-label">{d.label}</div>
            <div className="schedule__day-date">{d.date}</div>
          </button>
        ))}
      </div>

      <div className="schedule__table-wrap">
        <div className="schedule__table">
          <div className="schedule__row schedule__row--header">
            <span>TIME</span>
            <span>SPORT</span>
            <span>FIXTURE</span>
            <span>VENUE</span>
            <span className="schedule__cell--right">STATUS</span>
          </div>

          {filtered.map(r => (
            <div key={r.key} className="schedule__row schedule__row--data">
              <span className="schedule__time">{r.time}</span>
              <span className="schedule__sport">{r.sport}</span>
              <span className="schedule__match">{r.match}</span>
              <span className="schedule__venue">{r.venue}</span>
              <span className={`schedule__status ${r.status.mod}`}>{r.status.text}</span>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="schedule__empty">
              No fixtures for this sport on this day.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default Schedule;
