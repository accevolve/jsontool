/*!
 * jsontool.js — JsonTool.cn 交互增强层（DOM 接线）
 * 依赖：jQuery, JSONFormat(jquery.json.js), xml2json/json2xml, jsonlint,
 *       LosslessJSON, JSONRepair, JsonToolCore, ClipboardJS, toastr
 * 原则：完全复刻原有行为（格式化/压缩/转XML/复制/清空/折叠），增强为 additive；
 *       任何增强依赖缺失时自动降级回原能力，绝不致页面报错。
 */
(function () {
  'use strict';
  var $ = window.jQuery;
  if (!$) return;

  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  $(function () {
    var $src = $('#json-src');
    var $target = $('#json-target');
    if (!$src.length || !$target.length) return; // 非工具页不启用

    var Core = window.JsonToolCore;
    var hasLossless = (typeof LosslessJSON !== 'undefined' && LosslessJSON.parse);
    var hasLint = (typeof jsonlint !== 'undefined');
    var LS_KEY = 'jsontool:last';

    var renderedInput;
    var currentResult = null;
    var outputMode = '';
    var isExampleInput = false;
    var hasCopyableOutput = false;
    var $export = $('.jt-export');

    // Valid year range [2000-01-01, 2100-01-01] UTC in seconds and milliseconds.
    var TS_SEC_MIN = 946684800;
    var TS_SEC_MAX = 4102444800;
    var TS_MS_MIN = 946684800000;
    var TS_MS_MAX = 4102444800000;
    var TS_VALUE_RE = /^"?([1-9]\d{8,9}|[1-9]\d{11,12})"?$/;
    var CHINESE_NON_TIME_SUFFIX_RE = /(?:编号|序号|字段|名称|格式|时区|类型|方式|单位|长度|数量|次数|人数|用户|人员|账号|作者|标识|代码|状态|范围|偏移|差值|耗时|时长|id)$/i;
    var CHINESE_TIME_RE = /(?:时间戳|时间|日期|有效期|过期|截止|创建于|更新于|修改于|发布于|开始于|结束于|生于|生日)(?:[（(][^）)]*[）)])?(?:秒|毫秒)?$/;
    function makeLookup(list) {
      var map = Object.create(null);
      for (var i = 0; i < list.length; i++) map[list[i]] = true;
      return map;
    }
    var TAIL_TIME_TOKENS = makeLookup([
      'time', 'times', 'timestamp', 'timestamps', 'ts',
      'date', 'dates', 'datetime', 'epoch', 'unix', 'unixtime',
      'ctime', 'mtime', 'atime', 'birthtime', 'gmt', 'utc',
      'iat', 'exp', 'nbf', 'deadline', 'expires', 'expired', 'expiry', 'expiration',
      'birthday', 'birthdate',
      'created', 'updated', 'modified', 'published', 'deleted',
      'createtime', 'updatetime', 'modifytime', 'deletetime', 'expiretime',
      'starttime', 'endtime', 'publishtime', 'paytime', 'sendtime', 'logintime',
      'addtime', 'edittime', 'regtime', 'lasttime', 'servertime', 'clienttime', 'eventtime',
      'createdat', 'updatedat', 'deletedat', 'expiredat', 'startedat', 'endedat', 'publishedat', 'finishedat',
      'createdate', 'updatedate', 'startdate', 'enddate', 'expiredate'
    ]);
    var TIME_UNIT_SUFFIXES = makeLookup([
      's', 'sec', 'secs', 'second', 'seconds',
      'ms', 'msec', 'millis', 'millisecond', 'milliseconds',
      'utc', 'gmt', 'unix', 'epoch'
    ]);

    function countToolAction(action) {
      if (!action || !window.ToolActions || isExampleInput) return;
      if (String(getInput()).trim() === '') return;
      ToolActions.count(action);
    }

    function hasTimeKeySemantics(key) {
      if (!key) return false;
      if (/[\u4e00-\u9fff]/.test(key)) {
        if (CHINESE_NON_TIME_SUFFIX_RE.test(key)) return false;
        if (CHINESE_TIME_RE.test(key)) return true;
      }
      var tokens = key
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .replace(/([a-zA-Z])(\d)/g, '$1 $2')
        .replace(/(\d)([a-zA-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
      if (!tokens.length) return false;
      // Strip optional trailing numeric index or unit/timezone qualifier while keeping the core token.
      while (tokens.length > 1 && (TIME_UNIT_SUFFIXES[tokens[tokens.length - 1]] || /^\d+$/.test(tokens[tokens.length - 1]))) {
        tokens.pop();
      }
      var tail = tokens[tokens.length - 1];
      if (TAIL_TIME_TOKENS[tail]) return true;
      return tail === 'at' && tokens.length >= 2;
    }

    function getFieldKey(node) {
      var prev = node && node.previousSibling;
      if (!prev || prev.nodeType !== 3 || prev.nodeValue.trim() !== ':') return '';
      var keyEl = prev.previousSibling;
      if (!keyEl || !keyEl.classList || !keyEl.classList.contains('json_key')) return '';
      var text = keyEl.textContent || '';
      if (text.length >= 2 && text.charAt(0) === '"' && text.charAt(text.length - 1) === '"') {
        text = text.slice(1, -1);
      }
      return text;
    }

    function parseSemanticTimestamp(node) {
      var match = TS_VALUE_RE.exec(node.textContent);
      if (!match) return null;
      var key = getFieldKey(node);
      if (!key && node.parentNode && node.parentNode.getAttribute && node.parentNode.getAttribute('data-type') === 'array') {
        key = getFieldKey(node.parentNode);
      }
      if (!hasTimeKeySemantics(key)) return null;
      var digits = match[1];
      var num = Number(digits);
      var unit = digits.length <= 10 ? 's' : 'ms';
      if (unit === 's' ? (num < TS_SEC_MIN || num > TS_SEC_MAX) : (num < TS_MS_MIN || num > TS_MS_MAX)) {
        return null;
      }
      return TimestampCore.parseTimestamp(digits, unit);
    }

    function linkTimestamps() {
      $target.find('.json_number, .json_string').each(function () {
        var timestamp = parseSemanticTimestamp(this);
        if (!timestamp) return;
        var link = document.createElement('a');
        link.href = '/timestamp';
        link.className = 'jt-time-link';
        link.title = TimestampCore.formatDate(timestamp.ms, 'beijing') + ' 北京时间，点击转换';
        link.textContent = this.textContent;
        this.textContent = '';
        this.appendChild(link);
      });
    }

    function setOutputMode(mode) {
      outputMode = mode;
      $('.xml').toggleClass('is-active', mode === 'xml');
      $('.zip').toggleClass('is-active', mode === 'zip');
    }

    function resetOutput(input) {
      renderedInput = input;
      currentResult = null;
      hasCopyableOutput = false;
      setOutputMode('');
    }

    // ---- 空状态：清空后右侧不留白板，顺带传达「本地处理」隐私卖点 ----
    var EMPTY_HTML = '<div class="jt-empty">'
      + '<div class="jt-empty-mark">{<i>:</i>}</div>'
      + '<div class="jt-empty-main">粘贴或输入 JSON，自动格式化</div>'
      + '<div class="jt-empty-sub"><i class="fa fa-shield"></i>数据仅在浏览器本地处理，不会上传</div>'
      + '</div>';
    function showEmpty() { $target.html(EMPTY_HTML); }

    // ---- 错误展示（行列 + 中文提示 + 出错行）----
    function showError(content, err) {
      if (!Core) { $target.html('<span style="color:#cf222e;font-weight:bold;">' + esc(err && err.message || err) + '</span>'); return; }
      var info = Core.analyzeError(content, err);
      var html = '<div style="color:#cf222e;font-weight:bold;">解析错误</div>';
      if (info.line != null) {
        html += '<div style="color:#666;margin-top:6px;">位置：第 ' + info.line + ' 行'
              + (info.col != null ? '，第 ' + info.col + ' 列' : '') + '</div>';
      }
      if (info.hint) html += '<div style="color:#333;margin-top:6px;">' + esc(info.hint) + '</div>';
      if (info.lineText != null) {
        html += '<pre style="margin-top:8px;background:#fafafa;border:1px solid #eee;padding:8px;overflow:auto;'
              + 'font-family:monospace;white-space:pre;"><code>' + esc(info.lineText)
              + (info.caret ? '\n' + esc(info.caret) : '') + '</code></pre>';
      }
      $target.html(html);
    }

    // ---- 核心渲染管线（复刻原逻辑 + 大整数保真 + 错误增强）----
    function render() {
      var input = getInput();
      resetOutput(input);
      var content = String(input).trim();
      if (content === '') { showEmpty(); return; }

      // XML → JSON（与原逻辑一致）
      if (content.charAt(0) === '<' && content.charAt(content.length - 1) === '>') {
        try {
          content = JSON.stringify($.xml2json(content));
        } catch (e) {
          $target.html('解析错误：<span style="color:#cf222e;font-weight:bold;">' + esc(e.message) + '</span>');
          return;
        }
      }

      try {
        var json = hasLint ? jsonlint.parse(content) : JSON.parse(content);
        var compact = hasLossless
          ? LosslessJSON.stringify(LosslessJSON.parse(content)) : JSON.stringify(json);
        $target.html(new JSONFormat(content, 4).toString());
        currentResult = { json: json, compact: compact };
        hasCopyableOutput = true;
        if ($export.length && window.TimestampCore && /\d{9}/.test(content)) linkTimestamps();
      } catch (e) {
        showError(content, e);
      }
    }

    function renderCurrent() {
      if (getInput() !== renderedInput) render();
    }

    var renderDebounced = debounce(renderCurrent, 200);
    var saveDebounced = debounce(save, 500);
    function onInput() {
      isExampleInput = false;
      renderedInput = undefined;
      currentResult = null;
      hasCopyableOutput = false;
      renderDebounced();
      saveDebounced();
    }

    function getCurrentResult() {
      renderCurrent();
      if (!currentResult && window.toastr) toastr.warning('当前输入没有可用的解析结果');
      return currentResult;
    }

    $target.on('click', '.jt-time-link', function (e) {
      if (getInput() !== renderedInput) {
        e.preventDefault();
        renderCurrent();
        return;
      }
      if (!isExampleInput) save();
      if (window.ToolActions) ToolActions.transfer(e, this.textContent.replace(/"/g, ''), isExampleInput);
    });

    $export.on('click', function (e) {
      var result = getCurrentResult();
      if (!result) { e.preventDefault(); return; }
      if (!window.ToolActions) return;
      var raw = getInput();
      var source = raw.trim().charAt(0) === '<' ? result.compact : raw;
      if (!isExampleInput) save();
      ToolActions.transfer(e, source, isExampleInput);
    });

    // ---- 现有按钮：复刻原行为 ----
    $('.zip').on('click', function (e) {
      e && e.preventDefault();
      var result = getCurrentResult();
      if (!result) return;
      if (outputMode === 'zip') { render(); return; }
      $target.text(result.compact);
      setOutputMode('zip');
      countToolAction('json_zip');
    });

    $('.xml').on('click', function (e) {
      e && e.preventDefault();
      var result = getCurrentResult();
      if (!result) return;
      if (outputMode === 'xml') { render(); return; }
      try {
        var xml = $.json2xml(result.json);
        $target.html('<textarea style="width:100%;height:100%;border:0;resize:none;">' + esc(xml) + '</textarea>');
        setOutputMode('xml');
        countToolAction('json_xml');
      } catch (e2) { if (window.toastr) toastr.error('转换失败'); }
    });

    if (typeof ClipboardJS !== 'undefined') {
      $('.copy').on('click', renderCurrent);
      var clipboard = new ClipboardJS('.copy');
      clipboard.on('success', function (e) {
        if (hasCopyableOutput) countToolAction('json_copy');
        if (window.toastr) { toastr.options.timeOut = 30; toastr.success('已复制'); }
        e.clearSelection();
      });
      clipboard.on('error', function () { if (window.toastr) { toastr.options.timeOut = 30; toastr.error('复制失败'); } });
    }

    $('.clear').on('click', function (e) { e && e.preventDefault(); isExampleInput = false; setInput(''); render(); save(); });

    // ---- 新增：文本转换按钮 ----
    function getInput() { return $src.val(); }
    function setInput(v) { $src.val(v); }
    // 满铺只读文本框：用于无法美化的纯文本结果（如转义串），不塌缩面板
    function showRaw(text) {
      resetOutput(getInput());
      $target.html('<textarea readonly style="width:100%;height:100%;border:0;resize:none;outline:none;font-family:monospace;"></textarea>');
      $target.find('textarea').val(text);
      hasCopyableOutput = String(text).trim() !== '';
    }
    function isJSON(t) {
      t = String(t).trim(); if (t === '') return false;
      try { (hasLossless ? LosslessJSON.parse : JSON.parse)(t); return true; } catch (e) { return false; }
    }
    // 统一转换：改写输入并保持右侧"美化"——结果是合法 JSON 则渲染美化树，否则满铺文本框展示，绝不塌缩；
    // 失败时给出中文 + 行列定位的提示（如 jsonrepair 遇到有歧义、无法安全修复的损坏）
    function transform(fn, label, action) {
      try {
        var raw = getInput();
        var shouldCount = Boolean(action && window.ToolActions && !isExampleInput && String(raw).trim() !== '');
        var out = fn(raw);
        setInput(out);
        if (!isExampleInput) save();
        if (String(out).trim() === '' || isJSON(out)) render();
        else showRaw(out);
        if (shouldCount) ToolActions.count(action);
      } catch (e) {
        var info = (Core && Core.analyzeError) ? Core.analyzeError(getInput(), e) : { raw: (e && e.message) || e };
        var loc = info.line != null ? ('（第 ' + info.line + ' 行' + (info.col != null ? ' 第 ' + info.col + ' 列' : '') + '附近）') : '';
        var hint = info.hint || info.raw;
        if (window.toastr) toastr.error((label || '操作') + '失败' + loc + (hint ? '：' + hint : ''));
      }
    }

    if (Core) {
      $('.repair').on('click', function (e) { e && e.preventDefault(); transform(function (t) { return Core.repairJSON(t); }, '修复', 'json_repair'); });
      $('.unescape').on('click', function (e) { e && e.preventDefault(); transform(function (t) { return Core.unescapeJSONString(t); }, '去转义', 'json_unescape'); });
      $('.escape').on('click', function (e) { e && e.preventDefault(); transform(function (t) { return Core.escapeJSONString(t); }, '转义', 'json_escape'); });
      $('.uni-decode').on('click', function (e) { e && e.preventDefault(); transform(function (t) { return Core.unicodeDecode(t); }, 'Unicode 解码', 'json_uni_decode'); });
      $('.uni-encode').on('click', function (e) { e && e.preventDefault(); transform(function (t) { return Core.unicodeEncode(t); }, 'Unicode 编码', 'json_uni_encode'); });
    }

    // ---- 新增：输出区文本搜索 + 高亮 ----
    var $search = $('#json-search');
    if ($search.length) {
      $search.on('input', debounce(function () { doSearch($search.val()); }, 200));
    }

    // ---- 「转换」下拉：点击开合，点其他任意处关闭 ----
    var $dd = $('.jt-dropdown');
    if ($dd.length) {
      $dd.find('.jt-dropdown-toggle').on('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var open = $dd.toggleClass('open').hasClass('open');
        $(this).attr('aria-expanded', open ? 'true' : 'false');
      });
      $(document).on('click', function () {
        if ($dd.hasClass('open')) { $dd.removeClass('open').find('.jt-dropdown-toggle').attr('aria-expanded', 'false'); }
      });
    }
    function clearHighlights() {
      var marks = $target[0] ? $target[0].querySelectorAll('mark.jt-hit') : [];
      for (var i = 0; i < marks.length; i++) {
        var m = marks[i];
        m.parentNode.replaceChild(document.createTextNode(m.textContent), m);
      }
      if ($target[0] && $target[0].normalize) $target[0].normalize();
    }
    function doSearch(q) {
      renderCurrent();
      clearHighlights();
      var root = $target[0];
      if (!q || !root) return;
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
      var nodes = [], n;
      while ((n = walker.nextNode())) nodes.push(n);
      var ql = q.toLowerCase();
      nodes.forEach(function (node) {
        var text = node.nodeValue, lower = text.toLowerCase(), idx = lower.indexOf(ql);
        if (idx < 0) return;
        var frag = document.createDocumentFragment(), last = 0;
        while (idx >= 0) {
          if (idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)));
          var mark = document.createElement('mark');
          mark.className = 'jt-hit'; mark.style.background = '#ffe58f';
          mark.textContent = text.slice(idx, idx + q.length);
          frag.appendChild(mark);
          last = idx + q.length; idx = lower.indexOf(ql, last);
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(frag, node);
      });
    }

    // ---- 新增：本地持久化（仅本机，不外传）----
    function save() { try { localStorage.setItem(LS_KEY, $src.val()); } catch (e) {} }
    function restore() {
      try { var v = localStorage.getItem(LS_KEY); if (v != null && v !== '') $src.val(v); } catch (e) {}
    }

    // ---- 初始化 ----
    restore();
    isExampleInput = (getInput() === $src[0].defaultValue);
    render();                               // 立即渲染一次（恢复内容或默认示例）
    $src.on('input', onInput);              // input 比 keyup 更全（覆盖粘贴/剪切）
  });
})();
