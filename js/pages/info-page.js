/**
 * Initializes header navigation on informational and legal pages.
 */
document.addEventListener('DOMContentLoaded', () => {
  if (window.UI && typeof window.UI.renderStudyNav === 'function') {
    window.UI.renderStudyNav('');
  }
});
