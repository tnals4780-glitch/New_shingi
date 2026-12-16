export function bindViewSettings() {
  const theme = document.querySelector('[data-theme-control]');
  const layout = document.querySelector('[data-layout-control]');

  function applyTheme(enabled) {
    document.documentElement.dataset.theme = enabled ? 'blueprint' : 'default';
    theme.setAttribute('aria-pressed', String(enabled));
  }

  function applyLayout(enabled) {
    document.body.classList.toggle('layout-compact', enabled);
    layout.setAttribute('aria-pressed', String(enabled));
  }

  applyTheme(localStorage.getItem('wisync-theme') === 'blueprint');
  applyLayout(localStorage.getItem('wisync-layout') === 'compact');
  theme.onclick = () => {
    const enabled = theme.getAttribute('aria-pressed') !== 'true';
    applyTheme(enabled);
    localStorage.setItem('wisync-theme', enabled ? 'blueprint' : 'default');
  };
  layout.onclick = () => {
    const enabled = layout.getAttribute('aria-pressed') !== 'true';
    applyLayout(enabled);
    localStorage.setItem('wisync-layout', enabled ? 'compact' : 'default');
  };
}
