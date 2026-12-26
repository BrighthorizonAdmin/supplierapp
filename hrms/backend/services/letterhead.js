/**
 * The company letterhead for server-made letters (experience, relieving, full and final settlement): A4 portrait, the logo
 * top left, a faint logo mark in the middle of the page and a navy footer band with the company's contact details and
 * address, repeated on every page. Text stays inside the margins, so it never runs into the footer.
 *
 * The company's name and details come from Settings › Payroll › Company (passed in); the logo is the one uploaded there,
 * or the company mark used on the offer letter when none is uploaded.
 */
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts');
const NAVY = '#25225e', SKY = '#4fc3e8', INK = '#111111', GREY = '#555555';
const L = 57, TOP = 116, BOTTOM = 106, BAND = 76, SIGN_H = 92; // SIGN_H: height of the signature block
// the company logo as on the printed letterhead: a light-blue upper bowl over a navy lower bowl (41 × 53 units), then the
// BHAVE / TECHNOLOGIES word mark. Measured from the letterhead; drawn as vectors so it prints sharp.
const MARK = ['M0 0H26.5A12.1 12.1 0 0 1 26.5 24.2H20L13.6 28.8Z', 'M15.9 22.7H25.75A15.15 15.15 0 0 1 25.75 53H2.3Z'], MARK_W = 41, MARK_H = 53;
const LOGO_SKY = '#4a9fdb';

/** The logo with its top-left corner at (x, y), h points tall (the mark's height). Returns its width. */
function drawLogo(doc, x, y, h = 35) {
  const k = h / MARK_H;
  doc.save().translate(x, y).scale(k); doc.path(MARK[0]).fill(LOGO_SKY); doc.path(MARK[1]).fill(NAVY); doc.restore();
  const wx = x + (MARK_W + 15) * k, big = 29.5 * k / 0.729, small = 8.3 * k / 0.729; // DejaVu Sans Bold cap height 0.729 em
  doc.font('B').fontSize(big).fillColor(NAVY).text('BHAVE', wx, y - 0.2 * big, { characterSpacing: Math.max(0, 19.6 * k - 0.12 * big), lineBreak: false });
  const w1 = doc.x - x;
  doc.font('B').fontSize(small).fillColor(LOGO_SKY).text('TECHNOLOGIES', wx + 0.5 * k, y + 39.3 * k - 0.2 * small, { characterSpacing: Math.max(0, 16.6 * k - 0.68 * small), lineBreak: false });
  return Math.max(w1, doc.x - x);
}

/**
 * opts: { title, company: { name, address, city, phone, email, gstin }, logo: Buffer | null, note: small grey line above the footer }
 * → { doc, done: Promise<Buffer>, L, W, para(blocks), meta(ref, date), heading(text), ensure(h), sign(...) }
 */
function letterDoc({ title, company = {}, logo = null, note = '' }) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: TOP, bottom: BOTTOM, left: L, right: L }, info: { Title: title, Author: company.name || '' } });
  const out = [], done = new Promise((resolve, reject) => { doc.on('data', b => out.push(b)); doc.on('end', () => resolve(Buffer.concat(out))); doc.on('error', reject); });
  doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')); doc.registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
  const PW = doc.page.width, PH = doc.page.height, W = PW - 2 * L;
  let img = null;
  if (logo) { try { img = doc.openImage(logo); } catch (e) { img = null; } } // an unreadable upload falls back to the mark

  const mark = (x, y, k, opacity) => {
    doc.save().translate(x, y).scale(k);
    if (opacity !== undefined) doc.fillOpacity(opacity);
    doc.path(MARK[0]).fill(LOGO_SKY); doc.path(MARK[1]).fill(NAVY);
    doc.restore();
  };
  const decorate = () => {
    const keep = { x: doc.x, y: doc.y, font: doc._font, size: doc._fontSize }, bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // the footer is drawn inside the bottom margin
    // watermark in the middle of the page
    if (img) { const s = Math.min(240 / img.width, 240 / img.height); doc.save().opacity(0.07).image(img, (PW - img.width * s) / 2, (PH - img.height * s) / 2 - 10, { width: img.width * s }).restore(); }
    else mark(PW / 2 - MARK_W / 2 * 4.6, PH / 2 - MARK_H / 2 * 4.6 - 10, 4.6, 0.07);
    // logo, top left
    if (img) doc.image(img, L, 40, { fit: [190, 58] });
    else {
      drawLogo(doc, L, 44, 36);
    }
    // footer band with a small tab on the left, as on the printed letterhead
    const y0 = PH - BAND;
    doc.save().rect(0, y0, PW, BAND).fill(NAVY).restore();
    doc.save().polygon([24, y0 + 1], [24, y0 - 18], [52, y0 + 1]).fill(NAVY).restore();
    const icon = (x, y, glyph) => {
      doc.save().roundedRect(x, y, 15, 15, 2.5).fill(SKY).restore();
      if (glyph === 'pin') { doc.save().circle(x + 7.5, y + 6, 3.2).lineWidth(1.3).stroke('#ffffff').polygon([x + 4.6, y + 7.8], [x + 10.4, y + 7.8], [x + 7.5, y + 12.5]).fill('#ffffff').restore(); }
      else doc.font('R').fontSize(9).fillColor('#ffffff').text(glyph, x, y + 2.2, { width: 15, align: 'center', lineBreak: false });
    };
    const contacts = [['☎', company.phone], ['✉', company.email]].filter(c => c[1]);
    let cy = y0 + (contacts.length === 1 ? 30 : 18);
    for (const [g, v] of contacts) { icon(L + 4, cy - 2, g); doc.font('B').fontSize(9.5).fillColor('#ffffff').text(v, L + 28, cy + 1, { width: W / 2 - 40, lineBreak: false, ellipsis: true }); cy += 24; }
    const xr = L + W / 2 + 10, wr = W / 2 - 34;
    const lines = [[company.address, 'R'], [company.city, 'R'], [company.gstin ? `GST : ${company.gstin}` : '', 'R']].filter(r => r[0]);
    doc.font('B').fontSize(8.6);
    const nameH = doc.heightOfString(String(company.name || '').toUpperCase(), { width: wr });
    doc.font('R').fontSize(8);
    const restH = lines.reduce((a, [t]) => a + doc.heightOfString(t, { width: wr }) + 1, 0);
    let ry = y0 + Math.max(8, (BAND - nameH - restH) / 2);
    if (company.name || lines.length) icon(xr - 26, y0 + BAND / 2 - 8, 'pin');
    if (company.name) { doc.font('B').fontSize(8.6).fillColor('#ffffff').text(String(company.name).toUpperCase(), xr, ry, { width: wr }); ry = doc.y + 1; }
    for (const [t] of lines) { doc.font('R').fontSize(8).fillColor('#ffffff').text(t, xr, ry, { width: wr }); ry = doc.y + 1; }
    if (note) doc.font('R').fontSize(7).fillColor('#9a9a9a').text(note, L, y0 - 15, { width: W - 40, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
    doc.x = keep.x; doc.y = keep.y; doc._font = keep.font; doc.fontSize(keep.size || 10.5).fillColor(INK);
  };
  decorate();
  doc.on('pageAdded', () => { decorate(); doc.x = L; doc.y = TOP; });

  const bottomY = () => PH - doc.page.margins.bottom;
  const ensure = h => { if (doc.y + h > bottomY()) doc.addPage(); };
  const writeRuns = (rs, x, w, opts = {}) => {
    const list = rs.length ? rs : [{ text: '', bold: false }];
    // layout options go on the first fragment only: repeating them on a continued fragment starts a new line (pdfkit 0.15)
    list.forEach((r, i) => { doc.font(r.bold ? 'B' : 'R').fillColor(INK); if (i === 0) doc.text(r.text, x, doc.y, { width: w, lineGap: 3, ...opts, continued: list.length > 1 }); else doc.text(r.text, { continued: i < list.length - 1 }); });
  };
  /** Paragraphs and bulleted lines from letterTemplate.blocks(). */
  const para = (blocks, size = 10.5) => {
    doc.fontSize(size);
    for (const b of blocks) {
      if (b.type === 'li') {
        ensure(size * 1.6);
        const top = doc.y; doc.font('R').fontSize(size).fillColor(INK).text('•', L + 12, top, { lineBreak: false });
        doc.y = top; writeRuns(b.runs, L + 26, W - 26);
        doc.moveDown(b.last ? 0.7 : 0.15);
      } else { ensure(size * 1.6); writeRuns(b.runs, L, W, { align: 'left' }); doc.moveDown(0.7); }
      doc.fontSize(size);
    }
  };
  const meta = (ref, date) => {
    const y = doc.y;
    doc.font('R').fontSize(9.5).fillColor(GREY).text(ref ? `Ref: ${ref}` : '', L, y, { width: W / 2, lineBreak: false });
    doc.text(`Date: ${date}`, L + W / 2, y, { width: W / 2, align: 'right', lineBreak: false });
    doc.x = L; doc.y = y + 20;
  };
  const heading = text => {
    if (!text) return;
    doc.font('B').fontSize(13.5).fillColor(NAVY).text(String(text).toUpperCase(), L, doc.y, { width: W, align: 'center', characterSpacing: 1.2 });
    const y = doc.y + 4; doc.moveTo(L + W / 2 - 40, y).lineTo(L + W / 2 + 40, y).lineWidth(1.4).strokeColor(SKY).stroke();
    doc.x = L; doc.y = y + 13; doc.fillColor(INK);
  };
  /** Signature block(s): left = the company's signatory; right (optional) = the employee's acknowledgement. */
  const sign = ({ closing, name, designation, employee }) => {
    ensure(SIGN_H);
    const y = doc.y + 4, col = employee ? W / 2 - 20 : 220;
    doc.font('R').fontSize(10.5).fillColor(INK).text(closing || '', L, y, { width: col });
    const ly = y + 46;
    doc.moveTo(L, ly).lineTo(L + Math.min(col, 200), ly).lineWidth(0.8).strokeColor('#8a8a8a').stroke();
    let yy = ly + 5;
    if (name) { doc.font('B').fontSize(10).fillColor(INK).text(name, L, yy, { width: col }); yy = doc.y + 1; }
    if (designation) { doc.font('R').fontSize(9.5).fillColor(GREY).text(designation, L, yy, { width: col }); yy = doc.y + 1; }
    doc.font('R').fontSize(9.5).fillColor(GREY).text('Authorised signatory', L, yy, { width: col });
    const leftEnd = doc.y;
    if (employee) {
      const xr = L + W - 200;
      doc.font('R').fontSize(10.5).fillColor(INK).text('Acknowledged by the employee', xr, y, { width: 200 });
      doc.moveTo(xr, ly).lineTo(xr + 200, ly).lineWidth(0.8).strokeColor('#8a8a8a').stroke();
      doc.font('B').fontSize(10).fillColor(INK).text(employee, xr, ly + 5, { width: 200 });
      doc.font('R').fontSize(9.5).fillColor(GREY).text('Signature and date', xr, doc.y + 1, { width: 200 });
      doc.y = Math.max(doc.y, leftEnd);
    }
    doc.x = L; doc.fillColor(INK);
  };
  return { doc, done, L, W, NAVY, SKY, INK, GREY, SIGN_H, para, meta, heading, ensure, sign, bottomY };
}

module.exports = { letterDoc, drawLogo, NAVY, SKY };
