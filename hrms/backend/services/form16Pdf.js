/**
 * HR-085: Form 16 Part B (up to FY 2025-26) / the Form 130 salary and tax statement (tax year 2026-27 onwards, title as reported
 * for the Income-tax Rules 2026 – to be confirmed by the CA), made from the frozen payslips and the CA-confirmed rules.
 * Part A comes from TRACES and is uploaded by HR; it is not made here.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const { words } = require('./payslipPdf');

const FONT = path.join(__dirname, '..', 'assets', 'fonts');
const inr = n => (n < 0 ? '−' : '') + '₹' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN');

function form16Pdf(s) {
  return new Promise((resolve, reject) => {
    const title = s.act === '2025' ? 'Form No. 130 – statement of salary and tax deducted (Part B equivalent)' : 'Form No. 16 – Part B';
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${title} ${s.fy} ${s.employee.name}`, Author: (s.company && s.company.name) || '' } }), out = [];
    doc.on('data', b => out.push(b)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject);
    doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')); doc.registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
    const L = 48, W = doc.page.width - 96, co = s.company || {}, grey = '#666', line = yy => doc.moveTo(L, yy).lineTo(L + W, yy).strokeColor('#ccc').lineWidth(0.7).stroke();
    doc.font('B').fontSize(13).fillColor('#111').text(title, L, 48, { width: W });
    doc.font('R').fontSize(9).fillColor(grey).text(`${s.act === '2025' ? 'Tax year' : 'Financial year'} ${s.fy} (1 April ${s.fy.slice(0, 4)} – 31 March ${+s.fy.slice(0, 4) + 1}) · Income-tax Act, ${s.act === '2025' ? '2025' : '1961'}`, L, doc.y + 2, { width: W });
    let yy = doc.y + 10; line(yy); yy += 8;
    const kv = (rows, x, w) => { let y0 = yy; for (const [k, v] of rows) { doc.font('R').fontSize(9).fillColor(grey).text(k, x, y0, { width: 120 }); doc.font('R').fillColor('#111').text(v || '—', x + 122, y0, { width: w - 122 }); y0 = doc.y + 3; } return y0; };
    const a = kv([['Employer', co.name], ['Address', [co.address, co.city].filter(Boolean).join(', ')], ['TAN', co.tan], ['PAN', co.pan]], L, W / 2 - 8);
    const b2 = kv([['Employee', `${s.employee.name} (${s.employee.employeeId})`], ['PAN', s.employee.pan], ['Designation', s.employee.designation], ['Regime', s.regime === 'new' ? 'New regime' : 'Old regime']], L + W / 2 + 8, W / 2 - 8);
    yy = Math.max(a, b2) + 6; line(yy); yy += 8;
    const t = s.tax, rows = [
      ['1. Gross salary (from payslips)', s.pay.gross],
      ...t.lines.map(([k, v]) => [`   Less: ${k}`, -v]),
      ['2. Total income (rounded to ₹10)', t.taxable],
      ['3. Tax on total income (after rebate)', t.slabTax],
      ['4. Surcharge', t.surcharge],
      ['5. Health and education cess', t.cess],
      ['6. Tax payable (rounded to ₹10)', t.tax],
      ['7. Tax deducted by this employer (payslips)', s.tdsByEmployer],
      ...(s.previousEmployerTds ? [['8. Tax deducted by the previous employer (Form 12B, verified)', s.previousEmployerTds]] : []),
      [s.balance >= 0 ? 'Tax still payable' : 'Tax deducted in excess', Math.abs(s.balance)],
    ];
    for (const [k, v] of rows) {
      const bold = /^\d\.|^Tax/.test(k); doc.font(bold ? 'B' : 'R').fontSize(9.5).fillColor('#111').text(k, L, yy, { width: W - 130 });
      doc.font(bold ? 'B' : 'R').text(inr(v), L + W - 125, yy, { width: 125, align: 'right' }); yy = doc.y + 4;
    }
    yy += 4; line(yy); yy += 8;
    doc.font('R').fontSize(8.5).fillColor(grey).text(`Tax payable in words: ${words(t.tax)}.`, L, yy, { width: W });
    if (s.perMonth.length) { doc.text(`Months with payslips: ${s.perMonth.map(m => m.month).join(', ')}.`, L, doc.y + 4, { width: W }); }
    doc.text('Made by the HRMS from the frozen payslips and the tax rules confirmed by the company\'s CA. Deductions count only where HR verified the proof. Check against Part A (TRACES), which HR uploads separately.', L, doc.y + 6, { width: W });
    doc.font('R').fontSize(9).fillColor('#111').text(`Verification: ${s.signatory ? `${s.signatory.name}, ${s.signatory.designation}${s.signatory.place ? ', ' + s.signatory.place : ''}` : '(authorised signatory to be set in payroll settings)'}`, L, doc.y + 14, { width: W });
    doc.end();
  });
}
module.exports = { form16Pdf };
