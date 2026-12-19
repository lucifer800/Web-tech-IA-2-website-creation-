/**
 * Where the fest happens. One place to change it, since the venue shows up in
 * the FAQ map, the footer address and the page descriptions.
 */

export const venue = {
  name: 'Pandit Deendayal Energy University',
  shortName: 'PDEU',
  addressLines: [
    'Sports Committee, OSAIL',
    'Pandit Deendayal Energy University',
    'Raisan, Gandhinagar, Gujarat',
  ],

  /**
   * What Google is asked to find. A place query rather than a bare coordinate:
   * Google resolves the campus itself, which is more accurate than a latitude
   * and longitude typed in by hand, and it survives the pin being nudged.
   */
  mapsQuery: 'Pandit Deendayal Energy University, Raisan, Gandhinagar',

  /**
   * Campus centre, from the university's Wikipedia entry — NOT a survey of the
   * sports complex itself. Published campus coordinates disagree by a few
   * hundred metres, and nothing available here resolves the sports ground on
   * its own, so this is deliberately labelled for what it is.
   *
   * To pin the sports complex exactly: open Google Maps, right-click the spot,
   * and click the coordinates at the top of the menu to copy them. Paste them
   * here and set `usePreciseCoords` to true. The map, the link and the
   * directions all follow it.
   */
  coords: { lat: 23.1571, lng: 72.664 },
  usePreciseCoords: false,
};

const ZOOM = 16;

const target = venue.usePreciseCoords
  ? `${venue.coords.lat},${venue.coords.lng}`
  : venue.mapsQuery;

/**
 * The keyless embed. `t=h` is Google's hybrid view — the satellite image with
 * road and building labels kept on, which reads better than bare satellite for
 * someone trying to find a gate. Google redirects this to its canonical
 * /maps/embed URL by itself, so there is no hand-built `pb` string here to rot.
 */
export const mapEmbedUrl =
  `https://maps.google.com/maps?q=${encodeURIComponent(target)}&z=${ZOOM}&t=h&output=embed`;

/** Opens the real Google Maps app on a phone, which an iframe cannot do. */
export const mapLinkUrl =
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`;

/** Turn-by-turn from wherever the visitor is. */
export const directionsUrl =
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`;
