---
name: Language
description: One expression at a time, set like a German object poster in two flat inks.
colors:
  oxblood: "#4a1522"
  oxblood-letter: "#f6b73c"
  petrol: "#0f3f46"
  petrol-letter: "#f9b69b"
  mustard: "#efb32b"
  mustard-letter: "#3e1018"
  ultramarine: "#1f2e78"
  ultramarine-letter: "#ffc07f"
  vermilion: "#b12e18"
  vermilion-letter: "#ffe9d2"
  bottle: "#24452f"
  bottle-letter: "#f2d06b"
  wall: "#eef1f2"
  wall-text: "#182126"
typography:
  poster:
    fontFamily: "Paytone One"
    fontSize: "2rem to 4.25rem"
  text:
    fontFamily: "Rubik"
    fontSize: "1rem to 1.375rem"
rounded:
  control: "0.625rem"
spacing:
  edge: "1.25rem"
---

# Design

## Overview

The model is Plakatstil, the German object poster of around 1910: one word, one flat colour, nothing
else. The app shows one expression at a time, so the expression is the poster. The style supplies
colour, lettering and one signature move. Layout and controls stay ordinary.

## Colors

- Six ink pairs, a ground and a lettering colour. A group keeps its pair everywhere:
  `(group - 1) % 6`. A card uses its two inks and nothing else, no greys and no extra accent.
- Revealing the meaning swaps the inks: lettering colour becomes the ground of the answer.
- In dark mode the swap would light up a dark room, so the answer sits on a slightly lighter shade
  of the same ground, and the two bright grounds get dark versions.
- The group list sits on a cool neutral wall. Ink runs across a row as the group progresses.
- Every pair has a contrast of at least 5.4:1. Keep new pairs above 4.5:1 in both modes.

## Typography

- Paytone One: expressions, page titles, group numbers. Nothing else.
- Rubik: everything else. Smallest size 0.9375rem.
- Placeholders (`jdm.`, `etw.`) are set in light Rubik inside the poster lettering, so the words worth
  learning stand out.
- An expression is as large as its longest word allows. It is never hyphenated or cut off.
- In examples the expression is bold. Translations are smaller, never paler.

## Elevation

None. Flat colour only: no shadows, gradients, glass or outlines around cards.

## Components

- **Answering:** always at the bottom, always in the same place. First "Show meaning" across the full
  width, then "Don't know" (outlined) and "I know it" (filled), equally wide.
- **Star:** below the sound button. Outline when off, filled when on.
- **Tick box:** at the end of a group, filled when known.
- **Steps:** one bar per card. The current one is taller, missed cards are hollow. State never
  depends on colour alone.
- **Icons:** drawn in `app/dom.js` with one stroke weight.

## Motion

Two movements: the answer rises (320 ms) and the next expression arrives (220 ms). Both disappear
with reduced motion.

## Letternau

The poster colours are the reward. A blank town is pale plaster and grey slate; every printed column paints the
houses around it in its two inks.

- **The look:** a real small town on a clear day: scanned surfaces, sun and sky, film colour, glowing windows
  at night. Nothing is a single flat colour. Yardstick: clearly above GTA San Andreas, on a phone.
- **Surfaces:** sixteen scans in one picture (`game/assets/surface.webp` and `relief.webp`). Houses, streets and
  furniture are built in code (`houses.js`, `town.js`) and name a layer, a tint, roughness and metal.
- **People** are ready-made bodies with recorded movements. The player wears a red jacket with the L of
  Letternau, so that they can be found in a crowd. **Cars** are
  everyday models of no real make; `scripts/assets/traffic.py` prepares them.
- **The interface stays flat.** Two inks and solid panels, so it never competes with the picture.
- **Lettering in the world** (columns, gates, signs) is Paytone One in a group's two inks.
- **On top of the picture:** solid panels only, no glass. The sheet with a conversation takes the ink of
  whoever speaks. Goal at the top left, map at the top right, one action button at the lower right.
- **During a ride** only the sentence and its two answers are shown.
- **A phone held sideways** gets the sheet on the right half, so the face stays visible.
- **Light** follows the hour. Lamps, windows and headlights come on at dusk.
- **Budget:** 14 MB to download, 260 draw calls, 1,100,000 triangles, 110 MB of pictures in memory. Three
  levels (`?graphics=high|middle|low`); the device picks one, and gives up sharpness first, then shadows, when
  it cannot keep up.
- **Reduced motion:** no confetti, no camera flight, houses change colour at once.

## Do's and Don'ts

- Do keep one obvious next action.
- Do test at 320 px, in both colour schemes, with the longest expression in the set.
- Don't add streaks, points, badges or settings to the cards. The town has euros and a count of inks, both earned
  with German; it has no streaks, no timers that punish and nothing to buy.
- Don't put a second colour pair on a card.
