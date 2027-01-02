import { h } from '../app/dom.js';

// One thumb walks, the other looks around. Keyboard and mouse do the same on a computer.
export function createInput(stage) {
  const stick = h('div.stick', { 'aria-hidden': 'true' }, h('span.stick-knob'));
  stage.append(stick);
  const keys = new Set();
  const input = { x: 0, y: 0, lookX: 0, lookY: 0, run: false, looked: 0, enabled: true, onPress: () => {} };
  const REACH = 52;
  let move = null;
  let look = null;

  const release = () => {
    move = null;
    input.x = input.y = 0;
    stick.classList.remove('active');
  };
  stage.addEventListener('pointerdown', (event) => {
    if (event.target.tagName !== 'CANVAS' || !input.enabled) return;
    stage.setPointerCapture(event.pointerId);
    const box = stage.getBoundingClientRect();
    const walks = event.pointerType !== 'mouse' && event.clientX - box.left < box.width * 0.5 && event.clientY - box.top > box.height * 0.3;
    if (walks && !move) {
      move = { id: event.pointerId, x: event.clientX, y: event.clientY };
      stick.style.translate = `${move.x - box.left}px ${move.y - box.top}px`;
      stick.style.setProperty('--x', '0px');
      stick.style.setProperty('--y', '0px');
      stick.classList.add('active');
    } else if (!look) look = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  stage.addEventListener('pointermove', (event) => {
    if (move?.id === event.pointerId) {
      let [dx, dy] = [event.clientX - move.x, event.clientY - move.y];
      const d = Math.hypot(dx, dy);
      if (d > REACH) [dx, dy] = [(dx / d) * REACH, (dy / d) * REACH];
      input.x = dx / REACH;
      input.y = -dy / REACH;
      stick.style.setProperty('--x', `${dx}px`);
      stick.style.setProperty('--y', `${dy}px`);
    } else if (look?.id === event.pointerId) {
      input.lookX += event.clientX - look.x;
      input.lookY += event.clientY - look.y;
      input.looked = performance.now();
      [look.x, look.y] = [event.clientX, event.clientY];
    }
  });
  const up = (event) => {
    if (move?.id === event.pointerId) release();
    if (look?.id === event.pointerId) look = null;
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('contextmenu', (event) => event.target.tagName === 'CANVAS' && event.preventDefault());

  const typing = (event) => event.target.closest?.('input, textarea, button, a, dialog');
  addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (!event.repeat) input.onPress(key, event);
    if (typing(event) || !input.enabled) return;
    keys.add(key);
    if (key.startsWith('arrow') || key === ' ') event.preventDefault();
  });
  addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  const held = (...names) => names.some((name) => keys.has(name));
  input.read = () => {
    if (!input.enabled) return { x: 0, y: 0, run: false };
    const kx = (held('d', 'arrowright') ? 1 : 0) - (held('a', 'arrowleft') ? 1 : 0);
    const ky = (held('w', 'arrowup') ? 1 : 0) - (held('s', 'arrowdown') ? 1 : 0);
    if (kx || ky) return { x: kx, y: ky, run: !held('shift'), keyboard: true };
    return { x: input.x, y: input.y, run: Math.hypot(input.x, input.y) > 0.8 };
  };
  input.stop = () => {
    keys.clear();
    release();
    look = null;
  };
  return input;
}
