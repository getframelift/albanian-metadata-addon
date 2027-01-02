'use strict';

/** Titles that come from TMDB: every series, and films that are newer than data/films.json. */

const fs = require('fs');
const path = require('path');
const store = require('./store');
const { fetchJson, tmdb, clean } = require('./net');
const { lookup, HOUR, DAY } = require('./lookup');
const { translateAll, kept } = require('./translate');
const films = require('./films');

const tmdbType = (type) => (type === 'movie' ? 'movie' : 'tv');

// TMDB has no Albanian genre names, so they are listed here by TMDB genre ID.
const GENRES = {
  12: 'Aventurë', 14: 'Fantazi', 16: 'Të animuar', 18: 'Dramë', 27: 'Horror', 28: 'Aksion', 35: 'Komedi', 36: 'Historikë',
  37: 'Western', 53: 'Triler', 80: 'Krim', 99: 'Dokumentarë', 878: 'Fantashkencë', 9648: 'Mister', 10402: 'Muzikë',
  10749: 'Romancë', 10751: 'Familjarë', 10752: 'Luftë', 10759: 'Aksion dhe aventurë', 10762: 'Për fëmijë', 10763: 'Lajme',
  10764: 'Reality', 10765: 'Fantashkencë dhe fantazi', 10766: 'Telenovelë', 10767: 'Talk show', 10768: 'Luftë dhe politikë', 10770: 'Film televiziv',
};

function years(type, details) {
  const start = clean(details.release_date || details.first_air_date).slice(0, 4);
  if (type === 'movie' || !start) return start;
  const ended = details.status === 'Ended' || details.status === 'Canceled';
  const end = ended ? clean(details.last_air_date).slice(0, 4) : '';
  return end === start ? start : `${start}-${end}`;
}

/** TMDB's ID for an IMDb ID, 0 if it has none. */
const tmdbIdOf = (type, id) => {
  const film = type === 'movie' && films.byId.get(id);
  if (film) return Promise.resolve(film.tm);
  return lookup(`find:${type}:${id}`, 90 * DAY, async () => {
    const found = await tmdb(`/find/${id}`, { external_source: 'imdb_id' });
    const [match] = (type === 'movie' ? found.movie_results : found.tv_results) || [];
    return match ? match.id : 0;
  });
};

/** What a row shows for one title. `id` is null if the title has no IMDb ID or no poster. */
const card = (type, tmdbId) =>
  lookup(`${type === 'series' ? 'k6' : 'k2'}card:${type}:${tmdbId}`, 14 * DAY, async () => {
    const details = await tmdb(`/${tmdbType(type)}/${tmdbId}`, { language: 'en-US', append_to_response: `external_ids,translations${type === 'series' ? ',keywords' : ''}` });
    const id = details.imdb_id || (details.external_ids && details.external_ids.imdb_id);
    if (!id || !details.poster_path) return { id: null };
    const sq = ((details.translations && details.translations.translations) || []).find((x) => x.iso_639_1 === 'sq');
    const isAlbanian = details.original_language === 'sq';
    return {
      id, type, tm: details.id,
      name: clean((isAlbanian && (details.original_title || details.original_name)) || details.title || details.name),
      poster: details.poster_path, backdrop: details.backdrop_path || '', years: years(type, details),
      genres: (details.genres || []).map((g) => GENRES[g.id] || g.name), lang: details.original_language,
      runtime: details.runtime || (details.episode_run_time || [])[0] || 0,
      votes: details.vote_count || 0, rating: details.vote_average || 0, popular: details.popularity || 0,
      sq: clean(sq && sq.data.overview), en: clean(details.overview),
      // For the micro-genres of series (see series.js).
      ...(type === 'series' && {
        words: ((details.keywords && details.keywords.results) || []).map((x) => x.name.toLowerCase()).slice(0, 40),
        seasons: details.number_of_seasons || 0, episodes: details.number_of_episodes || 0, mini: details.type === 'Miniseries',
        ended: details.status === 'Ended' || details.status === 'Canceled', from: (details.networks || []).slice(0, 2).map((x) => x.name),
      }),
    };
  });

async function cards(type, tmdbIds) {
  const list = await Promise.all(tmdbIds.map((id) => card(type, id).catch((err) => {
    console.warn(`Skipped a title: ${err.message}`);
    return { id: null };
  })));
  return list.filter((x) => x.id);
}

/**
 * Gives cards their Albanian stories: what is ready at once; the rest is translated meanwhile.
 * TMDB's own Albanian texts ("Dekster Morgan", "Anhel Batista") only stand in until ours is there.
 */
let busy = Promise.resolve();
async function withStories(list) {
  const english = (x) => !films.story(x.id) && x.en && x.lang !== 'sq';
  const need = list.filter(english).map((x) => x.en);
  const done = await kept(need);
  const missing = need.filter((text) => !done.has(text));
  if (missing.length) busy = busy.then(() => translateAll(missing, {}, 1, true)).catch(() => {});
  return {
    list: list.map((x) => ({ ...x, story: films.story(x.id) || done.get(x.en) || x.sq || '' })),
    complete: !missing.length,
  };
}

const ids = (path, params, pages = 1) => async () => {
  const all = await Promise.all(Array.from({ length: pages }, (_, i) => tmdb(path, { language: 'en-US', ...params, page: i + 1 })));
  return [...new Set(all.flatMap((page) => page.results.map((x) => x.id)))];
};
const trending = (type, span) => lookup(`k2trend:${type}:${span}`, 6 * HOUR, ids(`/trending/${tmdbType(type)}/${span}`, {}, 4));
const similarIds = (type, tmdbId) =>
  lookup(`k2near:${type}:${tmdbId}`, 14 * DAY, async () => {
    const { results } = await tmdb(`/${tmdbType(type)}/${tmdbId}/recommendations`, { language: 'en-US' });
    return results.filter((x) => x.vote_count >= 30).map((x) => x.id);
  });
const discover = (type, params, pages = 1) =>
  lookup(`k2disc:${type}:${pages}:${JSON.stringify(params)}`, 12 * HOUR, ids(`/discover/${tmdbType(type)}`, { sort_by: 'popularity.desc', include_adult: 'false', ...params }, pages));
const searchIds = (type, query) =>
  lookup(`k2search:${type}:${query.toLowerCase()}`, 2 * DAY, async () => {
    const { results } = await tmdb(`/search/${tmdbType(type)}`, { language: 'en-US', query, include_adult: 'false' });
    return results.filter((x) => x.poster_path && (x.vote_count >= 3 || x.original_language === 'sq')).slice(0, 12).map((x) => x.id);
  });

// --- Series with Albanian subtitles ---

/** data/series.json: [[IMDb number, episodes with subtitles by people, episodes with any], ...] */
const WITH_SUBS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'series.json'), 'utf8'));
let series = null; // { list, at }
let loading = null;
let restUntil = 0; // TMDB didn't answer: not asked again for a minute

async function loadSeries() {
  const saved = await store.get('k6series');
  if (saved && saved.list.length > 50 && Date.now() - saved.at < 10 * DAY * 1000) return saved;
  const list = [];
  let failed = '';
  await Promise.all(WITH_SUBS.map(async ([n, people, any]) => {
    try {
      const tm = await tmdbIdOf('series', `tt${n}`);
      const x = tm && (await card('series', tm));
      if (x && x.id) list.push({ ...x, id: `tt${n}`, people, any });
    } catch (err) {
      failed = err.message;
    }
  }));
  const fresh = { list, at: Date.now() };
  if (list.length > WITH_SUBS.length * 0.7) store.set('k6series', fresh, 20);
  console.log(`Series with Albanian subtitles: ${list.length} of ${WITH_SUBS.length}${failed ? ` (${failed})` : ''}`);
  return list.length || !saved ? fresh : saved;
}

/** All series with Albanian subtitles. Waits `wait` ms at most; after that an empty list (still loading). */
async function seriesWithSubs(wait = 25000) {
  if (series && Date.now() - series.at < 11 * DAY * 1000) return series.list;
  if (!loading && Date.now() < restUntil) return series ? series.list : [];
  if (!loading) {
    loading = loadSeries().then((x) => {
      if (x.list.length) series = x;
      else restUntil = Date.now() + 60000;
      loading = null;
      return x.list;
    }, (err) => {
      loading = null;
      console.warn(`Series not loaded: ${err.message}`);
      return [];
    });
  }
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(series ? series.list : []), wait); });
  const list = await Promise.race([loading, late]);
  clearTimeout(timer);
  return list;
}

/** The same list, without waiting: empty until it has been loaded once. */
const knownSeries = () => (series ? series.list : []);

// --- New films: out now, known to TMDB, not in data/films.json yet, and with Albanian subtitles ---

const SUBS = process.env.SUBS_BASE || 'https://opensubtitles-v3.strem.io';
/** Are there Albanian subtitles for this film? (Only asks; the add-on gives no subtitles itself.) */
const hasAlbanian = (id) =>
  lookup(`k2subs:${id}`, 2 * DAY, async () => {
    const { subtitles } = await fetchJson(`${SUBS}/subtitles/movie/${id}.json`, {}, 9000);
    return (subtitles || []).some((s) => /^(?:alb|sqi|sq)$/i.test(s.lang || ''));
  });

const day = (ago) => new Date(Date.now() - ago * DAY * 1000).toISOString().slice(0, 10);
/** Films that can really be watched at home by now (out on the internet or on disc), best known first. */
const outNow = () =>
  lookup('k2out', 12 * HOUR, async () => {
    const params = { region: 'US', with_release_type: '4|5', 'release_date.gte': day(400), 'release_date.lte': day(2), 'vote_count.gte': 15, sort_by: 'popularity.desc', include_adult: 'false' };
    const pages = await Promise.all(Array.from({ length: 15 }, (_, i) => tmdb('/discover/movie', { language: 'en-US', ...params, page: i + 1 })));
    return pages.flatMap((page) => page.results.filter((x) => x.vote_average >= 5.5 || x.vote_count < 20).map((x) => x.id));
  });
/** Leaves out films that are still only in cinemas. Older films and films of other countries stay. */
async function reallyOut(list) {
  const out = new Set(await outNow().catch(() => []));
  const old = Date.now() / 1000 - 150 * DAY;
  return list.filter((f) => f.year < new Date().getFullYear() - 1 || out.has(f.tm) || (f.added && f.added < old) || (out.size && f.lang !== 'en'));
}

const newFilms = () =>
  lookup('k3new', 20 * HOUR, async () => {
    const found = (await outNow()).filter((id) => !films.byTmdb.has(id)).slice(0, 90);
    const list = [];
    for (let i = 0; i < found.length; i += 5) {
      const part = await cards('movie', found.slice(i, i + 5));
      const yes = await Promise.all(part.map((x) => hasAlbanian(x.id).catch(() => false)));
      part.forEach((x, k) => yes[k] && !films.byId.has(x.id) && list.push(x));
    }
    console.log(`New films with Albanian subtitles: ${list.length} of ${found.length} looked at`);
    return list;
  });

/** Everything that takes a while, done before anyone asks: series, their stories, the new films. */
async function getReady() {
  const list = await seriesWithSubs(120000);
  const { complete } = await withStories(list);
  const late = await newFilms();
  await withStories(late);
  await busy;
  console.log(`Ready: ${list.length} series, ${late.length} new films${complete ? '' : ', stories translated'}`);
}

module.exports = { GENRES, WITH_SUBS, card, cards, discover, getReady, knownSeries, newFilms, reallyOut, searchIds, seriesWithSubs, similarIds, tmdbIdOf, trending, withStories, years };
