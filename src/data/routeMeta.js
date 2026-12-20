import { sports } from './sports';

export const SITE_URL = 'https://abcdefghijklmnop-beige.vercel.app';

/**
 * Per-route metadata, in one place because it is needed twice: the pages read
 * it at runtime through useDocumentMeta, and scripts/prerender.js bakes the
 * same values into each route's static HTML at build time.
 *
 * Keeping one copy is the point. Two copies drift, and the drift is invisible
 * until a crawler reports the wrong title.
 */
export const routeMeta = {
  '/': {
    title: "Energy Cup '27 | PDEU Inter-University Sports Fest",
    description:
      "Energy Cup '27 runs 8-14 February 2027 at PDEU, Gandhinagar. Fourteen sports, fixtures, standings and registration for university contingents across India.",
  },
  '/register': {
    title: "Register Your University | Energy Cup '27 at PDEU",
    description:
      "Register your college contingent for Energy Cup '27 at PDEU, Gandhinagar, 8-14 February 2027. Pick your sports, add your squad and confirm your entry online.",
  },
  '/pdeu-sports': {
    title: 'PDEU Sports | Teams, Fixtures and Tournaments in Gandhinagar',
    description:
      'The official home of PDEU sports: university teams, fixtures, results and tournaments from Pandit Deendayal Energy University, Gandhinagar, host of the Energy Cup.',
  },
  '/live': {
    title: "Live Scores and Medal Tally | Energy Cup '27",
    description:
      "Live scores, match results, tournament brackets, upcoming fixtures and the university medal tally from Energy Cup '27 at PDEU, Gandhinagar, 8-14 February 2027.",
  },
};

/**
 * One entry per sport, generated rather than typed out fourteen times.
 *
 * These are the pages a search for "kabaddi tournament Gandhinagar" should
 * find, so each gets its own title and description and is pre-rendered like
 * any other public route.
 */
for (const sport of sports) {
  routeMeta[`/sports/${sport.slug}`] = {
    title: `${sport.name} | Energy Cup '27 at PDEU, Gandhinagar`,
    description:
      `${sport.name} at Energy Cup '27, PDEU Gandhinagar, 8-14 February 2027: ` +
      `fixtures, live scores, standings, format, rules, entry fees and the ` +
      `sports secretary to contact.`,
  };
}

/** Routes worth pre-rendering: public content, not token-gated screens. */
export const PRERENDER_ROUTES = Object.keys(routeMeta);
