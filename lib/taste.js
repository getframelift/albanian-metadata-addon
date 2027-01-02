'use strict';

/**
 * What was watched, saved, started or left after a few minutes, and what that says about someone.
 * Two memories at once, like Netflix: a long one (what he has always liked) and a short one (what
 * he is into this week). What he watches in the evening counts a little more in the evening.
 */

const store = require('./store');
const films = require('./films');
const { clock } = require('./clock');
const { FILM_GENRES } = require('./series');
const { knownSeries, similarIds, tmdbIdOf } = require('./titles');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY = 400;
let history = []; // [{ id, type, points, at, seen, n, ep }], used when there is no store
let cache = null; // the last answer of the store, kept for a few seconds

async function readHistory() {
  if (cache && Date.now() - cache.at < 15000) return cache.list;
  const list = (await store.get('history')) || history;
  cache = { list, at: Date.now() };
  return list;
}

/** Changes are made one after another, so that none gets lost. */
let lastChange = Promise.resolve();
function changeHistory(change) {
  lastChange = lastChange
    .then(async () => {
      const saved = await store.get('history');
      history = change(saved || history).slice(0, MAX_HISTORY);
      cache = null;
      if (saved !== undefined) await store.set('history', history);
    })
    .catch((err) => console.warn(`History was not saved: ${err.message}`));
  return lastChange;
}

/**
 * How much an event says about liking a title: { points, seen }. Below zero: started and left.
 * null: the event says nothing. `forget`: the title is taken back.
 */
function pointsFor({ action, currentTime, duration }, type) {
  if (action === 'libraryAdd') return { points: 2.2, seen: false };
  if (action === 'watched') return { points: 2.5, seen: true };
  if (action === 'playing') return { points: 2, seen: true }; // Stremio only tells that something was started
  if (action === 'libraryRemove') return { forget: 'saved' };
  if (action === 'unwatched') return { forget: 'all' };
  const part = Number(currentTime) / Number(duration);
  if (part >= 0.7) return { points: 3, seen: true };
  if (part >= 0.4) return { points: 2.2, seen: true };
  if (part >= 0.15) return { points: 1.4, seen: true };
  // Ten minutes into a film and gone. An episode left early says nothing about the series.
  if (action === 'stop' && type === 'movie' && part >= 0.02 && part < 0.12) return { points: -1, seen: true };
  return null;
}

async function record(type, videoId, extra) {
  const [id, ...episode] = videoId.replace(/^shq:/, '').split(':');
  if (!['movie', 'series'].includes(type) || !/^tt\d+$/.test(id)) return;
  const event = pointsFor(extra, type);
  if (!event) return;
  await changeHistory((list) => {
    const old = list.find((x) => x.id === id);
    const others = list.filter((x) => x.id !== id);
    if (event.forget) return old && event.forget === 'saved' && old.seen !== false ? list : others;
    // A film once liked stays liked, also when it is opened again for a minute.
    if (event.points < 0 && old && old.points > 0) return list;
    const ep = episode.join(':') || undefined;
    const n = ((old && old.n) || (old ? 1 : 0)) + (type === 'series' && ep && (!old || ep !== old.ep) ? 1 : 0);
    return [{
      id, type, at: Date.now(), points: event.points < 0 ? event.points : Math.max(event.points, old ? old.points : 0),
      seen: event.seen || Boolean(old && old.seen !== false), n: type === 'series' ? Math.max(1, n) : undefined, ep: type === 'series' ? ep || (old && old.ep) : undefined,
    }, ...others];
  });
}

/** Long and short memory together; a series counts more with every episode. */
function weight(x, now, part) {
  const days = Math.max(0, now - x.at) / DAY_MS;
  const memory = 0.55 * 0.5 ** (days / 75) + 0.45 * 0.5 ** (days / 6);
  const same = clock(x.at).part === part ? 1.2 : 1;
  const episodes = x.n > 1 ? 1 + Math.min(1, 0.15 * (x.n - 1)) : 1;
  return x.points * memory * same * episodes;
}

/**
 * seeds: films picked on the add-on's page; they count as loved and never fade.
 * Gives { movie, series, disliked: [{ id, weight, at }], recent, seen, taste, key } for the rows.
 */
const made = new Map(); // key -> profile, the last few
async function profile(seeds = [], now = Date.now()) {
  const list = await readHistory();
  const { part, edition } = clock(now);
  const print = list.length ? films.jitter(list.map((x) => `${x.id}${x.points}${x.n || ''}${x.seen}`).join()).toString(36).slice(2, 9) : '';
  const series = knownSeries();
  const key = `${seeds.join()}|${print}|${edition}|${series.length}`;
  if (made.has(key)) return made.get(key);

  const watched = new Set(list.filter((x) => x.seen !== false).map((x) => x.id));
  const all = new Set(list.map((x) => x.id));
  const of = (type) => list.filter((x) => x.type === type && x.points > 0).map((x) => ({ id: x.id, weight: weight(x, now, part), at: x.at, seen: x.seen !== false })).sort((a, b) => b.weight - a.weight).slice(0, 60);
  const picked = seeds.filter((id) => !all.has(id)).map((id) => ({ id, weight: 1.6, at: 0, seen: false }));
  const movie = of('movie').concat(picked);
  const shows = of('series');
  const disliked = list.filter((x) => x.type === 'movie' && x.points < 0).map((x) => ({ id: x.id, weight: weight(x, now, part), at: x.at }));

  // Someone who watches crime series gets crime films too.
  const genres = new Map();
  const card = new Map(series.map((x) => [x.id, x]));
  for (const x of shows) {
    const names = card.has(x.id) ? card.get(x.id).genres.flatMap((g) => FILM_GENRES[g] || []) : [];
    for (const g of names) genres.set(g, (genres.get(g) || 0) + (0.35 * x.weight) / Math.sqrt(names.length));
  }
  const me = {
    movie, series: shows, disliked, seen: new Set([...watched, ...seeds]), key, print: `${seeds.join()}|${print}`,
    recent: [...movie, ...shows].filter((x) => x.at && x.seen).sort((a, b) => b.at - a.at),
    finished: list.filter((x) => x.type === 'movie' && x.points >= 2.5 && x.seen !== false).map((x) => ({ id: x.id, at: x.at })),
    taste: films.tasteOf(movie, disliked, genres),
  };
  made.set(key, me);
  if (made.size > 12) made.delete(made.keys().next().value);
  return me;
}

/** TMDB IDs of series that go with the ones he watches, best first. */
async function seriesFor(me) {
  const scores = new Map();
  await Promise.all(me.series.slice(0, 10).map(async (x) => {
    const tm = await tmdbIdOf('series', x.id).catch(() => 0);
    if (!tm) return;
    (await similarIds('series', tm).catch(() => [])).forEach((id, rank) => scores.set(id, (scores.get(id) || 0) + x.weight * (1 - rank / 40)));
  }));
  return scores;
}

module.exports = { profile, record, seriesFor };
