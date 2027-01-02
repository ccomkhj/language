# Language

Learn expressions ten at a time. German first, B1 to B2.

Live at **[www.huijo.xyz/language/german/](https://www.huijo.xyz/language/german/)**.

Static files, no API, no account. Progress stays on the device, and everything works offline after
the first visit. "Add to home screen" installs it as an app.

There are two ways to learn the same expressions:

- **The cards**: ten at a time, two minutes, one hand.
- **[Letternau](https://www.huijo.xyz/language/german/town/)**: a 3D town in the browser.

## Letternau

You arrive in a small town whose advertising columns have gone blank, with the wrong suitcase. Walk,
cycle and drive, talk your way through a story in three chapters, and print the columns again. Each of
the 40 groups is one column. Each one you print paints the streets around it.

- **Talk**: pick or build the right sentence. People react to the wrong one too.
- **Word gates**: ride through the gate with the missing word. Right is a boost, wrong slows you down.
- **Chase** and **word hunt**: catch a thief, or the words the wind has scattered over the market.
- **Columns**: two inks each, five expressions per ink.
- **The street**: people with a speech bubble have a problem. Others have odd jobs for you.

On a phone: drag on the left to walk, drag on the right to look, one button to do things. On a keyboard:
`WASD` or arrows, `Shift` to slow to a walk, `E` to act, `1` to `4` to answer, `M` notebook.

The game and the cards share what they know about you. Get an expression wrong in town and it is on your
pile to repeat. Get it right three times on different occasions and it counts as known.

What it is not: there are no other players, because GitHub Pages only serves files. See
[ROADMAP.md](ROADMAP.md).

## Using the cards

Tap to see the meaning, then answer:

- **I know it**: the card is gone from its group. The tick box at the end of a group brings it back.
- **Don't know**: the card goes on the pile to repeat.
- **Star**: important. Starred cards come first when you repeat, until you know them.

Swiping left goes on without marking, swiping right goes back. On a keyboard: space or → to go on,
← back, `K` I know it, `D` don't know, `S` star, `L` listen, `Esc` all groups.

## Your progress

Progress stays in the browser. The page **Your progress** copies it as text or saves it as a JSON
file, and loads such a copy on another device. When two copies meet, the newer mark wins for each card.
The town travels in the same copy.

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
refreshes the generated files (`index.html`, `town/index.html`, `groups.json`, `manifest.webmanifest`).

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
| `german/town/` | The game's story, street scenes and people, as plain text |
| `app/` | The cards, shared by all languages |
| `game/` | The town, shared by all languages |
| `sw.js` | Offline support |
| `scripts/build.mjs` | Checks and generated files |
| `scripts/progress.mjs` | Takes in your progress and reports on it |
| `PRODUCT.md`, `DESIGN.md`, `ROADMAP.md` | What it is for, how it looks, where it can go |

Fonts: Paytone One and Rubik, both under the SIL Open Font License (`app/fonts/`). The town is drawn with
[three.js](https://threejs.org) under the MIT licence (`game/vendor/`), copied in, so nothing loads from elsewhere.
