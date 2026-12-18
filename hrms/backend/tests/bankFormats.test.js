/** HR-077: bank salary files. Expected lines for ICICI, PNB and Union Bank are the examples printed in the banks' own documents. */
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../services/bankFormats');
const tpl = k => F.BUILT_IN.find(b => b.key === k);
const person = (o = {}) => ({ employeeId: 'BV-1001', name: 'test payee', holderGiven: true, account: '123456789012', ifsc: 'HDFC0000021', bankName: 'HDFC Bank', amount: 60, reference: 'SAL2612B101E0001', ...o });
const file = (o = {}) => ({ count: 1, total: 60, ref: 'SAL2612B101', seq: 1, date: '2020-09-23', month: '2026-12', setup: {}, ...o });
const lines = (k, f, p) => F.render(tpl(k), f, p).replace(/^\ufeff/, '').split('\r\n');

test('ICICI PAB-SAL: same lines as the example in the bank\'s converter', () => {
  // the converter's own sample: five payments, total 2,000,160, 23 Sep 2020, reference "Cut-off", remark "bene reference"
  const p = [['7000102', 'ABHY0065019', 60], ['000123456789', 'ICIC0000011', 20], ['7000102', 'XNSE0000001', 2000000], ['000123456789', 'ICIC0000011', 30], ['799878', 'XNSE0000001', 50]].map(([account, ifsc, amount], i) => person({ account, ifsc, amount, reference: 'R' + i }));
  const out = lines('icici-pab-sal', file({ count: 5, total: 2000160, ref: 'Cut-off', setup: { debitAccount: '123456789010', corporateId: 'herocorp' } }), p);
  assert.deepEqual(out.map((l, i) => (i > 1 ? l.replace(/SALARY R\d/, 'bene reference') : l.replace('SALARY DEC 2026', 'Test Remarks'))), [
    'FHR|6|09/23/2020|Cut-off|2000160|INR|123456789010|0011^', 'MDR|123456789010|0011|herocorp|2000160|INR|Test Remarks|ICIC0000011|WIB^',
    'MCO|7000102|0011|test payee|60|INR|bene reference|NFT|ABHY0065019^', 'MCW|000123456789|0011|test payee|20|INR|bene reference|ICIC0000011|WIB^', 'MCO|7000102|0011|test payee|2000000|INR|bene reference|NFT|XNSE0000001^',
    'MCW|000123456789|0011|test payee|30|INR|bene reference|ICIC0000011|WIB^', 'MCO|799878|0011|test payee|50|INR|bene reference|NFT|XNSE0000001^', '']);
});
test('PNB: same columns as the example in the user guide', () => {
  const out = lines('pnb-neft', file({ setup: { debitAccount: '1120010101111' } }), [person({ account: '01325400789', ifsc: 'ICIC0000141', amount: 4000 }), person({ account: '01530033797', ifsc: 'PUNB0000000', amount: 1000 })]);
  assert.equal(out[0].replace(/SALARY .*/, 'SALARY'), 'NFT,1120010101111,4000,INR,01325400789,ICIC0000141,SALARY'); assert.match(out[1], /^PMT,1120010101111,1000,INR,01530033797,PUNB0000000,SALARY/);
});
test('Union Bank text and CSV: same columns as the examples in the guides', () => {
  const setup = { corporateId: 'XYZLTD', debitAccount: '566802070000001', debitIfsc: 'UBIN0556688', contactEmail: 'admin@ubi.com', contactMobile: '9999999999' }, p = [person({ account: '11111111112', ifsc: 'ICIC0000001', amount: 1, name: 'BeneficiaryName' })];
  const x = lines('union-txt', file({ seq: 123, setup }), p); assert.equal(x[0], 'FILEHDR|XYZLTD|123|N|SALARY DEC 2026');
  assert.equal(x[1].replace(/SALARY \w+/, 'NEFTRemarks'), 'NEFT|UBIN0556688|566802070000001|ICIC0000001|11111111112|INR|1|NEFTRemarks|BeneficiaryName|admin@ubi.com|9999999999');
  assert.equal(lines('union-csv', file({ setup }), p)[1].split(',').length, 11);
});
test('wrong or missing details stop a payment', () => {
  const e = o => F.checkPerson(tpl('icici-pab-sal'), person(o)).errors;
  assert.deepEqual(e({}), []);
  for (const [o, rx] of [[{ account: '' }, /No account/], [{ account: '12345678' }, /9 to 18/], [{ account: '1234567890123456789' }, /9 to 18/], [{ account: '12345ABC9012' }, /9 to 18/], [{ account: '000000000000' }, /repeated/], [{ ifsc: '' }, /No IFSC/], [{ ifsc: 'HDFC1000021' }, /IFSC must/], [{ ifsc: 'HDFC000002' }, /IFSC must/], [{ amount: 0 }, /Nothing/], [{ amount: -5 }, /Nothing/], [{ amount: 10.5 }, /Nothing/], [{ ifsc: 'ICIC0000011', account: '12345678901' }, /12 digits/], [{ name: 'प्रिया' }, /English letters/]]) assert.match(e(o).join(), rx, JSON.stringify(o));
});
test('names cannot break a line or add a column; long names are cut, numbers never are', () => {
  const s = { debitAccount: '123456789010', corporateId: 'C1' }, l = lines('icici-pab-sal', file({ setup: s }), [person({ name: 'A|B^\r\nMCO|999999999' })]);
  assert.equal(l.length, 4); assert.equal(l[2].split('|').length, 9);
  assert.equal(lines('icici-pab-sal', file({ setup: s }), [person({ name: 'José ' + 'X'.repeat(50) })])[2].split('|')[3].length, 32);
  assert.match(F.checkPerson(tpl('icici-pab-sal'), person({ name: 'X'.repeat(50) })).warnings.join(), /cut to 32/);
  assert.throws(() => F.render(tpl('icici-pab-sal'), file({ setup: { ...s, debitAccount: '1234567890123' } }), [person()]), /longer than 12/);
  assert.throws(() => F.render(tpl('pnb-neft'), file({ setup: {} }), [person()]), /is empty/);
});
test('the plain list cannot run formulas in a spreadsheet', () => assert.match(lines('generic', file(), [person({ name: '=HYPERLINK("x")' })])[1], /"'=HYPERLINK\(""x""\)"/));
test('every built-in bank format names its source; banks without a published layout are only listed', () => {
  for (const b of F.BUILT_IN) if (!b.generic) assert.match(b.source.url, /^https:\/\/[a-z.]+\.bank\.in\//);
  assert.equal(F.NEEDS_SPEC.some(n => F.BUILT_IN.some(b => b.bank === n.bank)), false);
});
const custom = o => ({ bank: 'Test Bank', name: 'Salary', ifscPrefix: 'test', specTitle: 'Spec v1, Dec 2026', layout: 'delimited', delimiter: 'pipe', ext: 'txt', otherCode: 'N', ownCode: 'T', columns: [{ field: 'mode' }, { field: 'account', max: 20 }, { field: 'ifsc' }, { field: 'amount2' }, { text: 'SAL' }], ...o });
test('a format entered by Admin: separated and fixed width', () => {
  const a = F.readCustom(custom({ header: [{ text: 'H' }, { field: 'count' }, { field: 'dateDMY' }] })); assert.deepEqual(a.errors, []);
  assert.deepEqual(F.render({ ...a.value, plainText: true }, file(), [person(), person({ ifsc: 'TEST0000001' })]).split('\r\n'), ['H|1|23/09/2020', 'N|123456789012|HDFC0000021|60.00|SAL', 'T|123456789012|TEST0000001|60.00|SAL', '']);
  const b = F.readCustom(custom({ layout: 'fixed', columns: [{ field: 'account', max: 18, align: 'right', pad: '0' }, { field: 'ifsc', max: 11 }, { field: 'amount', max: 8, align: 'right', pad: '0' }, { text: 'S', max: 3 }] })); assert.deepEqual(b.errors, []);
  assert.equal(F.render(b.value, file(), [person()]), '000000123456789012HDFC000002100000060S  \r\n');
});
test('a format entered by Admin is checked', () => {
  for (const [o, rx] of [[{ columns: [] }, /account number/], [{ columns: [{ field: 'account' }, { field: 'ifsc' }] }, /amount/], [{ columns: [{ field: '__proto__' }] }, /unknown field/], [{ columns: [{ field: 'constructor' }] }, /unknown field/], [{ ifscPrefix: 'T1' }, /four letters/], [{ specTitle: '' }, /document/], [{ delimiter: 'x' }, /separates/], [{ header: [{ field: 'account' }] }, /differs per employee/], [{ otherCode: '' }, /code the bank/i], [{ layout: 'fixed' }, /needs the length/], [{ columns: 'x' }, /account number/]]) assert.match(F.readCustom(custom(o)).errors.map(e => e[1]).join(), rx, JSON.stringify(o));
});
