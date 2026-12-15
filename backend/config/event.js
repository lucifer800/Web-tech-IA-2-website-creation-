// Single source of truth for fees, squad sizes and capacity.
// The frontend mirrors this list for display; the server is authoritative for money.

const SPORTS = [
  { slug: 'cricket', name: 'Cricket', fee: 3000, squad: 16, capacity: 16 },
  { slug: 'football', name: 'Football', fee: 3500, squad: 18, capacity: 16 },
  { slug: 'athletics', name: 'Athletics', fee: 1500, squad: 12, capacity: 40 },
  { slug: 'kabaddi', name: 'Kabaddi', fee: 2000, squad: 12, capacity: 16 },
  { slug: 'tug-of-war', name: 'Tug of War', fee: 1500, squad: 10, capacity: 24 },
  { slug: 'frisbee', name: 'Frisbee', fee: 2000, squad: 14, capacity: 12 },
  { slug: 'basketball', name: 'Basketball', fee: 2500, squad: 12, capacity: 16 },
  { slug: 'volleyball', name: 'Volleyball', fee: 2000, squad: 12, capacity: 16 },
  { slug: 'pickleball', name: 'Pickleball', fee: 1000, squad: 4, capacity: 32 },
  { slug: 'lawn-tennis', name: 'Lawn Tennis', fee: 1500, squad: 4, capacity: 32 },
  { slug: 'badminton', name: 'Badminton', fee: 2000, squad: 8, capacity: 24 },
  { slug: 'table-tennis', name: 'Table Tennis', fee: 1500, squad: 6, capacity: 24 },
  { slug: 'chess', name: 'Chess', fee: 1000, squad: 6, capacity: 32 },
  { slug: 'rifle-shooting', name: 'Rifle Shooting', fee: 2500, squad: 4, capacity: 20 },
];

const SPORTS_BY_SLUG = Object.fromEntries(SPORTS.map(s => [s.slug, s]));

const ACCOMMODATION_FEE = 600;

// Registration closes at this instant. Override with REGISTRATION_DEADLINE in .env.
const DEADLINE = process.env.REGISTRATION_DEADLINE
  ? new Date(process.env.REGISTRATION_DEADLINE)
  : new Date('2027-01-31T23:59:59+05:30');

function discountPct(count) {
  if (count >= 8) return 15;
  if (count >= 5) return 10;
  if (count >= 3) return 5;
  return 0;
}

// Authoritative fee calculation. Never trust a client-supplied total.
function computeFee(slugs, accommodation) {
  const chosen = slugs.map(s => SPORTS_BY_SLUG[s]).filter(Boolean);
  const subtotal = chosen.reduce((sum, s) => sum + s.fee, 0);
  const pct = discountPct(chosen.length);
  const discount = Math.round((subtotal * pct) / 100);
  const accomTotal = Math.max(0, Number(accommodation) || 0) * ACCOMMODATION_FEE;
  return { subtotal, discount, discountPct: pct, accomTotal, totalFee: subtotal - discount + accomTotal };
}

function isRegistrationOpen(now = new Date()) {
  return now <= DEADLINE;
}

module.exports = {
  SPORTS,
  SPORTS_BY_SLUG,
  ACCOMMODATION_FEE,
  DEADLINE,
  computeFee,
  discountPct,
  isRegistrationOpen,
};
