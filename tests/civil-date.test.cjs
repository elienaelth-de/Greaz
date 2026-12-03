const { test } = require('node:test');
const assert = require('node:assert/strict');
const { today } = require('../greaz-civil-date.js');
const { validBookingDate } = require('../server/booking-policy.cjs');

test('Toronto dates change at local midnight in both standard and daylight time', () => {
  const days = [
    ['2026-11-12T00:56:03Z', '2026-11-11'],
    ['2026-11-12T04:59:59Z', '2026-11-11'],
    ['2026-11-12T05:00:00Z', '2026-11-12'],
    ['2026-03-08T06:59:59Z', '2026-03-08'],
    ['2026-03-08T07:00:00Z', '2026-03-08'],
    ['2026-03-09T03:59:59Z', '2026-03-08'],
    ['2026-03-09T04:00:00Z', '2026-03-09'],
    ['2026-11-01T05:59:59Z', '2026-11-01'],
    ['2026-11-01T06:00:00Z', '2026-11-01'],
    ['2027-01-01T01:00:00Z', '2026-12-31']
  ];
  for (const [instant, expected] of days) {
    assert.equal(today(instant), expected, instant);
    assert.equal(validBookingDate(expected, instant), true, instant);
  }
  assert.equal(validBookingDate('2026-11-11', '2026-11-12T05:00:00Z'), false);
  assert.equal(validBookingDate('2027-02-29', '2026-11-12T05:00:00Z'), false);
});
