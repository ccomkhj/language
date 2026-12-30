// Network first, so new groups and corrections show up at once. The cache answers when the
// network is missing or too slow, which makes everything already published usable offline.
const CACHE = 'language';
const PATIENCE = 2500;
const SHELL = [
  './',
  'app/style.css',
  'app/app.js',
  'app/dom.js',
  'app/progress.mjs',
  'app/speech.js',
  'app/store.js',
  'app/text.js',
  'app/fonts/paytone-one.woff2',
  'app/fonts/rubik.woff2',
  'app/icons/icon.svg',
];

const store = async (urls) => {
  const cache = await caches.open(CACHE);
  await Promise.all(urls.map((url) => cache.add(new Request(url, { cache: 'no-cache' })).catch(() => {})));
};

const fromNetwork = async (request) => {
  const response = await fetch(request.mode === 'navigate' ? request.url : request, { cache: 'no-cache' });
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
};

const answer = async (request) => {
  const network = fromNetwork(request);
  network.catch(() => {});
  const cached = await caches.match(request, { ignoreSearch: true });
  if (!cached) return network;
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE, cached));
  return Promise.race([network.catch(() => cached), patience]);
};

addEventListener('install', (event) => {
  skipWaiting();
  event.waitUntil(store(SHELL));
});
addEventListener('activate', (event) => event.waitUntil(clients.claim()));
addEventListener('message', (event) => event.waitUntil(store(event.data)));
addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(registration.scope)) event.respondWith(answer(request));
});
