'use strict';

/**
 * Micro-genres of series, made like those of films (see micro.js) but from TMDB's words, because
 * Kinoteka has no series: "Seriale krimi me detektivë", "Seriale turke të viteve 2020", "Mini-seriale".
 * There are only about 280 series with Albanian subtitles, so these rows are shorter.
 */

const { knownSeries } = require('./titles');

const ENOUGH = 8;

const genre = (...names) => (x) => x.genres.some((g) => names.includes(g));
const HEADS = {
  seriale: { n: 'Seriale', test: () => true },
  krim: { n: 'Seriale krimi', test: genre('Krim') },
  drame: { n: 'Seriale dramatike', test: genre('Dramë') },
  komedi: { n: 'Seriale komedi', test: genre('Komedi') },
  aksion: { n: 'Seriale aksioni', test: genre('Aksion dhe aventurë') },
  fantazi: { n: 'Seriale fantastike', test: genre('Fantashkencë dhe fantazi') },
  mister: { n: 'Seriale me mistere', test: genre('Mister') },
  mini: { n: 'Mini-seriale', test: (x) => x.mini || (x.ended && x.seasons === 1 && x.episodes <= 12) },
};

const about = (re) => (x) => (x.words || []).some((w) => re.test(w));
/** TMDB's words behind a theme. `\b` keeps "war" out of "award". */
const THEMES = {
  mafia: { w: 'me gangsterë dhe kartele', test: about(/\b(?:gangsters?|mafia|mob|organized crime|drug (?:lord|cartel|dealer|trafficking|trade)|cartel|crime family)\b/) },
  serial: { w: 'me vrasës serialë', test: about(/\bserial killers?\b/) },
  cops: { w: 'me policë dhe detektivë', test: about(/\b(?:police|detectives?|fbi|homicide|murder investigation|criminal investigation|police procedural)\b/) },
  law: { w: 'me avokatë', test: about(/\b(?:lawyers?|courtroom|law firm|attorney|legal drama|trial)\b/) },
  med: { w: 'me mjekë', test: about(/\b(?:doctors?|hospital|surgeons?|medical drama|medicine)\b/) },
  zombie: { w: 'me zombi', test: about(/\bzombies?\b/) },
  vamp: { w: 'me vampirë dhe ujqër', test: about(/\b(?:vampires?|werewol(?:f|ves))\b/) },
  super: { w: 'me superheronj', test: about(/\b(?:superhero(?:es)?|based on comic|dc comics|marvel cinematic universe.*|super powers?)\b/) },
  space: { w: 'në hapësirë', test: about(/\b(?:space|spaceship|spacecraft|space opera|outer space|space travel)\b/) },
  time: { w: 'me udhëtime në kohë', test: about(/\btime (?:travel|loop|machine)\b/) },
  end: { w: 'pas apokalipsit', test: about(/\b(?:post-apocalyptic.*|apocalypse|end of the world)\b/) },
  magic: { w: 'plot magji', test: about(/\b(?:magic|witch(?:es|craft)?|wizards?|sorcer(?:y|er)|dragons?|mythology|supernatural)\b/) },
  teen: { w: 'me adoleshentë', test: about(/\b(?:high school|teenagers?|teen drama|coming of age|boarding school|college)\b/) },
  spy: { w: 'me spiunë', test: about(/\b(?:sp(?:y|ies)|espionage|cia|secret agents?|intelligence agency)\b/) },
  prison: { w: 'pas hekurave', test: about(/\b(?:prison|prison escape|jail|inmates?)\b/) },
  polit: { w: 'për politikën dhe pushtetin', test: about(/\b(?:politics|politicians?|president|white house|political intrigue|power struggle)\b/) },
  royal: { w: 'me mbretër dhe kalorës', test: about(/\b(?:kingdom|medieval|middle ages|monarchy|kings?|queens?|royal family|vikings?|knights?|ottoman empire)\b/) },
  war: { w: 'për luftën', test: about(/\b(?:war|world war ii|world war i|soldiers?)\b/) },
  true: { w: 'të bazuara në ngjarje të vërteta', test: about(/\b(?:based on (?:a )?true (?:story|events|crime)|true crime|biography|historical events?)\b/) },
  book: { w: 'të bazuara në libra', test: about(/\bbased on (?:novel|book|young adult|short story).*/) },
  reven: { w: 'për hakmarrje', test: about(/\b(?:revenge|vengeance)\b/) },
  robot: { w: 'me robotë dhe teknologji', test: about(/\b(?:artificial intelligence.*|robots?|androids?|cyberpunk|virtual reality|hackers?)\b/) },
  alien: { w: 'me alienë', test: about(/\b(?:aliens?|alien invasion|extraterrestrial.*)\b/) },
  family: { w: 'për familjen', test: about(/\b(?:family|dysfunctional family|family (?:relationships|drama|secrets)|siblings?|parenting)\b/) },
  friend: { w: 'për miqësinë', test: about(/\b(?:friendship|friends|best friends?|roommates?)\b/) },
  love: { w: 'për dashurinë', test: about(/\b(?:love|romance|love triangle|forbidden love|love affair)\b/) },
  town: { w: 'në një qytet të vogël', test: about(/\bsmall town\b/) },
  gone: { w: 'me zhdukje misterioze', test: about(/\b(?:missing (?:person|child|girl)|disappearance|kidnapping)\b/) },
  surv: { w: 'për mbijetesë', test: about(/\b(?:survival|deadly game|stranded|deserted island)\b/) },
};
const lang = (code) => (x) => x.lang === code;
const ORIGINS = {
  tr: { w: 'turke', test: lang('tr') }, es: { w: 'spanjolle', test: lang('es') }, ko: { w: 'koreane', test: lang('ko') }, it: { w: 'italiane', test: lang('it') },
  ja: { w: 'japoneze', test: lang('ja') }, fr: { w: 'franceze', test: lang('fr') }, de: { w: 'gjermane', test: lang('de') }, sq: { w: 'shqiptare', test: lang('sq') },
  nord: { w: 'skandinave', test: (x) => ['sv', 'no', 'da', 'is', 'fi'].includes(x.lang) },
};
const first = (x) => Number(String(x.years).slice(0, 4)) || 0;
const ERAS = {
  v90: { w: 'të viteve ’90', test: (x) => first(x) >= 1990 && first(x) < 2000 },
  v00: { w: 'të viteve 2000', test: (x) => first(x) >= 2000 && first(x) < 2010 },
  v10: { w: 'të viteve 2010', test: (x) => first(x) >= 2010 && first(x) < 2020 },
  v20: { w: 'të viteve 2020', test: (x) => first(x) >= 2020 },
};
const WORTH = {
  lart: { w: 'me vlerësim të lartë', test: (x) => x.rating >= 8.3 && x.votes >= 400 },
  fund: { w: 'që kanë mbaruar', test: (x) => x.ended && x.seasons >= 2 },
  gjate: { w: 'me shumë sezone', test: (x) => x.seasons >= 6 },
};

const PLACE = { origin: 0, era: 1, theme: 2, worth: 3 };
const PARTS = [[ORIGINS, 'origin'], [ERAS, 'era'], [THEMES, 'theme'], [WORTH, 'worth']].flatMap(([from, slot]) => Object.entries(from).map(([id, x]) => ({ id, slot, ...x })));
const clash = (a, b) => a.slot === b.slot || (a.id === 'v20' && b.id === 'gjate') || (a.slot === 'worth' && b.slot === 'worth');

let built = { from: null, all: [], byName: new Map() };
/** All micro-genres of the series that are known now. Worked out again when the list changes. */
function micros() {
  const list = knownSeries();
  if (built.from === list) return built;
  const byName = new Map();
  const add = (key, name, inside, tokens, head) => {
    if (inside.length >= ENOUGH && !byName.has(name)) byName.set(name, { key, name, list: inside, ids: new Set(inside.map((x) => x.id)), tokens, head, n: inside.length });
  };
  const grown = list.filter((x) => !x.genres.includes('Të animuar') || x.lang === 'ja');
  for (const [h, head] of Object.entries(HEADS)) {
    const mine = grown.filter(head.test);
    if (h !== 'seriale') add(h, head.n, mine, [h], h);
    const fits = PARTS.filter((p) => !(h === 'mini' && p.slot === 'worth' && p.id !== 'lart')).map((p) => ({ ...p, list: mine.filter(p.test) })).filter((p) => p.list.length >= ENOUGH);
    for (const p of fits) add(`${h}.${p.id}`, `${head.n} ${p.w}`, p.list, [h, p.id], h);
    for (let i = 0; i < fits.length; i++) {
      for (let k = i + 1; k < fits.length; k++) {
        const [a, b] = [fits[i], fits[k]].sort((x, y) => PLACE[x.slot] - PLACE[y.slot]);
        if (clash(a, b)) continue;
        const inside = a.list.filter((x) => b.test(x));
        if (inside.length <= 0.75 * Math.min(a.list.length, b.list.length)) add(`${h}.${a.id}.${b.id}`, `${head.n} ${a.w} ${b.w}`, inside, [h, a.id, b.id], h);
      }
    }
  }
  add('anime', 'Anime', list.filter((x) => x.lang === 'ja' && x.genres.includes('Të animuar')), ['anime'], 'anime');
  built = { from: list, all: [...byName.values()], byName };
  return built;
}

function alike(a, b) {
  const shared = a.list.filter((x) => b.ids.has(x.id)).length / Math.min(a.n, b.n);
  const words = a.tokens.filter((t) => b.tokens.includes(t)).length / Math.max(a.tokens.length, b.tokens.length);
  return 0.6 * shared + 0.4 * words;
}

/** What a series is made of, to compare two of them. */
const traits = new Map(); // id -> Set
function traitsOf(x) {
  if (!traits.has(x.id)) {
    const set = new Set(x.genres);
    for (const p of PARTS) if (p.slot !== 'worth' && p.test(x)) set.add(p.id);
    if (x.lang !== 'en') set.add(`l:${x.lang}`);
    traits.set(x.id, set);
  }
  return traits.get(x.id);
}
function like(a, b) {
  const one = traitsOf(a), two = traitsOf(b);
  let n = 0;
  for (const t of one) if (two.has(t)) n += 1;
  return n / Math.sqrt(one.size * two.size || 1);
}

/** How good and how well known, 0 to about 1; people's own subtitles count a little. */
const base = (x) => (x.votes / (x.votes + 200)) * ((x.rating || 6) - 5) / 4 + 0.25 * Math.min(1, Math.log10(1 + x.votes) / 4) + 0.1 * Math.min(1, (x.people || 0) / 20);

/**
 * How much each series suits someone, 0 to about 1: what TMDB's viewers watched next (scores, from
 * taste.js), and how much it is like the ones he watches. His films count too: crime brings crime.
 */
const FILM_GENRES = { Krim: ['Krim', 'Triller'], Dramë: ['Dramë'], Komedi: ['Komedi'], Mister: ['Mister', 'Triller'], 'Aksion dhe aventurë': ['Aksion', 'Aventurë'], 'Fantashkencë dhe fantazi': ['Fantashkencë', 'Fantazi'], 'Luftë dhe politikë': ['Luftë', 'Histori'], 'Të animuar': ['Animuar'], Dokumentarë: ['Dokumentar'], Western: ['Western'], Familjarë: ['Familjare'] };
function fits(list, me, scores) {
  const mine = me.series.map((s) => [list.find((x) => x.id === s.id), s.weight]).filter((p) => p[0]).slice(0, 12);
  const sum = mine.reduce((n, p) => n + p[1], 0) || 1;
  const top = Math.max(1e-6, ...scores.values());
  const mix = me.taste ? me.taste.genres : new Map();
  const raw = new Map(list.map((x) => {
    const near = mine.reduce((n, [s, w]) => n + w * like(s, x), 0) / sum;
    const films = x.genres.slice(0, 3).reduce((n, g) => n + Math.max(0, ...(FILM_GENRES[g] || []).map((name) => mix.get(name) || 0)), 0);
    return [x.id, (mine.length ? 0.9 * near + 0.8 * ((scores.get(x.tm) || 0) / top) : 0) + (mine.length ? 0.5 : 1) * films];
  }));
  const best = [...raw.values()].sort((a, b) => b - a)[12] || 1;
  return new Map([...raw].map(([id, x]) => [id, Math.min(1.3, x / (best || 1))]));
}

/** Series like one series: TMDB's answer first, then the ones made of the same things. */
function similar(x, list, near, skip = new Set()) {
  const rank = new Map(near.map((tm, i) => [tm, 1 - i / 40]));
  return list.filter((y) => y.id !== x.id && !skip.has(y.id)).map((y) => [y, (rank.get(y.tm) || 0) + like(x, y) + 0.3 * base(y)]).filter((p) => p[1] > 0.75).sort((a, b) => b[1] - a[1]).map((p) => p[0]).slice(0, 40);
}

module.exports = { FILM_GENRES, HEADS, alike, base, first, fits, micros, similar };
