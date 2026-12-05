/* 畢氏定理探索館：分頁切換與模型生命週期（隱藏的分頁不執行動畫） */
(() => {
  'use strict';
  const tabs = [...document.querySelectorAll('.ex-tabs [role=tab]')];
  const labs = {};
  const fluidRoot = document.querySelector('[data-fluid-root]');
  labs['panel-fluid'] = window.createFluidLab ? window.createFluidLab(fluidRoot) : null;
  const lazy = {
    'panel-rearrange': () => window.createRearrangeProof && window.createRearrangeProof(document.querySelector('[data-rearrange-root]')),
    'panel-similar': () => window.createSimilarProof && window.createSimilarProof(document.querySelector('[data-similar-root]')),
  };
  function select(tab) {
    tabs.forEach(t => {
      const on = t === tab, panel = document.getElementById(t.getAttribute('aria-controls'));
      t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; panel.hidden = !on;
      if (on && !labs[panel.id] && lazy[panel.id]) labs[panel.id] = lazy[panel.id]();
      if (labs[panel.id] && labs[panel.id].setActive) labs[panel.id].setActive(on);
    });
    const id = tab.getAttribute('aria-controls');
    if (history.replaceState) history.replaceState(null, '', '#' + id.replace('panel-', ''));
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); select(n);
    });
  });
  const start = tabs.find(t => '#' + t.getAttribute('aria-controls').replace('panel-', '') === location.hash);
  if (start) select(start);
  window.__explorer = { labs, select: id => select(tabs.find(t => t.getAttribute('aria-controls') === id)) };
})();
