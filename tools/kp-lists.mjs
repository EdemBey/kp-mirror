// What is popular on Kinopoisk now, as TMDB ids in Kinopoisk's order: lists/ru.json, for the rows of LampaX.
// {"films", "series", "shows", "newFilms", "newSeries", "newShows", "weekSeries", "weekShows": [TMDB number, ...]}
import { pathToFileURL } from 'node:url';

const TMDB_KEY = '4ef0d7355d9ffb5151e987764708ce96'; // Lampa's own, public
const DAY = 86400000;
const LEAST = 5; // fewer titles than this is a fault, the published list stays

// name → [the request, pages of 20, series on TMDB?]. TV shows and the new ones have no list of Kinopoisk's own: by votes.
// New: this year's rated 7 and more, and in its first three months the last year's too.
export function sources(now) {
  const votes = (type, from) => `films?order=NUM_VOTE&type=${type}&yearFrom=${from}`;
  const year = now.getUTCFullYear();
  const fresh = (type) => votes(type, now.getUTCMonth() < 3 ? year - 1 : year) + '&ratingFrom=7';
  return {
    films: ['films/collections?type=TOP_POPULAR_MOVIES', 10, false],
    series: ['films/collections?type=POPULAR_SERIES', 10, true],
    shows: [votes('TV_SHOW', year - 1), 5, true],
    newFilms: [fresh('FILM'), 5, false],
    newSeries: [fresh('TV_SERIES'), 5, true],
    newShows: [fresh('TV_SHOW'), 5, true],
  };
}

const plain = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The one TMDB found that is this title: the same name, and the year or the one next to it; never by the name alone.
export function same(item, found) {
  const names = new Set([item.nameRu, item.nameOriginal, item.nameEn].map(plain).filter(Boolean));
  return found.find((m) => {
    const year = +(m.release_date || m.first_air_date || '').slice(0, 4);
    return year && item.year && Math.abs(year - item.year) <= 1
      && [m.title, m.name, m.original_title, m.original_name].some((n) => names.has(plain(n)));
  });
}

// An episode out in the past week or in the next one
export const airs = (m, now) => [m.last_episode_to_air, m.next_episode_to_air]
  .some((e) => e?.air_date && Math.abs(Date.parse(e.air_date) - now) <= 7 * DAY);

async function json(url, headers = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.name }));
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    if (i === 2 || r.status === 401 || r.status === 402 || r.status === 403) throw new Error('status ' + r.status); // never the address: it has the key
    await new Promise((done) => setTimeout(done, 1500 * (i + 1)));
  }
}
const tmdb = (path, query = '') => json(`https://api.themoviedb.org/3/${path}?api_key=${TMDB_KEY}&language=ru-RU${query}`);

// Eight at a time, in their order
async function each(items, f) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await f(items[i]);
    }
  }));
  return out;
}

// known: Kinopoisk id → TMDB number, from the tables; else by the IMDb id, else by the name and the year
async function find(item, tv, known) {
  const n = known.get(item.kinopoiskId);
  if (n) return n;
  const kind = tv ? 'tv' : 'movie';
  if (/^tt\d+$/.test(item.imdbId || '')) {
    const m = (await tmdb('find/' + item.imdbId, '&external_source=imdb_id'))?.[kind + '_results']?.[0];
    if (m) return m.id;
  }
  for (const name of new Set([item.nameRu, item.nameOriginal].filter(Boolean))) {
    const m = same(item, (await tmdb('search/' + kind, '&query=' + encodeURIComponent(name)))?.results || []);
    if (m) return m.id;
  }
  return 0;
}

// before: the lists published; one that fails stays as it was. ids: {m, t}, Maps of TMDB number → Kinopoisk id.
export async function lists(before, ids, key, now = new Date()) {
  const flip = (map) => new Map([...map].map(([n, kp]) => [kp, n]));
  const known = { false: flip(ids.m), true: flip(ids.t) };
  const out = { ...before };
  const put = (name, list) => {
    if (list.length >= (name.startsWith('week') ? 1 : LEAST)) out[name] = list; // few shows have an episode a week
    console.log(name, list.length);
  };
  for (const [name, [query, pages, tv]] of Object.entries(sources(now))) {
    try {
      const items = [];
      for (let page = 1, last = pages; page <= last; page++) {
        const a = await json(`https://kinopoiskapiunofficial.tech/api/v2.2/${query}&page=${page}`, { 'X-API-KEY': key });
        if (!Array.isArray(a?.items)) throw new Error('not a list');
        items.push(...a.items);
        last = Math.min(pages, a.totalPages || 1);
      }
      put(name, [...new Set(await each(items, (item) => find(item, tv, known[tv])))].filter(Boolean));
    } catch (e) { console.log(`::warning::${name}: ${e.message}`); }
  }
  for (const [name, from] of [['weekSeries', 'series'], ['weekShows', 'shows']]) {
    try {
      const all = out[from] || [];
      const on = await each(all, async (n) => { const m = await tmdb('tv/' + n); return m && airs(m, now); });
      put(name, all.filter((_, i) => on[i]));
    } catch (e) { console.log(`::warning::${name}: ${e.message}`); }
  }
  return out;
}

// node tools/kp-lists.mjs: the lists printed, nothing written
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await lists({}, { m: new Map(), t: new Map() }, process.env.KP_KEY)));
}
