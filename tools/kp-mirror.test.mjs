import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ask, idIn, merge, pick } from './kp-api.mjs';
import { FILES, enough, fileOf, shards } from './kp-mirror.mjs';

const { files, titles } = shards('m,k\r\ntt0133093,301\r\ntt0133093,301\r\ntt0000005,7\r\ntt0000005,8\r\nnm0000001,9\r\ntt12343534,1381125\r\ntt99,unknown\r\ntt5370118,972251\r\ntt2030345,972251\r\n');
assert.equal(files.size, FILES);
assert.equal(titles, 2);
assert.equal(fileOf('tt0133093'), 'i/997.json');
assert.deepEqual(files.get(fileOf('tt0133093')), { 133093: 301 });
assert.equal(files.get(fileOf('tt12343534'))[12343534], 1381125);
assert.deepEqual(files.get(fileOf('tt0000005')), {}); // two ids for one title: none
assert.deepEqual(files.get(fileOf('tt5370118')), {}); // one id for two titles: neither
assert.ok(enough(253792, 253000) && enough(253792, 0));
assert.ok(!enough(150000, 0) && !enough(210000, 253792));

const at = (n) => files.get(fileOf('tt' + n))[n];
const answers = { 133093: [999, 1], 20: [50, 1], 21: [301, 1], 22: [60, 1], 23: [60, 1], 24: [0, 1], 25: [0, 25] };
assert.equal(merge(files, answers), 1);
assert.deepEqual([133093, 20, 21, 22, 23, 24].map(at), [301, 50, undefined, undefined, undefined, undefined]);
assert.equal(merge(files, answers), 0); // again: nothing new, nothing lost
assert.equal(at(20), 50);
// never asked and popular, asked 30 days ago, then the less known; known, found and lately asked ones are not asked
assert.deepEqual(pick([[30, 200], [24, 5000], [31, 2000], [32, 9000], [133093, 1e6], [22, 5000], [25, 5000]], files, answers, 31, 9), [32, 31, 24, 30]);
assert.deepEqual(pick([[31, 2000], [32, 9000]], files, answers, 31, 1), [32]);
assert.equal(idIn({ items: [{ imdbId: 'tt0133093', kinopoiskId: 301 }, { imdbId: null, kinopoiskId: 5 }] }, 133093), 301);
assert.equal(idIn({ items: [{ imdbId: 'tt0133093', kinopoiskId: 1 }, { imdbId: 'tt0133093', kinopoiskId: 2 }] }, 133093), 0);
assert.equal(idIn({ items: [] }, 133093), 0);
assert.throws(() => idIn({ message: 'x' }, 133093));

// the quota ends at the second request: the first answer is kept, the rest is not asked
const real = globalThis.fetch;
const urls = [];
globalThis.fetch = async (u) => {
  urls.push(u.split('=')[1]);
  return urls.length > 1 ? new Response('', { status: 402 }) : Response.json({ items: [{ imdbId: 'tt0000040', kinopoiskId: 70 }] });
};
const got = {};
assert.equal(await ask([40, 41, 42], got, 31, 'k'), 1);
globalThis.fetch = real;
assert.deepEqual([urls, got], [['tt0000040', 'tt0000041'], { 40: [70, 31] }]);

// the whole run as the workflow starts it, the network stubbed; the second day asks for the new title only
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-'));
fs.writeFileSync(path.join(dir, 'net.mjs'), `
import { gzipSync } from 'node:zlib';
let csv = 'm,k\\r\\n';
for (let i = 1; i <= 200001; i++) csv += 'tt' + i + ',' + (i + 1000000) + '\\r\\n';
const day = process.env.DAY;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.includes('wikidata')) return new Response(csv);
  if (u.includes('title.ratings')) return new Response(gzipSync('id\\tr\\tv\\ntt0300001\\t9\\t5000\\n' + (day === '2' ? 'tt0300002\\t9\\t4000\\n' : '')));
  if (u.includes('title.basics')) return new Response(gzipSync('id\\tk\\ntt0300001\\tmovie\\ntt0300002\\ttvSeries\\n'));
  console.log('asked ' + u.split('=')[1]);
  return Response.json({ items: [{ imdbId: u.split('=')[1], kinopoiskId: 7 }] });
};`);
const run = (day) => spawnSync(process.execPath, ['--import', path.join(dir, 'net.mjs'), 'tools/kp-mirror.mjs', path.join(dir, 'out')],
  { encoding: 'utf8', env: { ...process.env, KP_API_KEY: 'k', DAY: day } });
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'out', f), 'utf8'));
const first = run('1');
assert.equal(first.status, 0, first.stderr);
assert.equal(read(fileOf('tt0300001'))[300001], 7);
assert.equal(read('manifest.json').titles, 200002);
const second = run('2');
assert.equal(second.status, 0, second.stderr);
assert.deepEqual(second.stdout.match(/asked tt\d+/g), ['asked tt0300002']);
assert.equal(read(fileOf('tt0300001'))[300001], undefined); // the same id given to both: neither, the very same day
assert.equal(read(fileOf('tt0300002'))[300002], undefined);
fs.rmSync(dir, { recursive: true });
console.log('kp-mirror ok');
