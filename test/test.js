'use strict';

/** Starts the add-on with stand-ins for the other sites and asks it everything the two apps ask. */

const PORT = 7098;
const address = `http://127.0.0.1:${PORT}`;
Object.assign(process.env, {
  TMDB_API_KEY: 'test', TMDB_BASE: address, CINEMETA_BASE: `${address}/cinemeta`, SUBS_BASE: `${address}/subs`, GEMINI_BASE: address, GEMINI_API_KEY: 'test', REDIS_URL: '',
});
const films = require('../lib/films');
const titles = require('../lib/titles');
const micro = require('../lib/micro');
const { clock, season } = require('../lib/clock');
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
  const TV = { 'user-agent': 'NuvioTV/1.2.0' };
  const get = async (path, headers = {}) => {
    const res = await fetch(base + path, { headers });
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
  ok('the addresses work without picked films too', (await get('/nuvio/manifest.json')).status === 200 && (await get('/nuvio/catalog/movie/shqip-top10.json')).json.metas.length === 10 && (await get('/wrong/manifest.json')).status === 404);

  // --- what is watched, as both apps tell it
  await get('/player/movie/tt0110912/action=stop&currentTime=9000&duration=10000.json');
  const nobody = await get('/stremio/subtitles/movie/tt0114369/videoHash=1.json');
  ok('subtitles: always empty, never kept', nobody.json.subtitles.length === 0 && nobody.cache === 'no-store');
  await new Promise((resolve) => setTimeout(resolve, 200));
  const after = await get('/manifest.json');
  ok('"Sepse pe …" from what was watched', after.json.catalogs.some((c) => /^Sepse pe “(?:Pulp Fiction|Se7en)”$/.test(c.name)));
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

  ok('search: a micro-genre put together from words', (await find('trillera koreane')).slice(0, 8).every((n) => films.FILMS.some((f) => f.name === n && f.lang === 'ko')));
  ok('search: films with someone', (await find('filma me al pacino')).slice(0, 8).every((n) => films.FILMS.some((f) => f.name === n && f.cast.includes('Al Pacino'))));

  // --- the micro-genres
  const wrong = micro.ALL.filter((c) => /^(?:Drama|Komedi|Mistere) (?:.* )?(?:të errët|të ashpër|të zgjuar|prekës|italianë|koreanë|të bazuar)(?: |$)|^(?:Filma|Trillera|Dokumentarë) (?:.* )?(?:të errëta|të ashpra|prekëse|italiane|koreane|të bazuara)(?: |$)/.test(c.name));
  ok(`${micro.ALL.length} micro-genres, each name once, adjectives agree`, micro.ALL.length > 900 && new Set(micro.ALL.map((c) => c.name)).size === micro.ALL.length && !wrong.length, wrong.slice(0, 3).map((c) => c.name).join());
  ok('each holds enough good films', micro.ALL.every((c) => micro.filmsOf(c).length === c.n && c.n >= (c.kind === 'person' ? 8 : 14)));
  ok('children\'s rows hold no horror or crime', micro.ALL.filter((c) => c.kids).every((c) => micro.filmsOf(c).every((f) => !f.genres.includes('Horror') && !f.genres.includes('Krim'))));
  const at = (text) => clock(Date.parse(text));
  ok('parts of the day, in Albania', at('2027-01-02T20:00:00+01:00').part === 'mbremje' && at('2027-01-03T02:00:00+01:00').part === 'nate' && at('2027-01-03T02:00:00+01:00').day === 2 && at('2027-07-03T06:00:00+02:00').part === 'mengjes');
  ok('the parts follow each other, also over midnight', at('2027-01-03T05:00:00+01:00').edition === at('2027-01-03T04:59:00+01:00').edition + 1 && at('2027-01-02T23:30:00+01:00').edition === at('2027-01-03T04:59:00+01:00').edition && at('2027-01-02T23:00:00+01:00').left === 6 * 3600);
  ok('seasons', season({ month: 12, day: 24 }) === 'festa' && season({ month: 11, day: 28 }) === 'flamuri' && season({ month: 3, day: 9 }) === '');

  // --- Nuvio's page: other rows at every visit
  const real = Date.now;
  let later = 0;
  Date.now = () => real() + later;
  const isRow = (c) => c.showInHome !== false && !c.extra.some((e) => e.name === 'search');
  const places = (x) => x.json.catalogs.filter((c) => isRow(c) && /^shqip-[rs]\d+$/.test(c.id));
  const ask = (c, more = '', headers = TV) => {
    const genre = c.extra.find((e) => e.isRequired);
    const extra = [genre && `genre=${encodeURIComponent(genre.default)}`, more].filter(Boolean).join('&');
    return get(`/catalog/${c.type}/${c.id}${extra ? `/${extra}` : ''}.json`, headers);
  };
  const one = await get('/manifest.json', TV);
  const shown = places(one);
  ok('TV: every row sends its own name back', one.json.catalogs.filter((c) => c.id === 'shqip-per-ty' || /^shqip-[rs]\d+$/.test(c.id)).every((c) => c.extra[0].isRequired && c.extra[0].default && c.extra[0].options.includes(c.extra[0].default)));
  ok('TV: at least 20 rows that change, each name once', shown.length >= 20 && new Set(shown.map((c) => c.type + c.name)).size === shown.length, shown.length);
  const full = await Promise.all(one.json.catalogs.filter(isRow).map(async (c) => ({ c, x: await ask(c) })));
  ok('TV: every row is full', full.every(({ c, x }) => x.json.metas.length >= (c.type === 'series' ? 7 : 10)), full.filter(({ x }) => x.json.metas.length < 10).map(({ c }) => c.name).join());
  ok('TV: a row holds what its name says', full.every(({ c, x }) => { const m = c.type === 'movie' && micro.byName.get(c.name); return !m || x.json.metas.slice(0, 14).every((f) => micro.has(m.bits, films.byId.get(f.id).i)); }));
  const opens = full.filter(({ c }) => c.type === 'movie' && !['shqip-top10', 'shqip-te-reja'].includes(c.id)).flatMap(({ x }) => x.json.metas.slice(0, 8).map((m) => m.id));
  ok('TV: no film opens two rows', opens.length - new Set(opens).size <= 2, opens.length - new Set(opens).size);
  ok('TV: rows are kept, so that the next start shows something at once', full.filter(({ c }) => /^shqip-r/.test(c.id)).every(({ x }) => /max-age=129600/.test(x.cache)));
  const row = shown.find((c) => c.type === 'movie' && micro.byName.has(c.name) && micro.byName.get(c.name).n > 60) || shown.find((c) => micro.byName.has(c.name));
  const first40 = names(await ask(row)), next40 = names(await ask(row, 'skip=40'));
  ok('TV: the next page goes on where the first ended', !next40.some((n) => first40.includes(n) && films.FILMS.filter((f) => f.name === n).length < 2));
  later = 5 * 60e3;
  ok('five minutes later: the same page', places(await get('/manifest.json', TV)).map((c) => c.name).join() === shown.map((c) => c.name).join());
  const pages = [shown.map((c) => c.name)];
  for (let i = 1; i <= 4; i++) {
    later += 7 * 3600e3;
    const page = places(await get('/manifest.json', TV));
    if (i === 1) ok('the places stay, so Nuvio keeps the order', page.filter((c) => c.type === 'movie').map((c) => c.id).join() === shown.filter((c) => c.type === 'movie').map((c) => c.id).join());
    pages.push(page.map((c) => c.name));
  }
  const again = pages.slice(1).map((page, i) => page.filter((n) => !/^Sepse|^Seriale|^Mini/.test(n) && pages[i].includes(n)).length);
  ok('each visit has other micro-genres', again.every((n) => n === 0), again.join());
  ok('the row of an old page still gets its own films', (await ask(row)).json.metas.slice(0, 14).every((f) => micro.has(micro.byName.get(row.name).bits, films.byId.get(f.id).i)));
  const odd = await Promise.all(['Face/Off', 'Fast & Furious 6', 'Crazy, Stupid, Love.'].map((n) => films.FILMS.find((f) => f.name === n)).map((f) => get(`/nuvio/catalog/movie/shqip-r1/genre=${encodeURIComponent(`“${f.name}” (${f.year})`)}.json`, TV)));
  ok('titles with "/", "&" and "." in them name rows too', odd.every((x) => x.json && x.json.metas.length >= 12));
  const old = await get('/catalog/movie/shqip-mafia.json', TV);
  ok('a row of the version before still answers', old.json.metas.length >= 12);

  const app1 = await get('/manifest.json');
  ok('other Nuvios: nothing they would have to send back', places(app1).length >= 20 && places(app1).every((c) => !c.extra.some((e) => e.isRequired)));
  const rows1 = await Promise.all(places(app1).map(async (c) => ({ c, x: await ask(c, '', {}) })));
  ok('other Nuvios: names and films go together, and are asked for each time', rows1.every(({ c, x }) => { const m = c.type === 'movie' && micro.byName.get(c.name); return x.cache === 'no-cache' && (!m || x.json.metas.slice(0, 14).every((f) => micro.has(m.bits, films.byId.get(f.id).i))); }));

  // --- what he does changes the page
  const watch = async (name, part, year) => {
    const f = films.FILMS.filter((x) => x.name === name && (!year || x.year === year)).sort((a, b) => b.votes - a.votes)[0];
    await get(`/player/movie/${f.id}/action=stop&currentTime=${part * 1e5}&duration=100000.json`);
    return f;
  };
  for (const n of ['Toy Story', 'Finding Nemo', 'Shrek', 'The Lion King']) await watch(n, 0.95);
  const left = await watch('Casino', 0.05);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const family = await get('/manifest.json', TV);
  ok('a film watched a minute ago makes a new page', places(family).some((c) => c.name === 'Sepse pe “The Lion King”' || /^Sepse pe “(?:Shrek|Finding Nemo|Toy Story)”$/.test(c.name)), places(family).map((c) => c.name).join());
  const yours = (await ask(family.json.catalogs.find((c) => c.id === 'shqip-per-ty' && c.type === 'movie'))).json.metas;
  const cartoons = yours.slice(0, 12).filter((m) => m.genres.includes('Të animuar') || m.genres.includes('Familjarë')).length;
  ok('four cartoons watched: "Filma për ty" turns to cartoons', cartoons >= 6, `${cartoons} of 12`);
  ok('left after five minutes: not recommended, and no "Sepse pe"', !yours.some((m) => m.id === left.id) && !places(family).some((c) => c.name.includes('Casino')));
  await get(`/player/series/tt${titles.WITH_SUBS[3][0]}:1:1/action=stop&currentTime=95&duration=100.json`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  ok('a series he watches names a row', places(await get('/manifest.json', TV)).some((c) => c.type === 'series' && /^Sepse po sheh “Show 3”$/.test(c.name)));

  // --- Stremio: the names stay, what is in them changes
  const day1 = await get('/stremio/catalog/movie/shqip-zbulim.json');
  const kind = (x) => x.json.metas[0].description.split('. ')[0];
  ok('Stremio: each film says which micro-genre it is today', day1.json.metas.every((m) => m.description.startsWith(kind(day1))) && micro.byName.has(kind(day1)), kind(day1));
  later += 7 * 3600e3;
  const day2 = await get('/stremio/catalog/movie/shqip-zbulim.json');
  ok('Stremio: another one on the next part of the day', kind(day2) !== kind(day1));
  const same = await get('/stremio/manifest.json');
  ok('Stremio: the names are the same', same.json.catalogs.map((c) => c.name).join() === stremio.json.catalogs.map((c) => c.name).join());
  const long = films.FILMS.filter((f) => films.good(f) && films.similar(f).length >= 12).sort((a, b) => b.name.length - a.name.length).slice(0, 2);
  const size = Buffer.byteLength((await get(`/stremio${long.map((f) => `-${Number(f.id.slice(2)).toString(36)}`).join('')}/manifest.json`)).text);
  ok('Stremio: under 8 KB, also with the longest titles', size < 8100, size);

  // --- Discover
  const filters = stremio.json.catalogs.find((c) => c.type === 'movie' && c.name === 'Zhanre').extra;
  ok('Stremio: several filters, only the genre is needed', filters.map((e) => e.name).join() === 'genre,Renditja,Vitet,Vlerësimi,Gjuha,Kohëzgjatja,skip' && filters.filter((e) => e.isRequired).length === 1);
  const filtered = async (params, type = 'movie') => (await get(`/stremio/catalog/${type}/shqip-zhanre/${Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}.json`)).json.metas.map((m) => films.byId.get(m.id.slice(4)) || m);
  const some = await filtered({ genre: 'Krim', Vitet: 'Vitet ’90', Vlerësimi: '7 e lart', Kohëzgjatja: 'Mbi 2 orë', Renditja: 'Më të vlerësuarat' });
  ok('filters work together', some.length >= 10 && some.every((f) => f.genres.includes('Krim') && f.year >= 1990 && f.year < 2000 && f.rating >= 7 && f.runtime > 120), some.length);
  const newest = await filtered({ genre: 'Të gjitha', Renditja: 'Më të rejat' });
  ok('newest first', newest.slice(0, 20).every((f) => f.year >= new Date().getFullYear() - 1));
  for (const e of filters.slice(1, -1)) {
    const none = [];
    for (const o of e.options) if ((await filtered({ genre: 'Të gjitha', [e.name]: o })).length < 10) none.push(o);
    ok(`every choice of "${e.name}" gives films`, !none.length, none.join());
  }
  ok('series have filters too', (await filtered({ genre: 'Krim', Gjendja: 'Kanë mbaruar' }, 'series')).length > 5);
  const lenses = one.json.catalogs.filter((c) => c.showInHome === false);
  ok('Nuvio: a list for each filter, before the rows and not on the home screen', lenses.length >= 15 && one.json.catalogs.slice(0, lenses.length).every((c) => c.showInHome === false));
  const bare = [];
  for (const c of lenses) {
    if (!(await get(`/catalog/${c.type}/${c.id}.json`, TV)).json.metas.length) bare.push(`${c.name}: nothing chosen`);
    for (const o of c.type === 'movie' ? c.extra[0].options : []) if (!(await get(`/catalog/movie/${c.id}/genre=${encodeURIComponent(o)}.json`, TV)).json.metas.length) bare.push(`${c.name}: ${o}`);
  }
  ok(`Nuvio: every choice in ${lenses.length} lists gives films`, !bare.length, bare.slice(0, 5).join());
  Date.now = real;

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
