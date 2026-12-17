const test = require('node:test');
const assert = require('node:assert/strict');

const { computeFee, discountPct, SPORTS, SPORTS_BY_SLUG } = require('../config/event');

// These are the numbers printed on an invoice and charged to a college.
// If one of them moves, somebody is over- or under-billed.

test('the fee a real contingent was quoted', () => {
  // Cricket 3000 + Football 3500 + Kabaddi 2000 = 8500
  // 3 sports -> 5% = 425 off; 3 people staying over -> 3 x 600 = 1800
  const fee = computeFee(['cricket', 'football', 'kabaddi'], 3);
  assert.equal(fee.subtotal, 8500);
  assert.equal(fee.discountPct, 5);
  assert.equal(fee.discount, 425);
  assert.equal(fee.accomTotal, 1800);
  assert.equal(fee.totalFee, 9875);
});

test('the total is always subtotal - discount + accommodation', () => {
  for (const slugs of [
    [],
    ['chess'],
    ['cricket', 'football'],
    ['cricket', 'football', 'kabaddi', 'chess', 'badminton'],
    SPORTS.map(s => s.slug),
  ]) {
    for (const stay of [0, 1, 7]) {
      const f = computeFee(slugs, stay);
      assert.equal(f.totalFee, f.subtotal - f.discount + f.accomTotal,
        `broken for ${slugs.length} sports and ${stay} staying`);
      assert.ok(f.totalFee >= 0, 'a registration must never cost less than nothing');
    }
  }
});

test('discount tiers change exactly at 3, 5 and 8 sports', () => {
  assert.equal(discountPct(0), 0);
  assert.equal(discountPct(2), 0);
  assert.equal(discountPct(3), 5);   // tier opens
  assert.equal(discountPct(4), 5);
  assert.equal(discountPct(5), 10);  // tier opens
  assert.equal(discountPct(7), 10);
  assert.equal(discountPct(8), 15);  // tier opens
  assert.equal(discountPct(14), 15); // no tier beyond this
});

test('an unknown sport is ignored rather than priced at zero', () => {
  const real = computeFee(['cricket'], 0);
  const withJunk = computeFee(['cricket', 'quidditch', ''], 0);
  assert.equal(withJunk.subtotal, real.subtotal);
  // Junk must not inflate the count into a discount tier either.
  assert.equal(withJunk.discountPct, 0);
});

test('accommodation cannot be negative or non-numeric', () => {
  assert.equal(computeFee(['chess'], -5).accomTotal, 0);
  assert.equal(computeFee(['chess'], 'many').accomTotal, 0);
  assert.equal(computeFee(['chess'], null).accomTotal, 0);
  assert.equal(computeFee(['chess'], undefined).accomTotal, 0);
});

test('every sport has a sane fee, squad and capacity', () => {
  for (const s of SPORTS) {
    assert.ok(s.fee > 0, `${s.slug} must cost something`);
    assert.ok(Number.isInteger(s.fee), `${s.slug} fee must be whole rupees`);
    assert.ok(s.squad > 0, `${s.slug} needs a squad size`);
    assert.ok(s.capacity > 0, `${s.slug} needs a capacity`);
    assert.equal(SPORTS_BY_SLUG[s.slug], s);
  }
});

test('slugs are unique', () => {
  const slugs = SPORTS.map(s => s.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});
