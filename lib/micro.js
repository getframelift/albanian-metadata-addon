'use strict';

/**
 * Micro-genres, put together the way Netflix does it: a kind of film, and up to two more things
 * about it (a mood, a country, a decade, a theme, a prize, an actor). "Trillera" + "koreanë" +
 * "për hakmarrje". Each one keeps only the combinations that really hold enough good films, so
 * every row that can come up is a full row. All of it is worked out once, from data/films.json.
 *
 * ALL: [{ key, name, films, bits, tokens, head, kids, kind }], the best of them for a home screen.
 */

const films = require('./films');

const { FILMS, MICRO } = films;
const ENOUGH = 14; // good films a micro-genre needs
const LONGEST = 58; // letters in a name: what fits above a row on a TV

// --- Sets of films as bits: thousands of combinations are counted in a moment ---

const WORDS = Math.ceil(FILMS.length / 32);
const empty = () => new Uint32Array(WORDS);
const put = (bits, i) => { bits[i >> 5] |= 1 << (i & 31); };
const has = (bits, i) => (bits[i >> 5] >>> (i & 31)) & 1;
const both = (a, b) => a.map((x, i) => x & b[i]);
function ones(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
const count = (bits) => bits.reduce((n, x) => n + ones(x), 0);
function common(a, b) {
  let n = 0;
  for (let i = 0; i < WORDS; i++) n += ones(a[i] & b[i]);
  return n;
}
const setOf = (test) => {
  const bits = empty();
  for (const f of FILMS) if (test(f)) put(bits, f.i);
  return bits;
};
const listOf = (bits) => FILMS.filter((f) => has(bits, f.i));

const microBits = MICRO.map(empty);
for (const f of FILMS) for (const m of f.micro) put(microBits[m], f.i);
const microAt = new Map(MICRO.map((m, i) => [m.id, i]));
/** Films that have at least one of these micro-genres of Kinoteka's. */
const microSet = (ids) => ids.reduce((bits, id) => bits.map((x, i) => x | microBits[microAt.get(id)][i]), empty());

/** Films that may open a row of the home screen: liked by people, with a story in Albanian. */
const USABLE = setOf((f) => films.good(f) && f.story && f.poster && f.runtime !== 0 && (f.runtime >= 60 || f.albanian));
const GROWN = setOf(films.grownUp);

// --- The words. [for masculine, for feminine] where an adjective has to agree with the kind of film ---

/** For children too. A cartoon is not always that: "Mortal Kombat Legends". */
const safe = (f) => f.genres.includes('Familjare') && !f.genres.some((g) => ['Horror', 'Triller', 'Krim', 'Luftë'].includes(g));
const genre = (g, most = 2) => (f) => f.genres.indexOf(g) >= 0 && f.genres.indexOf(g) < most;
const HEADS = {
  film: { n: 'Filma', test: () => true },
  drame: { n: 'Drama', f: 1, test: genre('Dramë') },
  komedi: { n: 'Komedi', f: 1, test: genre('Komedi') },
  triler: { n: 'Trillera', test: genre('Triller', 3) },
  aksion: { n: 'Filma aksioni', test: genre('Aksion') },
  krim: { n: 'Filma kriminalë', test: genre('Krim', 3) },
  horror: { n: 'Filma horror', test: genre('Horror') },
  aventure: { n: 'Filma aventure', test: genre('Aventurë', 3) },
  shkence: { n: 'Filma fantashkencë', test: genre('Fantashkencë', 3) },
  fantazi: { n: 'Filma fantastikë', test: genre('Fantazi', 3) },
  romance: { n: 'Filma romantikë', test: genre('Romancë') },
  mister: { n: 'Mistere', f: 1, test: genre('Mister', 3) },
  histori: { n: 'Filma historikë', test: genre('Histori', 3) },
  dokument: { n: 'Dokumentarë', test: genre('Dokumentar', 2) },
  familje: { n: 'Filma familjarë', kids: 1, test: (f) => f.kids && films.grownUp(f) && genre('Familjare', 4)(f) },
  animuar: { n: 'Filma të animuar', kids: 1, test: (f) => safe(f) && genre('Animuar', 4)(f) },
  anime: { n: 'Anime', drawn: 1, test: (f) => f.lang === 'ja' && genre('Animuar', 4)(f) },
};

/** How a film feels. `tail` ones come at the end of the name. */
const MOODS = {
  erret: { w: ['të errët', 'të errëta'], of: ['drkthr', 'drkcr'], heads: 'triler drame krim mister horror' },
  ashper: { w: ['të ashpër', 'të ashpra'], of: ['grit'], heads: 'aksion drame krim triler' },
  psiko: { w: ['psikologjikë', 'psikologjike'], of: ['psythr', 'psyhr'], heads: 'triler drame horror mister' },
  preke: { w: ['prekës', 'prekëse'], of: ['emodr'], heads: 'drame romance histori film' },
  frymezo: { w: ['frymëzues', 'frymëzuese'], of: ['insp', 'spinsp'], heads: 'drame film' },
  zgjuar: { w: ['të zgjuar', 'të zgjuara'], of: ['witty'], heads: 'komedi' },
  cmendur: { w: ['të çmendur', 'të çmendura'], of: ['goofy'], heads: 'komedi' },
  suspans: { w: ['plot suspancë', 'plot suspancë'], of: ['susthr'], heads: 'triler aksion krim horror mister', tail: 1 },
  adrenal: { w: ['plot adrenalinë', 'plot adrenalinë'], of: ['adr'], heads: 'aksion triler aventure shkence', tail: 1 },
  mendje: { w: ['që të ngatërrojnë mendjen', 'që të ngatërrojnë mendjen'], of: ['mind', 'mindsf', 'twist'], heads: 'triler shkence drame mister', tail: 1 },
  ngrohte: { w: ['që të ngrohin zemrën', 'që të ngrohin zemrën'], of: ['feelcom', 'heart'], heads: 'komedi drame romance familje', tail: 1 },
  humor: { w: ['me shumë humor', 'me shumë humor'], of: ['actcom', 'crcom', 'hrcom', 'anicom'], heads: 'aksion krim horror animuar', tail: 1 },
};

const lang = (...codes) => (f) => codes.includes(f.lang);
const ORIGINS = {
  it: { w: ['italianë', 'italiane'], test: lang('it') },
  fr: { w: ['francezë', 'franceze'], test: lang('fr') },
  es: { w: ['spanjollë', 'spanjolle'], test: lang('es') },
  ko: { w: ['koreanë', 'koreane'], test: lang('ko') },
  ja: { w: ['japonezë', 'japoneze'], test: lang('ja') },
  tr: { w: ['turq', 'turke'], test: lang('tr') },
  de: { w: ['gjermanë', 'gjermane'], test: lang('de') },
  hi: { w: ['indianë', 'indiane'], test: lang('hi', 'te', 'ta', 'ml') },
  zh: { w: ['kinezë', 'kineze'], test: lang('zh', 'cn') },
  nord: { w: ['skandinavë', 'skandinave'], test: lang('sv', 'no', 'da', 'is', 'fi') },
  ru: { w: ['rusë', 'ruse'], test: lang('ru') },
  sq: { w: ['shqiptarë', 'shqiptare'], test: (f) => f.albanian },
};

const years = (from, to) => (f) => f.year >= from && f.year < to;
const ERAS = {
  v60: { w: 'të viteve ’60', test: years(1960, 1970) },
  v70: { w: 'të viteve ’70', test: years(1970, 1980) },
  v80: { w: 'të viteve ’80', test: years(1980, 1990) },
  v90: { w: 'të viteve ’90', test: years(1990, 2000) },
  v00: { w: 'të viteve 2000', test: years(2000, 2010) },
  v10: { w: 'të viteve 2010', test: years(2010, 2020) },
  v20: { w: 'të viteve 2020', test: years(2020, 2030) },
};

/** What a film is about. The name is its Kinoteka micro-genre's ID. */
const TRUE = ['të bazuar në ngjarje të vërteta', 'të bazuara në ngjarje të vërteta'];
const BOOK = ['të bazuar në libra', 'të bazuara në libra'];
const THEMES = {
  heist: { w: 'me grabitje', heads: 'drame triler aksion komedi krim' },
  reven: { w: 'për hakmarrje', heads: 'drame triler aksion krim horror' },
  spy: { w: 'me spiunë', heads: 'drame triler aksion komedi' },
  serial: { w: 'me vrasës serialë', heads: 'drame triler horror krim mister' },
  mafia: { w: 'me gangsterë', heads: 'drame triler aksion komedi krim' },
  drugs: { w: 'nga bota e drogës', heads: 'drame triler aksion komedi krim' },
  cops: { w: 'me policë dhe detektivë', heads: 'drame triler aksion komedi krim mister' },
  court: { w: 'në sallën e gjyqit', heads: 'drame triler krim komedi' },
  prison: { w: 'pas hekurave', heads: 'drame triler aksion krim' },
  kidnap: { w: 'me rrëmbime', heads: 'drame triler aksion krim horror' },
  hitman: { w: 'me vrasës me pagesë', heads: 'drame triler aksion komedi krim' },
  surv: { w: 'për mbijetesë', heads: 'drame triler aksion aventure horror shkence' },
  disas: { w: 'me katastrofa natyrore', heads: 'drame triler aksion' },
  monst: { w: 'me përbindësha', heads: 'aksion shkence aventure horror fantazi' },
  space: { w: 'në hapësirë', heads: 'aksion shkence aventure' },
  time: { w: 'me udhëtime në kohë', heads: 'shkence komedi aventure' },
  apoc: { w: 'pas apokalipsit', heads: 'aksion shkence horror triler' },
  robot: { w: 'me robotë', heads: 'aksion shkence' },
  alien: { w: 'me alienë', heads: 'aksion shkence horror aventure' },
  super: { w: 'me superheronj', heads: 'aksion shkence aventure' },
  martial: { w: 'me arte marciale', heads: 'aksion komedi drame aventure' },
  zombie: { w: 'me zombi', heads: 'aksion horror' },
  ghost: { w: 'me fantazma', heads: 'horror triler mister komedi' },
  demon: { w: 'me demonë', heads: 'horror triler' },
  vamp: { w: 'me vampirë dhe ujqër', heads: 'horror aksion fantazi' },
  war2: { w: 'nga Lufta e Dytë Botërore', heads: 'drame triler aksion histori' },
  war: { w: 'për luftën', heads: 'drame aksion histori' },
  army: { w: 'me misione ushtarake', heads: 'drame triler aksion' },
  true: { w: TRUE, heads: 'drame triler aksion krim komedi histori aventure' },
  book: { w: BOOK, heads: 'drame triler aventure fantazi horror romance shkence mister krim aksion histori' },
  sport: { w: 'nga bota e sportit', heads: 'drame komedi dokument' },
  music: { w: 'për muzikën', heads: 'drame komedi romance dokument' },
  dance: { w: 'me vallëzim', heads: 'drame komedi romance' },
  school: { w: 'me adoleshentë', heads: 'drame komedi romance horror triler aventure shkence' },
  wedd: { w: 'me dasma', heads: 'komedi romance' },
  anim: { w: 'me kafshë', heads: 'familje aventure komedi animuar drame' },
  road: { w: 'në rrugëtim', heads: 'drame komedi aventure' },
  treas: { w: 'me piratë dhe thesare', heads: 'aventure aksion' },
  mediev: { w: 'me mbretër dhe kalorës', heads: 'drame aksion aventure fantazi histori' },
  sea: { w: 'në det', heads: 'drame triler aksion aventure' },
  polit: { w: 'për politikën', heads: 'drame triler histori' },
  journ: { w: 'me gazetarë', heads: 'drame triler' },
  twist: { w: 'me fund të papritur', heads: 'drame triler krim horror mister' },
  friend: { w: 'për miqësinë', heads: 'drame komedi aventure' },
  west: { w: 'nga Perëndimi i Egër', heads: 'drame aksion aventure' },
};

/** Why it is worth it. */
const thisYear = new Date().getFullYear();
const WORTH = {
  lart: { w: 'me vlerësim të lartë', test: (f) => f.rating >= 7.6 && f.votes >= 700 },
  oscar: { w: 'që fituan Oscar', test: (f) => f.oscar },
  perla: { w: 'që pak veta i njohin', test: (f) => f.rating >= 6.9 && f.votes >= 60 && f.votes <= 1800 && !f.albanian && f.year < thisYear - 1 },
  shkurt: { w: 'nën 1 orë e 40 min', test: (f) => f.runtime >= 70 && f.runtime <= 100 },
};

// --- Putting them together ---

const all = new Map(); // name -> micro-genre
const known = (bits) => both(bits, USABLE);
const SAFE = setOf(safe);
const headSets = Object.fromEntries(Object.entries(HEADS).map(([h, head]) => [h, known(setOf(head.test))]));

function add({ key, name, bits, tokens, head = 'film', kids = false, drawn = false, kind, season }) {
  if (all.has(name) || name.length > LONGEST) return;
  const inside = kids ? both(known(bits), SAFE) : drawn ? known(bits) : both(known(bits), GROWN);
  const n = count(inside);
  if (n < (kind === 'person' ? 8 : ENOUGH)) return;
  all.set(name, { key, name, bits: inside, n, tokens, head, kids, kind, season });
}

/** Leaves out films that only touch a theme: the films like them have nothing to do with it. */
function theme(id) {
  const inside = microBits[microAt.get(id)];
  const bits = empty();
  for (const f of listOf(inside)) {
    let n = 0;
    for (const k of f.near) n += has(inside, k);
    if (!f.near.length || n / f.near.length >= 0.12) put(bits, f.i);
  }
  return bits;
}

const themes = new Map(MICRO.filter((m) => m.k === 'th').map((m) => [m.id, theme(m.id)]));

// 1. Kinoteka's own micro-genres and the special lists: "Mafia dhe gangsterë", "Perla të fshehura".
const TOO_WIDE = new Set(['book', 'acc', 'block', 'short', 'truedr', 'drkthr', 'feel', 'oin', 'oint', 'oinc']);
for (const m of MICRO) {
  if (TOO_WIDE.has(m.id)) continue;
  const era = /^d(\d\d)(\d)0(\p{L}+)$/u.exec(m.id);
  const kids = m.k === 'kids';
  add({
    key: `m.${m.id}`, name: m.n, bits: m.k === 'th' ? themes.get(m.id) : microBits[microAt.get(m.id)], kids, kind: era ? 'era' : m.k === 'or' ? 'origin' : 'theme',
    tokens: era ? [`v${era[2]}0`, `g:${era[3]}`] : [m.id], head: era ? `g:${era[3]}` : m.id, season: m.s ? 'festa' : undefined,
  });
}
for (const id of ['kryevepra', 'oscar', 'qesh', 'perla', 'klasik', 'familje', 'shkurt', 'shqiptare', 'te90', 'te80']) {
  const [name, test] = films.SPECIAL[id];
  const token = { oscar: 'oscar', te90: 'v90', te80: 'v80', shqiptare: 'sq', perla: 'perla', shkurt: 'shkurt' }[id] || id;
  add({ key: `s.${id}`, name, bits: setOf(test), tokens: [token], head: id, kids: id === 'familje', kind: 'special' });
}

// 2. Kind + one or two parts.
const word = (w, head) => (Array.isArray(w) ? w[head.f ? 1 : 0] : w);
const parts = [];
for (const [id, x] of Object.entries(MOODS)) parts.push({ id, slot: 'mood', w: x.w, tail: x.tail, heads: x.heads.split(' '), bits: microSet(x.of) });
for (const [id, x] of Object.entries(ORIGINS)) parts.push({ id, slot: 'origin', w: x.w, bits: setOf(x.test) });
for (const [id, x] of Object.entries(ERAS)) parts.push({ id, slot: 'era', w: x.w, bits: setOf(x.test) });
for (const [id, x] of Object.entries(THEMES)) parts.push({ id, slot: 'theme', w: x.w, heads: [...x.heads.split(' '), 'film'], bits: themes.get(id) });
for (const [id, x] of Object.entries(WORTH)) parts.push({ id, slot: 'worth', w: x.w, bits: setOf(x.test) });
/** Where each part stands in the name: "Trillera të errët koreanë të viteve 2000 me vrasës serialë". */
const place = (p) => (p.slot === 'mood' ? (p.tail ? 5 : 0) : { origin: 1, era: 2, theme: 3, worth: 4 }[p.slot]);
const nameOf = (head, list) => [head.n, ...[...list].sort((a, b) => place(a) - place(b)).map((p) => word(p.w, head))].join(' ');
/** Two parts that say the same, or that don't go together. */
const CLASH = [['perla', 'oscar'], ['mendje', 'twist'], ['suspans', 'twist'], ['ashper', 'mafia'], ['war', 'war2'], ['war', 'army'], ['adrenal', 'perla'], ['oscar', 'lart'], ['ngrohte', 'serial'], ['sq', 'perla'], ['sq', 'lart'], ['sq', 'shkurt']];
const clash = (a, b) => a.slot === b.slot || (a.tail && b.slot === 'worth') || (b.tail && a.slot === 'worth') || CLASH.some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id));

for (const [h, head] of Object.entries(HEADS)) {
  const inside = head.kids ? both(headSets[h], SAFE) : head.drawn ? headSets[h] : both(headSets[h], GROWN);
  if (head.drawn) add({ key: h, name: head.n, bits: inside, tokens: [h], head: h, drawn: true, kind: 'theme' });
  const fits = parts.filter((p) => (head.drawn ? p.slot === 'era' || p.slot === 'worth' : !p.heads || p.heads.includes(h))).map((p) => ({ ...p, bits: both(p.bits, inside) })).map((p) => ({ ...p, n: count(p.bits) })).filter((p) => p.n >= ENOUGH);
  for (const p of fits) {
    // "Filma me grabitje" is already there, as Kinoteka's own micro-genre.
    if (h === 'film' && (p.slot === 'theme' || p.slot === 'worth')) continue;
    add({ key: `${h}.${p.id}`, name: nameOf(head, [p]), bits: p.bits, tokens: [h, p.id], head: h, kids: Boolean(head.kids), drawn: Boolean(head.drawn), kind: p.slot });
  }
  for (let i = 0; i < fits.length; i++) {
    for (let k = i + 1; k < fits.length; k++) {
      const a = fits[i], b = fits[k];
      if (clash(a, b)) continue;
      const n = common(a.bits, b.bits);
      // The second part has to say something: it must leave out a good share of the films.
      if (n < ENOUGH || n > 0.8 * Math.min(a.n, b.n)) continue;
      add({ key: `${h}.${a.id}.${b.id}`, name: nameOf(head, [a, b]), bits: both(a.bits, b.bits), tokens: [h, a.id, b.id], head: h, kids: Boolean(head.kids), drawn: Boolean(head.drawn), kind: 'mix' });
    }
  }
}

// 3. People: "Filma me Al Pacino", "Komedi me Jim Carrey", "Filma nga Christopher Nolan".
const slug = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
function people(of, least) {
  const found = new Map();
  for (const f of FILMS) {
    if (!has(USABLE, f.i)) continue;
    for (const name of of(f)) {
      if (!found.has(name)) found.set(name, empty());
      put(found.get(name), f.i);
    }
  }
  return [...found].filter(([, bits]) => count(bits) >= least).sort((a, b) => count(b[1]) - count(a[1]));
}
const ACTORS = people((f) => f.cast, 8);
const DIRECTORS = people((f) => f.directors, 8);
for (const [who, bits] of ACTORS) {
  add({ key: `a.${slug(who)}`, name: `Filma me ${who}`, bits, tokens: [`p:${who}`], head: 'person', kind: 'person' });
  for (const h of ['drame', 'komedi', 'triler', 'aksion', 'krim', 'romance']) {
    const some = both(bits, headSets[h]);
    if (count(some) >= 8 && count(some) <= 0.8 * count(bits)) add({ key: `a.${slug(who)}.${h}`, name: `${HEADS[h].n} me ${who}`, bits: some, tokens: [`p:${who}`, h], head: 'person', kind: 'person' });
  }
}
for (const [who, bits] of DIRECTORS) add({ key: `r.${slug(who)}`, name: `Filma nga ${who}`, bits, tokens: [`p:${who}`], head: 'person', kind: 'person' });

/** The films of a micro-genre are written out only when a row needs them. */
const listed = new Map();
function filmsOf(micro) {
  if (!listed.has(micro.key)) listed.set(micro.key, listOf(micro.bits));
  return listed.get(micro.key);
}

/** 0 to 1: how much two micro-genres are the same row with another name. */
function alike(a, b) {
  const shared = common(a.bits, b.bits);
  const films = shared / Math.min(a.n, b.n);
  const words = a.tokens.filter((t) => b.tokens.includes(t)).length / Math.max(a.tokens.length, b.tokens.length);
  return 0.6 * films + 0.4 * words;
}

const ALL = [...all.values()];
const byKey = new Map(ALL.map((x) => [x.key, x]));
const byName = all;

module.exports = { ACTORS, ALL, DIRECTORS, ERAS, HEADS, USABLE, alike, byKey, byName, count, filmsOf, has, microSet };
