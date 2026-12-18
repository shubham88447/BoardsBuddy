/**
 * BoardsBuddy - UI Utilities & Shared Components
 * Manages Toast Notifications, Theme Toggling, Navigation Tabs, Search, and Modals.
 */

const UI = (function () {
  const config = window.BOARDSBUDDY_CONFIG || {};

  /* ==========================================================================
     0. Safe HTML Escaping & MathJax Rendering Helpers
     ========================================================================== */
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Validate external/relative URLs against dangerous schemes (javascript:, data:, vbscript:, file:)
   */
  function safeHttpUrl(rawUrl, { allowBlob = true } = {}) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!trimmed || trimmed.startsWith('\\')) return '';

    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch (_) {}
    const normalized = decoded.replace(/[\s\u0000-\u001f\u007f]/g, '').toLowerCase();

    if (/^(javascript|data|vbscript|file):/i.test(normalized)) {
      return '';
    }

    if (trimmed.startsWith('//')) {
      return '';
    }

    if (allowBlob && /^blob:/i.test(trimmed)) {
      return trimmed;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.href;
        }
      } catch (_) {
        return '';
      }
      return '';
    }

    // Allow relative paths (pages/..., study-materials/..., /..., #...)
    if (/^[a-zA-Z0-9_./#?=&%-]+$/.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  function typesetMath(targetEl) {
    if (!window.MathJax) return;
    try {
      if (typeof window.MathJax.typesetPromise === 'function') {
        const targets = targetEl ? [targetEl] : undefined;
        window.MathJax.typesetPromise(targets).catch(err => {
          console.warn('MathJax typeset warning:', err);
        });
      }
    } catch (err) {
      console.warn('MathJax error:', err);
    }
  }

  /* ==========================================================================
     1. Theme Management (Light / Dark Mode)
     ========================================================================== */
  function initTheme() {
    const savedTheme = localStorage.getItem(config.STORAGE_KEYS.THEME);
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const activeTheme = savedTheme || (prefersDark ? 'dark' : 'light');

    applyTheme(activeTheme);

    // Watch system changes if user hasn't explicitly set theme
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
      if (!localStorage.getItem(config.STORAGE_KEYS.THEME)) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  }

  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    updateThemeToggleIcons(theme);
  }

  function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(config.STORAGE_KEYS.THEME, newTheme);
    applyTheme(newTheme);
    showToast(`Switched to ${newTheme} mode`, 'info', 2000);
  }

  function updateThemeToggleIcons(theme) {
    const btns = document.querySelectorAll('.theme-toggle-btn');
    btns.forEach(btn => {
      if (theme === 'dark') {
        btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`;
        btn.setAttribute('title', 'Switch to Light Mode');
        btn.setAttribute('aria-label', 'Switch to Light Mode');
      } else {
        btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
        btn.setAttribute('title', 'Switch to Dark Mode');
        btn.setAttribute('aria-label', 'Switch to Dark Mode');
      }
    });
  }

  /* ==========================================================================
     2. Toast Notifications
     ========================================================================== */
  function showToast(message, type = 'info', duration = 3500) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const icons = {
      success: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`,
      error: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
      warning: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
      info: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
    };

    const iconWrap = document.createElement('div');
    iconWrap.style.flexShrink = '0';
    iconWrap.style.marginTop = '1px';
    iconWrap.innerHTML = icons[type] || icons.info;

    const msgWrap = document.createElement('div');
    msgWrap.style.flex = '1';
    msgWrap.textContent = String(message ?? '');

    toast.appendChild(iconWrap);
    toast.appendChild(msgWrap);

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px) scale(0.95)';
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }

  /* ==========================================================================
     3. Dynamic Horizontal Study Navigation Tabs
     ========================================================================== */
  const TAB_ICON_SVGS = {
    book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
    notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
    list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    quiz: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
    bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`,
    file: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>`,
    folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    award: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>`,
    video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="14" rx="2.5"/><polygon points="10 8 15.5 11 10 14 10 8" fill="currentColor" stroke="none"/><line x1="8" y1="21" x2="16" y2="21"/></svg>`
  };

  function getTabIconSvg(iconKey) {
    return TAB_ICON_SVGS[iconKey] || TAB_ICON_SVGS.file;
  }

  const FALLBACK_STUDY_TABS = [
    { key: 'textbooks', label: 'TextBooks', iconKey: 'book', targetUrl: 'pages/textbooks.html', requiresAuth: false },
    { key: 'notes', label: 'Notes', iconKey: 'notes', targetUrl: 'pages/notes.html', requiresAuth: true },
    { key: 'short-notes', label: 'Short Notes', iconKey: 'bolt', targetUrl: 'pages/short-notes.html', requiresAuth: true },
    { key: 'pyqs', label: 'PYQs', iconKey: 'calendar', targetUrl: 'pages/pyqs.html', requiresAuth: true },
    { key: 'chapterwise-pyqs', label: 'Chapterwise PYQs', iconKey: 'list', targetUrl: 'pages/chapterwise-pyqs.html', requiresAuth: true },
    { key: 'pyq-solutions', label: 'PYQ Solutions', iconKey: 'check', targetUrl: 'pages/pyq-solutions.html', requiresAuth: true },
    { key: 'animated-concepts', label: 'Animated Concepts', iconKey: 'video', targetUrl: 'pages/animated-concepts.html', requiresAuth: true },
    { key: 'quiz', label: 'Quiz', iconKey: 'quiz', targetUrl: 'pages/quiz.html', requiresAuth: true },
    { key: 'bookmarks', label: 'Bookmarks', iconKey: 'bookmark', targetUrl: 'pages/bookmarks.html', requiresAuth: true }
  ];

  function resolveTabHref(rawTargetUrl, tabKey, isPagesDir) {
    const raw = rawTargetUrl || `pages/custom-tab.html?tab=${encodeURIComponent(tabKey)}`;
    const safe = safeHttpUrl(raw, { allowBlob: false });
    if (!safe) return `${isPagesDir ? '' : 'pages/'}custom-tab.html?tab=${encodeURIComponent(tabKey)}`;
    if (/^https?:\/\//i.test(safe)) return safe;
    if (isPagesDir) {
      return safe.startsWith('pages/') ? safe.slice('pages/'.length) : safe;
    }
    return safe.startsWith('pages/') ? safe : `pages/${safe.replace(/^\/+/, '')}`;
  }

  function mapTabRecordToNavItem(record, isPagesDir) {
    const key = record.tab_key || record.key;
    const iconKey = record.icon_key || record.iconKey || 'file';
    const rawUrl = record.target_url || record.targetUrl;
    return {
      key,
      label: record.label || key,
      iconKey,
      url: resolveTabHref(rawUrl, key, isPagesDir),
      requiresAuth: record.requires_auth !== undefined ? Boolean(record.requires_auth) : Boolean(record.requiresAuth),
      isExternal: /^https?:\/\//i.test(rawUrl || '') && !String(rawUrl || '').includes(window.location?.origin || ''),
      icon: getTabIconSvg(iconKey),
      isBuiltIn: Boolean(record.is_built_in)
    };
  }

  function paintStudyNavTabs(navPlaceholder, activeTabKey, tabs) {
    if (!navPlaceholder) return;
    navPlaceholder.innerHTML = `
      <nav class="study-nav-bar" aria-label="Study Resource Categories">
        <div class="study-nav-container">
          <ul class="study-tabs-list">
            ${tabs.map(tab => `
              <li class="study-tab-item">
                <a href="${escapeHtml(tab.url)}" class="study-tab-link ${tab.key === activeTabKey ? 'active' : ''}" data-tab-key="${escapeHtml(tab.key)}" data-requires-auth="${tab.requiresAuth ? 'true' : 'false'}" ${tab.isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''}>
                  ${tab.icon}
                  <span>${escapeHtml(tab.label)}</span>
                </a>
              </li>
            `).join('')}
          </ul>
        </div>
      </nav>
    `;

    // Keep active tab centered smoothly in horizontal scroll container on mobile
    const activeTabEl = navPlaceholder.querySelector('.study-tab-link.active');
    if (activeTabEl && typeof activeTabEl.scrollIntoView === 'function') {
      try {
        activeTabEl.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' });
      } catch (_) {}
    }

    renderMobileBottomNav(activeTabKey, tabs);
  }

  function readCachedStudyTabsSync(isPagesDir) {
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const raw = sessionStorage.getItem('bb_cat_v1:study_tabs:visible');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.data)) return null;
      return parsed.data.map(r => mapTabRecordToNavItem(r, isPagesDir));
    } catch {
      return null;
    }
  }

  function renderStudyNav(activeTabKey) {
    const navPlaceholder = document.getElementById('study-nav-placeholder');
    if (!navPlaceholder) return;

    const isPagesDir = window.location.pathname.includes('/pages/');
    const initialTabs = readCachedStudyTabsSync(isPagesDir) ||
      FALLBACK_STUDY_TABS.map(t => mapTabRecordToNavItem(t, isPagesDir));

    paintStudyNavTabs(navPlaceholder, activeTabKey, initialTabs);

    if (window.DbService && typeof window.DbService.getStudyTabs === 'function') {
      window.DbService.getStudyTabs({ visibleOnly: true })
        .then(records => {
          if (!Array.isArray(records)) return;
          const liveTabs = records.map(r => mapTabRecordToNavItem(r, isPagesDir));
          const initialSig = initialTabs.map(t => `${t.key}:${t.label}:${t.url}`).join('|');
          const liveSig = liveTabs.map(t => `${t.key}:${t.label}:${t.url}`).join('|');
          if (initialSig !== liveSig) {
            paintStudyNavTabs(navPlaceholder, activeTabKey, liveTabs);
          }
        })
        .catch(err => console.warn('Could not sync study tabs:', err));
    }
  }

  async function syncHomePageTabsVisibility() {
    if (typeof document === 'undefined' || !window.location) return;
    const pathName = window.location.pathname || '';
    if (pathName.includes('/pages/') || pathName.includes('/admin/')) return;
    if (!window.DbService || typeof window.DbService.getStudyTabs !== 'function') return;

    try {
      const records = await window.DbService.getStudyTabs({ visibleOnly: true });
      if (!Array.isArray(records)) return;
      const visibleByKey = new Map(records.map(r => [r.tab_key, r]));

      // Sync homepage feature cards & footer links matching built-in pages
      const slugToPage = {
        textbooks: 'textbooks.html',
        notes: 'notes.html',
        'short-notes': 'short-notes.html',
        pyqs: 'pyqs.html',
        'chapterwise-pyqs': 'chapterwise-pyqs.html',
        'pyq-solutions': 'pyq-solutions.html',
        'animated-concepts': 'animated-concepts.html',
        quiz: 'quiz.html',
        bookmarks: 'bookmarks.html'
      };

      const featureGrid = document.querySelector('.features-grid');
      const footerLinksList = document.querySelector('.site-footer .footer-col .footer-links');

      Object.entries(slugToPage).forEach(([tabKey, file]) => {
        const isVisible = visibleByKey.has(tabKey);
        const tabRecord = visibleByKey.get(tabKey);

        document.querySelectorAll(`.feature-card a[href*="${file}"]`).forEach(link => {
          const card = link.closest('.feature-card');
          if (card) card.classList.toggle('hidden', !isVisible);
        });

        if (tabKey === 'quiz') {
          const banner = document.querySelector('.quiz-promo-banner');
          if (banner) banner.classList.toggle('hidden', !isVisible);
        }

        document.querySelectorAll(`.site-footer a[href*="${file}"]`).forEach(link => {
          const li = link.closest('li');
          if (li) li.classList.toggle('hidden', !isVisible);
          if (isVisible && tabRecord?.label) {
            link.textContent = tabRecord.label;
          }
        });
      });

      // Append visible custom tabs into homepage feature grid & footer Study Resources list
      const customTabs = records.filter(r => !r.is_built_in && !slugToPage[r.tab_key]);
      if (featureGrid) {
        featureGrid.querySelectorAll('[data-custom-tab-card]').forEach(el => el.remove());
        customTabs.forEach(tab => {
          const href = resolveTabHref(tab.target_url, tab.tab_key, false);
          const card = document.createElement('div');
          card.className = 'feature-card';
          card.setAttribute('data-custom-tab-card', tab.tab_key);
          card.innerHTML = `
            <div class="feature-icon-wrapper" style="background: rgba(79, 70, 229, 0.1); color: var(--primary-600);">
              ${getTabIconSvg(tab.icon_key)}
            </div>
            <h3>${escapeHtml(tab.label)}</h3>
            <p>Explore curated ${escapeHtml(tab.label)} study resources organized by board, class, and subject.</p>
            <a href="${escapeHtml(href)}" class="btn btn-sm btn-outline" data-requires-auth="${tab.requires_auth !== false ? 'true' : 'false'}" style="margin-top: 1rem;">Open ${escapeHtml(tab.label)} &rarr;</a>
          `;
          featureGrid.appendChild(card);
        });
      }

      if (footerLinksList) {
        footerLinksList.querySelectorAll('[data-custom-tab-footer]').forEach(el => el.remove());
        customTabs.forEach(tab => {
          const href = resolveTabHref(tab.target_url, tab.tab_key, false);
          const li = document.createElement('li');
          li.setAttribute('data-custom-tab-footer', tab.tab_key);
          li.innerHTML = `<a href="${escapeHtml(href)}" data-requires-auth="${tab.requires_auth !== false ? 'true' : 'false'}">${escapeHtml(tab.label)}</a>`;
          footerLinksList.appendChild(li);
        });
      }
    } catch (err) {
      console.warn('Could not sync homepage tab visibility:', err);
    }
  }

  /* ==========================================================================
     3b. Mobile Sticky Bottom Navigation Bar (<= 768px)
     ========================================================================== */
  function renderMobileBottomNav(activeTabKey, tabs) {
    if (typeof document === 'undefined' || !document.body) return;
    const isPagesDir = window.location.pathname.includes('/pages/');
    const prefix = isPagesDir ? '' : 'pages/';
    const sourceTabs = Array.isArray(tabs) ? tabs : [];
    const preferredOrder = ['textbooks', 'notes', 'pyqs', 'quiz', 'bookmarks'];
    const items = preferredOrder
      .map(key => sourceTabs.find(t => t.key === key))
      .filter(Boolean);

    // Fill up to 5 slots with any other visible tabs (like Short Notes or newly added custom tabs)
    for (const tab of sourceTabs) {
      if (items.length >= 5) break;
      if (!items.some(i => i.key === tab.key)) {
        items.push(tab);
      }
    }

    let bottomNav = document.getElementById('bb-mobile-bottom-nav');
    if (items.length === 0) {
      if (bottomNav) bottomNav.remove();
      document.body.classList.remove('has-bottom-nav');
      return;
    }

    if (!bottomNav) {
      bottomNav = document.createElement('nav');
      bottomNav.id = 'bb-mobile-bottom-nav';
      bottomNav.className = 'bb-bottom-nav';
      bottomNav.setAttribute('aria-label', 'Quick study navigation');
      document.body.appendChild(bottomNav);
      document.body.classList.add('has-bottom-nav');
    }

    bottomNav.innerHTML = items.map(tab => `
      <a href="${escapeHtml(tab.url || (prefix + tab.key + '.html'))}" class="bb-bottom-nav-link ${tab.key === activeTabKey ? 'active' : ''}" data-requires-auth="${tab.requiresAuth ? 'true' : 'false'}" ${tab.key === activeTabKey ? 'aria-current="page"' : ''}>
        ${tab.icon}
        <span>${escapeHtml(tab.key === 'textbooks' ? 'Books' : tab.label)}</span>
      </a>
    `).join('');
  }

  /* ==========================================================================
     3c. Skeleton Loader & Top-Layer Dialog Helpers
     ========================================================================== */
  function renderSkeletonCards(container, count = 6) {
    if (!container) return;
    const items = [];
    for (let i = 0; i < count; i++) {
      items.push(`
        <div class="skeleton-card" aria-hidden="true">
          <div class="skeleton-row">
            <span class="skeleton-pill skeleton-shimmer"></span>
            <span class="skeleton-pill skeleton-pill-sm skeleton-shimmer"></span>
          </div>
          <div class="skeleton-title skeleton-shimmer"></div>
          <div class="skeleton-line skeleton-shimmer"></div>
          <div class="skeleton-line skeleton-line-short skeleton-shimmer"></div>
          <div class="skeleton-footer">
            <span class="skeleton-pill skeleton-shimmer"></span>
            <span class="skeleton-pill skeleton-pill-sm skeleton-shimmer"></span>
          </div>
        </div>
      `);
    }
    const gridHtml = items.join('');
    const isGrid = container.classList && container.classList.contains('chapters-grid');
    container.innerHTML = isGrid ? gridHtml : `<div class="chapters-grid" style="text-align: left;">${gridHtml}</div>`;
  }

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (typeof window === 'undefined' || !window.CSS || typeof window.CSS.supports !== 'function' ||
        !window.CSS.supports('transition-behavior', 'allow-discrete') || !document.body) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return typeof window !== 'undefined' && window.CSS && typeof window.CSS.supports === 'function' &&
      window.CSS.supports('overlay', 'auto') && canTransitionDisplay();
  }

  async function closeTopLayer(element) {
    if (!element || typeof element.close !== 'function') return;
    if (!element.open) return;
    if (!supportsTopLayerExit()) {
      element.setAttribute('data-closing', '');
      const animations = typeof element.getAnimations === 'function'
        ? element.getAnimations({ subtree: true })
        : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map(a => a.finished)),
          new Promise(r => setTimeout(r, 400))
        ]);
      }
      if (!element.hasAttribute('data-closing')) return;
      element.removeAttribute('data-closing');
    }
    element.close();
  }

  function initLinkPrefetch() {
    if (typeof document === 'undefined' || !document.head) return;
    if (typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData) return;

    const prefetched = new Set();
    const allowPrefetch = [
      'textbooks', 'notes', 'short-notes', 'pyqs', 'chapterwise-pyqs',
      'pyq-solutions', 'quiz', 'bookmarks', 'select', 'profile', 'auth'
    ];

    function maybePrefetch(target) {
      const link = target && target.closest ? target.closest('a[href]') : null;
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:')) return;
      try {
        const parsed = new URL(href, window.location.href);
        if (parsed.origin !== window.location.origin) return;
        if (parsed.pathname === window.location.pathname && parsed.search === window.location.search) return;
        const isNavTarget = allowPrefetch.some(slug =>
          parsed.pathname.endsWith('/' + slug) || parsed.pathname.endsWith('/' + slug + '.html') ||
          parsed.pathname === '/'
        );
        if (!isNavTarget) return;
        const key = parsed.pathname + parsed.search;
        if (prefetched.has(key)) return;
        prefetched.add(key);

        const hint = document.createElement('link');
        hint.rel = 'prefetch';
        hint.as = 'document';
        hint.href = parsed.href;
        document.head.appendChild(hint);
      } catch (_) {}
    }

    document.addEventListener('pointerenter', (e) => maybePrefetch(e.target), { capture: true, passive: true });
    document.addEventListener('focusin', (e) => maybePrefetch(e.target), { passive: true });
    document.addEventListener('touchstart', (e) => maybePrefetch(e.target), { passive: true });
  }

  /* ==========================================================================
     4. Global Header Dynamic User & Board Context
     ========================================================================== */
  async function updateHeaderContext() {
    const isPagesDir = window.location.pathname.includes('/pages/');
    const isRoot = !isPagesDir && !window.location.pathname.includes('/admin/');
    const homeUrl = isRoot ? 'index.html' : '../index.html';
    const selectUrl = isPagesDir ? 'select.html' : 'pages/select.html';
    const authUrl = isPagesDir ? 'auth.html' : 'pages/auth.html';
    const profileUrl = isPagesDir ? 'profile.html' : 'pages/profile.html';

    const confirmedKey = config.STORAGE_KEYS?.CURRICULUM_CONFIRMED || 'boardsbuddy_curriculum_confirmed';
    const hasConfirmedCurriculum = localStorage.getItem(confirmedKey) === '1';
    const selectedBoard = localStorage.getItem(config.STORAGE_KEYS?.SELECTED_BOARD);
    const selectedClass = localStorage.getItem(config.STORAGE_KEYS?.SELECTED_CLASS);
    const pillLabel = (hasConfirmedCurriculum && selectedBoard && selectedClass)
      ? `${selectedBoard} • ${selectedClass}`
      : 'Select Board & Class';

    // Update board/class pill if exists
    const pill = document.querySelector('.board-class-pill');
    if (pill) {
      pill.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
        <span id="header-board-class-text">${escapeHtml(pillLabel)}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;"><path d="M6 9l6 6 6-6"/></svg>
      `;
      pill.setAttribute('href', selectUrl);
      pill.setAttribute('title', 'Select Board or Class');
    }

    // Check user auth status
    const userContainer = document.getElementById('header-user-actions');
    if (userContainer && window.AuthService) {
      const user = await window.AuthService.getCurrentUser();
      const isAdmin = await window.AuthService.checkIsAdmin();

      if (user) {
        const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Student';
        const rawAvatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
        const safeAvatarUrl = safeHttpUrl(rawAvatarUrl);
        const avatarMarkup = safeAvatarUrl
          ? `<img src="${escapeHtml(safeAvatarUrl)}" alt="" class="header-user-avatar" referrerpolicy="no-referrer"><svg style="display:none;" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`
          : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;

        userContainer.innerHTML = `
          ${isAdmin ? `<a href="${isPagesDir ? '../admin/index.html' : 'admin/index.html'}" class="btn btn-sm btn-outline" style="border-color: #ef4444; color: #ef4444;">Admin Portal</a>` : ''}
          <a href="${profileUrl}" class="btn btn-sm btn-secondary" title="View Account Profile">
            ${avatarMarkup}
            <span>${escapeHtml(name)}</span>
          </a>
          <button id="logout-btn" class="btn btn-sm btn-ghost" title="Logout">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          </button>
        `;
        const avatarImg = userContainer.querySelector('.header-user-avatar');
        avatarImg?.addEventListener('error', () => {
          avatarImg.style.display = 'none';
          if (avatarImg.nextElementSibling) avatarImg.nextElementSibling.style.display = 'inline-block';
        });
        document.getElementById('logout-btn')?.addEventListener('click', () => {
          window.AuthService.signOut();
        });
      } else {
        userContainer.innerHTML = `
          <a href="${authUrl}#login" class="btn btn-sm btn-ghost">Login</a>
          <a href="${authUrl}#signup" class="btn btn-sm btn-primary">Sign Up</a>
        `;
      }
    }
  }

  /* ==========================================================================
     5. Global Search Dialog Modal (Ctrl + K)
     ========================================================================== */
  function initGlobalSearch() {
    let dialog = document.getElementById('search-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'search-dialog';
      dialog.className = 'modal search-modal-box';
      dialog.innerHTML = `
        <div class="search-input-wrapper">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color: var(--text-muted);"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" id="global-search-input" placeholder="Search chapters, formulas, notes, or PYQs..." autocomplete="off">
          <kbd class="kbd-shortcut">ESC</kbd>
        </div>
        <div id="search-dialog-results" class="search-results-list">
          <div class="text-center text-muted" style="padding: 2rem;">Type to start searching...</div>
        </div>
      `;
      document.body.appendChild(dialog);

      // Close on backdrop click & Esc with smooth top-layer exit fallback
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeTopLayer(dialog);
      });
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        closeTopLayer(dialog);
      });

      const input = dialog.querySelector('#global-search-input');
      const resultsContainer = dialog.querySelector('#search-dialog-results');

      let debounceTimer = null;
      let latestSearchReqId = 0;
      input.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
          const query = input.value.trim();
          const reqId = ++latestSearchReqId;
          if (!query) {
            resultsContainer.innerHTML = '<div class="text-center text-muted" style="padding: 2rem;">Type to start searching...</div>';
            return;
          }
          if (query.length < 2) {
            resultsContainer.innerHTML = '<div class="text-center text-muted" style="padding: 2rem;">Enter at least 2 characters to search...</div>';
            return;
          }

          resultsContainer.innerHTML = '<div class="text-center text-muted" style="padding: 2rem;">Searching...</div>';
          if (window.DbService) {
            try {
              const results = await window.DbService.searchResources(query);
              if (reqId !== latestSearchReqId) return; // Discard stale responses
              if (results.length === 0) {
                resultsContainer.innerHTML = `<div class="text-center text-muted" style="padding: 2rem;">No study materials found for "${escapeHtml(query)}".</div>`;
                return;
              }

              const isPages = window.location.pathname.includes('/pages/');
              const viewerUrl = isPages ? 'viewer.html' : 'pages/viewer.html';

              resultsContainer.innerHTML = results.map(r => `
                <a href="${viewerUrl}?resourceId=${encodeURIComponent(r.id)}&type=${encodeURIComponent(r.type || 'notes')}" class="search-result-item">
                  <div>
                    <div style="font-weight: 600; font-size: 0.95rem;">${escapeHtml(r.title)}</div>
                    <div style="font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(r.subjects?.name || 'Study Resource')} • ${escapeHtml((r.type || '').toUpperCase().replace('_', ' '))}</div>
                  </div>
                  <span class="badge badge-primary">${escapeHtml(r.type)}</span>
                </a>
              `).join('');
            } catch (err) {
              if (reqId !== latestSearchReqId) return;
              resultsContainer.innerHTML = `<div class="text-center form-error" style="padding: 2rem;">Search unavailable: ${escapeHtml(err?.message || 'Please try again.')}</div>`;
            }
          }
        }, 250);
      });
    }

    // Bind Ctrl+K and search button triggers
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        openSearchModal();
      }
    });

    document.querySelectorAll('.header-search-btn').forEach(btn => {
      btn.addEventListener('click', openSearchModal);
    });
  }

  function openSearchModal() {
    const dialog = document.getElementById('search-dialog');
    if (dialog) {
      dialog.showModal();
      setTimeout(() => dialog.querySelector('#global-search-input')?.focus(), 50);
    }
  }

  /* ==========================================================================
     6. Simple Mathematical & Markdown Text Formatter
     ========================================================================== */
  function formatContent(text) {
    if (!text) return '';
    // Escape raw HTML first to prevent stored XSS while keeping Markdown & MathJax formatting intact
    const escaped = escapeHtml(text);
    const html = escaped
      // Headings
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      // Bold & Italic
      .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/gim, '<em>$1</em>')
      // Inline & block math
      .replace(/\$\$(.*?)\$\$/gim, '<span class="math-block" style="font-family: var(--font-mono); background: var(--bg-surface-muted); padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 600; color: var(--primary-600);">$1</span>')
      .replace(/\$(.*?)\$/gim, '<span class="math-inline" style="font-family: var(--font-mono); background: var(--bg-surface-muted); padding: 0.1rem 0.35rem; border-radius: 4px; color: var(--primary-600);">$1</span>')
      .replace(/`([^`]+)`/gim, '<code style="font-family: var(--font-mono); background: var(--bg-surface-muted); padding: 0.1rem 0.4rem; border-radius: 4px;">$1</code>')
      // Blockquotes (escaped '>' becomes '&gt;')
      .replace(/^&gt; (.*$)/gim, '<blockquote style="border-left: 3px solid var(--primary-500); padding-left: 1rem; color: var(--text-secondary); margin: 1rem 0; font-style: italic;">$1</blockquote>')
      // Horizontal rules
      .replace(/^---$/gim, '<hr style="border: none; border-top: 1px solid var(--border-subtle); margin: 2rem 0;">')
      // Newlines to breaks
      .replace(/\n\n/gim, '<p style="margin-bottom: 1rem;"></p>');

    return html;
  }

  /* ==========================================================================
     7. Protected Navigation Interceptor
     Redirects logged-out visitors clicking protected sections to login/signup
     ========================================================================== */
  function initProtectedNavigation() {
    const protectedPages = [
      'notes.html',
      'short-notes.html',
      'pyqs.html',
      'chapterwise-pyqs.html',
      'pyq-solutions.html',
      'animated-concepts.html',
      'quiz.html',
      'bookmarks.html',
      '/notes',
      '/short-notes',
      '/pyqs',
      '/chapterwise-pyqs',
      '/pyq-solutions',
      '/animated-concepts',
      '/quiz',
      '/bookmarks'
    ];

    document.addEventListener('click', (e) => {
      const link = e.target.closest('a');
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;

      const isProtected =
        link.getAttribute('data-requires-auth') === 'true' ||
        protectedPages.some(page => {
          return href.endsWith(page) || href.includes(page + '?') || href.includes(page + '#') || href.includes(page + '/');
        });

      if (!isProtected) return;

      if (window.AuthService && typeof window.AuthService.hasUserSessionSync === 'function') {
        const hasSession = window.AuthService.hasUserSessionSync();
        if (!hasSession) {
          e.preventDefault();
          const message = 'Please log in or create an account to access this content.';
          const isPagesDir = window.location.pathname.includes('/pages/');
          const authPath = isPagesDir ? 'auth.html' : 'pages/auth.html';

          let targetUrl;
          try {
            const resolved = new URL(href, window.location.href);
            targetUrl = resolved.pathname + resolved.search + resolved.hash;
          } catch (_) {
            targetUrl = href;
          }

          window.location.href = `${authPath}?redirect=${encodeURIComponent(targetUrl)}&message=${encodeURIComponent(message)}`;
        }
      }
    });
  }

  // Forward stray OAuth callback errors/codes landed on root Site URL to auth page
  function handleStrayOAuthRedirect() {
    if (typeof window === 'undefined' || !window.location) return;
    if (window.location.pathname.includes('auth')) return;
    const sp = new URLSearchParams(window.location.search);
    const hp = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    if (sp.has('error') || sp.has('error_code') || hp.has('error') || sp.has('code') || hp.has('access_token')) {
      const isPages = window.location.pathname.includes('/pages/');
      const target = (isPages ? 'auth.html' : 'pages/auth.html') + window.location.search + window.location.hash;
      window.location.replace(target);
    }
  }

  let deferredInstallPrompt = null;

  function initPwaSupport() {
    if (typeof window === 'undefined') return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }

    const isAdminPage = window.location.pathname.includes('/admin');
    const isStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;
    if (isAdminPage || isStandalone) return;

    const getOrCreateInstallBtn = () => {
      let btn = document.getElementById('pwa-install-btn');
      if (btn) return btn;
      const headerActions = document.querySelector('.header-actions');
      if (!headerActions) return null;

      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'pwa-install-btn';
      btn.className = 'btn btn-sm btn-outline hidden';
      btn.title = 'Install BoardsBuddy App';
      btn.setAttribute('aria-label', 'Install BoardsBuddy App');
      btn.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        <span class="pwa-install-label">Install App</span>
      `;
      btn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        btn.classList.add('hidden');
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          if (choice?.outcome === 'accepted') {
            showToast('Installing BoardsBuddy app...', 'success');
          }
        } catch (_) {}
      });

      const themeBtn = headerActions.querySelector('.theme-toggle-btn');
      if (themeBtn) {
        headerActions.insertBefore(btn, themeBtn);
      } else {
        headerActions.appendChild(btn);
      }
      return btn;
    };

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btn = getOrCreateInstallBtn();
      btn?.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      document.getElementById('pwa-install-btn')?.classList.add('hidden');
      showToast('BoardsBuddy installed! Launch anytime from your home screen.', 'success');
    });
  }

  // Initialize on DOM load
  document.addEventListener('DOMContentLoaded', () => {
    handleStrayOAuthRedirect();
    initTheme();
    initPwaSupport();
    updateHeaderContext();
    initGlobalSearch();
    initProtectedNavigation();
    initLinkPrefetch();
    syncHomePageTabsVisibility();

    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
      btn.addEventListener('click', toggleTheme);
    });
  });

  return {
    escapeHtml,
    safeHttpUrl,
    typesetMath,
    initTheme,
    toggleTheme,
    showToast,
    getTabIconSvg,
    renderStudyNav,
    renderMobileBottomNav,
    renderSkeletonCards,
    closeTopLayer,
    updateHeaderContext,
    initGlobalSearch,
    openSearchModal,
    formatContent
  };
})();

window.UI = UI;
