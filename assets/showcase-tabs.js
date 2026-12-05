(() => {
  const tabs = document.querySelectorAll('.showcase-tab');
  const panels = document.querySelectorAll('.showcase-tab-panel');
  const frame = document.querySelector('#planetary-winds-frame');
  const mathFrame = document.querySelector('#pythagorean-frame');

  tabs.forEach(tab => tab.addEventListener('click', () => {
    const panelId = tab.getAttribute('aria-controls');
    tabs.forEach(item => item.setAttribute('aria-selected', String(item === tab)));
    panels.forEach(panel => { panel.hidden = panel.id !== panelId; });

    if (panelId === 'panel-earth-winds' && !frame.hasAttribute('src')) {
      frame.src = frame.dataset.src;
    }
  }));

  window.addEventListener('message', event => {
    if (!event.source) return;
    const target = event.source === mathFrame?.contentWindow ? mathFrame
      : event.source === frame.contentWindow ? frame : null;
    if (!target) return;
    const height = target === mathFrame ? event.data?.pythagoreanHeight : event.data?.planetaryWindsHeight;
    if (Number.isInteger(height) && height > 0 && height < 5000) {
      target.style.height = `${height}px`;
    }
  });
})();
