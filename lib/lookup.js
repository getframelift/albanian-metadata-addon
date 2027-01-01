'use strict';

/** Answers from memory, then from the store, then by running `load`, and keeps the result. */

const store = require('./store');
const { remember } = require('./net');

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const MAX = 5000;
const known = new Map(); // key -> { promise, expires }

function lookup(key, seconds, load) {
  const old = known.get(key);
  if (old && old.expires > Date.now()) return old.promise;
  const promise = (async () => {
    const saved = await store.get(key);
    if (saved !== null && saved !== undefined) return saved;
    const value = await load();
    store.set(key, value, seconds / DAY);
    return value;
  })();
  const entry = { promise, expires: Date.now() + seconds * 1000 };
  remember(known, key, entry, MAX);
  promise.catch(() => {
    if (known.get(key) === entry) known.delete(key);
  });
  return promise;
}

module.exports = { lookup, HOUR, DAY };
