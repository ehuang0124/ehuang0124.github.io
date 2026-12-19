// Stamp book (集章冊): the second of the atlas's two views. The map is where a
// place is found and stamped; the book is where the stamps are kept and looked
// back on. Both read the same records through window.TravelAtlasApp (app.js),
// so a stamp pressed on the map is in the book at once, and a stamp opened in
// the book leads straight back to its place on the map.
(() => {
  'use strict';

  const App = window.TravelAtlasApp;
  if (!App) return;
  const $ = selector => document.querySelector(selector);
  const collator = new Intl.Collator('zh-Hant', { numeric:true });
  const MAP_TITLE = document.title;
  const BOOK_TITLE = '旅行集章冊 — Eva Huang Travel Atlas';

  const state = { view:'map', filter:'all', sort:'place', missing:false };
  let dirty = true;
  let detailKey = null;
  const plates = new Map();

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function plate(place) {
    if (!plates.has(place.key)) plates.set(place.key, App.plate(place)?.markup || '');
    return plates.get(place.key);
  }
  // A small, steady tilt per place, so the page reads as hand-pressed ink.
  function tilt(place) {
    let hash = 0;
    for (const char of place.key) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    return (hash % 15) - 7;
  }
  function placeByKey(key) {
    for (const cat of App.order) {
      const place = App.places(cat).find(item => item.key === key);
      if (place) return place;
    }
    return null;
  }
  function cats() { return state.filter === 'all' ? App.order : [state.filter]; }
  function dateLabel(month) { return /^\d{4}$/.test(month) ? `${month} · 月份不詳` : App.printedDate(month); }

  // ---------- views ----------
  function viewHref(view) {
    const params = new URLSearchParams(location.search);
    if (view === 'book') params.set('view', 'book');
    else params.delete('view');
    const rest = params.toString();
    return location.pathname + (rest ? `?${rest}` : '') + location.hash;
  }
  function syncTabs() {
    document.querySelectorAll('.view-tab').forEach(tab => {
      tab.href = viewHref(tab.dataset.view);
      if (tab.dataset.view === state.view) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
  }
  function showView(view, { push = false, focus = false } = {}) {
    const next = view === 'book' ? 'book' : 'map';
    const changed = next !== state.view;
    state.view = next;
    document.body.dataset.view = next;
    document.querySelectorAll('[data-view-panel]').forEach(panel => { panel.hidden = panel.dataset.viewPanel !== next; });
    document.title = next === 'book' ? BOOK_TITLE : MAP_TITLE;
    if (push && changed) history.pushState(history.state, '', viewHref(next));
    syncTabs();
    if (next === 'book' && (dirty || changed)) render();
    // The map measured itself while hidden; let it lay out again now it shows.
    else if (changed) dispatchEvent(new Event('resize'));
    if (changed) scrollTo({ top:0 });
    if (focus && next === 'book') $('#book-title').focus({ preventScroll:true });
  }
  $('#view-tabs').addEventListener('click', event => {
    const tab = event.target.closest('.view-tab');
    if (!tab || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    showView(tab.dataset.view, { push:true, focus:true });
  });
  addEventListener('popstate', () => {
    if ($('#book-detail').open) $('#book-detail').close();
    showView(new URLSearchParams(location.search).get('view'));
  });

  // ---------- shelf: one card per collection with its progress ----------
  function counts(list) {
    const stamped = list.filter(place => App.visits(place).length);
    return { stamped:stamped.length, total:list.length, visits:stamped.reduce((sum, place) => sum + App.visits(place).length, 0) };
  }
  function renderShelf() {
    const all = App.order.flatMap(cat => App.places(cat));
    const total = counts(all);
    const shelf = $('#book-shelf');
    const entries = [['all', '全部印章', total], ...App.order.map(cat => [cat, App.title(cat), counts(App.places(cat))])];
    shelf.replaceChildren(...entries.map(([id, name, count]) => {
      const button = make('button', 'book-shelf-item');
      button.type = 'button';
      button.dataset.filter = id;
      if (id !== 'all') button.dataset.chapter = id;
      button.setAttribute('aria-pressed', String(state.filter === id));
      const percent = count.total ? Math.round(count.stamped / count.total * 1000) / 10 : 0;
      button.style.setProperty('--progress', `${percent}%`);
      button.append(make('span', 'book-shelf-name', name), make('span', 'book-shelf-count', `${count.stamped} / ${count.total}`), make('span', 'book-shelf-bar'));
      button.setAttribute('aria-label', `${name}，已收藏 ${count.stamped} 個，共 ${count.total} 個`);
      return button;
    }));
    $('#book-totals').textContent = `${total.stamped} 枚印章 · ${total.visits} 次造訪`;
    const badge = $('#view-tab-count');
    badge.hidden = !total.stamped;
    badge.textContent = String(total.stamped);
  }

  // ---------- pages ----------
  function stampCard(place, month, visitCount) {
    const collected = Boolean(month);
    const button = make('button', `book-stamp${collected ? '' : ' is-missing'}`);
    button.type = 'button';
    button.dataset.key = place.key;
    App.paint(button, place);
    const seal = make('span', 'book-seal');
    seal.style.setProperty('--tilt', `${collected ? tilt(place) : 0}deg`);
    seal.innerHTML = `<svg class="stamp-art" viewBox="0 0 100 58" aria-hidden="true">${plate(place)}</svg>`;
    seal.append(make('strong', 'book-seal-name', place.zh));
    button.append(seal);
    const foot = make('span', 'book-stamp-foot');
    if (collected) {
      const time = make('time', '', dateLabel(month));
      time.dateTime = month;
      foot.append(time);
      if (visitCount > 1) foot.append(make('span', 'book-stamp-times', `×${visitCount}`));
    } else foot.append(make('span', 'book-stamp-none', '尚未收藏'));
    button.append(foot);
    const extra = visitCount > 1 ? `，共 ${visitCount} 次造訪` : '';
    button.setAttribute('aria-label', collected ? `${place.zh}，已收藏，${dateLabel(month)}${extra}` : `${place.zh}，尚未收藏`);
    return button;
  }
  function group(title, count, cards) {
    const section = make('section', 'book-group');
    const head = make('h3', 'book-group-head');
    head.append(make('span', '', title));
    if (count) head.append(make('span', 'book-group-count', count));
    const grid = make('div', 'book-grid');
    grid.append(...cards);
    section.append(head, grid);
    return section;
  }
  function chapter(title, count, groups) {
    const section = make('section', 'book-chapter');
    const head = make('h2', 'book-chapter-head');
    head.append(make('span', '', title), make('span', 'book-group-count', count));
    section.append(head, ...groups);
    return section;
  }
  function placeCards(places) {
    return places
      .map(place => ({ place, visits:App.visits(place) }))
      .filter(item => state.missing || item.visits.length)
      .sort((a, b) => collator.compare(a.place.zh, b.place.zh) || collator.compare(a.place.en || '', b.place.en || ''))
      .map(({ place, visits }) => stampCard(place, visits.at(-1), visits.length));
  }
  // By place: collection → area, each area with its own "stamped / total".
  // Visiting one city never marks its whole area complete.
  function byPlace() {
    const chapters = [];
    for (const cat of cats()) {
      const places = App.places(cat);
      const areas = new Map(App.regionOrder(cat).map(name => [name, []]));
      places.forEach(place => {
        const name = App.regionName(place);
        if (!areas.has(name)) areas.set(name, []);
        areas.get(name).push(place);
      });
      const groups = [...areas].filter(([, list]) => list.length).map(([name, list]) => {
        const cards = placeCards(list);
        if (!cards.length) return null;
        const count = counts(list);
        return group(name, `${count.stamped} / ${count.total}`, cards);
      }).filter(Boolean);
      if (!groups.length) continue;
      const count = counts(places);
      chapters.push(state.filter === 'all' ? chapter(App.title(cat), `${count.stamped} / ${count.total}`, groups) : groups);
    }
    return chapters.flat();
  }
  // By date: every visit is one stamp, newest year first.
  function byTime() {
    const visits = cats().flatMap(cat => App.places(cat).flatMap(place => App.visits(place).map(month => ({ place, month }))));
    const years = new Map();
    visits.sort((a, b) => b.month.localeCompare(a.month) || collator.compare(a.place.zh, b.place.zh))
      .forEach(item => {
        const year = item.month.slice(0, 4);
        if (!years.has(year)) years.set(year, []);
        years.get(year).push(item);
      });
    // A year-only visit ("month not remembered") sorts after that year's months.
    return [...years].map(([year, list]) => {
      list.sort((a, b) => (a.month.length - b.month.length) || b.month.localeCompare(a.month));
      return group(`${year} 年`, `${list.length} 次造訪`, list.map(({ place, month }) => stampCard(place, month, 1)));
    });
  }
  // By theme: the plate's own subject — landscape, flowers, culture, buildings.
  function byTheme() {
    const themes = new Map(App.kinds().map(kind => [kind, []]));
    cats().forEach(cat => App.places(cat).forEach(place => {
      const kind = App.motifKind(place);
      if (!themes.has(kind)) themes.set(kind, []);
      themes.get(kind).push(place);
    }));
    return [...themes].map(([kind, list]) => {
      const cards = placeCards(list);
      if (!cards.length) return null;
      const count = counts(list);
      return group(kind, `${count.stamped} / ${count.total}`, cards);
    }).filter(Boolean);
  }

  function render() {
    if (state.view !== 'book') { dirty = true; renderShelf(); return; }
    dirty = false;
    const signedIn = App.signedIn();
    $('#book-gate').hidden = signedIn;
    renderShelf();
    document.querySelectorAll('#book-sort button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.sort === state.sort)));
    const missing = $('#book-missing');
    const missingUsable = state.sort !== 'time';
    missing.disabled = !missingUsable;
    missing.setAttribute('aria-pressed', String(missingUsable && state.missing));
    const pages = state.sort === 'time' ? byTime() : state.sort === 'theme' ? byTheme() : byPlace();
    $('#book-pages').replaceChildren(...pages);
    const empty = $('#book-empty');
    empty.hidden = Boolean(pages.length);
    if (!pages.length) {
      empty.replaceChildren(make('span', '', signedIn ? '這裡還沒有印章。到旅行地圖選一個地方，蓋下第一枚章。' : '還沒有可以顯示的印章。'));
      if (signedIn) {
        const go = make('a', 'book-empty-go', '前往旅行地圖 ↗');
        go.href = viewHref('map');
        go.addEventListener('click', event => { event.preventDefault(); showView('map', { push:true }); });
        empty.append(go);
      } else if (missingUsable) {
        const show = make('button', 'book-empty-go', '看看有哪些印章可以收集');
        show.type = 'button';
        show.addEventListener('click', () => { state.missing = true; render(); });
        empty.append(show);
      }
    }
    if (detailKey && $('#book-detail').open) renderDetail();
  }

  $('#book-shelf').addEventListener('click', event => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    render();
  });
  $('#book-sort').addEventListener('click', event => {
    const button = event.target.closest('button[data-sort]');
    if (!button) return;
    state.sort = button.dataset.sort;
    render();
  });
  $('#book-missing').addEventListener('click', () => { state.missing = !state.missing; render(); });
  $('#book-signin').addEventListener('click', () => App.signIn());

  // ---------- one stamp, and the way back to the map ----------
  const detail = $('#book-detail');
  function renderDetail() {
    const place = placeByKey(detailKey);
    if (!place) { detail.close(); return; }
    const visits = App.visits(place);
    const collected = visits.length > 0;
    $('#book-detail-collection').textContent = App.title(place.category);
    const seal = $('#book-detail-seal');
    seal.replaceChildren();
    seal.className = `book-detail-seal book-seal${collected ? '' : ' is-missing'}`;
    delete seal.dataset.family;
    App.paint(seal, place);
    seal.style.setProperty('--tilt', `${collected ? tilt(place) : 0}deg`);
    seal.innerHTML = `<svg class="stamp-art" viewBox="0 0 100 58" aria-hidden="true">${plate(place)}</svg>`;
    seal.append(make('strong', 'book-seal-name', place.zh));
    const name = $('#book-detail-name');
    name.replaceChildren();
    const flag = App.flag(place);
    if (flag) name.append(flag);
    name.append(document.createTextNode(place.zh));
    $('#book-detail-area').textContent = App.areaLabel(place);
    const list = $('#book-detail-visits');
    list.replaceChildren(...(collected
      ? [...visits].reverse().map(month => {
          const item = make('li');
          const time = make('time', '', dateLabel(month));
          time.dateTime = month;
          item.append(time);
          const people = App.companions(place, month);
          if (people.length) item.append(make('span', '', `與 ${people.join('、')}`));
          return item;
        })
      : [make('li', 'is-empty', '尚未收藏')]));
    $('#book-detail-go').firstChild.textContent = collected ? '在地圖上查看 ' : '到地圖蓋下這一章 ';
  }
  function openDetail(key) {
    detailKey = key;
    renderDetail();
    if (!detail.open) detail.showModal();
  }
  $('#book-pages').addEventListener('click', event => {
    const card = event.target.closest('.book-stamp');
    if (card) openDetail(card.dataset.key);
  });
  $('#book-detail-close').addEventListener('click', () => detail.close());
  detail.addEventListener('click', event => { if (event.target === detail) detail.close(); });
  detail.addEventListener('close', () => {
    const card = detailKey && [...document.querySelectorAll('#book-pages .book-stamp')].find(node => node.dataset.key === detailKey);
    if (card && state.view === 'book') card.focus({ preventScroll:true });
  });
  $('#book-detail-go').addEventListener('click', () => {
    const key = detailKey;
    detailKey = null;
    detail.close();
    showView('map', { push:true });
    App.openPlace(key);
  });

  // Hidden, the book only keeps its tab badge current and redraws when opened.
  document.addEventListener('atlas:stamps', render);

  showView(new URLSearchParams(location.search).get('view'));
  renderShelf();
})();
