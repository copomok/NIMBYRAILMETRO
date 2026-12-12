// 기존 앱이 Cache Storage의 다른 캐시를 지우므로 독립 DB에 원자적으로 보관.
const version = "2026121207";
const assets = [
  "./",
  "index.html",
  "192.png",
  "512.png",
  "manifest.json",
  "app.js?v=" + version,
  "style.css?v=" + version,
  "core.mjs",
  "worker.mjs",
  "route.mjs",
  "geometry.mjs",
  "network.json",
  "tracks.json",
  "services.json",
];
const store = new Promise((resolve, reject) => {
  const req = indexedDB.open("nimbirail-metro:" + self.registration.scope, 1);
  req.onupgradeneeded = () => req.result.createObjectStore("files");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
self.oninstall = (e) =>
  e.waitUntil(
    (async () => {
      const files = await Promise.all(
        assets.map(async (path) => {
          const url = new URL(path, self.registration.scope).href;
          const response = await fetch(url, { cache: "reload" });
          if (!response.ok) throw Error(path);
          return [url, await response.blob()];
        }),
      );
      const db = await store;
      await new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        const bucket = tx.objectStore("files");
        bucket.clear();
        for (const [url, body] of files) bucket.put(body, url);
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    })(),
  );
self.onactivate = (e) => e.waitUntil(self.clients.claim());
self.onfetch = (e) => {
  if (
    e.request.method !== "GET" ||
    !e.request.url.startsWith(self.registration.scope)
  )
    return;
  e.respondWith(
    (async () => {
      const db = await store;
      const body = await new Promise((resolve, reject) => {
        const req = db
          .transaction("files")
          .objectStore("files")
          .get(
            e.request.mode === "navigate" &&
              new URL(e.request.url).pathname ===
                new URL(self.registration.scope).pathname
              ? self.registration.scope
              : e.request.url,
          );
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return body
        ? new Response(body, { headers: { "Content-Type": body.type } })
        : fetch(e.request);
    })(),
  );
};
// build: cddaca6c7aa87f0b87be9134be8acd0b03e039629395e9252dc3d076bbcb9f45
