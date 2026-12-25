(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TimestampCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BEIJING_OFFSET = 8 * 60 * 60 * 1000;
  var MIN_MS = Date.parse('0001-01-01T00:00:00.000Z');
  var MAX_MS = Date.parse('9999-12-31T23:59:59.999Z') - BEIJING_OFFSET;
  var DATE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/;

  function offset(zone) {
    if (zone === 'beijing') return BEIJING_OFFSET;
    if (zone === 'utc') return 0;
    throw new Error('请选择北京时间或UTC');
  }

  function checkTime(ms) {
    if (!Number.isInteger(ms) || ms < MIN_MS || ms > MAX_MS) {
      throw new Error('北京时间和UTC均需在公元0001至9999年内');
    }
    return ms;
  }

  function parseTimestamp(text, unit) {
    var match = /^[+-]?(\d+)$/.exec(String(text).trim());
    if (!match) throw new Error('请输入整数时间戳');
    if (unit === 'auto') {
      var digits = match[1].length;
      if (digits > 13) throw new Error('超过13位，请手动选择秒或毫秒');
      unit = digits <= 10 ? 's' : 'ms';
    }
    if (unit !== 's' && unit !== 'ms') throw new Error('请选择秒或毫秒');
    var ms = Number(match[0]) * (unit === 's' ? 1000 : 1);
    return { ms: checkTime(ms) || 0, unit: unit };
  }

  function formatDate(ms, zone) {
    var wallTime = new Date(checkTime(ms) + offset(zone));
    return wallTime.toISOString().slice(0, -1).replace('T', ' ');
  }

  function parseDate(text, zone) {
    var parts = DATE_PATTERN.exec(String(text).trim());
    if (!parts) throw new Error('请按YYYY-MM-DD HH:mm:ss格式输入日期时间');
    var fraction = ((parts[4] || '') + '000').slice(0, 3);
    var iso = parts[1] + 'T' + (parts[2] || '00:00') + ':' + (parts[3] || '00') + '.' + fraction + 'Z';
    // Parse in UTC and reject calendar rollovers such as February 30 or 24:00.
    var wallTime = new Date(iso);
    if (isNaN(wallTime.getTime()) || wallTime.toISOString() !== iso) {
      throw new Error('日期或时间无效，请检查年月日和时分秒');
    }
    return checkTime(wallTime.getTime() - offset(zone));
  }

  return { parseTimestamp: parseTimestamp, formatDate: formatDate, parseDate: parseDate };
}));
