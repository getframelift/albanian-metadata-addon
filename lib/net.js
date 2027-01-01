'use strict';

/** Requests to other sites: a time limit on each, TMDB's address and key, and at most 20 at once. */

const TMDB_API_KEY = (process.env.TMDB_API_KEY || '').trim();

async function fetchJson(url, options = {}, timeout = 10000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    // Only the host and path are logged, because the query can hold the API key.
    const { host, pathname } = new URL(url);
    const body = await res.json().catch(() => ({}));
    const reason = (body.error && body.error.message) || body.status_message || '';
    const error = new Error(`${host}${pathname} answered HTTP ${res.status} ${reason.slice(0, 200)}`.trim());
    error.status = res.status;
    throw error;
  }
  return res.json();
}

/** Runs at most 20 tasks at a time, to stay below TMDB's request limit. */
let running = 0;
const queue = [];
async function limited(task) {
  if (running >= 20) await new Promise((resolve) => queue.push(resolve));
  running += 1;
  try {
    return await task();
  } finally {
    running -= 1;
    if (queue.length) queue.shift()();
  }
}

function tmdb(path, params = {}) {
  const url = new URL(`${process.env.TMDB_BASE || 'https://api.themoviedb.org/3'}${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  // Accept both the short v3 "API Key" and the long v4 "Read Access Token".
  if (TMDB_API_KEY.startsWith('eyJ')) {
    return limited(() => fetchJson(url, { headers: { Authorization: `Bearer ${TMDB_API_KEY}` } }));
  }
  url.searchParams.set('api_key', TMDB_API_KEY);
  return limited(() => fetchJson(url));
}

const image = (size, path) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : undefined);
const clean = (text) => (text || '').trim();

/** Stores a value and drops the oldest entry once the map is full. */
function remember(map, key, value, maxEntries) {
  map.delete(key);
  map.set(key, value);
  if (map.size > maxEntries) map.delete(map.keys().next().value);
}

module.exports = { TMDB_API_KEY, fetchJson, tmdb, image, clean, remember };
