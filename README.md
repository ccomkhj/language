# Language

Learn expressions ten at a time. German first, B1 to B2.

Live at **[www.huijo.xyz/language/german/](https://www.huijo.xyz/language/german/)**.

Static files, no API, no account. Progress stays on the device, and everything works offline after
the first visit. "Add to home screen" installs it as an app.

## Using it

Tap to see the meaning, then answer:

- **I know it**: the card is gone from its group. The tick box at the end of a group brings it back.
- **Don't know**: the card goes on the pile to repeat.
- **Star**: important. Starred cards come first when you repeat, until you know them.

Swiping left goes on without marking, swiping right goes back. On a keyboard: space or → to go on,
← back, `K` I know it, `D` don't know, `S` star, `L` listen, `Esc` all groups.

## Your progress

Progress stays in the browser. The page **Your progress** copies it as text or saves it as a JSON
file, and loads such a copy on another device. When two copies meet, the newer mark wins for each card.

On an iPhone, Safari can delete stored data after a week without a visit. Adding the page to the home
screen is safer, but the app there can start empty, so load a copy once. Saving a copy now and then is
the surest way.

## Adding material

In Claude Code, inside this repository:

```
/add-expressions german 5 B2 work and politics
```

Every part is optional. The same skill starts a new language.

To build on what you know, paste your progress after the command or name the saved file. Claude keeps
it in `progress/`, which git ignores, so it never becomes public. `node scripts/progress.mjs` shows
what it says.

By hand: add `german/groups/031.json`, then run `node scripts/build.mjs`. It checks every card and
refreshes the generated files (`index.html`, `groups.json`, `manifest.webmanifest`).

## Running it locally

```
python3 -m http.server
```

Then open <http://localhost:8000/german/>.

## Publishing

GitHub Pages serves the `main` branch: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
The address comes from the custom domain of `ccomkhj.github.io`, so this repository needs no `CNAME`.

## What is where

| Path | What |
|---|---|
| `german/groups/` | The expressions, one file per group |
| `german/language.json` | Name and voice of the language |
| `app/` | The app, shared by all languages |
| `sw.js` | Offline support |
| `scripts/build.mjs` | Checks and generated files |
| `scripts/progress.mjs` | Takes in your progress and reports on it |
| `PRODUCT.md`, `DESIGN.md` | What the app is for and how it looks |

Fonts: Paytone One and Rubik, both under the SIL Open Font License (`app/fonts/`).
