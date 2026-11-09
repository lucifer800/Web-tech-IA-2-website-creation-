const jsPDF = require('jspdf').jsPDF;

function generatePDF(registration) {
  try {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    doc.setFillColor(7, 9, 13);
    doc.rect(0, 0, pageWidth, 50, 'F');

    doc.setTextColor(255, 106, 31);
    doc.setFontSize(32);
    doc.text('ENERGY CUP', 20, 35);
    doc.text("'27", 100, 35);

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(24);
    doc.text('REGISTRATION CERTIFICATE', 20, 80);

    doc.setFontSize(12);
    doc.text(`Registration ID: ${registration.registrationId}`, 20, 110);
    doc.text(`Date: ${new Date().toLocaleDateString()}`, 20, 125);

    doc.setFontSize(14);
    doc.text('Registered Contingent', 20, 150);
    doc.setFontSize(11);
    doc.text(`College: ${registration.college}`, 25, 165);
    doc.text(`City: ${registration.city}`, 25, 175);
    doc.text(`Contact: ${registration.leader} (${registration.phone})`, 25, 185);

    doc.setFontSize(14);
    doc.text('Selected Sports', 20, 210);
    doc.setFontSize(11);
    let yPos = 225;
    registration.selectedSports.forEach((sport, i) => {
      const squad = registration.squads[sport.toLowerCase().replace(/ /g, '-')] || '-';
      doc.text(`${i + 1}. ${sport} (${squad} players)`, 25, yPos);
      yPos += 8;
    });

    doc.setFontSize(12);
    doc.text(`Total Fee: ₹${registration.totalFee}`, 20, yPos + 15);

    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text('Energy Cup \'27 | PDEU | Gandhinagar', 20, pageHeight - 20);

    return doc.output('arraybuffer');
  } catch (error) {
    console.error('PDF generation error:', error);
    throw error;
  }
}

module.exports = { generatePDF };
