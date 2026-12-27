// הנודניקית service worker: offline shell + push notifications with action buttons.
const VERSION = 'nud-v1.0.2';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/main.js', './js/api.js', './js/parse.js', './js/nags.js', './js/logic.js', './js/push.js', './js/config.js',
  './nags/bank.json', './nags/taxonomy.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/badge-96.png',
];
const LABELS = { done: 'עשיתי ✓', snooze: 'סנוז 10 דק׳', notnow: 'לא עכשיו', escalate: 'הסלמה', leave: 'לעזוב' };

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// network-first for our own files (so updates arrive), cache fallback offline
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(r => r || caches.match('./index.html')))
  );
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(show(d.title || 'הנודניקית', d.body, d));
});

// Chrome caps action buttons at Notification.maxActions (2 on Android); extra ones are dropped.
// Server order is priority order: done, snooze, notnow → "לא עכשיו" lives in the note sheet (body tap).
function show(title, body, d) {
  const max = (self.Notification && Notification.maxActions) || 2;
  const actions = (d.actions || []).slice(0, max).map(a => ({ action: a, title: LABELS[a] || a }));
  return self.registration.showNotification(title, {
    body: body || 'יש פה משהו שמחכה לך.',
    tag: d.tag || d.noteId || 'nudnikit',
    // same tag + renotify:false updates an existing notification in place without sound
    // (Android 8+ ignores `silent`/`vibrate`; sound comes from the app's notification channel)
    renotify: !d.silent,
    silent: !!d.silent,
    requireInteraction: !d.silent && actions.length > 0, // desktop only; Android keeps it in the shade anyway
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png', // status-bar icon: Android uses only the alpha channel
    vibrate: d.silent ? undefined : [120, 60, 120, 60, 400],
    dir: 'rtl', lang: 'he',
    timestamp: Date.now(),
    actions,
    data: d,
  });
}

self.addEventListener('notificationclick', e => {
  const n = e.notification;
  const d = n.data || {};
  if (e.action && d.actUrl && d.token) {
    // Report the tap straight to the `act` function; the app does not open.
    // The notification stays until the answer arrives, then is swapped in place (quietly) or closed.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    e.waitUntil(
      fetch(d.actUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: d.apikey || '' },
        body: JSON.stringify({ noteId: d.noteId, token: d.token, action: e.action }),
        signal: ctl.signal,
      }).then(r => r.json()).then(j => {
        clearTimeout(timer);
        const quiet = { tag: d.tag || d.noteId, noteId: d.noteId, silent: true };
        if (!j || !j.ok) {
          if (j && j.error === 'conflict') return n.close(); // a parallel tap already handled it
          return show('הנודניקית', j && j.error === 'closed' ? 'הפתק הזה כבר סגור.' : 'לא הצלחתי לעדכן. אפשר לפתוח את האפליקציה.', quiet);
        }
        const done = j.ack ? show('הנודניקית', j.ack, quiet) : Promise.resolve(n.close());
        return done.then(() => self.clients.matchAll({ type: 'window' })).then(cs => cs.forEach(c => c.postMessage({ type: 'acted', noteId: d.noteId })));
      }).catch(() => { clearTimeout(timer); n.close(); return openApp(`./?note=${encodeURIComponent(d.noteId)}&act=${encodeURIComponent(e.action)}`); })
    );
    return;
  }
  n.close();
  e.waitUntil(openApp(d.noteId ? `./?note=${encodeURIComponent(d.noteId)}` : './'));
});

function openApp(path) {
  const url = new URL(path, self.registration.scope).href;
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) {
      if (c.url.startsWith(self.registration.scope)) { c.navigate(url).catch(() => {}); return c.focus(); }
    }
    return self.clients.openWindow(url);
  });
}
