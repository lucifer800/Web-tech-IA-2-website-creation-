const jsPDF = require('jspdf').jsPDF;
const fs = require('fs');
const path = require('path');
const { SPORTS_BY_SLUG } = require('../config/event');
const { logger } = require('./logger');

// Load PDEU logo as base64 at startup
let PDEU_LOGO_DATA = null;
try {
  const logoBuffer = fs.readFileSync(path.join(__dirname, '../assets/pdeu-logo.png'));
  PDEU_LOGO_DATA = `data:image/png;base64,${logoBuffer.toString('base64')}`;
} catch (e) {
  logger.warn('PDEU logo not found, using text header');
}

// Convert number to words (Indian numbering)
function numberToWords(num) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function twoDigit(n) {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
  }

  function threeDigit(n) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return (h ? ones[h] + ' Hundred' + (r ? ' and ' : '') : '') + (r ? twoDigit(r) : '');
  }

  if (num === 0) return 'Zero';
  let result = '';
  const lakh = Math.floor(num / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;

  if (lakh) result += threeDigit(lakh) + ' Lakh ';
  if (thousand) result += threeDigit(thousand) + ' Thousand ';
  if (rest) result += threeDigit(rest);

  return result.trim();
}

function generatePDF(registration, passQr) {
  try {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    const rightCol = pageWidth - margin;

    // ===== OUTER BORDER =====
    doc.setDrawColor(0, 51, 102);
    doc.setLineWidth(0.5);
    doc.rect(margin - 5, 10, pageWidth - 2 * (margin - 5), pageHeight - 20);

    // ===== HEADER SECTION =====
    // Real PDEU logo image
    if (PDEU_LOGO_DATA) {
      doc.addImage(PDEU_LOGO_DATA, 'PNG', margin, 13, 24, 24);
    } else {
      // Fallback: drawn badge
      doc.setFillColor(0, 51, 102);
      doc.circle(margin + 10, 25, 11, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.text('PDEU', margin + 10, 26.5, { align: 'center' });
    }

    // University name
    doc.setTextColor(0, 51, 102);
    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    doc.text('PANDIT DEENDAYAL ENERGY UNIVERSITY', margin + 28, 19);

    doc.setTextColor(255, 106, 31);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'italic');
    doc.text('A Reservoir of Knowledge  |  Sports Committee', margin + 28, 24);

    doc.setTextColor(60, 60, 60);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text('Knowledge Corridor, Raisan Village, Gandhinagar - 382426, Gujarat, India', margin + 28, 29);
    doc.text('Phone: +91 79 2327 5555  |  Email: sports@pdeu.ac.in  |  Web: www.pdeu.ac.in', margin + 28, 33);
    doc.text('GSTIN: 24AAATP5527R1Z0  |  PAN: AAATP5527R  |  Instagram: @sports_pdeu', margin + 28, 37);

    // Horizontal line
    doc.setDrawColor(0, 51, 102);
    doc.setLineWidth(0.8);
    doc.line(margin - 5, 38, rightCol + 5, 38);

    // ===== INVOICE TITLE BAR =====
    doc.setFillColor(255, 106, 31);
    doc.rect(margin - 5, 40, pageWidth - 2 * (margin - 5), 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text("ENERGY CUP '27 - REGISTRATION TAX INVOICE", pageWidth / 2, 46.5, { align: 'center' });

    // ===== INVOICE META INFO =====
    const today = new Date();
    const invoiceDate = today.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const invoiceTime = today.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    const dueDate = new Date(today.getTime() + 15 * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

    let y = 54;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, pageWidth - 2 * margin, 26);
    doc.line(pageWidth / 2, y, pageWidth / 2, y + 26);

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text('Invoice No.:', margin + 2, y + 5);
    doc.text('Invoice Date:', margin + 2, y + 11);
    doc.text('Bill Time:', margin + 2, y + 17);
    doc.text('Payment Terms:', margin + 2, y + 23);

    doc.setFont('helvetica', 'normal');
    doc.text(registration.registrationId, margin + 32, y + 5);
    doc.text(invoiceDate, margin + 32, y + 11);
    doc.text(invoiceTime, margin + 32, y + 17);
    doc.text('Net 15 Days', margin + 32, y + 23);

    doc.setFont('helvetica', 'bold');
    doc.text('Event:', pageWidth / 2 + 2, y + 5);
    doc.text('Due Date:', pageWidth / 2 + 2, y + 11);
    doc.text('Venue:', pageWidth / 2 + 2, y + 17);
    doc.text('Status:', pageWidth / 2 + 2, y + 23);

    doc.setFont('helvetica', 'normal');
    doc.text("Energy Cup '27 Sports Fest", pageWidth / 2 + 25, y + 5);
    doc.text(dueDate, pageWidth / 2 + 25, y + 11);
    doc.text('PDEU Campus, Gandhinagar', pageWidth / 2 + 25, y + 17);
    doc.setTextColor(0, 130, 0);
    doc.setFont('helvetica', 'bold');
    doc.text('CONFIRMED', pageWidth / 2 + 25, y + 23);

    // ===== BILL TO SECTION =====
    y = 84;
    doc.setFillColor(0, 51, 102);
    doc.rect(margin, y, pageWidth - 2 * margin, 6, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('BILL TO (CONTINGENT DETAILS):', margin + 2, y + 4);

    y += 6;
    doc.setDrawColor(0, 0, 0);
    doc.rect(margin, y, pageWidth - 2 * margin, 22);

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(registration.college.toUpperCase(), margin + 2, y + 5);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(`City: ${registration.city}`, margin + 2, y + 10);
    doc.text(`Contingent Leader: ${registration.leader}${registration.designation ? ' (' + registration.designation + ')' : ''}`, margin + 2, y + 15);
    doc.text(`Phone: ${registration.phone}`, margin + 2, y + 20);
    doc.text(`Email: ${registration.email}`, pageWidth / 2 + 10, y + 20);

    // ===== ITEMS TABLE =====
    y = 116;

    // Table header
    doc.setFillColor(0, 51, 102);
    doc.rect(margin, y, pageWidth - 2 * margin, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Sr.', margin + 5, y + 5, { align: 'center' });
    doc.text('Particulars', margin + 14, y + 5);
    doc.text('HSN/SAC', margin + 100, y + 5, { align: 'center' });
    doc.text('Squad', margin + 125, y + 5, { align: 'center' });
    doc.text('Rate', margin + 145, y + 5, { align: 'center' });
    doc.text('Amount (Rs.)', rightCol - 10, y + 5, { align: 'center' });

    y += 8;
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);

    let subtotal = 0;
    const tableStartY = y;
    registration.selectedSports.forEach((slug, i) => {
      const sport = SPORTS_BY_SLUG[slug];
      const label = sport?.name || slug;
      const squad = registration.squads?.[slug] || '-';
      const rate = sport?.fee || 0;
      subtotal += rate;

      if (i % 2 === 0) {
        doc.setFillColor(240, 245, 255);
        doc.rect(margin, y, pageWidth - 2 * margin, 7, 'F');
      }

      doc.text(`${i + 1}`, margin + 5, y + 5, { align: 'center' });
      doc.text(label, margin + 14, y + 5);
      doc.text('999293', margin + 100, y + 5, { align: 'center' });
      doc.text(`${squad}`, margin + 125, y + 5, { align: 'center' });
      doc.text(`${rate.toLocaleString('en-IN')}`, margin + 145, y + 5, { align: 'center' });
      doc.text(`${rate.toLocaleString('en-IN')}.00`, rightCol - 2, y + 5, { align: 'right' });
      y += 7;
    });

    if (registration.accommodation > 0) {
      const accomAmt = registration.accommodation * 600;
      const rowIdx = registration.selectedSports.length;
      if (rowIdx % 2 === 0) {
        doc.setFillColor(240, 245, 255);
        doc.rect(margin, y, pageWidth - 2 * margin, 7, 'F');
      }
      doc.text(`${rowIdx + 1}`, margin + 5, y + 5, { align: 'center' });
      doc.text(`Hostel Accommodation (${registration.accommodation} persons)`, margin + 14, y + 5);
      doc.text('996311', margin + 100, y + 5, { align: 'center' });
      doc.text(`${registration.accommodation}`, margin + 125, y + 5, { align: 'center' });
      doc.text('600', margin + 145, y + 5, { align: 'center' });
      doc.text(`${accomAmt.toLocaleString('en-IN')}.00`, rightCol - 2, y + 5, { align: 'right' });
      y += 7;
    }

    // Table border
    doc.setDrawColor(0, 51, 102);
    doc.setLineWidth(0.3);
    doc.rect(margin, 116, pageWidth - 2 * margin, y - 116);
    // Vertical column separators
    doc.line(margin + 10, tableStartY, margin + 10, y);
    doc.line(margin + 90, tableStartY, margin + 90, y);
    doc.line(margin + 115, tableStartY, margin + 115, y);
    doc.line(margin + 135, tableStartY, margin + 135, y);
    doc.line(margin + 155, tableStartY, margin + 155, y);

    // ===== TOTALS SECTION =====
    y += 3;
    const totalsX = pageWidth - margin - 70;

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);

    doc.text('Subtotal:', totalsX + 2, y + 5);
    doc.text(`Rs. ${subtotal.toLocaleString('en-IN')}.00`, rightCol - 2, y + 5, { align: 'right' });
    y += 6;

    if (registration.discount > 0) {
      doc.setTextColor(200, 0, 0);
      doc.text('Multi-Sport Discount:', totalsX + 2, y + 5);
      doc.text(`- Rs. ${registration.discount.toLocaleString('en-IN')}.00`, rightCol - 2, y + 5, { align: 'right' });
      doc.setTextColor(0, 0, 0);
      y += 6;
    }

    if (registration.accommodation > 0) {
      doc.text('Accommodation:', totalsX + 2, y + 5);
      doc.text(`Rs. ${(registration.accommodation * 600).toLocaleString('en-IN')}.00`, rightCol - 2, y + 5, { align: 'right' });
      y += 6;
    }

    // Grand total bar
    doc.setFillColor(0, 51, 102);
    doc.rect(totalsX - 5, y, 75, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('GRAND TOTAL:', totalsX, y + 6);
    doc.text(`Rs. ${registration.totalFee.toLocaleString('en-IN')}.00`, rightCol - 2, y + 6, { align: 'right' });
    y += 13;

    // ===== AMOUNT IN WORDS =====
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Amount in Words:', margin, y);
    doc.setFont('helvetica', 'italic');
    const words = `Rupees ${numberToWords(registration.totalFee)} Only`;
    doc.text(words, margin + 32, y);
    y += 4;
    doc.setLineWidth(0.2);
    doc.line(margin, y, rightCol, y);
    y += 5;

    // ===== TERMS & CONDITIONS =====
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 51, 102);
    doc.text('TERMS & CONDITIONS:', margin, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 50);
    const terms = [
      '1. Registration fees are non-refundable once confirmed by PDEU Sports Committee.',
      '2. All participating teams must abide by the Energy Cup \'27 rules and code of conduct.',
      '3. Contingent must report 1 day prior to the event with valid college ID proof.',
      '4. Accommodation is subject to availability; on-campus hostel includes meals.',
      '5. PDEU reserves the right to modify fixtures, venues, and timings without prior notice.',
      '6. This invoice is valid for Energy Cup \'27 only. Please retain for future reference.',
    ];
    terms.forEach(t => {
      doc.text(t, margin + 2, y);
      y += 3.5;
    });

    // ===== SIGNATURE SECTION =====
    y = pageHeight - 45;
    doc.setDrawColor(0, 51, 102);
    doc.setLineWidth(0.4);
    doc.line(margin, y, rightCol, y);

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Customer Acknowledgement', margin + 2, y + 5);
    doc.text('For PDEU Sports Committee', rightCol - 2, y + 5, { align: 'right' });

    y += 13;
    doc.setLineWidth(0.3);
    doc.line(margin, y, margin + 55, y);
    doc.line(rightCol - 55, y, rightCol, y);

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(80, 80, 80);
    doc.text('Authorised Signatory', margin + 2, y + 4);
    doc.text('Authorised Signatory', rightCol - 2, y + 4, { align: 'right' });

    // ===== FOOTER =====
    doc.setDrawColor(255, 106, 31);
    doc.setLineWidth(1);
    doc.line(margin - 5, pageHeight - 20, rightCol + 5, pageHeight - 20);

    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 51, 102);
    doc.text('This is a computer-generated invoice and does not require a physical signature.', pageWidth / 2, pageHeight - 15, { align: 'center' });
    doc.setTextColor(100, 100, 100);
    doc.text(`Generated: ${today.toLocaleString('en-IN')}  |  Energy Cup '27  |  PDEU Gandhinagar`, pageWidth / 2, pageHeight - 11, { align: 'center' });
    doc.setTextColor(242, 101, 34);
    doc.setFont('helvetica', 'bold');
    doc.textWithLink('Follow @sports_pdeu on Instagram', pageWidth / 2, pageHeight - 7, {
      align: 'center',
      url: 'https://www.instagram.com/sports_pdeu/'
    });

    // ===== PAGE 2: VENUE PASS =====
    // Kept on its own page so it can be printed or shown on a phone at the
    // gate without the invoice clutter around it.
    if (passQr) {
      doc.addPage();

      doc.setFillColor(6, 18, 42);
      doc.rect(0, 0, pageWidth, 42, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(20);
      doc.setFont('helvetica', 'bold');
      doc.text("ENERGY CUP '27", pageWidth / 2, 20, { align: 'center' });
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(230, 207, 134);
      doc.text('CONTINGENT ENTRY PASS', pageWidth / 2, 30, { align: 'center' });
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.text('PDEU - Raisan, Gandhinagar', pageWidth / 2, 37, { align: 'center' });

      let py = 58;
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text(String(registration.college || '').slice(0, 42), pageWidth / 2, py, { align: 'center' });

      py += 7;
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(90, 90, 90);
      doc.text(String(registration.city || ''), pageWidth / 2, py, { align: 'center' });

      // The QR itself.
      const qrSize = 72;
      py += 8;
      doc.addImage(passQr, 'PNG', (pageWidth - qrSize) / 2, py, qrSize, qrSize);
      py += qrSize + 9;

      doc.setFontSize(13);
      doc.setFont('courier', 'bold');
      doc.setTextColor(6, 18, 42);
      doc.text(String(registration.registrationId || ''), pageWidth / 2, py, { align: 'center' });

      py += 8;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(90, 90, 90);
      doc.text('Show this code at the registration desk on arrival.', pageWidth / 2, py, { align: 'center' });

      // Who and what is covered by this pass.
      py += 12;
      const squadTotal = Object.values(registration.squads || {}).reduce(
        (a, b) => a + (Number(b) || 0), 0
      );
      const sportNames = (registration.selectedSports || [])
        .map(s => SPORTS_BY_SLUG[s]?.name || s)
        .join(', ');

      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.3);
      doc.line(margin + 10, py, rightCol - 10, py);
      py += 7;

      doc.setFontSize(9);
      doc.setTextColor(0, 0, 0);
      const rows = [
        ['Contingent leader', String(registration.leader || '')],
        ['Phone', String(registration.phone || '')],
        ['Squad members', String(squadTotal)],
        ['Accommodation', registration.accommodation ? `${registration.accommodation} person(s)` : 'None'],
      ];
      rows.forEach(([label, value]) => {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(110, 110, 110);
        doc.text(label, margin + 12, py);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(0, 0, 0);
        doc.text(value, rightCol - 12, py, { align: 'right' });
        py += 6.5;
      });

      py += 2;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(110, 110, 110);
      doc.text('Events', margin + 12, py);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(doc.splitTextToSize(sportNames, 95), rightCol - 12, py, { align: 'right' });

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(120, 120, 120);
      doc.text(
        'This pass is valid for one contingent. Carry college ID proof for every squad member.',
        pageWidth / 2,
        pageHeight - 14,
        { align: 'center' }
      );
    }

    return doc.output('arraybuffer');
  } catch (error) {
    logger.error({ err: error }, 'PDF generation failed');
    throw error;
  }
}

module.exports = { generatePDF };
