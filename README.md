# Metadata Shqip

A Stremio/Nuvio metadata addon that gives movies, TV shows and episodes Albanian descriptions. Titles and character names stay as they are known (Spider-Man, Joker). Descriptions come from the first of these that has one:

1. `descriptions.json`, hand-written descriptions for popular titles
2. TMDB's own Albanian text
3. Automatic translation of the English text: Gemini if it has a key, otherwise Google Translate

It also adds rows to the Home screen:

- **For you:** "Filma për ty" and "Seriale për ty", based on what you watch and save in Nuvio
- **Genres and micro-genres:** Filma Western, Filma Lufte, Mafia dhe Gangsterë, Seriale Turke, Filma Shqiptarë and others
- **Zhanre**, in Discover: about 60 genres and micro-genres to choose from

To change the rows, edit `rows.js`.

## 1. Get a TMDB key

1. Create a free account on themoviedb.org.
2. Open your account **Settings > API** and request a key.
3. Copy the **API Key**. The longer **API Read Access Token** works too.

## 2. Put the files on GitHub

1. On github.com, create a new repository, for example `albanian-metadata-addon`.
2. Choose **Add file > Upload files** and upload all files of this project to the top level, not inside a folder.
3. Commit. On a phone, turn on "Desktop site" in your browser if you don't see the upload option.

Never put your TMDB key in these files. It goes into Render in the next step.

## 3. Deploy on Render

1. Sign in on render.com and choose **New > Web Service**.
2. Connect GitHub and pick the repository.
3. Fill in the form:

| Field | Value |
| --- | --- |
| Language | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Compute plan | Free |

4. Add an environment variable named `TMDB_API_KEY` with your key as the value.
5. Choose **Deploy web service** and wait until it is live.
6. Open `https://YOUR-APP.onrender.com/` in a browser. It shows your addon URL.
7. Test it with `https://YOUR-APP.onrender.com/meta/movie/tt1375666.json` (Inception). You should see an Albanian description.

## 4. Add it to Nuvio

1. In Nuvio, open **Settings > Addons**, choose **Add Addon**, and paste `https://YOUR-APP.onrender.com/manifest.json`. You can also do this on nuvio.tv under **Account > Addons**.
2. **Move the addon above Cinemeta** and any other metadata addon. Nuvio puts new addons at the bottom and uses the first one that answers, so without this step you keep seeing English.
3. On Nuvio TV, check that **Settings > Layout > Detail Page > Prefer meta from external addon** is on.
4. If **TMDB Enrichment** is on, turn off its **Basic Info** option. Otherwise Nuvio replaces the Albanian title and description with its own TMDB text.

Keep Cinemeta installed below this addon. It still fills your Home screen, and it is the backup when this addon can't answer.

## Optional settings

Add these as environment variables in Render.

| Name | Value | What it does |
| --- | --- | --- |
| `TRANSLATE_TITLES` | `true` | Translates titles too |
| `REDIS_URL` | `redis://...` | Long-term memory for translations and watch history. Use the internal URL of a free Render Key Value instance in the same region |
| `GEMINI_API_KEY` | your key | Translates with Google Gemini, which sounds more natural. Free key from aistudio.google.com/apikey. At the free limit, Google Translate takes over |
| `GEMINI_MODEL` | model ID | Default is `gemini-3.5-flash-lite` |
| `USE_CLAUDE` | `true` | Translates with the Claude API first. Needs `ANTHROPIC_API_KEY` |
| `ANTHROPIC_API_KEY` | your key | Claude API key from platform.claude.com. Usage is paid |
| `CLAUDE_MODEL` | model ID | Default is `claude-haiku-5-5` |
| `MYMEMORY_EMAIL` | your email | Raises the daily limit of the last backup translator, MyMemory |

Your addon URL is public. If you turn on Claude, set a spending limit on your Anthropic account, because anyone who has the URL can cause translations.

Nuvio keeps an answer for up to a day, so a changed setting may not show right away for titles you already opened.

## Good to know

- **Sleep:** Render's free plan stops the addon after 15 minutes without visits. The next visit takes about a minute, and without `REDIS_URL` the memory starts empty again. To avoid the wait, have a free monitor such as cron-job.org open `https://YOUR-APP.onrender.com/` every 10 minutes. That uses up to 744 of Render's 750 free hours a month, so run no other free service on that account.
- **Watch history:** Nuvio tells this addon what you play, save and mark as watched. The addon keeps the last 100 titles (only their ID, type, points and time). Everyone who uses the same addon URL shares one history, so keep the URL to yourself.
- **The free Key Value store** loses its data if Render restarts it. The rows then start learning again.
- **Episodes:** descriptions are translated, and titles stay in English. For very long shows, part of it may still be in English the first time. The rest is ready about 10 minutes later. Only the newest 600 episodes are translated.
- **Updates:** Render does not see new commits by itself when the repository was added by its public link. After a change, choose **Manual Deploy** on Render.
- **Adding your own description:** add a line to `descriptions.json` with the IMDb ID, a word from the English title, and the text.
- **Episode numbers** come from TMDB. For a few shows, mostly anime, they differ from IMDb's, and streams may not match.
- **`npm audit` warnings** come from stremio-addon-sdk's own dependencies. Don't run `npm audit fix --force`, because it replaces the SDK with a very old version.

## If something is wrong

| What you see | What to check |
| --- | --- |
| Deploy fails with "TMDB_API_KEY is missing" | Add the variable in Render and redeploy |
| `{"err":"handler error"}` | Open Render's **Logs**. "HTTP 401" means the TMDB key is wrong |
| Description is in English on the test page | The logs show which translator failed. The addon tries again after 10 minutes |
| English in Nuvio but Albanian on the test page | Repeat steps 2 to 4 of "Add it to Nuvio" |
