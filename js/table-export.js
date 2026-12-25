(function () {
  'use strict';

  const scalarColumn = Symbol('scalar');
  const isNumber = value => value instanceof LosslessJSON.LosslessNumber;
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value) && !isNumber(value);

  function readSources(text) {
    // lossless-json uses ordinary objects internally. Refuse keys it cannot round-trip.
    if (/__proto__|isLosslessNumber|\\u/.test(text)) {
      JSON.parse(text, (key, value) => {
        if (key === '__proto__' || key === 'isLosslessNumber') {
          throw new Error('字段“' + key + '”与解析器保留字段冲突，请重命名后再导出。');
        }
        return value;
      });
    }
    const root = LosslessJSON.parse(text);
    if (!Array.isArray(root) && !isRecord(root)) throw new Error('请输入JSON对象或数组。');
    const sources = [{ path: '$', rows: Array.isArray(root) ? root : [root] }];
    function collect(record, path) {
      for (const key of Object.keys(record)) {
        const value = record[key];
        if (!Array.isArray(value) && !isRecord(value)) continue;
        const child = path + (/^[a-zA-Z_$][\w$]*$/.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']');
        if (Array.isArray(value)) sources.push({ path: child, rows: value });
        else collect(value, child);
      }
    }
    if (isRecord(root)) collect(root, '$');
    return sources;
  }

  function columnsFor(rows) {
    const keys = new Set();
    for (const row of rows) {
      if (isRecord(row)) Object.keys(row).forEach(key => keys.add(key));
      else keys.add(scalarColumn);
    }
    let name = '值';
    while (keys.has(name)) name += '（数组元素）';
    return Array.from(keys, key => ({ key, name: key === scalarColumn ? name : key }));
  }

  function cell(row, column) {
    let value;
    if (isRecord(row)) {
      if (!Object.prototype.hasOwnProperty.call(row, column.key)) return '';
      value = row[column.key];
    } else {
      if (column.key !== scalarColumn) return '';
      value = row;
    }
    if (isNumber(value)) {
      const raw = value.toString();
      // Excel stores at most 15 significant decimal digits in numeric cells.
      const digits = raw.split(/[eE]/)[0].replace(/[-.]/g, '').replace(/^0+/, '');
      const number = Number(raw);
      if (digits.length > 15 || !LosslessJSON.isSafeNumber(raw) || Object.is(number, -0)) return raw;
      if (number !== 0 && Math.abs(number) < 2.2250738585072014e-308) return raw;
      return number;
    }
    if (value === null) return 'null';
    return typeof value === 'object' ? LosslessJSON.stringify(value) : value;
  }

  function csvField(value) {
    let text = String(value);
    // Keep spreadsheet applications from evaluating untrusted headers and string cells.
    if (typeof value === 'string' && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(text)
        && !/^-\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) text = '\t' + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCSV(rows, columns) {
    if (rows.length * columns.length > 5000000) {
      throw new Error('单次CSV导出最多500万个数据单元格，请减少勾选列或拆分数据。');
    }
    const lines = [columns.map(c => csvField(c.name)).join(',')];
    for (const row of rows) lines.push(columns.map(c => csvField(cell(row, c))).join(','));
    return new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  }

  function toExcel(rows, columns) {
    if (!window.XLSX) throw new Error('Excel组件加载失败，请刷新重试或下载CSV。');
    if (rows.length + 1 > 1048576 || columns.length > 16384) {
      throw new Error('数据超出Excel工作表的行列上限，请缩小范围或下载CSV。');
    }
    if (rows.length * columns.length > 500000) {
      throw new Error('单次Excel导出最多50万个数据单元格，请减少勾选列或下载CSV。');
    }
    const data = [columns.map(c => c.name)];
    for (const row of rows) data.push(columns.map(c => cell(row, c)));
    const widths = columns.map(() => 12);
    for (const row of data) {
      row.forEach((value, i) => {
        if (typeof value === 'string') {
          if (value.length > 32767) {
            throw new Error('单元格超过Excel的32,767字符限制，请调整所选列或下载CSV。');
          }
          // Escape literal OOXML character sequences before the workbook writer sees them.
          row[i] = value.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_');
        }
        if (widths[i] < 48) {
          const width = String(value).slice(0, 48).replace(/[^\x00-\x7F]/g, '  ').length + 3;
          widths[i] = Math.max(widths[i], Math.min(width, 48));
        }
      });
    }
    const sheet = XLSX.utils.aoa_to_sheet(data, { dense: true });
    sheet['!cols'] = widths.map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, '数据');
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx', bookSST: true, compression: true });
    return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  window.TableExport = { readSources, columnsFor, cell, toCSV, toExcel, hasRecords: rows => rows.some(isRecord) };
})();
