// A key must exist before services/tokens is required, and it must not be
// the placeholder the module rejects.
process.env.JWT_SECRET = 'test-secret-not-used-anywhere-real-0123456789abcdef';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { passwordChangePending, PASSWORD_EXEMPT } = require('../middleware/auth');
const { signSecretaryToken } = require('../services/tokens');

const pending = doc => ({
  kind: 'secretary', id: 'abc', name: 'volleysec',
  sports: ['volleyball'],
  doc: { mustChangePassword: true, ...doc },
});
const settled = { kind: 'secretary', id: 'abc', name: 'volleysec', sports: ['volleyball'],
                  doc: { mustChangePassword: false } };
const admin = { kind: 'admin', name: 'sportscomm', sports: null };

// Walking the real router means a route added later is covered by this test
// the day it is added, rather than the day somebody remembers to list it.
function guardedRoutes() {
  const router = require('../routes/secretary');
  const out = [];
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const usesRequireStaff = layer.route.stack.some(h => h.name === 'requireStaff');
    out.push({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods).map(m => m.toUpperCase()),
      usesRequireStaff,
    });
  }
  return out;
}

test('every route that needs a signed-in secretary is behind requireStaff', () => {
  // If this fails, a route is authenticating some other way and the gate
  // below does not cover it.
  const open = guardedRoutes().filter(r => !r.usesRequireStaff).map(r => r.path);
  assert.deepEqual(open, ['/login'], 'only login may stand outside requireStaff');
});

test('nothing a secretary can do to the fest is reachable on a handover password', () => {
  const guarded = guardedRoutes().filter(r => r.usesRequireStaff);
  assert.ok(guarded.length >= 7, 'the router shrank; this test is no longer checking much');

  for (const route of guarded) {
    const refused = passwordChangePending(pending(), route.path);
    const exempt = PASSWORD_EXEMPT.has(route.path);
    assert.equal(
      refused, !exempt,
      `${route.methods.join('/')} ${route.path} is ${refused ? 'refused' : 'allowed'} ` +
      `but ${exempt ? 'is' : 'is not'} on the exempt list`
    );
  }
});

test('the exempt list is only what she needs to fix it', () => {
  // Every name on this list is a route a stranger holding the handover
  // password can still reach, so the list is the whole attack surface of
  // the locked state and is worth pinning exactly.
  assert.deepEqual([...PASSWORD_EXEMPT].sort(), ['/me', '/me/password']);
});

test('a secretary who has chosen her own password is not gated', () => {
  for (const path of ['/my-sports', '/matches/:id', '/sports/:sport/matches']) {
    assert.equal(passwordChangePending(settled, path), false);
  }
});

test('the admin never meets this gate', () => {
  // The admin has no Secretary document at all, so an implementation that
  // reads the flag off the wrong object would lock the organisers out of
  // their own fest mid-tournament.
  for (const path of ['/my-sports', '/matches/:id', '/me/password']) {
    assert.equal(passwordChangePending(admin, path), false);
  }
});

test('a request that is not route middleware is refused, not waved through', () => {
  // req.route is undefined outside a route handler. The tempting reading of
  // "no route, no match, carry on" opens every route it covers.
  assert.equal(passwordChangePending(pending(), undefined), true);
  assert.equal(passwordChangePending(pending(), null), true);
  assert.equal(passwordChangePending(pending(), 42), true);
});

test('a route nobody has thought about is refused by default', () => {
  // A route added later is gated until somebody deliberately exempts it,
  // rather than being open until somebody remembers to gate it.
  assert.equal(passwordChangePending(pending(), '/some/route/added/next/year'), true);
});

test('the gate matches the route pattern, never the URL that reached it', () => {
  // Express matches case-insensitively: POST /api/secretary/SPORTS/cricket/matches
  // reaches the handler with sport 'cricket'. req.route.path is always the
  // registered pattern, so the case of the request cannot change the answer,
  // and a literal URL is not on the exempt list by accident.
  assert.equal(passwordChangePending(pending(), '/SPORTS/:sport/matches'), true);
  assert.equal(passwordChangePending(pending(), '/ME'), true);
  assert.equal(passwordChangePending(pending(), '/me/'), true);
  assert.equal(passwordChangePending(pending(), '/sports/cricket/matches'), true);
});

test('nobody is a secretary unless they are a secretary', () => {
  assert.equal(passwordChangePending(null, '/my-sports'), false);
  assert.equal(passwordChangePending({ kind: 'team' }, '/my-sports'), false);
  assert.equal(passwordChangePending({ kind: 'secretary' }, '/my-sports'), false);
});

// ---- the session epoch --------------------------------------------------

test('a token says which password it was issued under', () => {
  const at = new Date('2027-02-11T09:00:00.000Z');
  const withEpoch = jwt.decode(signSecretaryToken({ _id: 'x', passwordChangedAt: at }));
  assert.equal(withEpoch.pwAt, at.getTime());
  assert.equal(withEpoch.role, 'secretary');
});

test('an account that predates the epoch issues a token without one', () => {
  // These accounts must keep working, or deploying this throws every
  // signed-in secretary out with no explanation.
  const old = jwt.decode(signSecretaryToken({ _id: 'x', passwordChangedAt: null }));
  assert.equal('pwAt' in old, false);
});

test('the epoch is compared as milliseconds, never as a JWT iat', () => {
  // jsonwebtoken floors iat to whole seconds. Comparing it against a Date
  // would refuse a token minted in the same second as the change -- which
  // is every token the password-change route hands back.
  const at = new Date('2027-02-11T09:00:00.456Z');
  const token = signSecretaryToken({ _id: 'x', passwordChangedAt: at });
  const payload = jwt.decode(token);
  assert.equal(payload.pwAt, at.getTime());
  assert.equal(payload.pwAt % 1000, 456, 'the sub-second part has to survive');
  assert.ok(payload.iat * 1000 <= payload.pwAt, 'iat is floored, which is why it is not used');
});
