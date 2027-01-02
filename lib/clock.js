'use strict';

/** Time as the viewer lives it: the part of the day, the day of the week and the season, in Albania. */

const ZONE = process.env.TIME_ZONE || 'Europe/Tirane';
const HOUR = 60 * 60;
const format = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });

/** The day has four parts. Each starts at this hour; the night belongs to the day before it. */
const PARTS = [
  { id: 'mengjes', name: 'mëngjes', from: 5 },
  { id: 'pasdite', name: 'pasdite', from: 12 },
  { id: 'mbremje', name: 'mbrëmje', from: 18 },
  { id: 'nate', name: 'natë', from: 23 },
];
const MONTHS = ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'];

/**
 * { part, weekend, month, day, edition, left, label }
 * edition: a number that goes up by one with each part of a day; left: seconds until the next one.
 */
function clock(now = Date.now()) {
  const x = Object.fromEntries(format.formatToParts(now).map((p) => [p.type, Number(p.value)]));
  const late = x.hour < PARTS[0].from;
  const part = late ? 3 : PARTS.findLastIndex((p) => x.hour >= p.from);
  const date = new Date(Date.UTC(x.year, x.month - 1, x.day - (late ? 1 : 0)));
  const end = part === 3 ? PARTS[0].from + (late ? 0 : 24) : PARTS[part + 1].from;
  const weekday = date.getUTCDay();
  return {
    part: PARTS[part].id,
    // Friday evening already feels like the weekend, Sunday evening no longer does.
    weekend: weekday === 6 || (weekday === 0 && part < 2) || (weekday === 5 && part >= 2),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    edition: Math.round(date.getTime() / 86400e3) * 4 + part,
    left: Math.max(60, (end - x.hour) * HOUR - x.minute * 60),
    label: `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}, ${PARTS[part].name}`,
  };
}

/** Days of the year with films of their own: name of the season, or ''. */
function season({ month, day }) {
  if ((month === 12 && day >= 6) || (month === 1 && day <= 6)) return 'festa';
  if ((month === 10 && day >= 20) || (month === 11 && day === 1)) return 'halloween';
  if (month === 11 && day >= 24 && day <= 29) return 'flamuri';
  if (month === 2 && day >= 8 && day <= 15) return 'dashuria';
  if (month === 7 || month === 8) return 'vera';
  return '';
}

module.exports = { clock, season };
