// TMDB titles Wikidata has no Kinopoisk id for, asked of poiskkino.dev by their TMDB ids, 240 at once. TMDB's own daily lists
// say which there are and how popular; nothing of them is published. The answers live in api.json beside the tables.
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const BATCH = 240; // the API's page is 250 cards: room for ids with several
const AGAIN = 30; // days until a popular title Kinopoisk did not have is asked again; the rest are asked once
const DAY = 86400000;

// ids: Wikidata's Map of TMDB number → Kinopoisk id. answers: {TMDB number: [Kinopoisk id or 0, day asked]}. Wikidata's ids
// stay; an id given to several titles is left out.
export function merge(ids, answers) {
  const added = Object.entries(answers).filter(([n, [kp]]) => kp && !ids.has(+n)).map(([n, [kp]]) => [+n, kp]);
  const uses = new Map();
  for (const kp of [...ids.values(), ...added.map(([, kp]) => kp)]) uses.set(kp, (uses.get(kp) || 0) + 1);
  return new Map([...ids, ...added.filter(([, kp]) => uses.get(kp) === 1)]);
}

// What to ask today. titles: [TMDB number, popularity], popular: from which one. Popular ones never asked, then those
// asked long ago; rest: the others never asked. The most popular first.
export function pick(titles, ids, answers, today, popular) {
  const wanted = titles.filter(([n, p]) => p >= popular && !ids.has(n) && !(answers[n] && (answers[n][0] || today - answers[n][1] < AGAIN)));
  return wanted.sort(([a, x], [b, y]) => !!answers[a] - !!answers[b] || y - x).map(([n]) => n);
}
export const rest = (titles, ids, answers, popular) =>
  titles.filter(([n, p]) => p < popular && !ids.has(n) && !answers[n]).sort((a, b) => b[1] - a[1]).map(([n]) => n);

// The API's answer about these numbers → {number: Kinopoisk id}; 0 for a title it has not or has several cards of.
export function idsIn(json, numbers, series) {
  if (!Array.isArray(json?.docs) || json.hasNext) throw new Error('not a whole list in the answer');
  const found = Object.fromEntries(numbers.map((n) => [n, new Set()]));
  for (const c of json.docs) if (c.isSeries === series && Number.isInteger(c.id) && c.id > 0) found[c.externalId?.tmdb]?.add(c.id);
  return Object.fromEntries(numbers.map((n) => [n, found[n].size === 1 ? [...found[n]][0] : 0]));
}

// TMDB's list of a day is out by 8:00 UTC: today's, else yesterday's.
export async function tmdbTitles(name) {
  for (const back of [0, 1, 2]) {
    const [y, m, d] = new Date(Date.now() - back * DAY).toISOString().slice(0, 10).split('-');
    const r = await fetch(`https://files.tmdb.org/p/exports/${name}_${m}_${d}_${y}.json.gz`, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) continue;
    const gunzip = createGunzip();
    Readable.fromWeb(r.body).on('error', (e) => gunzip.destroy(e)).pipe(gunzip);
    const titles = [];
    const lines = readline.createInterface({ input: gunzip }).on('error', () => {}); // one after the loop has ended would stop the run
    for await (const line of lines) {
      const t = JSON.parse(line);
      titles.push([t.id, t.popularity]);
    }
    return titles;
  }
  throw new Error(`no tmdb list ${name}`);
}

// The API's cards for one query, all of them.
async function cards(fields, params, key) {
  const q = new URLSearchParams([['limit', 250], ...fields.map((f) => ['selectFields', f]), ...params]);
  // the address for servers outside Russia
  const r = await fetch('https://eu-api.poiskkino.dev/v1.5/movie?' + q, { headers: { 'X-API-KEY': key }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('status ' + r.status);
  return r.json();
}

// Refused: the quota is over or the key is not good.
export const refused = (e) => /^status (401|403|429)$/.test(e.message);

// Runs `each` on 240 items at a time, one request each: at most `limit` of them and so many minutes (the job has a limit); how many
// it made. Throws at a refusal and at the third failure in a row; what was done is kept.
export async function batches(items, limit, minutes, each) {
  const end = Date.now() + minutes * 60000;
  let made = 0, failed = 0;
  for (let i = 0; i < items.length && made < limit && Date.now() < end; i += BATCH) {
    made++;
    try {
      await each(items.slice(i, i + BATCH));
      failed = 0;
    } catch (e) {
      if (refused(e) || ++failed >= 3) throw e;
    }
    await new Promise((r) => setTimeout(r, 300)); // it allows 5 a second
  }
  return made;
}

// Fills answers in place.
export const ask = (numbers, series, answers, today, key, limit) => batches(numbers, limit, 5, async (batch) => {
  const json = await cards(['id', 'externalId', 'isSeries'], [['isSeries', series], ...batch.map((n) => ['externalId.tmdb', n])], key);
  for (const [n, kp] of Object.entries(idsIn(json, batch, series))) answers[n] = [kp, today];
});

// The cards of these Kinopoisk ids: Map of id → card.
export async function cardsOf(kps, key) {
  const json = await cards(['id', 'externalId', 'isSeries', 'name', 'enName', 'alternativeName', 'names', 'year'], kps.map((kp) => ['id', kp]), key);
  if (!Array.isArray(json?.docs) || json.hasNext) throw new Error('not a whole list in the answer');
  // Kinopoisk ids it does not know are few: many of them missing is a fault of its own, not to be written down
  if (json.docs.length < kps.length / 2) throw new Error(`${json.docs.length} cards for ${kps.length} ids`);
  return new Map(json.docs.map((c) => [c.id, c]));
}
