// The map, drawn once and then shown small in the corner and large in the notebook.
import { COLS, PLACES, ROWS, T, centre, isHouse, placeAt, tile } from './map.mjs';
import { inksOf } from './town.js';

const COLOUR = { '+': '#ffffff', '=': '#ffffff', '.': '#e3e6e2', g: '#a9c795', t: '#7fa76c', '~': '#6fb1c2' };
const SCALE = 3; // Pixels per metre.

export function createMap({ spots, posters, places }) {
  const base = document.createElement('canvas');
  base.width = COLS * T * SCALE;
  base.height = ROWS * T * SCALE;
  const g = base.getContext('2d');

  function redraw() {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = tile(c, r);
        let colour = COLOUR[t] ?? '#c3cdd1';
        if (isHouse(t)) {
          const [x, z] = centre(c, r);
          const near = spots.reduce((best, s, i) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(spots[best].x - x, spots[best].z - z) ? i : best), 0);
          if (posters()[near + 1]) colour = inksOf(near + 1)[posters()[near + 1] > 1 ? 0 : 1];
        }
        g.fillStyle = colour;
        g.fillRect(c * T * SCALE, r * T * SCALE, T * SCALE + 1, T * SCALE + 1);
      }
    }
    spots.forEach(({ x, z }, i) => {
      const done = posters()[i + 1] ?? 0;
      const [ground] = inksOf(i + 1);
      g.beginPath();
      g.arc(x * SCALE, z * SCALE, 9, 0, 7);
      g.fillStyle = done ? ground : '#ffffff';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = done === 2 ? '#f6b73c' : '#4d5a61';
      g.stroke();
    });
  }

  const arrow = (ctx, x, y, angle, size) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI - angle);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.7, size * 0.8);
    ctx.lineTo(0, size * 0.4);
    ctx.lineTo(-size * 0.7, size * 0.8);
    ctx.closePath();
    ctx.fillStyle = '#182126';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = size * 0.3;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  };
  const dot = (ctx, x, y, r, colour) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = colour;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = r * 0.4;
    ctx.stroke();
    ctx.fill();
  };

  return {
    redraw,
    // Turns with the camera, so up on the map is straight ahead.
    drawSmall(canvas, player, goal, path, walkers, yaw) {
      const ctx = canvas.getContext('2d');
      const size = canvas.width;
      const zoom = size / 130;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = COLOUR.t;
      ctx.fillRect(0, 0, size, size);
      ctx.translate(size / 2, size * 0.6);
      ctx.rotate(yaw + Math.PI);
      ctx.scale(zoom, zoom);
      ctx.translate(-player.x, -player.z);
      ctx.drawImage(base, 0, 0, COLS * T, ROWS * T);
      if (path?.length > 1) {
        ctx.beginPath();
        path.forEach(([c, r]) => ctx.lineTo(...centre(c, r)));
        if (goal?.x !== undefined) ctx.lineTo(goal.x, goal.z);
        ctx.strokeStyle = '#b12e18';
        ctx.lineWidth = 2.6;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      for (const walker of walkers) if (walker.wants) dot(ctx, walker.x, walker.z, 2, '#4a1522');
      if (goal?.x !== undefined) {
        const [dx, dz] = [goal.x - player.x, goal.z - player.z];
        const d = Math.hypot(dx, dz);
        const f = Math.min(1, 47 / (d || 1));
        dot(ctx, player.x + dx * f, player.z + dz * f, 4, '#f6b73c');
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      arrow(ctx, size / 2, size * 0.6, player.yaw - yaw + Math.PI, size * 0.055);
    },
    drawLarge(canvas, player, goal) {
      const ctx = canvas.getContext('2d');
      const k = canvas.width / (COLS * T);
      ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
      ctx.font = '600 33px Rubik, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      for (const key of Object.keys(PLACES)) {
        const { x, z } = placeAt(key);
        ctx.lineWidth = 9;
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = '#182126';
        const at = [Math.max(70, Math.min(canvas.width - 90, x * k)), z * k + (key === 'bahnhof' ? -20 : key === 'kiosk' ? 36 : key === 'markt' ? 22 : 8)];
        ctx.strokeText(places[key], ...at);
        ctx.fillText(places[key], ...at);
      }
      if (goal?.x !== undefined) dot(ctx, goal.x * k, goal.z * k, 14, '#f6b73c');
      arrow(ctx, player.x * k, player.z * k, player.yaw, 22);
    },
  };
}
