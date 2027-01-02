# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: static HTML, CSS and plain JavaScript modules and no build tool. The cards have no dependencies; the town uses one, three.js, kept in the repository. This is because it is served straight from GitHub Pages and has to stay cheap to maintain for years. Node is used only by the authoring scripts.

## Users

One learner first: B1 German, working towards B2, living with the language every day and studying in short gaps, mostly on a phone held in one hand. Anyone else with the link gets the same thing, without an account.

## Product Purpose

Learn German expressions ten at a time. Open the page, see an expression, try to recall it, tap to see the meaning and two example sentences, tap for the next one. Success is finishing a group in two or three minutes and coming back the next day.

The same expressions can also be played: Letternau is a 3D town where they are needed to get something done, in a story, on a bike, in an argument. Cards are for the two minutes at the bus stop, the town for the evening on the sofa. Neither requires the other, and both keep one shared record of what is known.

## Positioning

The material is written ahead of time by a Claude skill that lives in the same repository. Running the skill adds more groups. The site itself never calls an API, needs no account and works offline.

## Operating Context

Phone first: bus, train, queue, sofa; daylight and dark rooms; patchy signal. Desktop second, with a keyboard. Published at www.huijo.xyz/language/german/. Other languages will follow as sibling folders.

## Capabilities and Constraints

- Letternau: single player, every column open from the start, nothing is lost by playing badly. No real people, no server, no purchases.
- First release: 300 expressions in 30 groups of 10, German explained in English, B1 to B2.
- Mostly multi-word expressions; single nouns are allowed.
- A card shows the German first. One tap reveals, the next tap moves on.
- After the reveal the learner answers "Don't know" or "I know it". Known cards are gone, the others collect in one pile across all groups.
- A star marks a card as important. Important cards come first in the pile.
- Progress is stored only on the device. It can be copied as text or a file, loaded elsewhere, and given to the skill, which plans new groups around it.
- Terms used in the interface: expression, group, repeat, important.

## Evidence on Hand

The expressions and example sentences in `german/groups/`. They are written by Claude and not yet checked by a native speaker. There are no users, testimonials or results to cite.

## Product Principles

1. The German expression is the biggest thing on the screen.
2. One obvious next action at any moment, always in the same place under the thumb.
3. Nothing to set up, nothing to configure, nothing to lose by closing the tab.
4. More material must never make the app more complicated. A new group becomes a new column in town by itself.
5. In the town, German is how you get things done, never a quiz that interrupts the game.

## Accessibility & Inclusion

WCAG 2.2 AA. German text is marked up as German so screen readers pronounce it correctly. Full keyboard use, reduced motion and browser zoom are supported.
