'use strict';

/**
 * The rows of the home screen, in order, and "Zhanre" in Discover. Edit ROWS to change them:
 *   list    a genre or micro-genre by its Albanian name (see LISTS in films.js), or a micro-genre's id
 *   genres  series: TMDB genre IDs, from the series that have Albanian subtitles
 * Names stay the same, what is in them changes every few days by itself.
 */

const films = require('./films');
const titles = require('./titles');
const { becauseOf, seriesFor } = require('./taste');

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const TURN = 3; // days until a genre row shows other films first

const movie = (id, list, name) => ({ type: 'movie', id: `shqip-${id}`, list: films.nameOfMicro(list) || list, name: name || films.nameOfMicro(list) || list });
const series = (id, name, genres, more) => ({ type: 'series', id: `shqip-${id}`, name, genres, ...more });

const ROWS = [
  { type: 'movie', id: 'shqip-per-ty', name: 'Filma për ty', special: 'you' },
  { type: 'movie', id: 'shqip-top10', name: 'Top 10 filma sot', special: 'top' },
  { type: 'movie', id: 'shqip-te-reja', name: 'Filma të rinj', special: 'new' },
  { type: 'series', id: 'shqip-per-ty', name: 'Seriale për ty', special: 'you' },
  'because',
  movie('kryevepra', 'kryevepra'),
  movie('aksion', 'adr'),
  series('krim', 'Seriale krimi', [80]),
  movie('mafia', 'mafia'),
  movie('vertete', 'true'),
  { type: 'series', id: 'shqip-top10', name: 'Top 10 seriale sot', special: 'top' },
  movie('komedi', 'qesh'),
  movie('lufte', 'war'),
  movie('grabitje', 'heist'),
  movie('suspance', 'susthr'),
  series('komedi', 'Seriale komedi', [35]),
  movie('western', 'west'),
  movie('hakmarrje', 'reven'),
  movie('oscar', 'oscar'),
  movie('mbijetese', 'surv'),
  series('aksion', 'Seriale aksion dhe aventurë', [10759]),
  movie('mbreter', 'mediev'),
  movie('spiune', 'spy'),
  movie('perla', 'perla'),
  movie('prekese', 'emodr'),
  series('turke', 'Seriale turke', null, { lang: 'tr' }),
  movie('fantashkence', 'Fantashkencë', 'Filma fantashkencë'),
  movie('super', 'super'),
  { ...movie('familje', 'familje'), cartoons: true },
  movie('klasik', 'klasik'),
  series('fantazi', 'Seriale fantashkencë dhe fantazi', [10765]),
  movie('romantike', 'romcom'),
  movie('horror', 'scary'),
  movie('shqiptare', 'shqiptare'),
];
const FIXED = ROWS.filter((x) => x !== 'because');

const SERIES_LISTS = {
  'Me titra shqip': {}, Krim: { genres: [80] }, Dramë: { genres: [18] }, Komedi: { genres: [35] }, 'Aksion dhe aventurë': { genres: [10759] },
  'Fantashkencë dhe fantazi': { genres: [10765] }, Mister: { genres: [9648] }, 'Të animuara': { genres: [16] }, Familjare: { genres: [10751] },
  Dokumentarë: { genres: [99] }, Turke: { lang: 'tr' }, Shqiptare: { lang: 'sq' }, Spanjolle: { lang: 'es' }, Italiane: { lang: 'it' }, Koreane: { lang: 'ko' }, Anime: { lang: 'ja', genres: [16] },
};
const DISCOVER = 'shqip-zhanre';
const SEARCH = 'shqip-kerko';

/** Everything the apps ask for. `because`: the films behind "Sepse të pëlqeu …" (see taste.js). */
function catalogs({ because = [], pageSize, short }) {
  const page = pageSize ? { pageSize } : {};
  const skip = { name: 'skip' };
  const rows = ROWS.flatMap((row) => {
    if (row !== 'because') return [{ type: row.type, id: row.id, name: row.name, extra: row.special === 'top' ? [] : [skip], ...page }];
    return because.map((f) => ({ type: 'movie', id: `shqip-sepse-${f.id}`, name: `Sepse të pëlqeu “${f.name}”`, extra: [], ...page }));
  });
  const lists = [...films.LISTS.keys()].filter((name) => !short || !LEFT_OUT.has(name));
  return [
    ...rows,
    { type: 'movie', id: DISCOVER, name: 'Zhanre', extra: [{ name: 'genre', isRequired: true, options: lists }, skip], ...page },
    { type: 'series', id: DISCOVER, name: 'Zhanre', extra: [{ name: 'genre', isRequired: true, options: Object.keys(SERIES_LISTS) }, skip], ...page },
    { type: 'movie', id: SEARCH, name: 'Filma', extra: [{ name: 'search', isRequired: true }] },
    { type: 'series', id: SEARCH, name: 'Seriale', extra: [{ name: 'search', isRequired: true }] },
  ];
}
/** Stremio takes at most 8 KB of description from an add-on: these lists are left out there. */
const LEFT_OUT = new Set(films.MICRO.filter((m) => m.k === 'q' || m.k === 'or' || m.s).map((m) => m.n));

// --- What is in a row ---

/** Rows change on different days, so a start never has to wait for all of them. */
const turnOf = (id, now = Date.now()) => {
  const offset = Math.floor(films.jitter(id) * TURN * 24);
  const hours = now / 3600e3 - 3 + offset; // around 4 in the morning in Albania
  const turn = Math.floor(hours / 24 / TURN);
  return { turn: `${id}:${turn}`, left: Math.round(((turn + 1) * 24 * TURN - hours) * HOUR) };
};
const today = () => String(Math.floor((Date.now() / 3600e3 - 3) / 24));

/** All genre rows at once: a film on the first screen of a row goes further back in the next ones. */
const made = new Map();
function genreRow(row, me) {
  const { turn, left } = turnOf(row.id);
  const key = `${me.key}|${today()}`;
  if (!made.has(key)) {
    const front = new Map();
    const all = new Map();
    for (const x of FIXED) {
      if (x.type !== 'movie' || !x.list) continue;
      const whole = films.list(x.list, turnOf(x.id).turn, me.taste);
      const list = x.cartoons ? whole : whole.filter(films.grownUp);
      const fresh = (f) => !front.has(f.id) && !me.seen.has(f.id);
      const head = list.slice(0, 45);
      const sorted = head.filter(fresh).concat(head.filter((f) => !fresh(f)), list.slice(45));
      sorted.slice(0, 8).forEach((f) => front.set(f.id, x.id));
      all.set(x.id, sorted);
    }
    made.clear();
    made.set(key, all);
  }
  return { list: made.get(key).get(row.id), ttl: Math.max(2 * HOUR, left), turn };
}

const seriesScore = (turn) => (x) => Math.log10(10 + x.votes) * (x.rating || 6) / 10 + 0.5 * Math.min(1, x.people / 20) + 0.5 * films.jitter(turn + x.id);
const sortBy = (list, f) => list.map((x) => [x, f(x)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);

async function seriesList({ genres, lang }, turn) {
  const all = await titles.seriesWithSubs();
  const names = (genres || []).map((g) => titles.GENRES[g]);
  const first = sortBy(all.filter((x) => (!lang || x.lang === lang) && names.every((n) => x.genres.includes(n))), seriesScore(turn));
  if (!lang) return { list: first, whole: all.length > 0 };
  // Series in one language: the ones with Albanian subtitles first, then the best known of the others.
  const params = { with_original_language: lang, 'vote_count.gte': lang === 'sq' ? 0 : lang === 'tr' ? 15 : 60 };
  if (genres) params.with_genres = genres.join(',');
  const have = new Set(first.map((x) => x.id));
  const others = await titles.cards('series', await titles.discover('series', params, lang === 'sq' ? 1 : 2));
  return { list: first.concat(others.filter((x) => !have.has(x.id))), whole: true };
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
/** New films from both lists, one after the other: the best known of each first. */
function mixNew(late, own) {
  const a = [...late].sort((x, y) => y.popular - x.popular);
  const out = [];
  for (let i = 0; i < Math.max(a.length, own.length); i++) out.push(a[i], own[i]);
  return out.filter(Boolean);
}
const ranked = (list) => list.map((x, i) => ({ x, note: `Nr. ${i + 1} sot` }));

/**
 * What a row holds: { list: films or cards, ttl: seconds it may be kept }. `null`: no such row.
 * `skip` and `size` cut a page out of it in index.js.
 */
async function rowOf({ type, id, genre, query }, me) {
  if (id === SEARCH) return find(type, query || '');
  if (id === DISCOVER) {
    const { turn, left } = turnOf(`${type}${genre}`);
    if (type === 'movie') return { list: films.list(genre, turn, me.taste), ttl: Math.max(2 * HOUR, left) };
    if (!SERIES_LISTS[genre]) return null;
    const { list, whole } = await seriesList(SERIES_LISTS[genre], turn);
    return { list, ttl: whole ? Math.max(2 * HOUR, left) : 60 };
  }
  const because = /^shqip-sepse-(tt\d+)$/.exec(id);
  if (because && films.byId.has(because[1])) return { list: films.similar(films.byId.get(because[1]), me.seen), ttl: DAY };

  const row = FIXED.find((x) => x.type === type && x.id === id);
  if (!row) return null;
  if (row.special === 'top') {
    const list = type === 'movie' ? await topFilms() : await topSeries();
    return { list: ranked(list), ttl: list.length ? 12 * HOUR : 60 };
  }
  if (row.special === 'new') {
    const late = await titles.newFilms().catch(() => []);
    return { list: mixNew(late, await titles.reallyOut(films.newest())), ttl: 20 * HOUR };
  }
  if (row.special === 'you') {
    if (type === 'movie') return { list: films.forYou(me.taste, today(), me.seen), ttl: 20 * HOUR };
    const scores = await seriesFor(me);
    const all = (await titles.seriesWithSubs()).filter((x) => !me.seen.has(x.id) && (scores.size || !x.genres.includes('Të animuar')));
    const top = Math.max(1e-6, ...scores.values());
    const plain = seriesScore(today());
    return { list: sortBy(all, (x) => plain(x) + 1.6 * ((scores.get(x.tm) || 0) / top)), ttl: all.length ? 20 * HOUR : 60 };
  }
  if (type === 'movie') return genreRow(row, me);
  const { turn, left } = turnOf(row.id);
  const { list, whole } = await seriesList(row, turn);
  return { list, ttl: whole ? Math.max(2 * HOUR, left) : 60 };
}

/** Search: Kinoteka's films by title, actor, director, genre or story; then whatever else TMDB knows. */
async function find(type, query) {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { list: [], ttl: HOUR };
  const own = type === 'movie' ? films.search(q) : [];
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

module.exports = { DISCOVER, LEFT_OUT, ROWS, SERIES_LISTS, becauseOf, catalogs, rowOf, today };
