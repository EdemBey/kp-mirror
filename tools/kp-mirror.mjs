// The Kinopoisk ids of every title Wikidata knows by its TMDB or IMDb id and, with POISKKINO_KEY set, of the TMDB titles it does
// not (kp-api.mjs), as small JSON files for GitHub Pages:
//   node tools/kp-mirror.mjs <out folder>
// m/NNN.json: films by TMDB id, t/NNN.json: series by TMDB id (TMDB numbers them apart), i/NNN.json: both by IMDb id. NNN = the
// number % 1024: i/997.json {"133093": 301} (tt0133093 → 301). manifest.json: when, how many Wikidata gave.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ask, merge, pick, rest, tmdbTitles } from './kp-api.mjs';

export const FILES = 1024;
export const fileOf = (n) => String(n % FILES).padStart(3, '0') + '.json';

// least: Wikidata's service cuts a query off at a minute and may end the answer half way: fewer than this is not published.
// list, popular: TMDB's daily list and the popularity from which its titles are asked of the API before all others.
const TABLES = [
  { dir: 'i', name: 'titles', prop: 'P345', least: 200000 },
  { dir: 'm', name: 'films', prop: 'P4947', least: 150000, list: 'movie_ids', popular: 2 },
  { dir: 't', name: 'series', prop: 'P4983', least: 20000, list: 'tv_series_ids', popular: 5 },
];

// Wikidata's CSV (id,kinopoisk) → Map of number → Kinopoisk id. A title with several Kinopoisk ids and an id given to several
// titles are left out: a wrong film is worse than none.
export function table(csv) {
  const ids = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const m = /^(?:tt)?(\d+),([1-9]\d*)$/.exec(line);
    if (!m) continue;
    const n = +m[1];
    ids.set(n, ids.has(n) && ids.get(n) !== +m[2] ? 0 : +m[2]);
  }
  const uses = new Map();
  for (const kp of ids.values()) uses.set(kp, (uses.get(kp) || 0) + 1);
  return new Map([...ids].filter(([, kp]) => kp && uses.get(kp) === 1));
}

// A table much smaller than the published one is not published either.
export const enough = (count, before, least) => count >= least && count >= before * 0.98;

async function wikidata({ name, prop, least }, before) {
  let count = 0;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 60000 * i));
    try {
      const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(`SELECT ?m ?k WHERE { ?i wdt:P2603 ?k; wdt:${prop} ?m }`), {
        headers: { Accept: 'text/csv', 'User-Agent': 'kp-mirror/1.0' }, signal: AbortSignal.timeout(90000),
      });
      const csv = r.ok ? await r.text() : '';
      const ids = table(csv.endsWith('\n') ? csv : ''); // cut off half way: no line end
      count = ids.size;
      if (enough(count, before, least)) return ids;
      console.log('wikidata', name, r.status, count);
    } catch (e) { console.log('wikidata', name, e.message); }
  }
  throw new Error(`${count} ${name}, ${before} published: the published tables stay`);
}

async function main(out) {
  // a broken file stops the run: the answers are not to be started over
  const read = (f) => fs.existsSync(path.join(out, f)) ? JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')) : {};
  const before = read('manifest.json');
  const answers = read('api.json');
  const manifest = { generatedAt: Math.floor(Date.now() / 1000) };
  const today = Math.floor(Date.now() / 86400000);
  const ids = {};
  for (const t of TABLES) {
    ids[t.dir] = await wikidata(t, before[t.name] || 0);
    manifest[t.name] = ids[t.dir].size;
  }
  // one Kinopoisk id for the film and the series of one TMDB number: Wikidata has it wrong for one of them, neither stays, nor
  // the title that has it by its IMDb id
  const mixed = new Set();
  const unmix = () => { for (const [n, kp] of ids.m) if (ids.t.get(n) === kp) { ids.m.delete(n); ids.t.delete(n); mixed.add(kp); } };
  unmix();
  let left = 190; // requests; the free key has 200 a day
  const tmdb = TABLES.filter((t) => t.list);
  for (const { dir } of tmdb) answers[dir] ||= {};
  if (process.env.POISKKINO_KEY) {
    try {
      const titles = {};
      for (const { dir, list } of tmdb) titles[dir] = await tmdbTitles(list);
      const send = async (dir, numbers, limit) => {
        try {
          left -= await ask(numbers, dir === 't', answers[dir], today, process.env.POISKKINO_KEY, limit);
        } catch (e) { // refused (quota, key): nothing more today; anything else must not stop the other queues
          console.log(`::warning::${dir}: ${e.message}`);
          left = /status (401|403|429)/.test(e.message) ? 0 : left - 3;
        }
      };
      for (const { dir, popular } of tmdb) await send(dir, pick(titles[dir], ids[dir], answers[dir], today, popular), left);
      // the million others in about a month: the series, five times fewer, get half of a day until they are done
      const [m, t] = tmdb;
      await send('t', rest(titles.t, ids.t, answers.t, t.popular), Math.ceil(left / 2));
      await send('m', rest(titles.m, ids.m, answers.m, m.popular), left);
    } catch (e) { console.log(`::warning::${e.message}`); } // Wikidata's tables are published all the same
  }
  for (const { dir } of tmdb) {
    ids[dir] = merge(ids[dir], answers[dir]);
    console.log(dir, Object.keys(answers[dir]).length, 'answered so far');
  }
  unmix(); // the API's answers bring more of them
  for (const [n, kp] of ids.i) if (mixed.has(kp)) ids.i.delete(n);
  for (const { dir, name } of TABLES) {
    const files = Array.from({ length: FILES }, () => ({}));
    for (const [n, kp] of ids[dir]) files[n % FILES][n] = kp;
    fs.mkdirSync(path.join(out, dir), { recursive: true });
    files.forEach((f, i) => fs.writeFileSync(path.join(out, dir, fileOf(i)), JSON.stringify(f)));
    console.log(name, manifest[name], 'from wikidata,', ids[dir].size, 'in all');
  }
  fs.writeFileSync(path.join(out, 'api.json'), JSON.stringify(answers));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
