const QRCode = require('qrcode');
const { createPassCode } = require('./tokens');

// Error-correction level M survives a crumpled printout; the margin keeps a
// quiet zone so phone cameras lock on. Returned as a PNG data URL because
// both consumers want one: jsPDF's addImage and an <img src> in the portal.
async function passQrDataUrl(registrationId) {
  const code = createPassCode(registrationId);
  const dataUrl = await QRCode.toDataURL(code, {
    errorCorrectionLevel: 'M',
    margin: 2,
    scale: 6,
    color: { dark: '#06122a', light: '#ffffff' },
  });
  return { code, dataUrl };
}

module.exports = { passQrDataUrl };
