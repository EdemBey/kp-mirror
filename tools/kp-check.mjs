// Is the Kinopoisk id Wikidata gives a title really that title's? People write them there, and some are another film's. The card
// poiskkino.dev has under the id is compared with TMDB's: a wrong film is worse than none, so what nothing confirms is left out.
import { batches, cardsOf } from './kp-api.mjs';

const TMDB_KEY = '4ef0d7355d9ffb5151e987764708ce96'; // Lampa's own, public
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const num = (imdb) => /^tt\d+$/.test(imdb || '') ? +imdb.slice(2) : 0;

// What TMDB says of a title: {imdb, names, year}; null when it has no such title.
export async function tmdbTitle(dir, n) {
  const r = await fetch(`https://api.themoviedb.org/3/${dir === 't' ? 'tv' : 'movie'}/${n}?api_key=${TMDB_KEY}&language=ru-RU&append_to_response=external_ids,alternative_titles`,
    { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const t = await r.json();
  const more = t.alternative_titles?.titles || t.alternative_titles?.results || [];
  return { imdb: num(t.external_ids?.imdb_id), names: [t.title || t.name, t.original_title || t.original_name, ...more.map((a) => a.title)],
    year: +(t.release_date || t.first_air_date || '').slice(0, 4) };
}

// Is this card TMDB's title `n`? imdb: the IMDb number Wikidata has beside the id, 0 none. ask: TMDB's answer, asked only when needed.
export async function sameTitle(card, dir, n, imdb, ask) {
  if (!card) return false;
  const [cardImdb, cardTmdb] = [num(card.externalId?.imdb), card.externalId?.tmdb];
  const kind = card.isSeries === (dir === 't'); // TMDB numbers films and series apart
  if (kind && cardTmdb === n && !(imdb && cardImdb && imdb !== cardImdb)) return true;
  const t = await ask(dir, n);
  if (!t) return false;
  if (t.imdb && cardImdb) return t.imdb === cardImdb;
  if (!kind || cardTmdb && cardTmdb !== n || !t.year || !card.year || Math.abs(t.year - card.year) > 1) return false;
  const names = new Set([card.name, card.enName, card.alternativeName, ...(card.names || []).map((x) => x?.name)].map(norm).filter(Boolean));
  return t.names.map(norm).some((x) => names.has(x));
}

// ids: {i, m, t}, Wikidata's Maps of number → Kinopoisk id. → Map of Kinopoisk id → {i, m, t}: whose it is said to be.
function claims(ids) {
  const all = new Map();
  for (const dir of ['i', 'm', 't']) for (const [n, kp] of ids[dir]) all.set(kp, { ...all.get(kp), [dir]: n });
  return all;
}

// verdicts: {i, m, t: {number: [Kinopoisk id, 1 or 0]}}. The ids found wrong go; those not looked at yet stay.
export function drop(ids, verdicts) {
  for (const dir of ['i', 'm', 't']) for (const [n, kp] of ids[dir]) {
    const v = verdicts[dir][n];
    if (v && v[0] === kp && !v[1]) ids[dir].delete(n);
  }
}

// Fills verdicts in place. rank: how early a TMDB title is looked at (the greater the earlier).
export async function check(ids, verdicts, rank, key, limit, title = tmdbTitle) {
  const all = claims(ids);
  const open = (dir, n, kp) => n && verdicts[dir][n]?.[0] !== kp;
  const queue = [...all].filter(([kp, c]) => ['i', 'm', 't'].some((dir) => open(dir, c[dir], kp)))
    .map(([kp, c]) => [kp, Math.max(c.m ? rank('m', c.m) : -1, c.t ? rank('t', c.t) : -1)]).sort((a, b) => b[1] - a[1]).map(([kp]) => kp);
  // → what is known of one id: [dir, number, right?]…; silent: TMDB did not answer, another day
  const one = async (kp, card) => {
    const c = all.get(kp);
    const found = [];
    let silent = false;
    for (const dir of ['m', 't']) if (c[dir]) {
      try { found.push([dir, c[dir], await sameTitle(card, dir, c[dir], c.i || 0, title)]); } catch { silent = true; }
    }
    const imdb = num(card?.externalId?.imdb);
    if (c.i && (imdb || !silent)) found.push(['i', c.i, imdb ? imdb === c.i : found.some(([, , yes]) => yes)]);
    return { kp, found, silent };
  };
  return batches(queue, limit, 20, async (batch) => {
    const cards = await cardsOf(batch, key);
    const got = [];
    for (let i = 0; i < batch.length; i += 10) got.push(...await Promise.all(batch.slice(i, i + 10).map((kp) => one(kp, cards.get(kp)))));
    const known = got.filter((g) => g.found.length), right = known.filter((g) => g.found.some(([, , yes]) => yes));
    // nearly all of Wikidata's ids are right (97 % of 240 looked at by hand): many wrong at once is a fault of the API or a
    // change in it, and a verdict is for good
    if (known.length >= 50 && right.length < known.length * 0.7) throw new Error(`only ${right.length} of ${known.length} ids confirmed: not believed`);
    for (const { kp, found } of known) for (const [dir, n, yes] of found) verdicts[dir][n] = [kp, +yes];
    const silent = got.filter((g) => g.silent).length;
    if (silent > batch.length / 4) throw new Error(`tmdb did not answer about ${silent} of ${batch.length}`); // else a day's quota for nothing
  });
}
