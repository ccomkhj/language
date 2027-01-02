# Roadmap for Letternau

What is there now is the first playable version: a town of 15 places, a story of 11 missions in three
chapters, 20 street scenes, rides, chases and hunts, and all published expressions on its columns.

Each step below is worth having on its own. Nothing later is needed for anything earlier to work.

## Next: more to do in the same town

- **Story, one chapter at a time.** Plain text in `german/town/story.txt`. Good next ones: a job
  interview, a flat hunt, a wedding, a town election.
- **More street scenes** in `german/town/scenes.txt`, so that people do not repeat themselves.
- **Listening missions**: a phone call or an announcement without text, answered by going to the right
  place.
- **Writing missions**: a letter to the office, put together from formal expressions.

## Then: a town that remembers

- **Rooms** to go into: café, flat, office, station hall.
- **People with a memory**: they come back to what you promised and to the expressions you missed.
- **Seasons and events**: Christmas market, snow, a street festival, each with its own expressions.
- **Your own room**, furnished with what you earn.
- **Trams and a second district** once the 40 columns have become 80.

## Later: what needs more than files

GitHub Pages can only hand out files, so these need a small server and someone to look after it:

- **Seeing other learners** walk through the same town, with a fixed set of phrases to exchange.
- **Solving missions in pairs**, each with half of the information.
- **Talking freely** to the people of the town. That also needs a paid language model.

## Other languages

The engine in `game/` knows no German. Another language needs `<language>/town/story.txt`, `scenes.txt`
and `cast.json`, and `"town": "Name"` in its `language.json`.
