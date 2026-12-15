const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const Registration = require('../models/Registration');
const { requireAdmin } = require('../middleware/auth');
const { signAdminToken } = require('../services/tokens');
const { sendPaymentReceipt } = require('../services/emailService');
const { SPORTS, SPORTS_BY_SLUG } = require('../config/event');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const expectedUser = process.env.ADMIN_USERNAME;
    const expectedHash = process.env.ADMIN_PASSWORD_HASH;

    if (!expectedUser || !expectedHash) {
      return res.status(503).json({ error: 'Admin access is not configured on this server.' });
    }
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // Always run the comparison so a wrong username and a wrong password
    // take the same amount of time.
    const userOk = username === expectedUser;
    const passOk = await bcrypt.compare(password, expectedHash);

    if (!userOk || !passOk) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    res.json({ success: true, token: signAdminToken(username) });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

function buildQuery(q) {
  const filter = {};
  if (q.paymentStatus) filter.paymentStatus = String(q.paymentStatus);
  if (q.sport) filter.selectedSports = String(q.sport);
  if (q.verified === 'true') filter.emailVerified = true;
  if (q.verified === 'false') filter.emailVerified = false;
  if (q.search) {
    const safe = String(q.search).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(safe, 'i');
    filter.$or = [{ college: re }, { leader: re }, { email: re }, { registrationId: re }, { city: re }];
  }
  return filter;
}

router.get('/registrations', requireAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const filter = buildQuery(req.query);

    const [registrations, total] = await Promise.all([
      Registration.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Registration.countDocuments(filter),
    ]);

    res.json({ success: true, page, limit, total, registrations });
  } catch (error) {
    console.error('Admin list error:', error);
    res.status(500).json({ error: 'Could not load registrations' });
  }
});

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  // Guard against spreadsheet formula injection in exported files.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

router.get('/registrations.csv', requireAdmin, async (req, res) => {
  try {
    const rows = await Registration.find(buildQuery(req.query)).sort({ createdAt: -1 });

    const header = [
      'registrationId', 'college', 'city', 'leader', 'designation', 'email', 'phone',
      'sports', 'squadTotal', 'accommodation', 'totalFee', 'discount', 'amountPaid',
      'paymentStatus', 'razorpayPaymentId', 'emailVerified', 'checkedIn', 'createdAt',
    ];

    const lines = [header.join(',')];
    for (const r of rows) {
      const squadTotal = Object.values(r.squads || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      lines.push([
        r.registrationId,
        r.college,
        r.city,
        r.leader,
        r.designation,
        r.email,
        r.phone,
        (r.selectedSports || []).map(s => SPORTS_BY_SLUG[s]?.name || s).join(' | '),
        squadTotal,
        r.accommodation,
        r.totalFee,
        r.discount,
        r.amountPaid,
        r.paymentStatus,
        r.razorpayPaymentId,
        r.emailVerified,
        r.checkedIn,
        r.createdAt ? new Date(r.createdAt).toISOString() : '',
      ].map(csvCell).join(','));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="energy-cup-27-registrations-${stamp}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  } catch (error) {
    console.error('Admin CSV error:', error);
    res.status(500).json({ error: 'Could not export registrations' });
  }
});

const ALLOWED_STATUS = ['unpaid', 'pending', 'paid', 'refunded', 'failed'];

router.patch('/registrations/:registrationId', requireAdmin, async (req, res) => {
  try {
    const reg = await Registration.findOne({ registrationId: req.params.registrationId });
    if (!reg) return res.status(404).json({ error: 'Registration not found' });

    const b = req.body || {};
    let receiptTarget = null;

    if (typeof b.paymentStatus === 'string') {
      if (!ALLOWED_STATUS.includes(b.paymentStatus)) {
        return res.status(400).json({ error: 'Invalid payment status' });
      }
      const becamePaid = b.paymentStatus === 'paid' && reg.paymentStatus !== 'paid';
      reg.paymentStatus = b.paymentStatus;
      if (becamePaid) {
        reg.paidAt = new Date();
        if (!reg.amountPaid) reg.amountPaid = reg.totalFee;
        receiptTarget = reg;
      }
    }

    if (typeof b.amountPaid !== 'undefined') {
      const amount = Number(b.amountPaid);
      if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) {
        return res.status(400).json({ error: 'Invalid amount' });
      }
      reg.amountPaid = Math.round(amount);
    }

    if (typeof b.paymentNote === 'string') reg.paymentNote = b.paymentNote.slice(0, 500);

    if (typeof b.checkedIn === 'boolean') {
      reg.checkedIn = b.checkedIn;
      reg.checkedInAt = b.checkedIn ? new Date() : undefined;
    }

    await reg.save();

    if (receiptTarget) {
      sendPaymentReceipt(receiptTarget).catch(e => console.error('Receipt failed:', e.message));
    }

    res.json({ success: true, registration: reg });
  } catch (error) {
    console.error('Admin update error:', error);
    res.status(500).json({ error: 'Could not update registration' });
  }
});

router.get('/stats', requireAdmin, async (_req, res) => {
  try {
    const [all, paid, verified, revenueAgg, perSport] = await Promise.all([
      Registration.countDocuments({}),
      Registration.countDocuments({ paymentStatus: 'paid' }),
      Registration.countDocuments({ emailVerified: true }),
      Registration.aggregate([
        { $group: { _id: null, collected: { $sum: '$amountPaid' }, billed: { $sum: '$totalFee' } } },
      ]),
      Registration.aggregate([
        { $unwind: '$selectedSports' },
        { $group: { _id: '$selectedSports', teams: { $sum: 1 } } },
      ]),
    ]);

    const counts = Object.fromEntries(perSport.map(s => [s._id, s.teams]));

    res.json({
      success: true,
      totals: {
        registrations: all,
        paid,
        unpaid: all - paid,
        verified,
        unverified: all - verified,
        revenueCollected: revenueAgg[0]?.collected || 0,
        revenueBilled: revenueAgg[0]?.billed || 0,
      },
      sports: SPORTS.map(s => ({
        slug: s.slug,
        name: s.name,
        teams: counts[s.slug] || 0,
        capacity: s.capacity,
        spotsLeft: Math.max(0, s.capacity - (counts[s.slug] || 0)),
      })),
    });
  } catch (error) {
    console.error('Admin stats error:', error);
    res.status(500).json({ error: 'Could not load stats' });
  }
});

module.exports = router;
