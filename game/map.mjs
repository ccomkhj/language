// The ground plan of the town. One character is a tile of 12 by 12 metres.
// Pure data and geometry without graphics, so scripts can check it too.
//
//   + road   = bridge   . paving   g grass   ~ water   t forest (closed)
//   F half-timbered house   A tenement   M modern block   X landmark with its own model
export const T = 12;
export const PLAN = [
  'tttttttttttttttttttttttttttttttttttt',
  'tttttttttttttttttttttttttttttttttttt',
  'tt++++++++++++++++++++++++++++++++tt',
  'tt+XXXXXX+FFFFFFF+AAAAAAA+MMMMMMM+tt',
  'tt+......+FgggggF+AgggggA+M.....M+tt',
  'tt+......+FgggggF+AgggggA+M.....M+tt',
  'tt+......+FgggggF+AgggggA+M.....M+tt',
  'tt+......+FFF.FFF+AAA.AAA+XMM.MMM+tt',
  'tt++++++++++++++++++++++++++++++++tt',
  'tt+FFFFFF+.XXXXX.+gggggFF+MMMMMMM+tt',
  'tt+FggggF+.......+gXXXXgF+M.....M+tt',
  'tt+FggggF+.......+gXXXXgF+M.....M+tt',
  'tt+FggggF+.......+gggggFF+M.....M+tt',
  'tt+FF.FFF+.......+FFF.FFF+MMM.MMM+tt',
  'tt++++++++++++++++++++++++++++++++tt',
  'tt.......+.......+.......+........tt',
  '~~~~~~~~~=~~~~~~~=~~~~~~~=~~~~~~~~~~',
  '~~~~~~~~~=~~~~~~~=~~~~~~~=~~~~~~~~~~',
  '~~~~~~~~~=~~~~~~~=~~~~~~~=~~~~~~~~~~',
  'tt.......+.......+.......+........tt',
  'tt++++++++++++++++++++++++++++++++tt',
  'tt+AAAAAA+ggg.ggg+AAAAAAA+.......+tt',
  'tt+AggggA+g~~.ggg+A.....A+.XXXXX.+tt',
  'tt+AggggA+.......+A.....A+.XXXXX.+tt',
  'tt+AggggA+ggg.ggg+A.....A+.......+tt',
  'tt+AA.AAA+ggg.ggg+AAA.AAA+MMM.MMM+tt',
  'tt++++++++++++++++++++++++++++++++tt',
  'tttttttttttttttttttttttttttttttttttt',
  'tttttttttttttttttttttttttttttttttttt',
  'tttttttttttttttttttttttttttttttttttt',
];
export const COLS = PLAN[0].length;
export const ROWS = PLAN.length;
export const CURB = 3.6; // Half the width of the carriageway. The pavement takes the rest of the tile.
export const WALK = 5.25; // Where people walk on the pavement, measured from the middle of the road.

export const tile = (c, r) => PLAN[r]?.[c] ?? 't';
export const tileAt = (x, z) => tile(Math.floor(x / T), Math.floor(z / T));
export const isRoad = (t) => t === '+' || t === '=';
export const isOpen = (t) => isRoad(t) || t === '.' || t === 'g';
export const isHouse = (t) => t === 'F' || t === 'A' || t === 'M' || t === 'X';
export const centre = (c, r) => [(c + 0.5) * T, (r + 0.5) * T];
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// Where missions send the player. x and z in tiles; "sign" is the wall that carries the name.
export const PLACES = {
  bahnhof: { x: 6, z: 5.2 },
  kiosk: { x: 7.9, z: 6.55 },
  wg: { x: 5.5, z: 20.86, sign: { c: 5, r: 21, side: 'N' } },
  cafe: { x: 9.14, z: 11.5, sign: { c: 8, r: 11, side: 'E' } },
  markt: { x: 13.5, z: 12.4 },
  rathaus: { x: 13.5, z: 10.45, sign: { c: 13, r: 9, side: 'S' } },
  buergeramt: { x: 21.5, z: 20.86, sign: { c: 21, r: 21, side: 'N' } },
  bote: { x: 19.5, z: 8.14, sign: { c: 19, r: 7, side: 'S' } },
  bibliothek: { x: 25.14, z: 5.5, sign: { c: 24, r: 5, side: 'E' } },
  brandner: { x: 26.6, z: 8.14, sign: { c: 26, r: 7, side: 'S' } },
  praxis: { x: 30.5, z: 14.14, sign: { c: 30, r: 13, side: 'S' } },
  kirche: { x: 20.5, z: 12.4 },
  park: { x: 13.5, z: 23.5 },
  promenade: { x: 13.5, z: 15.5 },
  druckerei: { x: 29.5, z: 21.5, sign: { c: 29, r: 22, side: 'N' } },
};
export const placeAt = (key) => ({ x: PLACES[key].x * T, z: PLACES[key].z * T });

const key = (c, r) => r * COLS + c;

// Shortest way over tiles that pass the test, as a list of [column, row], both ends included.
export function route([c0, r0], [c1, r1], passable = isOpen) {
  const from = new Map([[key(c0, r0), null]]);
  const queue = [[c0, r0]];
  for (let i = 0; i < queue.length; i++) {
    const [c, r] = queue[i];
    if (c === c1 && r === r1) {
      const path = [];
      for (let at = [c, r]; at; at = from.get(key(...at))) path.unshift(at);
      return path;
    }
    for (const [dc, dr] of DIRS) {
      const next = [c + dc, r + dr];
      if (from.has(key(...next)) || !passable(tile(...next))) continue;
      from.set(key(...next), [c, r]);
      queue.push(next);
    }
  }
  return [];
}

// The open tile nearest to a point, for points inside a house or the river.
export function nearestTile(x, z, passable = isOpen) {
  const [c, r] = [Math.floor(x / T), Math.floor(z / T)];
  if (passable(tile(c, r))) return [c, r];
  let best = null;
  let distance = Infinity;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (!passable(tile(col, row))) continue;
      const [cx, cz] = centre(col, row);
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < distance) [best, distance] = [[col, row], d];
    }
  }
  return best;
}

// Advertising columns, one for each group. The first FIRST are spread over the whole town and then
// numbered outwards from the station. Later groups fill the gaps, so a column never moves.
const FIRST = 40;
export function columnSpots(count) {
  const candidates = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      if (t === '+') {
        // On the pavement, next to a wall or a square, away from junctions.
        const open = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        if (open.filter(Boolean).length !== 2 || open[0] !== open[2]) continue;
        DIRS.forEach(([dc, dr], i) => !open[i] && candidates.push([x + dc * 5.1, z + dr * 5.1]));
      } else if (t === '.') candidates.push([x + 3, z - 3]);
    }
  }
  const clear = candidates.filter(([x, z]) =>
    Object.keys(PLACES).every((name) => Math.hypot(placeAt(name).x - x, placeAt(name).z - z) > 7),
  );
  const start = placeAt('bahnhof');
  const fromStart = ([x, z]) => Math.hypot(x - start.x, z - start.z);
  const chosen = [clear.reduce((a, b) => (fromStart(a) < fromStart(b) ? a : b))];
  const gap = clear.map((spot) => Math.hypot(spot[0] - chosen[0][0], spot[1] - chosen[0][1]));
  while (chosen.length < Math.max(count, FIRST) && chosen.length < clear.length) {
    const next = clear[gap.indexOf(Math.max(...gap))];
    chosen.push(next);
    clear.forEach((spot, i) => (gap[i] = Math.min(gap[i], Math.hypot(spot[0] - next[0], spot[1] - next[1]))));
  }
  const first = chosen.slice(0, FIRST).sort((a, b) => fromStart(a) - fromStart(b));
  return [...first, ...chosen.slice(FIRST)].slice(0, count).map(([x, z]) => ({ x, z }));
}

// The carriageway lies a step below the pavement.
export const STEP = 0.13;
export function groundY(x, z) {
  const [c, r] = [Math.floor(x / T), Math.floor(z / T)];
  if (!isRoad(tile(c, r))) return 0;
  const [dx, dz] = [x - (c + 0.5) * T, z - (r + 0.5) * T];
  const [a, b] = [Math.abs(dx), Math.abs(dz)];
  if (a > CURB && b > CURB) return 0;
  const outside = a > CURB ? isRoad(tile(c + Math.sign(dx), r)) : b > CURB ? isRoad(tile(c, r + Math.sign(dz))) : true;
  return outside ? -STEP : 0;
}
