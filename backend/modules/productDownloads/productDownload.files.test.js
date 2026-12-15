const test = require('node:test');
const assert = require('node:assert');
const { safeFileName, fileProblem, KINDS } = require('./productDownload.files');

test('file names keep their meaning but only safe characters', () => {
  assert.equal(safeFileName('POS-80 Driver v7.17 (x64).EXE'), 'POS-80-Driver-v7.17-x64.exe');
  assert.equal(safeFileName('..\\..\\server.zip'), 'server.zip');
  assert.equal(safeFileName('../../etc/a..b.zip'), 'a.b.zip');
  assert.equal(safeFileName('ड्राइवर.zip'), 'file.zip');
});

test('only the right file types are accepted for each kind', () => {
  assert.equal(fileProblem('driver', 'setup.exe', 10), null);
  assert.equal(fileProblem('datasheet', 'Spec.PDF', 10), null);
  assert.match(fileProblem('datasheet', 'setup.exe', 10), /must be PDF/);
  assert.match(fileProblem('driver', 'page.html', 10), /must be ZIP/);
  assert.match(fileProblem('constructor', 'a.zip', 10), /Choose a driver/);
});

test('size limits', () => {
  assert.equal(fileProblem('driver', 'a.zip', KINDS.driver.maxSize), null);
  assert.match(fileProblem('driver', 'a.zip', KINDS.driver.maxSize + 1), /up to 500 MB/);
  assert.match(fileProblem('datasheet', 'a.pdf', KINDS.datasheet.maxSize + 1), /up to 100 MB/);
  assert.match(fileProblem('driver', 'a.zip', 0), /empty/);
});
