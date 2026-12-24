// The Kinopoisk id of every title Wikidata knows by its IMDb id, as small JSON files for GitHub Pages:
//   node tools/kp-mirror.mjs <out folder>
// and, with KP_API_KEY set, what kp-api.mjs finds for the titles it does not.
// i/NNN.json, NNN = the IMDb number % 1024: {"133093": 301} (tt0133093 → 301). manifest.json: when, how many.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const FILES = 1024;
export const fileOf = (imdb) => 'i/' + String(+imdb.slice(2) % FILES).padStart(3, '0') + '.json';

// Wikidata's CSV (imdb,kinopoisk) → Map of file → {number: id}. A title with several Kinopoisk ids and an id given to several
// titles are left out: a wrong film is worse than none.
export function shards(csv) {
  const ids = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const m = /^tt(\d+),([1-9]\d*)$/.exec(line);
    if (!m) continue;
    const n = +m[1];
    ids.set(n, ids.has(n) && ids.get(n) !== +m[2] ? 0 : +m[2]);
  }
  const uses = new Map();
  for (const kp of ids.values()) uses.set(kp, (uses.get(kp) || 0) + 1);
  const files = new Map();
  for (let i = 0; i < FILES; i++) files.set(fileOf('tt' + i), {});
  let titles = 0;
  for (const [n, kp] of ids) if (kp && uses.get(kp) === 1) { files.get(fileOf('tt' + n))[n] = kp; titles++; }
  return { files, titles };
}

// Wikidata's service cuts a query off at a minute and may end the answer half way: a table much smaller than the published
// one is not published.
export const enough = (titles, before) => titles >= 200000 && titles >= before * 0.98;

async function main(out) {
  const query = 'SELECT ?m ?k WHERE { ?i wdt:P2603 ?k; wdt:P345 ?m }';
  const api = await import('./kp-api.mjs');
  const kept = path.join(out, 'api.json');
  // a broken file stops the run: weeks of answers are not to be started over
  const answers = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : {};
  let before = 0;
  try { before = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).titles; } catch { /* the first run */ }
  let files, titles = 0;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 60000 * i));
    try {
      const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(query), {
        headers: { Accept: 'text/csv', 'User-Agent': 'kp-mirror/1.0' }, signal: AbortSignal.timeout(180000),
      });
      const csv = r.ok ? await r.text() : '';
      if (csv.endsWith('\n')) { // cut off half way: no line end
        ({ files, titles } = shards(csv));
        titles += api.merge(structuredClone(files), answers); // the count only: merged once, when today's answers are in
      }
      if (enough(titles, before)) break;
      console.log('wikidata', r.status, titles, 'titles');
    } catch (e) { console.log('wikidata', e.message); }
  }
  if (!enough(titles, before)) throw new Error(`${titles} titles, ${before} published: the published table stays`);
  if (process.env.KP_API_KEY) {
    try {
      const today = Math.floor(Date.now() / 86400000);
      const asked = await api.ask(api.pick(await api.imdbTitles(), files, answers, today, 490), answers, today, process.env.KP_API_KEY);
      console.log(`kinopoisk api: ${asked} asked`);
    } catch (e) { console.log('::warning::kinopoisk api: ' + e.message); } // Wikidata's table is published all the same
  }
  api.merge(files, answers);
  titles = 0;
  for (const ids of files.values()) titles += Object.keys(ids).length;
  fs.mkdirSync(path.join(out, 'i'), { recursive: true });
  for (const [name, ids] of files) fs.writeFileSync(path.join(out, name), JSON.stringify(ids));
  fs.writeFileSync(kept, JSON.stringify(answers));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ generatedAt: Math.floor(Date.now() / 1000), titles }));
  console.log(titles, 'titles');
}

// no await: kp-api.mjs imports this module and would wait for it for ever
if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);
