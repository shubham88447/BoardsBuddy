/**
 * BoardsBuddy AI Study Assistant Frontend Controller
 * Handles floating launcher, desktop side drawer / mobile bottom sheet,
 * PDF text-layer selection transfer, region scan + local Tesseract.js OCR,
 * XSS-safe Markdown + Table + MathJax formatting, 300-word validation,
 * and authenticated calls to /api/ai-assistant (zero API keys on client).
 */

const AiAssistant = (function () {
  const WELCOME_MESSAGE =
    "Hi! I'm your BoardsBuddy AI Study Assistant. Select text from your notes, scan a question on the PDF, or type a question — I'll solve it step by step.";

  const TESSERACT_WORKER_PATH = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js';
  const TESSERACT_CORE_PATH = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1';
  const TESSERACT_LANG_PATHS = {
    eng: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
    hin: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/hin@1.0.0/4.0.0_best_int',
    mar: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/mar@1.0.0/4.0.0_best_int'
  };

  let contextProvider = () => ({});
  let scanTriggerHandler = null;
  let isOpen = false;
  let isSending = false;
  let isScanningOcr = false;
  let language = 'english';
  let ocrLang = 'eng';
  let ocrLangUserSelected = false;
  let selectedPdfText = '';
  let scannedImageDataUrl = '';
  let maxInputWords = 300;
  let chatHistory = [];
  const ocrWorkers = new Map();

  let quotaState = {
    authenticated: false,
    is_enabled: true,
    vision_enabled: false,
    user_used: 0,
    daily_user_limit: 3,
    user_remaining: 3,
    global_limit_reached: false,
    cooldown_active: false,
    unavailableReason: null
  };
  let selectionTimer = null;
  let initialized = false;

  const els = {};

  function cacheElements() {
    els.viewerRoot = document.getElementById('viewer-root');
    els.fab = document.getElementById('bb-ai-fab');
    els.fabBadge = document.getElementById('bb-ai-fab-badge');
    els.selectionBtn = document.getElementById('bb-selection-ask-btn');
    els.backdrop = document.getElementById('bb-ai-backdrop');
    els.panel = document.getElementById('bb-ai-panel');
    els.resizeHandle = document.getElementById('bb-ai-resize-handle');
    els.mobileDragHandle = document.getElementById('bb-ai-mobile-drag-handle');
    els.sizeToggleBtn = document.getElementById('bb-ai-size-toggle');
    els.closeBtn = document.getElementById('bb-ai-close-btn');
    els.clearBtn = document.getElementById('bb-ai-clear-btn');
    els.langBtn = document.getElementById('bb-ai-lang-toggle');
    els.quotaPill = document.getElementById('bb-ai-quota-pill');
    els.contextPill = document.getElementById('bb-ai-study-context-pill');
    els.ocrLangSelect = document.getElementById('bb-ai-ocr-lang');
    els.authBanner = document.getElementById('bb-ai-auth-banner');
    els.authLoginLink = document.getElementById('bb-ai-auth-login-link');
    els.limitBanner = document.getElementById('bb-ai-limit-banner');
    els.messages = document.getElementById('bb-ai-messages');
    els.selectedBox = document.getElementById('bb-ai-selected-box');
    els.selectedTitle = document.getElementById('bb-ai-selected-title');
    els.selectedPreview = document.getElementById('bb-ai-selected-preview');
    els.scanThumb = document.getElementById('bb-ai-scan-thumb');
    els.ocrProgress = document.getElementById('bb-ai-ocr-progress');
    els.visionOptRow = document.getElementById('bb-ai-vision-opt-row');
    els.visionOptCheckbox = document.getElementById('bb-ai-vision-checkbox');
    els.findAnswerQuickBtn = document.getElementById('bb-ai-find-answer-btn');
    els.clearSelBtn = document.getElementById('bb-ai-clear-selection-btn');
    els.quickActions = document.getElementById('bb-ai-quick-actions');
    els.form = document.getElementById('bb-ai-form');
    els.input = document.getElementById('bb-ai-input');
    els.scanBtn = document.getElementById('bb-ai-scan-btn');
    els.sendBtn = document.getElementById('bb-ai-send-btn');
    els.wordCount = document.getElementById('bb-ai-word-count');
  }

  function escapeHtml(value) {
    if (window.UI && typeof window.UI.escapeHtml === 'function') {
      return window.UI.escapeHtml(value);
    }
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function countWords(text) {
    const clean = String(text || '').trim();
    if (!clean) return 0;
    return clean.split(/\s+/).filter(Boolean).length;
  }

  function sanitizeMathTex(tex) {
    return String(tex || '')
      // Escape unescaped % inside math mode so it never comments out the rest of the expression
      .replace(/(^|[^\\])%/g, '$1\\%')
      // Normalize Unicode math operators that sometimes upset TeX fonts
      .replace(/\u2212/g, '-')
      // Replace currency symbols (₹ / ¥ / \₹) inside \text{...} with plain Rs. first
      .replace(/\\text\{([^{}]*)\}/g, (_, body) => `\\text{${body.replace(/\\?(?:₹|¥)/g, 'Rs. ')}}`)
      // Replace any remaining currency symbol outside \text{...} with \text{Rs. } for MathJax CHTML
      .replace(/\\?(?:₹|¥)/g, '\\text{Rs. }')
      .trim();
  }

  /**
   * XSS-safe Markdown, Table, List, and LaTeX formatter that preserves MathJax delimiters ($...$, $$...$$).
   */
  function formatAiResponseHtml(rawText) {
    if (!rawText) return '';

    const normalized = String(rawText).replace(/\r\n/g, '\n').trim();
    const mathTokens = [];
    const codeTokens = [];

    // 1. Extract fenced code blocks first so inner $, *, | aren't altered
    let text = normalized.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeTokens.length;
      const safeCode = escapeHtml(code.trimEnd());
      const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
      codeTokens.push(`<pre class="bb-ai-pre"><code${langAttr}>${safeCode}</code></pre>`);
      return `@@BB_CODE_BLOCK_${idx}@@`;
    });

    // 2. Extract LaTeX blocks ($$...$$, \[...\], $...$, \(...\)) preserving delimiters for MathJax
    const protectMath = (regex, wrapper = 'inline', hasLeadingPrefix = false) => {
      text = text.replace(regex, (match, g1, g2) => {
        const prefix = hasLeadingPrefix ? (g1 || '') : '';
        const rawInner = hasLeadingPrefix ? g2 : g1;
        const cleanTex = sanitizeMathTex(rawInner !== undefined ? rawInner : match);
        const idx = mathTokens.length;
        const safeInner = escapeHtml(cleanTex);
        const attrRaw = escapeHtml(rawInner !== undefined ? rawInner : match);
        if (wrapper === 'block') {
          mathTokens.push(`<div class="bb-ai-math-block" data-raw-tex="${attrRaw}">$$${safeInner}$$</div>`);
        } else {
          mathTokens.push(`${escapeHtml(prefix)}<span class="bb-ai-math-inline" data-raw-tex="${attrRaw}">$${safeInner}$</span>`);
        }
        return `@@BB_MATH_${idx}@@`;
      });
    };

    protectMath(/\$\$([\s\S]*?)\$\$/g, 'block', false);
    protectMath(/\\\[([\s\S]*?)\\\]/g, 'block', false);
    protectMath(/\\\(([\s\S]*?)\\\)/g, 'inline', false);
    // Match single-line inline $...$ cleanly (supporting escaped \$, \%, etc.)
    protectMath(/(^|[^\\])\$((?:\\.|[^\n$\\]){1,280}?)\$/g, 'inline', true);

    // 3. Extract inline code `...` (recovering accidental $ wrapped inside code only if literal backticked LaTeX wasn't used)
    text = text.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push(`<code>${escapeHtml(code)}</code>`);
      return `@@BB_CODE_INLINE_${idx}@@`;
    });

    // Helper for inline formatting on an escaped single line
    const formatInline = (line) => {
      let out = escapeHtml(line)
        .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
        .replace(/(^|[\s(>])\*([^*\n]+?)\*(?=[\s.,!?:;)<]|$)/g, '$1<em>$2</em>');

      out = out.replace(/@@BB_MATH_(\d+)@@/g, (_, idx) => mathTokens[Number(idx)] || '');
      out = out.replace(/@@BB_CODE_INLINE_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)] || '');
      return out;
    };

    const splitTableRow = (rowLine) => {
      let trimmed = rowLine.trim();
      if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
      if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
      return trimmed.split('|').map(cell => cell.trim());
    };

    const isTableSeparator = (line) => {
      const trimmed = line.trim();
      if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
      const cells = splitTableRow(trimmed);
      return cells.length > 0 && cells.every(c => /^:?-{2,}:?$/.test(c));
    };

    // Expand any compressed single-line pipe tables (e.g. "| A | B | | :--- | :--- | | C | D |")
    text = text.replace(/\|\s+\|\s*(?=:?-{2,}|\w|\*\*)/g, '|\n| ');

    const lines = text.split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block token alone on line
      const codeBlockMatch = trimmed.match(/^@@BB_CODE_BLOCK_(\d+)@@$/);
      if (codeBlockMatch) {
        blocks.push(codeTokens[Number(codeBlockMatch[1])] || '');
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        blocks.push('<hr class="bb-ai-hr">');
        i++;
        continue;
      }

      // Markdown headings
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = Math.min(4, Math.max(2, headingMatch[1].length + 1));
        blocks.push(`<h${level}>${formatInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Markdown Table
      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(trimmed);
        i += 2; // skip header & separator
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparator(lines[i])) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }
        const thHtml = headers.map(h => `<th>${formatInline(h)}</th>`).join('');
        const tbHtml = bodyRows.map(cols => {
          const cells = headers.map((_, idx) => `<td>${formatInline(cols[idx] || '')}</td>`).join('');
          return `<tr>${cells}</tr>`;
        }).join('');
        blocks.push(
          `<div class="bb-ai-table-wrap"><table class="bb-ai-table"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`
        );
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        blocks.push(`<blockquote class="bb-ai-quote">${quoteLines.map(formatInline).join('<br>')}</blockquote>`);
        continue;
      }

      // Unordered list (*, -, •)
      if (/^(?:[-*]|\u2022)\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^(?:[-*]|\u2022)\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInline(lines[i].trim().replace(/^(?:[-*]|\u2022)\s+/, ''))}</li>`);
          i++;
        }
        blocks.push(`<ul class="bb-ai-list">${items.join('')}</ul>`);
        continue;
      }

      // Ordered list (1., 2.)
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInline(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
          i++;
        }
        blocks.push(`<ol class="bb-ai-list">${items.join('')}</ol>`);
        continue;
      }

      // Standard paragraph lines until next blank/block element
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (!cur) break;
        if (
          /^@@BB_CODE_BLOCK_\d+@@$/.test(cur) ||
          /^(?:-{3,}|\*{3,}|_{3,})$/.test(cur) ||
          /^#{1,4}\s+/.test(cur) ||
          cur.startsWith('>') ||
          /^(?:[-*]|\u2022)\s+/.test(cur) ||
          /^\d+\.\s+/.test(cur) ||
          (cur.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(formatInline(lines[i]));
        i++;
      }
      blocks.push(`<p>${paraLines.join('<br>')}</p>`);
    }

    let html = blocks.join('\n');
    html = html.replace(/@@BB_CODE_BLOCK_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)] || '');
    html = html.replace(/@@BB_MATH_(\d+)@@/g, (_, idx) => mathTokens[Number(idx)] || '');
    return html;
  }

  function getSelectedTextInsideStudyArea() {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

    const text = String(sel.toString() || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2) return null;

    const range = sel.getRangeAt(0);
    const commonNode = range.commonAncestorContainer?.nodeType === 1
      ? range.commonAncestorContainer
      : range.commonAncestorContainer?.parentElement;

    if (!commonNode) return null;

    const pdfLayer = document.getElementById('pdf-text-layer');
    const articleArea = document.getElementById('formatted-content-area');
    const inPdf = pdfLayer && pdfLayer.contains(commonNode);
    const inNotes = articleArea && articleArea.contains(commonNode);

    if (!inPdf && !inNotes) return null;

    const rect = range.getBoundingClientRect();
    return { text, rect };
  }

  function hideSelectionChip() {
    els.selectionBtn?.classList.add('hidden');
  }

  function positionSelectionChip(rect) {
    if (!els.selectionBtn || !rect || (!rect.width && !rect.height)) {
      hideSelectionChip();
      return;
    }

    els.selectionBtn.classList.remove('hidden');
    const btnWidth = els.selectionBtn.offsetWidth || 88;
    const btnHeight = els.selectionBtn.offsetHeight || 34;

    let top = rect.top - btnHeight - 8;
    if (top < 12) top = rect.bottom + 8;
    top = Math.min(window.innerHeight - btnHeight - 12, Math.max(12, top));

    let left = rect.left + (rect.width / 2) - (btnWidth / 2);
    left = Math.min(window.innerWidth - btnWidth - 12, Math.max(12, left));

    els.selectionBtn.style.top = `${Math.round(top)}px`;
    els.selectionBtn.style.left = `${Math.round(left)}px`;
  }

  function setSelectedContext(text, { imageDataUrl = '', title = 'Selected PDF Text' } = {}) {
    const cleaned = String(text || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    selectedPdfText = cleaned;
    if (imageDataUrl !== undefined) {
      scannedImageDataUrl = imageDataUrl || '';
    }

    if (els.selectedTitle) {
      els.selectedTitle.textContent = title;
    }

    if (els.selectedBox && els.selectedPreview) {
      const hasAttachment = Boolean(cleaned || scannedImageDataUrl);
      if (hasAttachment) {
        if (cleaned) {
          els.selectedPreview.value = cleaned;
          els.selectedPreview.classList.remove('hidden');
        } else {
          els.selectedPreview.value = '';
          els.selectedPreview.classList.add('hidden');
        }

        if (els.scanThumb) {
          if (scannedImageDataUrl) {
            els.scanThumb.src = scannedImageDataUrl;
            els.scanThumb.classList.remove('hidden');
          } else {
            els.scanThumb.src = '';
            els.scanThumb.classList.add('hidden');
          }
        }

        if (els.visionOptRow) {
          const allowVisionToggle = Boolean(scannedImageDataUrl && quotaState.vision_enabled);
          els.visionOptRow.classList.toggle('hidden', !allowVisionToggle);
          if (els.visionOptCheckbox) {
            // Scanned region boxes include diagrams, crosswords, and Hindi/Marathi layouts — attach image automatically when Vision is enabled
            els.visionOptCheckbox.checked = allowVisionToggle;
          }
        }

        if (els.findAnswerQuickBtn) {
          els.findAnswerQuickBtn.classList.toggle('hidden', !cleaned && !scannedImageDataUrl);
        }

        els.selectedBox.classList.remove('hidden');
      } else {
        els.selectedPreview.value = '';
        if (els.scanThumb) {
          els.scanThumb.src = '';
          els.scanThumb.classList.add('hidden');
        }
        els.visionOptRow?.classList.add('hidden');
        els.findAnswerQuickBtn?.classList.add('hidden');
        els.selectedBox.classList.add('hidden');
      }
    }

    if (els.fabBadge) {
      els.fabBadge.classList.toggle('hidden', !cleaned || isOpen);
    }

    updateWordCount();
  }

  function detectOcrLangFromContext(ctx) {
    const label = `${ctx?.subject || ''} ${ctx?.title || ''} ${ctx?.chapter || ''}`.toLowerCase();
    if (/\bmarathi\b|मराठी/.test(label)) return 'mar';
    if (/\bhindi\b|हिन्दी|हिंदी|\bsanskrit\b/.test(label)) return 'hin';
    return 'eng';
  }

  function refreshStudyContextPill() {
    const ctx = contextProvider() || {};
    if (!ocrLangUserSelected) {
      ocrLang = detectOcrLangFromContext(ctx);
      if (els.ocrLangSelect && els.ocrLangSelect.value !== ocrLang) {
        els.ocrLangSelect.value = ocrLang;
      }
    }
    if (!els.contextPill) return;
    const parts = [];
    if (ctx.subject) parts.push(ctx.subject);
    if (ctx.className) parts.push(ctx.className);
    if (ctx.chapter) parts.push(ctx.chapter);
    if (ctx.pageNumber) parts.push(`Page ${ctx.pageNumber}`);
    els.contextPill.textContent = parts.length ? parts.join(' • ') : 'General Study Context';
  }

  function updateWordCount() {
    if (!els.wordCount) return false;
    const currentExcerpt = els.selectedPreview && !els.selectedBox?.classList.contains('hidden')
      ? els.selectedPreview.value
      : selectedPdfText;
    selectedPdfText = String(currentExcerpt || '').trim();

    const qWords = countWords(els.input?.value || '');
    const sWords = countWords(selectedPdfText);
    const total = qWords + sWords;

    els.wordCount.textContent = `${total} / ${maxInputWords} words`;
    const overLimit = total > maxInputWords;
    els.wordCount.classList.toggle('over-limit', overLimit);

    const blockedByQuota =
      !quotaState.authenticated ||
      !quotaState.is_enabled ||
      quotaState.global_limit_reached ||
      quotaState.cooldown_active ||
      (quotaState.user_remaining <= 0);

    const sendDisabled = isSending || isScanningOcr || overLimit || blockedByQuota;
    if (els.sendBtn) els.sendBtn.disabled = sendDisabled;
    if (els.findAnswerQuickBtn) els.findAnswerQuickBtn.disabled = sendDisabled;

    return !overLimit;
  }

  function renderWelcomeIfEmpty() {
    if (!els.messages || els.messages.children.length > 0) return;
    appendMessage('assistant', WELCOME_MESSAGE, { skipMath: true });
  }

  function appendMessage(role, text, { isError = false, skipMath = false } = {}) {
    if (!els.messages) return null;

    const msgWrap = document.createElement('div');
    msgWrap.className = `bb-ai-msg bb-ai-msg-${role}${isError ? ' bb-ai-msg-error' : ''}`;

    const bubble = document.createElement('div');
    bubble.className = 'bb-ai-bubble';

    if (role === 'user') {
      bubble.textContent = String(text || '');
    } else if (isError) {
      bubble.textContent = String(text || '');
    } else {
      bubble.innerHTML = formatAiResponseHtml(String(text || ''));
    }

    msgWrap.appendChild(bubble);
    els.messages.appendChild(msgWrap);
    els.messages.scrollTop = els.messages.scrollHeight;

    if (!skipMath && role === 'assistant' && !isError && window.MathJax && typeof window.MathJax.typesetPromise === 'function') {
      window.MathJax.typesetPromise([bubble]).then(() => {
        bubble.querySelectorAll('mjx-merror').forEach((errEl) => {
          const host = errEl.closest('.bb-ai-math-block, .bb-ai-math-inline') || errEl.closest('mjx-container');
          const rawTex = host?.getAttribute?.('data-raw-tex') || errEl.getAttribute('data-mjx-error') || '';
          const cleaned = rawTex
            .replace(/\\text\{([^{}]*)\}/g, '$1')
            .replace(/\\times/g, '×')
            .replace(/\\div/g, '÷')
            .replace(/\\%/g, '%')
            .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1 / $2)')
            .replace(/\\[a-zA-Z]+/g, ' ')
            .replace(/[{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          const fallbackEl = document.createElement(host?.classList?.contains('bb-ai-math-block') ? 'div' : 'span');
          if (host?.classList?.contains('bb-ai-math-block')) {
            fallbackEl.style.fontWeight = '600';
            fallbackEl.style.margin = '0.35rem 0';
          }
          fallbackEl.textContent = cleaned || 'Formula';
          if (host && host.parentNode) {
            host.parentNode.replaceChild(fallbackEl, host);
          }
        });
      }).catch(() => {});
    }

    return msgWrap;
  }

  function showLoadingIndicator(label = 'Thinking step by step...') {
    if (!els.messages) return null;
    const loading = document.createElement('div');
    loading.className = 'bb-ai-msg bb-ai-msg-assistant bb-ai-msg-loading';
    loading.innerHTML = `
      <div class="bb-ai-bubble">
        <span class="bb-ai-typing" aria-label="AI is thinking">
          <span></span><span></span><span></span>
        </span>
        <span class="bb-ai-typing-label">${escapeHtml(label)}</span>
      </div>
    `;
    els.messages.appendChild(loading);
    els.messages.scrollTop = els.messages.scrollHeight;
    return loading;
  }

  function renderQuotaUi() {
    if (els.authBanner && els.authLoginLink) {
      if (!quotaState.authenticated) {
        const dest = window.location.pathname + window.location.search + window.location.hash;
        els.authLoginLink.href = `auth.html?redirect=${encodeURIComponent(dest)}&message=${encodeURIComponent('Sign in to unlock BoardsBuddy AI Study Assistant (3 free questions/day).')}`;
        els.authBanner.classList.remove('hidden');
      } else {
        els.authBanner.classList.add('hidden');
      }
    }

    if (els.limitBanner) {
      let bannerMsg = '';
      if (quotaState.unavailableReason) {
        bannerMsg = quotaState.unavailableReason;
      } else if (!quotaState.is_enabled) {
        bannerMsg = 'AI Study Assistant is temporarily disabled by the administrator.';
      } else if (quotaState.cooldown_active || quotaState.global_limit_reached) {
        bannerMsg = 'AI Assistance has reached its current free usage limit. Please try again later.';
      } else if (quotaState.authenticated && quotaState.user_remaining <= 0) {
        bannerMsg = `You have used all ${quotaState.daily_user_limit} free AI questions for today. Your quota resets tomorrow.`;
      }

      if (bannerMsg) {
        els.limitBanner.textContent = bannerMsg;
        els.limitBanner.classList.remove('hidden');
      } else {
        els.limitBanner.textContent = '';
        els.limitBanner.classList.add('hidden');
      }
    }

    if (els.quotaPill) {
      if (!quotaState.authenticated) {
        els.quotaPill.textContent = 'Sign in • 3 free/day';
      } else if (!quotaState.is_enabled) {
        els.quotaPill.textContent = 'Temporarily off';
      } else if (quotaState.cooldown_active || quotaState.global_limit_reached) {
        els.quotaPill.textContent = 'Free limit reached';
      } else {
        els.quotaPill.textContent = `${quotaState.user_remaining} / ${quotaState.daily_user_limit} left today`;
      }
    }

    updateWordCount();
  }

  async function refreshQuotaStatus() {
    const token = window.AuthService?.getAccessToken ? await window.AuthService.getAccessToken() : null;
    if (!token) {
      quotaState = {
        ...quotaState,
        authenticated: false,
        unavailableReason: null
      };
      renderQuotaUi();
      return;
    }

    quotaState.authenticated = true;

    try {
      const resp = await fetch('/api/ai-assistant', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`
        },
        cache: 'no-store'
      });

      const payload = await resp.json().catch(() => null);
      if (!resp.ok || !payload?.ok) {
        quotaState.unavailableReason =
          resp.status === 404
            ? 'AI backend endpoint (/api/ai-assistant) is unavailable in this environment.'
            : (payload?.error || 'AI Study Assistant is currently unavailable.');
        renderQuotaUi();
        return;
      }

      const st = payload.status || {};
      maxInputWords = Number(st.max_input_words) || 300;
      quotaState = {
        authenticated: true,
        is_enabled: st.is_enabled !== false,
        vision_enabled: Boolean(st.vision_enabled),
        user_used: Number(st.user_used) || 0,
        daily_user_limit: Number(st.daily_user_limit) || 3,
        user_remaining: st.user_remaining !== undefined ? Number(st.user_remaining) : 3,
        global_limit_reached: Boolean(st.global_limit_reached),
        cooldown_active: Boolean(st.cooldown_active),
        unavailableReason: null
      };
      renderQuotaUi();
    } catch {
      quotaState.unavailableReason = 'Unable to reach AI Study Assistant right now.';
      renderQuotaUi();
    }
  }

  function openPanel({ captureSelection = true } = {}) {
    if (!els.panel) return;

    if (captureSelection) {
      const sel = getSelectedTextInsideStudyArea();
      if (sel?.text) {
        setSelectedContext(sel.text, { title: 'Selected PDF Text' });
        hideSelectionChip();
      }
    }

    isOpen = true;
    els.panel.classList.remove('hidden');
    els.backdrop?.classList.remove('hidden');
    els.fab?.classList.add('active');
    els.fab?.setAttribute('aria-expanded', 'true');
    if (els.fabBadge) els.fabBadge.classList.add('hidden');

    els.viewerRoot?.classList.add('ai-panel-open');
    document.body.classList.add('bb-ai-open');

    refreshStudyContextPill();
    renderWelcomeIfEmpty();
    refreshQuotaStatus();

    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('bb-ai-panel-toggle', { detail: { open: true } }));
      if (window.innerWidth >= 960) {
        els.input?.focus();
      }
    }, 60);
  }

  function closePanel() {
    if (!els.panel) return;
    isOpen = false;
    els.panel.classList.add('hidden');
    els.backdrop?.classList.add('hidden');
    els.fab?.classList.remove('active');
    els.fab?.setAttribute('aria-expanded', 'false');

    els.viewerRoot?.classList.remove('ai-panel-open');
    document.body.classList.remove('bb-ai-open');

    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('bb-ai-panel-toggle', { detail: { open: false } }));
    }, 60);
  }

  function clearChat() {
    chatHistory = [];
    if (els.messages) {
      els.messages.innerHTML = '';
    }
    renderWelcomeIfEmpty();
  }

  function cleanOcrText(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      // Rejoin soft-hyphenated English words wrapped across lines
      .replace(/([a-zA-Z]{2,})-\n([a-zA-Z]{2,})/g, '$1$2')
      // Normalize OCR rupee symbol misreads before digits (e.g. ¥ 2,50,590 -> ₹ 2,50,590)
      .replace(/¥\s*(?=[\d,])/g, '₹ ')
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async function getOcrWorker(langCode, onProgress) {
    if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
      throw new Error('Offline OCR engine is still loading. Please try again in a few seconds.');
    }
    const safeLang = TESSERACT_LANG_PATHS[langCode] ? langCode : 'eng';
    if (!ocrWorkers.has(safeLang)) {
      const workerPromise = window.Tesseract.createWorker(safeLang, 1, {
        workerPath: TESSERACT_WORKER_PATH,
        corePath: TESSERACT_CORE_PATH,
        langPath: TESSERACT_LANG_PATHS[safeLang],
        logger: (m) => {
          if (typeof onProgress === 'function' && m?.status) {
            const pct = typeof m.progress === 'number' ? Math.round(m.progress * 100) : null;
            onProgress(m.status, pct);
          }
        }
      }).then(async (worker) => {
        if (typeof worker.setParameters === 'function') {
          try {
            await worker.setParameters({
              tessedit_pageseg_mode: window.Tesseract.PSM?.AUTO || '3',
              preserve_interword_spaces: '1',
              user_defined_dpi: '300'
            });
          } catch (_) {}
        }
        return worker;
      }).catch(err => {
        ocrWorkers.delete(safeLang);
        throw err;
      });
      ocrWorkers.set(safeLang, workerPromise);
    }
    return ocrWorkers.get(safeLang);
  }

  async function handleScannedRegion({ ocrImageSource, previewDataUrl, exactPdfText } = {}) {
    if (!previewDataUrl && !ocrImageSource && !exactPdfText) return;

    openPanel({ captureSelection: false });
    const ctx = contextProvider() || {};
    const activeOcrLang = els.ocrLangSelect?.value || ocrLang || detectOcrLangFromContext(ctx);

    const preExtracted = cleanOcrText(exactPdfText || '');
    if (preExtracted && preExtracted.length >= 10) {
      isScanningOcr = false;
      if (els.ocrProgress) {
        els.ocrProgress.classList.add('hidden');
      }
      setSelectedContext(preExtracted, {
        imageDataUrl: previewDataUrl || '',
        title: quotaState.vision_enabled
          ? 'Scanned Question + Image Crop (Ready)'
          : 'Scanned Question Text (Exact PDF — Editable)'
      });
      if (els.input && !els.input.value.trim()) {
        els.input.value = 'Solve this scanned question step by step.';
      }
      updateWordCount();
      window.UI?.showToast?.(
        quotaState.vision_enabled
          ? 'Question & image crop ready! Click "Find Answer".'
          : 'Question text extracted! Review if needed and click "Find Answer".',
        'success',
        2800
      );
      return;
    }

    isScanningOcr = true;
    setSelectedContext('', {
      imageDataUrl: previewDataUrl || '',
      title: 'Scanned Question Region'
    });
    if (els.ocrProgress) {
      const langName = activeOcrLang === 'hin' ? 'Hindi' : (activeOcrLang === 'mar' ? 'Marathi' : 'English');
      els.ocrProgress.textContent = `Scanning ${langName} text locally (₹0 offline OCR)...`;
      els.ocrProgress.classList.remove('hidden');
    }
    updateWordCount();

    try {
      const worker = await getOcrWorker(activeOcrLang, (status, pct) => {
        if (els.ocrProgress) {
          els.ocrProgress.textContent = pct !== null
            ? `Scanning question (${pct}%)...`
            : `Preparing offline OCR (${status})...`;
        }
      });

      const result = await worker.recognize(ocrImageSource || previewDataUrl);
      const extractedText = cleanOcrText(result?.data?.text || '');

      if (els.ocrProgress) {
        els.ocrProgress.classList.add('hidden');
      }
      isScanningOcr = false;

      if (!extractedText || extractedText.length < 5) {
        setSelectedContext('', {
          imageDataUrl: previewDataUrl || '',
          title: 'Scanned Region'
        });
        window.UI?.showToast?.(
          quotaState.vision_enabled
            ? 'No clear printed text detected — you can send the scanned diagram image with your question.'
            : 'No readable printed text found in that crop. Try cropping closer around the question text.',
          'warning',
          3800
        );
        return;
      }

      setSelectedContext(extractedText, {
        imageDataUrl: previewDataUrl || '',
        title: 'Scanned Question Text (Editable)'
      });

      if (els.input && !els.input.value.trim()) {
        els.input.value = 'Solve this scanned question step by step.';
      }
      updateWordCount();
      window.UI?.showToast?.('Question scanned! Review text if needed and click "Find Answer".', 'success', 2800);
    } catch (err) {
      console.warn('OCR scan warning:', err);
      if (els.ocrProgress) {
        els.ocrProgress.classList.add('hidden');
      }
      isScanningOcr = false;
      updateWordCount();
      window.UI?.showToast?.('Could not run offline OCR: ' + (err?.message || 'Check connection to CDN.'), 'error');
    }
  }

  async function submitQuestion(overrideQuestion = null) {
    if (isSending || isScanningOcr) return;

    const currentExcerpt = els.selectedPreview && !els.selectedBox?.classList.contains('hidden')
      ? els.selectedPreview.value
      : selectedPdfText;
    selectedPdfText = String(currentExcerpt || '').trim();

    const includeVisionImage = Boolean(
      scannedImageDataUrl &&
      quotaState.vision_enabled &&
      els.visionOptCheckbox?.checked
    );

    const questionText = String(overrideQuestion !== null ? overrideQuestion : (els.input?.value || '')).trim();
    if (!questionText && !selectedPdfText && !includeVisionImage) {
      window.UI?.showToast?.('Please type a question, select text, or scan a question first.', 'info');
      els.input?.focus();
      return;
    }

    const effectiveQuestion = questionText || 'Solve this question step by step and explain clearly.';

    if (!quotaState.authenticated) {
      window.UI?.showToast?.('Please sign in to ask the AI Study Assistant.', 'warning');
      renderQuotaUi();
      return;
    }

    const totalWords = countWords(effectiveQuestion) + countWords(selectedPdfText);
    if (totalWords > maxInputWords) {
      window.UI?.showToast?.(`Please keep your question + excerpt under ${maxInputWords} words (currently ${totalWords}).`, 'warning');
      return;
    }

    const token = window.AuthService?.getAccessToken ? await window.AuthService.getAccessToken() : null;
    if (!token) {
      quotaState.authenticated = false;
      renderQuotaUi();
      return;
    }

    isSending = true;
    updateWordCount();

    const userDisplay = selectedPdfText
      ? `${effectiveQuestion}\n\n[Excerpt: ${selectedPdfText.slice(0, 120)}${selectedPdfText.length > 120 ? '...' : ''}]`
      : (includeVisionImage ? `${effectiveQuestion}\n\n[Scanned diagram attached]` : effectiveQuestion);
    appendMessage('user', userDisplay);

    if (overrideQuestion === null && els.input) {
      els.input.value = '';
    }

    const loadingNode = showLoadingIndicator();
    const ctx = contextProvider() || {};

    const payloadBody = {
      question: effectiveQuestion,
      selectedText: selectedPdfText || '',
      language,
      context: {
        board: ctx.board || '',
        boardId: ctx.boardId || '',
        className: ctx.className || '',
        classId: ctx.classId || '',
        subject: ctx.subject || '',
        subjectId: ctx.subjectId || '',
        chapter: ctx.chapter || '',
        chapterId: ctx.chapterId || '',
        title: ctx.title || '',
        pageNumber: ctx.pageNumber || null,
        pageExcerpt: String(ctx.pageExcerpt || '').slice(0, 900)
      },
      history: chatHistory.slice(-4)
    };
    if (includeVisionImage) {
      payloadBody.imageData = scannedImageDataUrl;
    }

    try {
      const resp = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payloadBody)
      });

      const data = await resp.json().catch(() => null);
      loadingNode?.remove();

      if (data?.usage) {
        quotaState.user_used = Number(data.usage.used) ?? quotaState.user_used;
        quotaState.daily_user_limit = Number(data.usage.limit) ?? quotaState.daily_user_limit;
        quotaState.user_remaining = Number(data.usage.remaining) ?? quotaState.user_remaining;
      }

      if (!resp.ok || !data?.ok) {
        const errMsg = data?.error || 'AI Assistance has reached its current free usage limit. Please try again later.';
        if (data?.reason === 'global_limit' || data?.reason === 'provider_quota') {
          quotaState.global_limit_reached = true;
        } else if (data?.reason === 'disabled') {
          quotaState.is_enabled = false;
        } else if (resp.status === 401) {
          quotaState.authenticated = false;
        }
        renderQuotaUi();
        appendMessage('assistant', errMsg, { isError: true, skipMath: true });
        return;
      }

      const answer = String(data.answer || '').trim();
      appendMessage('assistant', answer);

      chatHistory.push({ role: 'user', text: effectiveQuestion });
      chatHistory.push({ role: 'model', text: answer });
      if (chatHistory.length > 8) {
        chatHistory = chatHistory.slice(-8);
      }

      setSelectedContext('', { imageDataUrl: '' });
      renderQuotaUi();
    } catch {
      loadingNode?.remove();
      appendMessage('assistant', 'Network error while contacting BoardsBuddy AI. Please check your connection and try again.', {
        isError: true,
        skipMath: true
      });
    } finally {
      isSending = false;
      updateWordCount();
    }
  }

  function triggerScanMode() {
    if (typeof scanTriggerHandler !== 'function') {
      window.UI?.showToast?.('Open a PDF document first to scan a question region.', 'info');
      return;
    }
    if (window.innerWidth < 960 && isOpen) {
      closePanel();
    }
    scanTriggerHandler();
  }

  function handleSelectionChange() {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const sel = getSelectedTextInsideStudyArea();
      if (sel && sel.text) {
        if (!isOpen) {
          positionSelectionChip(sel.rect);
          if (els.fabBadge) els.fabBadge.classList.remove('hidden');
        } else {
          setSelectedContext(sel.text, { imageDataUrl: '', title: 'Selected PDF Text' });
          hideSelectionChip();
        }
      } else {
        hideSelectionChip();
      }
    }, 120);
  }

  function bindEvents() {
    els.fab?.addEventListener('click', () => {
      if (isOpen) {
        closePanel();
      } else {
        openPanel({ captureSelection: true });
      }
    });

    els.closeBtn?.addEventListener('click', closePanel);
    els.backdrop?.addEventListener('click', closePanel);
    els.clearBtn?.addEventListener('click', clearChat);

    // Adjustable AI Panel Size (Desktop drag/toggle & Mobile drag/cycle)
    const PANEL_WIDTH_KEY = 'boardsbuddy_ai_panel_width';
    function setDesktopPanelWidth(widthPx, persist = true) {
      const maxAllowed = Math.max(360, Math.min(720, Math.round((window.innerWidth || 1280) * 0.65)));
      const clamped = Math.max(300, Math.min(maxAllowed, Math.round(widthPx)));
      document.documentElement?.style?.setProperty?.('--bb-ai-panel-width', `${clamped}px`);
      if (persist) {
        try { localStorage.setItem(PANEL_WIDTH_KEY, String(clamped)); } catch (_) {}
      }
      return clamped;
    }

    try {
      const savedWidth = parseInt(localStorage.getItem(PANEL_WIDTH_KEY) || '', 10);
      if (Number.isFinite(savedWidth) && savedWidth >= 300) {
        setDesktopPanelWidth(savedWidth, false);
      }
    } catch (_) {}

    let currentMobileHeightVh = 82;
    function setMobilePanelHeight(vh) {
      const clamped = Math.max(40, Math.min(94, Math.round(vh)));
      currentMobileHeightVh = clamped;
      document.documentElement?.style?.setProperty?.('--bb-ai-mobile-height', `${clamped}vh`);
      return clamped;
    }

    els.sizeToggleBtn?.addEventListener('click', () => {
      if ((window.innerWidth || 1280) >= 960) {
        const curRaw = getComputedStyle?.(document.documentElement)?.getPropertyValue?.('--bb-ai-panel-width');
        const curWidth = parseInt(curRaw, 10) || 390;
        const nextWidth = curWidth >= 500 ? 390 : 560;
        setDesktopPanelWidth(nextWidth, true);
        window.dispatchEvent(new CustomEvent('bb-ai-panel-resized', { detail: { width: nextWidth } }));
      } else {
        const nextVh = currentMobileHeightVh >= 90 ? 55 : (currentMobileHeightVh <= 62 ? 82 : 94);
        setMobilePanelHeight(nextVh);
      }
    });

    if (els.resizeHandle) {
      let resizing = false;
      els.resizeHandle.addEventListener('pointerdown', (e) => {
        if ((window.innerWidth || 1280) < 960) return;
        e.preventDefault();
        resizing = true;
        document.body.classList.add('bb-ai-resizing');
        try { els.resizeHandle.setPointerCapture?.(e.pointerId); } catch (_) {}
      });

      const onPointerMove = (e) => {
        if (!resizing) return;
        const newWidth = (window.innerWidth || 1280) - e.clientX;
        setDesktopPanelWidth(newWidth, false);
      };

      const stopResize = () => {
        if (!resizing) return;
        resizing = false;
        document.body.classList.remove('bb-ai-resizing');
        const curRaw = getComputedStyle?.(document.documentElement)?.getPropertyValue?.('--bb-ai-panel-width');
        const finalWidth = parseInt(curRaw, 10) || 390;
        setDesktopPanelWidth(finalWidth, true);
        window.dispatchEvent(new CustomEvent('bb-ai-panel-resized', { detail: { width: finalWidth } }));
      };

      els.resizeHandle.addEventListener('pointermove', onPointerMove);
      els.resizeHandle.addEventListener('pointerup', stopResize);
      els.resizeHandle.addEventListener('pointercancel', stopResize);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', stopResize);
    }

    if (els.mobileDragHandle) {
      let draggingMobile = false;
      els.mobileDragHandle.addEventListener('pointerdown', (e) => {
        if ((window.innerWidth || 1280) >= 960) return;
        e.preventDefault();
        draggingMobile = true;
        try { els.mobileDragHandle.setPointerCapture?.(e.pointerId); } catch (_) {}
      });

      const onMobileMove = (e) => {
        if (!draggingMobile) return;
        const vh = ((window.innerHeight - e.clientY) / window.innerHeight) * 100;
        setMobilePanelHeight(vh);
      };

      const stopMobileDrag = () => {
        draggingMobile = false;
      };

      els.mobileDragHandle.addEventListener('pointermove', onMobileMove);
      els.mobileDragHandle.addEventListener('pointerup', stopMobileDrag);
      els.mobileDragHandle.addEventListener('pointercancel', stopMobileDrag);
    }

    els.clearSelBtn?.addEventListener('click', () => {
      setSelectedContext('', { imageDataUrl: '' });
      window.getSelection?.()?.removeAllRanges?.();
    });

    els.selectedPreview?.addEventListener('input', updateWordCount);
    els.findAnswerQuickBtn?.addEventListener('click', () => submitQuestion());
    els.scanBtn?.addEventListener('click', triggerScanMode);

    els.selectionBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const sel = getSelectedTextInsideStudyArea();
      if (sel?.text) {
        setSelectedContext(sel.text, { imageDataUrl: '', title: 'Selected PDF Text' });
      }
      hideSelectionChip();
      openPanel({ captureSelection: false });
    });

    els.langBtn?.addEventListener('click', () => {
      language = language === 'english' ? 'hinglish' : 'english';
      els.langBtn.textContent = language === 'hinglish' ? 'Hinglish' : 'English';
      els.langBtn.classList.toggle('active-hinglish', language === 'hinglish');
      window.UI?.showToast?.(`AI responses switched to ${language === 'hinglish' ? 'Hinglish' : 'English'}.`, 'info', 1800);
    });

    els.ocrLangSelect?.addEventListener('change', () => {
      ocrLang = els.ocrLangSelect.value || 'eng';
      ocrLangUserSelected = true;
    });

    els.input?.addEventListener('input', updateWordCount);
    els.input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitQuestion();
      }
    });

    els.form?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitQuestion();
    });

    els.quickActions?.addEventListener('click', (e) => {
      const chip = e.target.closest('.bb-ai-chip');
      if (!chip) return;
      let prompt = chip.getAttribute('data-prompt') || '';
      if (!prompt) return;

      if (/hinglish/i.test(chip.textContent || '') && language !== 'hinglish') {
        language = 'hinglish';
        if (els.langBtn) {
          els.langBtn.textContent = 'Hinglish';
          els.langBtn.classList.add('active-hinglish');
        }
      }

      if (!selectedPdfText && chatHistory.length === 0) {
        const ctx = contextProvider() || {};
        const topic = ctx.chapter || ctx.title || ctx.subject;
        if (topic) {
          prompt = `${prompt} (Focus on: ${topic})`;
        }
      }

      submitQuestion(prompt);
    });

    document.addEventListener('mouseup', handleSelectionChange);
    document.addEventListener('keyup', handleSelectionChange);
    document.addEventListener('touchend', handleSelectionChange);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) {
        closePanel();
      }
    });
  }

  function init(options = {}) {
    if (typeof options.getStudyContext === 'function') {
      contextProvider = options.getStudyContext;
    }
    if (typeof options.onRequestScan === 'function') {
      scanTriggerHandler = options.onRequestScan;
    }
    if (initialized) {
      refreshStudyContextPill();
      return;
    }
    initialized = true;
    cacheElements();
    bindEvents();
    refreshStudyContextPill();
    renderQuotaUi();
  }

  return {
    init,
    openPanel,
    closePanel,
    refreshStudyContextPill,
    handleScannedRegion,
    triggerScanMode,
    formatAiResponseHtml,
    countWords
  };
})();

window.AiAssistant = AiAssistant;
