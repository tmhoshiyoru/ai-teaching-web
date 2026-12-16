(() => {
  const tabs = [...document.querySelectorAll('.showcase-tab')];
  const panels = document.querySelectorAll('.showcase-tab-panel');
  const windFrame = document.querySelector('#planetary-winds-frame');
  const mathFrame = document.querySelector('#pythagorean-frame');
  const wordFrame = document.querySelector('#word-puzzle-frame');

  window.addEventListener('message', event => {
    if (!event.source || event.origin !== location.origin) return;
    const target = [mathFrame, windFrame, wordFrame].find(frame => frame.contentWindow === event.source);
    if (!target) return;
    let height;
    if (target === wordFrame) {
      if (event.data?.type !== 'word-puzzle-size') return;
      height = event.data.height;
    } else {
      height = target === mathFrame ? event.data?.pythagoreanHeight : event.data?.planetaryWindsHeight;
    }
    if (Number.isInteger(height) && height > 0 && height < 5000) {
      target.style.height = height + 'px';
    }
  });

  function activate(tab) {
    const selected = document.getElementById(tab.getAttribute('aria-controls'));
    tabs.forEach(item => {
      item.setAttribute('aria-selected', String(item === tab));
      item.tabIndex = item === tab ? 0 : -1;
    });
    panels.forEach(panel => { panel.hidden = panel !== selected; });
    const frame = selected.querySelector('iframe[data-src]:not([src])');
    if (frame) frame.src = frame.dataset.src;
    return selected;
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      activate(tab);
      if (location.hash === '#english' && tab.id !== 'tab-english') {
        history.replaceState(history.state, '', location.pathname + location.search);
      }
    });
    tab.addEventListener('keydown', event => {
      const next = {ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  });

  // Keep the active demo accessible when a projector or tablet changes width.
  const narrow = window.matchMedia('(max-width: 820px)');
  function closeDrawer() {
    const toggle = document.getElementById('menu-toggle');
    if (narrow.matches && toggle?.getAttribute('aria-expanded') === 'true') toggle.click();
  }
  narrow.addEventListener('change', closeDrawer);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeDrawer();
  });

  function openEnglishLink() {
    if (location.hash !== '#english') return;
    const panel = activate(document.getElementById('tab-english'));
    const topbar = document.querySelector('.topbar');
    panel.style.scrollMarginTop = topbar.offsetHeight + 'px';
    panel.scrollIntoView({block: 'start', behavior: 'instant'});
  }

  activate(tabs.find(tab => tab.getAttribute('aria-selected') === 'true'));
  openEnglishLink();
  window.addEventListener('hashchange', openEnglishLink);
})();
