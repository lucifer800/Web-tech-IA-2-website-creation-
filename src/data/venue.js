/**
 * Where the fest happens. One place to change it, since the venue shows up in
 * the FAQ map, the footer address and the page descriptions.
 */

export const venue = {
  name: 'Pandit Deendayal Energy University',
  shortName: 'PDEU',
  placeName: 'PDEU Sports Complex',
  addressLines: [
    'Sports Committee, OSAIL',
    'Pandit Deendayal Energy University',
    'Raisan, Gandhinagar, Gujarat',
  ],

  /** Fallback if the coordinates below are ever switched off. */
  mapsQuery: 'PDEU Sports Complex, Raisan, Gandhinagar',

  /**
   * The sports complex itself, not the campus centre.
   *
   * Taken from the place pin in Google's own URL — the `!3d`/`!4d` pair, which
   * is what Google records for "PDEU Sports Complex". Deliberately NOT the
   * `@...` pair in the same link: that is only where the viewport happened to
   * be centred, and it sits about 240 m west of the actual ground.
   */
  coords: { lat: 23.1551564, lng: 72.6699394 },
  usePreciseCoords: true,
};

/** 17 frames the complex. Lower and it is lost in the campus. */
const ZOOM = 17;

const target = venue.usePreciseCoords
  ? `${venue.coords.lat},${venue.coords.lng}`
  : venue.mapsQuery;

/**
 * The keyless embed. `t=h` is Google's hybrid view — the satellite image with
 * road and building labels kept on, which reads better than bare satellite for
 * someone trying to find a gate. Google redirects this to its canonical
 * /maps/embed URL by itself, so there is no hand-built `pb` string here to rot.
 *
 * Google discards any `(Label)` passed with a coordinate, so the pin is
 * unnamed on the map; the caption beside it carries the name instead.
 */
export const mapEmbedUrl =
  `https://maps.google.com/maps?q=${encodeURIComponent(target)}&z=${ZOOM}&t=h&output=embed`;

/** Opens the real Google Maps app on a phone, which an iframe cannot do. */
export const mapLinkUrl =
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`;

/** Turn-by-turn from wherever the visitor is. */
export const directionsUrl =
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`;
