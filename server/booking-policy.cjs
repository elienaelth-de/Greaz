'use strict';

const quebecDay = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit'
});

function validBookingDate(date, instant) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T00:00:00.000Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date &&
    date >= quebecDay.format(new Date(instant));
}

module.exports = { validBookingDate };
