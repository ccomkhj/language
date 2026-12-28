// Progress for one language, kept on this device only.
//   at:   cards finished in the current run of a group, by group number
//   done: groups finished at least once
//   pile: ids ("4.7" = group 4, card 7) of the cards marked to repeat
const empty = () => ({ at: {}, done: {}, pile: [], last: null });

export function openStore(language) {
  const key = `language:${language}`;
  let state = empty();
  try {
    state = { ...state, ...JSON.parse(localStorage.getItem(key)) };
  } catch {
    // Unreadable or blocked storage: carry on with a fresh, in-memory state.
  }

  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // Private mode or full storage. Progress still works until the tab closes.
    }
  };

  return {
    at: (group) => state.at[group] ?? 0,
    isDone: (group) => Boolean(state.done[group]),
    last: () => state.last,
    pile: () => [...state.pile],
    inPile: (id) => state.pile.includes(id),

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
    mark(id, repeat) {
      state.pile = state.pile.filter((other) => other !== id);
      if (repeat) state.pile.push(id);
      save();
    },
  };
}
