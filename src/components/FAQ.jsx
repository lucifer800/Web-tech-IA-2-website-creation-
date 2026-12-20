import { useState } from 'react';
import { faqs, reach } from '../data/faq';
import { venue, mapEmbedUrl, directionsUrl } from '../data/venue';
import './FAQ.css';

function FAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  const toggle = (i) => setOpenIndex(openIndex === i ? -1 : i);

  return (
    <section id="faq" className="faq">
      <div className="faq__grid">
        <div>
          <div className="faq__label">06 — BEFORE YOU ARRIVE</div>
          <h2 className="faq__title">Questions</h2>
          <div className="faq__list">
            {faqs.map((f, i) => (
              <div key={i} className="faq__item">
                <button className="faq__question" onClick={() => toggle(i)}>
                  {f.q}
                  <span className="faq__icon">{openIndex === i ? '–' : '+'}</span>
                </button>
                {openIndex === i && (
                  <p className="faq__answer">{f.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="faq__sidebar">
          <div className="faq__map">
            {/* Satellite view, so a contingent arriving by bus can read the
                grounds and gates rather than a flat street map. Lazy, because
                it is well below the fold and an eager Google embed is heavier
                than everything else on this page put together. */}
            <iframe
              className="faq__map-frame"
              src={mapEmbedUrl}
              title={`Satellite map of ${venue.placeName}, Raisan, Gandhinagar`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
          <div className="faq__map-actions">
            <span className="faq__map-tag">{venue.placeName} · RAISAN, GANDHINAGAR</span>
            {/* An iframe cannot hand off to the Maps app, which is what a
                visitor on a phone actually wants. */}
            <a
              className="faq__map-link"
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Directions ↗
            </a>
          </div>
          <div className="faq__reach">
            {reach.map(r => (
              <div key={r.mode} className="faq__reach-card">
                <div className="faq__reach-mode">{r.mode}</div>
                <div className="faq__reach-place">{r.place}</div>
                <div className="faq__reach-dist">{r.dist}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export default FAQ;
