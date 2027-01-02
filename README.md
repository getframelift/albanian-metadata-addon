# Metadata Shqip

A Stremio and Nuvio add-on that fills the home screen for someone who watches with Albanian subtitles. It gives **rows, genres, recommendations and Albanian descriptions**. It gives no video and no subtitles: those come from the other add-ons.

- **A home screen like Netflix's:** other rows and other films at every visit, chosen from about 1,000 micro-genres ("Filma kriminalë të errët me gangsterë", "Trillera koreanë", "Filma me Denzel Washington") by what he watches. See [below](#how-the-home-screen-is-made).
- **Only films with Albanian subtitles:** 4,800 films and 280 series that have them, plus new films as soon as they get them.
- **Filters** in Discover. Stremio: genre, order, years, rating, language and length, several at once. Nuvio has one list per catalogue, so there each filter is a catalogue: "Sipas humorit", "Sipas viteve", "Zhanri dhe vitet", "Sipas aktorit", "Më të vlerësuarat" and more.
- **Recommendations:** from films picked on the add-on's page, and from what is watched.
- **Albanian descriptions:** ready for 37,000 films. Other films, series and episodes are translated by Gemini, never by Google Translate. Titles and names stay as they are known.
- **Search** in Albanian: a title, an actor, a genre or a kind of film ("filma lufte", "grabitje", "al pacino", "trillera koreane").

An add-on can't change how Stremio or Nuvio look. It only fills them.

## Add it

Open the add-on's address in a browser (`https://YOUR-APP.onrender.com`), pick a few films he likes, then:

- **Stremio:** tap **Shto në Stremio** and confirm. For the big picture at the top of the home screen: **Settings > Interface > Show Spotlight**, then pick "Filma për ty" under **Spotlight catalogs**. Stremio's own rows ("Popular", "Featured") stay above these; only its paid plan can move or hide rows.
- **Nuvio:** tap **Kopjo adresën për Nuvio** and paste it under **Settings > Addons > Add Addon**. Then move it **above Cinemeta**, and if **TMDB Enrichment** is on, turn off its **Basic Info**. If the new rows end up at the bottom of the home screen, turn on **Follow addons order** in the home screen's catalog settings.

Why two addresses: Stremio always shows Cinemeta's English text for IMDb IDs. So there the titles have IDs of their own (`shq:tt0111161`), and streams and subtitles are still asked with the IMDb ID. Nuvio lets you choose which add-on comes first, so there they keep the IMDb ID.

Stremio reads the list of rows only when the add-on is added. After a change to the rows, remove it and add it again.

## How the home screen is made

Each time the app opens (20 minutes or more after the last time, or after something was watched), `lib/home.js` makes a new page:

1. **What he likes.** Finished, half watched, saved, or left after a few minutes (that counts against it). A long memory for what he has always liked and a short one for this week. Genres, micro-genres, actors, directors, countries and decades; series count for films too, and the other way round.
2. **Points for every micro-genre:** how well its best films suit him, how much it says about him in particular, the hour (horror at night, family films on Sunday morning, short films on a weekday evening) and the season (Christmas, Halloween, 28 November).
3. **Rows picked one by one.** A row loses points when it is like one already on the page, and gains when it covers a side of his taste that is missing. Three places are kept for things he hasn't tried. A row comes back after four visits at the earliest.
4. **Films drawn by lot, where better ones have better odds.** What he saw several times without opening it goes down for some days, and no film opens two rows.

**Nuvio** asks for its rows at every start, so the names change there. A TV first shows the last page, then the new one. **Stremio** keeps the names it got on the first day, so there the rows stay and the films in them change; "Zbulimi i ditës", "Zgjedhje për këtë orë", "Diçka ndryshe" and "Të ngjashme me ato që pe" hold another micro-genre in every part of the day, and each film's description starts with its name.

Everything that is watched through one address's server goes into one taste, so the add-on is for one person or one household.

## Files

| File | What it does |
| --- | --- |
| `lib/rows.js` | The places on the home screen and their order, for each app. Change them here. |
| `lib/home.js` | Which rows and films a page holds |
| `lib/micro.js` | The micro-genres of films and their Albanian names |
| `lib/series.js` | The micro-genres of series, and series like a series |
| `lib/discover.js` | The filters |
| `lib/taste.js` | What was watched and saved, and what it says |
| `lib/clock.js` | Part of the day, weekend, season (`TIME_ZONE`, otherwise Europe/Tirane) |
| `lib/films.js` | Films, genres, how much a film suits someone, search |
| `lib/titles.js` | Series, Top 10, new films (from TMDB) |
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
| `REDIS_URL` | a free Render Key Value, so that translations, what was watched and the last page are kept |

Never put a key in these files. On the free plan the server sleeps after 15 minutes without a visit, and the next visit takes up to a minute. Nuvio on a TV therefore keeps the rows of the last page for a day and a half, and shows them while the server wakes.

## Sources

Film data and pictures: [TMDB](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB. Logos and IMDb ratings: Stremio's Cinemeta. "People who liked this also liked" is worked out from TMDB's recommendations and from MovieLens 32M (F. Maxwell Harper and Joseph A. Konstan, 2015, GroupLens); no ratings are in this repository. Not for commercial use. Typeface: Figtree (OFL, `public/OFL-figtree.txt`).
