'use strict';

/**
 * Kinoteka's films: the ones with Albanian subtitles, each with its Albanian story, its genres and
 * micro-genres, and the films that people who liked it also liked. Everything here is worked out
 * from data/films.json, without asking any other site, so the rows answer at once.
 */

const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
const raw = JSON.parse(fs.readFileSync(path.join(DATA, 'films.json'), 'utf8'));

const MICRO = raw.micro; // [{ id, n: Albanian name, k: kind }]
const microAt = new Map(MICRO.map((m, i) => [m.id, i]));
const genreNames = { Animuar: 'Të animuar', Familjare: 'Familjarë', Dokumentar: 'Dokumentarë', Triller: 'Triler', Histori: 'Historikë', Historik: 'Historikë' };
const genreName = (g) => genreNames[g] || g;

/** One film. `near` holds places in FILMS, `micro` places in MICRO. */
const FILMS = raw.films.map((f, i) => ({
  i, id: `tt${f[0]}`, tm: Number(f[1]), name: f[2], year: f[3], rating: f[4], votes: f[5], runtime: f[6],
  genres: f[7].map((g) => raw.genres[g]), poster: f[8], backdrop: f[9], lang: f[10], cast: f[11], directors: f[12], yt: f[13],
  micro: f[14], computer: Boolean(f[15] & 1), oscar: Boolean(f[15] & 2), kids: Boolean(f[15] & 4), albanian: Boolean(f[15] & 8),
  near: f[16], story: f[17], saga: f[18], q: f[19] / 100, added: f[20], short: f[21] || f[17],
}));
const byId = new Map(FILMS.map((f) => [f.id, f]));

/** descriptions.json: IMDb ID -> [word from the title, story written by hand]. The word keeps a mistyped ID from doing harm. */
const handWritten = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'descriptions.json'), 'utf8'));
function written(id, title) {
  const [part, text] = handWritten[id] || [];
  return text && title.toLowerCase().includes(part.toLowerCase()) ? text : '';
}
for (const f of FILMS) {
  const text = written(f.id, f.name);
  if (text) f.story = f.short = text;
}
const byTmdb = new Map(FILMS.map((f) => [f.tm, f]));

const YEAR = () => new Date().getFullYear();
const has = (f, g) => f.genres.includes(g);

/** A number between 0 and 1 that is always the same for the same text. */
function jitter(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** The rule of Kinoteka's home screen: films people liked. The rest are found in "Zhanre" and by search. */
const good = (f) =>
  f.albanian ||
  (f.year >= YEAR() - 1 && f.votes >= 30 && f.rating >= 6) ||
  (f.rating >= 6.6 && f.votes >= 400) ||
  (f.rating >= 7.2 && f.votes >= 120);

/** How good and how well known, for someone we know nothing about. People's subtitles count a little. */
const base = (f) => f.q + 0.5 * Math.min(1, Math.log10(1 + f.votes) / 4.3) + (f.computer ? 0 : 0.12);

// --- Taste: from the films someone loved, watched or saved ---

const decade = (f) => `v${Math.floor(f.year / 10)}`;
/** What else a film says about someone, next to its micro-genres: [feature, how much it counts]. */
const featuresOf = (f) => [
  ...f.genres.slice(0, 4).map((g, i) => [`g:${g}`, i < 2 ? 1 : 0.6]), [decade(f), 0.5], [`l:${f.lang}`, f.lang === 'en' ? 0.2 : 0.9],
  ...f.cast.map((name) => [`p:${name}`, 0.55]), ...f.directors.slice(0, 2).map((name) => [`p:${name}`, 0.8]),
];
const known = new Map(); // film -> its features
const features = (f) => {
  if (!known.has(f)) known.set(f, featuresOf(f));
  return known.get(f);
};
const common = new Map(); // feature -> its part of all films

/**
 * liked, disliked: [{ id, weight }]; genres: what series add, genre -> weight.
 * Gives { fit: how much each film suits him (about 0 to 1), micro, genres: his mix of genres,
 * sure: 0 to 1, how much is known } or null for a stranger.
 */
function tasteOf(liked, disliked = [], genres = new Map()) {
  const mine = liked.filter((x) => byId.has(x.id));
  if (!mine.length && !genres.size) return null;
  if (!common.size) for (const f of FILMS) for (const [name] of features(f)) common.set(name, (common.get(name) || 0) + 1 / FILMS.length);
  const near = new Float32Array(FILMS.length);
  const micro = new Float32Array(MICRO.length);
  const other = new Map(); // feature -> weight
  let sum = 0;
  for (const { id, weight } of mine) {
    const f = byId.get(id);
    sum += weight;
    f.near.forEach((n, rank) => { near[n] += weight * (1 - rank / 30); });
    f.micro.forEach((m) => { micro[m] += weight; });
    features(f).forEach(([name]) => other.set(name, (other.get(name) || 0) + weight));
  }
  for (const [g, weight] of genres) {
    other.set(`g:${g}`, (other.get(`g:${g}`) || 0) + weight);
    if (!mine.length) sum += weight / genres.size;
  }
  // Left after ten minutes: what is like it goes down, less than a loved film lifts.
  for (const { id, weight } of disliked) {
    const f = byId.get(id);
    if (!f) continue;
    f.near.forEach((n, rank) => { near[n] += 0.5 * weight * (1 - rank / 30); });
    f.micro.forEach((m) => { micro[m] += 0.4 * weight; });
  }
  // Something says a thing only when it is more common among his films than among all films.
  for (let m = 0; m < micro.length; m++) micro[m] = Math.max(-0.2, micro[m] / sum - 1.5 * share[m]);
  for (const [name, weight] of other) {
    const more = weight / sum - 1.2 * (common.get(name) || 0);
    other.set(name, name[0] === 'p' ? Math.min(0.6, (more > 0 ? 1.6 : 1) * more) : Math.max(-0.2, more));
  }
  const top = Math.max(...near) || 1;
  const fit = new Float32Array(FILMS.length);
  for (const f of FILMS) {
    let t = 0;
    for (const m of f.micro) t += micro[m];
    let o = 0;
    for (const [name, much] of features(f)) o += much * (other.get(name) || 0);
    fit[f.i] = near[f.i] / top + 0.9 * (t / Math.sqrt(4 + f.micro.length)) + 0.45 * o;
  }
  // The same scale for everyone: 1 is as good as his best thirty.
  const scale = [...fit].sort((a, b) => b - a)[30] || 1;
  for (let i = 0; i < fit.length; i++) fit[i] = Math.max(-0.5, Math.min(1.3, fit[i] / scale));
  const mix = new Map();
  let all = 0;
  for (const [name, much] of [...mine.flatMap(({ id, weight }) => byId.get(id).genres.slice(0, 3).map((g) => [g, weight])), ...genres]) {
    mix.set(name, (mix.get(name) || 0) + much);
    all += much;
  }
  for (const [g, much] of mix) mix.set(g, much / all);
  return { fit, micro, genres: mix, sure: mine.length / (mine.length + 4) };
}
const share = MICRO.map(() => 0);
for (const f of FILMS) for (const m of f.micro) share[m] += 1 / FILMS.length;

/** No two films of one saga, and not one director after the other, near the top of a row. */
function mixed(films, n = 30) {
  const first = [], later = [], sagas = new Set(), people = new Map();
  for (const f of films) {
    const d = f.directors[0] || '';
    if (first.length < n && !(f.saga && sagas.has(f.saga)) && (people.get(d) || 0) < 2) {
      first.push(f);
      if (f.saga) sagas.add(f.saga);
      if (d) people.set(d, (people.get(d) || 0) + 1);
    } else later.push(f);
  }
  return first.concat(later);
}

// --- The lists behind the rows ---

const micro = (id) => {
  const m = microAt.get(id);
  return (f) => f.micro.includes(m);
};
/** Lists that are not micro-genres of Kinoteka: name and rule. */
const SPECIAL = {
  kryevepra: ['Kryevepra që duhet t’i shohësh', (f) => f.rating >= 7.7 && f.votes >= 1500],
  oscar: ['Fitues të Oscar-it', (f) => f.oscar],
  qesh: ['Komedi për të qeshur', (f) => f.genres[0] === 'Komedi' && !has(f, 'Dramë') && !has(f, 'Horror') && f.rating >= 6.2 && f.votes >= 500],
  perla: ['Perla të fshehura', (f) => f.rating >= 7.1 && f.votes >= 60 && f.votes <= 2500 && !f.albanian && f.year < YEAR() - 1],
  klasik: ['Klasikët e kinemasë', (f) => f.year && f.year < 1990 && f.rating >= 7 && f.votes >= 500],
  familje: ['Për gjithë familjen', (f) => f.kids && f.votes >= 200],
  shkurt: ['Filma nën 1 orë e 40 min', (f) => f.runtime >= 70 && f.runtime <= 100 && f.votes >= 300],
  shqiptare: ['Filma shqiptarë', (f) => f.albanian],
  te90: ['Filma të viteve ’90', (f) => f.year >= 1990 && f.year < 2000 && f.votes >= 300],
  te80: ['Filma të viteve ’80', (f) => f.year >= 1980 && f.year < 1990 && f.votes >= 300],
};
const LANGS = { it: 'Filma italianë', fr: 'Filma francezë', es: 'Filma spanjollë', tr: 'Filma turq', ko: 'Filma koreanë', ja: 'Filma japonezë', hi: 'Filma indianë', de: 'Filma gjermanë' };

/** Every genre and micro-genre by its Albanian name: name -> { test, lead } (lead: shown first). */
const LISTS = new Map();
for (const g of ['Aksion', 'Komedi', 'Dramë', 'Triller', 'Krim', 'Romancë', 'Aventurë', 'Fantashkencë', 'Fantazi', 'Horror', 'Mister', 'Luftë', 'Histori', 'Western', 'Familjare', 'Animuar', 'Dokumentar', 'Muzikë']) {
  if (FILMS.some((f) => has(f, g))) LISTS.set(genreName(g), { test: (f) => has(f, g), lead: (f) => f.genres[0] === g });
}
const GENRES = [...LISTS.keys()];
for (const key of Object.keys(SPECIAL)) LISTS.set(SPECIAL[key][0], { test: SPECIAL[key][1] });
const goodOnes = MICRO.map(() => 0);
for (const f of FILMS) if (good(f)) for (const m of f.micro) goodOnes[m] += 1;
MICRO.forEach((m, i) => {
  if (/^d\d{4}/.test(m.id)) return; // "Komedi të viteve ’90" and the like: too many to choose from
  if (!LISTS.has(m.n) && goodOnes[i] >= 10) LISTS.set(m.n, { test: micro(m.id), micro: m.id });
});
for (const lang of Object.keys(LANGS)) {
  if (FILMS.filter((f) => f.lang === lang).length >= 10) LISTS.set(LANGS[lang], { test: (f) => f.lang === lang });
}

/**
 * How much a film really belongs to a list: the part of the films like it that are in the list too.
 * "Blow" has a king of cocaine in its story; the films like it have no castles.
 */
const typical = new Map(); // name -> Float32Array
function belongs(name) {
  if (!typical.has(name)) {
    const { test } = LISTS.get(name);
    const inside = FILMS.map(test);
    typical.set(name, Float32Array.from(FILMS, (f) => (inside[f.i] && f.near.length ? f.near.reduce((n, k) => n + inside[k], 0) / f.near.length : 0)));
  }
  return typical.get(name);
}
/** Cartoons stay out of the grown-up rows of the home screen; they have rows of their own. */
const grownUp = (f) => !has(f, 'Animuar');

const nameOfMicro = (id) => (microAt.has(id) ? MICRO[microAt.get(id)].n : SPECIAL[id] ? SPECIAL[id][0] : null);

/** All films of a list: the good ones in this turn's order, then the rest by how good they are. */
function list(name, turn = '', taste = null) {
  const entry = LISTS.get(name);
  if (!entry) return [];
  const all = FILMS.filter(entry.test);
  if (name === SPECIAL.shqiptare[0]) {
    const score = (f) => (has(f, 'Dokumentar') || (f.runtime > 0 && f.runtime < 60) ? -9 : 0) + (f.story ? 1 : 0) + f.rating / 10 + Math.log10(1 + f.votes) + jitter(turn + f.id);
    return all.sort((a, b) => score(b) - score(a));
  }
  const own = entry.micro || entry.lead ? belongs(name) : null;
  const score = new Map(all.map((f) => [f, base(f) + 0.45 * jitter(turn + f.id) + (taste ? 1.1 * taste.fit[f.i] : 0) +
    (own ? 1.2 * Math.min(0.6, own[f.i]) - (own[f.i] < 0.12 ? 2 : 0) : 0) - (good(f) ? 0 : 5) - (entry.lead && !entry.lead(f) ? 2.5 : 0)]));
  return mixed(all.sort((a, b) => score.get(b) - score.get(a)));
}

/** Films that people who liked this one also liked. */
const similar = (f, skip = new Set()) => f.near.map((n) => FILMS[n]).filter((x) => good(x) && x.story && !skip.has(x.id));

/** This year's and last year's films people liked: the latest and the best known first. */
function newest() {
  const last = Math.max(...FILMS.map((f) => f.added));
  const score = (f) => base(f) + 1.3 * Math.exp(-(last - f.added) / (90 * 86400)) + (f.year === YEAR() ? 0.4 : 0);
  return FILMS.filter((f) => f.year >= YEAR() - 1 && f.votes >= 80 && f.rating >= 6).sort((a, b) => score(b) - score(a));
}

// --- Search: titles, actors, directors, genres and micro-genres, then words of the story ---

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const SMALL = new Set(['film', 'filma', 'filmat', 'filmi', 'me', 'dhe', 'per', 'te', 'e', 'i', 'ne', 'nga', 'nje', 'the', 'a', 'of', 'and', 'serial', 'seriale']);
let index = null;
function search(query) {
  const q = plain(query);
  if (q.length < 2) return [];
  if (!index) {
    const words = MICRO.map((m) => plain(m.n));
    index = FILMS.map((f) => ({
      f, name: plain(f.name), people: plain([...f.cast, ...f.directors].join(' , ')),
      kind: ` ${plain(f.genres.map(genreName).join(' '))} ${f.micro.map((m) => words[m]).join(' ')} `, story: ` ${plain(f.story)} `,
    }));
  }
  // The name of a genre or micro-genre gives that list: "filma lufte", "mafia", "western".
  const same = [...LISTS.keys()].find((name) => plain(name) === q || plain(name).replace(/^(?:filma|trillera|komedi|drama) (?:me |per )?/, '') === q);
  const words = q.split(' ').filter((w) => !SMALL.has(w));
  const need = words.length ? words : q.split(' ');
  const hits = [];
  for (const x of index) {
    let s = 0;
    if (x.name === q) s = 100;
    else if (x.name.startsWith(`${q} `) || x.name.startsWith(q)) s = 80;
    else if (` ${x.name}`.includes(` ${q}`)) s = 70;
    else if (need.every((w) => ` ${x.name}`.includes(` ${w}`))) s = 60;
    else if (q.length > 3 && x.people.includes(q)) s = 50;
    else if (q.length > 3 && need.every((w) => x.kind.includes(` ${w}`))) s = 30;
    else if (q.length > 3 && need.every((w) => x.story.includes(` ${w}`))) s = 10;
    if (s) hits.push([x.f, s + Math.min(9, base(x.f) * 3)]);
  }
  const found = hits.sort((a, b) => b[1] - a[1]).slice(0, 100);
  if (!same) return found.map((x) => x[0]);
  const exact = found.filter((x) => x[1] >= 70).map((x) => x[0]).slice(0, 3);
  return [...new Set([...exact, ...list(same), ...found.map((x) => x[0])])].slice(0, 100);
}

// --- Albanian stories of all the other films ---

const shards = new Map();
const told = new Map(); // id -> story, so that the rows of series don't read the same files again and again
/** The ready Albanian story of any film (about 30,000 more than the rows show), or ''. */
function story(id) {
  const film = byId.get(id);
  if (film) return film.story;
  if (told.has(id)) return told.get(id);
  const n = Number(id.slice(2)) % 64;
  if (!shards.has(n)) {
    let text = {};
    try { text = JSON.parse(fs.readFileSync(path.join(DATA, 'stories', `${n}.json`), 'utf8')); } catch { /* none */ }
    shards.set(n, text);
    if (shards.size > 12) shards.delete(shards.keys().next().value);
  }
  const text = shards.get(n)[id.slice(2)] || '';
  told.set(id, text);
  if (told.size > 4000) told.delete(told.keys().next().value);
  return text;
}

module.exports = {
  FILMS, GENRES, LISTS, MICRO, SMALL, SPECIAL, base, byId, byTmdb, genreName, good, grownUp, jitter, list, mixed, nameOfMicro, newest, plain, similar, search, story, tasteOf, written,
};
