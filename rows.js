'use strict';

/**
 * Genres and micro-genres. Each one is a TMDB "discover" search:
 *   genres    TMDB genre IDs. "35,10749" means both, "80|9648" means either.
 *   keywords  TMDB keyword names. A title needs at least one of them.
 *   language  original language of the title
 *   votes     fewest TMDB votes a title needs (default: 200 for movies, 50 for series)
 */
const GENRE_LISTS = {
  movie: {
    Aksion: { genres: '28' },
    Aventurë: { genres: '12' },
    Komedi: { genres: '35' },
    'Komedi romantike': { genres: '35,10749' },
    Romantikë: { genres: '10749' },
    Dramë: { genres: '18' },
    Krim: { genres: '80' },
    'Mafia dhe gangsterë': { keywords: ['gangster', 'mafia'] },
    'Grabitje të mëdha': { keywords: ['heist', 'bank robbery'] },
    Triler: { genres: '53' },
    'Vrasës serialë': { keywords: ['serial killer'] },
    Mister: { genres: '9648' },
    Horror: { genres: '27' },
    Zombi: { keywords: ['zombie'] },
    Vampirë: { keywords: ['vampire'] },
    Fantashkencë: { genres: '878' },
    'Në hapësirë': { genres: '878', keywords: ['space', 'outer space', 'space travel'] },
    'Udhëtim në kohë': { keywords: ['time travel'] },
    'Pas fundit të botës': { keywords: ['post-apocalyptic future'] },
    Fantazi: { genres: '14' },
    Superheronj: { keywords: ['superhero'] },
    'Të animuar': { genres: '16' },
    Familjarë: { genres: '10751' },
    Western: { genres: '37' },
    Luftë: { genres: '10752' },
    'Lufta e Dytë Botërore': { keywords: ['world war ii'] },
    Spiunë: { keywords: ['spy', 'espionage'] },
    Burg: { keywords: ['prison', 'prison escape'] },
    Mbijetesë: { keywords: ['survival'] },
    Hakmarrje: { keywords: ['revenge'] },
    'Arte marciale': { keywords: ['martial arts'] },
    Sport: { keywords: ['sports', 'boxing', 'football (soccer)'] },
    'Ngjarje të vërteta': { keywords: ['based on true story'] },
    Historikë: { genres: '36' },
    Muzikorë: { genres: '10402' },
    Dokumentarë: { genres: '99', votes: 50 },
    Krishtlindje: { keywords: ['christmas'] },
    Shqiptarë: { language: 'sq', votes: 0 },
    Italianë: { language: 'it' },
    Koreanë: { language: 'ko' },
    Indianë: { language: 'hi', votes: 50 },
  },
  series: {
    'Aksion dhe aventurë': { genres: '10759' },
    Komedi: { genres: '35' },
    Dramë: { genres: '18' },
    Krim: { genres: '80' },
    Mister: { genres: '9648' },
    'Mafia dhe gangsterë': { keywords: ['gangster', 'mafia'] },
    'Vrasës serialë': { keywords: ['serial killer'] },
    'Fantashkencë dhe fantazi': { genres: '10765' },
    Superheronj: { keywords: ['superhero'] },
    Zombi: { keywords: ['zombie'] },
    Turke: { language: 'tr', genres: '18', votes: 5 },
    Anime: { language: 'ja', genres: '16' },
    'Të animuar': { genres: '16' },
    'Për fëmijë': { genres: '10762', votes: 10 },
    Familjare: { genres: '10751' },
    'Ngjarje të vërteta': { keywords: ['based on true story'] },
    Dokumentarë: { genres: '99', votes: 20 },
    Reality: { genres: '10764', votes: 10 },
    Spanjolle: { language: 'es' },
    Italiane: { language: 'it', votes: 20 },
    Koreane: { language: 'ko' },
  },
};

/** The rows on the Home screen, in order. `list` names a genre above; without it, it's "for you". */
const HOME_ROWS = [
  { type: 'movie', id: 'shqip-per-ty', name: 'Filma për ty' },
  { type: 'series', id: 'shqip-per-ty', name: 'Seriale për ty' },
  { type: 'movie', id: 'shqip-aksion', name: 'Filma Aksion', list: 'Aksion' },
  { type: 'movie', id: 'shqip-komedi', name: 'Filma Komedi', list: 'Komedi' },
  { type: 'series', id: 'shqip-krim', name: 'Seriale Krimi', list: 'Krim' },
  { type: 'movie', id: 'shqip-animuar', name: 'Filma të Animuar', list: 'Të animuar' },
  { type: 'movie', id: 'shqip-lufte', name: 'Filma Lufte', list: 'Luftë' },
  { type: 'movie', id: 'shqip-western', name: 'Filma Western', list: 'Western' },
  { type: 'series', id: 'shqip-turke', name: 'Seriale Turke', list: 'Turke' },
  { type: 'movie', id: 'shqip-mafia', name: 'Mafia dhe Gangsterë', list: 'Mafia dhe gangsterë' },
  { type: 'movie', id: 'shqip-superheronj', name: 'Superheronj', list: 'Superheronj' },
  { type: 'movie', id: 'shqip-horror', name: 'Filma Horror', list: 'Horror' },
  { type: 'movie', id: 'shqip-romantike', name: 'Komedi Romantike', list: 'Komedi romantike' },
  { type: 'movie', id: 'shqip-vertete', name: 'Bazuar në Ngjarje të Vërteta', list: 'Ngjarje të vërteta' },
  { type: 'series', id: 'shqip-anime', name: 'Anime', list: 'Anime' },
  { type: 'movie', id: 'shqip-shqiptare', name: 'Filma Shqiptarë', list: 'Shqiptarë' },
];

/** All genres and micro-genres, for the Discover screen. */
const DISCOVER_ID = 'shqip-zhanre';

const catalogs = [
  ...HOME_ROWS.map(({ type, id, name }) => ({ type, id, name, extra: [{ name: 'skip' }] })),
  ...['movie', 'series'].map((type) => ({
    type,
    id: DISCOVER_ID,
    name: 'Zhanre',
    extra: [
      { name: 'genre', isRequired: true, options: Object.keys(GENRE_LISTS[type]) },
      { name: 'skip' },
    ],
  })),
];

/** The search behind a catalog request, or null for the "for you" rows. */
function searchFor(type, id, genre) {
  if (id === DISCOVER_ID) return GENRE_LISTS[type][genre];
  const row = HOME_ROWS.find((entry) => entry.type === type && entry.id === id);
  return row && (row.list ? GENRE_LISTS[type][row.list] : null);
}

module.exports = { catalogs, searchFor };
