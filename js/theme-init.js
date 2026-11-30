/**
 * BoardsBuddy - Synchronous Pre-Paint Theme Initializer
 * Runs in <head> before stylesheets paint to prevent light/dark mode flash (FOUC).
 */
(function () {
  try {
    var savedTheme = localStorage.getItem('boardsbuddy_theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var activeTheme = savedTheme || (prefersDark ? 'dark' : 'light');
    if (activeTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  } catch (_) {}
})();
