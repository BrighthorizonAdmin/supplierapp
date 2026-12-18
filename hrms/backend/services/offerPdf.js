/**
 * HR-105 (decided 17 Dec 2026): the offer letter as a PDF, made on the server from the offer record. HR downloads it; the
 * candidate can download the same letter from their accept-link page while the link is valid.
 *
 * It follows the company's own offer letter template (Employees › Documents › Templates, frontend/src/utils/letters.js:
 * logo, wording, the list of details, the documents to bring and the acceptance line), adapted from the internship letter to
 * a full-time offer: annual CTC and date of joining instead of stipend and internship dates, probation and notice instead of
 * the internship evaluation paragraph.
 * The company's name comes from Settings › Payroll › Company (as payslips and exit letters), never from the page.
 * Probation and notice are the app's defaults for new joiners (probation 6 months, notice 30 days, 15 days during probation).
 */
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ord = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
const letterDate = iso => { const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number); return y ? `${ord(d)} ${MONTHS[m - 1]} ${y}` : ''; };
const money = n => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
const NAVY = '#25225e', SKY = '#4fc3e8';

/**
 * l: { company: { name, address, city }, ref, issued, name, role, department, location, manager, ctc, joiningDate,
 *      acceptBy, probationMonths, noticeDays, noticeProbationDays, revised (count) }  → Promise<Buffer>
 */
function offerPdf(l) {
  return new Promise((resolve, reject) => {
    const co = l.company || {}, cname = co.name || '';
    const doc = new PDFDocument({ size: 'A4', margins: { top: 51, bottom: 51, left: 57, right: 57 }, info: { Title: `Offer letter ${l.name}`, Author: cname } }), out = [];
    doc.on('data', b => out.push(b)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject);
    doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')); doc.registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
    const L = 57, W = doc.page.width - 114, size = 10.5, gap = 3;
    // logo, as in the template: the two shapes and the BHAVE / TECHNOLOGIES word mark
    doc.save().translate(L, 48);
    doc.path('M0 2h24l-9 22H0z').fill(SKY);
    doc.path('M15 24 24 2h12a11 11 0 0 1 7.5 19A12.5 12.5 0 0 1 35 46H2z').fill(NAVY);
    doc.restore();
    doc.font('B').fontSize(26).fillColor(NAVY).text('BHAVE', L + 68, 50, { characterSpacing: 8, lineBreak: false });
    doc.font('B').fontSize(7.5).fillColor(SKY).text('TECHNOLOGIES', L + 69, 81, { characterSpacing: 6.4, lineBreak: false });
    // name and date
    let y = 128;
    doc.font('B').fontSize(size).fillColor('#111').text(l.name, L, y, { width: W / 2 });
    doc.font('R').text(`Date: ${letterDate(l.issued)}`, L + W / 2, y, { width: W / 2, align: 'right' });
    doc.y = y + 30;
    const para = (t, opts = {}) => { doc.font('R').fontSize(size).fillColor('#111').text(t, L, doc.y, { width: W, align: 'justify', lineGap: gap, ...opts }); doc.moveDown(0.8); };
    const bullets = rows => {
      for (const [k, v] of rows) {
        const top = doc.y; doc.font('R').fontSize(size).text('•', L + 22, top, { lineBreak: false });
        doc.font('B').text(k ? `${k}: ` : '', L + 36, top, { width: W - 36, continued: !!v, lineGap: gap }); if (v) doc.font('R').text(v, { width: W - 36, lineGap: gap });
        doc.moveDown(0.15);
      }
      doc.moveDown(0.6);
    };
    para(`Dear ${l.name.trim().split(/\s+/)[0]},`);
    para(`We are pleased to extend to you an offer for the position of ${l.role} at ${cname}. We were impressed by your background and enthusiasm, and we believe you will make a valuable contribution to our team.`);
    para('Here are the details of your employment:');
    bullets([['Position', l.role], ['Department', l.department], ...(l.manager ? [['Reporting To', l.manager]] : []), ['Date of Joining', letterDate(l.joiningDate)], ['Location', l.location],
      ['Annual Cost to Company (CTC)', `${money(l.ctc)} per annum`], ['Probation', `${l.probationMonths} months from your date of joining`],
      ['Notice Period', `${l.noticeProbationDays} days during probation and ${l.noticeDays} days after confirmation`]]);
    para('The detailed salary structure will be shared with you on joining. This offer is subject to the verification of your documents and satisfactory background checks.');
    para(`During the course of your employment, you are expected to follow the policies, procedures, and code of conduct of the organization. A copy of our HR policies will be shared with you upon joining. To confirm your acceptance of this offer, please sign and return a copy of this letter${l.acceptBy ? ` by ${letterDate(l.acceptBy)}` : ''} along with the following photo copies of the documents by your joining date:`);
    bullets([['', 'Copies of academic certificates (10th to Degree or Masters)'], ['', 'PAN Card and Aadhar Card'], ['', 'Passport-size photograph'], ['', 'Bank account details (Account Number, Bank Name, IFSC Code, Branch) – for record purposes only']]);
    para(`We are excited to have you onboard and look forward to your contribution to our team. Welcome to ${cname}.`);
    // sign-off and acceptance line, as in the template
    if (doc.y > doc.page.height - 170) doc.addPage();
    y = doc.y + 10;
    doc.font('R').fontSize(size).fillColor('#111').text('Kind Regards,', L, y);
    doc.font('R').text('HR Team', L, y + 22, { oblique: true });
    doc.moveTo(L + W - 200, y + 48).lineTo(L + W, y + 48).strokeColor('#999').lineWidth(0.8).stroke();
    doc.font('R').fontSize(9).fillColor('#555').text(`Accepted by ${l.name}`, L + W - 200, y + 52, { width: 200 }).text('Signature & date', { width: 200 });
    doc.page.margins.bottom = 0; // the footer sits inside the bottom margin, on this page
    doc.font('R').fontSize(7.5).fillColor('#999').text(`Ref ${l.ref}${l.revised ? ` (revision ${l.revised})` : ''} · generated by the HR system on ${letterDate(l.issued)}`, L, doc.page.height - 40, { width: W, align: 'center', lineBreak: false });
    doc.end();
  });
}

module.exports = { offerPdf, letterDate };
