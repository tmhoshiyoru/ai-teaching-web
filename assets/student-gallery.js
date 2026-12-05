/* 學生互動教材 Gallery
   - mountGallery(options)：完整展示區（精選、搜尋、分區、科目篩選、投影模式）
   - mountFeatured(element, options)：可單獨嵌入示範作品區的精選元件
   不使用 fetch，file:// 與 GitHub Pages 皆可執行；縮圖延遲載入，作品不在本頁執行（另開新分頁）。 */
(function () {
  'use strict';

  var SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11 1.5c.55 4.6 2.4 6.45 7 7-4.6.55-6.45 2.4-7 7-.55-4.6-2.4-6.45-7-7 4.6-.55 6.45-2.4 7-7z"/><path fill="currentColor" d="M19 13.5c.3 2.3 1.2 3.2 3.5 3.5-2.3.3-3.2 1.2-3.5 3.5-.3-2.3-1.2-3.2-3.5-3.5 2.3-.3 3.2-1.2 3.5-3.5z" opacity=".75"/></svg>';
  var SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var IT = '資訊科技', OTHER = '其他學科';
  var IT_TOPICS = ['資安與防詐', '程式設計', '電腦與網路基礎', '媒體與資訊素養'];
  var SUBJECT_ORDER = ['國文', '英文', '日文', '西班牙文', '數學', '物理', '化學', '生物', '地球科學', '地理', '歷史', '公民'];
  var AI_LABEL = 'AI-Assisted Refinement｜AI 協作修正';
  var AI_NOTE = '學生原作・教師與 AI 協作修正';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k]; // 僅用於本檔內的固定圖示字串
      else if (k === 'className') node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  function order(list, value) { var i = list.indexOf(value); return i < 0 ? 99 : i; }
  function sortWorks(works) {
    return works.slice().sort(function (a, b) {
      if (a.category !== b.category) return a.category === IT ? -1 : 1;
      var ka = a.category === IT ? order(IT_TOPICS, a.topic) : order(SUBJECT_ORDER, a.subject);
      var kb = b.category === IT ? order(IT_TOPICS, b.topic) : order(SUBJECT_ORDER, b.subject);
      return ka - kb || a.title.localeCompare(b.title, 'zh-Hant');
    });
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s｜|・·:：、，,。]/g, ''); }

  // ---------- 單張作品卡片 ----------
  function card(w, opt) {
    var href = opt.dataRoot + w.path;
    var label = '開啟《' + w.title + '》（另開新分頁）';
    var img = el('img', { src: opt.dataRoot + w.thumbnail, alt: '《' + w.title + '》實際操作畫面', width: '1280', height: '800', loading: opt.eager ? 'eager' : 'lazy', decoding: 'async' });
    var thumb = el('a', { className: 'aiw-thumb', href: href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': label, tabindex: '-1' }, [img]);
    if (opt.showRank && w.featuredRank) thumb.appendChild(el('span', { className: 'aiw-rank', text: '精選 ' + w.featuredRank }));
    if (w.aiAssistedRefinement) thumb.appendChild(el('span', { className: 'aiw-ai-spark', title: AI_LABEL, html: SPARK }));

    var tags = el('div', { className: 'aiw-tags' });
    if (w.category === IT) { tags.appendChild(el('span', { className: 'aiw-tag', text: IT })); tags.appendChild(el('span', { className: 'aiw-tag aiw-tag--topic', text: w.topic })); }
    else tags.appendChild(el('span', { className: 'aiw-tag', text: w.subject }));
    if (w.requiresNetwork) tags.appendChild(el('span', { className: 'aiw-tag aiw-tag--net', text: '需網路', title: '需連線載入外部函式庫：' + (w.networkDependencies || []).join('、') }));
    if (w.subjectReviewPending || (opt.candidate && w.pendingReview && w.pendingReview.length)) {
      tags.appendChild(el('span', { className: 'aiw-tag aiw-tag--review', text: '學科內容待專業教師複核' }));
    }

    var body = el('div', { className: 'aiw-card-body' }, [
      tags,
      el('h3', { className: 'aiw-card-title', text: w.title }),
      el('p', { className: 'aiw-card-summary', text: w.summary }),
    ]);
    if (w.aiAssistedRefinement) {
      body.appendChild(el('div', { className: 'aiw-ai-badge', role: 'note' }, [
        el('span', { html: SPARK }),
        el('span', null, [el('b', { text: AI_LABEL }), el('small', { text: AI_NOTE })]),
      ]));
    }
    body.appendChild(el('div', { className: 'aiw-card-foot' }, [
      el('a', { className: 'aiw-play', href: href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': label, text: '開啟試玩 ↗' }),
      el('span', { className: 'aiw-newtab', text: '另開新分頁' }),
    ]));
    return el('article', { className: 'aiw-card', 'data-slug': w.slug }, [thumb, body]);
  }

  function featuredOf(data, limit) {
    return data.works.filter(function (w) { return w.featured; })
      .sort(function (a, b) { return a.featuredRank - b.featuredRank; }).slice(0, limit || 5);
  }

  // ---------- 精選元件（可嵌入示範作品區） ----------
  function mountFeatured(target, options) {
    var o = options || {}; var data = o.data || window.AIW009_GALLERY;
    if (!target) return;
    if (!data || !data.works) { target.appendChild(el('p', { className: 'aiw-empty', text: '找不到學生作品資料。' })); return; }
    var grid = el('div', { className: o.layout === 'compact' ? 'aiw-featured-compact' : 'aiw-featured-grid' });
    // 頁首大版型的 5 張精選縮圖立即載入；精簡版型（通常放在頁面下方）維持延遲載入
    featuredOf(data, o.limit).forEach(function (w) { grid.appendChild(card(w, { dataRoot: o.dataRoot || '', showRank: true, eager: o.layout !== 'compact', candidate: o.candidate })); });
    target.appendChild(grid);
    return grid;
  }

  // ---------- 完整展示區 ----------
  function mountGallery(options) {
    var o = options || {}; var data = o.data || window.AIW009_GALLERY;
    var root = o.root; if (!root) return;
    var dataRoot = o.dataRoot || '';
    if (!data || !data.works) {
      root.appendChild(el('div', { className: 'aiw-empty', text: '找不到學生作品資料。' }));
      return;
    }
    var works = sortWorks(data.works);
    var total = works.length;
    var state = { category: 'all', filter: null, query: '' };
    var storeKey = 'aiw009-projector';

    // 精選
    var featSection = root.querySelector('[data-aiw="featured"]');
    if (featSection) mountFeatured(featSection, { data: data, dataRoot: dataRoot, candidate: o.candidate });

    // 控制列
    var controls = root.querySelector('[data-aiw="controls"]');
    var input = el('input', { type: 'search', id: 'aiw-search', placeholder: '搜尋作品、科目或關鍵字', autocomplete: 'off', enterkeyhint: 'search' });
    var clear = el('button', { type: 'button', className: 'aiw-search-clear', 'aria-label': '清除搜尋', text: '×' });
    var search = el('div', { className: 'aiw-search', role: 'search' }, [el('label', { className: 'aiw-sr', for: 'aiw-search', text: '搜尋學生作品' }), el('span', { html: SEARCH }), input, clear]);
    var segment = el('div', { className: 'aiw-segment', role: 'group', 'aria-label': '作品分區' });
    [['all', '全部'], [IT, IT], [OTHER, OTHER]].forEach(function (p) {
      var b = el('button', { type: 'button', 'data-cat': p[0], 'aria-pressed': p[0] === 'all' ? 'true' : 'false', text: p[1] });
      segment.appendChild(b);
    });
    var projector = el('button', { type: 'button', className: 'aiw-tool', 'aria-pressed': 'false', title: '放大字級與卡片，適合教室投影', html: '<span aria-hidden="true">⛶</span> 投影模式' });
    var chips = el('div', { className: 'aiw-chips', role: 'group', 'aria-label': '科目與主題篩選' });
    var status = el('p', { className: 'aiw-status', role: 'status', 'aria-live': 'polite' });
    controls.appendChild(el('div', { className: 'aiw-controls-row' }, [search, segment, projector]));
    controls.appendChild(chips);
    controls.appendChild(status);

    // 分區
    var sectionsHost = root.querySelector('[data-aiw="sections"]');
    var sections = {};
    [[IT, 'aiw-it', '資訊科技', '資安防詐、程式設計、電腦與網路基礎、媒體素養'], [OTHER, 'aiw-other', '其他學科', '國文、英文、數學、自然、社會等學科的互動教材']].forEach(function (s) {
      var count = el('span', { className: 'aiw-count' });
      var grid = el('div', { className: 'aiw-grid' });
      var sec = el('section', { className: 'aiw-section', id: s[1], 'aria-labelledby': s[1] + '-h' }, [
        el('div', { className: 'aiw-section-head' }, [el('h2', { id: s[1] + '-h' }, [document.createTextNode(s[2] + ' '), count]), el('p', { text: s[3] })]),
        grid,
      ]);
      sectionsHost.appendChild(sec);
      sections[s[0]] = { sec: sec, grid: grid, count: count, cards: {} };
    });
    // 一次建立全部卡片（圖片延遲載入，不會同時下載或執行作品）
    works.forEach(function (w) { var c = card(w, { dataRoot: dataRoot, candidate: o.candidate }); sections[w.category].cards[w.slug] = c; sections[w.category].grid.appendChild(c); });
    var empty = el('div', { className: 'aiw-empty', hidden: '' }, [el('p', { text: '沒有符合條件的作品。' }), el('button', { type: 'button', text: '清除所有篩選' })]);
    sectionsHost.appendChild(empty);

    function filterValues() {
      var itTopics = IT_TOPICS.filter(function (t) { return works.some(function (w) { return w.category === IT && w.topic === t; }); });
      var subjects = SUBJECT_ORDER.filter(function (s) { return works.some(function (w) { return w.category === OTHER && w.subject === s; }); })
        .concat(works.filter(function (w) { return w.category === OTHER && SUBJECT_ORDER.indexOf(w.subject) < 0; }).map(function (w) { return w.subject; }).filter(function (v, i, a) { return a.indexOf(v) === i; }));
      return { it: itTopics, other: subjects };
    }
    var fv = filterValues();
    function countFor(cat, key) { return works.filter(function (w) { return w.category === cat && (cat === IT ? w.topic : w.subject) === key; }).length; }
    function renderChips() {
      chips.innerHTML = '';
      chips.appendChild(el('span', { className: 'aiw-chips-label', text: state.category === IT ? '主題' : (state.category === OTHER ? '科目' : '科目／主題') }));
      var groups = state.category === 'all' ? [[IT, fv.it], [OTHER, fv.other]] : [[state.category, state.category === IT ? fv.it : fv.other]];
      groups.forEach(function (g) {
        g[1].forEach(function (key) {
          var on = state.filter && state.filter.cat === g[0] && state.filter.key === key;
          var b = el('button', { type: 'button', className: 'aiw-chip', 'aria-pressed': on ? 'true' : 'false', 'data-cat': g[0], 'data-key': key }, [document.createTextNode(key), el('span', { text: String(countFor(g[0], key)) })]);
          chips.appendChild(b);
        });
      });
    }
    function matches(w) {
      if (state.category !== 'all' && w.category !== state.category) return false;
      if (state.filter && (w.category !== state.filter.cat || (w.category === IT ? w.topic : w.subject) !== state.filter.key)) return false;
      if (state.query) {
        var hay = norm([w.title, w.subject, w.topic, w.category, w.summary, w.aiAssistedRefinement ? 'AI協作修正' : '', w.featured ? '精選' : ''].join(' '));
        var terms = state.query.split(/\s+/).map(norm).filter(Boolean);
        for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
      }
      return true;
    }
    function apply() {
      var shown = 0;
      [IT, OTHER].forEach(function (cat) {
        var s = sections[cat]; var n = 0; var all = 0;
        works.forEach(function (w) { if (w.category !== cat) return; all++; var ok = matches(w); s.cards[w.slug].hidden = !ok; if (ok) n++; });
        s.sec.hidden = n === 0; s.count.textContent = (n === all ? n : n + ' / ' + all) + ' 件'; shown += n;
      });
      empty.hidden = shown !== 0;
      status.textContent = shown === total ? '共 ' + total + ' 件互動學習網頁作品' : '顯示 ' + shown + ' 件作品（共 ' + total + ' 件）';
      segment.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-cat') === state.category ? 'true' : 'false'); });
      search.classList.toggle('has-value', !!state.query);
    }
    function clearSearch() { clearTimeout(searchTimer); input.value = ''; state.query = ''; }
    function reset() { clearSearch(); state.category = 'all'; state.filter = null; renderChips(); apply(); }

    segment.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; state.category = b.getAttribute('data-cat'); state.query = input.value.trim(); if (state.filter && state.category !== 'all' && state.filter.cat !== state.category) state.filter = null; renderChips(); apply(); });
    chips.addEventListener('click', function (e) {
      var b = e.target.closest('.aiw-chip'); if (!b) return;
      var f = { cat: b.getAttribute('data-cat'), key: b.getAttribute('data-key') };
      state.filter = state.filter && state.filter.cat === f.cat && state.filter.key === f.key ? null : f;
      state.query = input.value.trim(); renderChips(); apply();
    });
    var searchTimer;
    input.addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { state.query = input.value.trim(); apply(); }, 120);
    });
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { clearSearch(); apply(); } });
    clear.addEventListener('click', function () { clearSearch(); apply(); input.focus(); });
    empty.querySelector('button').addEventListener('click', reset);
    document.addEventListener('keydown', function (e) { if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); } });
    function setProjector(on) { document.body.classList.toggle('aiw-projector', on); projector.setAttribute('aria-pressed', on ? 'true' : 'false'); try { localStorage.setItem(storeKey, on ? '1' : '0'); } catch (err) { /* file:// 或隱私模式可略過 */ } }
    projector.addEventListener('click', function () { setProjector(!document.body.classList.contains('aiw-projector')); });
    try { if (localStorage.getItem(storeKey) === '1') setProjector(true); } catch (err) { /* ignore */ }

    renderChips(); apply();
    return { reset: reset, state: function () { return state; } };
  }

  window.AIW009Gallery = { mountGallery: mountGallery, mountFeatured: mountFeatured, AI_LABEL: AI_LABEL, AI_NOTE: AI_NOTE };
})();
