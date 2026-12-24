import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { idsIn, merge, pick, rest } from './kp-api.mjs';
import { enough, fileOf, table } from './kp-mirror.mjs';

// two ids for one title: none; one id for two titles: neither
assert.deepEqual([...table('m,k\r\ntt0133093,301\r\ntt0133093,301\r\ntt0000005,7\r\ntt0000005,8\r\nnm0000001,9\r\ntt12343534,1381125\r\ntt99,unknown\r\ntt5370118,972251\r\ntt2030345,972251\r\n')],
  [[133093, 301], [12343534, 1381125]]);
assert.deepEqual([...table('t,k\r\n603,301\r\n')], [[603, 301]]);
assert.equal(fileOf(133093), '997.json');
assert.equal(fileOf(1025), '001.json');
assert.ok(enough(253792, 253000, 200000) && enough(253792, 0, 200000));
assert.ok(!enough(150000, 0, 200000) && !enough(210000, 253792, 200000));

const ids = new Map([[603, 301]]);
const answers = { 603: [999, 1], 20: [50, 1], 21: [301, 1], 22: [60, 1], 23: [60, 1], 24: [0, 1], 25: [0, 25] };
assert.deepEqual([...merge(ids, answers)], [[603, 301], [20, 50]]);
// never asked by popularity, then asked 30 days ago; known, found and lately asked ones are not asked
assert.deepEqual(pick([[30, 2], [24, 50], [32, 9], [603, 100], [22, 50], [25, 50], [33, 1]], ids, answers, 31, 2), [32, 30, 24]);
// the less popular: once each
assert.deepEqual(rest([[24, 1], [32, 9], [33, 0.5], [34, 1], [603, 1]], ids, answers, 2), [34, 33]);

const card = (id, tmdb, isSeries = false) => ({ id, isSeries, externalId: { tmdb } });
assert.deepEqual(idsIn({ docs: [card(1, 10), card(2, 11), card(3, 11), card(4, 12, true), card(5, 99), { id: 6, isSeries: false }] }, [10, 11, 12, 13], false),
  { 10: 1, 11: 0, 12: 0, 13: 0 });
assert.throws(() => idsIn({ message: 'x' }, [1], false));
assert.throws(() => idsIn({ docs: [], hasNext: true }, [1], false));

// the whole run as the workflow starts it, the network stubbed
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-'));
fs.writeFileSync(path.join(dir, 'net.mjs'), `
import { gzipSync } from 'node:zlib';
const csv = (plus) => 'm,k\\r\\n' + Array.from({ length: 200001 }, (_, i) => (i + 1) + ',' + (i === 4 ? 9 : i + 1 + plus) + '\\r\\n').join('');
const day2 = process.env.DAY !== '1';
let films = 0;
globalThis.fetch = async (u) => {
  u = new URL(u);
  if (u.host === 'query.wikidata.org') return new Response(csv(u.search.includes('P4983') ? 2000000 : 1000000));
  if (u.pathname.includes('movie_ids')) {
    if (!films++) return new Response('', { status: 404 }); // today's is not out yet
    return new Response(gzipSync('{"id":300001,"popularity":9}\\n{"id":300003,"popularity":1}\\n' + (day2 ? '{"id":300002,"popularity":4}\\n' : '')));
  }
  if (u.pathname.includes('tv_series_ids')) return new Response(gzipSync('{"id":300001,"popularity":9}\\n'));
  const series = u.searchParams.get('isSeries') === 'true';
  const asked = u.searchParams.getAll('externalId.tmdb').map(Number);
  console.log('asked ' + series + ' ' + asked);
  if (series && process.env.DAY === '3') return new Response('', { status: 500 });
  if (series && !day2) return new Response('', { status: 403 }); // the quota is over
  return Response.json({ docs: asked.map((tmdb) => ({ id: series ? 8 : 7, isSeries: series, externalId: { tmdb } })), hasNext: false });
};`);
const run = (day) => {
  const r = spawnSync(process.execPath, ['--import', path.join(dir, 'net.mjs'), 'tools/kp-mirror.mjs', path.join(dir, 'out')],
    { encoding: 'utf8', env: { ...process.env, POISKKINO_KEY: 'k', DAY: day } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.match(/asked .+/g);
};
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'out', f), 'utf8'));
assert.deepEqual(run('1'), ['asked false 300001', 'asked true 300001']); // refused: nothing more is asked
assert.equal(read('m/' + fileOf(300001))[300001], 7);
assert.equal(read('t/' + fileOf(300001))[300001], undefined);
assert.equal(read('i/' + fileOf(300001))[300001], undefined);
assert.equal(read('i/001.json')[1], 1000001);
assert.deepEqual([read('m/001.json')[1], read('t/001.json')[1]], [1000001, 2000001]);
assert.deepEqual([read('m/005.json')[5], read('t/005.json')[5], read('i/005.json')[5]], [undefined, undefined, undefined]); // one id for a film and a series: none of them
assert.equal(read('manifest.json').films, 200001);
assert.deepEqual(run('2'), ['asked false 300002', 'asked true 300001', 'asked false 300003']); // only what has no answer yet, the popular first
assert.equal(read('t/' + fileOf(300001))[300001], 8);
assert.equal(read('m/' + fileOf(300001))[300001], undefined); // the same id given to both films: neither
// the series fail, the films are asked all the same
fs.rmSync(path.join(dir, 'out/api.json'));
assert.deepEqual(run('3'), ['asked false 300001,300002', 'asked true 300001', 'asked false 300003']);
fs.rmSync(dir, { recursive: true });
console.log('kp-mirror ok');
