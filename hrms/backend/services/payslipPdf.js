/**
 * HRM-011: the payslip as a PDF file, made on the server from the frozen payroll figures (the same ones the payslip page shows).
 * Font: DejaVu Sans (free licence, assets/fonts), which has the ₹ sign.
 */
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts'), MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const inr = n => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

/** 25367 → "Twenty-five thousand three hundred sixty-seven rupees only" (Indian grouping: lakh, crore) */
function words(n) {
  n = Math.round(Math.abs(Number(n) || 0)); if (!n) return 'Zero rupees only';
  const one = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const ten = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const two = x => (x < 20 ? one[x] : ten[Math.floor(x / 10)] + (x % 10 ? '-' + one[x % 10] : ''));
  const three = x => [x >= 100 ? one[Math.floor(x / 100)] + ' hundred' : '', two(x % 100)].filter(Boolean).join(' ');
  const parts = [[Math.floor(n / 1e7), 'crore'], [Math.floor(n / 1e5) % 100, 'lakh'], [Math.floor(n / 1e3) % 100, 'thousand'], [n % 1000, '']];
  const s = parts.filter(([v]) => v).map(([v, w]) => (w === 'crore' && v > 99 ? words(v).replace(/ rupees only$/i, '').toLowerCase() : w === '' ? three(v) : two(v)) + (w ? ' ' + w : '')).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1) + ' rupees only';
}

/** Returns a Promise<Buffer>. `s` is the payslip item of GET /api/payroll/payslips/:month/:employeeId. */
function payslipPdf(s) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Payslip ${s.month} ${s.name}`, Author: (s.company && s.company.name) || '' } }), out = [];
    doc.on('data', b => out.push(b)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject);
    doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')); doc.registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
    const L = 48, W = doc.page.width - 96, co = s.company || {}, [y, m] = String(s.month).split('-'), grey = '#666', line = (yy, c = '#ddd') => doc.moveTo(L, yy).lineTo(L + W, yy).strokeColor(c).lineWidth(0.7).stroke();
    // company
    doc.font('B').fontSize(16).fillColor('#111').text(co.name || 'Payslip', L, 48, { width: W });
    const coLine = [co.address, co.city].filter(Boolean).join(', '), ids = [co.gstin && `GSTIN ${co.gstin}`, co.pan && `PAN ${co.pan}`, co.tan && `TAN ${co.tan}`].filter(Boolean).join('   ');
    doc.font('R').fontSize(9).fillColor(grey); if (coLine) doc.text(coLine, { width: W }); if (ids) doc.text(ids, { width: W });
    doc.moveDown(0.6).font('B').fontSize(12).fillColor('#111').text(`Payslip for ${MON[+m - 1]} ${y}`); if (s.status && s.status !== 'Paid') doc.font('B').fontSize(9).fillColor('#b45309').text(`${s.status}: not yet released to the employee`);
    line(doc.y + 6);
    // employee
    const rows = [['Employee', `${s.name} (${s.employeeId})`], ['Designation', s.designation], ['Department', s.department], ['Office', [s.office, s.state].filter(Boolean).join(', ')],
      ['Days paid', `${s.paidDays} of ${s.daysInMonth}${s.lopDays ? ` (loss of pay ${s.lopDays})` : ''}`], ['Monthly gross', inr(s.monthlyGross)], ['Bank', s.bank ? [s.bank.bankName, s.bank.account].filter(Boolean).join(' ') : ''], ['PAN', s.pan], ['UAN', s.bank && s.bank.uan], ['Paid on', s.paidOn]].filter(r => r[1]);
    let top = doc.y + 14; const half = Math.ceil(rows.length / 2), colW = W / 2;
    rows.forEach(([k, v], i) => { const x = L + (i < half ? 0 : colW), yy = top + (i % half) * 17; doc.font('R').fontSize(8.5).fillColor(grey).text(k, x, yy, { width: 80 }); doc.font('R').fontSize(9).fillColor('#111').text(String(v), x + 82, yy, { width: colW - 90, lineBreak: false, ellipsis: true }); });
    top += half * 17 + 10; line(top);
    // earnings | deductions
    const earn = s.earnings || [], ded = s.deductions || [], n = Math.max(earn.length, ded.length), gx = 14;
    const head = (x, t) => { doc.font('B').fontSize(9.5).fillColor('#111').text(t, x, top + 10, { width: colW - gx - 70 }); doc.text('Amount', x + colW - gx - 70, top + 10, { width: 70, align: 'right' }); };
    head(L, 'Earnings'); head(L + colW + gx / 2, 'Deductions'); let yy = top + 30;
    const cell = (x, r) => { if (!r) return; doc.font('R').fontSize(9).fillColor('#111').text(r.label, x, yy, { width: colW - gx - 76 }); doc.text(inr(r.amount), x + colW - gx - 70, yy, { width: 70, align: 'right' }); };
    for (let i = 0; i < n; i++) { const h = Math.max(earn[i] ? doc.heightOfString(earn[i].label, { width: colW - gx - 76 }) : 0, ded[i] ? doc.heightOfString(ded[i].label, { width: colW - gx - 76 }) : 0); cell(L, earn[i]); cell(L + colW + gx / 2, ded[i]); yy += Math.max(h, 11) + 6; }
    line(yy + 2); yy += 8;
    const tot = (x, t, v) => { doc.font('B').fontSize(9.5).fillColor('#111').text(t, x, yy, { width: colW - gx - 76 }); doc.text(inr(v), x + colW - gx - 70, yy, { width: 70, align: 'right' }); };
    tot(L, 'Total earnings', earn.reduce((a, r) => a + r.amount, 0)); tot(L + colW + gx / 2, 'Total deductions', s.totalDeductions != null ? s.totalDeductions : ded.reduce((a, r) => a + r.amount, 0)); yy += 26;
    // net
    doc.roundedRect(L, yy, W, 46, 6).fillColor('#eef4ff').fill(); doc.font('B').fontSize(12).fillColor('#111').text('Net pay', L + 14, yy + 9); doc.text(inr(s.net), L, yy + 9, { width: W - 14, align: 'right' });
    doc.font('R').fontSize(8.5).fillColor(grey).text(words(s.net), L + 14, yy + 28, { width: W - 28 }); yy += 62;
    if (s.employerEsi) { doc.font('R').fontSize(8.5).fillColor(grey).text(`Employer ESI contribution (not deducted from pay): ${inr(s.employerEsi)}`, L, yy, { width: W }); yy = doc.y + 4; }
    const notes = (s.notes || []).filter(x => !/^Monthly gross from/.test(x)); if (notes.length) { doc.font('B').fontSize(8.5).fillColor('#111').text('Notes', L, yy + 4); doc.font('R').fontSize(8).fillColor(grey); notes.forEach(t => doc.text('• ' + t, { width: W })); }
    doc.font('R').fontSize(7.5).fillColor('#999').text('This is a computer-generated payslip and does not need a signature.', L, doc.page.height - 70, { width: W, align: 'center' });
    doc.end();
  });
}

module.exports = { payslipPdf, words };
