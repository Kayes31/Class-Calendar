self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data.json().data || {};
  } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "Class routine", {
    body: d.body || "Open to see what changed.",
    icon: "icon-192.png",
    tag: d.tag || "routine",
    renotify: true,
    data: { day: d.day || "" }
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const day = e.notification.data?.day;
  const url = new URL(day ? "./#day-" + day : "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (all) => {
    const open = all.find((c) => c.url.startsWith(self.registration.scope));
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    open.postMessage({ day });
  }));
});
