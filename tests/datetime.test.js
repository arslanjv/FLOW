const test = require('node:test');
const assert = require('node:assert');
globalThis.Flow = {};
require('../assets/www/js/expr.js');
const F = globalThis.Flow;
const ev = (e, v) => F.evalSource(e, v || {});

test('formatDate: old patterns unchanged, new tokens, literals, time zones', () => {
  const d = '2026-12-05T15:04:09.007Z';
  assert.equal(ev('formatDate("' + d + '", "YYYY-MM-DD HH:mm:ss", "UTC")'), '2026-12-05 15:04:09');
  assert.equal(ev('formatDate("' + d + '", "dddd D MMMM YY, h:mm a", "UTC")'), 'Saturday 5 December 26, 3:04 pm');
  assert.equal(ev('formatDate("' + d + '", "ddd HH:mm:ss.SSS [UTC] Z", "UTC")'), 'sat 15:04:09.007 UTC +00:00');
  assert.equal(ev('formatDate("' + d + '", "YYYY-MM-DD HH:mm Z", "Asia/Karachi")'), '2026-12-05 20:04 +05:00');
  assert.equal(ev('formatDate("2026-12-05T21:04:00Z", "YYYY-MM-DD HH:mm", "Asia/Karachi")'), '2026-12-06 02:04', 'crosses midnight');
  assert.equal(ev('formatDate("' + d + '", "h:mm A ZZ", "America/New_York")'), '10:04 AM -0500');
  assert.equal(ev('formatDate(0, "YYYY", "UTC")'), '1970'); assert.equal(ev('formatDate("2026-01-01T00:30:00Z", "hh A", "UTC")'), '12 AM');
  assert.throws(() => ev('formatDate("' + d + '", "YYYY", "Mars/Base")'), /time zone/);
  assert.throws(() => ev('formatDate("nope", "YYYY")'), /could not read/);
});
test('dateAdd: weeks, months (end of month), years, leap day, negatives', () => {
  const add = (x, n, u) => ev('dateAdd("' + x + '", ' + n + ', "' + u + '")').slice(0, 10);
  assert.equal(add('2026-12-15T12:00:00Z', 1, 'weeks'), '2026-12-22');
  assert.equal(add('2026-01-31T12:00:00Z', 1, 'months'), '2026-02-28');
  assert.equal(add('2024-01-31T12:00:00Z', 1, 'months'), '2024-02-29');
  assert.equal(add('2026-03-31T12:00:00Z', -1, 'months'), '2026-02-28');
  assert.equal(add('2026-12-15T12:00:00Z', 2, 'months'), '2027-02-15');
  assert.equal(add('2024-02-29T12:00:00Z', 1, 'years'), '2025-02-28');
  assert.equal(add('2026-12-15T12:00:00Z', -90, 'minutes').slice(0, 10), '2026-12-15');
  assert.throws(() => ev('dateAdd("2026-01-01", 1.5, "months")'), /whole/);
  assert.throws(() => ev('dateAdd("2026-01-01", 1, "decades")'), /unit must be/);
});
test('dateStart / dateEnd for every unit (phone time zone)', () => {
  const loc = (iso) => { const d = new Date(iso); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()]; };
  const at = '2026-12-16T13:45:30'; // a Wednesday, local time
  assert.deepEqual(loc(ev('dateStart("' + at + '", "minute")')), [2026, 12, 16, 13, 45, 0, 0]);
  assert.deepEqual(loc(ev('dateStart("' + at + '", "hour")')), [2026, 12, 16, 13, 0, 0, 0]);
  assert.deepEqual(loc(ev('dateStart("' + at + '", "day")')), [2026, 12, 16, 0, 0, 0, 0]);
  assert.deepEqual(loc(ev('dateStart("' + at + '", "week")')), [2026, 12, 14, 0, 0, 0, 0], 'Monday');
  assert.deepEqual(loc(ev('dateStart("' + at + '", "month")')), [2026, 12, 1, 0, 0, 0, 0]);
  assert.deepEqual(loc(ev('dateStart("' + at + '", "year")')), [2026, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(loc(ev('dateEnd("' + at + '", "day")')), [2026, 12, 16, 23, 59, 59, 999]);
  assert.deepEqual(loc(ev('dateEnd("' + at + '", "week")')), [2026, 12, 20, 23, 59, 59, 999], 'Sunday');
  assert.deepEqual(loc(ev('dateEnd("' + at + '", "month")')), [2026, 12, 31, 23, 59, 59, 999]);
  assert.deepEqual(loc(ev('dateEnd("2024-02-10T10:00:00", "month")')), [2024, 2, 29, 23, 59, 59, 999]);
  assert.deepEqual(loc(ev('dateEnd("' + at + '", "year")')), [2026, 12, 31, 23, 59, 59, 999]);
  assert.throws(() => ev('dateStart("' + at + '", "decade")'), /unit must be/);
  assert.deepEqual(loc(ev('dateStart("2026-12-14T00:00:00", "week")')), [2026, 12, 14, 0, 0, 0, 0], 'a Monday stays itself');
  assert.deepEqual(loc(ev('dateStart("2026-12-20T23:00:00", "week")')), [2026, 12, 14, 0, 0, 0, 0], 'Sunday goes back six days');
});
test('dateParts: fields, weekday, day of year, zone', () => {
  const p = ev('dateParts("2026-12-31T23:30:00Z", "Asia/Karachi")');
  assert.deepEqual([p.year, p.month, p.day, p.hour, p.minute, p.weekday, p.dayOfYear, p.offsetMinutes], [2027, 1, 1, 4, 30, 'fri', 1, 300]);
  const u = ev('dateParts("2024-12-31T12:00:00Z", "UTC")'); assert.equal(u.dayOfYear, 366); assert.equal(u.weekdayNumber, 2);
  assert.equal(ev('dateParts("2026-06-15T12:00:00Z").iso'), '2026-06-15T12:00:00.000Z');
});
test('dateParse: patterns, am/pm, bad input', () => {
  const loc = (iso) => { const d = new Date(iso); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; };
  assert.deepEqual(loc(ev('dateParse("25/12/2026 18:30", "DD/MM/YYYY HH:mm")')), [2026, 12, 25, 18, 30]);
  assert.deepEqual(loc(ev('dateParse("2026-12-25 06:05 PM", "YYYY-MM-DD hh:mm A")')), [2026, 12, 25, 18, 5]);
  assert.deepEqual(loc(ev('dateParse("2026-12-25 12:00 AM", "YYYY-MM-DD hh:mm A")')), [2026, 12, 25, 0, 0]);
  assert.deepEqual(loc(ev('dateParse("12.05.26", "DD.MM.YY")')), [2026, 5, 12, 0, 0]);
  assert.throws(() => ev('dateParse("31/02/2026", "DD/MM/YYYY")'), /not a real date/);
  assert.throws(() => ev('dateParse("hello", "DD/MM/YYYY")'), /could not match/);
});
