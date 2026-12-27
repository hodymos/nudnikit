// Service worker registration + Web Push subscription.
function b64ToUint8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function sameKey(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]); }

export function pushState() {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return 'unsupported';
  return Notification.permission; // default | granted | denied
}

export async function setupPush(api, cfg) {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    // (each push payload carries actUrl/apikey, so the service worker needs no extra config)
    const st = pushState();
    if (st === 'granted') await subscribe(api, cfg, reg);
    return st;
  } catch (e) {
    console.warn('sw failed', e);
    return pushState();
  }
}

async function subscribe(api, cfg, reg) {
  if (!api.pushReady() || !cfg?.vapidPublic || !('PushManager' in window)) return;
  reg = reg || await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // a subscription made with an older VAPID key is rejected by FCM (403): replace it
  const key = sub?.options?.applicationServerKey;
  if (sub && key && !sameKey(new Uint8Array(key), b64ToUint8(cfg.vapidPublic))) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(cfg.vapidPublic) });
  await api.savePush(sub);
}

export async function requestPush(api, cfg) {
  if (pushState() === 'unsupported') return 'unsupported';
  const res = await Notification.requestPermission();
  if (res === 'granted') { try { await subscribe(api, cfg); } catch (e) { console.warn('subscribe failed', e); } }
  return res;
}
