(function () {
  'use strict';

  const byId = id => document.getElementById(id);
  const input = byId('time-input');
  const unit = byId('time-unit');
  const zone = byId('time-zone');
  const table = byId('time-results');
  const copyAll = byId('copy-results');
  const status = byId('time-status');
  function receiveFallback() {
    try {
      const key = 'jsontool:transfer:' + location.pathname.replace(/\.html$/, '');
      if (sessionStorage.getItem(key)) {
        sessionStorage.removeItem(key);
        return { failed: true };
      }
    } catch (error) { /* Storage may be disabled. */ }
    return null;
  }

  const Actions = window.ToolActions || { receive: receiveFallback, count: () => {} };
  const rawIncoming = Actions.receive();
  const transferFailed = Boolean(rawIncoming && rawIncoming.failed);
  const incoming = transferFailed ? null : rawIncoming;
  const pageSize = 100;
  const examples = {
    stamp: input.defaultValue,
    date: '2025-01-01 08:00:00\n2025-01-01 08:00:00.123\n2024-01-01 08:00:00'
  };
  const drafts = {
    stamp: { text: incoming ? incoming.value : examples.stamp, unit: 'auto' },
    date: { text: examples.date, unit: 'ms' }
  };
  let fromDate = false;
  let outputs = [];
  let results = [];
  let pageStart = 0;
  let pending;

  function tick() {
    byId('now').textContent = Math.floor(Date.now() / 1000);
  }

  function convert(text) {
    if (fromDate) {
      const ms = TimestampCore.parseDate(text, zone.value);
      const result = unit.value === 's' ? Math.floor(ms / 1000) : ms;
      return { value: String(result), unit: unit.value };
    }
    const stamp = TimestampCore.parseTimestamp(text, unit.value);
    return { value: TimestampCore.formatDate(stamp.ms, zone.value), unit: stamp.unit };
  }

  function usingExample() {
    return input.value === examples[fromDate ? 'date' : 'stamp']
      || Boolean(!fromDate && incoming && incoming.sample && input.value === incoming.value);
  }

  function usingIncoming() {
    return Boolean(!fromDate && incoming && !incoming.sample && input.value === incoming.value);
  }

  async function copy(text, result = true) {
    const countCopy = result && !usingExample();
    try {
      await navigator.clipboard.writeText(text);
      status.classList.remove('tool-error');
      status.textContent = '已复制到剪贴板';
      if (countCopy) Actions.count(usingIncoming() ? 'time_copy_from_json' : 'time_copy');
    } catch (error) {
      status.classList.add('tool-error');
      status.textContent = '浏览器未允许复制，请选中结果手动复制。';
    }
  }

  function addRow(index, result) {
    const row = table.tBodies[0].insertRow();
    row.insertCell().textContent = index + 1;
    const cell = row.insertCell();
    if (result.error) {
      cell.colSpan = 3;
      cell.className = 'tool-error';
      cell.textContent = result.error;
      return;
    }
    cell.className = 'time-value';
    cell.textContent = result.value;
    row.insertCell().textContent = result.unit === 's' ? '秒' : '毫秒';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'jt-btn';
    button.setAttribute('aria-label', '复制第' + (index + 1) + '行结果');
    button.innerHTML = '<i class="fa fa-copy" aria-hidden="true"></i>';
    button.addEventListener('click', () => copy(result.value));
    row.insertCell().append(button);
  }

  function showPage(start) {
    pageStart = start;
    table.tBodies[0].replaceChildren();
    for (const result of results.slice(start, start + pageSize)) addRow(result.index, result);
    byId('time-pages').hidden = results.length <= pageSize;
    byId('time-range').textContent = (start / pageSize + 1) + '/' + Math.ceil(results.length / pageSize);
    byId('previous-results').disabled = start === 0;
    byId('next-results').disabled = start + pageSize >= results.length;
    table.parentElement.scrollTop = 0;
  }

  function render() {
    clearTimeout(pending);
    status.textContent = '';
    const lines = input.value.split('\n');
    outputs = [];
    results = [];
    let valid = 0;
    let errors = 0;
    let firstError = 0;
    lines.forEach((line, index) => {
      if (!line.trim()) {
        outputs.push('');
        return;
      }
      try {
        const result = convert(line);
        outputs.push(result.value);
        results.push({ index, ...result });
        valid++;
      } catch (error) {
        if (!errors) firstError = results.length;
        results.push({ index, error: error.message });
        errors++;
      }
    });
    showPage(Math.floor(firstError / pageSize) * pageSize);
    table.hidden = valid + errors === 0;
    byId('time-empty').hidden = !table.hidden;
    copyAll.disabled = !valid || errors > 0;
    const total = '已转换' + valid + '条';
    byId('time-count').textContent = errors ? total + '，请修正' + errors + '行' : total;
    if (valid && !errors && !usingExample() && !usingIncoming()) {
      Actions.count('time_convert');
      if (fromDate) Actions.count('date_convert');
      if (valid > 1) Actions.count('time_batch');
    }
  }

  function changeMode(dateInput) {
    if (fromDate === dateInput) return;
    drafts[fromDate ? 'date' : 'stamp'] = { text: input.value, unit: unit.value };
    fromDate = dateInput;
    const draft = drafts[fromDate ? 'date' : 'stamp'];
    input.value = draft.text;
    unit.options[0].hidden = unit.options[0].disabled = fromDate;
    unit.value = draft.unit;
    unit.setAttribute('aria-label', fromDate ? '输出时间戳单位' : '时间戳单位');
    byId('time-label').closest('.panel-tools').append(fromDate ? zone : unit);
    byId('time-heading').parentNode.append(fromDate ? unit : zone);
    byId('to-date').setAttribute('aria-pressed', String(!fromDate));
    byId('to-stamp').setAttribute('aria-pressed', String(fromDate));
    byId('time-label').textContent = fromDate ? '日期时间' : 'Unix时间戳';
    byId('time-heading').textContent = fromDate ? 'Unix时间戳' : '日期时间';
    input.placeholder = fromDate ? 'YYYY-MM-DD HH:mm:ss.SSS，每行一个…' : '输入时间戳，每行一个…';
    render();
  }

  byId('to-date').addEventListener('click', () => changeMode(false));
  byId('to-stamp').addEventListener('click', () => changeMode(true));
  byId('previous-results').addEventListener('click', () => showPage(pageStart - pageSize));
  byId('next-results').addEventListener('click', () => showPage(pageStart + pageSize));
  byId('copy-now').addEventListener('click', () => copy(byId('now').textContent, false));
  copyAll.addEventListener('click', () => copy(outputs.join('\n')));
  byId('use-now').addEventListener('click', () => {
    const now = Date.now();
    input.value = fromDate ? TimestampCore.formatDate(now, zone.value)
      : String(unit.value === 'ms' ? now : Math.floor(now / 1000));
    render();
  });
  byId('sample').addEventListener('click', () => {
    input.value = examples[fromDate ? 'date' : 'stamp'];
    unit.value = fromDate ? 'ms' : 'auto';
    render();
  });
  byId('clear-input').addEventListener('click', () => {
    input.value = '';
    render();
    input.focus();
  });
  input.addEventListener('input', () => {
    clearTimeout(pending);
    table.hidden = true;
    table.tBodies[0].replaceChildren();
    byId('time-pages').hidden = true;
    copyAll.disabled = true;
    status.textContent = '';
    byId('time-count').textContent = '';
    pending = setTimeout(render, 180);
  });
  zone.addEventListener('change', render);
  unit.addEventListener('change', render);
  tick();
  setInterval(tick, 1000);
  input.value = drafts.stamp.text;
  if (incoming && !incoming.sample) Actions.count('time_from_json');
  render();
  if (transferFailed) {
    status.classList.add('tool-error');
    status.textContent = '临时传值脚本加载失败，请复制数据后粘贴到此处。';
  }
})();
