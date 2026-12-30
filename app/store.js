import { cardsMarked, clean, isKnown, isToRepeat, merge } from './progress.mjs';

// Progress for one language, kept on this device only.
export function openStore(language) {
  const key = `language:${language}`;
  let state;

  const load = () => {
    try {
      state = clean(JSON.parse(localStorage.getItem(key)));
    } catch {
      state = clean(state); // Unreadable or blocked storage: carry on in memory.
    }
  };
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // Private mode or full storage. Progress still works until the tab closes.
    }
  };
  load();
  // Another tab changed something. Take it over instead of overwriting it later.
  addEventListener('storage', (event) => event.key === key && load());

  const change = (id, changes) => {
    const { mark, important } = { ...state.cards[id], ...changes };
    state.cards[id] = { ...(mark && { mark }), ...(important && { important }), on: new Date().toISOString() };
    save();
  };

  return {
    at: (group) => state.at[group] ?? 0,
    isDone: (group) => Boolean(state.done[group]),
    last: () => state.last,
    isKnown: (id) => isKnown(state.cards[id]),
    isToRepeat: (id) => isToRepeat(state.cards[id]),
    isImportant: (id) => state.cards[id]?.important === true,
    markOf: (id) => state.cards[id]?.mark,
    counts: () => ({
      known: cardsMarked(state, isKnown).length,
      unknown: cardsMarked(state, (card) => card.mark === 'unknown').length,
      important: cardsMarked(state, (card) => card.important).length,
    }),
    // Starred cards first, then the ones that have waited longest.
    pile: () =>
      cardsMarked(state, isToRepeat).sort((a, b) => {
        const [x, y] = [state.cards[a], state.cards[b]];
        return (y.important ?? false) - (x.important ?? false) || Date.parse(x.on) - Date.parse(y.on);
      }),
    progress: () => state,

    open(group) {
      state.last = group;
      save();
    },
    advance(group, count, size) {
      if (count >= size) {
        state.done[group] = true;
        delete state.at[group];
      } else {
        state.at[group] = count;
      }
      save();
    },
    mark: (id, mark) => change(id, { mark }),
    star: (id, important) => change(id, { important }),
    take(progress) {
      state = merge(state, progress);
      save();
    },
  };
}
