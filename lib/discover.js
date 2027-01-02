'use strict';

/**
 * The filters of the Discover screen. Stremio lets someone set several at once: genre, order, years,
 * rating, language, length. Nuvio has only one list for each catalogue, so there every filter is a
 * catalogue of its own ("Sipas humorit", "Sipas viteve"), and a few hold two in one ("Aksion, vitet ’90").
 */

const films = require('./films');
const micro = require('./micro');
const series = require('./series');
const { clock } = require('./clock');

const { FILMS, LISTS, jitter } = films;
const ALL = 'Të gjitha';
const thisYear = new Date().getFullYear();
const firstYear = (x) => (x.type ? series.first(x) : x.year);

/** Votes pull a rating towards the middle: 9.4 from thirty people is not better than 8.7 from thousands. */
const sure = (x) => (x.votes * x.rating + 250 * 6.3) / (x.votes + 250);
const SORTS = {
  'Për ty': null,
  'Më të vlerësuarat': (x) => sure(x),
  'Më të njohurat': (x) => Math.log10(1 + x.votes) + 0.05 * x.rating,
  'Më të rejat': (x) => firstYear(x) + (x.added || 0) / 1e11 + 0.1 * Math.min(1, x.votes / 500),
  'Perla të fshehura': (x) => (x.votes <= 2500 && x.votes >= 40 ? sure(x) : sure(x) - 10),
  Surprizë: (x, now) => jitter(`${now.minute}${x.id}`) + (films.good(x) ? 1 : 0),
};
const between = (from, to = 9999) => (x) => firstYear(x) >= from && firstYear(x) <= to;
const YEARS = {
  'Dy vitet e fundit': between(thisYear - 1), 'Vitet 2020': between(2020, 2029), 'Vitet 2010': between(2010, 2019), 'Vitet 2000': between(2000, 2009),
  'Vitet ’90': between(1990, 1999), 'Vitet ’80': between(1980, 1989), 'Vitet ’70': between(1970, 1979), 'Para vitit 1970': between(1, 1969),
};
const RATINGS = { '8 e lart': (x) => x.rating >= 8, '7 e lart': (x) => x.rating >= 7, '6 e lart': (x) => x.rating >= 6 };
const spoken = (...codes) => (x) => codes.includes(x.lang);
const LANGUAGES = {
  Shqip: (x) => x.albanian || x.lang === 'sq', Anglisht: spoken('en'), Italisht: spoken('it'), Frëngjisht: spoken('fr'), Spanjisht: spoken('es'), Turqisht: spoken('tr'), Gjermanisht: spoken('de'),
  Koreanisht: spoken('ko'), Japonisht: spoken('ja'), Kinezisht: spoken('zh', 'cn'), Indisht: spoken('hi', 'te', 'ta', 'ml'), Skandinavisht: spoken('sv', 'no', 'da', 'is', 'fi'), Rusisht: spoken('ru'),
};
const some = (map, names) => Object.fromEntries(names.map((name) => [name, map[name]]));
/** Of these there are enough series with Albanian subtitles. */
const SERIES_LANGUAGES = some(LANGUAGES, ['Anglisht', 'Turqisht', 'Spanjisht', 'Koreanisht', 'Japonisht', 'Italisht']);
const LENGTHS = {
  'Nën 1 orë e 30 min': (x) => x.runtime > 40 && x.runtime <= 90, 'Deri në 2 orë': (x) => x.runtime > 40 && x.runtime <= 120, 'Mbi 2 orë': (x) => x.runtime > 120,
};
const STATES = { 'Kanë mbaruar': (x) => x.ended, 'Vazhdojnë': (x) => !x.ended, 'Mini-seriale': (x) => series.HEADS.mini.test(x) };

/** The filters, by the name the apps show above each list. "genre" is the apps' own word. */
const FILTERS = {
  movie: { Renditja: SORTS, Vitet: YEARS, Vlerësimi: RATINGS, Gjuha: LANGUAGES, Kohëzgjatja: LENGTHS },
  series: { Renditja: SORTS, Vitet: some(YEARS, Object.keys(YEARS).slice(0, 5)), Vlerësimi: RATINGS, Gjuha: SERIES_LANGUAGES, Gjendja: STATES },
};

/** Genres of series: TMDB's genre IDs, or a language. */
const SERIES_LISTS = {
  'Me titra shqip': {}, Krim: { genres: [80] }, Dramë: { genres: [18] }, Komedi: { genres: [35] }, 'Aksion dhe aventurë': { genres: [10759] },
  'Fantashkencë dhe fantazi': { genres: [10765] }, Mister: { genres: [9648] }, 'Të animuara': { genres: [16] }, Familjare: { genres: [10751] },
  Dokumentarë: { genres: [99] }, Turke: { lang: 'tr' }, Shqiptare: { lang: 'sq' }, Spanjolle: { lang: 'es' }, Italiane: { lang: 'it' }, Koreane: { lang: 'ko' }, Anime: { lang: 'ja', genres: [16] },
};

/** "Sipas humorit": what he is in the mood for, in the words people use. */
const mood = (...ids) => {
  const bits = micro.microSet(ids);
  return (f) => micro.has(bits, f.i);
};
const MOODS = {
  'Dua të qesh': mood('goofy', 'witty', 'romcom', 'crcom', 'actcom', 'brit'),
  'Dua diçka të ngrohtë': mood('feelcom', 'heart', 'sweet', 'friend'),
  'Dua të prekem': mood('emodr', 'romdr', 'ill'),
  'Dua adrenalinë': mood('adr', 'actthr', 'race'),
  'Dua suspancë': mood('susthr', 'twist', 'mys'),
  'Dua të vras mendjen': mood('mind', 'mindsf', 'psythr', 'detmy', 'conman'),
  'Dua të frikësohem': mood('scary', 'suphr', 'psyhr', 'monhr', 'slash', 'ghost', 'demon'),
  'Dua të frymëzohem': mood('insp', 'spinsp', 'under'),
  'Dua dashuri': mood('romcom', 'romdr', 'sweet', 'wedd'),
  'Dua të udhëtoj larg': mood('imag', 'space', 'treas', 'road', 'sea'),
  'Dua të mësoj diçka': mood('true', 'truedr', 'truecr', 'polit', 'journ'),
  'Dua diçka të errët': mood('drkthr', 'drkcr', 'grit', 'serial'),
  'Dua diçka madhështore': mood('epic', 'mediev', 'war', 'myth'),
  'Me fëmijët': (f) => f.kids,
};

const GENRES = films.GENRES;
const SHORT_YEARS = { '2020': YEARS['Vitet 2020'], '2010': YEARS['Vitet 2010'], '2000': YEARS['Vitet 2000'], '’90': YEARS['Vitet ’90'], '’80': YEARS['Vitet ’80'], '’70': YEARS['Vitet ’70'] };
/** "Aksion, vitet ’90": two filters in one list. */
const MIXED = new Map();
const goodOnes = FILMS.filter(films.good);
for (const g of GENRES) {
  const inside = goodOnes.filter(LISTS.get(g).test);
  for (const [name, test] of Object.entries(SHORT_YEARS)) {
    if (inside.filter(test).length >= 12) MIXED.set(`${g}, vitet ${name}`, (f) => LISTS.get(g).test(f) && test(f));
  }
}
const SINGLE_YEARS = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [String(thisYear - i), between(thisYear - i, thisYear - i)]).filter(([, test]) => FILMS.filter(test).length >= 12));
const byPeople = (list) => new Map(list.slice(0, 120).map(([name]) => [name, (f) => f.cast.includes(name) || f.directors.includes(name)]).sort((a, b) => a[0].localeCompare(b[0])));
const has = (test, type) => (type === 'movie' ? FILMS.some(test) : true);
const only = (map, type) => new Map(Object.entries(map).filter(([, test]) => has(test, type)));

/** Nuvio's catalogues: { id, name, options: name -> test, sort }. `null` options: the genres. */
const LENSES = {
  movie: [
    { id: 'shqip-f-humori', name: 'Sipas humorit', options: only(MOODS, 'movie') },
    { id: 'shqip-f-vlera', name: 'Më të vlerësuarat', sort: 'Më të vlerësuarat' },
    { id: 'shqip-f-rejat', name: 'Më të rejat', sort: 'Më të rejat' },
    { id: 'shqip-f-perla', name: 'Perla të fshehura', sort: 'Perla të fshehura' },
    { id: 'shqip-f-vitet', name: 'Sipas viteve', options: new Map([...Object.entries(SINGLE_YEARS), ...Object.entries(YEARS).slice(1)]) },
    { id: 'shqip-f-zhanri-vitet', name: 'Zhanri dhe vitet', options: MIXED },
    { id: 'shqip-f-gjuha', name: 'Sipas gjuhës', options: only(LANGUAGES, 'movie') },
    { id: 'shqip-f-koha', name: 'Sipas kohës që ke', options: only(LENGTHS, 'movie') },
    { id: 'shqip-f-aktoret', name: 'Sipas aktorit', options: byPeople(micro.ACTORS) },
    { id: 'shqip-f-regjia', name: 'Sipas regjisorit', options: byPeople(micro.DIRECTORS) },
  ],
  series: [
    { id: 'shqip-f-vlera', name: 'Më të vlerësuarat', sort: 'Më të vlerësuarat' },
    { id: 'shqip-f-rejat', name: 'Më të rejat', sort: 'Më të rejat' },
    { id: 'shqip-f-vitet', name: 'Sipas viteve', options: new Map(Object.entries(YEARS).slice(0, 5)) },
    { id: 'shqip-f-gjuha', name: 'Sipas gjuhës', options: new Map(Object.entries(SERIES_LANGUAGES)) },
    { id: 'shqip-f-gjendja', name: 'Të mbaruara ose jo', options: new Map(Object.entries(STATES)) },
  ],
};
const genreNames = { movie: GENRES, series: Object.keys(SERIES_LISTS).slice(1) };
const optionsOf = (lens, type) => (lens.options ? [...lens.options.keys()] : [ALL, ...genreNames[type]]);

const turn = (now = Date.now()) => ({ edition: clock(now).edition, minute: Math.floor(now / 600e3) });

/** Films of a genre, a micro-genre or a lens, through every filter that is set. null: no such genre. */
function filmsFor({ genre = ALL, lens, filters = {} }, me) {
  let list, name = genre;
  if (lens && lens.options) {
    const test = lens.options.get(genre); // nothing chosen yet: all films
    list = test ? FILMS.filter(test) : FILMS;
    name = ALL;
  } else if (genre === ALL) list = FILMS;
  else if (LISTS.has(genre)) list = films.list(genre, String(turn().edition), me.taste);
  else if (micro.byName.has(genre)) list = micro.filmsOf(micro.byName.get(genre));
  else return null;
  for (const [id, options] of Object.entries(FILTERS.movie)) {
    const test = id !== 'Renditja' && options[filters[id]];
    if (test) list = list.filter(test);
  }
  const sort = SORTS[(lens && lens.sort) || filters.Renditja];
  const now = turn();
  if (sort) {
    const points = new Map(list.map((f) => [f, sort(f, now) - (f.story && f.votes >= 20 ? 0 : 20)]));
    return [...list].sort((a, b) => points.get(b) - points.get(a));
  }
  if (name !== ALL) return list; // already in his order
  const { taste } = me;
  const points = new Map(list.map((f) => [f, (taste ? 1.1 * taste.fit[f.i] : 0) + films.base(f) + 0.35 * jitter(now.edition + f.id) - (films.good(f) && f.story ? 0 : 4) - (me.seen.has(f.id) ? 1 : 0)]));
  return films.mixed([...list].sort((a, b) => points.get(b) - points.get(a)), 40);
}

/** Series through every filter that is set. list: those of the genre; order: how much each suits him. */
function seriesThrough({ genre, lens, filters = {} }, list, order) {
  if (lens && lens.options) list = list.filter(lens.options.get(genre) || (() => true));
  for (const [id, options] of Object.entries(FILTERS.series)) {
    const test = id !== 'Renditja' && options[filters[id]];
    if (test) list = list.filter(test);
  }
  const sort = SORTS[(lens && lens.sort) || filters.Renditja];
  const now = turn();
  const points = new Map(list.map((x) => [x, sort ? sort(x, now) : order(x)]));
  return [...list].sort((a, b) => points.get(b) - points.get(a));
}

module.exports = { ALL, FILTERS, LENSES, SERIES_LISTS, filmsFor, optionsOf, seriesThrough };
