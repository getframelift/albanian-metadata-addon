'use strict';

/** The page of one film or series: picture, story in Albanian, cast, trailer, seasons and episodes. */

const films = require('./films');
const { fetchJson, tmdb, clean, remember } = require('./net');
const { lookup, HOUR, DAY } = require('./lookup');
const { translate, translateAll } = require('./translate');
const { GENRES, tmdbIdOf, years } = require('./titles');

const LONG = 7 * DAY; // a film's page
const SERIES_TTL = DAY; // new episodes show up the next day
const PARTIAL = 10 * 60; // a translation is missing: try again soon
const EPISODE_WAIT = 12 * 1000; // longest wait for episode translations, in milliseconds
const MAX_EPISODES = 600; // translated at most, the newest ones, for shows with thousands

/** IMDb's rating, as Stremio's own catalogue gives it. Never waits long for it. */
function imdbRating(type, id) {
  const ask = lookup(`k2imdb:${type}:${id}`, 5 * DAY, async () => {
    const { meta } = await fetchJson(`${process.env.CINEMETA_BASE || 'https://v3-cinemeta.strem.io'}/meta/${type}/${id}.json`, {}, 6000);
    return (meta && Number(meta.imdbRating) ? String(meta.imdbRating) : '') || '';
  }).catch(() => '');
  return Promise.race([ask, new Promise((resolve) => setTimeout(resolve, 1500, '').unref())]);
}

/** "Peter Parker / Spider-Man (voice)" gives the names Peter Parker and Spider-Man. */
function characterNames(details) {
  const cast = ((details.credits && details.credits.cast) || []).slice(0, 15);
  return cast
    .flatMap((person) => clean(person.character).replace(/\(.*?\)/g, '').split('/').map((name) => clean(name).replace(/^the /i, '')))
    .filter((name) => name.length > 2 && /^\p{Lu}/u.test(name) && !/^(?:Self|Himself|Herself)$/.test(name));
}

/** Loads every season, 20 per request (TMDB's limit for append_to_response). */
async function seasons(tmdbId, numbers, language) {
  const requests = [];
  for (let i = 0; i < numbers.length; i += 20) {
    const append = numbers.slice(i, i + 20).map((n) => `season/${n}`).join(',');
    requests.push(tmdb(`/tv/${tmdbId}`, { language, append_to_response: append }));
  }
  const pages = Object.assign({}, ...(await Promise.all(requests)));
  return numbers.flatMap((n) => (pages[`season/${n}`] || {}).episodes || []);
}

async function episodes(id, details, hasAlbanian) {
  const numbers = (details.seasons || []).map((season) => season.season_number);
  const [english, albanian] = await Promise.all([
    seasons(details.id, numbers, 'en-US'),
    hasAlbanian ? seasons(details.id, numbers, 'sq-AL') : [],
  ]);
  const local = new Map(albanian.map((e) => [e.id, clean(e.overview)]));
  const need = english.filter((e) => clean(e.overview) && !local.get(e.id)).slice(-MAX_EPISODES).map((e) => clean(e.overview));

  // Long shows may need more time than a viewer should wait. The work then goes on in the
  // background, and the next visit gets the rest.
  const done = new Map();
  let timer;
  const work = translateAll(need, { title: clean(details.name), names: characterNames(details) }, 3).then((x) => x.forEach((v, k) => done.set(k, v)));
  await Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, EPISODE_WAIT); })]);
  clearTimeout(timer);

  const videos = english.map((e) => {
    const text = clean(e.overview);
    return {
      id: `${id}:${e.season_number}:${e.episode_number}`,
      title: (clean(e.name) || `Episode ${e.episode_number}`).replace(/^episode\s+(\d+)$/i, 'Episodi $1'),
      season: e.season_number,
      episode: e.episode_number,
      overview: local.get(e.id) || done.get(text) || text || undefined,
      thumbnail: e.still_path || '',
      released: e.air_date ? new Date(e.air_date).toISOString() : undefined,
    };
  });
  return { videos, complete: need.every((text) => done.has(text)) };
}

/** A title from TMDB, with its story translated when nobody has written one in Albanian. */
async function fromTmdb(type, id) {
  const tmdbId = await tmdbIdOf(type, id);
  if (!tmdbId) return { page: null, ttl: HOUR };
  const details = await tmdb(`/${type === 'movie' ? 'movie' : 'tv'}/${tmdbId}`, {
    language: 'en-US',
    append_to_response: 'translations,credits,videos',
  });
  const all = (details.translations && details.translations.translations) || [];
  const inLanguage = (code) => (all.find((x) => x.iso_639_1 === code) || {}).data || {};
  const original = details.original_language || 'en';
  const title = clean(details.title || details.name);
  const name = (original === 'sq' && clean(details.original_title || details.original_name)) || title;

  const sq = clean(inLanguage('sq').overview);
  let story = films.written(id, title) || films.story(id) || (original === 'sq' ? sq : '');
  let complete = true;
  if (!story) {
    const source = clean(details.overview) || clean(inLanguage(original).overview);
    if (!source) story = sq;
    else {
      const names = characterNames(details).filter((x) => source.includes(x));
      const albanian = await translate(source, { title, names });
      story = albanian || sq || source;
      complete = Boolean(albanian);
    }
  }
  const credits = details.credits || {};
  const videos = (details.videos && details.videos.results) || [];
  const trailer = videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.official) || videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer');
  const released = details.release_date || details.first_air_date;
  const page = {
    id, type, name, story,
    poster: details.poster_path, backdrop: details.backdrop_path,
    years: years(type, details),
    released: released ? new Date(released).toISOString() : undefined,
    runtime: details.runtime || (details.episode_run_time || [])[0] || (details.last_episode_to_air || {}).runtime || 0,
    genres: (details.genres || []).map((g) => GENRES[g.id] || g.name),
    cast: (credits.cast || []).slice(0, 10).map((x) => x.name),
    directors: type === 'movie' ? (credits.crew || []).filter((x) => x.job === 'Director').map((x) => x.name) : (details.created_by || []).map((x) => x.name),
    yt: trailer ? trailer.key : '',
  };
  if (type === 'series') {
    const list = await episodes(id, details, all.some((x) => x.iso_639_1 === 'sq'));
    page.videos = list.videos;
    complete = complete && list.complete;
  }
  return { page, ttl: complete ? (type === 'movie' ? LONG : SERIES_TTL) : PARTIAL };
}

async function build(type, id) {
  const film = type === 'movie' && films.byId.get(id);
  const rating = imdbRating(type, id);
  if (film && film.story) {
    const page = {
      id, type, name: film.name, story: film.story, poster: film.poster, backdrop: film.backdrop, years: String(film.year || ''),
      runtime: film.runtime, genres: film.genres.map(films.genreName), cast: film.cast, directors: film.directors, yt: film.yt, film,
    };
    page.rating = await rating;
    return { page, ttl: page.rating ? LONG : DAY };
  }
  const result = await fromTmdb(type, id);
  if (result.page) result.page.rating = await rating;
  return result;
}

// Requests for the same title share one lookup.
const cache = new Map(); // "type:id" -> { promise, expires }
function pageOf(type, id) {
  const key = `${type}:${id}`;
  const old = cache.get(key);
  if (old && old.expires > Date.now()) return old.promise;
  const entry = { expires: Infinity };
  entry.promise = build(type, id).then(
    (result) => {
      entry.expires = Date.now() + Math.min(result.ttl, DAY) * 1000;
      return result;
    },
    (err) => {
      if (cache.get(key) === entry) cache.delete(key);
      throw err;
    }
  );
  remember(cache, key, entry, 300);
  return entry.promise;
}

module.exports = { pageOf };
