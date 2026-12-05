(() => {
  const tabs = document.querySelectorAll('.showcase-tab');
  const panels = document.querySelectorAll('.showcase-tab-panel');
  const frame = document.querySelector('#planetary-winds-frame');

  tabs.forEach(tab => tab.addEventListener('click', () => {
    const panelId = tab.getAttribute('aria-controls');
    tabs.forEach(item => item.setAttribute('aria-selected', String(item === tab)));
    panels.forEach(panel => { panel.hidden = panel.id !== panelId; });

    if (panelId === 'panel-earth-winds' && !frame.hasAttribute('src')) {
      frame.src = frame.dataset.src;
    }
  }));

  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow) return;
    const height = event.data?.planetaryWindsHeight;
    if (Number.isInteger(height) && height > 0 && height < 5000) {
      frame.style.height = `${height}px`;
    }
  });
})();
