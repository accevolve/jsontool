(function () {
  'use strict';

  const transferPrefix = 'jsontool:transfer:';
  const sessionLength = 30 * 60 * 1000;
  const actions = new Set([
    'excel_from_json', 'excel_preview', 'excel_export', 'excel_export_from_json', 'excel_export_manual',
    'excel_xlsx', 'excel_csv',
    'time_from_json', 'time_convert', 'time_batch', 'date_convert', 'time_copy', 'time_copy_from_json',
    'json_copy', 'json_zip', 'json_repair', 'json_unescape', 'json_escape',
    'json_uni_decode', 'json_uni_encode', 'json_xml'
  ]);
  const lastAction = new Map();

  // Links always have clean URLs. Only a same-tab navigation can consume the value.
  function transfer(event, value, sample) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const target = event.currentTarget.pathname;
    try {
      sessionStorage.setItem(transferPrefix + target, JSON.stringify({ value, sample, at: Date.now() }));
    } catch (error) {
      event.preventDefault();
      const note = '无法临时传递数据，请复制后从导航打开工具。';
      if (window.toastr) window.toastr.warning(note);
      else window.alert(note);
    }
  }

  function receive() {
    const key = transferPrefix + location.pathname.replace(/\.html$/, '');
    try {
      const pending = sessionStorage.getItem(key);
      if (!pending) return null;
      sessionStorage.removeItem(key);
      const data = JSON.parse(pending);
      if (typeof data.value === 'string' && Date.now() - data.at < 60000) return data;
    } catch (error) { /* Storage may be disabled. */ }
    return null;
  }

  // Count each action once per tab until 30 minutes of inactivity, without a user ID.
  function count(action) {
    if (location.hostname !== 'jsontool.cn' || !actions.has(action) || !window.fetch) return;
    const key = 'jsontool:action:' + action;
    const now = Date.now();
    let previous = lastAction.get(action);
    lastAction.set(action, now);
    try {
      previous = Number(sessionStorage.getItem(key)) || previous;
      sessionStorage.setItem(key, String(now));
    } catch (error) { /* Fall back to page-local deduplication. */ }
    if (previous && now - previous < sessionLength) return;
    fetch('/js/tool-event.txt?' + action, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true
    }).catch(function () { /* Metrics must never block the tool. */ });
  }

  window.ToolActions = { transfer, receive, count };
})();
