/**
 * BoardsBuddy - Authentication Service
 * Interfaces directly with Supabase Auth with secure role verification.
 */

const AuthService = (function () {
  const bridge = window.BoardsBuddyClient;
  const config = window.BOARDSBUDDY_CONFIG || {};

  function isDemoModeAllowed() {
    return Boolean(!bridge.isLive() && typeof bridge.isDemoAllowed === 'function' && bridge.isDemoAllowed());
  }

  /**
   * Register a new student account
   */
  async function signUp(email, password, fullName, selectedBoard, selectedClass) {
    if (!email || !password) {
      throw new Error('Email and password are required.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    if (bridge.isLive()) {
      const { data, error } = await bridge.client.auth.signUp({
        email: email.trim(),
        password: password,
        options: {
          data: {
            full_name: fullName || email.split('@')[0],
            selected_board: selectedBoard || config.DEFAULTS.BOARD_NAME,
            selected_class: selectedClass || config.DEFAULTS.CLASS_NAME
          }
        }
      });
      if (error) throw error;
      return data;
    } else if (isDemoModeAllowed()) {
      // Local dev demo mode simulation ONLY
      const mockUser = {
        id: 'usr-' + Math.random().toString(36).substring(2, 9),
        email: email.trim(),
        user_metadata: {
          full_name: fullName || email.split('@')[0],
          selected_board: selectedBoard || config.DEFAULTS.BOARD_NAME,
          selected_class: selectedClass || config.DEFAULTS.CLASS_NAME
        },
        role: 'student'
      };
      localStorage.setItem(config.STORAGE_KEYS.USER_SESSION, JSON.stringify(mockUser));
      return { user: mockUser, session: { user: mockUser } };
    } else {
      throw new Error('Authentication service is temporarily unavailable. Demo signup is disabled in production.');
    }
  }

  /**
   * Synchronize authenticated user profile in public.profiles (without duplicating rows or elevating roles)
   */
  async function syncUserProfile(user) {
    if (!user || !user.id) return null;

    const fullName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      (user.email ? user.email.split('@')[0] : 'Student');

    const avatarUrl =
      user.user_metadata?.avatar_url ||
      user.user_metadata?.picture ||
      null;

    if (bridge.isLive()) {
      try {
        const payload = {
          id: user.id,
          email: user.email || null,
          full_name: fullName,
          avatar_url: avatarUrl,
          updated_at: new Date().toISOString()
        };

        let { data, error } = await bridge.client
          .from('profiles')
          .upsert(payload, { onConflict: 'id' })
          .select()
          .maybeSingle();

        // Graceful fallback if email column migration has not been applied yet
        if (error && /email/i.test(error.message || '')) {
          const fallbackPayload = {
            id: user.id,
            full_name: fullName,
            avatar_url: avatarUrl,
            updated_at: new Date().toISOString()
          };
          const retry = await bridge.client
            .from('profiles')
            .upsert(fallbackPayload, { onConflict: 'id' })
            .select()
            .maybeSingle();
          data = retry.data;
          error = retry.error;
        }

        if (error) {
          console.warn('Profile sync warning:', error.message);
          return null;
        }
        return data;
      } catch (err) {
        console.warn('Profile sync failed:', err);
        return null;
      }
    }
    return {
      id: user.id,
      email: user.email || null,
      full_name: fullName,
      avatar_url: avatarUrl,
      created_at: user.created_at || new Date().toISOString()
    };
  }

  /**
   * Sign in or register using Google OAuth via Supabase Auth
   */
  async function signInWithGoogle() {
    if (!bridge.isLive()) {
      throw new Error('Google Sign-In requires a live Supabase connection with Google OAuth configured.');
    }

    const { data, error } = await bridge.client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/pages/auth.html'
      }
    });

    if (error) throw error;
    return data;
  }

  /**
   * Sign in an existing user
   */
  async function signIn(email, password) {
    if (!email || !password) {
      throw new Error('Please enter both email and password.');
    }

    if (bridge.isLive()) {
      const { data, error } = await bridge.client.auth.signInWithPassword({
        email: email.trim(),
        password: password
      });
      if (error) throw error;
      return data;
    } else if (isDemoModeAllowed()) {
      // Local dev demo authentication ONLY (never elevates to admin from email string)
      const mockUser = {
        id: 'usr-demo-student',
        email: email.trim(),
        user_metadata: {
          full_name: 'Demo Student',
          selected_board: config.DEFAULTS.BOARD_NAME,
          selected_class: config.DEFAULTS.CLASS_NAME
        },
        role: 'student'
      };
      localStorage.setItem(config.STORAGE_KEYS.USER_SESSION, JSON.stringify(mockUser));
      return { user: mockUser, session: { user: mockUser } };
    } else {
      throw new Error('Authentication service is temporarily unavailable. Demo sign-in is disabled in production.');
    }
  }

  /**
   * Update authenticated student's display name and/or profile photo across Supabase Auth & public.profiles
   */
  async function updateUserProfile({ fullName, avatarUrl, removeAvatar = false } = {}) {
    const user = await getCurrentUser();
    if (!user || !user.id) {
      throw new Error('Please sign in to update your account.');
    }

    const cleanName = String(fullName || '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanName.length < 2 || cleanName.length > 60) {
      throw new Error('Please enter a display name between 2 and 60 characters.');
    }

    let nextAvatarUrl;
    const hasExplicitAvatarChange = removeAvatar || avatarUrl !== undefined;

    if (removeAvatar) {
      nextAvatarUrl = null;
    } else if (avatarUrl !== undefined) {
      const trimmedAvatar = avatarUrl === null ? '' : String(avatarUrl).trim();
      if (!trimmedAvatar) {
        nextAvatarUrl = null;
      } else if (window.UI && typeof window.UI.safeHttpUrl === 'function') {
        const checked = window.UI.safeHttpUrl(trimmedAvatar, { allowBlob: !bridge.isLive() });
        if (!checked) {
          throw new Error('Please provide a valid HTTPS profile photo URL.');
        }
        nextAvatarUrl = checked;
      } else {
        try {
          const parsed = new URL(trimmedAvatar);
          const allowedProtocols = bridge.isLive() ? ['https:', 'http:'] : ['https:', 'http:', 'blob:'];
          if (!allowedProtocols.includes(parsed.protocol)) {
            throw new Error('Invalid protocol');
          }
          nextAvatarUrl = parsed.href;
        } catch {
          throw new Error('Please provide a valid HTTPS profile photo URL.');
        }
      }
    } else {
      nextAvatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
    }

    const metadataPatch = {
      full_name: cleanName,
      name: cleanName
    };
    if (hasExplicitAvatarChange) {
      metadataPatch.avatar_url = nextAvatarUrl;
      if (nextAvatarUrl === null) {
        metadataPatch.picture = null;
      }
    }

    if (bridge.isLive()) {
      const { data, error } = await bridge.client.auth.updateUser({
        data: metadataPatch
      });
      if (error) throw error;

      const updatedUser = data?.user || {
        ...user,
        user_metadata: {
          ...(user.user_metadata || {}),
          ...metadataPatch
        }
      };

      await syncUserProfile(updatedUser);
      return updatedUser;
    } else if (isDemoModeAllowed()) {
      const updatedUser = {
        ...user,
        user_metadata: {
          ...(user.user_metadata || {}),
          ...metadataPatch
        }
      };
      localStorage.setItem(config.STORAGE_KEYS.USER_SESSION, JSON.stringify(updatedUser));
      return updatedUser;
    } else {
      throw new Error('Profile updates require a live authenticated connection.');
    }
  }

  /**
   * Sign out current user
   */
  async function signOut() {
    if (bridge.isLive()) {
      const { error } = await bridge.client.auth.signOut();
      if (error) console.error('SignOut error:', error);
    }
    localStorage.removeItem(config.STORAGE_KEYS.USER_SESSION);
    if (window.DbService && typeof window.DbService.clearCatalogCache === 'function') {
      window.DbService.clearCatalogCache();
    }

    const protectedPages = ['notes.html', 'short-notes.html', 'pyqs.html', 'chapterwise-pyqs.html', 'pyq-solutions.html', 'quiz.html', 'profile.html', 'bookmarks.html'];
    const isProtected = protectedPages.some(p => window.location.pathname.includes(p));
    if (isProtected) {
      const isPagesDir = window.location.pathname.includes('/pages/');
      window.location.href = isPagesDir ? 'textbooks.html' : 'pages/textbooks.html';
    } else {
      window.location.reload();
    }
  }

  /**
   * Request password reset email
   */
  async function resetPassword(email) {
    if (!email) throw new Error('Please provide your registered email address.');
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + '/pages/auth.html#reset-password'
      });
      if (error) throw error;
      return data;
    } else if (isDemoModeAllowed()) {
      return { message: 'Password reset link sent (simulated for local dev mode).' };
    } else {
      throw new Error('Password reset service is temporarily unavailable.');
    }
  }

  /**
   * Get currently authenticated user
   */
  async function getCurrentUser() {
    if (bridge.isLive()) {
      const { data: { session } } = await bridge.client.auth.getSession();
      return session?.user || null;
    } else if (isDemoModeAllowed()) {
      try {
        const saved = localStorage.getItem(config.STORAGE_KEYS.USER_SESSION);
        return saved ? JSON.parse(saved) : null;
      } catch {
        return null;
      }
    } else {
      return null;
    }
  }

  /**
   * Verify if current authenticated user has verified Admin role
   */
  async function checkIsAdmin() {
    const user = await getCurrentUser();
    if (!user) return false;

    if (bridge.isLive()) {
      try {
        // 1. Query the security-restricted user_roles table
        const { data, error } = await bridge.client
          .from('user_roles')
          .select('role')
          .eq('user_id', user.id)
          .eq('role', 'admin')
          .maybeSingle();

        if (error) {
          console.warn('Admin check error:', error);
          return false;
        }
        return data?.role === 'admin';
      } catch (e) {
        console.error('Failed to verify admin status:', e);
        return false;
      }
    } else if (isDemoModeAllowed()) {
      // In local dev demo mode ONLY, verify explicit role property
      return user.role === 'admin';
    } else {
      return false;
    }
  }

  /**
   * Synchronously check if a session token exists in local storage
   */
  function hasUserSessionSync() {
    if (bridge.isLive()) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
          try {
            const val = JSON.parse(localStorage.getItem(key));
            if (val && (val.user || val.access_token)) return true;
          } catch (_) {}
        }
      }
      return false;
    }
    if (!isDemoModeAllowed()) return false;
    const local = localStorage.getItem(config.STORAGE_KEYS.USER_SESSION);
    return !!local;
  }

  /**
   * Protect student pages: redirects unauthenticated users to login with destination and message preserved
   */
  async function requireUserAuth(options = {}) {
    if (window.location.pathname.includes('auth.html')) return true;

    const user = await getCurrentUser();
    if (!user) {
      const msgArg = typeof options === 'string' ? options : options?.message;
      const message = msgArg || 'Please log in or create an account to access this content.';
      const isPagesDir = window.location.pathname.includes('/pages/');
      const authPath = isPagesDir ? 'auth.html' : 'pages/auth.html';
      const currentUrl = window.location.pathname + window.location.search + window.location.hash;
      const redirectUrl = `${authPath}?redirect=${encodeURIComponent(currentUrl)}&message=${encodeURIComponent(message)}`;
      window.location.href = redirectUrl;
      return false;
    }
    return true;
  }

  /**
   * Protect admin pages: redirects non-admin users to login immediately
   */
  async function requireAdminAuth(loginRedirectUrl = '/admin/login.html') {
    const isAdmin = await checkIsAdmin();
    if (!isAdmin) {
      console.warn('⛔ Unauthorized admin access attempt. Redirecting to admin login.');
      window.location.href = loginRedirectUrl;
      return false;
    }
    return true;
  }

  /**
   * Retrieve current Supabase JWT access token for authenticated server API calls
   */
  async function getAccessToken() {
    if (bridge.isLive()) {
      try {
        const { data, error } = await bridge.client.auth.getSession();
        if (error) return null;
        return data?.session?.access_token || null;
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Listen to auth state transitions
   */
  function onAuthStateChange(callback) {
    if (bridge.isLive()) {
      return bridge.client.auth.onAuthStateChange((event, session) => {
        callback(event, session?.user || null);
      });
    } else {
      const user = getCurrentUser();
      callback('INITIAL', user);
      return { data: { subscription: { unsubscribe: () => {} } } };
    }
  }

  return {
    signUp,
    signIn,
    signInWithGoogle,
    syncUserProfile,
    updateUserProfile,
    signOut,
    resetPassword,
    getCurrentUser,
    getAccessToken,
    hasUserSessionSync,
    checkIsAdmin,
    requireUserAuth,
    requireAdminAuth,
    onAuthStateChange
  };
})();

window.AuthService = AuthService;
