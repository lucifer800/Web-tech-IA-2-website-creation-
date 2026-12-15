const nodemailer = require('nodemailer');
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

async function sendConfirmationEmail(registration, pdfBuffer) {
  try {
    const mailOptions = {
      from: process.env.EMAIL_USER || 'noreply@energycup.com',
      to: registration.email,
      subject: `Energy Cup '27 Registration Confirmed - ${registration.registrationId}`,
      html: `
        <h2>Registration Confirmed! 🏆</h2>
        <p>Dear ${registration.leader},</p>
        <p>Your contingent from <strong>${registration.college}</strong> has been successfully registered for Energy Cup '27!</p>

        <h3>Registration Details:</h3>
        <p><strong>Registration ID:</strong> ${registration.registrationId}</p>
        <p><strong>College:</strong> ${registration.college}, ${registration.city}</p>
        <p><strong>Contact:</strong> ${registration.phone}</p>
        <p><strong>Total Fee:</strong> ₹${registration.totalFee}</p>

        <h3>Selected Sports:</h3>
        <ul>
          ${registration.selectedSports.map(sport => `<li>${sport}</li>`).join('')}
        </ul>

        <p>Please find your registration certificate attached.</p>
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
    };

    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error('Email error:', error);
    return { success: false, error: error.message };
  }
}

module.exports = { sendConfirmationEmail };
