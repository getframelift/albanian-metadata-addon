'use strict';

/**
 * Long-term memory in a Redis-compatible store (Render Key Value), so that translations and the
 * watch history outlive the server's sleep. Without REDIS_URL, or when the store can't be
 * reached, everything still works from memory alone.
 */

const { createClient } = require('redis');

const url = process.env.REDIS_URL;
let client = null;

if (url) {
  client = createClient({
    url,
    disableOfflineQueue: true, // fail at once instead of making a viewer wait
    socket: { connectTimeout: 5000, reconnectStrategy: (tries) => Math.min(tries * 500, 10000) },
  });
  let lastError = '';
  client.on('error', (err) => {
    if (err.message !== lastError) console.warn(`Store: ${err.message}`);
    lastError = err.message;
  });
  client.on('ready', () => {
    lastError = '';
    console.log('Store: connected');
  });
}

/** Waits for the first connection, but never longer than a few seconds. */
const ready = client
  ? Promise.race([client.connect().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000).unref())])
  : Promise.resolve();

/** Reads several keys at once: null for a missing one, undefined if the store is unavailable. */
async function getMany(keys) {
  await ready;
  if (!client || !client.isReady || !keys.length) return keys.map(() => undefined);
  try {
    return (await client.mGet(keys)).map((value) => (value === null ? null : JSON.parse(value)));
  } catch (err) {
    console.warn(`Store read failed: ${err.message}`);
    return keys.map(() => undefined);
  }
}

const get = async (key) => (await getMany([key]))[0];

/** Saves a value. `days` is how long it is kept; leave it out to keep it for good. */
async function set(key, value, days) {
  await ready;
  if (!client || !client.isReady) return;
  try {
    const options = days ? { EX: Math.round(days * 24 * 60 * 60) } : undefined;
    await client.set(key, JSON.stringify(value), options);
  } catch (err) {
    console.warn(`Store write failed: ${err.message}`);
  }
}

module.exports = { get, getMany, set };
