'use strict';

/** A stand-in for TMDB, Cinemeta and OpenSubtitles, for the tests: no network needed. */

const http = require('http');
const films = require('../data/films.json').films;
const series = require('../data/series.json');

const SERIES = series.map(([n], i) => ({ imdb: `tt${n}`, id: 9000 + i }));
const LANGS = ['en', 'en', 'en', 'tr', 'es', 'ja'];
const tv = (x, i) => ({
  id: x.id, name: `Show ${i}`, original_language: LANGS[i % 6], first_air_date: '2015-01-01', last_air_date: '2019-01-01', status: 'Ended',
  poster_path: `/s${i}.jpg`, backdrop_path: `/sb${i}.jpg`, vote_count: 5000 - i * 10, vote_average: 8 - i / 100, popularity: 400 - i,
  genres: [[{ id: 80 }, { id: 18 }], [{ id: 35 }], [{ id: 10759 }, { id: 10765 }]][i % 3].map((g) => ({ ...g, name: 'x' })),
  overview: `The story of show ${i} and who it is about.`, external_ids: { imdb_id: x.imdb }, translations: { translations: [] },
  keywords: { results: [WORDS[i % 7], WORDS[(i * 3) % 7]].map((name, k) => ({ id: k, name })) }, number_of_seasons: 1 + (i % 8), number_of_episodes: 10 * (1 + (i % 8)),
  type: i % 9 ? 'Scripted' : 'Miniseries', networks: [{ name: 'HBO' }],
});
const WORDS = ['drug cartel', 'serial killer', 'police', 'hospital', 'kingdom', 'superhero', 'high school'];
const NEW = Array.from({ length: 8 }, (_, i) => ({
  id: 5000000 + i, imdb_id: `tt9900000${i}`, title: `Brand New ${i}`, original_language: 'en', release_date: '2026-11-01', poster_path: `/n${i}.jpg`, backdrop_path: `/nb${i}.jpg`,
  vote_count: 300, vote_average: 7, popularity: 90 - i, genres: [{ id: 28, name: 'Action' }], overview: `A brand new story number ${i} of the year.`, translations: { translations: [] }, runtime: 101,
}));

function answer(path, q) {
  let m;
  if ((m = /^\/find\/(tt\d+)/.exec(path))) {
    const s = SERIES.find((x) => x.imdb === m[1]);
    if (s) return { movie_results: [], tv_results: [{ id: s.id }] };
    const f = films.find((x) => `tt${x[0]}` === m[1]);
    const n = NEW.find((x) => x.imdb_id === m[1]);
    return { movie_results: f ? [{ id: Number(f[1]) }] : n ? [{ id: n.id }] : [], tv_results: [] };
  }
  if ((m = /^\/tv\/(\d+)$/.exec(path))) {
    const i = Number(m[1]) - 9000;
    if (!SERIES[i]) return null;
    const x = { ...tv(SERIES[i], i), seasons: [{ season_number: 1 }], credits: { cast: [{ name: 'Ann Actor', character: 'Detective Blue' }] }, videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'abc' }] }, created_by: [{ name: 'Cara Creator' }] };
    if (/season\/1/.test(q.append_to_response || '')) x['season/1'] = { episodes: [1, 2, 3].map((e) => ({ id: 100 * i + e, season_number: 1, episode_number: e, name: e === 1 ? 'Episode 1' : 'The Door', overview: `Something happens in part ${e}.`, air_date: '2015-01-0' + e, still_path: '/e.jpg' })) };
    return x;
  }
  if ((m = /^\/movie\/(\d+)$/.exec(path))) return NEW.find((x) => x.id === Number(m[1])) || null;
  if ((m = /^\/tv\/(\d+)\/recommendations/.exec(path))) return { results: [3, 7, 11].map((i) => ({ id: 9000 + i, vote_count: 500 })) };
  const page = Number(q.page) || 1;
  if (/^\/trending\/movie/.test(path)) return { results: films.slice((page - 1) * 10, page * 10).map((f) => ({ id: Number(f[1]) })).concat([{ id: 42 }]) };
  if (/^\/trending\/tv/.test(path)) return { results: [5, 9, 12, 700].map((i) => ({ id: 9000 + i })) };
  if (/^\/discover\/tv/.test(path)) return { results: SERIES.slice(0, 20).map((x) => ({ id: x.id })) };
  if (/^\/discover\/movie/.test(path)) return { results: page === 1 ? NEW.map((x) => ({ id: x.id, vote_average: 7, vote_count: 300 })) : [] };
  if (/^\/search\/movie/.test(path)) return { results: /brand/i.test(q.query) ? NEW.map((x) => ({ id: x.id, poster_path: '/x', vote_count: 9 })) : [] };
  if (/^\/search\/tv/.test(path)) return { results: [{ id: 9001, poster_path: '/x', vote_count: 9 }] };
  return null;
}

let asked = 0;
/** Gemini's place: answers every text in "Albanian"; the first request of all is refused (too many). */
function gemini(req, res) {
  let text = '';
  req.on('data', (x) => { text += x; }).on('end', () => {
    const body = JSON.parse(text);
    asked += 1;
    res.writeHead(asked === 1 ? 429 : 200, { 'content-type': 'application/json' });
    if (asked === 1) return res.end('{"error":{"message":"quota"}}');
    const translations = JSON.parse(body.input).map((t) => `Përshkrimi në shqip i kësaj: ${t.replace(/\b(?:the|and|of|who|is)\b/gi, '').slice(0, 60)}`);
    return res.end(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ translations }) }] }] }));
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST') return gemini(req, res);
  const url = new URL(req.url, 'http://x');
  let body;
  if (url.pathname.startsWith('/cinemeta')) body = { meta: { imdbRating: '8.5' } };
  else if (url.pathname.startsWith('/subs')) body = { subtitles: /[02468]\.json$/.test(url.pathname) ? [{ id: '1', lang: 'alb' }] : [{ id: '2', lang: 'eng' }] };
  else body = answer(url.pathname, Object.fromEntries(url.searchParams));
  res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
  return res.end(JSON.stringify(body || { status_message: 'not found' }));
});
module.exports = server;
if (require.main === module) server.listen(Number(process.argv[2]) || 7099);
