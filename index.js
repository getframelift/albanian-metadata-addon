'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const { TMDB_API_KEY, image } = require('./lib/net');
const films = require('./lib/films');
const titles = require('./lib/titles');
const micro = require('./lib/micro');
const rows = require('./lib/rows');
const taste = require('./lib/taste');
const { pageOf } = require('./lib/meta');
const { NAME: TRANSLATOR } = require('./lib/translate');

const PORT = process.env.PORT || 7000;
const VERSION = require('./package.json').version;
const DAY = 24 * 60 * 60;

if (!TMDB_API_KEY) {
  console.error('TMDB_API_KEY is missing. Add it as an environment variable and restart.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Two addresses, because the two apps work differently
//   /manifest.json          Nuvio: titles keep their IMDb IDs. The add-on goes above Cinemeta.
//   /stremio/manifest.json  Stremio: titles get IDs of their own ("shq:tt0111161"), because Stremio
//                           always shows Cinemeta's English text for IMDb IDs. Streams and subtitles
//                           are still asked with the IMDb ID, so every other add-on works.
// "-1a2b-3c4d" after either name (/nuvio-…, /stremio-…) holds films picked on the add-on's page.
// ---------------------------------------------------------------------------

const OWN = 'shq:';
function readConfig(text) {
  const match = /^(nuvio|stremio)((?:-[0-9a-z]{1,7}){0,40})$/.exec(text || 'nuvio');
  if (!match) return null;
  const seeds = match[2].split('-').filter(Boolean).map((x) => `tt${String(parseInt(x, 36)).padStart(7, '0')}`);
  return { text: match[0], stremio: match[1] === 'stremio', seeds: seeds.filter((id) => films.byId.has(id)) };
}

/**
 * Which app asks (see rows.catalogs). Nuvio on a TV sends a row's `default` back since 1.2;
 * the other Nuvios don't say who they are, and get rows that work in every version.
 */
function modeOf(config, req) {
  if (config.stremio) return 'stremio';
  const [, major, minor] = /^NuvioTV\/(\d+)\.(\d+)/.exec(req.get('user-agent') || '') || [];
  return Number(major) > 1 || (major === '1' && Number(minor) >= 2) ? 'tv' : 'app';
}

const baseOf = (req, config) => `${req.protocol}://${req.get('host')}/${config.text}`;
const logoOf = (id) => `https://images.metahub.space/logo/medium/${id}/img`;
const minutes = (n) => (n ? `${n} min` : undefined);

/** A title in a row. Works for Kinoteka's films and for TMDB's titles alike. */
function preview(x, config, note) {
  const type = x.type || 'movie';
  const story = x.short || x.story || '';
  return {
    id: config.stremio ? OWN + x.id : x.id,
    type,
    name: x.name,
    poster: image('w500', x.poster),
    posterShape: 'poster',
    background: image('w1280', x.backdrop),
    landscapePoster: config.stremio ? undefined : image('w780', x.backdrop),
    logo: logoOf(x.id),
    description: [note, story].filter(Boolean).join('. ') || undefined,
    releaseInfo: x.years || (x.year ? String(x.year) : undefined),
    runtime: minutes(x.runtime),
    genres: x.type ? x.genres : x.genres.map(films.genreName),
    imdb_id: config.stremio ? undefined : x.id,
    behaviorHints: type === 'movie' ? { defaultVideoId: x.id } : undefined,
  };
}

/** The words under a film's page in Stremio: each opens a search, a genre or another film. */
function links(page, config, base) {
  const discover = (genre) => `stremio:///discover/${encodeURIComponent(`${base}/manifest.json`)}/${page.type}/${rows.DISCOVER}?genre=${encodeURIComponent(genre)}`;
  const find = (name) => `stremio:///search?search=${encodeURIComponent(name)}`;
  const known = page.type === 'movie' ? (g) => films.LISTS.has(g) : (g) => g in rows.SERIES_LISTS;
  const out = [];
  const add = (category, name, url) => out.push({ category, name, url });
  if (page.rating) add('imdb', page.rating, `https://imdb.com/title/${page.id}`);
  page.genres.forEach((g) => add('Zhanri', g, known(g) ? discover(g) : find(g)));
  page.directors.slice(0, 2).forEach((name) => add(page.type === 'movie' ? 'Regjia' : 'Krijuar nga', name, find(name)));
  page.cast.slice(0, 6).forEach((name) => add('Aktorët', name, find(name)));
  if (page.film) {
    const first = { th: 0, mood: 1, kids: 2 }; // what it is about, then how it feels
    const styles = page.film.micro.map((m) => films.MICRO[m]).sort((a, b) => first[a.k] - first[b.k]).map((m) => m.n);
    styles.filter((name) => films.LISTS.has(name) && !rows.LEFT_OUT.has(name) && !page.genres.includes(name)).slice(0, 5).forEach((name) => add('Stili', name, discover(name)));
    films.similar(page.film).slice(0, 8).forEach((f) => add('Të ngjashme', f.name, `stremio:///detail/movie/${encodeURIComponent(OWN + f.id)}`));
  }
  return out;
}

function fullMeta(page, config, base) {
  const common = {
    id: config.stremio ? OWN + page.id : page.id,
    type: page.type,
    name: page.name,
    description: page.story || undefined,
    poster: image('w500', page.poster),
    background: image('w1280', page.backdrop),
    logo: logoOf(page.id),
    releaseInfo: page.years || undefined,
    released: page.released,
    runtime: minutes(page.runtime),
    trailers: page.yt ? [{ source: page.yt, type: 'Trailer' }] : [],
    trailerStreams: page.yt ? [{ title: page.name, ytId: page.yt }] : [],
    videos: page.videos && page.videos.map((v) => ({ ...v, thumbnail: image('w300', v.thumbnail) })),
    behaviorHints: page.type === 'movie' ? { defaultVideoId: page.id } : undefined,
  };
  if (config.stremio) return { ...common, links: links(page, config, base) };
  return { ...common, imdb_id: page.id, imdbRating: page.rating || undefined, genres: page.genres, cast: page.cast, director: page.directors };
}

async function manifest(config) {
  const me = await taste.profile(config.seeds);
  // Stremio keeps the names it got on the first day, so there only the picked films name a row.
  // Nuvio asks again at every start, and gets another page each time.
  const because = config.stremio ? config.seeds.map((id) => films.byId.get(id)).filter((f) => films.similar(f).length >= 12).slice(0, 2) : [];
  const page = config.stremio ? null : await rows.pageOf(config, config.mode, me, true);
  const types = ['movie', 'series'];
  return {
    id: 'community.albanian.metadata',
    version: VERSION,
    name: 'Metadata Shqip',
    description: 'Filma e seriale me titra shqip: zhanre, rekomandime dhe përshkrime në shqip. Pa video dhe pa titra.',
    logo: `${config.base.replace(/\/[^/]*$/, '')}/logo.png`,
    resources: config.stremio
      // "subtitles" always answers with an empty list: it is how Stremio tells that something was started.
      ? ['catalog', { name: 'meta', types, idPrefixes: [OWN, 'tt'] }, { name: 'subtitles', types, idPrefixes: ['tt'] }]
      // "player" and "library" are how Nuvio reports what is watched and saved.
      : ['catalog', 'meta', 'player', 'library'],
    types,
    idPrefixes: config.stremio ? [OWN, 'tt'] : ['tt'],
    catalogs: rows.catalogs({ mode: config.mode, page, because, pageSize: config.stremio ? 0 : 40 }),
    behaviorHints: { configurable: true },
  };
}

/** "skip=40&genre=Krim" */
const readExtra = (text) => Object.fromEntries(new URLSearchParams(text || ''));

async function catalog(config, type, id, extra) {
  const me = await taste.profile(config.seeds);
  const row = await rows.rowOf({ type, id, genre: extra.genre, query: extra.search, filters: extra }, me, config, config.mode);
  if (!row) return { body: { metas: [] }, ttl: 60 * 60 };
  const size = config.stremio ? 100 : 40;
  const skip = Math.max(0, Number(extra.skip) || 0);
  const page = row.list.slice(skip, skip + size);
  const plain = page.map((x) => x.x || x);
  // Only titles from TMDB can be without an Albanian story.
  const foreign = plain.filter((x) => x.type);
  const { list, complete } = foreign.length ? await titles.withStories(foreign) : { list: [], complete: true };
  const ready = new Map(list.map((x) => [x.id, x]));
  const metas = plain.map((x, i) => preview(ready.get(x.id) || x, config, page[i].note));
  return { body: { metas }, ttl: complete ? row.ttl : Math.min(row.ttl, 15 * 60) };
}

// ---------------------------------------------------------------------------
// Web server
// ---------------------------------------------------------------------------

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

/**
 * Apps keep an answer for `seconds`; after that they may show it once more while asking again.
 * 0: they ask each time whether it is still the same; null: never kept.
 */
function send(res, body, seconds) {
  res.set('Cache-Control', seconds === null ? 'no-store' : seconds === 0 ? 'no-cache' : seconds > 0 ? `public, max-age=${Math.round(seconds)}, stale-while-revalidate=${7 * DAY}, stale-if-error=${14 * DAY}` : 'no-store');
  res.json(body);
}

const PUBLIC = path.join(__dirname, 'public');
app.get(['/', '/configure', '/:config/configure'], (req, res) => res.set('Cache-Control', 'public, max-age=300').sendFile(path.join(PUBLIC, 'index.html')));
app.use(express.static(PUBLIC, { index: false, maxAge: '7d' }));
app.get('/health', (req, res) => send(res, { ok: true, version: VERSION, films: films.FILMS.length, microGenres: micro.ALL.length }, null));

/** The films to pick from on the add-on's page: the best known, a few of each kind. */
app.get('/zgjidh.json', (req, res) => {
  const q = String(req.query.q || '');
  const list = q ? films.search(q).slice(0, 30) : picks();
  send(res, list.map((f) => ({ id: Number(f.id.slice(2)).toString(36), name: f.name, year: f.year, poster: image('w185', f.poster) })), 60 * 60);
});
let picked = null;
function picks() {
  if (picked) return picked;
  const kinds = ['Krim', 'Aksion', 'Luftë', 'Dramë', 'Triler', 'Komedi', 'Western', 'Historikë', 'Aventurë', 'Fantashkencë', 'Mister', 'Romancë', 'Familjarë', 'Horror'];
  const lists = kinds.map((name) => films.list(name, 'zgjidh').filter((f) => f.votes > 1200).sort((a, b) => b.votes * b.rating - a.votes * a.rating));
  const out = new Set();
  for (let i = 0; out.size < 90 && i < 40; i++) for (const list of lists) if (list[i]) out.add(list[i]);
  picked = [...out];
  return picked;
}

const TYPES = new Set(['movie', 'series']);
const wrap = (handler) => (req, res) => handler(req, res).catch((err) => {
  console.error(`${req.path}: ${err.message}`);
  res.set('Cache-Control', 'no-store').status(500).json({ err: 'handler error' });
});
/** The same paths with and without "/nuvio…" or "/stremio…" in front; readConfig() refuses any other. */
const routes = (tail) => [`/:config${tail}`, tail];
const configured = (handler) => wrap(async (req, res) => {
  const config = readConfig(req.params.config);
  if (!config) return res.status(404).json({ err: 'unknown address' });
  config.base = baseOf(req, config);
  config.mode = modeOf(config, req);
  return handler(req, res, config);
});

app.get(routes('/manifest.json'), configured(async (req, res, config) => {
  res.vary('User-Agent');
  return send(res, await manifest(config), config.stremio ? 60 * 60 : 10 * 60);
}));

app.get([...routes('/catalog/:type/:id/:extra.json'), ...routes('/catalog/:type/:id.json')], configured(async (req, res, config) => {
  const { type, id, extra } = req.params;
  if (!TYPES.has(type)) return send(res, { metas: [] }, DAY);
  // Express decodes the path once, which would break "genre=Aksion & …": read it from the address itself.
  const rawExtra = extra === undefined ? '' : decodeExtra(req.path);
  const { body, ttl } = await catalog(config, type, id, readExtra(rawExtra));
  return send(res, body, ttl);
}));
const decodeExtra = (address) => address.slice(address.lastIndexOf('/') + 1).replace(/\.json$/, '');

app.get(routes('/meta/:type/:id.json'), configured(async (req, res, config) => {
  const { type } = req.params;
  const id = req.params.id.replace(OWN, '');
  if (!TYPES.has(type) || !/^tt\d+$/.test(id)) return send(res, { meta: null }, DAY);
  const { page, ttl } = await pageOf(type, id);
  return send(res, { meta: page ? fullMeta(page, config, config.base) : null }, ttl);
}));

/** Stremio starts something: remembered for "for you". There are never any subtitles here. */
app.get([...routes('/subtitles/:type/:id/:extra.json'), ...routes('/subtitles/:type/:id.json')], configured(async (req, res, config) => {
  if (config.stremio) taste.record(req.params.type, req.params.id, { action: 'playing' });
  return send(res, { subtitles: [] }, null);
}));
app.get([...routes('/player/:type/:id/:extra.json'), ...routes('/library/:type/:id/:extra.json')], configured(async (req, res) => {
  await taste.record(req.params.type, req.params.id, readExtra(decodeExtra(req.path)));
  return send(res, { success: true }, null);
}));

/** Writes to the log what the rows that depend on other sites hold, as a viewer gets them. */
async function lookOver() {
  // Under a name of its own: nobody sees these rows, so no film in them counts as seen.
  const config = { ...readConfig('stremio'), text: 'log', mode: 'stremio' };
  for (const [type, id] of [['movie', 'shqip-top10'], ['series', 'shqip-top10'], ['movie', 'shqip-te-reja'], ['series', 'shqip-per-ty'], ['series', 'shqip-krim'], ['series', 'shqip-turke'], ['movie', 'shqip-zbulim'], ['movie', 'shqip-ndryshe']]) {
    const { metas } = (await catalog(config, type, id, {})).body;
    const silent = metas.filter((m) => !m.description).length;
    console.log(`${id} (${type}): ${metas.length}, ${silent} without a story: ${metas.slice(0, 12).map((m) => `${m.name} ${m.releaseInfo || ''}`).join(' | ')}`);
    metas.slice(0, 2).forEach((m) => console.log(`  ${m.name}: ${m.description}`));
  }
}

if (require.main === module) {
  app.listen(PORT, () => {
    const mb = Math.round(process.memoryUsage().rss / 1e6);
    console.log(`Metadata Shqip ${VERSION} on port ${PORT}: ${films.FILMS.length} films, translator: ${TRANSLATOR}, ${mb} MB`);
    // Got ready before anyone asks: the series' names, today's lists and the new films.
    titles.getReady().then(() => lookOver()).catch((err) => console.warn(`Getting ready: ${err.message}`));
  });
}
module.exports = { app, fs };
