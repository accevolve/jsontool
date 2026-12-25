(function () {
  'use strict';

  const byId = id => document.getElementById(id);
  const input = byId('table-input');
  const preview = byId('table-preview');
  const picker = byId('table-source');
  const message = byId('preview-message');
  const status = byId('export-status');
  const file = byId('json-file');
  const excel = byId('download-xlsx');
  const csv = byId('download-csv');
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
  const sample = input.defaultValue;
  const previewLimit = 20;
  const columnsPerPage = 50;
  const rawIncoming = Actions.receive();
  const transferFailed = Boolean(rawIncoming && rawIncoming.failed);
  const incoming = transferFailed ? null : rawIncoming;
  let sources = [];
  let columns = [];
  let columnStart = 0;
  let rows = [];
  let pending;
  let revision = 0;

  function usingExample() {
    return input.value === sample || (incoming && incoming.sample && input.value === incoming.value);
  }

  function usingIncoming() {
    return Boolean(incoming && !incoming.sample && input.value === incoming.value);
  }

  function clearPreview(text, error) {
    preview.hidden = true;
    preview.tHead.replaceChildren();
    preview.tBodies[0].replaceChildren();
    message.hidden = false;
    message.textContent = text;
    message.classList.toggle('tool-error', error);
    byId('table-count').textContent = '';
    byId('column-info').textContent = '';
    byId('column-pages').hidden = true;
    status.textContent = '';
    excel.disabled = csv.disabled = true;
    columns = [];
    rows = [];
  }

  function selectColumns() {
    const checked = columns.filter(c => c.selected).length;
    excel.disabled = csv.disabled = checked === 0;
    const all = byId('all-columns');
    all.indeterminate = checked > 0 && checked < columns.length;
    all.checked = checked === columns.length;
    byId('column-info').textContent = '已选' + checked + '/' + columns.length + '列';
    status.textContent = '';
    for (const row of preview.rows) {
      for (let i = 1; i < row.cells.length; i++) {
        row.cells[i].classList.toggle('skip-column', !columns[columnStart + i - 1].selected);
      }
    }
  }

  function checkbox(label, change) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.setAttribute('aria-label', label);
    box.addEventListener('change', () => {
      change(box.checked);
      selectColumns();
    });
    return box;
  }

  function showSource() {
    clearPreview('当前数据源没有可导出的记录。', false);
    rows = sources[picker.selectedIndex].rows;
    columns = TableExport.columnsFor(rows);
    if (!columns.length) return;
    for (const column of columns) column.selected = true;
    renderColumns(0);
    preview.hidden = false;
    message.hidden = true;
    const note = rows.length > previewLimit ? '，预览前' + previewLimit + '行' : '';
    byId('table-count').textContent = '共' + rows.length + '行' + note;
    if (!usingExample() && !usingIncoming()) Actions.count('excel_preview');
  }

  function renderColumns(start) {
    columnStart = start;
    const visible = columns.slice(start, start + columnsPerPage);
    byId('column-pages').hidden = columns.length <= columnsPerPage;
    byId('column-range').textContent = '第' + (start + 1) + '–' + (start + visible.length) + '列';
    byId('previous-columns').disabled = !start;
    byId('next-columns').disabled = start + visible.length === columns.length;
    preview.parentElement.scrollLeft = 0;
    preview.tHead.replaceChildren();
    preview.tBodies[0].replaceChildren();
    const heading = preview.tHead.insertRow();
    const all = checkbox('全选或取消全选', checked => {
      for (const c of columns) c.selected = checked;
      for (const box of heading.querySelectorAll('input')) box.checked = checked;
    });
    all.id = 'all-columns';
    const first = document.createElement('th');
    first.append(all);
    heading.append(first);
    for (const c of visible) {
      const name = c.name || '（空字段名）';
      const box = checkbox('导出列 ' + name, selected => { c.selected = selected; });
      box.checked = c.selected;
      const label = document.createElement('label');
      label.append(box, name);
      const header = document.createElement('th');
      header.title = name;
      header.append(label);
      heading.append(header);
    }
    rows.slice(0, previewLimit).forEach((row, index) => {
      const tr = preview.tBodies[0].insertRow();
      tr.insertCell().textContent = index + 1;
      for (const c of visible) {
        const value = TableExport.cell(row, c);
        const td = tr.insertCell();
        td.textContent = String(value);
        td.title = String(value);
        if (typeof value === 'number') td.className = 'numeric-cell';
      }
    });
    selectColumns();
  }

  function refresh() {
    const text = input.value.trim();
    byId('input-info').textContent = usingExample() ? '示例数据' : input.value.length.toLocaleString('zh-CN') + '个字符';
    if (!text) return clearPreview('粘贴JSON或导入文件即可预览', false);
    try {
      sources = TableExport.readSources(text);
      for (const source of sources) {
        picker.add(new Option(source.path + '（' + source.rows.length + '行）'));
      }
      const collections = sources.slice(1).filter(s => TableExport.hasRecords(s.rows));
      picker.selectedIndex = collections.length === 1 ? sources.indexOf(collections[0]) : 0;
      byId('source-picker').hidden = sources.length === 1;
      showSource();
    } catch (error) {
      const info = JsonToolCore.analyzeError(text, error);
      const location = info.line ? '第' + info.line + '行' + (info.col ? '，第' + info.col + '列' : '') : '';
      const hint = error instanceof SyntaxError && info.hint === info.raw
        ? '请检查JSON的引号、逗号和括号。' : info.hint;
      clearPreview([location, hint].filter(Boolean).join('，'), true);
    }
  }

  function reset() {
    revision++;
    clearTimeout(pending);
    picker.replaceChildren();
    byId('source-picker').hidden = true;
    sources = [];
    clearPreview('正在生成预览…', false);
  }

  function replaceInput(text) {
    reset();
    input.value = text;
    refresh();
  }

  input.addEventListener('input', () => {
    reset();
    pending = setTimeout(refresh, 180);
  });
  picker.addEventListener('change', showSource);
  byId('previous-columns').addEventListener('click', () => renderColumns(columnStart - columnsPerPage));
  byId('next-columns').addEventListener('click', () => renderColumns(columnStart + columnsPerPage));
  byId('sample').addEventListener('click', () => replaceInput(sample));
  byId('clear-input').addEventListener('click', () => {
    replaceInput('');
    input.focus();
  });
  byId('import-file').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    reset();
    const request = revision;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer());
      if (request === revision) replaceInput(text);
    } catch (error) {
      if (request === revision) clearPreview('无法读取文件，请另存为UTF-8编码或直接粘贴JSON。', true);
    }
  });

  function download(format) {
    const selected = columns.filter(c => c.selected);
    if (!selected.length) return;
    status.classList.remove('tool-error');
    try {
      const blob = format === 'xlsx' ? TableExport.toExcel(rows, selected) : TableExport.toCSV(rows, selected);
      const link = document.createElement('a');
      link.download = 'data.' + format;
      link.href = URL.createObjectURL(blob);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent = '已生成' + link.download + '，共' + rows.length + '行、' + selected.length + '列。';
      if (!usingExample()) {
        Actions.count('excel_export');
        Actions.count(usingIncoming() ? 'excel_export_from_json' : 'excel_export_manual');
        Actions.count('excel_' + format);
      }
    } catch (error) {
      status.classList.add('tool-error');
      status.textContent = '导出失败。' + error.message;
    }
  }

  csv.addEventListener('click', () => download('csv'));
  excel.addEventListener('click', () => download('xlsx'));
  if (incoming && !incoming.sample) Actions.count('excel_from_json');
  replaceInput(incoming ? incoming.value : input.value);
  if (transferFailed) {
    status.classList.add('tool-error');
    status.textContent = '临时传值脚本加载失败，请复制数据后粘贴到此处。';
  }
})();
