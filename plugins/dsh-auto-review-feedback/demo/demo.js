(function () {
  const BREAK_HINTS = {
    ';': {
      name: '命令分隔符',
      short: '命令分隔符',
      detail: '按顺序执行前后两条命令；无论前一条是否成功，都会继续执行下一条。',
    },
    '&&': {
      name: '逻辑与',
      short: '成功才继续',
      detail: '前一条命令成功（退出码为 0）时，才执行后一条命令。',
    },
    '||': {
      name: '逻辑或',
      short: '失败才继续',
      detail: '前一条命令失败（退出码非 0）时，才执行后一条命令。',
    },
    '|': {
      name: '管道',
      short: '传递输出',
      detail: '把前一条命令的标准输出作为后一条命令的标准输入。',
    },
    '|&': {
      name: '管道（含 stderr）',
      short: '含错误输出',
      detail: '把前一条命令的标准输出和标准错误一起传给后一条命令。',
    },
  };

  const OPERATOR_RE = /^(?:&&|\|\||;;|;\||\|&|;|\||2>&1|>&2|>>|<<<|<<|>&|<&|>|<|&|\(|\)|\{|\})/;

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isOperatorStart(text) {
    return OPERATOR_RE.test(text);
  }

  function tokenizeLine(line, baseOffset) {
    const tokens = [];
    let index = 0;
    let atSegmentStart = true;
    while (index < line.length) {
      const char = line[index];
      if (char === ' ' || char === '\t') {
        let end = index + 1;
        while (end < line.length && (line[end] === ' ' || line[end] === '\t')) end += 1;
        tokens.push({ text: line.slice(index, end), start: baseOffset + index, end: baseOffset + end, kind: 'ws' });
        index = end;
        continue;
      }
      if (char === '#') {
        tokens.push({ text: line.slice(index), start: baseOffset + index, end: baseOffset + line.length, kind: 'comment' });
        break;
      }
      if (char === "'" || char === '"') {
        const quote = char;
        let end = index + 1;
        while (end < line.length) {
          if (line[end] === '\\' && quote === '"') {
            end += 2;
            continue;
          }
          if (line[end] === quote) {
            end += 1;
            break;
          }
          end += 1;
        }
        tokens.push({ text: line.slice(index, end), start: baseOffset + index, end: baseOffset + end, kind: 'string' });
        index = end;
        atSegmentStart = false;
        continue;
      }
      const operator = OPERATOR_RE.exec(line.slice(index));
      if (operator !== null) {
        const text = operator[0];
        const hint = BREAK_HINTS[text] === undefined ? undefined : text;
        tokens.push({
          text,
          start: baseOffset + index,
          end: baseOffset + index + text.length,
          kind: 'operator',
          breakOp: hint,
        });
        index += text.length;
        if (hint !== undefined) atSegmentStart = true;
        else atSegmentStart = false;
        continue;
      }
      if (char === '$') {
        const variable = /^\$(?:\{[^}]*\}|[A-Za-z_][A-Za-z0-9_]*|[@*#?$!0-9-])/.exec(line.slice(index));
        const text = variable === null ? char : variable[0];
        tokens.push({ text, start: baseOffset + index, end: baseOffset + index + text.length, kind: 'variable' });
        index += text.length;
        atSegmentStart = false;
        continue;
      }
      let end = index;
      while (end < line.length) {
        const current = line[end];
        if (current === ' ' || current === '\t' || current === "'" || current === '"' || current === '$') break;
        if (current === '#' && end === index) break;
        if (isOperatorStart(line.slice(end))) break;
        end += 1;
      }
      if (end === index) end = index + 1;
      const text = line.slice(index, end);
      let kind = 'plain';
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(text)) kind = 'variable';
      else if (text.startsWith('-')) kind = 'option';
      else if (text.includes('/') || text.startsWith('./') || text.startsWith('../')) kind = 'path';
      if (atSegmentStart && (kind === 'plain' || kind === 'path')) {
        kind = 'command';
        atSegmentStart = false;
      } else if (atSegmentStart && kind !== 'variable') {
        atSegmentStart = false;
      }
      tokens.push({ text, start: baseOffset + index, end: baseOffset + end, kind });
      index = end;
    }
    return tokens;
  }

  function buildSegments(command) {
    const lines = command.split('\n');
    const segments = [];
    let lineOffset = 0;
    lines.forEach((rawLine, lineIndex) => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      const tokens = tokenizeLine(line, lineOffset);
      lineOffset += rawLine.length + 1;
      if (tokens.length === 0) {
        segments.push({ line: lineIndex + 1, continuation: false, tokens: [], breakOp: undefined });
        return;
      }
      let current = [];
      let continuation = false;
      for (const token of tokens) {
        if (current.length === 0 && continuation && token.kind === 'ws') continue;
        current.push(token);
        if (token.breakOp !== undefined) {
          segments.push({
            line: lineIndex + 1,
            continuation,
            tokens: current,
            breakOp: token.breakOp,
          });
          current = [];
          continuation = true;
        }
      }
      if (current.length > 0) {
        segments.push({ line: lineIndex + 1, continuation, tokens: current, breakOp: undefined });
      }
    });
    return segments;
  }

  function lineNumberAtOffset(command, offset) {
    let line = 1;
    const limit = Math.max(0, Math.min(command.length, offset));
    for (let index = 0; index < limit; index += 1) {
      if (command.charCodeAt(index) === 10) line += 1;
    }
    return line;
  }

  function resolveAnnotations(command, annotations) {
    const used = new Set();
    return (annotations || []).map((annotation, index) => {
      let from = 0;
      let found = -1;
      while (from <= command.length) {
        const candidate = command.indexOf(annotation.quote, from);
        if (candidate < 0) break;
        if (!used.has(candidate)) {
          found = candidate;
          break;
        }
        from = candidate + 1;
      }
      if (found < 0) return null;
      used.add(found);
      return {
        ...annotation,
        index: index + 1,
        start: found,
        end: found + annotation.quote.length,
        line: lineNumberAtOffset(command, found),
      };
    }).filter(Boolean);
  }

  function tokenHtml(token, text) {
    return `<span class="tok tok-${escapeHtml(token.kind)}">${escapeHtml(text)}</span>`;
  }

  function breakTokenHtml(token) {
    const hint = BREAK_HINTS[token.breakOp];
    if (hint === undefined) return tokenHtml(token, token.text);
    const symbol = escapeHtml(token.text);
    return `<button type="button" class="break-token" data-hint="${symbol}" aria-expanded="false" aria-label="${escapeHtml(hint.name)}：${escapeHtml(hint.detail)}">${symbol}</button>`;
  }

  function renderTokens(tokens, annotations, pinned, explain) {
    const output = [];
    let openId = null;
    let markHtml = '';
    const closeMark = () => {
      if (openId === null) return;
      output.push(`${markHtml}</mark>`);
      openId = null;
      markHtml = '';
    };
    for (const token of tokens) {
      const overlapping = annotations
        .filter(annotation => annotation.start < token.end && annotation.end > token.start)
        .sort((left, right) => left.start - right.start);
      const pieces = [];
      if (overlapping.length === 0) {
        pieces.push({ start: token.start, end: token.end, text: token.text, annotation: undefined });
      } else {
        const points = new Set([token.start, token.end]);
        for (const annotation of overlapping) {
          if (annotation.start > token.start && annotation.start < token.end) points.add(annotation.start);
          if (annotation.end > token.start && annotation.end < token.end) points.add(annotation.end);
        }
        const ordered = [...points].sort((left, right) => left - right);
        for (let index = 0; index < ordered.length - 1; index += 1) {
          const start = ordered[index];
          const end = ordered[index + 1];
          if (end <= start) continue;
          pieces.push({
            start,
            end,
            text: token.text.slice(start - token.start, end - token.start),
            annotation: overlapping.find(item => item.start <= start && item.end >= end),
          });
        }
      }
      for (const piece of pieces) {
        const wholeToken = piece.start === token.start && piece.end === token.end;
        const html = explain && token.breakOp !== undefined && wholeToken
          ? breakTokenHtml(token)
          : tokenHtml(token, piece.text);
        if (piece.annotation === undefined) {
          closeMark();
          output.push(html);
          continue;
        }
        const id = piece.annotation.index;
        if (openId === id) {
          markHtml += html;
          continue;
        }
        closeMark();
        if (piece.start === piece.annotation.start && !pinned.has(id)) {
          pinned.add(id);
          output.push(`<span class="ann-pin" data-ann="${id}">${id}</span>`);
        }
        openId = id;
        markHtml = `<mark class="ann-mark" data-ann="${id}">${html}`;
      }
    }
    closeMark();
    return output.join('');
  }

  function renderCode(options) {
    const command = options.command || '';
    const explain = options.explain === true;
    const resolved = options.loading ? [] : resolveAnnotations(command, options.annotations);
    const pinned = new Set();
    const segments = buildSegments(command);
    return segments.map((segment) => {
      const gutter = segment.continuation ? '↳' : String(segment.line);
      const title = segment.continuation ? '软换行：仍在同一物理行' : `第 ${segment.line} 个物理行`;
      const content = renderTokens(segment.tokens, resolved, pinned, explain);
      return `<div class="code-row" data-line="${segment.line}">
        <span class="code-gutter${segment.continuation ? ' continuation' : ''}" title="${escapeHtml(title)}">${escapeHtml(gutter)}</span>
        <div class="code-content">${content}</div>
      </div>`;
    }).join('');
  }

  function skeletonCard() {
    return `<div class="skeleton-card" aria-hidden="true">
      <div class="skeleton-pill"></div>
      <div class="skeleton-line w-72"></div>
      <div class="skeleton-line w-90"></div>
      <div class="skeleton-line w-58"></div>
    </div>`;
  }

  function renderRail(options) {
    const command = options.command || '';
    const resolved = options.loading ? [] : resolveAnnotations(command, options.annotations);
    const count = options.loading ? '…' : String(resolved.length);
    const status = options.loading ? '正在定位审查意见…' : '按位置排序';
    const head = `<div class="rail-head"><span>评审批注</span><span class="rail-count">${count}</span><span class="rail-status">${status}</span></div>`;
    if (options.loading) return head + skeletonCard() + skeletonCard();
    if (resolved.length === 0) {
      return head + '<div class="annotation-card"><div class="annotation-note">审查意见没有指向命令中的具体片段。</div></div>';
    }
    return head + resolved.map(annotation => `<article class="annotation-card" data-ann="${annotation.index}">
      <div class="annotation-head">
        <span class="annotation-num">${annotation.index}</span>
        <span class="annotation-title">${escapeHtml(annotation.title)}</span>
        <span class="annotation-loc">L${annotation.line}</span>
      </div>
      <p class="annotation-note">${escapeHtml(annotation.note)}</p>
      <div class="annotation-quote">${escapeHtml(annotation.quote)}</div>
    </article>`).join('');
  }

  function paintInspector(options) {
    const { codeEl, railEl, command, annotations, loading, explain } = options;
    hideBreakTooltip();
    if (codeEl !== undefined && codeEl !== null) {
      codeEl.dataset.loading = loading === true ? 'true' : 'false';
      codeEl.innerHTML = renderCode({ command, annotations, loading, explain });
      const windowBody = codeEl.closest('.window-body');
      if (windowBody !== null) windowBody.classList.toggle('is-loading', loading === true);
    }
    if (railEl !== undefined && railEl !== null) {
      railEl.innerHTML = renderRail({ command, annotations, loading });
    }
  }

  function mountInspector(options) {
    const { codeEl, railEl, command, annotations, autoplay = false } = options;
    const params = new URLSearchParams(window.location.search);
    const explainInput = document.querySelector('[data-explain-toggle]');
    const requestedExplain = params.get('explain') === '1';
    if (explainInput !== null && requestedExplain) explainInput.checked = true;
    const state = {
      command,
      annotations,
      loading: autoplay,
      explain: explainInput !== null ? explainInput.checked : requestedExplain,
    };
    let timer;
    const paint = () => {
      paintInspector({
        codeEl,
        railEl,
        command: state.command,
        annotations: state.annotations,
        loading: state.loading,
        explain: state.explain,
      });
    };
    const showLoading = () => {
      window.clearTimeout(timer);
      state.loading = true;
      paint();
      timer = window.setTimeout(() => {
        state.loading = false;
        paint();
      }, 1600);
    };
    if (explainInput !== null) {
      explainInput.addEventListener('change', () => {
        state.explain = explainInput.checked;
        paint();
      });
    }
    const replay = document.querySelector('[data-replay]');
    if (replay !== null) replay.addEventListener('click', showLoading);
    if (autoplay) showLoading();
    else paint();
  }

  function hydrate() {
    document.querySelectorAll('[data-command-snippet]').forEach((element) => {
      const source = element.dataset.commandSnippet === 'long' ? 'reviewCommandLong' : 'reviewCommand';
      element.textContent = window.DEMO_DATA[source];
    });
    const useLongReason = document.body.dataset.reason === 'long';
    const reasonZh = useLongReason
      ? (window.DEMO_DATA.reviewReasonLongZh ?? window.DEMO_DATA.reviewReasonZh)
      : window.DEMO_DATA.reviewReasonZh;
    const reasonEn = useLongReason
      ? (window.DEMO_DATA.reviewReasonLongEn ?? window.DEMO_DATA.reviewReasonEn)
      : window.DEMO_DATA.reviewReasonEn;
    document.querySelectorAll('[data-reason-text]').forEach((element) => {
      element.dataset.reasonZh = reasonZh;
      element.dataset.reasonEn = reasonEn;
      element.dataset.showing = 'zh';
      element.textContent = reasonZh;
    });
    refreshReasonOverflow();
    window.requestAnimationFrame(refreshReasonOverflow);
  }

  function refreshReasonOverflow() {
    document.querySelectorAll('[data-reason-card]').forEach((card) => {
      const text = card.querySelector('.reason-text');
      const button = card.querySelector('[data-reason-expand]');
      if (text === null || button === null) return;
      const expanded = card.classList.contains('is-expanded');
      if (expanded) card.classList.remove('is-expanded');
      const overflowing = text.scrollHeight > text.clientHeight + 1;
      if (expanded) card.classList.add('is-expanded');
      card.classList.toggle('has-overflow', overflowing);
      button.hidden = !overflowing;
      if (overflowing) button.textContent = expanded ? '收起' : '展开';
      button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    });
  }

  function setAnnotationActive(id, active) {
    if (id === undefined || id === null) return;
    document.querySelectorAll(`[data-ann="${id}"]`).forEach((element) => {
      if (active) element.classList.add('is-active');
      else element.classList.remove('is-active');
    });
  }

  let breakTooltip = null;
  let activeBreakToken = null;
  let breakPinned = false;

  function ensureBreakTooltip() {
    if (breakTooltip === null) {
      breakTooltip = document.createElement('div');
      breakTooltip.className = 'break-tooltip';
      breakTooltip.setAttribute('role', 'tooltip');
      document.body.append(breakTooltip);
    }
    return breakTooltip;
  }

  function hideBreakTooltip() {
    if (activeBreakToken !== null) activeBreakToken.setAttribute('aria-expanded', 'false');
    activeBreakToken = null;
    breakPinned = false;
    if (breakTooltip !== null) breakTooltip.style.display = 'none';
  }

  function showBreakTooltip(token) {
    const hint = BREAK_HINTS[token.dataset.hint];
    if (hint === undefined) return;
    const tooltip = ensureBreakTooltip();
    const symbol = escapeHtml(token.dataset.hint);
    if (activeBreakToken !== null && activeBreakToken !== token) {
      activeBreakToken.setAttribute('aria-expanded', 'false');
    }
    activeBreakToken = token;
    token.setAttribute('aria-expanded', 'true');
    tooltip.innerHTML = `<strong>${escapeHtml(hint.name)}</strong> ${escapeHtml(hint.detail)}<small>此处按 <code>${symbol}</code> 软换行：即使整条命令能放在一行里，也按运算符分段，便于理解执行顺序。</small>`;
    tooltip.style.display = 'block';
    const rect = token.getBoundingClientRect();
    const phoneScreen = token.closest('.phone-screen');
    const boundary = phoneScreen === null
      ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
      : phoneScreen.getBoundingClientRect();
    const margin = 8;
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const left = Math.min(
      Math.max(rect.right - width, boundary.left + margin),
      boundary.right - width - margin
    );
    let top = rect.bottom + 8;
    if (top + height > boundary.bottom - margin) {
      top = Math.max(rect.top - height - 8, boundary.top + margin);
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  let toastTimer;
  function showToast(message) {
    let toast = document.querySelector('.demo-toast');
    if (toast === null) {
      toast = document.createElement('div');
      toast.className = 'demo-toast';
      toast.setAttribute('role', 'status');
      document.body.append(toast);
    }
    toast.textContent = message;
    window.requestAnimationFrame(() => toast.classList.add('is-visible'));
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 1900);
  }

  function toggleReason(button) {
    const scope = button.closest('.reason-card');
    const text = scope === null ? null : scope.querySelector('.reason-text');
    if (text === null) return;
    const showing = text.dataset.showing === 'en' ? 'en' : 'zh';
    const next = showing === 'zh' ? 'en' : 'zh';
    text.textContent = next === 'zh' ? text.dataset.reasonZh : text.dataset.reasonEn;
    text.dataset.showing = next;
    button.textContent = next === 'zh' ? '查看原文' : '查看译文';
    refreshReasonOverflow();
  }

  function setupSheet() {
    const sheet = document.querySelector('[data-sheet]');
    if (sheet === null) return;
    const host = sheet.closest('[data-sheet-host]') ?? sheet.parentElement;
    const collapsed = host === null ? null : host.querySelector('[data-sheet-collapsed]');
    const open = () => {
      sheet.hidden = false;
      if (collapsed !== null) collapsed.hidden = true;
      host?.classList.add('is-sheet-open');
      sheet.style.transform = '';
      refreshReasonOverflow();
    };
    const close = () => {
      sheet.hidden = true;
      if (collapsed !== null) collapsed.hidden = false;
      host?.classList.remove('is-sheet-open');
      sheet.classList.remove('is-reading', 'is-focus');
      host?.classList.remove('is-reading', 'is-focus');
      sheet.querySelectorAll('[data-reason-card].is-expanded').forEach((card) => card.classList.remove('is-expanded'));
      sheet.style.transform = '';
      refreshReasonOverflow();
    };
    const startCollapsed = new URLSearchParams(window.location.search).get('collapsed') === '1';
    if (startCollapsed) close();
    else open();
    document.querySelectorAll('[data-sheet-open]').forEach((button) => button.addEventListener('click', open));
    sheet.querySelectorAll('[data-sheet-handle]').forEach((handle) => {
      let startY = null;
      let delta = 0;
      const finish = () => {
        if (startY === null) return;
        startY = null;
        sheet.classList.remove('is-dragging');
        host?.classList.remove('is-dragging');
        if (delta > 48) close();
        else sheet.style.transform = '';
        delta = 0;
      };
      handle.addEventListener('pointerdown', (event) => {
        startY = event.clientY;
        delta = 0;
        handle.setPointerCapture?.(event.pointerId);
        sheet.classList.add('is-dragging');
        host?.classList.add('is-dragging');
        event.preventDefault();
      });
      handle.addEventListener('pointermove', (event) => {
        if (startY === null) return;
        delta = Math.max(0, event.clientY - startY);
        sheet.style.transform = `translateY(${delta}px)`;
      });
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
    });
  }

  function applyDemoQueryState() {
    if (new URLSearchParams(window.location.search).get('expanded') !== '1') return;
    const card = document.querySelector('[data-reason-card]');
    if (card === null) return;
    card.classList.add('is-expanded');
    const sheet = card.closest('[data-sheet]');
    if (sheet !== null) {
      const focusMode = sheet.dataset.sheetFocus === 'true';
      sheet.classList.toggle('is-focus', focusMode);
      sheet.classList.toggle('is-reading', !focusMode);
      const host = sheet.closest('[data-sheet-host]');
      if (host !== null) {
        host.classList.toggle('is-focus', focusMode);
        host.classList.toggle('is-reading', !focusMode);
      }
    }
    refreshReasonOverflow();
  }

  function bind() {
    if (document.body.dataset.demoBound === 'true') return;
    document.body.dataset.demoBound = 'true';
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const breakToken = target.closest('.break-token');
      if (breakToken !== null) {
        if (activeBreakToken === breakToken && breakPinned) {
          hideBreakTooltip();
        } else {
          showBreakTooltip(breakToken);
          breakPinned = true;
        }
        event.preventDefault();
        return;
      }
      if (target.closest('.break-tooltip') === null) hideBreakTooltip();
      const expandButton = target.closest('[data-reason-expand]');
      if (expandButton !== null) {
        const card = expandButton.closest('[data-reason-card]');
        if (card !== null) {
          const expanded = card.classList.toggle('is-expanded');
          const sheet = card.closest('[data-sheet]');
          if (sheet !== null) {
            const focusMode = sheet.dataset.sheetFocus === 'true';
            sheet.classList.toggle('is-focus', focusMode && expanded);
            sheet.classList.toggle('is-reading', !focusMode && expanded);
            const host = sheet.closest('[data-sheet-host]');
            if (host !== null) {
              host.classList.toggle('is-focus', focusMode && expanded);
              host.classList.toggle('is-reading', !focusMode && expanded);
            }
          }
          refreshReasonOverflow();
        }
        event.preventDefault();
        return;
      }
      const reasonButton = target.closest('[data-reason-toggle]');
      if (reasonButton !== null) {
        toggleReason(reasonButton);
        event.preventDefault();
        return;
      }
      const action = target.closest('[data-demo-action]');
      if (action !== null) {
        const messages = {
          allow: '演示：将提交 allowed-once，不执行真实工具',
          reject: '演示：将提交 rejected 并转交附言',
          copy: '演示：已复制原始命令（仅演示）',
          raw: '演示：切换为原始命令视图',
          close: '演示：关闭检查器',
        };
        showToast(messages[action.dataset.demoAction] || '演示按钮');
        event.preventDefault();
      }
    });
    document.addEventListener('mouseover', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const breakToken = target.closest('.break-token');
      if (breakToken !== null && !breakPinned) showBreakTooltip(breakToken);
      const element = target.closest('[data-ann]');
      if (element !== null) setAnnotationActive(element.getAttribute('data-ann'), true);
    });
    document.addEventListener('mouseout', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const breakToken = target.closest('.break-token');
      if (breakToken !== null && !breakPinned) hideBreakTooltip();
      const element = target.closest('[data-ann]');
      if (element === null) return;
      const related = event.relatedTarget instanceof Element ? event.relatedTarget.closest('[data-ann]') : null;
      if (related !== null && related.getAttribute('data-ann') === element.getAttribute('data-ann')) return;
      setAnnotationActive(element.getAttribute('data-ann'), false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideBreakTooltip();
    });
    window.addEventListener('scroll', hideBreakTooltip, true);
    window.addEventListener('resize', hideBreakTooltip);
    setupSheet();
    applyDemoQueryState();
  }

  window.DEMO = {
    BREAK_HINTS,
    hydrate,
    bind,
    resolveAnnotations,
    renderCode,
    renderRail,
    paintInspector,
    mountInspector,
    refreshReasonOverflow,
    hideBreakTooltip,
    setupSheet,
    showToast,
  };
}());
