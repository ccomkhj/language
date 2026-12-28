# Language

Learn expressions ten at a time. German first: 300 expressions in 30 groups, B1 to B2.

Live at **[www.huijo.xyz/language/german/](https://www.huijo.xyz/language/german/)**.

Static files, no API, no account. Progress stays on the device, and everything works offline after
the first visit. "Add to home screen" installs it as an app.

## Using it

Tap to see the meaning, tap again for the next expression. **Repeat** puts a card on a pile you can
go through later. Swiping works too. On a keyboard: space or → to go on, ← back, `R` repeat,
`L` listen, `Esc` all groups.

## Adding material

In Claude Code, inside this repository:

```
/add-expressions german 5 B2 work and politics
```

Every part is optional. The same skill starts a new language.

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
| `PRODUCT.md`, `DESIGN.md` | What the app is for and how it looks |

Fonts: Paytone One and Rubik, both under the SIL Open Font License (`app/fonts/`).
