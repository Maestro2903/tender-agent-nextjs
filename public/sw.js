/* Alerts only: shows what the server sends, and opens the right page. It keeps no pages, so nothing goes stale. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "Tender desk", { body: d.body || "", icon: "/icon-192.png", badge: "/badge-96.png", tag: d.path || undefined, renotify: !!d.path, data: { path: d.path || "/notifications" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = new URL(e.notification.data?.path || "/notifications", self.location.origin);
  if (to.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))[0];
    if (!open) return self.clients.openWindow(to.href);
    await open.focus();
    return open.navigate(to.href).catch(() => self.clients.openWindow(to.href));
  })());
});
