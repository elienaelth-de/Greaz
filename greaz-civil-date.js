(function (root) {
  'use strict';

  const torontoDate = new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  function today(instant = Date.now()) {
    const fields = Object.fromEntries(torontoDate.formatToParts(new Date(instant))
      .map(({ type, value }) => [type, value]));
    return [fields.year, fields.month, fields.day].join('-');
  }

  const civilDate = { today };
  if (typeof module === 'object' && module.exports) module.exports = civilDate;
  if (root) root.GreazCivilDate = civilDate;
})(typeof window === 'undefined' ? null : window);
