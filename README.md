# Metadata Shqip

A Stremio and Nuvio add-on that fills the home screen for someone who watches with Albanian subtitles. It gives **rows, genres, recommendations and Albanian descriptions**. It gives no video and no subtitles: those come from the other add-ons.

- **Rows:** "Filma për ty", "Top 10 filma sot", "Filma të rinj", "Mafia dhe gangsterë", "Bazuar në ngjarje të vërteta", "Filma me grabitje", "Seriale krimi" and about 25 more. The names stay, and what is in them changes every few days by itself.
- **Only films with Albanian subtitles:** 4,800 films and 280 series that have them, plus new films as soon as they get them.
- **Zhanre**, in Discover: about 100 genres and micro-genres.
- **Recommendations:** from films picked on the add-on's page, and from what is watched.
- **Albanian descriptions:** ready for 37,000 films. Other films, series and episodes are translated by Gemini, never by Google Translate. Titles and names stay as they are known.
- **Search** in Albanian: a title, an actor, a genre or a kind of film ("filma lufte", "grabitje", "al pacino").

An add-on can't change how Stremio or Nuvio look. It only fills them.

## Add it

Open the add-on's address in a browser (`https://YOUR-APP.onrender.com`), pick a few films he likes, then:

- **Stremio:** tap **Shto në Stremio** and confirm. For the big picture at the top of the home screen: **Settings > Interface > Show Spotlight**, then pick "Filma për ty" under **Spotlight catalogs**. Stremio's own rows ("Popular", "Featured") stay above these; only its paid plan can move or hide rows.
- **Nuvio:** tap **Kopjo adresën për Nuvio** and paste it under **Settings > Addons > Add Addon**. Then move it **above Cinemeta**, and if **TMDB Enrichment** is on, turn off its **Basic Info**.

Why two addresses: Stremio always shows Cinemeta's English text for IMDb IDs. So there the titles have IDs of their own (`shq:tt0111161`), and streams and subtitles are still asked with the IMDb ID. Nuvio lets you choose which add-on comes first, so there they keep the IMDb ID.

Stremio reads the list of rows only when the add-on is added. After a change to the rows, remove it and add it again.

## Files

| File | What it does |
| --- | --- |
| `lib/rows.js` | The rows and their order. Change them here. |
| `lib/films.js` | Genres, micro-genres, taste, films like a film, search |
| `lib/titles.js` | Series, Top 10, new films (from TMDB) |
| `lib/taste.js` | What was watched and saved |
| `lib/meta.js` | The page of one film or series |
| `lib/translate.js` | Gemini |
| `data/films.json` | Films with Albanian subtitles and their descriptions |
| `data/stories/` | Descriptions of the other films |
| `data/series.json` | Series with Albanian subtitles |
| `descriptions.json` | Descriptions written by hand. They come before all others. |
| `public/` | The add-on's page |

`npm test` checks everything without a network (stand-ins for the other sites are in `test/tmdb.js`).

## Run it on Render

New > Web Service, this repository, build `npm install`, start `npm start`, plan Free. Settings (environment variables):

| Name | |
| --- | --- |
| `TMDB_API_KEY` | needed (themoviedb.org, Settings > API) |
| `GEMINI_API_KEY` | for descriptions that aren't ready (aistudio.google.com) |
| `REDIS_URL` | a free Render Key Value, so that translations and what was watched are kept |

Never put a key in these files. On the free plan the server sleeps after 15 minutes without a visit, and the next visit takes up to a minute. Rows are therefore kept on the device for up to three days, each renewed on another day.

## Sources

Film data and pictures: [TMDB](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB. Logos and IMDb ratings: Stremio's Cinemeta. "People who liked this also liked" is worked out from TMDB's recommendations and from MovieLens 32M (F. Maxwell Harper and Joseph A. Konstan, 2015, GroupLens); no ratings are in this repository. Not for commercial use. Typeface: Figtree (OFL, `public/OFL-figtree.txt`).
