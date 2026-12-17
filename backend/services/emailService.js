const nodemailer = require('nodemailer');
const { SPORTS_BY_SLUG } = require('../config/event');
const { logger } = require('./logger');
require('dotenv').config();

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER || 'your-email@gmail.com',
    pass: process.env.EMAIL_PASSWORD || 'your-app-password',
  },
  connectionTimeout: 20000,
  greetingTimeout: 20000,
  socketTimeout: 30000,
});

const FROM = process.env.EMAIL_USER || 'noreply@energycup.com';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function sportName(slug) {
  return SPORTS_BY_SLUG[slug]?.name || slug;
}

function verifyBlock(verifyUrl) {
  if (!verifyUrl) return '';
  return `
    <div style="margin:24px 0;padding:18px;border:1px solid #e6cf86;background:#fdfbf4;border-radius:8px">
      <p style="margin:0 0 12px"><strong>One step left &mdash; confirm your email.</strong></p>
      <p style="margin:0 0 16px">Your entry is saved, but it is only treated as confirmed once you verify this address.</p>
      <a href="${verifyUrl}" style="display:inline-block;padding:12px 22px;background:#f26522;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">Verify my email</a>
      <p style="margin:14px 0 0;font-size:12px;color:#666">This link expires in 7 days. If the button does not work, paste this into your browser:<br>${escapeHtml(verifyUrl)}</p>
    </div>`;
}

async function sendConfirmationEmail(registration, pdfBuffer, verifyUrl) {
  try {
    await transporter.sendMail({
      from: FROM,
      to: registration.email,
      subject: `Energy Cup '27 Registration Confirmed - ${registration.registrationId}`,
      html: `
        <h2>Registration Confirmed! &#127942;</h2>
        <p>Dear ${escapeHtml(registration.leader)},</p>
        <p>Your contingent from <strong>${escapeHtml(registration.college)}</strong> has been successfully registered for Energy Cup '27!</p>
        ${verifyBlock(verifyUrl)}
        <h3>Registration Details:</h3>
        <p><strong>Registration ID:</strong> ${escapeHtml(registration.registrationId)}</p>
        <p><strong>College:</strong> ${escapeHtml(registration.college)}, ${escapeHtml(registration.city)}</p>
        <p><strong>Contact:</strong> ${escapeHtml(registration.phone)}</p>
        <p><strong>Total Fee:</strong> &#8377;${escapeHtml(registration.totalFee)}</p>
        <p><strong>Payment Status:</strong> ${escapeHtml(registration.paymentStatus || 'unpaid')}</p>

        <h3>Selected Sports:</h3>
        <ul>
          ${registration.selectedSports.map(s => `<li>${escapeHtml(sportName(s))}</li>`).join('')}
        </ul>

        <p>Please find your registration invoice attached.</p>
        <p>Track your entry any time with your Registration ID at the team login on our site.</p>
        <p>For queries, contact: sportscomm@pdeu.ac.in</p>
        <p>Energy Cup '27 | PDEU | Gandhinagar</p>
      `,
      attachments: [
        {
          filename: `${registration.registrationId}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });
    return { success: true };
  } catch (error) {
    logger.error({ err: error }, 'Email error');
    return { success: false, error: error.message };
  }
}

async function sendVerificationEmail(registration, verifyUrl) {
  try {
    await transporter.sendMail({
      from: FROM,
      to: registration.email,
      subject: `Verify your email - Energy Cup '27 (${registration.registrationId})`,
      html: `
        <h2>Verify your email</h2>
        <p>Dear ${escapeHtml(registration.leader)},</p>
        <p>Confirm this address to finish verifying registration <strong>${escapeHtml(registration.registrationId)}</strong>.</p>
        ${verifyBlock(verifyUrl)}
        <p>Energy Cup '27 | PDEU | Gandhinagar</p>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error({ err: error }, 'Verification email error');
    return { success: false, error: error.message };
  }
}

async function sendPaymentReceipt(registration) {
  try {
    await transporter.sendMail({
      from: FROM,
      to: registration.email,
      subject: `Payment received - Energy Cup '27 (${registration.registrationId})`,
      html: `
        <h2>Payment received &#9989;</h2>
        <p>Dear ${escapeHtml(registration.leader)},</p>
        <p>We have received <strong>&#8377;${escapeHtml(registration.amountPaid)}</strong> for registration <strong>${escapeHtml(registration.registrationId)}</strong>.</p>
        <p><strong>Payment reference:</strong> ${escapeHtml(registration.razorpayPaymentId || 'recorded manually by the organising team')}</p>
        <p>Your slot is now fully confirmed. See you at PDEU Campus, Gandhinagar.</p>
        <p>Energy Cup '27 | PDEU | Gandhinagar</p>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error({ err: error }, 'Receipt email error');
    return { success: false, error: error.message };
  }
}

module.exports = { sendConfirmationEmail, sendVerificationEmail, sendPaymentReceipt };
