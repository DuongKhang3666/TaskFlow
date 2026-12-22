/* global window, document */
// Runs before the first paint so the page never flashes the wrong theme (US-UI-02).
// A static file because the CSP forbids inline scripts. Keep in step with src/lib/theme.ts.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('tf_theme');
  } catch {
    // Storage unavailable: follow the system.
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#16181d' : '#ffffff');
  }
})();
