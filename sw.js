const CACHE = "blueprint-designer-offline-v1";
const URLS = [
  "index.html","dashboard.html","requirements.html","templates.html","editor.html","login.html","signup.html",
  "css/styles.css","css/plan.svg","js/app.js","js/catalog.js","js/plan-core.js","js/plan-files.js",
  "js/editor.js","js/templates.js","js/ai.js","js/view3d.js","js/backend.js","js/config.js"
];
const assets = new Set(URLS.map((url) => new URL(url,self.registration.scope).pathname));
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(URLS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith("blueprint-designer-offline-") && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === new URL(self.registration.scope).pathname) url.pathname += "index.html";
  if (!assets.has(url.pathname)) return;
  url.search = "";
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    try {
      const response = await fetch(event.request);
      if (response.ok) { await cache.put(url.href,response.clone()); return response; }
      return await cache.match(url.href) || response;
    } catch (error) {
      const cached = await cache.match(url.href);
      if (cached) return cached;
      throw error;
    }
  }));
});
