// Titles Wikidata has no Kinopoisk id for, asked of kinopoiskapiunofficial.tech by their IMDb id: a day's quota a run, the most
// voted first (IMDb's own daily lists say which; nothing of them is published). The answers live in api.json beside the table.
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { fileOf } from './kp-mirror.mjs';

const KINDS = new Set(['movie', 'tvMovie', 'tvSeries', 'tvMiniSeries']);
const POPULAR = 1000, LEAST = 100; // votes
const AGAIN = 30; // days until a title Kinopoisk did not have is asked again

// answers: {IMDb number: [Kinopoisk id or 0, day asked]}. Wikidata's ids stay; an id already given to another title is left out.
export function merge(files, answers) {
  const uses = new Map();
  const count = (kp) => uses.set(kp, (uses.get(kp) || 0) + 1);
  for (const ids of files.values()) for (const kp of Object.values(ids)) count(kp);
  const added = Object.entries(answers).filter(([n, [kp]]) => kp && !files.get(fileOf('tt' + n))[n]);
  for (const [, [kp]] of added) count(kp);
  let titles = 0;
  for (const [n, [kp]] of added) if (uses.get(kp) === 1) { files.get(fileOf('tt' + n))[n] = kp; titles++; }
  return titles;
}

// What to ask today. titles: [IMDb number, votes]. Popular ones never asked, popular ones asked long ago, then the rest.
export function pick(titles, files, answers, today, limit) {
  const rank = ([n, votes]) => {
    if (files.get(fileOf('tt' + n))[n]) return 0;
    const had = answers[n];
    if (had) return !had[0] && today - had[1] >= AGAIN ? (votes >= POPULAR ? 2 : 4) : 0;
    return votes >= POPULAR ? 1 : 3;
  };
  return titles.map((t) => [rank(t), t]).filter(([r]) => r)
    .sort(([a, x], [b, y]) => a - b || y[1] - x[1]).slice(0, limit).map(([, [n]]) => n);
}

// The id in the API's answer: the one film with that very IMDb id, else 0.
export function idIn(json, n) {
  if (!Array.isArray(json?.items)) throw new Error('no list in the answer');
  const ids = new Set(json.items.filter((f) => /^tt\d+$/.test(f.imdbId) && +f.imdbId.slice(2) === n).map((f) => f.kinopoiskId));
  const [id] = ids;
  return ids.size === 1 && Number.isInteger(id) && id > 0 ? id : 0;
}

async function rows(name, each) {
  const r = await fetch(`https://datasets.imdbws.com/${name}.tsv.gz`, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`imdb ${name} ${r.status}`);
  const gunzip = createGunzip();
  Readable.fromWeb(r.body).on('error', (e) => gunzip.destroy(e)).pipe(gunzip);
  for await (const line of readline.createInterface({ input: gunzip, crlfDelay: Infinity })) each(line.split('\t'));
}

export async function imdbTitles() {
  const votes = new Map();
  await rows('title.ratings', ([id, , n]) => { if (+n >= LEAST) votes.set(id, +n); });
  const titles = [];
  await rows('title.basics', ([id, kind]) => { if (KINDS.has(kind) && votes.has(id)) titles.push([+id.slice(2), votes.get(id)]); });
  return titles;
}

// Fills answers in place. Stops at the first refusal (quota, key), after five failures in a row and after eight minutes (the
// job has a limit); what was found is kept.
export async function ask(numbers, answers, today, key) {
  const end = Date.now() + 8 * 60000;
  let done = 0, failed = 0;
  for (const n of numbers) {
    if (Date.now() > end) break;
    try {
      const r = await fetch('https://kinopoiskapiunofficial.tech/api/v2.2/films?imdbId=tt' + String(n).padStart(7, '0'), {
        headers: { 'X-API-KEY': key }, signal: AbortSignal.timeout(15000),
      });
      if ([401, 402, 403, 429].includes(r.status)) { console.log(`::warning::kinopoisk api refused: ${r.status}`); break; }
      if (!r.ok) throw new Error('status ' + r.status);
      answers[n] = [idIn(await r.json(), n), today];
      done++;
      failed = 0;
    } catch (e) {
      if (++failed === 5) { console.log('::warning::kinopoisk api: ' + e.message); break; }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return done;
}
