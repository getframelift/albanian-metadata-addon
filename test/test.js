'use strict';

/** Starts the add-on with stand-ins for the other sites and asks it everything the two apps ask. */

const PORT = 7098;
const at = `http://127.0.0.1:${PORT}`;
Object.assign(process.env, {
  TMDB_API_KEY: 'test', TMDB_BASE: at, CINEMETA_BASE: `${at}/cinemeta`, SUBS_BASE: `${at}/subs`, GEMINI_BASE: at, GEMINI_API_KEY: 'test', REDIS_URL: '',
});
const films = require('../lib/films');
const titles = require('../lib/titles');
const { app } = require('../index');

let good = 0, bad = 0;
const ok = (name, yes, more = '') => {
  if (yes) good += 1; else bad += 1;
  console.log(`${yes ? '  ok ' : 'FAIL '} ${name}${yes ? '' : ` ${more}`}`);
};

(async () => {
  const other = require('./tmdb').listen(PORT);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, cache: res.headers.get('cache-control') || '', cors: res.headers.get('access-control-allow-origin'), text: await res.clone().text(), json: await res.json().catch(() => null) };
  };
  const names = (x) => x.json.metas.map((m) => m.name);
  await titles.getReady();

  // --- the two manifests
  const nuvio = await get('/manifest.json');
  const stremio = await get('/stremio/manifest.json');
  ok('Nuvio: IMDb IDs, tells what is watched', nuvio.json.idPrefixes.join() === 'tt' && nuvio.json.resources.includes('player') && nuvio.json.resources.includes('library'));
  ok('Stremio: under 8 KB, also with two films that name rows', Buffer.byteLength(stremio.text) < 7600, Buffer.byteLength(stremio.text));
  ok('open to every app (CORS)', stremio.cors === '*');
  ok('no streams are offered', ![...nuvio.json.resources, ...stremio.json.resources].some((r) => (r.name || r) === 'stream'));
  ok('every row has its own ID and name', new Set(stremio.json.catalogs.map((c) => c.type + c.id)).size === stremio.json.catalogs.length);

  // --- every row of the home screen
  const rows = stremio.json.catalogs.filter((c) => !c.extra.some((e) => e.isRequired));
  ok('at least 30 rows', rows.length >= 30, rows.length);
  const first = new Map();
  for (const c of rows) {
    const x = await get(`/stremio/catalog/${c.type}/${c.id}.json`);
    const metas = x.json.metas;
    const min = c.id === 'shqip-top10' ? 10 : 12;
    ok(`row "${c.name}" (${metas.length})`, metas.length >= min && metas.every((m) => m.id.startsWith('shq:tt') && m.name && m.poster && m.type === c.type), metas.length);
    const silent = metas.slice(0, 20).filter((m) => !m.description).length;
    ok('  its first 20 have Albanian stories', silent <= 1, silent);
    ok('  films start with their IMDb ID', c.type === 'series' || metas.every((m) => `shq:${m.behaviorHints.defaultVideoId}` === m.id));
    if (c.type === 'movie') metas.slice(0, 6).forEach((m) => first.set(m.id, (first.get(m.id) || 0) + 1));
    ok('  no film twice', new Set(metas.map((m) => m.id)).size === metas.length);
  }
  const twice = [...first.values()].filter((n) => n > 1).length;
  ok('rows open with different films', twice / first.size < 0.15, `${twice} of ${first.size}`);

  // --- every genre and micro-genre
  for (const type of ['movie', 'series']) {
    const all = nuvio.json.catalogs.find((c) => c.type === type && c.name === 'Zhanre').extra[0].options;
    const empty = [];
    for (const g of all) if (!(await get(`/catalog/${type}/shqip-zhanre/genre=${encodeURIComponent(g)}.json`)).json.metas.length) empty.push(g);
    ok(`${all.length} genres for ${type}, none empty`, all.length > 10 && (type === 'series' || !empty.length), empty.join());
  }
  const p1 = names(await get('/catalog/movie/shqip-zhanre/genre=Aksion.json')), p2 = names(await get('/catalog/movie/shqip-zhanre/genre=Aksion&skip=40.json'));
  ok('the next page goes on where the first ended', p1.length === 40 && p2.length === 40 && !p2.some((n) => p1.includes(n) && films.FILMS.filter((f) => f.name === n).length < 2));

  // --- what someone likes
  const seeds = ['Gladiator', 'Braveheart', 'Saving Private Ryan'].map((n) => films.FILMS.find((f) => f.name === n));
  const tail = seeds.map((f) => `-${Number(f.id.slice(2)).toString(36)}`).join('');
  const mine = await get(`/stremio${tail}/catalog/movie/shqip-per-ty.json`);
  const like = mine.json.metas.slice(0, 15).filter((m) => m.genres.some((g) => ['Luftë', 'Historikë', 'Aksion'].includes(g))).length;
  ok('picked war films bring films of that kind', like >= 10, `${like} of 15: ${names(mine).slice(0, 15).join(', ')}`);
  ok('a picked film is not recommended', !names(mine).includes('Gladiator'));
  const named = (await get(`/stremio${tail}/manifest.json`)).json.catalogs.filter((c) => c.name.startsWith('Sepse'));
  ok('the picked films name two rows', named.length === 2 && named[0].name.includes('Gladiator'));
  ok('an unknown address is refused', (await get('/stremio-!!/manifest.json')).status === 404);

  // --- what is watched, as both apps tell it
  await get('/player/movie/tt0110912/action=stop&currentTime=9000&duration=10000.json');
  const nobody = await get('/stremio/subtitles/movie/tt0114369/videoHash=1.json');
  ok('subtitles: always empty, never kept', nobody.json.subtitles.length === 0 && nobody.cache === 'no-store');
  await new Promise((resolve) => setTimeout(resolve, 200));
  const after = await get('/manifest.json');
  ok('"Sepse të pëlqeu …" from what was watched', after.json.catalogs.filter((c) => /Pulp Fiction|Se7en/.test(c.name)).length === 2);
  const you = names(await get('/catalog/movie/shqip-per-ty.json'));
  ok('a watched film leaves "Filma për ty"', !you.includes('Pulp Fiction') && !you.includes('Se7en'));
  await get('/library/movie/tt0110912/action=unwatched.json');
  await new Promise((resolve) => setTimeout(resolve, 100));

  // --- search
  const find = async (q, type = 'movie') => names(await get(`/stremio/catalog/${type}/shqip-kerko/search=${encodeURIComponent(q)}.json`));
  ok('search: a title', (await find('gladiator'))[0] === 'Gladiator');
  ok('search: an actor', (await find('al pacino')).slice(0, 4).includes('Scarface'));
  ok('search: a micro-genre without ë', (await find('filma lufte')).slice(0, 8).includes('Saving Private Ryan'));
  ok('search: a film only TMDB knows', (await find('brand new')).includes('Brand New 1'));
  ok('search: series', (await find('show', 'series')).length > 0);

  // --- pages
  const film = (await get('/stremio/meta/movie/shq:tt0172495.json')).json.meta;
  ok('film page: story, rating, trailer, its own ID', film.id === 'shq:tt0172495' && film.description.length > 80 && film.trailerStreams.length === 1 && film.links.some((l) => l.category === 'imdb' && l.name === '8.5'));
  ok('film page: films like it and styles to open', film.links.filter((l) => l.category === 'Të ngjashme').length === 8 && film.links.some((l) => l.category === 'Stili'));
  const wanted = new Set(stremio.json.catalogs.find((c) => c.type === 'movie' && c.name === 'Zhanre').extra[0].options);
  ok('film page: every genre link exists in Stremio', film.links.filter((l) => l.url.includes('genre=')).every((l) => wanted.has(l.name)));
  const plain = (await get('/meta/movie/tt0172495.json')).json.meta;
  ok('Nuvio gets cast, director and genres', plain.id === 'tt0172495' && plain.cast.length > 2 && plain.director[0] === 'Ridley Scott' && plain.genres.includes('Aksion'));
  const show = (await get(`/stremio/meta/series/shq:tt${titles.WITH_SUBS[0][0]}.json`)).json.meta;
  ok('series page: episodes with IMDb IDs, in Albanian', show.videos.length === 3 && show.videos[0].id === `tt${titles.WITH_SUBS[0][0]}:1:1` && show.videos[0].title === 'Episodi 1' && /shqip/.test(show.videos[1].overview));
  const late = (await get('/meta/movie/tt99000002.json')).json.meta;
  ok('a film from TMDB gets its story translated', /shqip/.test(late.description), late.description);
  ok('a title nobody knows: null', (await get('/meta/movie/tt1.json')).json.meta === null);

  // --- the page of the add-on
  ok('the page opens', (await get('/')).text.includes('Shto në Stremio') && (await get(`/stremio${tail}/configure`)).status === 200);
  ok('films to pick, and search among them', (await get('/zgjidh.json')).json.length >= 60 && (await get('/zgjidh.json?q=taken')).json.some((f) => f.name === 'Taken'));

  console.log(`\n${good} passed, ${bad} failed`);
  server.close(); other.close();
  process.exit(bad ? 1 : 0);
})();
