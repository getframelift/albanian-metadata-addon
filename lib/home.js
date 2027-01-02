'use strict';

/**
 * The home screen of one viewer, made anew each time he opens the app, the way Netflix does it:
 *
 *   1. Candidates: about 1,000 micro-genres of films (micro.js), those of series (series.js), rows
 *      behind what he watched ("Sepse pe …"), and what he may want to see again.
 *   2. Each gets points: how well its best films suit him, how much it says about him in particular,
 *      whether it fits this hour and season, and whether he has seen this row lately.
 *   3. They are picked one by one. A row loses points when it is like a row already on the page, and
 *      gains when it covers a side of his taste that the page doesn't have yet. Three places are
 *      kept for things he doesn't know he likes.
 *   4. In a row the order is drawn by lot, where better films have better odds: another visit, other
 *      films. What he saw many times without opening it goes down; no film opens two rows.
 */

const store = require('./store');
const films = require('./films');
const micro = require('./micro');
const series = require('./series');
const { clock, season } = require('./clock');
const { seriesFor } = require('./taste');
const { seriesWithSubs, similarIds } = require('./titles');

const { FILMS, jitter } = films;
const VISIT = 20 * 60 * 1000; // opened again after this long: another page
const FRONT = 10; // films of a row that no other row opens with
const DAY_MS = 24 * 60 * 60 * 1000;
const KIDS = new Set(['Animuar', 'Familjare']);

/** Luck that is the same for the same text: mostly small, sometimes large (Gumbel). */
const luck = (text) => Math.min(3, -Math.log(-Math.log(Math.min(0.999999, Math.max(1e-6, jitter(text))))));
const mean = (list) => (list.length ? list.reduce((n, x) => n + x, 0) / list.length : 0);

// --- One row: which films, in which order ---

/** Seen in a row many times and never opened: it goes down, and comes back after some days. */
function tired(times, day) {
  if (!times) return 0;
  return Math.min(0.9, 0.3 * Math.log2(1 + times[0] * 0.5 ** ((day - times[1]) / 5)));
}

/** Near the top: no two films of one saga, and other directors, actors and kinds of film in turn. */
function spread(scored, n = 30) {
  const waiting = scored.slice(0, Math.max(80, 2 * n));
  const out = [], sagas = new Set(), people = new Map();
  while (out.length < n && waiting.length) {
    let best = 0, most = -Infinity;
    const last = out.slice(-2).map((f) => f.genres[0]);
    for (let i = 0; i < waiting.length; i++) {
      const [f, points] = waiting[i];
      if (points <= most) break; // in order: nobody after this one can win
      let p = points;
      if (f.saga && sagas.has(f.saga)) p -= 3;
      for (const name of f.directors.slice(0, 1)) p -= 0.22 * (people.get(name) || 0);
      for (const name of f.cast.slice(0, 2)) p -= 0.1 * (people.get(name) || 0);
      if (last.length === 2 && last.every((g) => g === f.genres[0])) p -= 0.1;
      if (p > most) { most = p; best = i; }
    }
    const [f] = waiting.splice(best, 1)[0];
    out.push(f);
    if (f.saga) sagas.add(f.saga);
    for (const name of [...f.directors.slice(0, 1), ...f.cast.slice(0, 2)]) people.set(name, (people.get(name) || 0) + 1);
  }
  return out.concat(waiting.map((x) => x[0]), scored.slice(Math.max(80, 2 * n)).map((x) => x[0]));
}

/** now: { me, seed, day, tired: film's ID -> [times, day], used: IDs of films that already open a row } */
function rank(list, now, { chance = 0.2, suit = 1, lift, draw = 60 } = {}) {
  const { taste } = now.me;
  const scored = [], late = [];
  for (const f of list) {
    if (now.me.seen.has(f.id)) { late.push(f); continue; }
    const s = (taste ? suit * taste.fit[f.i] : 0) + (taste ? 0.45 : 0.7) * films.base(f) - tired(now.tired[f.id], now.day) + (lift ? lift(f) : 0) -
      (now.used.has(f.id) ? 2 : 0) - (f.votes < 150 && !f.albanian ? 0.2 : 0);
    scored.push([f, s]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  // The lot is drawn among the best of a row only: in a row of 400 films, pure luck would win.
  const first = scored.splice(0, Math.max(draw, scored.length * 0.25)).map(([f, s]) => [f, s + (taste ? chance : 1.3 * chance) * luck(now.seed + f.id)]);
  return spread(first.sort((a, b) => b[1] - a[1])).concat(scored.map((x) => x[0]), late);
}

/** "Filma për ty". For a stranger: films nearly everybody likes. */
const BEST = FILMS.filter((f) => micro.has(micro.USABLE, f.i) && f.votes >= 150);
function forYou(now) {
  const { taste } = now.me;
  const kids = taste ? [...KIDS].reduce((n, g) => n + (taste.genres.get(g) || 0), 0) : 0;
  const list = BEST.filter((f) => (kids > 0.12 || films.grownUp(f)) && (taste ? taste.fit[f.i] > 0.15 : f.rating >= 7 && f.votes >= 2000) && !now.me.seen.has(f.id));
  return rank(list, now, { chance: 0.14, suit: 1.25, draw: taste ? 110 : 220 }).slice(0, 120);
}

/** Films like one film: those its viewers liked too, then the ones those viewers liked. */
function likeFilm(f, now) {
  const points = new Map();
  f.near.forEach((n, i) => points.set(n, 1 - i / 40));
  f.near.slice(0, 12).forEach((n, i) => FILMS[n].near.slice(0, 10).forEach((k, j) => points.set(k, Math.max(points.get(k) || 0, 0.45 - i / 60 - j / 60))));
  const list = [...points.keys()].map((n) => FILMS[n]).filter((x) => x !== f && films.good(x) && x.story && !now.me.seen.has(x.id) && (x.saga !== f.saga || !f.saga || points.get(x.i) > 0.7));
  return rank(list, now, { chance: 0.1, suit: 0.35, lift: (x) => 1.5 * points.get(x.i) }).slice(0, 60);
}

// --- Which rows ---

/** What goes with an hour or a season: part of a micro-genre -> extra points. */
const HOURS = {
  mengjes: { ngrohte: 0.16, feelcom: 0.16, komedi: 0.08, dokument: 0.1, frymezo: 0.12, familje: 0.1, horror: -0.35, scary: -0.35, erret: -0.12 },
  pasdite: { aventure: 0.12, komedi: 0.08, familje: 0.08, west: 0.08, histori: 0.06, horror: -0.2, scary: -0.2 },
  mbremje: { aksion: 0.06, drame: 0.05, triler: 0.06, lart: 0.06, kryevepra: 0.08 },
  nate: { horror: 0.14, scary: 0.16, psyhr: 0.14, suspans: 0.14, mendje: 0.14, mind: 0.14, erret: 0.1, twist: 0.1, shkurt: 0.12, ngrohte: -0.1 },
};
const WEEKEND = { epic: 0.14, aksion: 0.06, aventure: 0.08, adrenal: 0.08, blockact: 0.12, famadv: 0.15, heart: 0.1, anicom: 0.1 };
const WEEKDAY = { shkurt: 0.12 };
const SEASONS = {
  festa: { xmas: 0.9, ngrohte: 0.12, heart: 0.15, famadv: 0.1, familje: 0.12 },
  halloween: { horror: 0.4, scary: 0.5, ghost: 0.4, demon: 0.35, vamp: 0.35, zombie: 0.35, slash: 0.35 },
  flamuri: { sq: 0.6 }, dashuria: { romance: 0.4, romcom: 0.5, romdr: 0.4, sweet: 0.4, wedd: 0.3 }, vera: { sea: 0.2, aventure: 0.1, road: 0.15 },
};
function hourPoints(tokens, at) {
  const maps = [HOURS[at.part], at.weekend ? WEEKEND : at.part === 'mbremje' ? WEEKDAY : {}, SEASONS[season(at)] || {}];
  return tokens.reduce((n, t) => n + maps.reduce((k, map) => k + (map[t] || 0), 0), 0);
}

/** How the films of a row are divided over the genres; and all films together, for a stranger. */
const mixes = new Map();
function genreMix(key, list) {
  if (!mixes.has(key)) {
    const mix = new Map();
    for (const x of list) for (const g of x.genres.slice(0, 2)) mix.set(g, (mix.get(g) || 0) + 1 / (list.length * Math.min(2, x.genres.length)));
    mixes.set(key, mix);
  }
  return mixes.get(key);
}
const EVERYONE = genreMix('*', BEST.filter(films.grownUp));

/** At most so many rows of one sort on a page. */
const MOST = { person: 3, era: 2, worth: 2, origin: 3, special: 3 };

/**
 * Picks rows one after the other. all: candidates; suits: film or series -> 0 to 1 (or null);
 * good: how good a title is; alike: how much two rows are the same.
 */
function picker({ all, total, listOf, suits, good, alike, now, at, mix, sure, kids, seen }) {
  const liked = new Map(now.liked.map((x) => [x.id, x.weight]));
  const sum = [...liked.values()].reduce((n, x) => n + x, 0) || 1;
  const pool = [];
  for (const c of all) {
    if (c.season && c.season !== season(at)) continue;
    if (c.kids && !kids) continue;
    const gap = now.visit - (now.keys[c.key] === undefined ? -99 : now.keys[c.key]);
    if (gap <= 3) continue; // on one of the last three pages
    const list = listOf(c).filter((x) => !seen.has(x.id));
    if (list.length < FRONT) continue;
    const fit = suits ? mean(list.map(suits).sort((a, b) => b - a).slice(0, 12)) : 0;
    const quality = Math.min(1, mean(list.map(good).sort((a, b) => b - a).slice(0, 12)));
    const mine = listOf(c).reduce((n, x) => n + (liked.get(x.id) || 0), 0) / sum;
    const lift = suits ? Math.max(-1, Math.min(3, Math.log2((mine + 0.03) / (c.n / total + 0.03)))) / 3 : 0;
    pool.push({
      c, list, fit, quality,
      points: (suits ? 0.9 * fit + 0.3 * quality + 0.45 * sure * lift : quality) + hourPoints(c.tokens, at) + (c.tokens.includes('sq') ? 0.1 : 0) +
        0.07 * (c.tokens.length - 1) - (gap < 99 ? 0.4 * Math.exp(-(gap - 4) / 6) : 0) + 0.12 * Math.min(2, now.wins[c.key] || 0) - 0.06 * c.tokens.filter((t) => now.lately.has(t)).length,
      known: gap < 99, near: 0,
    });
  }
  const chosen = [];
  const covered = new Map();
  const heads = new Map();
  const kinds = new Map();
  const said = new Map(); // parts of the names already on the page
  const middle = pool.length ? [...pool].sort((a, b) => b.fit - a.fit)[Math.floor(pool.length / 3)].fit : 0;

  return (want) => {
    let best = null, most = -Infinity;
    const lastHead = chosen.length ? chosen[chosen.length - 1].head : '';
    for (const x of pool) {
      const { c } = x;
      if (x.out || (kinds.get(c.kind) || 0) >= (MOST[c.kind] || 99) || (c.kids && (kinds.get('kids') || 0) >= kids)) continue;
      if (want === 'person' && c.kind !== 'person') continue;
      if (want === 'season' && !c.tokens.some((t) => SEASONS[season(at)][t] >= 0.1)) continue;
      const genres = genreMix(c.key, listOf(c));
      let gain = 0;
      for (const [g, part] of genres) gain += part * ((mix.get(g) || 0) - (covered.get(g) || 0) / Math.max(1, chosen.length));
      let p = want === 'explore' && suits ? 0.5 * x.quality + 0.35 * (1 - Math.abs(x.fit - middle)) + (x.known ? 0 : 0.3) + 0.5 * hourPoints(c.tokens, at)
        : want === 'hour' ? 0.6 * x.points + 3 * hourPoints(c.tokens, at)
          : x.points;
      p += (want === 'explore' ? 0.2 : 1.1) * gain - 1.1 * x.near - 0.2 * c.tokens.reduce((n, t) => n + (t === c.head ? 0 : said.get(t) || 0), 0) - 0.1 * (heads.get(c.head) || 0) - (c.head === lastHead ? 0.25 : 0) + (want === 'explore' ? 0.16 : 0.09) * luck(now.seed + c.key);
      if (p > most) { most = p; best = x; }
    }
    if (!best || (want === 'person' && best.points < 0.9)) return null;
    best.out = true;
    const { c } = best;
    chosen.push(c);
    heads.set(c.head, (heads.get(c.head) || 0) + 1);
    kinds.set(c.kind, (kinds.get(c.kind) || 0) + 1);
    for (const t of c.tokens) said.set(t, (said.get(t) || 0) + 1);
    if (c.kids) kinds.set('kids', (kinds.get('kids') || 0) + 1);
    for (const [g, part] of genreMix(c.key, listOf(c))) covered.set(g, (covered.get(g) || 0) + part);
    for (const x of pool) {
      if (x.out) continue;
      x.near = Math.max(x.near, alike(c, x.c));
      // Too few films are left that don't already open another row.
      if (x.near > 0.3 && x.list.reduce((n, f) => n + !now.used.has(f.id), 0) < FRONT) x.out = true;
    }
    return c;
  };
}

// --- The page ---

/** Films behind "Sepse pe …": one of the last he watched, then others he liked, none like another. */
function reasons(me, now, want = 3) {
  const list = me.movie.filter((x) => films.byId.has(x.id) && (x.weight > 0.5 || x.at));
  const again = (x) => (now.keys[`w.${x.id}`] === now.visit - 1 ? 1.5 : 0); // on the last page too
  const last = list.filter((x) => x.at && x.seen && now.time - x.at < 14 * DAY_MS).sort((a, b) => b.at - a.at).slice(0, 4);
  const recent = last.map((x, i) => [x, -0.7 * i - again(x)]).sort((a, b) => b[1] - a[1]).map((p) => p[0])[0];
  const rest = list.filter((x) => x !== recent).map((x) => [x, Math.log(x.weight + 0.01) + 0.7 * luck(`${now.seed}why${x.id}`) - again(x)]).sort((a, b) => b[1] - a[1]).map((p) => p[0]);
  const out = [];
  for (const x of [recent, ...rest]) {
    if (!x || out.length >= want) continue;
    const f = films.byId.get(x.id);
    if (out.some((o) => o.f.near.includes(f.i) || f.near.includes(o.f.i) || (f.saga && f.saga === o.f.saga))) continue;
    if (likeFilm(f, now).length >= 12) out.push({ f, watched: x.seen });
  }
  return out;
}

const FALLBACK = ['krim', 'komedi', 'drame', 'aksion', 'fantazi', 'mister']; // series that aren't loaded yet
const ahead = (promise, ms, other) => {
  let timer;
  return Promise.race([promise.catch(() => other), new Promise((resolve) => { timer = setTimeout(resolve, ms, other); })]).finally(() => clearTimeout(timer));
};

/**
 * slots: [{ id, type, want }] in the order of the screen; want: 'you', 'because', 'micro', 'explore',
 * 'hour', 'season', 'person', 'again', or a fixed list (see rows.js). Gives [{ id, type, key, name, value, note, head }].
 */
async function compose(slots, me, state, at, now) {
  const all = await ahead(seriesWithSubs(), 3500, []);
  const scores = all.length && me.series.length ? await ahead(seriesFor(me), 4000, new Map()) : new Map();
  const known = new Map(all.map((x) => [x.id, x]));
  const taste = me.taste;
  const sure = taste ? taste.sure : 0;
  const mix = new Map([...new Set([...EVERYONE.keys(), ...(taste ? taste.genres.keys() : [])])].map((g) => [g, (1 - 0.8 * sure) * (EVERYONE.get(g) || 0) + 0.8 * sure * ((taste && taste.genres.get(g)) || 0)]));
  const childish = taste ? [...KIDS].reduce((n, g) => n + (taste.genres.get(g) || 0), 0) : 0;
  const daytime = at.part === 'mengjes' || at.part === 'pasdite';
  const kids = (childish > 0.3 ? 6 : childish > 0.08 ? 2 : 0) + ((at.weekend && daytime) || season(at) === 'festa' ? 1 : 0);
  const filmPick = picker({
    all: micro.ALL, total: micro.count(micro.USABLE), listOf: micro.filmsOf, suits: taste ? (f) => taste.fit[f.i] : null, good: (f) => films.base(f) / 1.45, alike: micro.alike,
    now: { ...now, liked: me.movie }, at, mix, sure, kids, seen: me.seen,
  });
  const fit = all.length ? series.fits(all, me, scores) : new Map();
  const suited = me.series.length || taste;
  const { all: kinds } = series.micros();
  const showMix = new Map([...new Set(all.flatMap((x) => x.genres))].map((g) => [g, mean(all.map((x) => (x.genres[0] === g || x.genres[1] === g ? 0.5 : 0)))]));
  const showPick = picker({
    all: kinds, total: all.length || 1, listOf: (c) => c.list, suits: suited ? (x) => fit.get(x.id) || 0 : null, good: series.base, alike: series.alike,
    now: { ...now, liked: me.series }, at, mix: showMix, sure: me.series.length ? me.series.length / (me.series.length + 3) : sure / 2, kids: 1, seen: me.seen,
  });
  const why = reasons(me, now);
  const shows = me.series.map((x) => ({ x: known.get(x.id), at: x.at })).filter((p) => p.x).sort((a, b) => b.at - a.at);
  const again = me.finished.filter((x) => films.byId.has(x.id) && Date.now() - x.at > 30 * DAY_MS).map((x) => films.byId.get(x.id));
  const rows = [];
  let spare = 0;

  for (const slot of slots) {
    const row = { id: slot.id, type: slot.type };
    let want = slot.want;
    if (slot.type === 'movie') {
      if (want === 'because' && !why.length) want = 'micro';
      if (want === 'again' && again.length < 8) want = 'micro';
      if (want === 'season' && !season(at)) want = 'micro';
      if (want === 'because') {
        const { f, watched } = why.shift();
        Object.assign(row, { key: `w.${f.id}`, name: `Sepse ${watched ? 'pe' : 'të pëlqeu'} “${f.name}”`, value: `“${f.name}” (${f.year})`, note: `Si “${f.name}”` });
      } else if (want === 'again') Object.assign(row, { key: 'again', name: 'Shihi përsëri', value: 'Shihi përsëri' });
      else if (['micro', 'explore', 'hour', 'person', 'season'].includes(want)) {
        const c = filmPick(want) || filmPick('micro');
        if (!c) continue;
        Object.assign(row, { key: c.key, name: c.name, value: c.name, note: c.name });
      } else Object.assign(row, { key: want === 'you' ? 'you' : `l.${slot.list}`, name: slot.name, fixed: true });
      const list = filmsIn(row, me, now);
      row.head = list.slice(0, FRONT).map((f) => f.id);
      row.head.forEach((id) => now.used.add(id));
    } else {
      if (want === 'because' && !shows.length) want = 'micro';
      if (want === 'because') {
        const { x } = shows.shift();
        Object.assign(row, { key: `w.${x.id}`, name: `Sepse po sheh “${x.name}”`, value: `“${x.name}”`, note: `Si “${x.name}”` });
      } else if (want === 'you') Object.assign(row, { key: 'you', name: slot.name, fixed: true });
      else {
        const c = showPick(want === 'explore' ? 'explore' : 'micro');
        const head = FALLBACK[spare % FALLBACK.length];
        if (!c) spare += 1;
        if (!c && spare > FALLBACK.length) continue;
        const name = c ? c.name : series.HEADS[head].n;
        Object.assign(row, { key: c ? c.key : head, name, value: name, note: name });
      }
      const list = all.length ? await showsIn(row, me, now, all, fit) : [];
      row.head = list.slice(0, 7).map((x) => x.id);
      row.head.forEach((id) => now.used.add(id));
    }
    rows.push(row);
  }
  return rows;
}

/** All films of a row, best first. Works from its key or its value alone, so an old page still opens. */
function filmsIn(row, me, now) {
  if (row.key === 'you') return forYou(now);
  if (row.key === 'again') return me.finished.map((x) => films.byId.get(x.id)).filter(Boolean).sort((a, b) => jitter(now.seed + b.id) - jitter(now.seed + a.id));
  if (row.key.startsWith('w.')) return likeFilm(films.byId.get(row.key.slice(2)), now);
  const name = row.key.startsWith('l.') ? row.key.slice(2) : null;
  const c = name ? micro.byName.get(name) : micro.byKey.get(row.key);
  const test = name && films.LISTS.get(name) ? films.LISTS.get(name).test : null;
  if (!c && !test) return [];
  const list = c ? micro.filmsOf(c) : FILMS.filter((f) => test(f) && micro.has(micro.USABLE, f.i) && films.grownUp(f));
  const more = test ? films.list(name, '', null).filter((f) => !list.includes(f) && f.story && (films.grownUp(f) || (c && c.kids))) : [];
  return rank(list, now).concat(more);
}

async function showsIn(row, me, now, all, fit) {
  const points = (x) => series.base(x) + 0.9 * (fit.get(x.id) || 0) - tired(now.tiredShows[x.id], now.day) - (now.used.has(x.id) ? 1.5 : 0) + 0.15 * luck(now.seed + x.id) - (me.seen.has(x.id) ? 4 : 0);
  const sort = (list) => list.map((x) => [x, points(x)]).sort((a, b) => b[1] - a[1]).map((p) => p[0]);
  if (row.key === 'you') return sort(all.filter((x) => !me.seen.has(x.id) && (me.series.length || !x.genres.includes('Të animuar'))));
  if (row.key.startsWith('w.')) {
    const x = all.find((y) => y.id === row.key.slice(2));
    const near = x ? series.similar(x, all, await ahead(similarIds('series', x.tm), 4000, []), me.seen) : [];
    return near.map((y, i) => [y, 1.6 * (1 - i / 40) + 0.3 * points(y)]).sort((a, b) => b[1] - a[1]).map((p) => p[0]);
  }
  const c = series.micros().all.find((y) => y.key === row.key);
  return c ? sort(c.list) : sort(all.filter((series.HEADS[row.key] || { test: () => false }).test));
}

// --- What is remembered of each viewer's page, per app ---

/**
 * { visit, at, edition, print, rows, label, times, movies, shows: title -> [times seen, day],
 *   keys: row -> last visit, wins: row -> how often he started something from it }
 */
const states = new Map(); // client -> state
const blank = () => ({ visit: 0, at: 0, rows: [], movies: {}, shows: {}, keys: {}, wins: {} });
async function stateOf(client) {
  if (!states.has(client)) {
    states.set(client, { ...blank(), ...((await store.get(`k6home:${client}`)) || {}) });
    if (states.size > 40) states.delete(states.keys().next().value);
  }
  return states.get(client);
}

/** The page that goes away: what stood on it was seen, and what he started from it was a good row. */
function lookBack(state, me, day) {
  const since = new Set(me.recent.filter((x) => x.at > state.at).map((x) => x.id));
  state.rows.forEach((row, place) => {
    const much = place < 8 ? 1 : place < 16 ? 0.5 : 0.25;
    const map = row.type === 'movie' ? state.movies : state.shows;
    (row.head || []).slice(0, 8).forEach((x) => {
      const old = map[x] || [0, day];
      map[x] = [Math.round((old[0] * 0.5 ** ((day - old[1]) / 5) + much) * 100) / 100, day];
      if (since.has(x) && !row.fixed) state.wins[row.key] = (state.wins[row.key] || 0) + 1;
    });
    if (!row.fixed) state.keys[row.key] = state.visit;
  });
  for (const map of [state.movies, state.shows]) for (const x of Object.keys(map)) if (map[x][0] * 0.5 ** ((day - map[x][1]) / 5) < 0.2) delete map[x];
  for (const key of Object.keys(state.keys)) if (state.visit - state.keys[key] > 40) delete state.keys[key];
}

const tokensOf = (rows) => new Set(rows.flatMap((row) => {
  const c = micro.byKey.get(row.key);
  return c ? c.tokens.filter((t) => !micro.HEADS[t] && !micro.ERAS[t]) : [];
}));
const nowOf = (state, me, at) => ({
  me, time: Date.now(), seed: `${state.visit}:${at.edition}:`, visit: state.visit, day: Math.floor(at.edition / 4), tired: state.movies, tiredShows: state.shows,
  keys: state.keys, wins: state.wins, lately: new Set(state.lately || []), used: new Set(),
});

/** One after another for each viewer: thirty rows are asked for at once, the page is made once. */
const turns = new Map();
function inTurn(client, task) {
  const last = turns.get(client) || Promise.resolve();
  const next = last.catch(() => {}).then(task);
  turns.set(client, next);
  next.catch(() => {}).finally(() => turns.get(client) === next && turns.delete(client));
  return next;
}

/**
 * The page of a viewer. `open`: the app asks which rows there are (so they may change): after
 * twenty minutes, or when something was watched, it is a new visit. Without it the rows stay, and
 * only what is in them changes with the part of the day.
 */
function pageOf(client, slots, me, { open = false, named = true, time = Date.now() } = {}) {
  return inTurn(client, async () => {
    const state = await stateOf(client);
    const at = clock(time);
    const fresh = !state.rows.length || state.slots !== slots.length || (open && (time - state.at > VISIT || state.print !== me.print)) || (!named && (state.edition !== at.edition || state.print !== me.print));
    if (!fresh && state.edition === at.edition) return state;
    if (fresh && state.rows.length) lookBack(state, me, Math.floor(at.edition / 4));
    if (fresh) {
      const lately = [...tokensOf(state.rows)];
      state.visit += 1;
      state.lately = lately;
      state.times = state.label === at.label ? (state.times || 1) + 1 : 1;
      const rows = await compose(slots, me, state, at, nowOf(state, me, at));
      Object.assign(state, { rows, at: time, print: me.print, slots: slots.length, label: at.label });
    } else {
      // The same rows on another part of the day: other films in them.
      const now = nowOf(state, me, at);
      const all = await ahead(seriesWithSubs(), 3500, []);
      const fit = all.length ? series.fits(all, me, await ahead(seriesFor(me), 4000, new Map())) : new Map();
      for (const row of state.rows) {
        const list = row.type === 'movie' ? filmsIn(row, me, now).slice(0, FRONT) : (await showsIn(row, me, now, all, fit)).slice(0, 7);
        row.head = list.map((x) => x.id);
        row.head.forEach((x) => now.used.add(x));
      }
    }
    state.edition = at.edition;
    state.salt = `${state.visit}:${at.edition}`;
    store.set(`k6home:${client}`, state, 40);
    return state;
  });
}

const lists = new Map(); // what a row held on its first page, so that its next page goes on from there
/** Everything in one row of the page: what it opens with, then the rest. */
async function listOf(client, state, row, me) {
  const key = `${client}|${state.salt}|${me.print}|${row.type}|${row.key}`;
  if (lists.has(key)) return lists.get(key);
  const at = clock();
  const now = nowOf(state, me, { edition: state.edition || at.edition });
  let list;
  if (row.type === 'movie') {
    const all = filmsIn(row, me, now);
    const head = (row.head || []).map((id) => films.byId.get(id)).filter((f) => f && (row.key === 'again' || !me.seen.has(f.id)));
    list = [...new Set([...head, ...all])];
  } else {
    const all = await seriesWithSubs();
    const known = new Map(all.map((x) => [x.id, x]));
    const fit = all.length ? series.fits(all, me, await ahead(seriesFor(me), 4000, new Map())) : new Map();
    const head = (row.head || []).map((id) => known.get(id)).filter((x) => x && !me.seen.has(x.id));
    list = [...new Set([...head, ...(await showsIn(row, me, now, all, fit))])];
  }
  if (list.length) lists.set(key, list);
  if (lists.size > 250) lists.delete(lists.keys().next().value);
  return list;
}

/** A row from its value alone ("Filma me grabitje", "“Gladiator” (2000)"): a page from before. */
function rowFrom(type, value = '') {
  if (type === 'movie') {
    const c = micro.byName.get(value);
    if (c) return { type, key: c.key, name: c.name, note: c.name };
    const [, name, year] = /^“(.+)” \((\d{4})\)$/.exec(value) || [];
    const f = name && FILMS.find((x) => x.name === name && String(x.year) === year);
    return f ? { type, key: `w.${f.id}`, note: `Si “${f.name}”` } : value === 'Shihi përsëri' ? { type, key: 'again' } : null;
  }
  const { byName, all } = series.micros();
  const c = byName.get(value);
  if (c) return { type, key: c.key, note: c.name };
  const head = Object.keys(series.HEADS).find((h) => series.HEADS[h].n === value);
  if (head) return { type, key: head };
  const [, name] = /^“(.+)”$/.exec(value) || [];
  const x = name && all.flatMap((m) => m.list).find((y) => y.name === name);
  return x ? { type, key: `w.${x.id}`, note: `Si “${x.name}”` } : null;
}

module.exports = { listOf, pageOf, rowFrom };
