// Every sound is made on the spot, so there are no audio files to load.
let context = null;
let master;
let engine;
export let muted = false;

export function wakeSound() {
  if (context) return context.resume?.();
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  context = new Audio();
  master = context.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(context.destination);
  const wave = context.createOscillator();
  wave.type = 'sawtooth';
  const soft = context.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 260;
  const gain = context.createGain();
  gain.gain.value = 0;
  wave.connect(soft).connect(gain).connect(master);
  wave.start();
  engine = { wave, gain, soft };
}
export function mute(value) {
  muted = value;
  if (master) master.gain.value = value ? 0 : 0.5;
}

function tone(frequency, at, length, { type = 'triangle', volume = 0.2, to } = {}) {
  if (!context || muted) return;
  const start = context.currentTime + at;
  const wave = context.createOscillator();
  const gain = context.createGain();
  wave.type = type;
  wave.frequency.setValueAtTime(frequency, start);
  if (to) wave.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  wave.connect(gain).connect(master);
  wave.start(start);
  wave.stop(start + length + 0.02);
}
function hiss(length, volume, frequency, at = 0) {
  if (!context || muted) return;
  const buffer = context.createBuffer(1, context.sampleRate * length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  const gain = context.createGain();
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(master);
  source.start(context.currentTime + at);
}

export const play = {
  step: () => hiss(0.06, 0.1, 900),
  right: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.07, 0.25)),
  wrong: () => tone(196, 0, 0.3, { type: 'square', volume: 0.07, to: 130 }),
  pick: () => tone(880, 0, 0.12, { volume: 0.12 }),
  coin: () => [988, 1319].forEach((f, i) => tone(f, i * 0.08, 0.3, { type: 'square', volume: 0.06 })),
  bump: () => hiss(0.18, 0.5, 220),
  bell: () => [1568, 1568].forEach((f, i) => tone(f, i * 0.16, 0.4, { volume: 0.12 })),
  horn: () => [370, 466].forEach((f) => tone(f, 0, 0.35, { type: 'sawtooth', volume: 0.07 })),
  ring: () => [0, 0.18, 0.5, 0.68].forEach((at) => tone(1175, at, 0.14, { volume: 0.1 })),
  press: () => {
    hiss(0.25, 0.6, 180);
    hiss(0.5, 0.25, 1800, 0.15);
    [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35 + i * 0.09, 0.5, { volume: 0.16 }));
  },
  finale: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.13, 0.5, { volume: 0.17 })),
};

export function engineSound(kind, speed) {
  if (!engine) return;
  const on = kind === 'car' || kind === 'van';
  engine.gain.gain.setTargetAtTime(on ? 0.05 + Math.abs(speed) * 0.006 : 0, context.currentTime, 0.1);
  engine.wave.frequency.setTargetAtTime((kind === 'van' ? 38 : 46) + Math.abs(speed) * 7, context.currentTime, 0.08);
  engine.soft.frequency.setTargetAtTime(220 + Math.abs(speed) * 45, context.currentTime, 0.1);
}
