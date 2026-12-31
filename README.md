# kp-mirror

Номер фильма на Кинопоиске по его номеру IMDb: обычные JSON-файлы на GitHub Pages, без ключей и лимитов.
Их читают плагины [lampa-torbox](https://github.com/EdemBey/lampa-torbox) и приложение
[LampaX](https://github.com/EdemBey/lampa-native): часть источников ищет фильмы только по номеру Кинопоиска.

Адрес: **https://edembey.github.io/kp-mirror/**

| Путь | Что |
|---|---|
| `i/NNN.json` | `{"133093": 301}`: номер IMDb без `tt` и нулей → номер Кинопоиска. `NNN` — остаток от деления номера IMDb на 1024, три или четыре цифры |
| `lists/ru.json` | что сейчас популярно на Кинопоиске: номера TMDB по порядку. `films`, `series`, `shows`, `newFilms`, `newSeries`, `newShows`, `weekSeries`, `weekShows` (серия вышла или выйдет в пределах недели) |
| `manifest.json` | дата сборки (`generatedAt`, секунды) и сколько названий (`titles`) |

Пример: «Матрица», `tt0133093` → 133093 % 1024 = 997 → `i/997.json`.

Данные — [Wikidata](https://www.wikidata.org) (свойства P345 и P2603), лицензия CC0. Названия, у которых там
несколько номеров Кинопоиска, и номера, записанные сразу за несколькими названиями, пропущены. Новинок в таблице мало: Wikidata узнаёт о них не сразу.

Обновляется раз в день ([kp-mirror.yml](.github/workflows/kp-mirror.yml)) одним коммитом в ветку `kp-data`. Если ответ
Wikidata неполный, остаётся прежняя таблица.
