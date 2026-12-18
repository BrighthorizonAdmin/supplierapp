/** HR-087: the full and final settlement statement (PDF) from the saved settlement: the lines, the amount and why it differs. */
const path = require('path');
const PDFDocument = require('pdfkit');
const { words } = require('./payslipPdf');

const FONT = path.join(__dirname, '..', 'assets', 'fonts');
const inr = n => (n < 0 ? '−' : '') + '₹' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN');
const day = d => (d ? new Date(d).toISOString().slice(0, 10) : '');

function fnfPdf({ company: co = {}, exit: x, employee: e, fnf: f }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Full and final settlement ${x.exitId} ${e.name}`, Author: co.name || '' } }), out = [];
    doc.on('data', b => out.push(b)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject);
    doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')); doc.registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
    const L = 48, W = doc.page.width - 96, grey = '#666', line = yy => doc.moveTo(L, yy).lineTo(L + W, yy).strokeColor('#ccc').lineWidth(0.7).stroke();
    doc.font('B').fontSize(14).fillColor('#111').text(co.name || '', L, 48, { width: W });
    doc.font('R').fontSize(8.5).fillColor(grey).text([[co.address, co.city].filter(Boolean).join(', '), [co.pan && `PAN ${co.pan}`, co.tan && `TAN ${co.tan}`].filter(Boolean).join('   ')].filter(Boolean).join('\n'), L, doc.y + 2, { width: W });
    doc.font('B').fontSize(12).fillColor('#111').text('Full and final settlement statement', L, doc.y + 10, { width: W });
    let yy = doc.y + 8; line(yy); yy += 8;
    const kv = (rows, x0, w) => { let y0 = yy; for (const [k, v] of rows) { doc.font('R').fontSize(9).fillColor(grey).text(k, x0, y0, { width: 110 }); doc.fillColor('#111').text(v || '—', x0 + 112, y0, { width: w - 112 }); y0 = doc.y + 3; } return y0; };
    const a = kv([['Employee', `${e.name} (${e.employeeId})`], ['Designation', e.designation], ['Department', e.department], ['Joined', e.doj]], L, W / 2 - 8);
    const b = kv([['Exit', `${x.exitId} · ${x.type}`], ['Resigned', x.resignationDate], ['Last working day', x.lastWorkingDay], ['Status', f.status === 'Paid' ? `Paid on ${day(f.paidAt)}` : f.status]], L + W / 2 + 8, W / 2 - 8);
    yy = Math.max(a, b) + 6; line(yy); yy += 8;
    doc.font('B').fontSize(9.5).text('Worked out from payroll data', L, yy, { width: W }); yy = doc.y + 4;
    for (const [k, v] of f.lines || []) { doc.font('R').fontSize(9.5).fillColor('#111').text(k, L, yy, { width: W - 130 }); doc.text(inr(v), L + W - 125, yy, { width: 125, align: 'right' }); yy = Math.max(doc.y, yy + 12) + 3; }
    if (f.estimate !== null && f.estimate !== undefined) { doc.font('B').text('Estimate', L, yy, { width: W - 130 }); doc.text(inr(f.estimate), L + W - 125, yy, { width: 125, align: 'right' }); yy = doc.y + 4; }
    if (f.estimate !== f.amt) { doc.font('R').fontSize(9).fillColor(grey).text(`Adjusted by HR: ${inr(f.amt - (f.estimate || 0))}${f.reason ? ` – ${f.reason}` : ''}`, L, yy, { width: W }); yy = doc.y + 4; }
    yy += 2; line(yy); yy += 8;
    const owes = f.amt < 0;
    doc.font('B').fontSize(11).fillColor('#111').text(owes ? 'Amount due from the employee' : 'Net settlement payable', L, yy, { width: W - 130 }); doc.text(inr(Math.abs(f.amt)), L + W - 125, yy, { width: 125, align: 'right' });
    doc.font('R').fontSize(8.5).fillColor(grey).text(`In words: ${words(Math.abs(f.amt))}.`, L, doc.y + 4, { width: W });
    if ((f.closedLoans || []).length) doc.text(`Loans closed by this settlement: ${f.closedLoans.join(', ')}.`, L, doc.y + 4, { width: W });
    doc.text(`Recorded by ${f.by || '—'} on ${day(f.at)}${f.paidBy ? `; marked paid by ${f.paidBy}` : ''}.`, L, doc.y + 4, { width: W });
    doc.end();
  });
}
module.exports = { fnfPdf };
