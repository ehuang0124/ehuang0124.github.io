(() => {
  'use strict';

  const world = window.TravelAtlasWorld;
  const source = window.TravelAtlasPlaces;
  const stateSource = window.TravelAtlasStates;
  const japanAdmin = window.TravelAtlasJapan;
  const okinawa = window.TravelAtlasOkinawa;
  const palette = window.TravelAtlasPalette;
  if (!world || !source || !stateSource || !japanAdmin || !okinawa || !palette) return;

  const $ = selector => document.querySelector(selector);
  const svgNS = 'http://www.w3.org/2000/svg';
  const STORAGE_KEY = 'eva.travel.stamp-atlas.v1';
  // Accounts are optional. Without a configured project (or in the local demo)
  // `atlasAccount.mode` stays 'local' and every code path below behaves exactly
  // like the original browser-only atlas.
  const account = window.TravelAtlasAccount || null;
  const atlasAccount = {
    mode:'local', signedIn:false, user:null, connection:'local', pending:0, failing:0,
    realtime:false, rows:[], cities:[], profiles:new Map(), ready:false, demo:false
  };
  const ADOPTED_KEY = userId => `eva.travel.atlas.adopted.${userId}`;
  let friendSelection = null;
  let companionDraft = new Map();
  // Stamp first, details after: the record this panel just stamped, whose month
  // and companions can still be set. Cleared when another place is chosen.
  let justStamped = null;
  const CATEGORY_ORDER = ['countries', 'cities', 'na', 'jp', 'okinawa'];
  const REGION_NAMES = { AS:'亞洲', EU:'歐洲', AF:'非洲', NA:'北美洲', SA:'南美洲', OC:'大洋洲', AN:'南極周邊' };
  const CONTINENTS = [{ id:'all', label:'全部' }, ...Object.entries(REGION_NAMES).map(([id, label]) => ({ id, label }))];
  // Themed ranking boards (city-boards.js) are how the city collection is
  // browsed: chips and phone cards, ahead of the continents. A city on no board
  // is reached by search.
  const CITY_BOARDS = window.TravelAtlasCityBoards || [];
  const CITY_BOARD_AREAS = CITY_BOARDS.map(board => ({ id:`board-${board.id}`, label:board.label, group:'board', board }));
  const CATEGORIES = {
    countries: { title:'世界國家', map:'01 / THE WHOLE WORLD', regions:CONTINENTS, initial:'392' },
    cities: { title:'世界主要城市', map:'02 / CITIES OF THE WORLD', regions:[CONTINENTS[0], ...CITY_BOARD_AREAS, ...CONTINENTS.slice(1)], boards:true, initial:'tokyo-jp' },
    na: { title:'北美區', map:'03 / NORTH AMERICA', regions:[
      {id:'all',label:'全部北美'}, {id:'us',label:'美國'}, {id:'ca',label:'加拿大'},
      {id:'na-us-pnw',label:'太平洋西北'}, {id:'na-us-california',label:'加州'}, {id:'na-us-southwest',label:'西南沙漠'}, {id:'na-us-rockies',label:'洛磯山脈'}, {id:'na-us-plains',label:'大平原'}, {id:'na-us-midwest',label:'中西部・五大湖'}, {id:'na-us-south',label:'德州與南方'}, {id:'na-us-southeast',label:'東南沿岸'}, {id:'na-us-midatlantic',label:'中大西洋'}, {id:'na-us-newengland',label:'新英格蘭'}, {id:'na-us-alaska',label:'阿拉斯加'}, {id:'na-us-hawaii',label:'夏威夷'}, {id:'na-us-territories',label:'美國屬地'}
    ], initial:'yell' },
    jp: { title:'日本都道府縣與國家公園', map:'04 / JAPAN', regions:[{id:'all',label:'全部'},{id:'hokkaido',label:'北海道'},{id:'tohoku',label:'東北'},{id:'kanto',label:'關東・甲信越'},{id:'chubu',label:'中部山岳'},{id:'west',label:'近畿・中國・四國'},{id:'kyushu',label:'九州'},{id:'islands',label:'南方離島'}], initial:'fuji' },
    okinawa: { title:'沖繩專區', map:'05 / OKINAWA ISLANDS', regions:[{id:'all',label:'全部沖繩'}, ...Object.entries(okinawa.regions).map(([id, area]) => ({id, label:area.zh}))], initial:'churaumi' }
  };
  const WORLD_AREA = { AS:[24,-15,179,78], EU:[-25,29,50,75], AF:[-25,-37,54,38], NA:[-170,0,-50,83], SA:[-85,-56,-30,14], OC:[94,-52,180,16], AN:[68,-58,82,-49] };
  const collator = new Intl.Collator('zh-Hant', { numeric:true });
  const countryByIso = new Map();
  world.countries.forEach(country => {
    if (country.iso && country.id !== 'ashmore-cartier' && !countryByIso.has(country.iso)) countryByIso.set(country.iso, country);
  });

  // Natural Earth 1 raw projection, scaled/translated exactly as the prebuilt world shapes.
  // The projection formula is from d3-geo (ISC). See README.md for its license and source.
  function project(lon, lat) {
    const lambda = Number(lon) * Math.PI / 180;
    const phi = Number(lat) * Math.PI / 180;
    const phi2 = phi * phi;
    const phi4 = phi2 * phi2;
    const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
    const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
    return [world.translate[0] + world.scale * x, world.translate[1] - world.scale * y];
  }
  const today = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();
  const todayDate = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  // A visit is "YYYY-MM", or just "YYYY" when the traveller doesn't remember the month.
  function validDate(month) {
    if (typeof month !== 'string') return false;
    if (/^\d{4}$/.test(month)) return month >= '0001' && month <= today.slice(0, 4);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < '0001-01' || month > today) return false;
    return true;
  }
  function normalizedMonth(value) {
    if (typeof value !== 'string') return null;
    if (/^\d{4}$/.test(value)) return validDate(value) ? value : null;
    const match = value.match(/^(\d{4}-(?:0[1-9]|1[0-2]))(?:-(\d{2}))?$/);
    if (!match || !validDate(match[1])) return null;
    if (match[2]) {
      const day = `${match[1]}-${match[2]}`;
      const parsed = new Date(`${day}T12:00:00Z`);
      if (day > todayDate || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) return null;
    }
    return match[1];
  }
  function printedDate(month) { return month ? month.replace('-', '.') : '────.──'; }
  // Country flags. A place inherits the flag of the country it belongs to, so
  // cities, parks and U.S. states show the same flag as their country.
  const ISO_OVERRIDES = { xk:'XK', 'indian-ocean-ter':'IO', 'ashmore-cartier':'AU' };
  function placeIso(place) {
    if (!place) return '';
    if (place.iso) return String(place.iso).toUpperCase();
    if (place.nation) return String(place.nation).toUpperCase();
    if (place.isState) return 'US';
    if (ISO_OVERRIDES[place.id]) return ISO_OVERRIDES[place.id];
    if (place.category === 'jp') return 'JP';
    return '';
  }
  function flagImage(place, className = 'flag') {
    const iso = placeIso(place);
    if (!/^[A-Z]{2}$/.test(iso)) return null;
    const image = document.createElement('img');
    image.className = className;
    image.src = `./flags/${iso.toLowerCase()}.svg`;
    image.alt = '';
    image.width = 20;
    image.height = 14;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.setAttribute('aria-hidden', 'true');
    image.addEventListener('error', () => image.remove());
    return image;
  }
  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }
  // Place ids are slugs or numbers; quoting them is enough for an attribute selector.
  function cssId(id) { return String(id).replace(/["\\]/g, '\\$&'); }
  function makeSvg(tag, attributes) {
    const element = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
  }
  // Every map shape and index row carries its continent hue and its tone, so
  // CSS only has to say what a tone looks like.
  function paint(element, place) {
    const colour = colourOf(place);
    if (!element || !colour) return element;
    element.dataset.family = colour.family;
    element.dataset.tone = String(colour.tone);
    return element;
  }
  function slug(text) { return text.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  // Prefecture → travel chip. 甲信越 (Niigata, Yamanashi, Nagano) shares the
  // 關東 chip and Mie sits with 近畿, as the parks there already do.
  const JP_PREF_CHIP = { hokkaido:'hokkaido', tohoku:'tohoku', kanto:'kanto', chubu:'chubu', kinki:'west', chugoku:'west', shikoku:'west', kyushu:'kyushu', okinawa:'islands' };
  const JP_KOSHINETSU = new Set(['15', '19', '20']);
  function jpPrefArea(pref) { return JP_KOSHINETSU.has(pref.code) ? 'kanto' : JP_PREF_CHIP[pref.region] || 'west'; }
  function jpAdminName(id) { return japanAdmin.regions.find(item => item.id === id)?.zh || ''; }
  const catalogue = {
    countries: world.countries.map(c => ({ ...c, category:'countries', key:`countries:${c.id}`, lat:null, lon:null })),
    cities: source.cities.map(city => {
      const country = countryByIso.get(city.iso);
      const [x, y] = project(city.lon, city.lat);
      const id = `${slug(city.en)}-${city.iso.toLowerCase()}`;
      return { ...city, id, category:'cities', key:`cities:${id}`, region:country.region, country:country.zh, x, y };
    }),
    na: [
      ...source.us.map(([id,en,zh,region,where,lat,lon]) => ({ id,en,zh,region:`na-us-${region}`,where,lat,lon,nation:'US',category:'na',key:`us:${id}`,...point(lat,lon) })),
      ...stateSource.map(state => ({ ...state, region:`na-us-${state.region}`, nation:'US', category:'na', key:`us:${state.id}`, where:state.abbr, isState:true })),
      ...source.ca.map(([id,en,zh,,where,lat,lon]) => ({ id,en,zh,region:'na-ca',where,lat,lon,nation:'CA',category:'na',key:`ca:${id}`,...point(lat,lon) }))
    ],
    jp: [
      ...source.jp.map(([id,en,zh,region,where,lat,lon]) => ({ id,en,zh,region,where,lat,lon,category:'jp',key:`jp:${id}`,...point(lat,lon) })),
      // The 47 prefectures are stamp destinations too, drawn as shapes like the
      // U.S. states. They sit in the same travel chips as the parks around them.
      ...japanAdmin.prefectures.map(pref => ({
        id:pref.id, en:pref.en, zh:pref.zh, prefCode:pref.code, adminRegion:pref.region,
        region:jpPrefArea(pref), where:jpAdminName(pref.region), x:pref.x, y:pref.y, bbox:pref.bbox, d:pref.d,
        nation:'JP', category:'jp', key:`jppref:${pref.code}`, isPref:true
      }))
    ],
    okinawa: okinawa.places.map(p => ({ ...p, en:p.ja, where:p.city, lon:p.lng, nation:'JP', category:'okinawa', key:`okinawa:${p.id}`, ...point(p.lat,p.lng) }))
  };
  // Stable, collision-free catalogue serials make every saved destination—including
  // every park and custom city—receive a visibly distinct engraved cartouche.
  const serialOrder = CATEGORY_ORDER.flatMap(cat => catalogue[cat]);
  const placeSerial = new Map([...serialOrder.filter(place => !place.isPref), ...serialOrder.filter(place => place.isPref)].map((place, index) => [place.key, index + 1]));
  const countryById = new Map(catalogue.countries.map(place => [place.id,place]));
  const usStateNames = new Map(stateSource.map(state => [state.abbr,state.zh]));
  usStateNames.set('AS','美屬薩摩亞');
  usStateNames.set('VI','美屬維京群島');
  const canadaAdminNames = {
    AB:'亞伯達省', BC:'卑詩省', MB:'曼尼托巴省', NB:'新不倫瑞克省', NL:'紐芬蘭與拉布拉多省',
    NS:'新斯科細亞省', NT:'西北地方', NU:'努納武特地區', ON:'安大略省', PE:'愛德華王子島省',
    QC:'魁北克省', SK:'薩斯喀徹溫省', YT:'育空地區'
  };
  function point(lat, lon) { const [x,y] = project(lon,lat); return {x,y}; }
  function normalizedCustom(raw) {
    if (!raw || typeof raw !== 'object' || !/^custom-[a-zA-Z0-9-]{1,90}$/.test(raw.id) || typeof raw.en !== 'string' || !raw.en.trim() || raw.en.length > 80 || !countryByIso.has(raw.iso)) return null;
    const hasCoords = raw.lat !== null && raw.lon !== null && raw.lat !== undefined && raw.lon !== undefined;
    const lat = hasCoords ? Number(raw.lat) : null;
    const lon = hasCoords ? Number(raw.lon) : null;
    if (hasCoords && (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)) return null;
    return { id:raw.id, en:raw.en.trim(), iso:raw.iso, lat, lon };
  }
  function cityFromCustom(raw) {
    const country = countryByIso.get(raw.iso);
    const [x,y] = raw.lat === null ? [country.x,country.y] : project(raw.lon,raw.lat);
    return { ...raw, zh:raw.en, category:'cities', key:`cities:${raw.id}`, region:country.region, country:country.zh, custom:true, approximate:raw.lat === null, x, y };
  }
  function cleanState(raw) {
    const customCities = [];
    const customIds = new Set();
    if (Array.isArray(raw?.customCities)) for (const row of raw.customCities.slice(0, 500)) {
      const city = normalizedCustom(row);
      if (city && !customIds.has(city.id)) { customCities.push(city); customIds.add(city.id); }
    }
    const knownKeys = new Set(CATEGORY_ORDER.flatMap(cat => catalogue[cat].map(place => place.key)));
    customCities.forEach(city => knownKeys.add(`cities:${city.id}`));
    const visits = Object.create(null);
    if (raw?.visits && typeof raw.visits === 'object' && !Array.isArray(raw.visits)) {
      for (const [key, dates] of Object.entries(raw.visits)) {
        if (knownKeys.has(key) && Array.isArray(dates)) {
          const unique = [...new Set(dates.map(normalizedMonth).filter(Boolean))].sort();
          if (unique.length) visits[key] = unique.slice(0, 200);
        }
      }
    }
    return { version:1, visits, customCities };
  }
  function loadState() {
    try { return cleanState(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
    catch { return cleanState(null); }
  }
  const BASE_CATALOGUE = Object.freeze({
    countries:catalogue.countries,
    cities:catalogue.cities.slice(),
    na:catalogue.na,
    jp:catalogue.jp
  });
  // Board id → place id → { rank, note }. Only built-in cities can be on a
  // board; an entry naming a city the catalogue lacks is dropped with a warning.
  const boardRanks = new Map(CITY_BOARD_AREAS.map(({ id, board }) => {
    const byId = new Map(BASE_CATALOGUE.cities.map(place => [place.id, place]));
    let entries = board.entries || [];
    if (board.compute === 'north' || board.compute === 'south') {
      const sign = board.compute === 'north' ? -1 : 1;
      entries = [...byId.values()].sort((a, b) => sign * (a.lat - b.lat)).slice(0, board.size || 10)
        .map((place, index) => [index + 1, place.id, `${Math.abs(place.lat).toFixed(1)}°${place.lat >= 0 ? 'N' : 'S'}`]);
    }
    const ranks = new Map();
    for (const [rank, placeId, note] of entries) {
      if (byId.has(placeId)) ranks.set(placeId, { rank, note:note || '' });
      else console.warn(`city board ${board.id}: no catalogue city ${placeId}`);
    }
    return [id, ranks];
  }));
  function boardEntry(place, target = region) { return boardRanks.get(target)?.get(place?.id) || null; }
  // Map colour: one hue per continent, four tones inside each hue, so touching
  // countries and neighbouring city pins never repeat a colour. The base atlas
  // is solved from a fixed order, so a place keeps its colour every visit.
  const colours = new Map();
  function colourOf(place) { return place && colours.get(place.key) || null; }
  // The atlas layers use travel regions (`na-us-pnw`, `jp` …), so each place
  // is reduced to its continent before it is coloured.
  function continentOf(place) {
    if (place.category === 'na') return 'NA';
    if (place.category === 'jp' || place.category === 'okinawa') return 'AS';
    return place.region;
  }
  function colourSolve() {
    colours.clear();
    const point = place => ({ key:place.key, region:continentOf(place), x:place.x, y:place.y });
    const solved = palette.atlas({
      countries:world.countries,
      states:stateSource,
      cities:catalogue.cities.filter(place => !place.custom).map(point),
      markers:[...catalogue.na, ...catalogue.jp, ...catalogue.okinawa].filter(place => !place.custom && !place.isPref).map(point)
    });
    for (const [key, colour] of solved) colours.set(key, colour);
    // Prefectures keep the four-tone order jp-admin.js solved from their borders.
    const asia = palette.hue('AS');
    for (const place of catalogue.jp) if (place.isPref) colours.set(place.key, { family:asia, hue:asia, tone:japanAdmin.prefectures.find(pref => pref.id === place.id).tone });
  }
  // A custom city takes the tone that is missing from the pins beside it.
  function colourCustom(city) {
    const near = catalogue.cities.filter(place => place !== city && place.region === city.region && !place.custom && Math.hypot(place.x - city.x, place.y - city.y) < 26);
    const used = new Set(near.map(place => colourOf(place)?.tone).filter(tone => tone !== undefined));
    let tone = 0;
    while (used.has(tone) && tone < palette.TONES - 1) tone++;
    const continent = continentOf(city);
    colours.set(city.key, { family:palette.hue(continent), hue:palette.hue(continent), tone });
  }
  function colourCustomCities() {
    catalogue.cities.filter(place => place.custom).forEach(colourCustom);
  }
  colourSolve();
  let data = loadState();
  data.customCities.forEach(city => catalogue.cities.push(cityFromCustom(city)));
  colourCustomCities();
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return true; }
    catch { $('#backup-feedback').textContent = '無法儲存；請匯出備份。'; return false; }
  }
  // Persist normalized month-only records on load so day-precision backups migrate once.
  saveState();
  function cloudMode() { return atlasAccount.mode !== 'local'; }
  function signedIn() { return atlasAccount.signedIn && Boolean(atlasAccount.user); }
  // Stamps require a signed-in traveller in every mode: no account, no ink.
  function editable() { return signedIn(); }
  function ownVisits(place) {
    if (!cloudMode()) return data.visits[place.key] || [];
    if (!signedIn()) return [];
    return [...new Set(atlasAccount.rows.filter(row => row.userId === atlasAccount.user.id && row.placeKey === place.key).map(row => row.month))].sort();
  }
  // One data scope drives the map, the counters, the filter and the history:
  // a signed-in traveller sees their own footprint, and a signed-out visitor
  // sees no stamps at all. Nothing on the page may read a different set of records.
  function visitsOf(place) { return signedIn() ? ownVisits(place) : []; }
  function scopeRows(place) {
    if (!cloudMode() || !signedIn()) return [];
    return atlasAccount.rows.filter(row => row.placeKey === place.key && row.userId === atlasAccount.user.id);
  }
  // Every stamp of one place inside the active scope, grouped by its month.
  // Companions are read from the record's own owner, so another traveller who
  // stamped the same place in the same month can never become my companion.
  function stampDetails(place) {
    if (!cloudMode()) return (data.visits[place.key] || []).map(month => ({ month, mine:true, companions:[] }));
    const byMonth = new Map();
    for (const row of scopeRows(place)) {
      const entry = byMonth.get(row.month) || { month:row.month, mine:false, companions:new Set() };
      if (row.userId === atlasAccount.user?.id) {
        entry.mine = true;
        (row.companions || []).forEach(id => entry.companions.add(id));
      }
      byMonth.set(row.month, entry);
    }
    return [...byMonth.values()].sort((a,b) => a.month.localeCompare(b.month))
      .map(entry => ({ month:entry.month, mine:entry.mine, companions:[...entry.companions] }));
  }
  function myStampId(place, month) {
    return atlasAccount.rows.find(row => row.userId === atlasAccount.user?.id && row.placeKey === place.key && row.month === month)?.id || null;
  }
  function companionsFor(place, month) {
    if (!cloudMode()) return [];
    return [...new Set(atlasAccount.rows.filter(row => row.userId === atlasAccount.user?.id && row.placeKey === place.key && row.month === month).flatMap(row => row.companions || []))];
  }
  function isStamped(place) { return visitsOf(place).length > 0; }
  // What the page may claim about one record, straight from the transport:
  // null (nothing to say), 'pending' (waiting), 'failed' (needs a retry) or
  // 'synced' (the server confirmed it).
  function recordSyncState(place, month) {
    if (atlasAccount.mode !== 'cloud' || !signedIn()) return null;
    const states = account?.syncStates?.();
    if (!states) return null;
    return states.get(`${place.key}|${month}`) || 'synced';
  }
  // Exports and imports only ever carry the signed-in traveller's own records.
  function ownVisitMap() {
    const map = {};
    if (!cloudMode()) return data.visits;
    if (!signedIn()) return map;
    for (const row of atlasAccount.rows) {
      if (row.userId !== atlasAccount.user.id) continue;
      (map[row.placeKey] ||= new Set()).add(row.month);
    }
    for (const key of Object.keys(map)) map[key] = [...map[key]].sort();
    return map;
  }
  function sortedPlaces(cat) {
    return [...catalogue[cat]].sort((a,b) => Number(Boolean(b.isPref)) - Number(Boolean(a.isPref))
      || (a.isPref && b.isPref ? a.prefCode.localeCompare(b.prefCode) : 0)
      || collator.compare(a.zh,b.zh) || collator.compare(a.en,b.en));
  }

  const svg = $('#map-svg');
  const surface = $('#map-surface');
  const countryLayer = $('#country-layer');
  const stateLayer = $('#state-layer');
  const jpPrefLayer = $('#jp-prefecture-layer');
  const jpRegionLayer = $('#jp-region-layer');
  const markerLayer = $('#marker-layer');
  const tooltip = $('#map-tooltip');
  const dateInput = $('#visit-date');
  const list = $('#place-list');
  dateInput.value = today;
  $('#graticule').setAttribute('d', world.graticule);
  let category = 'countries';
  let region = 'all';
  // List filter: '' (everything), 'stamped' (已蓋章) or 'next' (下一站).
  let listFilter = '';
  function nextStops() { return account && signedIn() ? account.nextStops() : []; }
  function isNext(place) { return Boolean(place) && nextStops().includes(place.key); }
  function passesFilter(place) {
    if (listFilter === 'stamped') return isStamped(place);
    if (listFilter === 'next') return isNext(place);
    return true;
  }
  function placeByKey(key) {
    for (const cat of CATEGORY_ORDER) { const found = catalogue[cat].find(place => place.key === key); if (found) return found; }
    return null;
  }
  let query = '';
  const selectedByCategory = Object.fromEntries(CATEGORY_ORDER.map(cat => [cat, CATEGORIES[cat].initial]));
  let view = {x:0,y:0,w:1000,h:520};
  let ratioOverride = 0; // region cards frame their thumbnails at their own aspect ratio
  let pinned = null; // the place whose name stays over the phone map
  let currentMessage = null;

  function selectedPlace() { return catalogue[category].find(place => place.id === selectedByCategory[category]) || catalogue[category][0]; }
  function showMessage(message, type = '') {
    currentMessage = { message, type, key:selectedPlace().key };
    const feedback = $('#stamp-feedback');
    feedback.textContent = message;
    feedback.className = `stamp-feedback ${type}`;
  }
  // Signed-in travellers count their own places; visitors count nothing.
  function stampCount(cat) {
    return catalogue[cat].filter(isStamped).length;
  }
  function updateCounters() {
    const counted = new Set();
    CATEGORY_ORDER.forEach(cat => {
      // The collection total counts each place once; tab counts describe layers.
      catalogue[cat].forEach(place => { if (isStamped(place)) counted.add(place.key); });
      const text = `${stampCount(cat)} / ${catalogue[cat].length}`;
      const tab = $(`#tab-count-${cat}`);
      if (tab) tab.textContent = text;
      const pill = $(`#pill-count-${cat}`);
      if (pill) pill.textContent = text;
      const card = $(`#pill-${cat}`);
      if (card) card.style.setProperty('--progress', `${catalogue[cat].length ? Math.round(stampCount(cat) / catalogue[cat].length * 1000) / 10 : 0}%`);
    });
    $('#passport-count').textContent = counted.size;
    const label = $('#collection-label');
    if (label) label.textContent = '已蓋章';
    $('#board-visited').textContent = stampCount(category);
    $('#board-total').textContent = catalogue[category].length;
    renderRegionIndex();
    updateMapPopHead();
    // The stamp book (book.js) redraws from the same records whenever they move.
    document.dispatchEvent(new CustomEvent('atlas:stamps'));
  }
  function updateCategoryUI() {
    const spec = CATEGORIES[category];
    document.querySelectorAll('.collection-choice').forEach(choice => {
      if (choice.dataset.category === category) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
    });
    document.querySelectorAll('.collection-pill').forEach(pill => {
      const active = pill.dataset.category === category;
      pill.setAttribute('aria-selected', String(active));
      pill.classList.toggle('is-active', active);
      if (active) pill.setAttribute('aria-current', 'true');
      else pill.removeAttribute('aria-current');
    });
    document.body.dataset.atlasTheme = category;
    $('#page-title').textContent = spec.title;
    const introEyebrow = document.querySelector('.intro .eyebrow');
    if (introEyebrow) introEyebrow.textContent = spec.map + ' ・ STAMP ATLAS';
    $('#board-title').textContent = spec.title;
    $('#map-caption').textContent = spec.map;
    $('#add-city').hidden = category !== 'cities';
    const mapAction = category === 'countries' ? '點選國家' : category === 'cities' ? '點選城市標記' : category === 'na' ? '點選州界或公園標記' : category === 'okinawa' ? '點選沖繩地點標記' : '點選都道府縣或國家公園標記';
    svg.setAttribute('aria-label', category === 'jp'
      ? `${spec.title}互動地圖，含地方分區與都道府縣。${mapAction}，或搜尋目的地清單。`
      : `${spec.title}互動地圖。${mapAction}，或搜尋目的地清單。`);
    updateCounters();
    document.dispatchEvent(new CustomEvent('atlas:categorychange', { detail: { category } }));
  }
  function areaLabel(place) {
    if (place.isState) return `美國州 · ${place.abbr} · 首府 ${place.capital}`;
    if (place.isPref) return `日本都道府縣 · ${place.where}`;
    if (place.category === 'countries') return `${REGION_NAMES[place.region] || '其他地區'} · 國家與地區`;
    if (place.category === 'cities') return `${REGION_NAMES[place.region] || '世界'} · ${place.country}${place.approximate ? ' · 位置近似' : ''}`;
    if (place.category === 'okinawa') return `沖繩 · ${okinawa.regions[place.region].zh} · ${place.city}`;
    if (place.category === 'na') {
      const names = String(place.where || '').split('·').map(code => code.trim()).filter(Boolean).map(code => place.nation === 'US' ? (usStateNames.get(code) || code) : (canadaAdminNames[code] || code));
      return `${place.nation === 'US' ? '美國國家公園' : '加拿大國家公園'} · ${names.join('、')}`;
    }
    return `日本國家公園 · ${place.where}`;
  }
  // Destination-specific postcard plates. stamp-art.js supplies an editorial
  // one-ink vignette (landscape, flower, figure or building) for every catalogue
  // entry; the deterministic terrain below keeps each plate unique.
  function plateMarkup(place) {
    const atlas = window.TravelAtlasStampArt;
    if (!atlas) return null;
    const motif = atlas.find(place);
    let seed = 2166136261;
    for (const char of String(place.id || place.key || place.en || place.zh)) {
      seed ^= char.codePointAt(0);
      seed = Math.imul(seed, 16777619) >>> 0;
    }
    // A faint, place-specific ridge and contour set sits behind every motif, so
    // two destinations sharing an icon still keep their own engraved signature.
    const contours = Array.from({length:3}, (_, row) => {
      const y = 34 + row * 7;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const bend = 2 + seed % 8;
      return `<path d="M2 ${y}q18 ${bend} 34 0t32 0 30 0"/>`;
    }).join('');
    const serial = placeSerial.get(place.key) || (() => {
      const next = placeSerial.size + 1;
      placeSerial.set(place.key, next);
      return next;
    })();
    const plate = `<g class="t-4">${contours}</g>`;
    return { motif, serial, markup:`${plate}${atlas.render(motif)}<text class="art-serial" x="97" y="57">${String(serial).padStart(3,'0')}</text>` };
  }
  function renderStampArt(place) {
    const atlas = window.TravelAtlasStampArt;
    const svg = document.getElementById('stamp-art');
    const art = plateMarkup(place);
    if (!art) return;
    const { motif, serial } = art;
    svg.innerHTML = art.markup;
    svg.setAttribute('aria-label', `${motif.label}，${motif.kind}圖稿，${place.zh}專屬構圖，圖稿編號 ${serial}`);
    const caption = $('#plate-motif');
    if (caption) caption.textContent = atlas.label(place, motif);
    const kind = $('#plate-kind');
    if (kind) kind.textContent = motif.kind;
  }
  // The old checklist had no dates. Preserve both saved lists and its original
  // preselected defaults as reminders, never as fabricated month-precision stamps.
  function legacyOkinawaVisits() {
    try {
      const raw = localStorage.getItem('okinawa-visited-v2');
      if (raw === null) return okinawa.legacyDefaults || [];
      const saved = JSON.parse(raw);
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  }
  // The impression is derived from the stamp owner, never from companions.
  // Use a grapheme (not a UTF-16 code unit), so Chinese and accented names work.
  function nameInitial(name) {
    const clean = String(name || '').trim().replace(/^[\s\p{P}\p{S}]+/u, '');
    if (!clean) return '旅';
    const first = typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter(undefined, { granularity:'grapheme' }).segment(clean)[Symbol.iterator]().next().value?.segment
      : Array.from(clean)[0];
    return (first || '旅').toLocaleUpperCase();
  }
  function stampAuthors(place) {
    if (!isStamped(place)) return [];
    if (!cloudMode()) {
      const name = atlasAccount.user?.name || window.TravelAtlasConfig?.localGate?.name || '旅人';
      return [{ id:'local', name, initial:nameInitial(name) }];
    }
    const ids = [...new Set(scopeRows(place).map(row => row.userId))];
    return ids.map(id => {
      const name = atlasAccount.profiles.get(id)?.name || (id === atlasAccount.user?.id ? atlasAccount.user.name : '旅人');
      return { id, name, initial:nameInitial(name) };
    }).sort((a,b) => Number(b.id === atlasAccount.user?.id) - Number(a.id === atlasAccount.user?.id) || collator.compare(a.name,b.name));
  }
  function renderStampSignatures(place) {
    const authors = stampAuthors(place);
    const primary = authors[0];
    const mark = $('#stamp-owner-seal');
    mark.hidden = !primary;
    $('#stamp-owner-initial').textContent = primary?.initial || '';
    mark.title = primary ? `${primary.name} 的印記` : '';
    $('#stamp-face').classList.toggle('personalized', Boolean(primary));
    const wrapper = $('#stamp-signatures');
    const list = $('#stamp-signature-list');
    wrapper.hidden = !authors.length;
    list.replaceChildren();
    authors.forEach(author => {
      const person = makeElement('span', 'stamp-signature');
      const seal = makeElement('span', 'signature-seal', author.initial);
      seal.setAttribute('aria-hidden', 'true');
      person.append(seal, makeElement('span', 'signature-name', author.name));
      person.setAttribute('aria-label', `${author.name} 的印記`);
      list.append(person);
    });
    return primary;
  }
  function renderDetail() {
    const place = selectedPlace();
    if (!place) return;
    const stamps = visitsOf(place);
    $('#place-name').textContent = place.zh;
    const flagSlot = $('#place-flag');
    if (flagSlot) {
      flagSlot.replaceChildren();
      const flag = flagImage(place, 'flag');
      if (flag) flagSlot.append(flag);
    }
    const code = category === 'cities' ? (place.code || '') : '';
    $('#place-code').textContent = code;
    $('#place-code').setAttribute('aria-label', code ? `城市代碼 ${code}` : '');
    $('#place-code').hidden = !code;
    $('#place-en').textContent = place.en === place.zh ? '' : place.en.toUpperCase();
    paint($('.place-heading'), place);
    paint(mobileStamp, place);
    const legacyNote = $('#legacy-note');
    legacyNote.hidden = place.category !== 'okinawa' || !legacyOkinawaVisits().includes(place.id);
    legacyNote.textContent = legacyNote.hidden ? '' : '舊版沖繩清單曾標記或預設為去過（未記錄月份）。請確認後選擇實際到訪月份，再蓋章保存。';
    const face = $('#stamp-face');
    face.classList.toggle('pending', stamps.length === 0);
    face.classList.toggle('long-name', [...place.zh].length > 6);
    $('#stamp-face-name').textContent = place.zh;
    const primary = renderStampSignatures(place);
    renderStampArt(place);
    // The date printed beside the featured initial must belong to that same
    // traveller, even when someone else visited more recently.
    const primaryMonth = cloudMode() && primary
      ? scopeRows(place).filter(row => row.userId === primary.id).map(row => row.month).sort().at(-1)
      : stamps.at(-1);
    $('#stamp-face-date').textContent = printedDate(primaryMonth || (validDate(dateInput.value) ? dateInput.value : ''));
    const history = $('#stamp-history');
    history.hidden = stamps.length === 0;
    const historyList = $('#history-list');
    historyList.replaceChildren();
    [...stampDetails(place)].reverse().forEach(detail => {
      const row = makeElement('li');
      const time = makeElement('time', '', printedDate(detail.month));
      time.dateTime = detail.month;
      row.append(time);
      if (cloudMode()) {
        row.classList.toggle('not-mine', !detail.mine);
        const names = companionNames(detail.companions);
        const who = makeElement('span', 'history-who', names.length ? `與 ${names.join('、')}` : '');
        row.append(who);
        if (!detail.mine) {
          const mine = makeElement('span', 'history-mine-mark', '他人');
          mine.title = '這枚戳章來自其他旅人';
          row.append(mine);
        }
        // The page never claims the cloud has a record the transport has not
        // confirmed: a queued or failed write is marked (failed with a retry);
        // a confirmed one carries no badge, to keep the row short.
        const sync = recordSyncState(place, detail.month);
        if (detail.mine && sync && sync !== 'synced') {
          const badge = makeElement('span', `history-sync${sync === 'failed' ? ' failed' : sync === 'pending' ? ' waiting' : ''}`, sync === 'failed' ? '未同步' : sync === 'pending' ? '待同步' : '已同步');
          badge.title = sync === 'failed' ? '同步失敗；會自動重試，也可以按「重試」。' : sync === 'pending' ? '待同步。' : '已同步。';
          row.append(badge);
          if (sync === 'failed') {
            const retry = makeElement('button', 'history-retry', '重試');
            retry.type = 'button';
            retry.dataset.retry = detail.month;
            retry.setAttribute('aria-label', `重新同步${place.zh} ${printedDate(detail.month)} 的戳章`);
            row.append(retry);
          }
        }
      }
      const removable = !cloudMode() || (detail.mine && signedIn());
      if (removable) {
        const remove = makeElement('button', '', '×');
        remove.type = 'button';
        remove.dataset.date = detail.month;
        remove.setAttribute('aria-label', `移除${place.zh} ${printedDate(detail.month)} 的戳章`);
        row.append(remove);
      }
      historyList.append(row);
    });
    renderCompanionControls(place);
    renderNextToggle(place);
    applyPermission();
    $('#delete-city').hidden = !place.custom || !editable() || (cloudMode() && !isMineCustom(place));
    if (justStamped && (justStamped.key !== place.key || !ownVisits(place).includes(justStamped.month))) justStamped = null;
    if (currentMessage?.key === place.key) showMessage(currentMessage.message, currentMessage.type);
    else {
      currentMessage = null;
      showMessage('');
    }
  }
  function isMineCustom(place) {
    return !cloudMode() ? true : atlasAccount.cities.some(city => city.id === place.id && city.userId === atlasAccount.user?.id);
  }
  function personName(id) {
    return atlasAccount.profiles.get(id)?.name || '已移除的旅人';
  }
  function companionNames(ids) { return [...new Set(ids)].filter(Boolean).map(personName); }
  function activeCompanionIds() {
    if (!cloudMode() || !signedIn()) return [];
    const place = selectedPlace();
    if (!place) return [];
    const month = dateInput.value;
    const stored = companionsFor(place, month);
    return stored.length ? stored : [...companionDraft.keys()];
  }
  function renderCompanionChips(ids) {
    const container = $('#companion-chips');
    container.replaceChildren();
    ids.forEach(id => {
      const profile = atlasAccount.profiles.get(id);
      const chip = makeElement('span', 'companion-chip');
      if (profile?.avatar) {
        const image = makeElement('img');
        image.src = profile.avatar; image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer';
        chip.append(image);
      } else chip.append(makeElement('span', 'companion-initial', [...personName(id)][0] || '旅'));
      chip.append(makeElement('span', '', personName(id)));
      const remove = makeElement('button', '', '×');
      remove.type = 'button';
      remove.dataset.removeCompanion = id;
      remove.setAttribute('aria-label', `移除同行旅伴 ${personName(id)}`);
      chip.append(remove);
      container.append(chip);
    });
  }
  function renderCompanionControls(place) {
    const chips = $('#companion-chips');
    const manage = $('#companion-manage');
    if (!cloudMode()) {
      chips.replaceChildren();
      manage.hidden = true;
      return;
    }
    if (!signedIn()) {
      chips.replaceChildren();
      manage.hidden = false;
      manage.disabled = false;
      $('#companion-manage-label').textContent = '登入後標記旅伴';
      $('.companion-manage-plus').textContent = '＋';
      return;
    }
    manage.hidden = false;
    manage.disabled = !editable();
    const ids = activeCompanionIds();
    $('#companion-manage-label').textContent = ids.length ? `編輯同行旅伴（${ids.length}）` : '標記旅伴';
    $('.companion-manage-plus').textContent = ids.length ? '→' : '＋';
    renderCompanionChips(ids);
  }

  function renderRegions() {
    const container = $('#region-controls');
    const fragment = document.createDocumentFragment();
    const grouped = CATEGORIES[category].boards;
    let lastGroup = null;
    CATEGORIES[category].regions.forEach(area => {
      if (grouped && area.id !== 'all' && (area.group || 'area') !== lastGroup) {
        lastGroup = area.group || 'area';
        fragment.append(makeElement('span', 'region-group', lastGroup === 'board' ? '排行榜' : '地區'));
      }
      const places = area.id === 'all' ? catalogue[category] : catalogue[category].filter(place => matchesRegion(place,area.id));
      const count = places.length;
      if (!count && area.id !== 'all') return;
      const button = makeElement('button', '', area.label);
      button.type = 'button';
      button.dataset.region = area.id;
      button.setAttribute('aria-pressed', String(region === area.id));
      button.append(makeElement('span', '', String(count)));
      fragment.append(button);
    });
    container.replaceChildren(fragment);
  }
  function matchesRegion(place, target = region) {
    if (target === 'all') return true;
    if (boardRanks.has(target)) return Boolean(boardEntry(place, target));
    if (category === 'na') {
      if (target === 'us') return place.region.startsWith('na-us-');
      if (target === 'ca') return place.region === 'na-ca';
    }
    return place.region === target;
  }
  // A typed name is an index over the whole atlas, not a filter of the open
  // layer: a match on another tab is still reachable from this one.
  function searchPool() {
    if (!query.trim()) return sortedPlaces(category);
    return CATEGORY_ORDER.flatMap(cat => sortedPlaces(cat));
  }
  function visiblePlaces() {
    const term = query.normalize('NFKD').toLocaleLowerCase().trim();
    // 下一站 spans every collection and keeps the traveller's own order.
    if (listFilter === 'next' && !term) return nextStops().map(placeByKey).filter(Boolean);
    const pool = searchPool();
    const found = pool.filter(place => (term || matchesRegion(place)) && passesFilter(place) && (!term || `${place.zh} ${place.code || ''} ${place.abbr || ''} ${place.en} ${place.country || ''} ${place.where || ''} ${place.capital || ''}`.normalize('NFKD').toLocaleLowerCase().includes(term)));
    // A board lists its cities in rank order; a typed term keeps the A–Z index.
    if (!term && boardRanks.has(region)) found.sort((a, b) => boardEntry(a).rank - boardEntry(b).rank || collator.compare(a.zh, b.zh));
    return found;
  }
  function renderDirectory(resetScroll = false) {
    const oldScroll = resetScroll ? 0 : list.scrollTop;
    const places = visiblePlaces();
    $('#destination-index').classList.toggle('has-query', Boolean(query.trim()));
    $('#result-count').textContent = `${places.length} / ${searchPool().length} 個目的地`;
    const fragment = document.createDocumentFragment();
    if (!places.length) {
      const empty = makeElement('div', 'empty-results');
      const nextList = listFilter === 'next' && !query.trim();
      empty.append(makeElement('strong', '', nextList ? '還沒有下一站。' : listFilter === 'stamped' && !query ? '還沒有蓋章的地方。' : '沒有找到這一站。'));
      if (!nextList) empty.append(makeElement('span', '', listFilter ? '換個分類，或換個分區再找找。' : '試試其他關鍵字，或選擇「全部」分區。'));
      // A name the atlas does not have yet can still become one of your own.
      const term = query.trim();
      if (term && !listFilter) {
        const add = makeElement('button', 'add-city', `＋ 把「${term}」新增為自己的城市`);
        add.type = 'button';
        add.dataset.addCity = term;
        empty.append(add);
      }
      fragment.append(empty);
    } else places.forEach((place, index) => {
      const button = makeElement('button', `place-item${isStamped(place) ? ' done' : ''}`);
      button.type = 'button';
      button.dataset.place = place.id;
      paint(button, place);
      if (selectedPlace()?.id === place.id) button.setAttribute('aria-current', 'true');
      const ranked = query.trim() || listFilter === 'next' ? null : boardEntry(place);
      button.append(makeElement('span', `item-index${ranked ? ' item-rank' : ''}`, ranked ? String(ranked.rank).padStart(2, '0') : String(index + 1).padStart(3, '0')));
      const info = makeElement('span', 'item-info');
      const name = makeElement('strong', 'item-place-name');
      name.append(makeElement('i', 'item-tone'));
      name.lastElementChild.setAttribute('aria-hidden', 'true');
      const flag = flagImage(place);
      if (flag) name.append(flag);
      name.append(document.createTextNode(place.zh));
      if (place.category === 'cities' && place.code) {
        const code = makeElement('span', 'city-code', place.code);
        code.setAttribute('aria-label', `城市代碼 ${place.code}`);
        name.append(code);
      }
      info.append(name, makeElement('small', '', place.en === place.zh ? place.country : place.en));
      if (ranked?.note) info.lastElementChild.append(makeElement('span', 'item-board-note', ranked.note));
      if (place.category === 'okinawa') {
        if (legacyOkinawaVisits().includes(place.id)) info.append(makeElement('small', 'legacy-label', '舊清單：曾標記或預設（月份未記錄）'));
      }
      button.append(info, makeElement('span', 'item-status', isStamped(place) ? (stampAuthors(place)[0]?.initial || '旅') : '·'));
      button.lastElementChild.setAttribute('aria-hidden', 'true');
      fragment.append(button);
    });
    list.replaceChildren(fragment);
    list.scrollTop = oldScroll;
  }

  function reducedMotion() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  let peekId = null;
  // Outline a place on the map and, when it is off screen, pan the map to it
  // without changing the zoom (the first world-view tap uses this).
  function peekPlace(id) {
    if (id === peekId) return;
    peekId = id;
    svg.querySelectorAll('.is-peek').forEach(element => element.classList.remove('is-peek'));
    const place = catalogue[category].find(item => item.id === id);
    if (!place) return;
    const target = svg.querySelector(`.map-country[data-id="${cssId(id)}"],.map-us-state[data-id="${cssId(id)}"],.map-jp-prefecture[data-id="${cssId(id)}"],.map-point[data-id="${cssId(id)}"]`);
    if (target) target.classList.add('is-peek');
    const marginX = view.w * .08, marginY = view.h * .08;
    if (place.x < view.x + marginX || place.x > view.x + view.w - marginX || place.y < view.y + marginY || place.y > view.y + view.h - marginY) {
      setView({ ...view, x:place.x - view.w / 2, y:place.y - view.h / 2 });
      const again = svg.querySelector(`.map-point[data-id="${cssId(id)}"]`);
      if (again) again.classList.add('is-peek');
    }
  }

  function mapRatio() { return ratioOverride || Math.max(1, (surface.clientWidth || 800) / (surface.clientHeight || 500)); }
  function clampView(raw) {
    if (raw.w >= 1000) return {x:0,y:0,w:1000,h:520};
    const w = Math.max(12,Math.min(1000,raw.w));
    const h = Math.max(8,Math.min(520,raw.h));
    return { x:Math.max(0,Math.min(1000-w,raw.x)), y:Math.max(0,Math.min(520-h,raw.y)), w, h };
  }
  function viewAround(x,y,width) {
    // A portrait viewport cannot show a 1000:520 world at the same aspect ratio.
    // When zooming in from the globe, crop the sides first, then zoom both axes.
    const h = Math.min(520,width / mapRatio());
    const w = Math.min(width,h * mapRatio());
    return clampView({x:x-w/2,y:y-h/2,w,h});
  }
  function viewFromBounds([x1,y1,x2,y2],padding,minWidth) {
    const ratio = mapRatio();
    const width = Math.min(990,Math.max(minWidth,x2-x1+padding*2,(y2-y1+padding*2)*ratio));
    return viewAround((x1+x2)/2,(y1+y2)/2,width);
  }
  function viewFromGeo([minLon,minLat,maxLon,maxLat],padding,minWidth) {
    const points = [];
    for (const lon of [minLon,(minLon+maxLon)/2,maxLon]) for (const lat of [minLat,(minLat+maxLat)/2,maxLat]) points.push(project(lon,lat));
    return viewFromBounds([Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))],padding,minWidth);
  }
  function viewFromPoints(points,padding,minWidth) {
    return viewFromBounds([Math.min(...points.map(p=>p.x)),Math.min(...points.map(p=>p.y)),Math.max(...points.map(p=>p.x)),Math.max(...points.map(p=>p.y))],padding,minWidth);
  }
  function defaultView() {
    if ((category === 'countries' || category === 'cities') && (region === 'all' || WORLD_AREA[region])) return region === 'all' ? {x:0,y:0,w:1000,h:520} : viewFromGeo(WORLD_AREA[region],14,70);
    if (category === 'na' && region === 'all') return viewFromGeo([-170,5,-50,83],16,280);
    if (category === 'na' && region === 'us') return viewFromGeo([-127,23,-66,52],12,190);
    if (category === 'na' && region === 'ca') return viewFromBounds(countryByIso.get('CA').bbox,13,200);
    if (category === 'jp' && region === 'all') return viewFromPoints(catalogue.jp,11,115);
    if (category === 'okinawa') { const points = catalogue.okinawa.filter(matchesRegion); return viewFromPoints(points, 2, 12); }
    const points = catalogue[category].filter(matchesRegion);
    if (category === 'na' && region === 'na-us-territories') return viewAround(selectedPlace().x,selectedPlace().y,100);
    return points.length ? viewFromPoints(points,category === 'jp' ? 9 : 13,category === 'jp' ? 40 : 75) : {x:0,y:0,w:1000,h:520};
  }
  function setView(next) {
    const framed = clampView(next);
    const scaleChanged = view.w !== framed.w || view.h !== framed.h;
    view = framed;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    surface.classList.toggle('zoomed',view.w < 500);
    // A drag changes only the viewBox origin; rebuilding every marker on every
    // pointermove would make the map feel sticky on a phone.
    if (scaleChanged) renderMarkers();
    if (pinned) pinPlace(pinned);
  }
  function focusPlace(place) {
    if (category === 'countries') {
      const [x1,y1,x2,y2] = place.bbox;
      const width = Math.min(270,Math.max(86,x2-x1+22,(y2-y1+20)*mapRatio()));
      setView(viewAround(place.x,place.y,width));
    } else if (place.isState && place.abbr === 'AK') setView(viewAround(place.x,place.y,190));
    else if (place.isState || place.isPref) setView(viewFromBounds(place.bbox,8,34));
    else setView(viewAround(place.x,place.y,category === 'cities' ? 140 : category === 'jp' ? 45 : 83));
  }
  function resetView() { setView(defaultView()); }
  function revealPlace(place) {
    const marginX = view.w * .1, marginY = view.h * .1;
    if (place.x >= view.x + marginX && place.x <= view.x + view.w - marginX && place.y >= view.y + marginY && place.y <= view.y + view.h - marginY) return;
    setView({ ...view, x:place.x - view.w / 2, y:place.y - view.h / 2 });
  }

  // Draw land once, then change its ink / interactivity for the active layer.
  const countryPaths = new Map();
  world.countries.forEach(country => {
    const path = makeSvg('path', { d:country.d, class:'map-country', 'data-id':country.id });
    paint(path, countryById.get(country.id));
    path.addEventListener('pointerenter', event => {
      if (!path.classList.contains('selectable')) return;
      showTooltip(countryById.get(country.id), event);
    });
    path.addEventListener('pointermove', event => { if (path.classList.contains('selectable')) showTooltip(countryById.get(country.id),event); });
    path.addEventListener('pointerleave', hideTooltip);
    countryPaths.set(country.id,path);
    countryLayer.append(path);
  });
  const statePaths = new Map();
  stateSource.forEach(state => {
    const path = makeSvg('path',{d:state.d,class:'map-us-state','data-id':state.id});
    paint(path, catalogue.na.find(place => place.id === state.id));
    path.addEventListener('pointerenter',event => showTooltip(catalogue.na.find(place => place.id === state.id),event));
    path.addEventListener('pointermove',event => showTooltip(catalogue.na.find(place => place.id === state.id),event));
    path.addEventListener('pointerleave',hideTooltip);
    statePaths.set(state.id,path);
    stateLayer.append(path);
  });
  function renderUSStates() {
    const showStates = category === 'na' && region !== 'ca' && region !== 'na-us-territories';
    stateLayer.classList.toggle('active',showStates);
    for (const state of stateSource) {
      const path = statePaths.get(state.id);
      const place = catalogue.na.find(item => item.id === state.id);
      const allowed = showStates && matchesRegion(place) && passesFilter(place);
      path.classList.toggle('selectable',allowed);
      path.classList.toggle('outside',showStates && !allowed);
      path.classList.toggle('done',showStates && isStamped(place));
      path.classList.toggle('selected',showStates && selectedPlace()?.id === state.id);
    }
    if (selectedPlace()?.isState) stateLayer.append(statePaths.get(selectedPlace().id));
  }
  // Prefectures are stamp destinations of the Japan layer, drawn under the
  // park markers; the nine conventional regions are only seams between them.
  // Travel chips above the index stay a separate grouping.
  const jpRegionById = new Map(japanAdmin.regions.map(region => [region.id, region]));
  const jpPrefPlaces = new Map(catalogue.jp.filter(place => place.isPref).map(place => [place.id, place]));
  const jpPrefPaths = new Map();
  const jpRegionPaths = new Map();
  function highlightJapanRegion(regionId, prefId) {
    for (const path of jpPrefPaths.values()) path.classList.toggle('hot', path.dataset.id === prefId);
    for (const path of jpRegionPaths.values()) path.classList.toggle('region-hot', path.dataset.adminRegion === regionId);
  }
  function clearJapanRegion() {
    for (const path of jpPrefPaths.values()) path.classList.remove('hot');
    for (const path of jpRegionPaths.values()) path.classList.remove('region-hot');
  }
  function showJapanAdmin(place, event) {
    highlightJapanRegion(place.adminRegion, place.id);
    showTooltip(place, event);
  }
  japanAdmin.prefectures.forEach(pref => {
    const place = jpPrefPlaces.get(pref.id);
    const path = makeSvg('path', {
      d:pref.d,
      class:'map-jp-prefecture',
      'data-id':pref.id,
      'data-admin-region':pref.region
    });
    paint(path, place);
    path.addEventListener('pointerenter', event => showJapanAdmin(place, event));
    path.addEventListener('pointermove', event => showJapanAdmin(place, event));
    path.addEventListener('pointerleave', event => {
      const next = event.relatedTarget;
      if (next && next.closest && next.closest('.map-jp-prefecture')) return;
      clearJapanRegion();
      if (!(next && next.closest && next.closest('.map-point'))) hideTooltip();
    });
    jpPrefPaths.set(pref.id, path);
    jpPrefLayer.append(path);
  });
  japanAdmin.regions.forEach(region => {
    if (!region.d) return;
    const path = makeSvg('path', { d:region.d, class:'map-jp-region', 'data-admin-region':region.id });
    jpRegionPaths.set(region.id, path);
    jpRegionLayer.append(path);
  });
  function renderJapanAdmin() {
    const show = category === 'jp';
    const was = jpPrefLayer.classList.contains('active');
    jpPrefLayer.classList.toggle('active', show);
    jpRegionLayer.classList.toggle('active', show);
    countryPaths.get('392')?.classList.toggle('covered', show);
    for (const [id, path] of jpPrefPaths) {
      const place = jpPrefPlaces.get(id);
      const allowed = show && matchesRegion(place) && passesFilter(place);
      path.classList.toggle('selectable', allowed);
      path.classList.toggle('outside', show && !allowed);
      path.classList.toggle('done', show && isStamped(place));
      path.classList.toggle('selected', show && selectedPlace()?.id === id);
    }
    if (show && selectedPlace()?.isPref) jpPrefLayer.append(jpPrefPaths.get(selectedPlace().id));
    if (!show && was) {
      clearJapanRegion();
      hideTooltip();
    }
  }
  function renderCountries() {
    world.countries.forEach(country => {
      const path = countryPaths.get(country.id);
      const place = countryById.get(country.id);
      const allowed = category === 'countries' && matchesRegion(place) && passesFilter(place);
      path.classList.toggle('selectable', allowed);
      path.classList.toggle('outside', category === 'countries' && !allowed);
      path.classList.toggle('done', category === 'countries' && isStamped(place));
      path.classList.toggle('selected', category === 'countries' && selectedPlace()?.id === country.id);
      path.classList.toggle('relevant', category === 'na' && (country.iso === 'US' || country.iso === 'CA') || (category === 'jp' || category === 'okinawa') && country.iso === 'JP');
    });
  }
  // A small double-ringed ink seal represents each actual stamp owner.
  // Visitors see up to three owners on crowded maps; details list every visible owner.
  function appendMapSeals(parent, place, scale) {
    const authors = stampAuthors(place).slice(0, 3);
    authors.forEach((author, index) => {
      const x = place.x + (index - (authors.length - 1) / 2) * 15 / scale;
      const y = place.y;
      const seal = makeSvg('g', { class:'map-seal', 'data-author-id':author.id, 'aria-hidden':'true' });
      seal.append(makeSvg('circle', { class:'map-seal-outer', cx:x, cy:y, r:8.4/scale }));
      seal.append(makeSvg('circle', { class:'map-seal-inner', cx:x, cy:y, r:6.4/scale }));
      const initial = makeSvg('text', { class:'map-seal-initial', x, y:y + .3/scale, 'font-size':9/scale, 'text-anchor':'middle', 'dominant-baseline':'central' });
      initial.textContent = author.initial;
      seal.append(initial);
      parent.append(seal);
    });
  }
  function renderMarkers() {
    const fragment = document.createDocumentFragment();
    const scale = Math.min((svg.clientWidth || 800) / view.w,(svg.clientHeight || 500) / view.h);
    if (category === 'countries') {
      // Countries smaller than a fingertip on screen get an invisible round
      // target, so Singapore or Malta can be tapped once a continent is open.
      // The whole-world view only picks a continent, so it needs none.
      for (const place of region === 'all' ? [] : catalogue.countries.filter(p => matchesRegion(p) && p.bbox)) {
        const [x1,y1,x2,y2] = place.bbox;
        if (Math.max(x2 - x1, y2 - y1) * scale >= 8) continue;
        const hit = makeSvg('circle', { class:'country-hit', cx:place.x, cy:place.y, r:11 / scale, 'data-id':place.id });
        hit.addEventListener('pointerenter', event => showTooltip(place, event));
        hit.addEventListener('pointermove', event => showTooltip(place, event));
        hit.addEventListener('pointerleave', hideTooltip);
        fragment.append(hit);
      }
      for (const place of catalogue.countries.filter(p => matchesRegion(p) && isStamped(p))) {
        const mark = makeSvg('g',{class:'country-imprint','data-place-key':place.key,'aria-hidden':'true'});
        paint(mark, place);
        appendMapSeals(mark, place, scale);
        fragment.append(mark);
      }
    } else {
      // State outlines are selectable shapes, but deserve the same owner seal.
      if (category === 'na' || category === 'jp') {
        for (const place of catalogue[category].filter(p => (p.isState || p.isPref) && matchesRegion(p) && isStamped(p))) {
          const mark = makeSvg('g', {class:'state-imprint', 'data-place-key':place.key, 'aria-hidden':'true'});
          paint(mark, place);
          appendMapSeals(mark, place, scale);
          fragment.append(mark);
        }
      }
      const points = catalogue[category].filter(place => !place.isState && !place.isPref && matchesRegion(place) && passesFilter(place));
      points.sort((a,b) => Number(a.id === selectedPlace().id) - Number(b.id === selectedPlace().id));
      const radius = 4.5 / scale;
      for (const place of points) {
        const stamped = isStamped(place);
        const group = makeSvg('g', {class:`map-point${stamped ? ' done' : ''}${selectedPlace().id === place.id ? ' selected' : ''}`, 'data-id':place.id});
        paint(group, place);
        const hitRadius = stamped ? Math.max(14, stampAuthors(place).slice(0,3).length * 8) : 14;
        group.append(makeSvg('circle',{class:'point-hit',cx:place.x,cy:place.y,r:hitRadius/scale}));
        group.append(makeSvg('circle',{class:'point-halo',cx:place.x,cy:place.y,r:radius*2.5}));
        group.append(makeSvg('circle',{class:'point-outer',cx:place.x,cy:place.y,r:radius}));
        group.append(makeSvg('circle',{class:'point-center',cx:place.x,cy:place.y,r:Math.max(radius*.21,.2)}));
        if (stamped) appendMapSeals(group, place, scale);
        group.addEventListener('pointerenter',event => showTooltip(place,event));
        group.addEventListener('pointermove',event => showTooltip(place,event));
        group.addEventListener('pointerleave',hideTooltip);
        fragment.append(group);
      }
    }
    markerLayer.replaceChildren(fragment);
  }
  function renderMap() { renderCountries(); renderUSStates(); renderJapanAdmin(); renderMarkers(); }
  // Keep the map uncluttered: reveal place and administrative context only on hover.
  function placeTooltip(place) {
    const dates = visitsOf(place);
    const name = category === 'cities' && place.code ? `${place.zh} · ${place.code}` : place.zh;
    const details = `${name} · ${areaLabel(place)}`;
    const names = stampAuthors(place).map(author => author.name);
    return dates.length ? `${details} · ${printedDate(dates.at(-1))}${names.length ? ` · 蓋章：${names.join('、')}` : ''}` : details;
  }
  function showTooltip(place, event, label) {
    if (!place) return;
    const flag = flagImage(place, 'flag tooltip-flag');
    tooltip.classList.remove('pinned', 'below');
    tooltip.replaceChildren();
    if (flag) tooltip.append(flag);
    tooltip.append(document.createTextNode(label || placeTooltip(place)));
    tooltip.hidden = false;
    const bounds = surface.getBoundingClientRect();
    const left = Math.min(Math.max(12,event.clientX-bounds.left+12),Math.max(12,bounds.width-tooltip.offsetWidth-8));
    const top = Math.min(Math.max(12,event.clientY-bounds.top-tooltip.offsetHeight-10),Math.max(12,bounds.height-tooltip.offsetHeight-8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }
  // A pinned phone label outlives hover: leaving a shape brings it back.
  function hideTooltip() {
    tooltip.hidden = true;
    if (pinned) pinPlace(pinned);
  }
  // Phones get an index-first layout. The region index is the home screen; a
  // region pops the real map, region chips and destination list out in a
  // full-screen dialog, and a chosen place swaps the list for the real detail
  // panel in that same dialog (no second sheet on top), so stamping, account
  // prompts, history and companions keep one source.
  // Desktop keeps the side-by-side board and never runs any of this.
  // Phones only: every iPad, portrait included, gets the side-by-side board.
  const mobileLayout = matchMedia('(max-width: 700px)');
  const mapPop = $('#map-pop');
  const mobileStamp = $('#mobile-stamp');
  const stampPanel = $('.stamp-panel');
  const travellers = {
    map: [$('.map-column')],
    tools: [$('#region-controls'), $('#list-filters')],
    list: [$('.directory-results'), list]
  };
  const homeSlots = new Map();
  [...Object.values(travellers).flat(), stampPanel].forEach(node => {
    const slot = document.createComment('mobile slot');
    node.before(slot);
    homeSlots.set(node, slot);
  });
  function sendHome(node) { homeSlots.get(node).after(node); }
  function regionLabel() {
    const spec = CATEGORIES[category];
    return region === 'all' ? spec.title : (spec.regions.find(area => area.id === region)?.label || spec.title);
  }
  function updateMapPopHead() {
    if (!mapPop.open) return;
    const places = catalogue[category].filter(place => matchesRegion(place));
    $('#map-pop-title').textContent = regionLabel();
    paint(mapPop, places[0]);
  }
  // Returns true when this call opened it, so the caller can frame the map for
  // the pop-out's own aspect ratio.
  function openMapPop() {
    if (!mobileLayout.matches) return false;
    const opening = !mapPop.open;
    if (opening) {
      $('#map-pop-map').append(...travellers.map);
      $('#map-pop-tools').append(...travellers.tools);
      $('#map-pop-list').append(...travellers.list);
      mapPop.showModal();
      document.documentElement.classList.add('map-pop-open');
    }
    updateMapPopHead();
    return opening;
  }
  function openRegionMap(id) {
    if (id !== region) chooseRegion(id);
    openMapPop();
    resetView();
    renderMarkers();
  }
  // The board gets its pieces back as soon as the pop-out closes, not a task
  // later when the close event arrives; the event covers every other way out.
  function restoreBoard() {
    closeStampSheet();
    Object.values(travellers).flat().forEach(sendHome);
    document.documentElement.classList.remove('map-pop-open');
    hidePin();
  }
  function closeMapPop() {
    if (!mapPop.open) return;
    restoreBoard();
    mapPop.close();
  }
  mapPop.addEventListener('close', restoreBoard);
  // Escape (or a phone's back gesture) goes back to the list first, then closes the map.
  mapPop.addEventListener('cancel', event => {
    if (!stampOpen()) return;
    event.preventDefault();
    closeStampSheet();
  });
  mapPop.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !stampOpen()) return;
    event.preventDefault();
    closeStampSheet();
  });
  // One × only: with a place open it goes back to the list, otherwise it closes the map.
  function updateMapPopClose() {
    $('#map-pop-close').setAttribute('aria-label', stampOpen() ? '回到地點清單' : '關閉地圖');
  }
  $('#map-pop-close').addEventListener('click', () => { if (stampOpen()) closeStampSheet(); else closeMapPop(); });
  function stampOpen() { return !mobileStamp.hidden; }
  function openMobileStamp() {
    if (!mobileLayout.matches) return;
    openMapPop();
    if (stampPanel.parentNode !== mobileStamp) mobileStamp.append(stampPanel);
    // Each place starts at its name and the stamp button, stepping included.
    mobileStamp.scrollTop = 0;
    if (!stampOpen()) {
      mobileStamp.hidden = false;
      mapPop.classList.add('sheet-open');
      updateMapPopClose();
      $('#map-pop-close').focus({preventScroll:true});
    }
  }
  // Back to the list: the panel goes home and the chosen row comes into view.
  function closeStampSheet() {
    if (!stampOpen()) return;
    const hadFocus = mobileStamp.contains(document.activeElement) || document.activeElement === $('#map-pop-close');
    justStamped = null;
    closeDatePicker();
    mobileStamp.hidden = true;
    sendHome(stampPanel);
    mapPop.classList.remove('sheet-open');
    hidePin();
    revealListRow();
    if (hadFocus) (list.querySelector('[aria-current="true"]') || $('#map-pop-close')).focus({preventScroll:true});
    updateMapPopClose();
  }
  // On a phone there is no hover, so a tapped place keeps its name pinned over
  // the map until the sheet closes or another place is chosen.
  function pinPlace(place) {
    pinned = place;
    if (!place || !mapPop.open) return;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(place.x, place.y).matrixTransform(matrix);
    const bounds = surface.getBoundingClientRect();
    tooltip.replaceChildren();
    const flag = flagImage(place, 'flag tooltip-flag');
    if (flag) tooltip.append(flag);
    tooltip.append(document.createTextNode(category === 'cities' && place.code ? `${place.zh} · ${place.code}` : place.zh));
    tooltip.classList.add('pinned');
    tooltip.hidden = false;
    const x = point.x - bounds.left, y = point.y - bounds.top;
    const below = y - tooltip.offsetHeight - 14 < 8;
    tooltip.classList.toggle('below', below);
    tooltip.style.left = `${Math.min(Math.max(8, x - tooltip.offsetWidth / 2), Math.max(8, bounds.width - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${below ? y + 14 : y - tooltip.offsetHeight - 14}px`;
  }
  function hidePin() {
    pinned = null;
    tooltip.classList.remove('pinned', 'below');
    hideTooltip();
  }
  function revealListRow() {
    const row = list.querySelector('[aria-current="true"]');
    if (!row || !mapPop.open) return;
    list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
  }
  // Region cards: one per travel area of the open collection, each with a small
  // map in the atlas colours and its own count. Shapes are built once per
  // collection; later updates only flip the stamped state and the numbers.
  const regionIndex = $('#region-index');
  let regionIndexKey = '';
  function thumbView(areaId) {
    const saved = region;
    region = areaId;
    ratioOverride = 2;
    try {
      return areaId === 'na-us-territories' ? viewFromPoints(catalogue.na.filter(place => matchesRegion(place)), 13, 75) : defaultView();
    } finally {
      region = saved;
      ratioOverride = 0;
    }
  }
  function landDefs() {
    if (document.getElementById('atlas-land')) return;
    const holder = makeSvg('svg', { width:0, height:0, 'aria-hidden':'true', focusable:'false', style:'position:absolute' });
    const defs = makeSvg('defs', {});
    defs.append(makeSvg('path', { id:'atlas-land', d:world.countries.map(country => country.d).join('') }));
    holder.append(defs);
    document.body.append(holder);
  }
  function indexAreas() {
    const spec = CATEGORIES[category];
    // The city collection's cards are its ranking boards, not its continents.
    if (spec.boards) return [{ id:'all', label:spec.title }, ...spec.regions.filter(area => area.group === 'board')];
    if (category === 'na') {
      // The U.S. is split into travel regions; Canada is one region of its own,
      // so its card follows the U.S. ones instead of the whole-country chips.
      const usAreas = spec.regions.filter(area => area.id.startsWith('na-us-'));
      return [{ id:'all', label:spec.title }, ...usAreas, spec.regions.find(area => area.id === 'ca')];
    }
    return [{ id:'all', label:spec.title }, ...spec.regions.filter(area => area.id !== 'all')];
  }
  function buildRegionCard(area) {
    const places = catalogue[category].filter(place => matchesRegion(place, area.id));
    if (!places.length) return null;
    const wide = area.id === 'all';
    const card = makeElement('button', `region-card${wide ? ' wide' : ''}`);
    card.type = 'button';
    card.dataset.region = area.id;
    paint(card, places[0]);
    const frame = thumbView(area.id);
    const thumb = makeSvg('svg', { class:'region-thumb', viewBox:`${frame.x} ${frame.y} ${frame.w} ${frame.h}`, preserveAspectRatio:'xMidYMid slice', 'aria-hidden':'true', focusable:'false' });
    thumb.append(makeSvg('use', { href:'#atlas-land', class:'thumb-land' }));
    const radius = Math.max(frame.w / (wide ? 150 : area.board ? 45 : 70), .5);
    for (const place of places) {
      const shape = place.d && !wide
        ? makeSvg('path', { d:place.d, class:'thumb-shape' })
        : makeSvg('circle', { cx:place.x, cy:place.y, r:radius, class:'thumb-dot' });
      shape.dataset.key = place.key;
      paint(shape, place);
      thumb.append(shape);
    }
    const count = makeElement('span', 'region-card-count');
    count.append(makeElement('b'), document.createTextNode(` / ${places.length}`));
    const bar = makeElement('span', 'region-card-bar');
    bar.append(makeElement('i'));
    bar.setAttribute('aria-hidden', 'true');
    card.append(thumb, makeElement('span', 'region-card-name', area.label));
    if (area.board) {
      card.classList.add('board-card');
      card.append(makeElement('span', 'region-card-note', area.board.source));
    }
    card.append(count, bar);
    return card;
  }
  function renderRegionIndex() {
    if (!mobileLayout.matches) {
      if (regionIndexKey) { regionIndex.replaceChildren(); regionIndexKey = ''; }
      return;
    }
    const key = `${category}:${catalogue[category].length}`;
    if (key !== regionIndexKey) {
      landDefs();
      regionIndexKey = key;
      regionIndex.replaceChildren(...indexAreas().map(buildRegionCard).filter(Boolean));
      regionIndex.setAttribute('aria-label', CATEGORIES[category].boards ? '依排行榜打開地圖' : '依地區打開地圖');
      $('#board-hint').hidden = !CATEGORIES[category].boards;
    }
    const byKey = new Map(catalogue[category].map(place => [place.key, place]));
    for (const card of regionIndex.children) {
      const places = catalogue[category].filter(place => matchesRegion(place, card.dataset.region));
      const done = places.filter(isStamped).length;
      card.querySelector('.region-card-count b').textContent = done;
      card.querySelector('.region-card-bar i').style.width = `${places.length ? done / places.length * 100 : 0}%`;
      card.setAttribute('aria-label', `${card.querySelector('.region-card-name').textContent}，已蓋章 ${done} / ${places.length}`);
    }
    for (const shape of regionIndex.querySelectorAll('[data-key]')) shape.classList.toggle('done', isStamped(byKey.get(shape.dataset.key)));
  }
  regionIndex.addEventListener('click', event => {
    const card = event.target.closest('button[data-region]');
    if (card) openRegionMap(card.dataset.region);
  });
  $('#map-open').addEventListener('click', () => openRegionMap('all'));
  // Anything not on a board is one search away.
  $('#board-search').addEventListener('click', () => {
    const field = $('#place-search');
    field.scrollIntoView({ block:'center', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    field.focus({ preventScroll:true });
  });
  mobileLayout.addEventListener('change', () => {
    if (!mobileLayout.matches) closeMapPop();
    renderRegionIndex();
  });
  function selectPlace(id,focus = false,fromIndex = false) {
    const place = catalogue[category].find(p => p.id === id);
    if (!place) return;
    selectedByCategory[category] = id;
    currentMessage = null;
    const phone = mobileLayout.matches;
    const opened = phone && openMapPop();
    renderDetail();
    // On a computer or iPad the map holds still: a place already in view is
    // only highlighted, one outside it is panned in at the same zoom.
    if (focus) { if (phone) focusPlace(place); else revealPlace(place); }
    else if (opened) resetView();
    renderMap();
    renderDirectory();
    hideTooltip();
    if (phone) {
      updateMapPopHead();
      openMobileStamp();
      pinPlace(place);
      revealListRow();
    } else if (fromIndex) {
      // Scroll back to the board only when most of it is off screen.
      const target = $('.atlas-grid');
      const box = target.getBoundingClientRect();
      if (box.top < -box.height / 4 || box.top > innerHeight / 2) {
        target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
      }
    }
  }
  function chooseCategory(next,focusTab = false) {
    if (!CATEGORIES[next]) return;
    category = next;
    region = 'all';
    // 下一站 spans every collection, so it stays on when a stop opens another one.
    if (listFilter !== 'next') listFilter = '';
    query = '';
    renderListFilters();
    $('#place-search').value = '';
    currentMessage = null;
    updateCategoryUI();
    renderRegions();
    renderDetail();
    resetView();
    renderMap();
    renderDirectory(true);
    if (focusTab) $(`#tab-${next}`).focus();
  }
  function chooseRegion(next) {
    if (!CATEGORIES[category].regions.some(item => item.id === next)) return;
    region = next;
    updateCategoryUI();
    const options = sortedPlaces(category).filter(matchesRegion);
    if (options.length && !matchesRegion(selectedPlace())) selectedByCategory[category] = options[0].id;
    closeStampSheet();
    currentMessage = null;
    renderRegions();
    renderDetail();
    resetView();
    renderMap();
    renderDirectory(true);
  }
  function refreshAfterStamp(message,type) {
    updateCounters();
    renderRegions();
    renderDetail();
    renderMap();
    renderDirectory();
    showMessage(message,type);
  }

  // Delegate all map selection so country paths, state shapes, and marker hits stay clickable.
  // A drag or pinch must never also count as a tap on whatever was under it.
  let suppressClick = false;
  let lastPointerType = 'mouse';
  function clientToSvg(clientX, clientY) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return { x:view.x + view.w / 2, y:view.y + view.h / 2 };
    const pointAt = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x:pointAt.x, y:pointAt.y };
  }
  function pixelScale(of = view) { return Math.min((svg.clientWidth || 800) / of.w, (svg.clientHeight || 500) / of.h); }
  // Several fingertip-sized targets under one tap are a question, not an
  // answer: zoom in on the spot instead of guessing which one was meant.
  function ambiguousTap(event) {
    if (view.w <= 24) return false;
    const at = clientToSvg(event.clientX, event.clientY);
    const reach = 14 / pixelScale();
    const near = [...markerLayer.querySelectorAll('.map-point[data-id],.country-hit[data-id]')]
      .map(element => catalogue[category].find(place => place.id === element.dataset.id))
      .filter(place => place && Math.hypot(place.x - at.x, place.y - at.y) <= reach);
    if (near.length < 2) return false;
    setView(viewAround(at.x, at.y, Math.max(24, view.w * .5)));
    return true;
  }
  svg.addEventListener('click',event => {
    if (suppressClick) { suppressClick = false; return; }
    const target = event.target.closest('.map-point,.country-hit,.map-country.selectable,.map-us-state.selectable,.map-jp-prefecture.selectable');
    if (!target) return;
    const id = target.dataset.id;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    const place = catalogue[category].find(item => item.id === id);
    // From the whole world, the first tap only opens the continent: the place
    // becomes the current card, and the next tap opens its postcard.
    if (place && mobileLayout.matches && (category === 'countries' || category === 'cities') && region === 'all' && WORLD_AREA[place.region]) {
      selectedByCategory[category] = id;
      chooseRegion(place.region);
      peekPlace(id);
      return;
    }
    // Zoom-to-choose is for a fingertip on a phone; an iPad or computer map holds still.
    if (mobileLayout.matches && lastPointerType === 'touch' && target.matches('.map-point,.country-hit') && ambiguousTap(event)) return;
    selectPlace(id,true);
  });

  // One finger (or the mouse) pans from anywhere once it has moved 8px; two
  // fingers pinch around their midpoint. A phone still scrolls the page with a
  // vertical swipe (touch-action: pan-y), so the map never traps the page.
  const pointers = new Map();
  let gesture = null;
  function pinchState() {
    const [a, b] = [...pointers.values()];
    return { distance:Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid:{ x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 } };
  }
  svg.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    lastPointerType = event.pointerType || 'mouse';
    suppressClick = false;
    pointers.set(event.pointerId, { x:event.clientX, y:event.clientY });
    if (pointers.size === 1) gesture = { type:'pending', id:event.pointerId, x:event.clientX, y:event.clientY, origin:{ ...view } };
    else if (pointers.size === 2) {
      const { distance, mid } = pinchState();
      const bounds = svg.getBoundingClientRect();
      gesture = { type:'pinch', distance, origin:{ ...view }, anchor:clientToSvg(mid.x, mid.y), bounds };
      suppressClick = true;
      svg.classList.add('is-dragging');
    }
  });
  svg.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId) || !gesture) return;
    pointers.set(event.pointerId, { x:event.clientX, y:event.clientY });
    if (gesture.type === 'pending' && gesture.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
      gesture.type = 'pan';
      try { svg.setPointerCapture(event.pointerId); } catch { /* the pointer already left */ }
      svg.classList.add('is-dragging');
      hideTooltip();
    }
    if (gesture.type === 'pan' && gesture.id === event.pointerId) {
      const scale = pixelScale(gesture.origin);
      setView(clampView({ ...gesture.origin, x:gesture.origin.x - (event.clientX - gesture.x) / scale, y:gesture.origin.y - (event.clientY - gesture.y) / scale }));
    } else if (gesture.type === 'pinch' && pointers.size >= 2) {
      const { distance, mid } = pinchState();
      const width = Math.max(12, Math.min(1000, gesture.origin.w * gesture.distance / distance));
      if (width >= 980) { setView({ x:0, y:0, w:1000, h:520 }); return; }
      // Keep the map point first under the fingers under their midpoint now.
      const scale = pixelScale(gesture.origin) * gesture.origin.w / width;
      const { bounds, anchor } = gesture;
      const cx = anchor.x - (mid.x - (bounds.left + bounds.width / 2)) / scale;
      const cy = anchor.y - (mid.y - (bounds.top + bounds.height / 2)) / scale;
      setView(viewAround(cx, cy, width));
    }
  });
  function endPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (!gesture) return;
    if (gesture.type === 'pan' || gesture.type === 'pinch') suppressClick = event.type !== 'pointercancel' || gesture.type === 'pinch';
    // Lifting one finger of a pinch ends the gesture; it does not turn into a pan.
    if (!pointers.size || gesture.type === 'pinch' || gesture.id === event.pointerId) {
      gesture = null;
      svg.classList.remove('is-dragging');
    }
  }
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);
  svg.addEventListener('lostpointercapture', event => { if (gesture?.type === 'pan' && gesture.id === event.pointerId) endPointer(event); });
  $('#zoom-in').addEventListener('click',() => setView(viewAround(view.x+view.w/2,view.y+view.h/2,Math.max(12,view.w*.72))));
  $('#zoom-out').addEventListener('click',() => {
    const width = Math.min(1000,view.w/ .72);
    setView(width >= 980 ? {x:0,y:0,w:1000,h:520} : viewAround(view.x+view.w/2,view.y+view.h/2,width));
  });
  $('#zoom-reset').addEventListener('click',resetView);
  window.addEventListener('resize',() => {
    // Crossing to the desktop width hands the map back to the board, even if
    // the media-query change event has not arrived yet.
    if (!mobileLayout.matches) closeMapPop();
    // Reframe the current view to the new aspect ratio without losing its centre.
    const centerX = view.x+view.w/2, centerY = view.y+view.h/2;
    setView(view.w === 1000 ? {x:0,y:0,w:1000,h:520} : viewAround(centerX,centerY,view.w));
    renderMarkers(); // Pixel scale also changes when the SVG itself is resized.
  });
  const menu = $('#collection-menu');
  const openMenu = () => { if (!menu.open) { menu.showModal(); const btn = $('#collection-menu-button'); if (btn) btn.setAttribute('aria-expanded','true'); } };
  menu.addEventListener('close', () => { const btn = $('#collection-menu-button'); if (btn) btn.setAttribute('aria-expanded','false'); });
  const menuBtn = $('#collection-menu-button');
  if (menuBtn) menuBtn.addEventListener('click', openMenu);
  const inlineBtn = $('#collection-inline');
  if (inlineBtn) inlineBtn.addEventListener('click', openMenu);
  $('#collection-menu-close').addEventListener('click', () => menu.close());
  document.querySelectorAll('.collection-choice').forEach(choice => {
    choice.addEventListener('click', () => { chooseCategory(choice.dataset.category); menu.close(); const b = $('#collection-menu-button'); if (b) b.focus(); });
  });
  document.querySelectorAll('.collection-pill').forEach(pill => {
    pill.addEventListener('click', () => chooseCategory(pill.dataset.category));
  });
  // Arrow keys move between the collection cards, as in any tab list.
  const pills = [...document.querySelectorAll('.collection-pill')];
  pills.forEach((pill, i) => pill.addEventListener('keydown', event => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const target = pills[(i + (event.key === 'ArrowRight' ? 1 : -1) + pills.length) % pills.length];
    target.focus();
    target.click();
  }));
  $('#region-controls').addEventListener('click',event => {
    const button = event.target.closest('button[data-region]');
    if (button) chooseRegion(button.dataset.region);
  });
  // A search result may belong to another layer, so the click follows the place
  // into its own tab before selecting it. The typed term survives the jump.
  function selectPlaceAnywhere(id, fromIndex = true) {
    const target = CATEGORY_ORDER.find(cat => catalogue[cat].some(place => place.id === id));
    if (!target) return;
    if (target !== category) {
      const term = query.trim();
      chooseCategory(target);
      if (term) { query = term; $('#place-search').value = term; renderDirectory(true); renderMap(); }
    }
    selectPlace(id,true,fromIndex);
  }
  list.addEventListener('click',event => {
    const addButton = event.target.closest('button[data-add-city]');
    if (addButton) { openAddCity(addButton.dataset.addCity); return; }
    const button = event.target.closest('button[data-place]');
    if (button) selectPlaceAnywhere(button.dataset.place);
  });
  $('#place-search').addEventListener('input',event => { query=event.target.value; renderDirectory(true); });
  function renderListFilters() {
    const list = nextStops();
    const nextButton = $('#next-filter');
    nextButton.hidden = !signedIn() || !account;
    if (nextButton.hidden && listFilter === 'next') listFilter = '';
    $('#next-count').textContent = `${list.length}/${account?.nextMax || 10}`;
    $('#visited-filter').setAttribute('aria-pressed', String(listFilter === 'stamped'));
    nextButton.setAttribute('aria-pressed', String(listFilter === 'next'));
  }
  function setListFilter(next) {
    listFilter = listFilter === next ? '' : next;
    renderListFilters();
    renderMap();
    renderDirectory(true);
  }
  $('#visited-filter').addEventListener('click', () => setListFilter('stamped'));
  $('#next-filter').addEventListener('click', () => setListFilter('next'));
  // Add or drop the open place from 下一站 (at most ten).
  function renderNextToggle(place) {
    const button = $('#next-toggle');
    button.hidden = !account || !editable() || !place;
    if (button.hidden) return;
    const listed = isNext(place);
    const full = !listed && nextStops().length >= (account.nextMax || 10);
    button.setAttribute('aria-pressed', String(listed));
    button.disabled = full;
    button.textContent = listed ? '✓ 在下一站' : full ? `下一站已滿（${account.nextMax || 10}）` : '＋ 加入下一站';
  }
  $('#next-toggle').addEventListener('click', () => {
    const place = selectedPlace();
    if (!place || !account || !editable()) return;
    const list = nextStops();
    account.setNextStops(list.includes(place.key) ? list.filter(key => key !== place.key) : [...list, place.key]);
  });
  function refreshNext() {
    renderListFilters();
    renderNextToggle(selectedPlace());
    renderMap();
    renderDirectory();
  }
  // One custom picker; the hidden field holds the canonical YYYY-MM value.
  // Validate explicitly: hidden inputs do not participate in native validation.
  const datePicker = $('#date-stamp-picker');
  const datePickerToggle = $('#date-picker-toggle');
  const datePickerPanel = $('#date-picker-panel');
  const dateDialog = $('#date-dialog');
  let dateFlow = null;
  const dateValue = $('#visit-date-value');
  const dateYear = $('#date-year');
  const dateMonths = $('#date-months');
  const dateAction = $('#date-picker-action');
  const currentYear = Number(today.slice(0, 4));
  dateYear.max = currentYear;
  let pickerYear = currentYear;
  const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  function renderDateValue() {
    const valid = validDate(dateInput.value);
    const [year, month] = dateInput.value.split('-');
    dateValue.textContent = !valid ? 'Pick a month' : month ? `${MONTH_NAMES[Number(month) - 1].slice(0, 3)} ${Number(year)}` : `${Number(year)} · month unknown`;
    dateAction.textContent = valid ? 'Change' : 'Pick';
    datePickerToggle.setAttribute('aria-invalid', String(!valid));
    return valid;
  }
  renderDateValue();
  function renderDatePicker() {
    // Months this traveller already stamped here cannot be picked twice; the
    // stamp being re-dated keeps its own month.
    const place = selectedPlace();
    const taken = new Set(place ? ownVisits(place) : []);
    if (justStamped?.key === place?.key) taken.delete(justStamped.month);
    dateYear.value = pickerYear;
    $('#date-year-prev').disabled = pickerYear <= 1;
    $('#date-year-next').disabled = pickerYear >= currentYear;
    for (let month = 1; month <= 12; month++) {
      const value = `${String(pickerYear).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
      // Keep the buttons stable when a year edit commits during Tab navigation.
      let button = dateMonths.children[month - 1];
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.textContent = MONTH_NAMES[month - 1].slice(0, 3);
        dateMonths.append(button);
      }
      button.dataset.month = value;
      button.disabled = value > today || taken.has(value);
      button.setAttribute('aria-label', `${MONTH_NAMES[month - 1]} ${pickerYear}`);
      button.setAttribute('aria-pressed', String(dateInput.value === value));
    }
    let unknown = dateMonths.children[12];
    if (!unknown) {
      unknown = document.createElement('button');
      unknown.type = 'button';
      unknown.className = 'date-month-unknown';
      unknown.textContent = "Don't remember the month";
      dateMonths.append(unknown);
    }
    unknown.dataset.month = String(pickerYear).padStart(4, '0');
    unknown.disabled = taken.has(unknown.dataset.month);
    unknown.setAttribute('aria-label', `${pickerYear}, don't remember the month`);
    unknown.setAttribute('aria-pressed', String(dateInput.value === unknown.dataset.month));
  }
  function closeDatePicker(returnFocus = false) {
    if (dateDialog.open) return;
    datePickerPanel.hidden = true;
    datePickerToggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) datePickerToggle.focus({preventScroll:true});
  }
  datePickerToggle.addEventListener('click', () => {
    if (!datePickerPanel.hidden) { closeDatePicker(); return; }
    pickerYear = validDate(dateInput.value) ? Number(dateInput.value.slice(0, 4)) : currentYear;
    renderDatePicker();
    datePickerPanel.hidden = false;
    datePickerToggle.setAttribute('aria-expanded', 'true');
    // Focus a month, not the year input, so opening never summons a phone keyboard.
    (dateMonths.querySelector('[aria-pressed="true"]:not(:disabled)') || dateMonths.querySelector('button:not(:disabled)')).focus();
  });
  $('#date-year-prev').addEventListener('click', () => { if (pickerYear > 1) { pickerYear--; renderDatePicker(); } });
  $('#date-year-next').addEventListener('click', () => { if (pickerYear < currentYear) { pickerYear++; renderDatePicker(); } });
  dateYear.addEventListener('change', () => {
    const year = Number(dateYear.value);
    if (Number.isInteger(year) && year >= 1 && year <= currentYear) pickerYear = year;
    renderDatePicker();
  });
  dateMonths.addEventListener('click', event => {
    const button = event.target.closest('button[data-month]');
    if (!button || button.disabled) return;
    if (dateFlow) { chooseFlowMonth(button.dataset.month); return; }
    closeDatePicker(true);
    dateInput.value = button.dataset.month;
    dateInput.dispatchEvent(new Event('change', {bubbles:true}));
  });
  document.addEventListener('click', event => { if (!datePicker.contains(event.target)) closeDatePicker(); });
  // Close after keyboard navigation, not during pointer-induced blur: shrinking
  // the mobile postcard before pointerup could turn an inside click into a backdrop click.
  document.addEventListener('keyup', event => {
    if (event.key === 'Tab' && !datePicker.contains(document.activeElement)) closeDatePicker();
  });
  datePicker.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !datePickerPanel.hidden && !dateDialog.open) { event.preventDefault(); event.stopPropagation(); closeDatePicker(true); }
  });
  dateInput.addEventListener('change',() => {
    const valid = renderDateValue();
    if (!datePickerPanel.hidden) { pickerYear = valid ? Number(dateInput.value.slice(0, 4)) : currentYear; renderDatePicker(); }
    companionDraft.clear();
    if (!visitsOf(selectedPlace()).length) $('#stamp-face-date').textContent = printedDate(valid ? dateInput.value : '');
    // A stored month carries its own companions; a new month starts empty.
    if (cloudMode() && signedIn()) renderCompanionControls(selectedPlace());
  });
  function stampSucceeded() {
    const face = $('#stamp-face');
    face.classList.remove('fresh');
    void face.offsetWidth;
    face.classList.add('fresh');
    face.addEventListener('animationend', () => face.classList.remove('fresh'),{once:true});
    if (!reducedMotion()) navigator.vibrate?.(12);
    // The freshly coloured shape behind the sheet gives a short ink flash.
    const id = selectedPlace()?.id;
    const shape = id && svg.querySelector(`.map-country[data-id="${cssId(id)}"],.map-us-state[data-id="${cssId(id)}"],.map-jp-prefecture[data-id="${cssId(id)}"],.map-point[data-id="${cssId(id)}"]`);
    if (shape) {
      shape.classList.remove('ink-flash');
      void shape.getBoundingClientRect();
      shape.classList.add('ink-flash');
      shape.addEventListener('animationend', () => shape.classList.remove('ink-flash'), { once:true });
    }
  }
  // One stamp at a time: the queued write keeps a fixed record, and the month
  // check keeps a double tap from producing two stamps.
  let stamping = false;
  let syncNotice = null;
  function stampMonth(place, date) {
    const stamps = ownVisits(place);
    if (!validDate(date) || stamps.includes(date)) return false;
    justStamped = { key:place.key, month:date };
    // A stop you have now stamped is no longer ahead of you.
    if (isNext(place)) account.setNextStops(nextStops().filter(key => key !== place.key));
    const companions = activeCompanionIds();
    if (!cloudMode()) {
      data.visits[place.key] = [...stamps,date].sort();
      const saved = saveState();
      refreshAfterStamp(saved ? `已蓋章 · ${printedDate(date)}` : '無法儲存；請匯出備份。','success');
      stampSucceeded();
      return true;
    }
    stamping = true;
    const button = $('#stamp-button');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const release = () => { stamping = false; button.disabled = false; button.removeAttribute('aria-busy'); };
    const pending = { id:`pending-${Date.now()}`, userId:atlasAccount.user.id, placeKey:place.key, month:date, companions, pending:true };
    atlasAccount.rows.push(pending);
    optimisticRows.set(`${pending.userId}|${pending.placeKey}|${pending.month}`, pending);
    companionDraft.clear();
    syncNotice = { key:place.key, month:date };
    refreshAfterStamp(companions.length ? `已蓋章 · ${printedDate(date)}，與 ${companionNames(companions).join('、')} 同行；正在同步。` : `已蓋章 · ${printedDate(date)}；正在同步。`,'success');
    stampSucceeded();
    Promise.resolve(account?.upsertStamp({ placeKey:place.key, month:date, companions })).then(release, release);
    return true;
  }
  // Stamp first, details after: the stamp lands at once in the carried-over
  // month, then a pop-up asks for the month and, after it, the companions;
  // either step can be skipped. If that month is already stamped here (or is
  // not valid) the month comes first, and picking one makes the stamp.
  $('#stamp-button').addEventListener('click', () => {
    if (!editable()) {openAccountDialog('登入後才能蓋章。');return;}
    if (stamping) return;
    const place = selectedPlace();
    if (stampMonth(place, dateInput.value)) openDateStep('move');
    else { justStamped = null; openDateStep('pick'); }
  });
  function openDateStep(mode) {
    dateFlow = mode;
    $('#date-skip').textContent = mode === 'pick' ? '取消' : '跳過';
    pickerYear = validDate(dateInput.value) ? Number(dateInput.value.slice(0, 4)) : currentYear;
    renderDatePicker();
    datePickerPanel.hidden = false;
    if (!dateDialog.open) dateDialog.showModal();
    (dateMonths.querySelector('[aria-pressed="true"]:not(:disabled)') || dateMonths.querySelector('button:not(:disabled)'))?.focus();
  }
  function chooseFlowMonth(month) {
    const place = selectedPlace();
    if (dateFlow === 'move') moveStamp(month);
    else {
      dateInput.value = month;
      dateInput.dispatchEvent(new Event('change', {bubbles:true}));
      if (!stampMonth(place, month)) return;
    }
    nextAfterDate();
  }
  // Companions come second, and only when there is someone to tag.
  function nextAfterDate() {
    dateFlow = null;
    dateDialog.close();
    const others = cloudMode() && signedIn() && [...atlasAccount.profiles.values()].some(profile => profile.id !== atlasAccount.user?.id && profile.discoverable !== false);
    if (justStamped && others) openCompanionDialog(true);
  }
  $('#date-skip').addEventListener('click', () => {
    if (dateFlow === 'move') { nextAfterDate(); return; }
    dateFlow = null;
    dateDialog.close();
  });
  $('#date-dialog-close').addEventListener('click', () => dateDialog.close());
  dateDialog.addEventListener('close', () => { dateFlow = null; datePickerPanel.hidden = true; });
  dateDialog.addEventListener('click', event => { if (event.target === dateDialog) dateDialog.close(); });
  // Re-date the stamp this panel just made: one record moves to the new month
  // with its companions, so it never turns into two stamps.
  function moveStamp(month) {
    const place = selectedPlace();
    const from = justStamped?.month;
    if (!place || !from || month === from) return;
    if (!validDate(month)) {showMessage('請選擇有效月份（不能晚於本月）。','error');return;}
    if (!editable()) {openAccountDialog('登入後才能修改戳章。');return;}
    if (ownVisits(place).includes(month)) {showMessage('這個月已蓋過章。','error');return;}
    justStamped = { key:place.key, month };
    dateInput.value = month;
    renderDateValue();
    if (!cloudMode()) {
      data.visits[place.key] = [...ownVisits(place).filter(d => d !== from), month].sort();
      const saved = saveState();
      refreshAfterStamp(saved ? `已蓋章 · ${printedDate(month)}` : '無法儲存；請匯出備份。', 'success');
      return;
    }
    const companions = companionsFor(place, from);
    const id = myStampId(place, from);
    const me = atlasAccount.user.id;
    atlasAccount.rows = atlasAccount.rows.filter(row => !(row.userId === me && row.placeKey === place.key && row.month === from));
    optimisticRows.delete(`${me}|${place.key}|${from}`);
    const pending = { id:`pending-${Date.now()}`, userId:me, placeKey:place.key, month, companions, pending:true };
    atlasAccount.rows.push(pending);
    optimisticRows.set(`${me}|${place.key}|${month}`, pending);
    syncNotice = { key:place.key, month };
    refreshAfterStamp(`已蓋章 · ${printedDate(month)}；正在同步。`, 'success');
    account?.deleteStamp({ id, placeKey:place.key, month:from });
    account?.upsertStamp({ placeKey:place.key, month, companions });
  }
  $('#history-list').addEventListener('click',event => {
    const retry = event.target.closest('button[data-retry]');
    if (retry) {
      showMessage('正在重新同步…');
      account?.retry?.();
      return;
    }
    const button = event.target.closest('button[data-date]');
    if (!button) return;
    const place = selectedPlace(), date = button.dataset.date;
    if (!editable()) {openAccountDialog('登入後才能修改戳章。');return;}
    // Removal is one click from the record; ask first so a stray tap on × does
    // not cost a stamp. Cancelling changes nothing, locally or in the cloud.
    if (!confirm(`要移除「${place.zh}」${printedDate(date)} 的戳章嗎？`)) return;
    if (cloudMode()) {
      const id = myStampId(place, date);
      atlasAccount.rows = atlasAccount.rows.filter(row => !(row.userId === atlasAccount.user?.id && row.placeKey === place.key && row.month === date));
      optimisticRows.delete(`${atlasAccount.user?.id}|${place.key}|${date}`);
      refreshAfterStamp(`已移除 ${printedDate(date)} 的戳章。`);
      account?.deleteStamp({ id, placeKey:place.key, month:date });
      return;
    }
    const remaining = visitsOf(place).filter(d => d !== date);
    if (remaining.length) data.visits[place.key] = remaining;
    else delete data.visits[place.key];
    const saved = saveState();
    refreshAfterStamp(saved ? `已移除 ${printedDate(date)} 的戳章。` : '無法儲存；請匯出備份。');
  });

  // A small, optional supplement to the editorial cities index.
  const cityDialog = $('#city-dialog');
  const countrySelect = $('#city-country');
  [...countryByIso.values()].sort((a,b) => collator.compare(a.zh,b.zh)).forEach(c => {
    const option = makeElement('option','',`${c.zh} · ${c.en}`);
    option.value = c.iso;
    countrySelect.append(option);
  });
  // One entry point for the directory button and for a search that found
  // nothing; a searched name is carried into the form so it is not retyped.
  function openAddCity(prefill = '') {
    if (!editable()) { openAccountDialog('登入後才能新增城市。'); return; }
    $('#city-form').reset();
    $('#city-error').textContent = '';
    countrySelect.value = 'TW';
    if (prefill) $('#city-name').value = prefill;
    cityDialog.showModal();
    if (prefill) countrySelect.focus(); else $('#city-name').focus();
  }
  $('#add-city').addEventListener('click',() => openAddCity());
  $('#city-cancel').addEventListener('click',() => cityDialog.close());
  cityDialog.addEventListener('click',event => { if (event.target === cityDialog) cityDialog.close(); });
  $('#city-form').addEventListener('submit',event => {
    event.preventDefault();
    const name = $('#city-name').value.trim();
    const iso = countrySelect.value;
    const latText = $('#city-lat').value.trim(), lonText = $('#city-lon').value.trim();
    const error = $('#city-error');
    if (!name || !countryByIso.has(iso)) {error.textContent = '請填入城市名稱與國家或地區。';return;}
    if (!!latText !== !!lonText) {error.textContent = '緯度和經度要一起填寫，或都留空。';return;}
    if (catalogue.cities.some(city => city.iso === iso && city.en.toLocaleLowerCase() === name.toLocaleLowerCase())) {error.textContent = '清單裡已經有這座城市了，直接搜尋它吧。';return;}
    const raw = normalizedCustom({ id:`custom-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`, en:name, iso, lat:latText ? Number(latText) : null, lon:lonText ? Number(lonText) : null });
    if (!raw) {error.textContent = '座標不正確，緯度需在 -90～90、經度需在 -180～180。';return;}
    data.customCities.push(raw);
    const added = cityFromCustom(raw);
    catalogue.cities.push(added);
    colourCustom(added);
    saveState();
    if (cloudMode() && signedIn()) {
      atlasAccount.cities.push({ id:raw.id, userId:atlasAccount.user.id, en:raw.en, iso:raw.iso, lat:raw.lat, lon:raw.lon });
      account?.upsertCity(raw);
    }
    cityDialog.close();
    region = 'all';query = '';$('#place-search').value = '';
    selectedByCategory.cities = raw.id;
    updateCategoryUI();renderRegions();renderDetail();(mobileLayout.matches ? focusPlace : revealPlace)(selectedPlace());renderMap();renderDirectory(true);
    showMessage('城市已加入；選月份蓋章。','success');
    if (mobileLayout.matches) { openMapPop(); focusPlace(selectedPlace()); openMobileStamp(); pinPlace(selectedPlace()); revealListRow(); }
    else $('.stamp-panel').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',block:'start'});
  });
  $('#delete-city').addEventListener('click',() => {
    const place = selectedPlace();
    if (!place.custom || !confirm(`要移除「${place.en}」及這座城市的所有戳章嗎？`)) return;
    data.customCities = data.customCities.filter(city => city.id !== place.id);
    catalogue.cities = catalogue.cities.filter(city => city.id !== place.id);
    delete data.visits[place.key];
    selectedByCategory.cities = CATEGORIES.cities.initial;
    saveState();
    updateCategoryUI();renderRegions();renderDetail();resetView();renderMap();renderDirectory(true);
    showMessage('已移除這座自訂城市。');
  });

  $('#export-stamps').addEventListener('click',() => {
    // In cloud mode the backup holds this traveller's own records only, never
    // whatever the previous person left in this browser.
    const visits = ownVisitMap();
    const customCities = cloudMode()
      ? atlasAccount.cities.filter(city => city.userId === atlasAccount.user?.id)
        .map(city => ({ id:city.id, en:city.en, iso:city.iso, lat:city.lat, lon:city.lon }))
      : data.customCities;
    const payload = {version:1, exportedAt:new Date().toISOString(), visits, customCities};
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const link = makeElement('a');
    link.href=url;link.download=`eva-travel-stamps-${today}.json`;
    document.body.append(link);link.click();link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
    $('#backup-feedback').textContent = '備份已下載。請妥善保存這份戳章紀錄。';
  });
  $('#import-stamps').addEventListener('change',async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!editable()) {event.target.value='';openAccountDialog('登入後才能匯入備份。');return;}
    try {
      if (file.size > 2_000_000) throw new Error('備份檔案過大（上限 2 MB）。');
      const raw = JSON.parse(await file.text());
      if (raw?.version !== 1 || !raw.visits || !Array.isArray(raw.customCities)) throw new Error('不是這張地圖的戳章備份，或版本不相容。');
      const incoming = cleanState(raw);
      const existingIds = new Set(data.customCities.map(city => city.id));
      incoming.customCities.forEach(city => {if (!existingIds.has(city.id)) {data.customCities.push(city);const added = cityFromCustom(city);catalogue.cities.push(added);colourCustom(added);}});
      for (const [key,dates] of Object.entries(incoming.visits)) data.visits[key] = [...new Set([...(data.visits[key] || []),...dates])].sort();
      const saved = saveState();
      const imported = Object.values(incoming.visits).reduce((sum,dates)=>sum+dates.length,0);
      if (cloudMode() && signedIn()) {
        for (const city of incoming.customCities) {
          if (atlasAccount.cities.some(existing => existing.id === city.id)) continue;
          atlasAccount.cities.push({ id:city.id, userId:atlasAccount.user.id, ...city });
          account?.upsertCity(city);
        }
        for (const [placeKey, months] of Object.entries(incoming.visits)) for (const month of months) {
          if (atlasAccount.rows.some(row => row.userId === atlasAccount.user.id && row.placeKey === placeKey && row.month === month)) continue;
          atlasAccount.rows.push({ id:`pending-${month}-${placeKey}`, userId:atlasAccount.user.id, placeKey, month, companions:[], pending:true });
          account?.upsertStamp({ placeKey, month, companions:[] });
        }
      }
      updateCategoryUI();renderRegions();renderDetail();renderMap();renderDirectory();
      const savedNote = cloudMode() ? `備份已匯入並與雲端紀錄合併（${imported} 枚戳章）。` : (saved ? `備份已匯入並與原有紀錄合併（${imported} 枚戳章）。` : '匯入完成，但無法儲存；請另存備份。');
      $('#backup-feedback').textContent = savedNote;
    } catch (error) { $('#backup-feedback').textContent = `匯入失敗：${error.message}`; }
    finally { event.target.value = ''; }
  });

  // ---------- accounts, companions, and cross-device sync ----------
  const accountDialog = $('#account-dialog');
  const companionDialog = $('#companion-dialog');
  const accountMenu = $('#account-menu');
  const accountMenuButton = $('#account-menu-button');

  let verificationAddress = '';
  // `autoComplete` is true when the invite was already accepted, so the link
  // alone finishes the account; older projects still need the second form.
  let verificationAuto = true;
  function showEmailVerification(email, autoComplete = verificationAuto) {
    verificationAddress = String(email || verificationAddress || '').trim();
    verificationAuto = autoComplete !== false;
    $('#verification-step-two').textContent = verificationAuto
      ? '連結會帶你回到這裡，自動完成建立並登入。'
      : '回到這裡，重新輸入個人密碼與邀請碼。';
    $('#local-signin').hidden = true;
    $('#code-signin').hidden = true;
    $('#account-demo').hidden = true;
    $('#email-verification').hidden = false;
    $('#account-sync-note').hidden = true;
    $('#account-dialog-title').textContent = '驗證電子郵件';
    $('#verification-email').textContent = verificationAddress;
    $('#verification-feedback').textContent = '';
    $('#account-error').textContent = '';
    $('#account-status').hidden = true;
    if (!accountDialog.open) accountDialog.showModal();
    setTimeout(() => $('#verification-continue')?.focus(), 0);
  }
  function openAccountDialog(message = '', view = 'login') {
    const cloud = atlasAccount.mode === 'cloud';
    const local = atlasAccount.mode === 'local';
    const creating = cloud && view === 'create';
    const gate = Boolean(account?.localGateAvailable?.());
    $('#email-verification').hidden = true;
    $('#verification-feedback').textContent = '';
    const localBlock = $('#local-signin');
    if (localBlock) localBlock.hidden = !(local && gate);
    // Open returning-user login by default; registration and a password reset
    // each have their own view.
    const codeBlock = $('#code-signin');
    if (codeBlock) codeBlock.hidden = !cloud;
    if (cloud) setAccountView(view);
    if (cloud && $('#traveller-name') && !$('#traveller-name').value) {
      $('#traveller-name').value = account?.lastTravellerName?.() || '';
    }
    if ($('#account-demo')) $('#account-demo').hidden = atlasAccount.mode !== 'demo';
    if ($('#account-dialog-title')) $('#account-dialog-title').textContent = view === 'reset' ? '重設密碼' : creating ? '建立帳號' : '登入';
    if ($('#account-sync-note')) {
      $('#account-sync-note').textContent = '設定新密碼後，就能用新密碼登入。';
      $('#account-sync-note').hidden = view !== 'reset';
    }
    $('#account-error').textContent = message;
    $('#account-status').hidden = true;
    // Only explain the missing sign-in method when nothing more specific happened.
    if (local && !gate && !message) {
      $('#account-error').textContent = '目前還不能登入，請向網站擁有者取得登入方式。';
    }
    if (!accountDialog.open) accountDialog.showModal();
    if (cloud) setTimeout(() => $(view === 'reset' || creating ? '#account-password' : '#account-email')?.focus(), 0);
    else if (local && gate) setTimeout(() => $('#passphrase')?.focus(), 0);
  }
  function showRegistrationCompletion(email) {
    openAccountDialog('', 'create');
    if (email) $('#account-email').value = String(email);
    $('#create-account-note').textContent = '開啟驗證連結後，請輸入個人密碼與邀請碼，完成帳號建立。';
  }
  // The two numbers the account menu shows at a glance: places and visits in
  // the signed-in traveller's own scope.
  function footprint() {
    if (!cloudMode()) {
      const entries = Object.values(data.visits || {}).filter(months => Array.isArray(months) && months.length);
      return { places:entries.length, visits:entries.reduce((total, months) => total + months.length, 0) };
    }
    if (!signedIn()) return { places:0, visits:0 };
    const mine = atlasAccount.rows.filter(row => row.userId === atlasAccount.user.id);
    return { places:new Set(mine.map(row => row.placeKey)).size, visits:new Set(mine.map(row => `${row.placeKey}|${row.month}`)).size };
  }
  function footprintText() {
    const { places, visits } = footprint();
    return places ? `${places} 個地點 · ${visits} 次到訪` : '還沒有戳章';
  }
  function closeAccountMenu() {
    accountMenu.hidden = true;
    accountMenuButton.setAttribute('aria-expanded', 'false');
  }
  function statusText() {
    if (atlasAccount.mode === 'demo') {
      return signedIn() ? '示範模式' : '訪客模式：登入後才能蓋章。';
    }
    if (!cloudMode()) {
      return signedIn()
        ? '已登入（本機通行碼）'
        : '訪客模式：登入後才能看到與蓋下戳章。';
    }
    if (!signedIn()) return '訪客模式：登入後才能看到與蓋下戳章。';
    const parts = [];
    const pending = atlasAccount.pending || 0;
    if (atlasAccount.connection === 'offline') parts.push('離線');
    else if (atlasAccount.connection === 'error') parts.push('連線異常，將自動重試');
    else if (pending) parts.push(`同步中（${pending} 筆待上傳）`);
    else parts.push('已同步');
    if (atlasAccount.realtime && atlasAccount.connection === 'online') parts.push('即時');
    if (atlasAccount.lastSyncAt && !pending) {
      const at = new Date(atlasAccount.lastSyncAt);
      parts.push(`${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')} 更新`);
    }
    return parts.join(' · ');
  }
  // Raw backend messages stay in the console for the owner; the page answers
  // in plain language.
  const STAMP_BUTTON_MARKUP = $('#stamp-button').innerHTML;
  function applyPermission() {
    const locked = !editable();
    const button = $('#stamp-button');
    button.classList.toggle('locked', locked);
    // The locked-looking button is still an enabled action: it opens login.
    button.removeAttribute('aria-disabled');
    button.title = locked ? '登入後才能蓋章' : '';
    // Restore the same stamp-shaped icon in both states (static markup only).
    if (button.dataset.locked !== String(locked)) {
      button.innerHTML = locked ? STAMP_BUTTON_MARKUP.replace('蓋下這一章', '登入後蓋章') : STAMP_BUTTON_MARKUP;
    }
    button.dataset.locked = String(locked);
    $('#stamp-feedback').classList.toggle('locked', locked);
  }
  function renderAccount() {
    const signin = $('#sign-in');
    const card = $('#account-card');
    const cloud = atlasAccount.mode === 'cloud';
    if (signedIn()) {
      signin.hidden = true;
      card.hidden = false;
      const user = atlasAccount.user;
      const avatar = $('#account-avatar');
      if (user.avatar) {
        avatar.src = user.avatar;
        avatar.alt = '';
        avatar.hidden = false;
        avatar.referrerPolicy = 'no-referrer';
        avatar.onerror = () => { avatar.hidden = true; };
      }
      else avatar.hidden = true;
      $('#account-name').textContent = user.name;
      accountMenuButton.setAttribute('aria-label', `${user.name}・帳號`);
      $('#account-summary-name').textContent = user.name;
      const emailNote = atlasAccount.mode === 'demo' ? '示範帳號'
        : atlasAccount.mode === 'local' ? '本機通行碼登入' : '';
      $('#account-summary-email').textContent = user.email || emailNote;
      $('#account-summary-email').hidden = !(user.email || emailNote);
      $('#account-footprint').textContent = footprintText();
      // The profile page needs the same demo flag to stay a local demonstration.
      $('#account-profile-link').href = atlasAccount.mode === 'demo' && new URLSearchParams(location.search).has('demo') ? './profile/?demo=1' : './profile/';
      $('#account-menu-status').textContent = statusText();
    } else {
      signin.hidden = false;
      signin.textContent = cloud ? '帳號登入' : '登入';
      card.hidden = true;
      closeAccountMenu();
    }
    $('#account-demo').hidden = atlasAccount.mode !== 'demo';
    renderDemoSwitch();
    applyPermission();
  }
  function refreshStatus() {
    if (signedIn()) {
      $('#account-menu-status').textContent = statusText();
      $('#account-footprint').textContent = footprintText();
    }
    if ($('#export-stamps')) $('#export-stamps').disabled = !editable();
    if ($('#import-stamps')) $('#import-stamps').disabled = !editable();
  }
  // A stamp is only called synced once the transport says nothing is waiting.
  function refreshSyncNotice() {
    if (!syncNotice) return;
    const place = selectedPlace();
    if (atlasAccount.connection === 'offline' || atlasAccount.connection === 'error') {
      if (atlasAccount.pending && place?.key === syncNotice.key) {
        showMessage('待同步；連線恢復後會自動重試。');
      }
      return;
    }
    if (atlasAccount.pending) return;
    const { key, month } = syncNotice;
    syncNotice = null;
    if (place?.key === key) showMessage(`已同步 ${printedDate(month)} 的戳章。`, 'success');
  }

  function refreshAll(message, type) {
    renderListFilters();
    updateCategoryUI();
    renderRegions();
    renderDetail();
    renderMap();
    renderDirectory();
    renderFriends();
    renderAccount();
    refreshStatus();
    if (message) showMessage(message, type);
  }

  // Rebuild the visible model from the account transport. Any number of patches
  // may be replayed; the result is identical because the store is a full snapshot.
  // Rows the page has drawn but the transport has not confirmed yet. They are
  // always this user's own, so folding them back in cannot leak anyone else's.
  const optimisticRows = new Map();
  function foldOptimistic(rows) {
    if (!signedIn()) { optimisticRows.clear(); return rows; }
    const me = atlasAccount.user.id;
    const seen = new Map(rows.map(row => [`${row.userId}|${row.placeKey}|${row.month}`, row]));
    for (const [key, row] of optimisticRows) {
      // A queued row that belongs to somebody else is a leftover from the
      // previous traveller in this browser and must never be drawn again.
      if (row.userId !== me) { optimisticRows.delete(key); continue; }
      const actual = seen.get(key);
      if (actual && actual.id && !String(actual.id).startsWith('pending-')) optimisticRows.delete(key);
      else if (!actual) seen.set(key, row);
    }
    return [...seen.values()].sort((a,b) => a.month.localeCompare(b.month));
  }
  let cachedCities = [];
  function applyAccount() {
    if (!account) return;
    atlasAccount.mode = account.mode;
    atlasAccount.rows = foldOptimistic(account.rows());
    atlasAccount.cities = account.cities();
    atlasAccount.profiles = account.profiles();
    // Custom cities are rebuilt from the editorial list every time, so a
    // transient empty snapshot can never erase the editorial index.
    const cities = BASE_CATALOGUE.cities.slice();
    const seen = new Set(cities.map(place => place.id));
    atlasAccount.cities.forEach(city => {
      if (seen.has(city.id)) return;
      seen.add(city.id);
      cities.push(cityFromCustom(city));
    });
    if (!cloudMode()) {
      data.customCities.forEach(city => {
        if (seen.has(city.id)) return;
        seen.add(city.id);
        cities.push(cityFromCustom(city));
      });
    } else {
      // Cities restored from this traveller's own offline snapshot.
      cachedCities.forEach(city => {
        if (seen.has(city.id)) return;
        seen.add(city.id);
        cities.push(cityFromCustom(city));
      });
    }
    catalogue.cities = cities;
    // Custom cities come and go with the traveller, so their tones are solved
    // again each time the list is rebuilt.
    colourCustomCities();
  }
  // Local records from before sign-in are uploaded once, then merged by month.
  function adoptLocalOnce() {
    if (!cloudMode() || !signedIn() || atlasAccount.mode !== 'cloud' || !account?.adoptLocal) return;
    const marker = ADOPTED_KEY(atlasAccount.user.id);
    try { if (localStorage.getItem(marker)) return; } catch { return; }
    const hasLocal = Object.keys(data.visits).length > 0 || data.customCities.length > 0;
    try { localStorage.setItem(marker, new Date().toISOString()); } catch { /* ignore */ }
    if (!hasLocal) return;
    account.adoptLocal({ visits:data.visits, customCities:data.customCities }).then(() => {
      data.visits = {};
      data.customCities = [];
      catalogue.cities = catalogue.cities.filter(place => !place.custom);
      saveState();
      $('#backup-feedback').textContent = '已把這個瀏覽器的舊戳章上傳到你的帳號。';
      applyAccount();
      refreshAll();
    });
  }
  // Remember a per-user snapshot so a phone reload without a network still shows stamps.
  function writeCache() {
    if (!cloudMode() || !signedIn() || !account?.writeCache) return;
    const visits = {};
    for (const row of atlasAccount.rows) {
      if (row.userId !== atlasAccount.user.id) continue;
      (visits[row.placeKey] ||= []).push(row.month);
    }
    for (const key of Object.keys(visits)) visits[key] = [...new Set(visits[key])].sort();
    const customCities = atlasAccount.cities.filter(city => city.userId === atlasAccount.user.id)
      .map(city => ({ id:city.id, en:city.en, iso:city.iso, lat:city.lat, lon:city.lon }));
    account.writeCache({ version:1, userId:atlasAccount.user.id, visits, customCities });
  }

  // A phone that reloads without a network still shows its own records: the
  // per-user snapshot is read only when it belongs to the traveller on screen.
  function seedCachedRows() {
    if (!cloudMode() || !signedIn() || atlasAccount.mode !== 'cloud') return;
    const snapshot = account?.cachedSnapshot?.();
    if (!snapshot || snapshot.userId !== atlasAccount.user.id) return;
    const known = new Set(atlasAccount.rows.map(row => `${row.userId}|${row.placeKey}|${row.month}`));
    const restored = [];
    for (const [placeKey, months] of Object.entries(snapshot.visits || {})) {
      if (!Array.isArray(months)) continue;
      for (const month of months) {
        if (typeof month !== 'string' || !normalizedMonth(month) || normalizedMonth(month) !== month) continue;
        const key = `${atlasAccount.user.id}|${placeKey}|${month}`;
        if (known.has(key)) continue;
        known.add(key);
        restored.push({ id:`cached-${placeKey}-${month}`, userId:atlasAccount.user.id, placeKey, month, companions:[], cached:true });
      }
    }
    const cityList = [];
    const cityIds = new Set(atlasAccount.cities.map(city => city.id));
    if (Array.isArray(snapshot.customCities)) for (const city of snapshot.customCities.slice(0, 500)) {
      const clean = normalizedCustom(city);
      if (!clean || cityIds.has(clean.id)) continue;
      cityIds.add(clean.id);
      cityList.push({ ...clean, userId:atlasAccount.user.id });
    }
    cachedCities = cityList;
    if (!restored.length) return;
    atlasAccount.rows = [...restored, ...atlasAccount.rows].sort((a,b) => a.month.localeCompare(b.month));
  }

  if (account) {
    atlasAccount.mode = account.mode;
    account.on('ready', () => {
      atlasAccount.ready = true;
      applyAccount();
      seedCachedRows();
      refreshAll();
    });
    account.on('auth', user => {
      const was = signedIn();
      const previousId = atlasAccount.user?.id || null;
      // Sync the transport's identity first: every helper below reads these.
      atlasAccount.mode = account.mode;
      atlasAccount.signedIn = Boolean(user);
      atlasAccount.user = user;
      atlasAccount.rows = account.rows();
      atlasAccount.cities = account.cities();
      atlasAccount.profiles = account.profiles();
      companionDraft.clear();
      syncNotice = null;
      // Nothing drawn for the previous traveller may survive the switch.
      if (previousId !== (user?.id || null)) {
        optimisticRows.clear();
        cachedCities = [];
        currentMessage = null;
        friendSelection = null;
      }
      if (!user) closeAccountMenu();
      if (was && !user) { atlasAccount.rows = []; atlasAccount.connection = 'online'; }
      applyAccount();
      refreshAll();
      if (user) {
        adoptLocalOnce();
        writeCache();
      }
    });
    account.on('rows', () => {
      atlasAccount.mode = account.mode;
      atlasAccount.signedIn = Boolean(account.user);
      atlasAccount.user = account.user || null;
      atlasAccount.rows = account.rows();
      atlasAccount.cities = account.cities();
      atlasAccount.profiles = account.profiles();
      applyAccount();
      refreshAll();
      writeCache();
    });
    account.on('cities', () => { applyAccount(); refreshAll(); });
    account.on('next', refreshNext);
    account.on('profiles', () => {
      atlasAccount.profiles = account.profiles();
      renderDetail();
      renderMap();
      renderDirectory();
      if (signedIn()) renderFriends();
      renderAccount();
    });
    account.on('verification-complete', ({ email }) => {
      atlasAccount.mode = account.mode;
      openAccountDialog();
      setAccountMode(true);
      if (email) $('#account-email').value = email;
      showAccountStatus('信箱已驗證！請輸入原本的密碼、顯示名稱與邀請碼，完成帳號建立。');
      setTimeout(() => $('#account-password')?.focus(), 80);
    });
    account.on('status', status => {
      atlasAccount.mode = status.mode;
      atlasAccount.connection = status.connection;
      atlasAccount.pending = status.pending;
      atlasAccount.realtime = status.realtime;
      atlasAccount.lastSyncAt = status.lastSyncAt;
      refreshStatus();
      // The per-stamp badge follows the transport, so it is redrawn with it.
      if (signedIn() && cloudMode()) renderDetail();
      refreshSyncNotice();
    });
    // The confirmation link finished the account: the traveller is signed in.
    account.on('signup-complete', ({ name } = {}) => {
      atlasAccount.mode = account.mode;
      if (accountDialog.open) accountDialog.close();
      refreshAll(`歡迎，${name || '旅人'}！帳號已建立，可以開始蓋章。`, 'success');
    });
    // An expired or already-used mail link: say so where the next step is.
    account.on('link-error', () => {
      atlasAccount.mode = account.mode;
      openAccountDialog('這個信件連結已失效或已經用過。請重新寄送一次，並打開最新的那封信。');
    });
    // A recovery link opens the same dialog on its reset view.
    account.on('recovery', () => {
      atlasAccount.mode = account.mode;
      openAccountDialog('', 'reset');
    });
    account.on('registration', detail => {
      atlasAccount.mode = account.mode;
      if (detail?.stage === 'complete') showRegistrationCompletion(detail.email);
      else if (detail?.stage === 'verify') showEmailVerification(detail.email);
    });
    account.on('error', message => {
      // For the owner, the raw detail is in the console; the page stays plain.
      if (message) console.warn('account transport error', message);
      const friendly = '同步暫時無法完成，請稍後再試。';
      $('#account-error').textContent = friendly;
      if (!accountDialog.open) $('#backup-feedback').textContent = friendly;
    });
  }

  $('#sign-in').addEventListener('click', () => openAccountDialog());
  $('#account-dialog-close').addEventListener('click', () => accountDialog.close());
  // A failed attempt must be impossible to miss: the message sits at the top of
  // the dialog and is scrolled into view, then focus returns to the field.
  function showAccountError(message, focusSelector, selectText = false) {
    const error = $('#account-error');
    error.textContent = message;
    error.scrollIntoView?.({ block:'nearest' });
    const field = focusSelector ? $(focusSelector) : null;
    field?.focus();
    if (selectText) field?.select?.();
  }
  function showAccountStatus(message) {
    const status = $('#account-status');
    status.textContent = message;
    status.hidden = !message;
    if (message) status.scrollIntoView?.({ block:'nearest' });
  }
  // Browser-only sign-in: the passphrase is checked against localGate in config.js.
  async function submitLocalPassphrase() {
    const input = $('#passphrase');
    $('#account-error').textContent = '';
    const result = await account?.localSignIn?.(input ? input.value : '');
    if (!result || result.ok !== true) {
      showAccountError(result?.reason || '無法登入。', '#passphrase', true);
      return;
    }
    if (input) input.value = '';
    accountDialog.close();
  }
  accountDialog.addEventListener('click', event => { if (event.target === accountDialog) accountDialog.close(); });
  // Login only collects personal credentials; creation also requires an invite.
  async function submitAccessCode() {
    if (atlasAccount.mode !== 'cloud' || $('#code-signin-submit')?.disabled) return;
    $('#account-error').textContent = '';
    showAccountStatus('');
    const submit = $('#code-signin-submit');
    const creating = $('#code-signin').dataset.mode === 'create';
    submit.disabled = true;
    $('#account-login').disabled = true;
    $('#account-create').disabled = true;
    $('#account-panel').setAttribute('aria-busy', 'true');
    submit.textContent = creating ? '建立中…' : '登入中…';
    let result;
    try {
      result = await account?.signIn?.({
        code: creating ? $('#access-code').value : undefined,
        name: creating ? $('#traveller-name').value : '',
        email: $('#account-email').value,
        password: $('#account-password').value,
        createAccount: creating
      });
    } catch {
      result = { ok:false, reason:'連線失敗，請稍後再試。' };
    } finally {
      submit.disabled = false;
      $('#account-login').disabled = false;
      $('#account-create').disabled = false;
      $('#account-panel').removeAttribute('aria-busy');
      submit.textContent = creating ? '建立帳號 ↗' : '登入 ↗';
    }
    // Keep a locally invalid form editable; clear the password after any
    // request actually reached Auth, regardless of success or failure.
    if (!result?.field) $('#account-password').value = '';
    if (result?.pendingVerification || result?.needsVerification) {
      // Neither secret is retained while waiting for email confirmation.
      $('#access-code').value = '';
      showEmailVerification(result.email || $('#account-email').value, result.pendingVerification ? result.autoComplete === true : verificationAuto);
      return;
    }
    if (!result || result.ok !== true) {
      showAccountError(result?.reason || '無法登入。', result?.field || (creating ? '#access-code' : '#account-password'));
      return;
    }
    $('#access-code').value = '';
    accountDialog.close();
  }
  // Three views share the same fields: returning-user login, account creation,
  // and the password reset a recovery link opens.
  let accountView = 'login';
  function setAccountView(view) {
    if ($('#code-signin-submit').disabled) return;
    if (!['login', 'create', 'reset'].includes(view)) view = 'login';
    const creating = view === 'create';
    const reset = view === 'reset';
    const changed = $('#code-signin').dataset.mode !== view;
    accountView = view;
    $('#code-signin').dataset.mode = view;
    const modes = $('.account-modes');
    if (modes) modes.hidden = reset;
    for (const [id, selected] of [['#account-login', view === 'login'], ['#account-create', creating]]) {
      $(id).setAttribute('aria-selected', String(selected));
      $(id).tabIndex = selected ? 0 : -1;
    }
    // A reset has no tabs, so the dialog title labels that view.
    $('#account-panel').setAttribute('aria-labelledby', reset ? 'account-dialog-title' : creating ? 'account-create' : 'account-login');
    $('#account-panel').setAttribute('role', reset ? 'group' : 'tabpanel');
    for (const id of ['#traveller-name', '#access-code']) {
      $(id).closest('label').hidden = !creating;
      $(id).disabled = !creating;
      $(id).required = creating;
    }
    $('#create-account-note').hidden = !creating;
    if (creating) $('#create-account-note').textContent = '送出後會收到驗證信；點擊信中的連結，再回來完成帳號建立。';
    // A reset only collects the new password: the address came from the link.
    const emailField = $('#account-email');
    if (emailField) {
      emailField.closest('label').hidden = reset;
      emailField.disabled = reset;
    }
    // Only returning-user login offers the reset entry.
    if ($('#account-forgot')) $('#account-forgot').hidden = !(atlasAccount.mode === 'cloud' && view === 'login');
    if (changed) {
      $('#account-password').value = '';
      $('#access-code').value = '';
    }
    if (changed) showAccountStatus('');
    $('#account-password').autocomplete = creating || reset ? 'new-password' : 'current-password';
    $('#account-dialog-title').textContent = reset ? '重設密碼' : creating ? '建立帳號' : '登入';
    $('#code-signin-submit').textContent = reset ? '更新密碼 ↗' : creating ? '建立帳號 ↗' : '登入 ↗';
    $('#account-error').textContent = '';
  }
  function setAccountMode(creating) { setAccountView(creating ? 'create' : 'login'); }
  $('#account-create')?.addEventListener('click', () => setAccountMode(true));
  $('#account-login')?.addEventListener('click', () => setAccountMode(false));
  // The confirmation mail is sent by the sign-in service; the page only asks
  // for the address and answers in plain language.
  $('#account-forgot')?.addEventListener('click', async () => {
    const button = $('#account-forgot');
    $('#account-error').textContent = '';
    showAccountStatus('');
    if (button) button.disabled = true;
    const result = await account?.requestPasswordReset?.($('#account-email').value);
    if (button) button.disabled = false;
    if (!result?.ok) {
      showAccountError(result?.reason === 'invalid_email' ? '請先填入電子郵件，再按「忘記密碼」。' : '目前無法寄出重設密碼的信，請稍後再試。', '#account-email');
      return;
    }
    // Success is not an error: it gets the green status, not the red alert.
    showAccountStatus('重設密碼的信已寄出；請到信箱打開連結，設定新密碼。');
  });
  async function submitNewPassword() {
    const submit = $('#code-signin-submit');
    const password = $('#account-password').value;
    $('#account-error').textContent = '';
    submit.disabled = true;
    $('#account-panel').setAttribute('aria-busy', 'true');
    let result;
    try { result = await account?.updatePassword?.(password); }
    catch { result = { ok:false }; }
    finally {
      submit.disabled = false;
      $('#account-panel').removeAttribute('aria-busy');
    }
    if (!result?.ok) {
      if (result?.reason === 'expired') {
        // The reset session is gone; only a new mail can help, so go to the
        // login view where 「忘記密碼？」 sends one.
        setAccountView('login');
        showAccountError('這個重設連結已失效。請填入電子郵件，按「忘記密碼？」重新寄送。', '#account-email');
        return;
      }
      const messages = {
        short:'密碼需超過 6 個字元。',
        same:'新密碼不能和目前的密碼相同，請換一組。',
        offline:'網路連線似乎有問題，請檢查網路後再試。'
      };
      showAccountError(messages[result?.reason] || '無法更新密碼，請稍後再試。', '#account-password');
      return;
    }
    $('#account-password').value = '';
    if (result.needsApproval) {
      setAccountView('create');
      if (result.email) $('#account-email').value = result.email;
      showAccountStatus('密碼已更新。請輸入新密碼、顯示名稱與邀請碼，完成帳號建立。');
      $('#account-password').focus();
      return;
    }
    accountDialog.close();
    applyAccount();
    refreshAll('密碼已更新，可以繼續使用這個地圖。', 'success');
  }
  accountDialog.addEventListener('close', () => {
    $('#account-password').value = '';
    $('#access-code').value = '';
  });
  // After confirming on another device, a plain login finishes the account.
  $('#verification-continue').addEventListener('click', () => {
    if (!verificationAuto) { showRegistrationCompletion(verificationAddress); return; }
    openAccountDialog('', 'login');
    if (verificationAddress) $('#account-email').value = verificationAddress;
    showAccountStatus('驗證完成後，輸入個人密碼即可登入。');
    setTimeout(() => $('#account-password')?.focus(), 0);
  });
  $('#verification-resend').addEventListener('click', async () => {
    const button = $('#verification-resend');
    const feedback = $('#verification-feedback');
    button.disabled = true;
    feedback.textContent = '正在重新寄送…';
    try {
      const result = await account?.resendVerification?.(verificationAddress);
      feedback.textContent = result?.reason || (result?.ok ? '如果信箱仍待驗證，驗證信已寄出。請查看收件匣與垃圾郵件。' : '暫時無法寄送，請稍後再試。');
    } catch {
      feedback.textContent = '暫時無法寄送，請稍後再試。';
    } finally {
      button.disabled = false;
    }
  });
  $('#account-form').addEventListener('submit', event => {
    event.preventDefault();
    if (atlasAccount.mode === 'cloud' && accountView === 'reset') submitNewPassword();
    else if (atlasAccount.mode === 'cloud') submitAccessCode();
    else if (atlasAccount.mode === 'local') submitLocalPassphrase();
  });
  $('.account-modes').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if ($('#code-signin-submit').disabled || accountView === 'reset') return;
    const creating = event.key === 'End' || (event.key !== 'Home' && $('#code-signin').dataset.mode !== 'create');
    setAccountMode(creating);
    $(creating ? '#account-create' : '#account-login').focus();
  });
  $('#account-demo').addEventListener('click', () => {
    account?.enterDemo('demo-eva');
    accountDialog.close();
  });
  // Only the local demo can pretend to be another person's account.
  function renderDemoSwitch() {
    const wrap = $('#demo-switch');
    const select = $('#demo-user');
    if (!wrap || !select) return;
    const isDemo = atlasAccount.mode === 'demo' && signedIn();
    wrap.hidden = !isDemo;
    if (!isDemo) return;
    const users = account?.demoUsers?.() || [];
    if (select.options.length !== users.length) {
      select.replaceChildren();
      users.forEach(user => {
        const option = makeElement('option', '', user.name);
        option.value = user.id;
        select.append(option);
      });
    }
    select.value = atlasAccount.user.id;
  }
  accountMenuButton.addEventListener('click', () => {
    const open = accountMenu.hidden;
    accountMenu.hidden = !open;
    accountMenuButton.setAttribute('aria-expanded', String(open));
    if (open) {
      $('#account-menu-status').textContent = statusText();
      $('#account-footprint').textContent = footprintText();
      keepMenuOnScreen();
    }
  });
  // The chip moves around between header layouts; keep the open menu inside
  // the viewport instead of letting it hang off either edge.
  function keepMenuOnScreen() {
    accountMenu.style.transform = '';
    const rect = accountMenu.getBoundingClientRect();
    const margin = 12;
    let shift = 0;
    if (rect.left < margin) shift = margin - rect.left;
    else if (rect.right > innerWidth - margin) shift = innerWidth - margin - rect.right;
    if (shift) accountMenu.style.transform = `translateX(${Math.round(shift)}px)`;
  }
  document.addEventListener('click', event => {
    if (accountMenu.hidden) return;
    if (!event.target.closest('#account-card')) closeAccountMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || accountMenu.hidden) return;
    closeAccountMenu();
    accountMenuButton.focus();
  });
  $('#sign-out').addEventListener('click', () => {
    closeAccountMenu();
    account?.signOut();
  });
  $('#demo-user').addEventListener('change', event => {
    account?.setDemoUser(event.target.value);
    friendSelection = null;
    closeAccountMenu();
  });
  // Companion picker: any signed-in traveller can be tagged.
  function openCompanionDialog(flow = false) {
    if (!signedIn()) { openAccountDialog('登入後才能標記旅伴。'); return; }
    $('#companion-skip').hidden = !flow;
    $('#companion-step').textContent = flow ? 'STEP 2 / 同行旅伴' : 'COMPANIONS / 同行旅伴';
    const container = $('#companion-options');
    container.replaceChildren();
    const place = selectedPlace();
    const ids = new Set(activeCompanionIds());
    const others = [...atlasAccount.profiles.values()].filter(profile => profile.id !== atlasAccount.user?.id && profile.discoverable !== false);
    if (!others.length) {
      const empty = makeElement('p', 'companion-empty', '目前沒有可標記的旅伴；其他旅人建立帳號並開放被標記後，就可以選擇。');
      container.append(empty);
    }
    others.sort((a,b) => collator.compare(a.name, b.name)).forEach(profile => {
      const label = makeElement('label', 'companion-option');
      const input = makeElement('input');
      input.type = 'checkbox';
      input.value = profile.id;
      input.checked = ids.has(profile.id);
      if (profile.avatar) {
        const image = makeElement('img');
        image.src = profile.avatar; image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer';
        label.append(input, image);
      } else label.append(input, makeElement('span', 'companion-initial', [...profile.name][0] || '旅'));
      label.append(makeElement('span', '', profile.name));
      container.append(label);
    });
    $('#companion-error').textContent = '';
    companionDialog.dataset.placeKey = place?.key || '';
    if (!companionDialog.open) companionDialog.showModal();
  }
  $('#companion-manage').addEventListener('click', () => openCompanionDialog());
  $('#companion-skip').addEventListener('click', () => companionDialog.close());
  $('#companion-cancel').addEventListener('click', () => companionDialog.close());
  companionDialog.addEventListener('click', event => { if (event.target === companionDialog) companionDialog.close(); });
  $('#companion-form').addEventListener('submit', event => {
    event.preventDefault();
    const place = selectedPlace();
    if (!place) return;
    const checked = [...$('#companion-options').querySelectorAll('input[type="checkbox"]:checked')].map(input => input.value);
    const month = dateInput.value;
    const stored = companionsFor(place, month);
    const recordId = myStampId(place, month);
    companionDraft.clear();
    companionDialog.close();
    if (recordId) {
      atlasAccount.rows = atlasAccount.rows.map(row => row.userId === atlasAccount.user?.id && row.placeKey === place.key && row.month === month ? { ...row, companions:checked } : row);
      account?.upsertStamp({ placeKey:place.key, month, companions:checked });
      refreshAfterStamp(checked.length ? `這趟旅程標記了 ${companionNames(checked).join('、')}。` : '已清除這趟旅程的旅伴。', 'success');
      return;
    }
    checked.forEach(id => companionDraft.set(id, true));
    renderCompanionControls(place);
    showMessage(checked.length ? `將與 ${companionNames(checked).join('、')} 同行；選好月份後蓋章。` : '選月份後蓋章。', 'success');
  });
  $('#companion-chips').addEventListener('click', event => {
    const button = event.target.closest('button[data-remove-companion]');
    if (!button) return;
    const place = selectedPlace();
    if (!place) return;
    const id = button.dataset.removeCompanion, month = dateInput.value;
    const recordId = myStampId(place, month);
    if (recordId) {
      const next = companionsFor(place, month).filter(person => person !== id);
      atlasAccount.rows = atlasAccount.rows.map(row => row.userId === atlasAccount.user?.id && row.placeKey === place.key && row.month === month ? { ...row, companions:next } : row);
      account?.upsertStamp({ placeKey:place.key, month, companions:next });
      refreshAfterStamp(`已從這趟旅程移除 ${personName(id)}。`);
      return;
    }
    companionDraft.delete(id);
    renderCompanionControls(place);
  });

  // Together: a trip counts only when one record names both travellers — I
  // tagged them, they tagged me, or a third traveller tagged us both. Two
  // people who stamped the same place in the same month without a tag were not
  // necessarily there together.
  function friendCandidates() {
    const ids = new Set([...atlasAccount.profiles.keys()]);
    atlasAccount.rows.forEach(row => { ids.add(row.userId); (row.companions || []).forEach(id => ids.add(id)); });
    ids.delete(atlasAccount.user?.id);
    return [...ids].map(id => ({ id, name:personName(id), avatar:atlasAccount.profiles.get(id)?.avatar || '' }))
      .sort((a,b) => collator.compare(a.name, b.name));
  }
  function sharedMoments(friendId) {
    if (!friendId || !signedIn()) return [];
    const me = atlasAccount.user.id;
    const places = new Map();
    CATEGORY_ORDER.forEach(cat => catalogue[cat].forEach(place => places.set(place.key, place)));
    const moments = new Map();
    for (const row of atlasAccount.rows) {
      const people = new Set([row.userId, ...(row.companions || [])]);
      if (!people.has(me) || !people.has(friendId)) continue;
      const key = `${row.placeKey}|${row.month}`;
      const entry = moments.get(key) || {
        placeKey:row.placeKey, month:row.month, byMe:false, byThem:false, companionOf:[], recordIds:[]
      };
      if (!entry.recordIds.includes(row.id)) entry.recordIds.push(row.id);
      if (row.userId === me) entry.byMe = true;
      if (row.userId === friendId) entry.byThem = true;
      // Somebody else's record that also names me: I may take my own tag off.
      if (row.userId !== me && (row.companions || []).includes(me)) entry.companionOf.push(row.id);
      moments.set(key, entry);
    }
    return [...moments.values()]
      .map(entry => ({ ...entry, name:places.get(entry.placeKey)?.zh || entry.placeKey, place:places.get(entry.placeKey) }))
      .sort((a,b) => b.month.localeCompare(a.month) || collator.compare(a.name, b.name));
  }
  // One place counts once however many months it was shared; each month is a visit.
  function sharedPlaceCount(friendId) {
    return new Set(sharedMoments(friendId).map(moment => moment.placeKey)).size;
  }
  function renderFriends() {
    const section = $('#friends-section');
    if (!section) return;
    const tabs = $('#friends-tabs');
    const listEl = $('#friends-list');
    const empty = $('#friends-empty');
    const candidates = friendCandidates();
    // Shared trips are stamps too, so a signed-out visitor never sees the section.
    section.hidden = !signedIn();
    if (!signedIn() || atlasAccount.mode === 'local') {
      tabs.replaceChildren();
      listEl.replaceChildren();
      $('#friends-shared').textContent = '0';
      empty.hidden = false;
      empty.textContent = atlasAccount.mode === 'local'
        ? '登入並連結雲端後，這裡會顯示你和朋友一起走過的地方。'
        : '登入後，標記過旅伴的旅程會出現在這裡。';
      return;
    }
    // Until you pick a tab, show whoever shares the most places with you.
    const chosen = candidates.some(person => person.id === friendSelection) ? friendSelection : (() => {
      const ranked = candidates.map(person => ({ id:person.id, shared:sharedPlaceCount(person.id) }))
        .sort((a,b) => b.shared - a.shared);
      return ranked[0]?.shared ? ranked[0].id : (candidates[0]?.id || null);
    })();
    tabs.replaceChildren();
    candidates.forEach(person => {
      const tab = makeElement('button');
      tab.type = 'button';
      tab.dataset.friend = person.id;
      tab.setAttribute('aria-selected', String(person.id === chosen));
      tab.setAttribute('role', 'tab');
      if (person.avatar) {
        const image = makeElement('img');
        image.src = person.avatar; image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer';
        tab.append(image);
      } else tab.append(makeElement('span', 'companion-initial', [...person.name][0] || '旅'));
      tab.append(makeElement('span', '', person.name));
      tabs.append(tab);
    });
    const moments = sharedMoments(chosen);
    const sharedPlaces = new Set(moments.map(moment => moment.placeKey));
    $('#friends-shared').textContent = String(sharedPlaces.size);
    const visitsNote = $('#friends-visits');
    if (visitsNote) visitsNote.textContent = `個共同去過的地點 · ${moments.length} 次到訪`;
    listEl.replaceChildren();
    moments.forEach(moment => {
      const item = makeElement('li');
      const button = makeElement('button', 'friends-place');
      button.type = 'button';
      button.append(makeElement('span', 'friends-place-name', moment.name));
      button.dataset.placeName = moment.name;
      if (moment.place) {
        button.addEventListener('click', () => {
          const cat = moment.place.category;
          if (cat && cat !== category) { chooseCategory(cat); }
          selectPlace(moment.place.id, true, true);
        });
      }
      if (moment.byThem && !moment.byMe) item.append(makeElement('span', 'friends-who', '對方紀錄'));
      const time = makeElement('time', '', printedDate(moment.month));
      time.dateTime = moment.month;
      item.append(button, time);
      // A tagged traveller may take their own tag off somebody else's record.
      if (moment.companionOf.length) {
        const leave = makeElement('button', 'friends-leave', '解除我的標記');
        leave.type = 'button';
        leave.dataset.leave = moment.companionOf[0];
        leave.setAttribute('aria-label', `解除你在${moment.name} ${printedDate(moment.month)} 紀錄的同行標記`);
        item.append(leave);
      }
      listEl.append(item);
    });
    empty.hidden = moments.length > 0;
    if (!moments.length) {
      empty.textContent = candidates.length
        ? '還沒有共同去過的地方。蓋章時標記旅伴，就會出現在這裡。'
        : '還沒有其他旅人。把這個頁面分享給朋友，登入後就能一起蓋章。';
    }
  }
  // Removing your own tag never touches the record owner's stamp or companions.
  async function leaveSharedTrip(id) {
    if (!id) return;
    if (!confirm('要解除你在這筆紀錄的同行標記嗎？對方的戳章與其他旅伴都不會改變。')) return;
    const note = $('#friends-feedback');
    const result = await account?.leaveStamp?.(id);
    if (result && result.ok === false) {
      if (note) { note.hidden = false; note.textContent = '目前無法解除這個標記，請稍後再試。'; }
      return;
    }
    if (note) { note.hidden = false; note.textContent = '已解除你在這筆紀錄的同行標記。'; }
    await account?.refresh?.();
    renderFriends();
  }
  $('#friends-list').addEventListener('click', event => {
    const leave = event.target.closest('button[data-leave]');
    if (leave) { event.preventDefault(); leaveSharedTrip(leave.dataset.leave); }
  });
  $('#friends-tabs').addEventListener('click', event => {
    const button = event.target.closest('button[data-friend]');
    if (!button) return;
    friendSelection = button.dataset.friend;
    renderFriends();
  });

  // The stamp book (book.js) is a separate view of the same records. It reads
  // them only through this handle, so the map and the book can never disagree.
  function regionName(place) {
    if (place.category === 'countries' || place.category === 'cities') return REGION_NAMES[place.region] || '其他地區';
    if (place.category === 'okinawa') return okinawa.regions[place.region]?.zh || '沖繩';
    if (place.category === 'na' && place.region === 'na-ca') return '加拿大';
    return CATEGORIES[place.category].regions.find(item => item.id === place.region)?.label || '其他';
  }
  window.TravelAtlasApp = {
    order:CATEGORY_ORDER,
    title:cat => CATEGORIES[cat]?.title || '',
    places:cat => catalogue[cat] || [],
    regionOrder:cat => [...CATEGORIES[cat].regions.filter(item => !['all', 'us', 'ca'].includes(item.id) && !item.group).map(item => item.label), ...(cat === 'na' ? ['加拿大'] : [])],
    regionName,
    visits:place => visitsOf(place),
    companions:(place, month) => companionNames(companionsFor(place, month)),
    signedIn,
    plate:plateMarkup,
    motifKind:place => window.TravelAtlasStampArt?.find(place)?.kind || '其他',
    kinds:() => window.TravelAtlasStampArt?.kinds || [],
    areaLabel,
    paint,
    flag:place => flagImage(place),
    printedDate,
    openPlace:key => {
      const target = CATEGORY_ORDER.find(cat => catalogue[cat].some(place => place.key === key));
      if (!target) return;
      if (target !== category) chooseCategory(target);
      selectPlace(catalogue[target].find(place => place.key === key).id, true, true);
    },
    signIn:() => openAccountDialog()
  };

  const requestedCategory = new URLSearchParams(location.search).get('category');
  chooseCategory(Object.hasOwn(CATEGORIES, requestedCategory) ? requestedCategory : 'countries');
  renderAccount();
  // On a signed-out visit, show the browser's own records while the cloud loads.
  if (account) account.init().then(() => {
    if (!signedIn()) { atlasAccount.mode = account.mode; refreshAll(); }
    else { applyAccount(); refreshAll(); writeCache(); }
    // The profile page sends signed-out visitors here to sign in.
    const params = new URLSearchParams(location.search);
    if (params.has('signin')) {
      params.delete('signin');
      const rest = params.toString();
      history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
      if (!signedIn() && !accountDialog.open) openAccountDialog();
    }
  });
})();
