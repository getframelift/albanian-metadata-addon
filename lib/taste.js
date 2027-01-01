'use strict';

/** What was watched, saved or started, and what that says: the base of every "for you" row. */

const store = require('./store');
const films = require('./films');
const { similarIds, tmdbIdOf } = require('./titles');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY = 200;
let history = []; // [{ id, type, points, at }], used when there is no store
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

/** How much an event says about liking a title. 0 says nothing, null takes the title back. */
function pointsFor({ action, currentTime, duration }) {
  if (action === 'libraryAdd') return 3;
  if (action === 'watched') return 2;
  if (action === 'playing') return 2; // Stremio only tells that something was started
  if (action === 'libraryRemove' || action === 'unwatched') return null;
  const part = Number(currentTime) / Number(duration);
  if (part >= 0.7) return 3;
  return part >= 0.15 ? 2 : 0;
}

async function record(type, videoId, extra) {
  const id = videoId.replace(/^shq:/, '').split(':')[0];
  const points = pointsFor(extra);
  if (!['movie', 'series'].includes(type) || !/^tt\d+$/.test(id) || points === 0) return;
  await changeHistory((list) => {
    const old = list.find((x) => x.id === id);
    const others = list.filter((x) => x.id !== id);
    if (points === null) return others;
    return [{ id, type, points: Math.max(points, old ? old.points : 0), at: Date.now() }, ...others];
  });
}

/** Points fade by about half every five weeks, so the rows follow the current taste. */
const weight = (x) => x.points * 0.98 ** ((Date.now() - x.at) / DAY_MS);

/**
 * seeds: films picked on the add-on's page; they count as loved and never fade.
 * Gives { movie, series: [{ id, weight, at }], seen: Set of IDs, taste } for the rows.
 */
async function profile(seeds = []) {
  const list = await readHistory();
  const seen = new Set(list.map((x) => x.id));
  const of = (type) => list.filter((x) => x.type === type).map((x) => ({ id: x.id, weight: weight(x), at: x.at })).sort((a, b) => b.weight - a.weight).slice(0, 40);
  const picked = seeds.filter((id) => !seen.has(id)).map((id) => ({ id, weight: 2.5, at: 0 }));
  const movie = of('movie').concat(picked);
  const taste = films.tasteOf(movie);
  const key = `${movie.map((x) => x.id).join()}|${Math.floor(Date.now() / DAY_MS)}`;
  return { movie, series: of('series'), seen: new Set([...seen, ...seeds]), taste, key };
}

/** "Sepse të pëlqeu …": up to two films with enough others like them; each day another pair. */
function becauseOf(me, day) {
  const ok = me.movie.filter((x) => films.byId.has(x.id) && films.similar(films.byId.get(x.id), me.seen).length >= 12);
  if (!ok.length) return [];
  const recent = ok.filter((x) => x.at).sort((a, b) => b.at - a.at)[0];
  const rest = ok.filter((x) => x !== recent).sort((a, b) => films.jitter(day + a.id) - films.jitter(day + b.id));
  return [recent, ...rest].filter(Boolean).slice(0, 2).map((x) => films.byId.get(x.id));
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

module.exports = { becauseOf, profile, record, seriesFor };
