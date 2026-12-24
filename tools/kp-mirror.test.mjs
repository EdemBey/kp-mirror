import assert from 'node:assert/strict';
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
console.log('kp-mirror ok');
