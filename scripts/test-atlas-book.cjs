// Stamp book (集章冊) check: the book is its own view at ?view=book, it reads the
// same records as the map, its three orderings and the show-missing switch work,
// and a stamp opened in the book leads back to that place on the map.
//
// Run: NODE_PATH=/tmp/atlas-test-deps/node_modules node scripts/test-atlas-book.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const mapDir = path.join(__dirname, '..', 'personal/travel/map');
const html = fs.readFileSync(path.join(mapDir, 'index.html'), 'utf8');
const wait = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 3)); };
const FILES = ['vendor/supabase.js', 'config.js', 'account.js', 'palette.js', 'world.js', 'places.js', 'city-boards.js', 'okinawa-places.js', 'us-states.js', 'jp-admin.js', 'stamp-art.js', 'app.js', 'book.js'];

function memoryStorage() {
  const store = new Map();
  return {
    getItem:k => store.has(k) ? store.get(k) : null,
    setItem:(k, v) => store.set(k, String(v)),
    removeItem:k => store.delete(k),
    clear:() => store.clear(),
    key:i => [...store.keys()][i] ?? null,
    get length(){ return store.size; }
  };
}

async function open(url) {
  const dom = new JSDOM(html, { url, runScripts:'outside-only', pretendToBeVisual:true });
  const { window } = dom;
  const errors = [];
  window.addEventListener('error', e => errors.push(e.message));
  window.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){} });
  window.Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  if (!window.HTMLDialogElement.prototype.showModal) {
    const p = window.HTMLDialogElement.prototype;
    p.showModal = function(){ this.open = true; };
    p.close = function(){ this.open = false; this.dispatchEvent(new window.Event('close')); };
  }
  window.BroadcastChannel = class { postMessage(){} addEventListener(){} close(){} };
  Object.defineProperty(window, 'localStorage', { value:memoryStorage(), configurable:true });
  Object.defineProperty(window, 'sessionStorage', { value:memoryStorage(), configurable:true });
  for (const f of FILES) {
    if (f === 'config.js') window.eval('window.TravelAtlasConfig={supabaseUrl:"",supabaseAnonKey:"",demoMode:true};');
    else window.eval(fs.readFileSync(path.join(mapDir, f), 'utf8'));
  }
  await wait();
  return { window, errors };
}

(async () => {
  // Signed out, straight onto the book: map hidden, sign-in prompt, nothing stamped.
  {
    const { window, errors } = await open('http://localhost:8080/personal/travel/map/?view=book');
    const d = window.document, $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
    const click = n => n.dispatchEvent(new window.MouseEvent('click', { bubbles:true, cancelable:true }));
    assert.equal($('#book-view').hidden, false, '?view=book opens the book');
    assert.equal($('#map-view').hidden, true, 'the map is a separate view');
    assert.equal($('.atlas-collections').hidden, true, 'map collection bar stays with the map');
    assert.equal($('.view-tab[data-view="book"]').getAttribute('aria-current'), 'page');
    assert.equal($('#book-gate').hidden, false, 'signed-out visitors are asked to sign in');
    assert.equal($$('#book-pages .book-stamp').length, 0);
    assert.equal($('.book-shelf-item[data-filter="jp"] .book-shelf-count').textContent.split(' / ')[0], '0');
    // A visitor may still browse what can be collected, as pale outlines.
    click($('.book-shelf-item[data-filter="okinawa"]')); await wait();
    click($('#book-missing')); await wait();
    assert.equal($$('#book-pages .book-stamp.is-missing').length, 49, 'every Okinawa stamp waits as an outline');
    assert.deepEqual(errors, []);
  }

  // Demo traveller: stamps from the map land in the book, and the book leads back.
  {
    const { window, errors } = await open('http://localhost:8080/personal/travel/map/?demo=1');
    const d = window.document, $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
    const click = n => n.dispatchEvent(new window.MouseEvent('click', { bubbles:true, cancelable:true }));
    assert.equal($('#book-view').hidden, true, 'the map is the home view');
    click($('#sign-in')); await wait();
    click($('#account-demo')); await wait(); await wait();
    const placed = Number($('#passport-count').textContent);
    assert(placed > 0, 'demo traveller has stamps');
    assert.equal($('#view-tab-count').textContent, String(placed), 'the book tab counts the same stamps as the map');

    click($('.view-tab[data-view="book"]')); await wait();
    assert.equal(window.location.search, '?demo=1&view=book', 'the book has its own address and keeps the demo');
    assert.equal($('#map-view').hidden, true);
    assert.equal($('#book-gate').hidden, true);
    assert.equal($$('#book-pages .book-stamp').length, placed, 'one stamp per stamped place');
    assert.equal($$('#book-pages .book-stamp.is-missing').length, 0, 'uncollected places stay out by default');
    assert($('#book-totals').textContent.startsWith(`${placed} 枚印章`));
    assert($('#book-pages .book-chapter-head'), 'all collections are grouped by collection');

    // By date: one card per visit, grouped by year.
    click($('#book-sort button[data-sort="time"]')); await wait();
    assert($$('#book-pages .book-group-head').every(h => /^\d{4} 年/.test(h.textContent)), 'date order groups by year');
    assert.equal($('#book-missing').disabled, true, 'show-missing does not apply to dates');
    // By theme.
    click($('#book-sort button[data-sort="theme"]')); await wait();
    assert($$('#book-pages .book-stamp').length >= 1);

    // Stamp something new on the map; the book follows.
    click($('#book-sort button[data-sort="place"]')); await wait();
    click($('.view-tab[data-view="map"]')); await wait();
    assert.equal(window.location.search, '?demo=1');
    $('#place-search').value = '新加坡'; $('#place-search').dispatchEvent(new window.Event('input', { bubbles:true })); await wait();
    click($$('.place-item')[0]); await wait();
    $('#visit-date').value = '2025-09';
    click($('#stamp-button')); await wait();
    assert.equal($('#view-tab-count').textContent, String(placed + 1));
    click($('.view-tab[data-view="book"]')); await wait();
    const singapore = $$('#book-pages .book-stamp').find(card => card.textContent.includes('新加坡'));
    assert(singapore, 'the new stamp is in the book');
    assert(singapore.textContent.includes('2025.09'));
    assert(singapore.dataset.family, 'the stamp wears its map colour');

    // Open the stamp, then go back to its place on the map.
    click(singapore); await wait();
    assert.equal($('#book-detail').open, true);
    assert.equal($('#book-detail-name').textContent, '新加坡');
    assert($('#book-detail-visits').textContent.includes('2025.09'));
    click($('#book-detail-go')); await wait();
    assert.equal($('#book-detail').open, false);
    assert.equal($('#book-view').hidden, true);
    assert.equal($('#map-view').hidden, false);
    assert.equal($('#place-name').textContent, '新加坡', 'the map selects the stamp’s place');

    // Back returns to the book.
    window.history.back();
    await new Promise(r => setTimeout(r, 40));
    assert.equal($('#book-view').hidden, false, 'back returns to the book');
    assert.deepEqual(errors, []);
  }
  console.log('PASS stamp book: own view and address, same records as the map, three orderings, missing outlines, back to the map');
})().catch(error => { console.error(error); process.exit(1); });
