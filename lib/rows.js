'use strict';

/**
 * The rows of the home screen and the lists of Discover, for both apps.
 *
 * Nuvio asks for the list of rows every time it starts, so there the rows themselves change: NUVIO
 * has places ('micro', 'because', 'explore' …) and home.js decides what stands in each.
 * Stremio keeps the names it got when the add-on was added, so STREMIO has names that stay true,
 * and only what is in them changes:
 *   list    a genre or micro-genre by its Albanian name (see LISTS in films.js), or a micro-genre's id
 *   genres  series: TMDB genre IDs, from the series that have Albanian subtitles
 */

const films = require('./films');
const micro = require('./micro');
const series = require('./series');
const titles = require('./titles');
const home = require('./home');
const discover = require('./discover');
const { clock } = require('./clock');
const { seriesFor } = require('./taste');

const { ALL, FILTERS, LENSES, SERIES_LISTS } = discover;
const HOUR = 60 * 60;
const DAY = 24 * HOUR;

const YOU = { type: 'movie', id: 'shqip-per-ty', name: 'Filma për ty', want: 'you' };
const YOU_SERIES = { type: 'series', id: 'shqip-per-ty', name: 'Seriale për ty', want: 'you' };
const TOP = { type: 'movie', id: 'shqip-top10', name: 'Top 10 filma sot', special: 'top' };
const TOP_SERIES = { type: 'series', id: 'shqip-top10', name: 'Top 10 seriale sot', special: 'top' };
const NEW = { type: 'movie', id: 'shqip-te-reja', name: 'Filma të rinj', special: 'new' };

/**
 * Nuvio's page, from the top. The IDs belong to the places, not to what is in them: Nuvio keeps the
 * order of rows by ID, and would put a row with a new ID at the bottom.
 */
const place = (type, id, want) => ({ type, id: `shqip-${id}`, want });
const NUVIO = [
  YOU,
  place('movie', 'r1', 'because'), TOP, place('movie', 'r2', 'micro'), YOU_SERIES, place('movie', 'r3', 'micro'), place('movie', 'r4', 'season'),
  NEW, place('series', 's1', 'because'), place('movie', 'r5', 'because'), place('movie', 'r6', 'explore'), TOP_SERIES,
  place('movie', 'r7', 'micro'), place('series', 's2', 'micro'), place('movie', 'r8', 'person'), place('movie', 'r9', 'micro'),
  place('series', 's3', 'micro'), place('movie', 'r10', 'micro'), place('movie', 'r11', 'explore'), place('series', 's4', 'micro'),
  place('movie', 'r12', 'because'), place('movie', 'r13', 'micro'), place('series', 's5', 'explore'), place('movie', 'r14', 'again'),
  place('movie', 'r15', 'micro'), place('series', 's6', 'micro'), place('movie', 'r16', 'explore'), place('movie', 'r17', 'micro'),
];

const movie = (id, list, name) => ({ type: 'movie', id: `shqip-${id}`, want: 'list', list: films.nameOfMicro(list) || list, name: name || films.nameOfMicro(list) || list });
const show = (id, name, genres, more) => ({ type: 'series', id: `shqip-${id}`, name, genres, ...more });
const STREMIO = [
  YOU,
  TOP,
  { type: 'movie', id: 'shqip-ngjashme', name: 'Të ngjashme me ato që pe', want: 'because' },
  NEW,
  YOU_SERIES,
  'because',
  { type: 'movie', id: 'shqip-zbulim', name: 'Zbulimi i ditës', want: 'micro' },
  movie('kryevepra', 'kryevepra'),
  movie('aksion', 'adr'),
  show('krim', 'Seriale krimi', [80]),
  { type: 'movie', id: 'shqip-tani', name: 'Zgjedhje për këtë orë', want: 'hour' },
  movie('mafia', 'mafia'),
  movie('vertete', 'true'),
  TOP_SERIES,
  movie('komedi', 'qesh'),
  movie('lufte', 'war'),
  { type: 'movie', id: 'shqip-ndryshe', name: 'Diçka ndryshe', want: 'explore' },
  movie('grabitje', 'heist'),
  movie('suspance', 'susthr'),
  show('komedi', 'Seriale komedi', [35]),
  movie('western', 'west'),
  movie('oscar', 'oscar'),
  show('aksion', 'Seriale aksion dhe aventurë', [10759]),
  movie('spiune', 'spy'),
  movie('perla', 'perla'),
  movie('prekese', 'emodr'),
  show('turke', 'Seriale turke', null, { lang: 'tr' }),
  movie('fantashkence', 'Fantashkencë', 'Filma fantashkencë'),
  movie('familje', 'familje'),
  show('fantazi', 'Seriale fantashkencë dhe fantazi', [10765]),
  movie('romantike', 'romcom'),
  movie('horror', 'scary'),
  movie('shqiptare', 'shqiptare'),
];
/** Rows of earlier versions: still answered, for add-ons that were added back then. */
const EARLIER = [movie('hakmarrje', 'reven'), movie('mbijetese', 'surv'), movie('mbreter', 'mediev'), movie('super', 'super'), movie('klasik', 'klasik')];
const FIXED = [...STREMIO.filter((x) => x !== 'because'), ...EARLIER];

const PLACES = { stremio: FIXED.filter((x) => x.type === 'movie' && x.want).concat(YOU_SERIES), nuvio: NUVIO.filter((x) => x.want) };

const DISCOVER = 'shqip-zhanre';
const SEARCH = 'shqip-kerko';
const SKIP = { name: 'skip' };

/**
 * Everything the apps ask for.
 *   mode  'stremio'; 'tv': Nuvio on a TV, which sends a row's `default` back, so that every page has
 *         addresses of its own and a name never stands above another page's films; 'app': other Nuvios
 *   page  what home.js decided (Nuvio); because: the films behind "Sepse të pëlqeu …" (Stremio)
 */
function catalogs({ mode, page, because = [], pageSize }) {
  const size = pageSize ? { pageSize } : {};
  const stremio = mode === 'stremio';
  const lists = [...films.LISTS.keys()].filter((name) => !stremio || !LEFT_OUT.has(name));
  const genre = (options) => ({ name: 'genre', isRequired: true, options });
  // Not on Nuvio's home screen: Stremio knows that from "isRequired".
  const quiet = stremio ? {} : { showInHome: false };
  const filters = (type) => (stremio ? Object.entries(FILTERS[type]).map(([name, options]) => ({ name, options: Object.keys(options) })) : []);
  const own = (type) => (stremio ? [] : LENSES[type].map((x) => ({ type, id: x.id, name: x.name, extra: [genre(discover.optionsOf(x, type)), SKIP], ...size, ...quiet })));
  const shows = [ALL, ...Object.keys(SERIES_LISTS).slice(1), ...(stremio ? [] : series.micros().all.filter((x) => x.tokens.length === 2).sort((a, b) => b.n - a.n).slice(0, 40).map((x) => x.name))];
  const finding = [
    { type: 'movie', id: DISCOVER, name: 'Zhanre', extra: [genre([ALL, ...lists]), ...filters('movie'), SKIP], ...size, ...quiet }, ...own('movie'),
    { type: 'series', id: DISCOVER, name: 'Zhanre', extra: [genre([...new Set(shows)]), ...filters('series'), SKIP], ...size, ...quiet }, ...own('series'),
    { type: 'movie', id: SEARCH, name: 'Filma', extra: [{ name: 'search', isRequired: true }] },
    { type: 'series', id: SEARCH, name: 'Seriale', extra: [{ name: 'search', isRequired: true }] },
  ];
  const plain = (row) => ({ type: row.type, id: row.id, name: row.name, extra: row.special === 'top' ? [] : [SKIP], ...size });
  if (stremio) {
    const named = because.map((f) => ({ type: 'movie', id: `shqip-sepse-${f.id}`, name: `Sepse të pëlqeu “${f.name}”`, extra: [], ...size }));
    return [...STREMIO.flatMap((row) => (row === 'because' ? named : plain(row))), ...finding];
  }
  const on = new Map(page.rows.map((row) => [row.type + row.id, row]));
  const visit = `${page.label}${page.times > 1 ? ` (${page.times})` : ''}`;
  const rows = NUVIO.flatMap((spot) => {
    if (!spot.want) return [plain(spot)];
    const row = on.get(spot.type + spot.id);
    if (!row) return [];
    const value = row.value || visit;
    const extra = mode === 'tv' ? [{ name: 'genre', isRequired: true, options: [value], default: value }, SKIP] : [SKIP];
    return [{ type: row.type, id: row.id, name: row.name, extra, ...size }];
  });
  // Nuvio's Discover opens with the first catalogue, and its home screen follows this order.
  return [...finding, ...rows];
}
/**
 * Stremio takes at most 8 KB of description from an add-on. These are left out of its genres:
 * what is a filter there, and what is close to another one in the list.
 */
const LEFT_OUT = new Set([
  ...films.MICRO.filter((m) => m.k === 'q' || m.k === 'or' || m.s).map((m) => m.n), ...['te90', 'te80', 'shkurt', 'perla'].map((id) => films.SPECIAL[id][0]),
  ...['truedr', 'heart', 'wedd', 'dance', 'spinsp', 'sweet', 'food', 'hack', 'mindsf', 'road', 'army', 'anicom', 'famdr', 'under', 'conman', 'suphr', 'grit', 'feel', 'imag', 'monst'].map(films.nameOfMicro),
]);

// --- What is in a row ---

const client = (config, mode) => `${config.text}:${mode}`;
/** His page now. `open`: the app asks for its rows, so they may be other ones than last time. */
const pageOf = (config, mode, me, open = false) => home.pageOf(client(config, mode), mode === 'stremio' ? PLACES.stremio : PLACES.nuvio, me, { open, named: mode !== 'stremio' });

/** Until the next part of the day, but never so short that a sleeping server is asked all the time. */
const untilNext = () => Math.max(HOUR, Math.min(6 * HOUR, clock().left));
const sortBy = (list, f) => list.map((x) => [x, f(x)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);

async function seriesList({ genres, lang }) {
  const all = await titles.seriesWithSubs();
  const names = (genres || []).map((g) => titles.GENRES[g]);
  const first = all.filter((x) => (!lang || x.lang === lang) && names.every((n) => x.genres.includes(n)));
  if (!lang) return { list: first, whole: all.length > 0 };
  // Series in one language: the ones with Albanian subtitles first, then the best known of the others.
  const params = { with_original_language: lang, 'vote_count.gte': lang === 'sq' ? 0 : lang === 'tr' ? 15 : 60 };
  if (genres) params.with_genres = genres.join(',');
  const have = new Set(first.map((x) => x.id));
  const others = await titles.cards('series', await titles.discover('series', params, lang === 'sq' ? 1 : 2)).catch(() => []);
  return { list: first, more: others.filter((x) => !have.has(x.id)), whole: true };
}
/** How much a series suits him, with other luck in every part of the day. */
async function seriesOrder(me) {
  const all = await titles.seriesWithSubs();
  const fit = all.length ? series.fits(all, me, await seriesFor(me)) : new Map();
  const { edition } = clock();
  return (x) => series.base(x) + 0.9 * (fit.get(x.id) || 0) + 0.3 * films.jitter(edition + x.id) - (me.seen.has(x.id) ? 1 : 0);
}

async function topFilms() {
  const day = await titles.trending('movie', 'day');
  const week = await titles.trending('movie', 'week');
  const late = new Map((await titles.newFilms().catch(() => [])).map((x) => [x.tm, x]));
  const ids = [...new Set([...day, ...week])];
  const own = new Set(await titles.reallyOut(ids.map((id) => films.byTmdb.get(id)).filter(Boolean)));
  return ids.map((id) => late.get(id) || (own.has(films.byTmdb.get(id)) && films.byTmdb.get(id))).filter(Boolean).slice(0, 10);
}
async function topSeries() {
  const have = new Map((await titles.seriesWithSubs()).map((x) => [x.tm, x]));
  const ids = [...new Set([...(await titles.trending('series', 'day')), ...(await titles.trending('series', 'week'))])];
  const list = ids.map((id) => have.get(id)).filter(Boolean);
  const rest = [...have.values()].filter((x) => !list.includes(x)).sort((a, b) => b.popular - a.popular);
  return list.concat(rest).slice(0, 10);
}
/** New films from both lists, one after the other: the best known of each first, what he saw last. */
function mixNew(late, own, me) {
  const a = [...late].sort((x, y) => y.popular - x.popular);
  const b = me.taste ? sortBy(own.map((f, i) => [f, i]), ([f, i]) => 0.8 * me.taste.fit[f.i] - i / 40).map((p) => p[0]) : own;
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(a[i], b[i]);
  const list = out.filter(Boolean);
  return list.filter((x) => !me.seen.has(x.id)).concat(list.filter((x) => me.seen.has(x.id)));
}
const ranked = (list) => list.map((x, i) => ({ x, note: `Nr. ${i + 1} sot` }));

/**
 * What a row holds: { list: films or cards, ttl: seconds it may be kept }. `null`: no such row.
 * `skip` and `size` cut a page out of it in index.js.
 */
async function rowOf({ type, id, genre, query, filters }, me, config, mode) {
  if (id === SEARCH) return find(type, query || '');
  const lens = LENSES[type].find((x) => x.id === id);
  if (id === DISCOVER || lens) {
    const ttl = filters && filters.Renditja === 'Surprizë' ? 0 : untilNext();
    if (type === 'movie') {
      const list = discover.filmsFor({ genre, lens, filters }, me);
      return list && { list, ttl };
    }
    return seriesInList({ genre, lens, filters }, me, ttl);
  }
  const because = /^shqip-sepse-(tt\d+)$/.exec(id);
  if (because && films.byId.has(because[1])) {
    const page = await pageOf(config, mode, me);
    return { list: await home.listOf(client(config, mode), page, { type, key: `w.${because[1]}` }, me), ttl: untilNext() };
  }

  const known = (mode === 'stremio' ? FIXED : [...NUVIO, ...FIXED]).find((x) => x.type === type && x.id === id);
  if (!known) return null;
  if (known.special === 'top') {
    const list = type === 'movie' ? await topFilms() : await topSeries();
    return { list: ranked(list), ttl: list.length ? 12 * HOUR : 60 };
  }
  if (known.special === 'new') {
    const late = await titles.newFilms().catch(() => []);
    return { list: mixNew(late, await titles.reallyOut(films.newest()), me), ttl: 12 * HOUR };
  }
  if (known.genres || known.lang) {
    const { list, more = [], whole } = await seriesList(known);
    const order = await seriesOrder(me);
    return { list: sortBy(list, order).concat(more), ttl: whole ? untilNext() : 60 };
  }

  const page = await pageOf(config, mode, me);
  let row = page.rows.find((x) => x.type === type && x.id === id);
  // A page from before: the name it shows comes with the question, and it still gets its films.
  if (genre && row && row.value !== genre && row.key !== 'you') row = home.rowFrom(type, genre) || row;
  if (!row && known.want === 'list') row = { type, key: `l.${known.list}` };
  if (!row) return null;
  const list = await home.listOf(client(config, mode), page, row, me);
  // In Stremio the name of the row can't tell what is in it today, so each film says it.
  const tell = mode === 'stremio' && row.note && !row.fixed;
  // A TV gets another address with every page, so it may keep this one; other Nuvios ask each time.
  const ttl = !list.length ? 60 : mode === 'tv' && genre ? 36 * HOUR : mode === 'stremio' ? untilNext() : 0;
  return { list: tell ? list.map((x) => ({ x, note: row.note })) : list, ttl };
}

async function seriesInList({ genre = ALL, lens, filters }, me, ttl) {
  const all = await titles.seriesWithSubs();
  const c = series.micros().byName.get(genre);
  const from = (lens && lens.options) || genre === ALL ? { list: all } : SERIES_LISTS[genre] ? await seriesList(SERIES_LISTS[genre]) : c ? { list: c.list } : null;
  if (!from) return null;
  const order = await seriesOrder(me);
  const through = (list) => discover.seriesThrough({ genre, lens, filters }, list, order);
  // Any order but his own: the series without subtitles of ours are sorted in with the rest.
  const sorted = (lens && lens.sort) || (filters && filters.Renditja && filters.Renditja !== 'Për ty');
  const list = sorted ? through(from.list.concat(from.more || [])) : through(from.list).concat(through(from.more || []));
  return { list, ttl: all.length ? ttl : 60 };
}

/** "trillera koreane", "filma me al pacino", "komedi te viteve 90": a micro-genre by its words. */
const words = new Map(micro.ALL.map((c) => [c, films.plain(c.name).split(' ')]));
function microByWords(query) {
  const q = films.plain(query).split(' ').filter(Boolean);
  const big = q.filter((w) => !films.SMALL.has(w));
  if (!big.length || q.length < 2) return null;
  let best = null, least = Infinity;
  for (const [c, name] of words) {
    if (!q.every((w) => name.some((n) => n === w || (w.length > 3 && n.startsWith(w))))) continue;
    if (name.length < least) { best = c; least = name.length; }
  }
  return best;
}

/** Search: Kinoteka's films by title, actor, director, genre or story; then whatever else TMDB knows. */
async function find(type, query) {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { list: [], ttl: HOUR };
  let own = type === 'movie' ? films.search(q) : [];
  const c = type === 'movie' && microByWords(q);
  if (c) {
    const exact = own.filter((f) => films.plain(f.name) === films.plain(q));
    own = [...new Set([...exact, ...sortBy(micro.filmsOf(c), films.base), ...own])].slice(0, 100);
  }
  let other = [];
  try {
    const ids = await titles.searchIds(type, q);
    other = (await titles.cards(type, ids)).filter((x) => !own.some((f) => f.id === x.id)).map((x) => films.byId.get(x.id) || x);
  } catch (err) {
    console.warn(`Search: ${err.message}`);
  }
  // A title found at TMDB comes before films that only mention the words in their story.
  const near = own.length > 8 ? 8 : own.length;
  return { list: own.slice(0, near).concat(other, own.slice(near)), ttl: DAY };
}

module.exports = { DISCOVER, LEFT_OUT, NUVIO, SERIES_LISTS, catalogs, pageOf, rowOf };
