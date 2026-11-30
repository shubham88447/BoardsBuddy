/**
 * BoardsBuddy - Student Authentication Controller (pages/auth.html)
 */
document.addEventListener('DOMContentLoaded', async () => {
  const OAUTH_REDIRECT_KEY = 'boardsbuddy_post_auth_redirect';
  const tabLoginBtn = document.getElementById('tab-login-btn');
  const tabSignupBtn = document.getElementById('tab-signup-btn');
  const loginForm = document.getElementById('login-form');
  const signupForm = document.getElementById('signup-form');

  const loginError = document.getElementById('login-error');
  const signupError = document.getElementById('signup-error');

  const urlParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  const redirectParam = urlParams.get('redirect');
  const messageParam = urlParams.get('message');
  const oauthError = urlParams.get('error') || hashParams.get('error');
  const oauthErrorCode = urlParams.get('error_code') || hashParams.get('error_code');
  const oauthErrorDesc = urlParams.get('error_description') || hashParams.get('error_description');

  if (messageParam) {
    const banner = document.getElementById('auth-notice-banner');
    const text = document.getElementById('auth-notice-text');
    if (banner && text) {
      text.textContent = messageParam;
      banner.classList.remove('hidden');
    }
  }

  if (oauthError) {
    const isCancelled = oauthError === 'access_denied';
    const isBadState = oauthErrorCode === 'bad_oauth_state' || /oauth state not found/i.test(oauthErrorDesc || '');
    const friendlyMsg = isCancelled
      ? 'Google sign-in was cancelled. You can try again or sign in with email and password.'
      : isBadState
        ? 'Google sign-in state expired or was interrupted (often caused by browser privacy shields, navigating back, or a Supabase Site URL mismatch). Please click "Continue with Google" again.'
        : (oauthErrorDesc ? decodeURIComponent(oauthErrorDesc.replace(/\+/g, ' ')) : 'Google sign-in failed. Please try again.');
    loginError.textContent = friendlyMsg;
    loginError.classList.remove('hidden');
    if (window.UI) UI.showToast(friendlyMsg, 'warning', 6000);
    try {
      const cleanUrl = window.location.pathname + (redirectParam ? `?redirect=${encodeURIComponent(redirectParam)}` : '');
      window.history.replaceState({}, '', cleanUrl);
    } catch (_) {}
  }

  function getSafeRedirectUrl(rawTarget = null) {
    const candidate = rawTarget || redirectParam || sessionStorage.getItem(OAUTH_REDIRECT_KEY);
    if (!candidate || typeof candidate !== 'string') return 'textbooks.html';
    try {
      let decoded = candidate;
      for (let i = 0; i < 2; i++) {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      }
      const cleaned = decoded.replace(/[\u0000-\u001f\u007f]/g, '').trim();
      const collapsed = cleaned.replace(/\s+/g, '').toLowerCase();
      if (!cleaned || cleaned.startsWith('\\') || cleaned.startsWith('//')) {
        return 'textbooks.html';
      }
      if (/^(javascript|data|vbscript|file):/i.test(collapsed)) {
        return 'textbooks.html';
      }
      const parsed = new URL(cleaned, window.location.origin);
      if (parsed.origin !== window.location.origin) {
        return 'textbooks.html';
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'textbooks.html';
      }
      if (parsed.pathname.includes('auth.html') || parsed.pathname === '/auth' || parsed.pathname === '/pages/auth') {
        return 'textbooks.html';
      }
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (_) {
      return 'textbooks.html';
    }
  }

  async function loadSignupBoardOptions() {
    const selectEl = document.getElementById('signup-board');
    if (!selectEl || !window.DbService) return;
    try {
      const [boards, classes] = await Promise.all([
        DbService.getBoards({ activeOnly: true }),
        DbService.getClasses(null, { activeOnly: true })
      ]);
      const options = [];
      (boards || []).forEach(b => {
        const boardClasses = (classes || []).filter(c => c.board_id === b.id);
        boardClasses.forEach(c => {
          options.push({
            value: `${b.name}|${c.name}|${b.id}|${c.id}`,
            label: `${b.name} • ${c.name}`
          });
        });
      });
      if (options.length > 0) {
        selectEl.innerHTML = '';
        options.forEach((opt, idx) => {
          const optionEl = document.createElement('option');
          optionEl.value = opt.value;
          optionEl.textContent = opt.label;
          if (idx === 0) optionEl.selected = true;
          selectEl.appendChild(optionEl);
        });
      }
    } catch (err) {
      console.warn('Could not load dynamic signup boards:', err);
    }
  }
  loadSignupBoardOptions();

  let hasHandledSession = false;
  async function handleAuthenticatedUser(user, showSuccessToast = false) {
    if (!user || hasHandledSession) return;
    hasHandledSession = true;

    try {
      await AuthService.syncUserProfile(user);
      if (window.UI && typeof window.UI.updateHeaderContext === 'function') {
        await window.UI.updateHeaderContext();
      }
    } catch (syncErr) {
      console.warn('Profile sync error:', syncErr);
    }

    const savedRedirect = sessionStorage.getItem(OAUTH_REDIRECT_KEY);
    const targetUrl = getSafeRedirectUrl(redirectParam || savedRedirect);
    sessionStorage.removeItem(OAUTH_REDIRECT_KEY);

    if (showSuccessToast && window.UI) {
      UI.showToast('Signed in successfully! Redirecting...', 'success');
    }
    setTimeout(() => {
      window.location.href = targetUrl;
    }, showSuccessToast ? 350 : 50);
  }

  if (window.AuthService) {
    const isOAuthCallback = urlParams.has('code') || hashParams.has('access_token');
    window.AuthService.getCurrentUser().then(user => {
      if (user && (!messageParam || isOAuthCallback)) {
        handleAuthenticatedUser(user, isOAuthCallback);
      }
    });

    window.AuthService.onAuthStateChange((event, user) => {
      if (user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
        handleAuthenticatedUser(user, event === 'SIGNED_IN');
      }
    });
  }

  function switchTab(isLogin) {
    if (isLogin) {
      tabLoginBtn.style.borderBottomColor = 'var(--primary-600)';
      tabLoginBtn.style.color = 'var(--primary-600)';
      tabSignupBtn.style.borderBottomColor = 'transparent';
      tabSignupBtn.style.color = 'var(--text-muted)';
      loginForm.classList.remove('hidden');
      signupForm.classList.add('hidden');
    } else {
      tabSignupBtn.style.borderBottomColor = 'var(--primary-600)';
      tabSignupBtn.style.color = 'var(--primary-600)';
      tabLoginBtn.style.borderBottomColor = 'transparent';
      tabLoginBtn.style.color = 'var(--text-muted)';
      signupForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    }
  }

  tabLoginBtn.addEventListener('click', () => switchTab(true));
  tabSignupBtn.addEventListener('click', () => switchTab(false));

  if (window.location.hash === '#signup') {
    switchTab(false);
  }

  document.querySelectorAll('.google-oauth-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      loginError.classList.add('hidden');
      signupError.classList.add('hidden');

      const activeErrorBox = signupForm.classList.contains('hidden') ? loginError : signupError;
      const originalLabel = btn.querySelector('span').textContent;

      document.querySelectorAll('.google-oauth-btn').forEach(b => { b.disabled = true; });
      btn.querySelector('span').textContent = 'Connecting to Google...';

      try {
        if (redirectParam) {
          sessionStorage.setItem(OAUTH_REDIRECT_KEY, getSafeRedirectUrl(redirectParam));
        }
        await AuthService.signInWithGoogle();
      } catch (err) {
        const msg = err.message || 'Could not start Google sign-in. Please verify OAuth setup.';
        activeErrorBox.textContent = msg;
        activeErrorBox.classList.remove('hidden');
        if (window.UI) UI.showToast(msg, 'error');
        document.querySelectorAll('.google-oauth-btn').forEach(b => { b.disabled = false; });
        btn.querySelector('span').textContent = originalLabel;
      }
    });
  });

  const LOGIN_THROTTLE_KEY = 'bb_login_throttle';
  function getLoginThrottleState() {
    try { return JSON.parse(sessionStorage.getItem(LOGIN_THROTTLE_KEY) || '{}'); } catch { return {}; }
  }
  function setLoginThrottleState(state) {
    try { sessionStorage.setItem(LOGIN_THROTTLE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    const throttle = getLoginThrottleState();
    if (throttle.lockedUntil && Date.now() < throttle.lockedUntil) {
      const waitSec = Math.ceil((throttle.lockedUntil - Date.now()) / 1000);
      loginError.textContent = `Too many failed sign-in attempts. Please wait ${waitSec}s before trying again.`;
      loginError.classList.remove('hidden');
      return;
    }

    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('login-submit-btn');

    btn.disabled = true;
    btn.querySelector('span').textContent = 'Signing in...';

    try {
      const res = await AuthService.signIn(email, password);
      setLoginThrottleState({ failures: 0, lockedUntil: 0 });
      if (res?.user) {
        await AuthService.syncUserProfile(res.user);
      }
      UI.showToast('Login successful! Redirecting...', 'success');
      const targetUrl = getSafeRedirectUrl();
      sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
      setTimeout(() => {
        window.location.href = targetUrl;
      }, 400);
    } catch (err) {
      const nextFailures = (throttle.failures || 0) + 1;
      const lockedUntil = nextFailures >= 5 ? Date.now() + 30000 : 0;
      setLoginThrottleState({ failures: nextFailures, lockedUntil });
      loginError.textContent = lockedUntil
        ? 'Too many failed attempts. Please wait 30 seconds before trying again.'
        : (err.message || 'Login failed. Please verify credentials.');
      loginError.classList.remove('hidden');
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Sign In';
    }
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    signupError.classList.add('hidden');
    const name = document.getElementById('signup-name').value;
    const email = document.getElementById('signup-email').value;
    const password = document.getElementById('signup-password').value;
    const boardVal = document.getElementById('signup-board')?.value || '';
    const [selBoard, selClass, selBoardId, selClassId] = boardVal.split('|');
    const btn = document.getElementById('signup-submit-btn');

    btn.disabled = true;
    btn.querySelector('span').textContent = 'Creating account...';

    try {
      const res = await AuthService.signUp(email, password, name, selBoard, selClass);
      if (selBoard && selClass) {
        localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.SELECTED_BOARD, selBoard);
        localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.SELECTED_CLASS, selClass);
        localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.CURRICULUM_CONFIRMED || 'boardsbuddy_curriculum_confirmed', '1');
        if (selBoardId) localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.SELECTED_BOARD_ID, selBoardId);
        if (selClassId) localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.SELECTED_CLASS_ID, selClassId);
      }
      if (res?.session && res?.user) {
        await AuthService.syncUserProfile(res.user);
        UI.showToast('Registration successful! Welcome to BoardsBuddy.', 'success');
        const targetUrl = getSafeRedirectUrl();
        sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
        setTimeout(() => {
          window.location.href = targetUrl;
        }, 400);
      } else {
        UI.showToast('Account created! Please check your email inbox to confirm your address before signing in.', 'success', 6000);
        btn.disabled = false;
        btn.querySelector('span').textContent = 'Create Student Account';
        switchTab(true);
        loginError.style.background = 'rgba(16, 185, 129, 0.1)';
        loginError.style.borderColor = '#10b981';
        loginError.style.color = '#10b981';
        loginError.textContent = 'Registration successful! Please verify your email address from your inbox, then sign in below.';
        loginError.classList.remove('hidden');
      }
    } catch (err) {
      signupError.textContent = err.message || 'Registration failed.';
      signupError.classList.remove('hidden');
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Create Student Account';
    }
  });

  const resetDialog = document.getElementById('reset-dialog');
  document.getElementById('forgot-password-link').addEventListener('click', (e) => {
    e.preventDefault();
    resetDialog.showModal();
  });
  document.getElementById('close-reset-dialog-btn').addEventListener('click', () => resetDialog.close());
  document.getElementById('cancel-reset-btn').addEventListener('click', () => resetDialog.close());

  document.getElementById('reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const resetEmail = document.getElementById('reset-email').value;
    const feedback = document.getElementById('reset-feedback');
    const RESET_COOLDOWN_KEY = 'bb_reset_last_sent';
    try {
      const lastSent = parseInt(sessionStorage.getItem(RESET_COOLDOWN_KEY) || '0', 10);
      if (lastSent && Date.now() - lastSent < 45000) {
        const waitSec = Math.ceil((45000 - (Date.now() - lastSent)) / 1000);
        feedback.className = 'text-muted';
        feedback.style.color = 'var(--warning-600)';
        feedback.textContent = `Reset link already requested. Please wait ${waitSec}s before retrying.`;
        feedback.classList.remove('hidden');
        return;
      }
    } catch (_) {}

    feedback.className = 'text-muted';
    feedback.textContent = 'Sending reset link...';
    feedback.classList.remove('hidden');

    try {
      await AuthService.resetPassword(resetEmail);
      try { sessionStorage.setItem(RESET_COOLDOWN_KEY, String(Date.now())); } catch (_) {}
      feedback.style.color = 'var(--success-600)';
      feedback.textContent = 'A reset link has been dispatched to your email address.';
      setTimeout(() => resetDialog.close(), 2500);
    } catch (err) {
      feedback.style.color = 'var(--danger-500)';
      feedback.textContent = err.message;
    }
  });
});
