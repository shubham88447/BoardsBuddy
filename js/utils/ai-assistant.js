/**
 * BoardsBuddy AI Study Assistant Frontend Controller
 * Handles floating launcher, desktop side drawer / mobile bottom sheet,
 * PDF text-layer selection transfer, 300-word validation, MathJax rendering,
 * and authenticated calls to /api/ai-assistant (strictly zero API keys on client).
 */

const AiAssistant = (function () {
  const WELCOME_MESSAGE =
    "Hi! I'm your BoardsBuddy AI Study Assistant. Select a topic from your notes or ask me a question. I'll help you understand it step by step.";

  let contextProvider = () => ({});
  let isOpen = false;
  let isSending = false;
  let language = 'english';
  let selectedPdfText = '';
  let maxInputWords = 300;
  let chatHistory = [];
  let quotaState = {
    authenticated: false,
    is_enabled: true,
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
    els.closeBtn = document.getElementById('bb-ai-close-btn');
    els.clearBtn = document.getElementById('bb-ai-clear-btn');
    els.langBtn = document.getElementById('bb-ai-lang-toggle');
    els.quotaPill = document.getElementById('bb-ai-quota-pill');
    els.contextPill = document.getElementById('bb-ai-study-context-pill');
    els.authBanner = document.getElementById('bb-ai-auth-banner');
    els.authLoginLink = document.getElementById('bb-ai-auth-login-link');
    els.limitBanner = document.getElementById('bb-ai-limit-banner');
    els.messages = document.getElementById('bb-ai-messages');
    els.selectedBox = document.getElementById('bb-ai-selected-box');
    els.selectedPreview = document.getElementById('bb-ai-selected-preview');
    els.clearSelBtn = document.getElementById('bb-ai-clear-selection-btn');
    els.quickActions = document.getElementById('bb-ai-quick-actions');
    els.form = document.getElementById('bb-ai-form');
    els.input = document.getElementById('bb-ai-input');
    els.sendBtn = document.getElementById('bb-ai-send-btn');
    els.wordCount = document.getElementById('bb-ai-word-count');
  }

  function countWords(text) {
    const clean = String(text || '').trim();
    if (!clean) return 0;
    return clean.split(/\s+/).filter(Boolean).length;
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

  function setSelectedText(text) {
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    selectedPdfText = cleaned;

    if (els.selectedBox && els.selectedPreview) {
      if (cleaned) {
        const preview = cleaned.length > 260 ? `${cleaned.slice(0, 260)}...` : cleaned;
        els.selectedPreview.textContent = preview;
        els.selectedBox.classList.remove('hidden');
      } else {
        els.selectedPreview.textContent = '';
        els.selectedBox.classList.add('hidden');
      }
    }

    if (els.fabBadge) {
      els.fabBadge.classList.toggle('hidden', !cleaned || isOpen);
    }

    updateWordCount();
  }

  function refreshStudyContextPill() {
    if (!els.contextPill) return;
    const ctx = contextProvider() || {};
    const parts = [];
    if (ctx.subject) parts.push(ctx.subject);
    if (ctx.className) parts.push(ctx.className);
    if (ctx.chapter) parts.push(ctx.chapter);
    if (ctx.pageNumber) parts.push(`Page ${ctx.pageNumber}`);
    els.contextPill.textContent = parts.length ? parts.join(' • ') : 'General Study Context';
  }

  function updateWordCount() {
    if (!els.wordCount) return false;
    const qWords = countWords(els.input?.value || '');
    const sWords = countWords(selectedPdfText);
    const total = qWords + sWords;

    els.wordCount.textContent = `${total} / ${maxInputWords} words`;
    const overLimit = total > maxInputWords;
    els.wordCount.classList.toggle('over-limit', overLimit);

    if (els.sendBtn) {
      const blockedByQuota =
        !quotaState.authenticated ||
        !quotaState.is_enabled ||
        quotaState.global_limit_reached ||
        quotaState.cooldown_active ||
        (quotaState.user_remaining <= 0);
      els.sendBtn.disabled = isSending || overLimit || blockedByQuota;
    }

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
    } else if (window.UI && typeof window.UI.formatContent === 'function') {
      bubble.innerHTML = window.UI.formatContent(String(text || ''));
    } else {
      bubble.textContent = String(text || '');
    }

    msgWrap.appendChild(bubble);
    els.messages.appendChild(msgWrap);
    els.messages.scrollTop = els.messages.scrollHeight;

    if (!skipMath && role === 'assistant' && window.MathJax && typeof window.MathJax.typesetPromise === 'function') {
      window.MathJax.typesetPromise([bubble]).catch(() => {});
    }

    return msgWrap;
  }

  function showLoadingIndicator() {
    if (!els.messages) return null;
    const loading = document.createElement('div');
    loading.className = 'bb-ai-msg bb-ai-msg-assistant bb-ai-msg-loading';
    loading.innerHTML = `
      <div class="bb-ai-bubble">
        <span class="bb-ai-typing" aria-label="AI is thinking">
          <span></span><span></span><span></span>
        </span>
        <span class="bb-ai-typing-label">Thinking step by step...</span>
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
        setSelectedText(sel.text);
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

  async function submitQuestion(overrideQuestion = null) {
    if (isSending) return;

    const questionText = String(overrideQuestion !== null ? overrideQuestion : (els.input?.value || '')).trim();
    if (!questionText) {
      window.UI?.showToast?.('Please type a question first.', 'info');
      els.input?.focus();
      return;
    }

    if (!quotaState.authenticated) {
      window.UI?.showToast?.('Please sign in to ask the AI Study Assistant.', 'warning');
      renderQuotaUi();
      return;
    }

    const totalWords = countWords(questionText) + countWords(selectedPdfText);
    if (totalWords > maxInputWords) {
      window.UI?.showToast?.(`Please keep your question + selected PDF text under ${maxInputWords} words (currently ${totalWords}).`, 'warning');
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
      ? `${questionText}\n\n[Excerpt attached]`
      : questionText;
    appendMessage('user', userDisplay);

    if (overrideQuestion === null && els.input) {
      els.input.value = '';
    }

    const loadingNode = showLoadingIndicator();
    const ctx = contextProvider() || {};

    try {
      const resp = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          question: questionText,
          selectedText: selectedPdfText || '',
          language,
          context: {
            board: ctx.board || '',
            className: ctx.className || '',
            subject: ctx.subject || '',
            chapter: ctx.chapter || '',
            title: ctx.title || '',
            pageNumber: ctx.pageNumber || null
          },
          history: chatHistory.slice(-4)
        })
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

      chatHistory.push({ role: 'user', text: questionText });
      chatHistory.push({ role: 'model', text: answer });
      if (chatHistory.length > 8) {
        chatHistory = chatHistory.slice(-8);
      }

      // Clear one-time excerpt after answering so follow-ups stay concise unless user re-selects
      setSelectedText('');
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

  function handleSelectionChange() {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const sel = getSelectedTextInsideStudyArea();
      if (sel && sel.text) {
        if (!isOpen) {
          positionSelectionChip(sel.rect);
          if (els.fabBadge) els.fabBadge.classList.remove('hidden');
        } else {
          setSelectedText(sel.text);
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

    els.clearSelBtn?.addEventListener('click', () => {
      setSelectedText('');
      window.getSelection?.()?.removeAllRanges?.();
    });

    els.selectionBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const sel = getSelectedTextInsideStudyArea();
      if (sel?.text) {
        setSelectedText(sel.text);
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
    countWords
  };
})();

window.AiAssistant = AiAssistant;
