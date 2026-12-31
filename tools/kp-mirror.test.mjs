import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { idsIn, merge, pick, rest } from './kp-api.mjs';
import { check, drop, sameTitle } from './kp-check.mjs';
import { airs, same as sameItem, sources } from './kp-lists.mjs';
import { enough, fileOf, table } from './kp-mirror.mjs';

// two ids for one title: none; one id for two titles: neither
assert.deepEqual([...table('m,k\r\ntt0133093,301\r\ntt0133093,301\r\ntt0000005,7\r\ntt0000005,8\r\nnm0000001,9\r\ntt12343534,1381125\r\ntt99,unknown\r\ntt5370118,972251\r\ntt2030345,972251\r\n')],
  [[133093, 301], [12343534, 1381125]]);
assert.deepEqual([...table('t,k\r\n603,301\r\n')], [[603, 301]]);
assert.equal(fileOf(133093), '997.json');
assert.equal(fileOf(1025), '001.json');
assert.ok(enough(253792, 253000, 200000) && enough(253792, 0, 200000));
assert.ok(!enough(150000, 0, 200000) && !enough(210000, 253792, 200000));

// popular lists: a new year has no films of its own yet; a title is never found by its name alone
assert.match(sources(new Date('2027-01-01')).newFilms[0], /yearFrom=2026&/);
assert.match(sources(new Date('2027-04-01')).newFilms[0], /yearFrom=2027&/);
const tree = { nameRu: 'Ёлки 13', year: 2026 };
const tree13 = { title: 'ЕЛКИ-13', release_date: '2025-12-20' };
assert.equal(sameItem(tree, [{ title: 'Ёлки', release_date: '2026-12-01' }, { title: 'Ёлки 13', release_date: '2010-12-01' }, tree13]), tree13);
assert.equal(sameItem({ nameRu: 'Ёлки 13' }, [tree13]), undefined);
const now = new Date('2026-12-31');
assert.ok(airs({ next_episode_to_air: { air_date: '2027-01-05' } }, now) && !airs({ last_episode_to_air: { air_date: '2026-12-01' } }, now) && !airs({}, now));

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

// is the card TMDB's title? By the TMDB number at once; else by IMDb's; else by name and year; else no
const film = (externalId, more = {}) => ({ id: 1, isSeries: false, externalId, name: 'Ёлки', year: 2010, ...more });
let looked = 0;
const says = (t) => async () => { looked++; return t; };
const same = (c, t, imdb = 0) => sameTitle(c, 'm', 5, imdb, says(t));
const elki = { imdb: 77, names: ['Елки!', null], year: 2011 };
assert.equal(await same(film({ tmdb: 5 }), null), true);
assert.equal(looked, 0);
assert.equal(await same(film({ tmdb: 5, imdb: 'tt0000078' }), elki, 77), false); // Wikidata's IMDb id is another: TMDB decides
assert.equal(await same(film({ tmdb: 5 }, { isSeries: true }), elki), false); // the series numbered 5
assert.equal(await same(film({ tmdb: 6, imdb: 'tt0000077' }), elki), true);
assert.equal(await same(film({ imdb: 'tt0000078' }), elki), false); // the same name, another film
assert.equal(await same(film({}), elki), true);
assert.equal(await same(film({}, { year: 2013 }), elki), false);
assert.equal(await same(film({}, { year: null }), elki), false);
assert.equal(await same(film({ tmdb: 6 }), elki), false);
assert.equal(await same(film({}, { name: 'Дюна' }), elki), false);
assert.equal(await same(film({}), null), false);
assert.equal(await same(undefined, elki), false);

// the whole check: 1 right, 2 another film's, 3 TMDB silent, 4 known already
const real = globalThis.fetch;
const wd = () => ({ i: new Map([[11, 1], [12, 2], [13, 3], [15, 5]]), m: new Map([[21, 1], [22, 2], [23, 3], [24, 4]]), t: new Map() });
const verdicts = { i: {}, m: { 24: [4, 1] }, t: {} };
let kps;
globalThis.fetch = async (u) => {
  kps = new URL(u).searchParams.getAll('id').map(Number);
  return Response.json({ docs: [film({ tmdb: 21, imdb: 'tt11' }), film({ imdb: 'tt99' }, { id: 2 }), film({}, { id: 3 }), film({ imdb: 'tt15' }, { id: 5 })], hasNext: false });
};
const tmdb = async (dir, n) => { if (n === 23) throw new Error('tmdb 500'); return { imdb: 12, names: [], year: 0 }; };
assert.equal(await check(wd(), verdicts, (dir, n) => n, 'k', 9, tmdb), 1);
assert.deepEqual(kps, [3, 2, 1, 5]);
assert.deepEqual(verdicts, { i: { 11: [1, 1], 12: [2, 0], 15: [5, 1] }, m: { 21: [1, 1], 22: [2, 0], 24: [4, 1] }, t: {} });
const left = wd();
left.m.set(22, 7); // Wikidata was corrected since: to be looked at anew, not dropped
drop(left, verdicts);
assert.deepEqual([[...left.i.keys()], [...left.m.keys()]], [[11, 13, 15], [21, 22, 23, 24]]);
// many ids: half of the cards missing, or cards without their numbers, are the API's fault: nothing is written down
const many = { i: new Map(), m: new Map(Array.from({ length: 100 }, (_, i) => [i + 1, i + 1])), t: new Map() };
const reply = (docs) => { globalThis.fetch = async () => Response.json({ docs, hasNext: false }); };
const right = [...many.m.keys()].map((n) => film({ tmdb: n }, { id: n }));
const nothing = { i: {}, m: {}, t: {} };
const run1 = async (title) => { const v = { i: {}, m: {}, t: {} }; await check(many, v, () => 0, 'k', 9, title); return v; };
for (const docs of [right.slice(0, 55), right.map((c) => ({ id: c.id, name: c.name })), []]) { reply(docs); assert.deepEqual(await run1(tmdb), nothing); }
reply(right.slice(0, 90));
assert.deepEqual(Object.values((await run1(tmdb)).m).filter((v) => !v[1]).length, 10);
// TMDB silent about many: what needs it not is kept, and it counts as a failure
reply([...right.slice(0, 60), ...right.slice(60).map((c) => ({ ...c, externalId: {} }))]);
assert.equal(Object.keys((await run1(async () => { throw new Error('tmdb 401'); })).m).length, 60);
globalThis.fetch = real;

const fixes = JSON.parse(fs.readFileSync(new URL('../fixes.json', import.meta.url), 'utf8'));
assert.deepEqual(Object.keys(fixes).sort(), ['i', 'm', 't']);
for (const t of Object.values(fixes)) for (const [n, kp] of Object.entries(t)) assert.ok(/^[1-9]\d*$/.test(n) && Number.isInteger(kp) && kp >= 0, n);

// the whole run as the workflow starts it, the network stubbed
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-'));
fs.writeFileSync(path.join(dir, 'net.mjs'), `
import { gzipSync } from 'node:zlib';
const csv = (plus) => 'm,k\\r\\n' + Array.from({ length: 200001 }, (_, i) => (i + 1) + ',' + (i === 4 ? 9 : i + 1 + plus) + '\\r\\n').join('');
const day2 = process.env.DAY !== '1';
let films = 0;
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => wait(f, ms === 300 ? 0 : ms, ...a); // the pause between requests
globalThis.fetch = async (u) => {
  u = new URL(u);
  if (u.host === 'query.wikidata.org') return new Response(csv(u.search.includes('P4983') ? 2000000 : 1000000));
  if (u.pathname.includes('movie_ids')) {
    if (!films++) return new Response('', { status: 404 }); // today's is not out yet
    return new Response(gzipSync('{"id":300001,"popularity":9}\\n{"id":300003,"popularity":1}\\n' + (day2 ? '{"id":300002,"popularity":4}\\n' : '')));
  }
  if (u.pathname.includes('tv_series_ids')) return new Response(gzipSync('{"id":300001,"popularity":9}\\n'));
  if (u.searchParams.has('id')) { // the check: every card is the film it is said to be, but 1000002
    if (process.env.DAY !== '2') return new Response('', { status: 500 });
    return Response.json({ docs: u.searchParams.getAll('id').map((kp) => ({ id: +kp, isSeries: kp > 2000000, externalId: { tmdb: kp === '1000002' ? 1 : kp % 1000000 } })), hasNext: false });
  }
  if (u.host === 'api.themoviedb.org') return new Response('', { status: 404 });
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
assert.deepEqual(run('2'), ['asked false 300002', 'asked true 300001']); // only what has no answer yet; the check takes the rest of the day
assert.deepEqual([read('m/002.json')[2], read('i/002.json')[2], read('m/003.json')[3]], [undefined, undefined, 1000003]); // not confirmed: out
assert.equal(read('t/' + fileOf(300001))[300001], 8);
assert.equal(read('m/' + fileOf(300001))[300001], undefined); // the same id given to both films: neither
// an id refused by the check does not come back with the API's answer
const kept = read('api.json');
kept.m[2] = [1000002, 1];
fs.writeFileSync(path.join(dir, 'out/api.json'), JSON.stringify(kept));
run('2');
assert.equal(read('m/002.json')[2], undefined);
// the series fail, the films are asked all the same
fs.rmSync(path.join(dir, 'out/api.json'));
assert.deepEqual(run('3'), ['asked false 300001,300002', 'asked true 300001', 'asked false 300003']);
fs.rmSync(dir, { recursive: true });
console.log('kp-mirror ok');
