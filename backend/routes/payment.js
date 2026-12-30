const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const Registration = require('../models/Registration');
const { sendPaymentReceipt } = require('../services/emailService');
const { logger, audit } = require('../services/logger');

const router = express.Router();

const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;

const razorpay = KEY_ID && KEY_SECRET
  ? new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET })
  : null;

function requireGateway(_req, res, next) {
  if (!razorpay) {
    return res.status(503).json({
      error: 'Online payment is not enabled yet. Please pay by bank transfer and the team will confirm it manually.',
      code: 'GATEWAY_DISABLED',
    });
  }
  next();
}

router.get('/config', (_req, res) => {
  res.json({ enabled: !!razorpay, keyId: razorpay ? KEY_ID : null });
});

// Creates a Razorpay order for the amount still owed.
router.post('/order', requireGateway, async (req, res) => {
  try {
    const registrationId = String(req.body?.registrationId || '').trim().toUpperCase();
    const email = String(req.body?.email || '').trim().toLowerCase();

    const reg = await Registration.findOne({ registrationId, email });
    if (!reg) return res.status(404).json({ error: 'No registration matches that ID and email.' });
    if (reg.paymentStatus === 'paid') {
      return res.status(409).json({ error: 'This registration is already paid.', code: 'ALREADY_PAID' });
    }

    const amountDue = Math.max(0, reg.totalFee - (reg.amountPaid || 0));
    if (amountDue <= 0) {
      return res.status(409).json({ error: 'Nothing left to pay.', code: 'NOTHING_DUE' });
    }

    const order = await razorpay.orders.create({
      amount: amountDue * 100, // Razorpay works in paise
      currency: 'INR',
      receipt: reg.registrationId,
      notes: { registrationId: reg.registrationId, college: reg.college },
    });

    reg.razorpayOrderId = order.id;
    const wasStatus = reg.paymentStatus;
    reg.paymentStatus = 'pending';
    await reg.save();
    audit('payment.pending', {
      registrationId: reg.registrationId,
      before: { paymentStatus: wasStatus },
      after: { paymentStatus: 'pending' },
      by: 'razorpay',
      as: 'system',
    });

    res.json({
      success: true,
      keyId: KEY_ID,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      registrationId: reg.registrationId,
      name: reg.leader,
      email: reg.email,
      phone: reg.phone,
    });
  } catch (error) {
    logger.error({ err: error }, 'Order creation error');
    res.status(500).json({ error: 'Could not start the payment' });
  }
});

async function markPaid(reg, paymentId, amountPaise) {
  if (reg.paymentStatus === 'paid') return false;
  const was = reg.paymentStatus;
  reg.paymentStatus = 'paid';
  reg.razorpayPaymentId = paymentId;
  reg.amountPaid = Math.round((amountPaise || 0) / 100) || reg.totalFee;
  reg.paidAt = new Date();
  await reg.save();
  // Recorded like any other change to a payment. Without this the trail
  // holds the organisers' manual corrections and nothing about the automatic
  // transitions they are correcting, and a gap in an otherwise authoritative
  // history reads as "nobody touched it" rather than "this path was never
  // instrumented".
  audit('payment.paid', {
    registrationId: reg.registrationId,
    before: { paymentStatus: was },
    after: { paymentStatus: 'paid', amountPaid: reg.amountPaid },
    by: 'razorpay',
    as: 'system',
  });
  return true;
}

// Browser-side confirmation. The webhook is the authoritative path;
// this exists so the payer sees a result immediately.
router.post('/verify', requireGateway, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Incomplete payment confirmation' });
    }

    const expected = crypto
      .createHmac('sha256', KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const given = Buffer.from(String(razorpay_signature));
    const want = Buffer.from(expected);
    const signatureOk = given.length === want.length && crypto.timingSafeEqual(given, want);

    if (!signatureOk) {
      return res.status(400).json({ error: 'Payment signature did not match', code: 'BAD_SIGNATURE' });
    }

    const reg = await Registration.findOne({ razorpayOrderId: razorpay_order_id });
    if (!reg) return res.status(404).json({ error: 'Registration not found for this order' });

    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    const changed = await markPaid(reg, razorpay_payment_id, payment?.amount);

    if (changed) {
      sendPaymentReceipt(reg).catch(e => logger.error({ err: e.message }, 'Receipt failed'));
    }

    res.json({ success: true, registrationId: reg.registrationId, paymentStatus: reg.paymentStatus });
  } catch (error) {
    logger.error({ err: error }, 'Payment verify error');
    res.status(500).json({ error: 'Could not verify the payment' });
  }
});

// Razorpay server-to-server callback. Uses a raw body parser because the
// signature is computed over the exact bytes Razorpay sent.
router.post('/webhook', express.raw({ type: '*/*' }), async (req, res) => {
  try {
    if (!WEBHOOK_SECRET) return res.status(503).end();

    const signature = req.get('x-razorpay-signature') || '';
    const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(req.body).digest('hex');

    const given = Buffer.from(signature);
    const want = Buffer.from(expected);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      return res.status(400).json({ error: 'Invalid webhook signature' });
    }

    const event = JSON.parse(req.body.toString('utf8'));
    const payment = event?.payload?.payment?.entity;

    if (event?.event === 'payment.captured' && payment?.order_id) {
      const reg = await Registration.findOne({ razorpayOrderId: payment.order_id });
      if (reg) {
        const changed = await markPaid(reg, payment.id, payment.amount);
        if (changed) {
          sendPaymentReceipt(reg).catch(e => logger.error({ err: e.message }, 'Receipt failed'));
        }
      }
    } else if (event?.event === 'payment.failed' && payment?.order_id) {
      const reg = await Registration.findOne({ razorpayOrderId: payment.order_id });
      if (reg && reg.paymentStatus !== 'paid') {
        const wasStatus = reg.paymentStatus;
        reg.paymentStatus = 'failed';
        await reg.save();
        audit('payment.failed', {
          registrationId: reg.registrationId,
          before: { paymentStatus: wasStatus },
          after: { paymentStatus: 'failed' },
          by: 'razorpay',
          as: 'system',
        });
      }
    }

    res.json({ received: true });
  } catch (error) {
    logger.error({ err: error }, 'Webhook error');
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

module.exports = router;
