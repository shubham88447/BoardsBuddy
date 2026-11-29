/**
 * BoardsBuddy - Supabase Client Initializer & Smart Fallback Bridge
 * 
 * Supports both:
 * 1. Live Supabase PostgreSQL & Auth connection when credentials are provided in js/config.js
 * 2. Instant zero-setup offline/demo mode backed by localStorage & mock-seed.js
 */

(function () {
  const config = window.BOARDSBUDDY_CONFIG || {};
  let supabaseInstance = null;
  let isLive = false;

  const isConfigured = 
    config.SUPABASE_URL && 
    config.SUPABASE_ANON_KEY && 
    !config.SUPABASE_URL.includes('YOUR_SUPABASE_PROJECT_ID') &&
    !config.SUPABASE_ANON_KEY.includes('YOUR_ANON_KEY_HERE');

  const isLocalDevHost = Boolean(
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '[::1]' ||
      window.location.protocol === 'file:')
  );

  const isDemoAllowed = Boolean(isLocalDevHost && config.ALLOW_LOCAL_DEMO_MODE !== false);

  function renderServiceUnavailableBanner() {
    if (typeof document === 'undefined') return;
    const attach = () => {
      if (!document.body || document.getElementById('service-unavailable-banner')) return;
      const banner = document.createElement('div');
      banner.id = 'service-unavailable-banner';
      banner.setAttribute('role', 'alert');
      banner.style.cssText = 'position:sticky;top:0;z-index:9999;background:#7f1d1d;color:#fef2f2;padding:0.75rem 1rem;text-align:center;font-size:0.9rem;font-weight:600;border-bottom:1px solid #ef4444;';
      banner.textContent = 'Service temporarily unavailable: Unable to connect to live authentication & study servers. Please refresh or disable script blockers.';
      document.body.prepend(banner);
    };
    if (document.body) {
      attach();
    } else if (typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', attach, { once: true });
    }
  }

  if (isConfigured && window.supabase && typeof window.supabase.createClient === 'function') {
    try {
      supabaseInstance = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      isLive = true;
      console.log('✅ BoardsBuddy: Connected to live Supabase project at', config.SUPABASE_URL);
    } catch (err) {
      console.error('⚠️ BoardsBuddy: Failed to initialize Supabase client:', err);
    }
  } else if (isDemoAllowed) {
    console.info('ℹ️ BoardsBuddy: Running in Local Dev Demo Mode with local seed data.');
  } else {
    console.error('❌ BoardsBuddy: Live Supabase client unavailable and demo mode is disabled in production.');
    renderServiceUnavailableBanner();
  }

  // Initialize LocalStorage with seed data ONLY in explicit local dev demo mode
  function ensureLocalStorageData() {
    if (!isDemoAllowed || typeof localStorage === 'undefined') return;
    const keys = config.STORAGE_KEYS;
    const seed = window.BOARDSBUDDY_MOCK_DATA || {};

    if (!localStorage.getItem(keys.MOCK_DB_BOARDS) && seed.boards) {
      localStorage.setItem(keys.MOCK_DB_BOARDS, JSON.stringify(seed.boards));
    }
    if (!localStorage.getItem(keys.MOCK_DB_CLASSES) && seed.classes) {
      localStorage.setItem(keys.MOCK_DB_CLASSES, JSON.stringify(seed.classes));
    }
    if (!localStorage.getItem(keys.MOCK_DB_RESOURCES) && seed.resources) {
      localStorage.setItem(keys.MOCK_DB_RESOURCES, JSON.stringify(seed.resources));
    }
    if (!localStorage.getItem(keys.MOCK_DB_CHAPTERS) && seed.chapters) {
      localStorage.setItem(keys.MOCK_DB_CHAPTERS, JSON.stringify(seed.chapters));
    }
    if (!localStorage.getItem(keys.MOCK_DB_SUBJECTS) && seed.subjects) {
      localStorage.setItem(keys.MOCK_DB_SUBJECTS, JSON.stringify(seed.subjects));
    }
    if (!localStorage.getItem(keys.MOCK_DB_QUIZ_QUESTIONS) && seed.quizQuestions) {
      localStorage.setItem(keys.MOCK_DB_QUIZ_QUESTIONS, JSON.stringify(seed.quizQuestions));
    }
  }

  if (!isLive && isDemoAllowed) {
    ensureLocalStorageData();
  }

  // Export client and status
  window.BoardsBuddyClient = {
    client: supabaseInstance,
    isLive: function () {
      return isLive;
    },
    isDemoAllowed: function () {
      return !isLive && isDemoAllowed;
    },
    getConfig: function () {
      return config;
    }
  };
})();
