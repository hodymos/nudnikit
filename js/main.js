import { CONFIG } from './config.js';
import { makeAPI } from './api.js';
import { parseNote, parseTime, formatDue } from './parse.js';
import { loadNags, buildLines, previewLine, isSensitive } from './nags.js';
import { canEscalate, isOpen } from './logic.js';
import { setupPush, pushState, requestPush } from './push.js';

const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  api: null, me: null, people: [], notes: [], doneCount: 0,
  selected: null,           // recipient id for new notes
  draft: '', pending: null, // pending note waiting for a time
  ask: null,                // assistant line above the composer
  screen: 'loading',        // loading | onboarding | home | confirm
  confirm: null,            // { recipientId, task, due, intensity }
  sheetId: null, overlay: null, // overlay: invite | settings | join | disconnect
  openSwipe: null, toast: null, banner: null, joinCode: null, joinInfo: null,
  push: 'unknown', busy: false,
};

const g = (m, f) => (S.me?.gender === 'f' ? f : m);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const personById = id => (id === S.me?.id ? { id, name: S.me.name, gender: S.me.gender, self: true } : S.people.find(p => p.id === id));
const firstName = n => String(n || '').trim().split(/\s+/)[0];

/* ---------------- install (Android) ---------------- */
// Pushes are most reliable from Chrome; Samsung Internet installs are flaky, so we point users to Chrome.
const UA = navigator.userAgent || '';
const ENV = {
  android: /Android/i.test(UA),
  samsungBrowser: /SamsungBrowser/i.test(UA),
  standalone: matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches,
};
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.screen === 'home') render(); });
addEventListener('appinstalled', () => { installEvt = null; ENV.installed = true; if (S.screen === 'home') render(); });
const INSTALL_SNOOZE = 'nud.installHint';
function showInstallHint() {
  if (!ENV.android || ENV.standalone || ENV.installed) return false;
  return Number(localStorage.getItem(INSTALL_SNOOZE) || 0) < Date.now();
}
function viewInstallHint() {
  if (!showInstallHint()) return '';
  let text, btn;
  if (ENV.samsungBrowser) {
    text = 'מהדפדפן של סמסונג ההתקנה וההתראות פחות אמינות. כדאי לפתוח את הקישור ב-Chrome ולהתקין משם.';
    btn = `<a class="btn small red" href="intent://${esc(location.host + location.pathname)}#Intent;scheme=https;package=com.android.chrome;end">לפתוח ב-Chrome</a>`;
  } else if (installEvt) {
    text = 'ככה אני מקבלת אייקון משלי, וההתראות מגיעות בשם הנודניקית.';
    btn = `<button class="btn small red" data-act="install">להתקין</button>`;
  } else {
    text = 'בתפריט ⋮ של Chrome: ״התקנת האפליקציה״ או ״הוספה למסך הבית״.';
    btn = '';
  }
  return `<div class="card push-card install-card"><span><b>להתקין את הנודניקית בטלפון</b><span class="muted small">${text}</span><span class="install-row mt8">${btn}<button class="link" data-act="installLater">לא עכשיו</button></span></span></div>`;
}

/* ---------------- icons ---------------- */
const ICON = {
  logo: (s = 52) => `<svg width="${s}" height="${s}" viewBox="0 0 52 52" fill="none" aria-hidden="true"><circle cx="26" cy="10" r="6" fill="#C2412B"/><circle cx="26" cy="29" r="15" fill="#F6E3D6" stroke="#1C1A19" stroke-width="2"/><circle cx="20" cy="28" r="4" stroke="#1C1A19" stroke-width="2"/><circle cx="32" cy="28" r="4" stroke="#1C1A19" stroke-width="2"/><path d="M24 28h4M21 37c3-2 7-2 10 0" stroke="#1C1A19" stroke-width="2" stroke-linecap="round"/></svg>`,
  send: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  trash: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  gear: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" stroke="currentColor" stroke-width="1.6"/></svg>`,
  close: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  bell: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

/* ---------------- boot ---------------- */
async function boot() {
  const m = location.hash.match(/join=([A-Za-z0-9]+)/);
  if (m) { S.joinCode = m[1].toUpperCase(); history.replaceState(null, '', location.pathname + location.search); }
  render();
  try {
    await loadNags();
    S.api = await makeAPI(CONFIG);
    if (S.api.mode === 'mock') window.__nud = S;
    S.me = await S.api.me();
    S.api.subscribe(onEvent);
    setupPush(S.api, CONFIG).then(st => { S.push = st; render(); });
    if (!S.me) {
      S.screen = 'onboarding'; render();
      if (S.joinCode) { try { S.joinInfo = await S.api.getInvite(S.joinCode); render(); } catch {} }
      return;
    }
    await afterLogin();
  } catch (e) {
    console.error(e);
    S.screen = 'error'; S.error = e?.message || String(e); render();
  }
}

async function afterLogin() {
  await refresh();
  S.screen = 'home';
  if (S.joinCode) await openJoin();
  render();
  handleActionFromUrl();
}

async function refresh() {
  const [people, notes, doneCount, requests, pending] = await Promise.all([S.api.people(), S.api.listNotes(), S.api.doneThisWeek(), S.api.myRequests(), S.api.myPending()]);
  S.people = people || []; S.notes = notes || []; S.doneCount = doneCount || 0;
  S.requests = requests || []; S.pendingEmails = (pending || []).map(x => x.email);
  if (S.myEmail === undefined) { try { S.myEmail = await S.api.myEmail(); } catch { S.myEmail = null; } }
}

let refreshTimer;
function onEvent(ev) {
  if (ev.kind === 'changed') { clearTimeout(refreshTimer); refreshTimer = setTimeout(async () => { await refresh(); render(); }, 150); }
  if (ev.kind === 'push') {
    if (ev.toMe) {
      if (!ev.silent) showLocalNotification(ev);
      S.banner = { body: ev.body, actions: ev.actions, note: ev.note, role: ev.role };
      announce(ev.body);
    } else if (S.api.mode === 'mock' && ev.role === 'recipient' && ev.actions?.length) {
      S.banner = { body: ev.body, actions: ev.actions, note: ev.note, role: 'partner', partnerName: personById(ev.toId)?.name };
    }
    render();
  }
}

function showLocalNotification(ev) {
  if (S.api.mode !== 'mock' || Notification?.permission !== 'granted') return;
  navigator.serviceWorker?.ready.then(reg => reg.showNotification('הנודניקית', {
    body: ev.body, tag: ev.note.id, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', lang: 'he', dir: 'rtl',
    data: { mock: true, noteId: ev.note.id },
  })).catch(() => {});
}

// Notification button tapped while the app had to open (fallback path from sw.js)
async function handleActionFromUrl() {
  const p = new URLSearchParams(location.search);
  const noteId = p.get('note'), action = p.get('act');
  if (noteId) {
    history.replaceState(null, '', location.pathname);
    const n = S.notes.find(x => x.id === noteId);
    if (n && action) await doAct(n, action);
    else if (n) { S.sheetId = n.id; render(); }
  }
}

/* ---------------- actions ---------------- */
// one persistent live region (outside #app, which is fully re-rendered)
function announce(text) { const el = document.getElementById('live'); if (el) { el.textContent = ''; setTimeout(() => { el.textContent = text; }, 50); } }

function toast(text, undo) {
  clearTimeout(S._toastT);
  S.toast = { text, undo };
  announce(text);
  S._toastT = setTimeout(() => { S.toast = null; render(); }, undo ? 5000 : 3500);
  render();
}

async function doAct(note, action) {
  const before = { ...note };
  S.sheetId = null; S.banner = null; render();
  const r = await S.api.act(note, action);
  if (!r || !r.ok) {
    const why = r?.error;
    toast(why === 'cooldown' ? 'רגע, רק עכשיו הסלמתי. נחכה כמה דקות.' : why === 'max' ? 'הגענו לסוף הסולם. מכאן רק אכזבה שקטה.' : why === 'closed' ? 'הפתק הזה כבר סגור.' : why === 'not-yet' ? 'קודם נדנוד ראשון. אחר כך הסלמה. יש סדר.' : 'משהו לא עבד. נסו שוב בעוד רגע.');
    return;
  }
  await refresh();
  const L = before.lines || {};
  const self = before.sender === before.recipient;
  const msgs = {
    done: self || before.sender !== S.me.id ? (L.done || 'יופי.') : 'סגור. סימנתי שבוצע.',
    snooze: 'עוד 10 דקות.', notnow: L.notnow || 'בסדר.',
    escalate: `הסלמתי לדרגה ${(before.escalation || 0) + 1}. נראה אותו מתחמק מזה.`,
    leave: 'בסדר. ככה זה אצלכם. אני לא מתערבת.', self: 'סגור. סימנתי שבוצע.',
    tomorrow: 'נדחה למחר. כמובן.',
  };
  if (action === 'escalate' && before.recipient !== S.me.id) {
    const who = personById(before.recipient);
    msgs.escalate = `הסלמתי לדרגה ${(before.escalation || 0) + 1}. נראה את ${firstName(who?.name) || 'זה'} ${who?.gender === 'f' ? 'מתחמקת' : 'מתחמק'} מזה.`;
  }
  const undoable = ['done', 'tomorrow', 'self'].includes(action) && (before.sender === S.me.id);
  toast(msgs[action] || 'בוצע.', undoable ? async () => { await S.api.restoreNote(before); await refresh(); render(); } : null);
}

async function submitComposer(text) {
  text = (text ?? S.draft).trim();
  if (!text) { S.ask = g('על מה לנדנד? כתוב כמו שמדברים.', 'על מה לנדנד? כתבי כמו שמדברים.'); render(); return; }
  const people = S.people.flatMap(p => [{ id: p.id, name: firstName(p.name) }, ...(p.real_name && p.real_name !== p.name ? [{ id: p.id, name: firstName(p.real_name) }] : [])]);
  const now = new Date();
  const looksNew = /^(תזכיר|להזכיר|תנדנד|נדנד|לנדנד|תגיד)/.test(text);
  // answering a follow-up question ("למי?" / "מתי?")
  if (S.pending && !looksNew) {
    const p = { ...S.pending };
    if (p.stage === 'who') {
      const who = parseWho(text, people);
      if (!who) { S.ask = askWho(); S.draft = ''; render(); return; }
      p.recipientId = who;
      const rest = parseTime(text, now);
      if (!p.due && rest.found) p.due = rest.due;
    } else {
      const t = parseTime(text, now);
      if (!t.found) { S.ask = askWhenAgain(); S.draft = ''; render(); return; }
      p.due = t.due;
    }
    return continueNote(p);
  }
  S.pending = null;
  const r = parseNote(text, { people, now });
  if (!r.task || r.task.length < 2) { S.ask = g('ומה בדיוק? כתוב מה צריך לעשות.', 'ומה בדיוק? כתבי מה צריך לעשות.'); render(); return; }
  // who: only from the text ("לי" / "לטוהר"); with nobody connected it can only be me
  const recipientId = r.self ? S.me.id : (r.recipientId || (S.people.length ? null : S.me.id));
  continueNote({ recipientId, task: r.task, due: r.due });
}

function continueNote(p) {
  const now = new Date();
  if (!p.recipientId) { S.pending = { ...p, stage: 'who' }; S.ask = askWho(); S.draft = ''; render(); focusComposer(); return; }
  if (!p.due) { S.pending = { ...p, stage: 'when' }; S.ask = askWhen(); S.draft = ''; render(); focusComposer(); return; }
  if (p.due - now < 30000) p.due = new Date(now.getTime() + 60000);
  openConfirm({ recipientId: p.recipientId, task: p.task, due: p.due });
}

function parseWho(text, people) {
  const t = text.trim().replace(/^(?:זה\s+|ל-?)?/, '');
  if (/^(?:לי|אני|אותי|לעצמי|עצמי|בשבילי)(?=[\s,.!?]|$)/.test(text.trim()) || /^(?:אני|עצמי)(?=[\s,.!?]|$)/.test(t)) return S.me.id;
  const hit = people.find(p => p.name && (t.startsWith(p.name) || text.trim().startsWith('ל' + p.name)));
  return hit ? hit.id : null;
}
const askWho = () => {
  const names = S.people.map(p => 'ל' + firstName(p.name));
  return `למי לנדנד? ${g('לך', 'לך')}${names.length ? ' או ' + names.join(' או ') : ''}? ${g('כתוב', 'כתבי')} ״לי״ או ״${(names[0] || 'לטוהר')}״.`;
};
const ASK_WHEN = ['ומתי זה בדיוק? אני צריכה שעה, לא סיפורים.', 'מתי? אני לא קוראת מחשבות. כמעט.', 'מתי לנדנד? למשל ״ב-12״ או ״מחר בבוקר״.'];
const askWhen = () => ASK_WHEN[Math.floor(Math.random() * ASK_WHEN.length)];
const askWhenAgain = () => 'לא הבנתי מתי. ' + g('כתוב', 'כתבי') + ' למשל ״ב-14:00״, ״בעוד שעה״ או ״מחר בערב״.';

function openConfirm(c) {
  S.pending = null; S.ask = null; S.draft = '';
  S.confirm = { intensity: 'classic', ...c };
  S.screen = 'confirm';
  render();
}

async function sendConfirm() {
  if (S.busy) return;
  const c = S.confirm;
  const rec = personById(c.recipientId) || { name: S.me.name, gender: S.me.gender };
  const self = c.recipientId === S.me.id;
  S.busy = true; render();
  try {
    const lines = buildLines({ task: c.task, recipient: { name: firstName(rec.name), gender: rec.gender }, sender: { name: firstName(S.me.name), gender: S.me.gender }, self, intensity: c.intensity });
    await S.api.createNote({ recipientId: c.recipientId, task: c.task, due: c.due, intensity: c.intensity, lines });
    S.screen = 'home'; S.confirm = null;
    await refresh();
    const hh = `${c.due.getHours()}:${String(c.due.getMinutes()).padStart(2, '0')}`;
    toast(self ? `נקבע. ${hh}, אני על זה.` : `נשלח ל${firstName(rec.name)}. ${hh}, אני על זה.`);
  } catch (e) {
    console.error(e);
    toast(/limit|cap/.test(e?.message || '') ? 'די להיום. 30 נדנודים זה גם בשבילי הרבה.' : 'לא הצלחתי לשמור. בדקו את החיבור ונסו שוב.');
  } finally { S.busy = false; render(); }
}

// a time phrase the parser reads back exactly (zero-padded 24h hour, explicit day)
function dueText(d) {
  const now = new Date();
  const day = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const hh = `ב-${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (day === 0) return hh;
  if (day === 1) return `מחר ${hh}`;
  return `ב-${d.getDate()}.${d.getMonth() + 1} ${hh}`;
}

async function saveEdit(note, text) {
  if (text.trim() === (S.editPrefill || '').trim()) { S.sheetId = null; render(); return; }
  if (text.length > 300) { toast('זה ארוך מדי בשבילי. עד 300 תווים.'); return; }
  const rec = personById(note.recipient) || {};
  const r = parseNote(text, { people: S.people.map(p => ({ id: p.id, name: firstName(p.name) })), now: new Date() });
  const task = r.task && r.task.length > 1 ? r.task : note.task;
  const due = r.due || new Date(note.due_at);
  if (due < new Date()) { toast('השעה הזו כבר עברה. ' + g('נסה', 'נסי') + ' שעה אחרת.'); return; }
  const lines = buildLines({ task, recipient: { name: firstName(rec.name), gender: rec.gender }, sender: { name: firstName(S.me.name), gender: S.me.gender }, self: note.sender === note.recipient, intensity: note.intensity });
  const before = { ...note };
  try {
    await S.api.updateNote(note.id, { task, category: lines.category, due_at: due.toISOString(), next_fire_at: due.toISOString(), status: 'scheduled', lines, next_body: lines.first, snoozes: 0, sender_seen_stuck: false });
  } catch (e) { console.warn(e); toast('לא הצלחתי לעדכן. בדקו את החיבור ונסו שוב.'); return; }
  S.sheetId = null; await refresh();
  toast(`עודכן. ${formatDue(due)}, אני על זה.`, async () => { await S.api.restoreNote(before); await refresh(); render(); });
}

async function deleteNote(note) {
  const before = { ...note };
  S.openSwipe = null; S.sheetId = null;
  try { await S.api.deleteNote(note.id); } catch (e) { console.warn(e); toast('לא הצלחתי למחוק. בדקו את החיבור ונסו שוב.'); return; }
  await refresh();
  toast('נמחק. כאילו לא היה. (היה.)', async () => { await S.api.restoreNote(before); await refresh(); render(); });
}

async function openJoin() {
  try {
    S.joinInfo = await S.api.getInvite(S.joinCode);
    S.overlay = S.joinInfo ? 'join' : null;
    if (!S.joinInfo) { S.joinCode = null; toast('הקישור הזה כבר לא בתוקף. ' + g('בקש', 'בקשי') + ' קישור חדש.'); }
  } catch { S.joinCode = null; toast('לא הצלחתי לפתוח את ההזמנה.'); }
}

/* ---------------- rendering ---------------- */
function render() {
  const scroll = document.querySelector('.scroll')?.scrollTop;
  const focus = document.activeElement?.id;
  let html = '';
  if (S.screen === 'loading') html = `<div class="center"><div class="pulse">${ICON.logo(64)}</div></div>`;
  else if (S.screen === 'error') html = viewError();
  else if (S.screen === 'onboarding') html = viewOnboarding();
  else if (S.screen === 'confirm') html = viewConfirm();
  else html = viewHome();
  html += viewSheet() + viewOverlay() + viewBanner() + viewToast();
  $app.innerHTML = html;
  // entrance animations only when a sheet/banner/toast first appears, not on every re-render
  const sheetKey = S.sheetId || S.overlay || null;
  $app.classList.toggle('still-sheet', !!sheetKey && sheetKey === lastShown.sheet);
  $app.classList.toggle('still-banner', !!S.banner && S.banner === lastShown.banner);
  $app.classList.toggle('still-toast', !!S.toast && S.toast === lastShown.toast);
  const sheetOpened = sheetKey && sheetKey !== lastShown.sheet;
  lastShown.sheet = sheetKey; lastShown.banner = S.banner; lastShown.toast = S.toast;
  if (scroll) { const sc = document.querySelector('.scroll'); if (sc) sc.scrollTop = scroll; }
  if (focus) { const el = document.getElementById(focus); if (el && el.tagName === 'INPUT') { el.focus(); const v = el.value; el.setSelectionRange?.(v.length, v.length); } }
  if (sheetOpened) document.querySelector('.sheet')?.focus({ preventScroll: true });
  bind();
}
const lastShown = { sheet: null, banner: null, toast: null };
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (S.sheetId) { S.sheetId = null; render(); }
  else if (S.overlay && S.overlay !== 'join') { S.overlay = null; render(); }
  else if (S.banner) { S.banner = null; render(); }
});

function viewError() {
  const why = navigator.onLine === false ? 'אין חיבור לאינטרנט. מתחברים ומנסים שוב.' : 'לא הצלחתי להתחבר לשרת. נסו שוב בעוד רגע.';
  return `<div class="center col gap">${ICON.logo(64)}<h2>משהו השתבש</h2><p class="muted">${why}</p><p class="muted small" dir="auto">${esc(S.error)}</p><button class="btn primary" data-act="reload">לנסות שוב</button></div>`;
}

function viewOnboarding() {
  const gsel = S.obGender || 'f';
  return `<main class="screen onboarding">
    <div class="ob-hero">${ICON.logo(84)}<h1 class="title">הנודניקית</h1><p class="subtitle">כי מישהי צריכה להזכיר.</p></div>
    <form class="ob-form" id="obForm">
      <label class="lbl" for="obName">איך קוראים לך?</label>
      <input id="obName" class="field" autocomplete="given-name" enterkeyhint="go" maxlength="30" value="${esc(S.obName || '')}" placeholder="השם הפרטי">
      <label class="lbl" for="obEmail">המייל שלך</label>
      <input id="obEmail" class="field" type="email" dir="ltr" autocomplete="email" inputmode="email" maxlength="200" value="${esc(S.obEmail || '')}" placeholder="name@gmail.com">
      <p class="muted small field-hint">ככה אחרים יוכלו להוסיף אותך. אף אחד לא רואה אותו.</p>
      <span class="lbl">איך לפנות אלייך?</span>
      <div class="seg" role="radiogroup" aria-label="פנייה">
        <button type="button" role="radio" aria-checked="${gsel === 'f'}" class="seg-btn ${gsel === 'f' ? 'on' : ''}" data-act="obg" data-v="f">את</button>
        <button type="button" role="radio" aria-checked="${gsel === 'm'}" class="seg-btn ${gsel === 'm' ? 'on' : ''}" data-act="obg" data-v="m">אתה</button>
      </div>
      <button class="btn primary big" type="submit">יאללה, מתחילים</button>
      ${S.joinCode ? `<p class="muted center-text small">${S.joinInfo?.from_name ? `${esc(firstName(S.joinInfo.from_name))} ${S.joinInfo.from_gender === 'f' ? 'הזמינה' : 'הזמין'} אותך. ` : ''}אחרי זה נאשר את ההזמנה.</p>` : ''}
    </form>
  </main>`;
}

function noteTitle(n) {
  if (n.sender === n.recipient) return `אני · ${n.task}`;
  if (n.sender === S.me.id) return `${firstName(personById(n.recipient)?.name) || '—'} · ${n.task}`;
  return `מ${firstName(personById(n.sender)?.name) || '—'} · ${n.task}`;
}
function noteTag(n) {
  const rec = personById(n.recipient);
  const self = n.sender === n.recipient;
  const toMe = n.recipient === S.me.id && !self;
  const f = rec?.gender === 'f';
  if (n.escalation > 0) return { t: `הסלמה ${n.escalation}/5`, hot: true };
  if (n.status === 'notnow') return { t: self ? 'אמרת לא עכשיו' : toMe ? 'אמרת לא עכשיו' : (f ? 'אמרה לא עכשיו' : 'אמר לא עכשיו'), hot: true };
  if (n.snoozes > 0) {
    const who = self || toMe ? 'דחית' : (f ? 'דחתה' : 'דחה');
    return { t: n.snoozes === 1 ? `${who} פעם אחת` : n.snoozes === 2 ? `${who} פעמיים` : `${who} ${n.snoozes} פעמים`, hot: true };
  }
  if (n.status === 'fired') return { t: toMe ? 'מחכה לך' : 'נשלח', hot: false };
  return { t: 'ממתין', hot: false };
}
function noteTime(n) { return formatDue(new Date(n.next_fire_at || n.due_at)); }

function viewHome() {
  const me = S.me;
  const circles = [{ id: me.id, label: g('לעצמי', 'לעצמי'), inner: 'אני' }, ...S.people.map(p => ({ id: p.id, label: firstName(p.name), inner: firstName(p.name).slice(0, 1) }))];
  const placeholder = S.people.length ? `למשל: תזכירי ל${firstName(S.people[0].name)} להוריד את הפח ב-12` : 'למשל: תזכירי לי להתקשר לאמא ב-18:00';
  const pushCard = S.push !== 'granted' && S.push !== 'unsupported' ? `
    <button class="card push-card" data-act="${S.push === 'denied' ? 'settings' : 'enablePush'}">${ICON.bell}<span>${S.push === 'denied'
      ? `<b>ההתראות חסומות</b><span class="muted small">בלי זה אני לא יכולה לנדנד ${g('לך', 'לך')}. ${g('לחץ', 'לחצי')} כאן ואסביר איך לפתוח.</span>`
      : `<b>לאשר התראות</b><span class="muted small">בלי זה אני לא יכולה לנדנד ${g('לך', 'לך')}.</span>`}</span></button>` : '';
  const demo = S.api?.mode === 'mock' ? `<div class="demo-pill">מצב הדגמה · טוהר מדומה</div>` : '';
  return `<main class="screen home">
    <div class="scroll">
      <header class="top">
        <div class="brand">${ICON.logo(52)}<div class="brand-text"><h1 class="title">הנודניקית</h1><p class="subtitle">כי מישהי צריכה להזכיר.</p></div></div>
        <button class="icon-btn" data-act="settings" aria-label="הגדרות">${ICON.gear}</button>
      </header>
      ${demo}
      <div class="lbl mt32">מחוברים</div>
      <div class="people" role="list" aria-label="מחוברים">
        ${circles.map(c => `<div class="person" role="listitem"><span class="ring">${esc(c.inner)}</span><span class="pname">${esc(c.label)}</span></div>`).join('')}
        <button class="person add" data-act="invite"><span class="ring">+</span><span class="pname">להוסיף</span></button>
      </div>
      ${(S.requests || []).map(r => `<div class="card req-card"><span><b>${esc(firstName(r.name))} ${r.gender === 'f' ? 'רוצה' : 'רוצה'} לנדנד ${g('לך', 'לך')}</b><span class="muted small">אם ${g('תאשר', 'תאשרי')}, תוכלו לשלוח תזכורות אחד לשני.</span></span><span class="req-actions"><button class="btn small ghost-dark" data-act="answerReq" data-id="${esc(r.from_id)}" data-v="0">לא</button><button class="btn small green" data-act="answerReq" data-id="${esc(r.from_id)}" data-v="1">לאשר</button></span></div>`).join('')}
      ${pushCard}
      ${viewInstallHint()}
      <div class="row between mt28"><span class="lbl">עוד פתוח</span><span class="muted small">${S.doneCount ? `${S.doneCount === 1 ? 'אחד בוצע' : S.doneCount + ' בוצעו'} השבוע` : ''}</span></div>
      ${S.notes.length ? `<div class="muted small mt2">${g('החלק', 'החליקי')} פתק שמאלה כדי למחוק</div>` : ''}
      <div class="list">
        ${S.notes.length ? S.notes.map(viewCard).join('') : `<div class="card empty">אין כלום פתוח. חשוד.</div>`}
      </div>
    </div>
    <form class="composer" id="composer">
      ${S.ask ? `<div class="ask" role="status">${esc(S.ask)}${S.pending ? `<button type="button" class="link" data-act="cancelAsk">ביטול</button>` : ''}</div>` : `<label class="lbl center-text" for="draft">על מה לנדנד?</label>`}
      <div class="bar">
        <input id="draft" class="bar-input" maxlength="300" autocomplete="off" enterkeyhint="send" value="${esc(S.draft)}" placeholder="${esc(S.pending ? (S.pending.stage === 'who' ? 'למשל: לי' : 'למשל: ב-12, מחר בבוקר') : placeholder)}">
        <button class="send" type="submit" aria-label="המשך">${ICON.send}</button>
      </div>
      <p class="hint">${g('כתוב כמו שאתה מדבר', 'כתבי כמו שאת מדברת')}. אני כבר אבין.</p>
    </form>
  </main>`;
}

function viewCard(n) {
  const tag = noteTag(n);
  const canDelete = n.sender === S.me.id;
  const open = S.openSwipe === n.id;
  return `<div class="swipe ${canDelete ? '' : 'nodelete'} ${open ? 'reveal' : ''}" data-swipe="${esc(n.id)}">
    ${canDelete ? `<button class="del" data-act="delete" data-id="${esc(n.id)}" aria-label="מחיקת הפתק">${ICON.trash}<span>מחיקה</span></button>` : ''}
    <button class="card note ${open ? 'shift' : ''}" data-act="open" data-id="${esc(n.id)}">
      <span class="note-text"><span class="note-title">${esc(noteTitle(n))}</span><span class="note-time">${esc(noteTime(n))}</span></span>
      <span class="tag ${tag.hot ? 'hot' : ''}">${esc(tag.t)}</span>
    </button>
  </div>`;
}

function viewConfirm() {
  const c = S.confirm;
  const rec = personById(c.recipientId) || {};
  const self = c.recipientId === S.me.id;
  const prev = previewLine({ task: c.task, recipient: { name: firstName(rec.name), gender: rec.gender }, sender: { name: firstName(S.me.name), gender: S.me.gender } }, c.intensity);
  const hh = `${c.due.getHours()}:${String(c.due.getMinutes()).padStart(2, '0')}`;
  const levels = [['gentle', 'עדינה'], ['classic', 'קלאסית'], ['dramatic', 'דרמטית']];
  return `<main class="screen confirm">
    <div class="scroll">
      <button class="back" data-act="editConfirm">${ICON.back}<span>חזרה</span></button>
      <h2 class="h2">הבנתי. ככה?</h2>
      <div class="table">
        <button class="trow" data-act="editConfirm"><span class="tk">למי</span><span class="tv">${self ? g('אתה', 'את') + ` (${esc(firstName(S.me.name))})` : esc(firstName(rec.name))}</span></button>
        <button class="trow" data-act="editConfirm"><span class="tk">מה</span><span class="tv">${esc(c.task)}</span></button>
        <button class="trow" data-act="editConfirm"><span class="tk">מתי</span><span class="tv">${esc(formatDue(c.due))}</span></button>
      </div>
      <div class="lbl mt26">כמה פולניה?</div>
      ${prev.sensitive || prev.cap === 'gentle' ? `<div class="calm-note">פה אני לא מתבדחת. רק מזכירה בעדינות.</div>` : `
      <div class="pills" role="radiogroup" aria-label="כמה פולניה">${levels.map(([v, l]) => { const off = (prev.cap === 'classic' && v === 'dramatic') || (prev.cap === 'gentle' && v !== 'gentle'); const on = prev.level === v; return `<button class="pill ${on ? 'on' : ''}" role="radio" aria-checked="${on}" data-act="intensity" data-v="${v}" ${off ? 'disabled' : ''}>${l}</button>`; }).join('')}</div>
      ${prev.cap === 'classic' ? `<p class="muted small mt8">בנושא הזה אני לא נהיית דרמטית. יש גבולות.</p>` : ''}`}
      <div class="lbl mt22">${self ? 'ככה זה יגיע ' + g('אליך', 'אלייך') : `ככה זה יגיע ${rec.gender === 'f' ? 'אליה' : 'אליו'}`}</div>
      <div class="preview"><div class="notif"><div class="notif-icon">${ICON.logo(24)}</div><div class="notif-body"><div class="notif-top"><b>הנודניקית</b><span>${hh}</span></div><div>${esc(prev.text)}</div></div></div></div>
      <p class="muted small mt8">הנוסח נכתב מחדש לכל נדנוד, לפי המשימה.</p>
    </div>
    <div class="footer"><button class="btn primary big" data-act="send" ${S.busy ? 'disabled' : ''}>${S.busy ? 'שולחת…' : g('שלח נדנוד', 'שלחי נדנוד')}</button></div>
  </main>`;
}

function viewSheet() {
  if (!S.sheetId) return '';
  const n = S.notes.find(x => x.id === S.sheetId);
  if (!n) return '';
  const self = n.sender === n.recipient;
  const mine = n.sender === S.me.id;
  const rec = personById(n.recipient) || {};
  const sender = personById(n.sender) || {};
  const tag = noteTag(n);
  const L = n.lines || {};
  let line = L.sheet || (self ? 'נו? אם לא עכשיו, אז מתי?' : 'נו? הוא עשה, או שאני ממשיכה?');
  if (self) line = 'נו? עשית, או שאני ממשיכה?';
  if (!mine) line = `${firstName(sender.name)} ${sender.gender === 'f' ? 'ביקשה' : 'ביקש'} שאזכיר ${g('לך', 'לך')}. אני רק השליחה.`;
  const ce = canEscalate(n);
  const escLabel = ce.ok ? 'הסלמה' : ce.why === 'cooldown' ? `הסלמה (עוד ${ce.minutes} דק׳)` : ce.why === 'not-yet' ? 'הסלמה (אחרי הנדנוד)' : 'סוף הסולם';
  const dots = `<span class="ladder" aria-label="דרגת הסלמה ${n.escalation || 0} מתוך 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= (n.escalation || 0) ? 'on' : ''}"></i>`).join('')}</span>`;
  let actions;
  if (!mine) actions = `<button class="btn ghost-dark" data-act="sheetAct" data-a="notnow">לא עכשיו</button><button class="btn green" data-act="sheetAct" data-a="done">עשיתי</button>`;
  else if (self) actions = `<button class="btn dark" data-act="sheetAct" data-a="tomorrow">למחר</button><button class="btn green" data-act="sheetAct" data-a="done">בוצע</button>`;
  else actions = `<button class="btn red" data-act="sheetAct" data-a="escalate" ${ce.ok ? '' : 'disabled'}>${escLabel}</button><button class="btn green" data-act="sheetAct" data-a="self">בוצע</button>`;
  const time = new Date(n.next_fire_at || n.due_at);
  const editText = (self ? `תזכירי לי ${n.task} ` : `תזכירי ל${firstName(rec.name)} ${n.task} `) + dueText(time);
  S.editPrefill = editText;
  return `<div class="dim" data-act="closeSheet"></div>
  <section tabindex="-1" class="sheet" role="dialog" aria-modal="true" aria-label="פעולות לפתק">
    <div class="handle"></div>
    <div class="bubble">${esc(line)}</div>
    <h3 class="sheet-title">${esc(n.task)}</h3>
    <div class="meta"><span>${self ? 'לעצמי' : mine ? 'ל' + esc(firstName(rec.name)) : 'מ' + esc(firstName(sender.name))} · ${esc(noteTime(n))}</span><span class="tag ${tag.hot ? 'hot' : ''}">${esc(tag.t)}</span>${mine && !self ? dots : ''}</div>
    <div class="actions">${actions}</div>
    ${mine ? `<form class="edit" id="editForm" data-id="${esc(n.id)}">
      <label class="lbl center-text" for="editDraft">רוצה לשנות משהו? ${g('כתוב לי', 'כתבי לי')}</label>
      <div class="bar"><input id="editDraft" class="bar-input" maxlength="300" value="${esc(editText)}" autocomplete="off" enterkeyhint="done"><button class="send" type="submit" aria-label="עדכון הפתק">${ICON.send}</button></div>
    </form>` : ''}
    ${mine ? `<button class="link center danger" data-act="delete" data-id="${esc(n.id)}">מחיקת הפתק</button>` : ''}
    <button class="link center" data-act="closeSheet">סגירה</button>
  </section>`;
}

function viewOverlay() {
  if (!S.overlay) return '';
  if (S.overlay === 'invite') {
    const pend = S.pendingEmails || [];
    return `<div class="dim" data-act="closeOverlay"></div><section tabindex="-1" class="sheet" role="dialog" aria-modal="true" aria-label="להוסיף">
      <div class="handle"></div>
      <h3 class="sheet-title">להוסיף מישהו</h3>
      <p class="muted">${g('כתוב', 'כתבי')} את המייל שלו. ברגע שהוא נכנס לנודניקית עם המייל הזה ומאשר, אפשר לנדנד אחד לשני.</p>
      <form id="addEmailForm" class="add-email">
        <input id="addEmail" class="field" type="email" dir="ltr" inputmode="email" autocomplete="off" maxlength="200" placeholder="name@gmail.com" aria-label="מייל">
        <button class="btn green" type="submit">להוסיף</button>
      </form>
      ${!S.myEmail && S.api.mode !== 'mock' ? `<p class="muted small">שימי לב: עוד לא שמרת את המייל שלך בהגדרות, אז אחרים לא יוכלו למצוא אותך.</p>` : ''}
      ${pend.length ? `<div class="lbl mt22">מחכים לאישור</div>${pend.map(e => `<div class="setrow"><span dir="ltr">${esc(e)}</span><button class="btn small ghost-dark" data-act="cancelPending" data-id="${esc(e)}">ביטול</button></div>`).join('')}` : ''}
      <div class="lbl mt22">עוד לא ${g('הוריד', 'הורידה')} את האפליקציה?</div>
      <div class="actions"><button class="btn ghost-dark" data-act="shareApp">לשלוח לו קישור בוואטסאפ</button></div>
      <button class="link center" data-act="closeOverlay">סגירה</button></section>`;
  }
  if (S.overlay === 'rename') {
    const p = personById(S.renameId) || {};
    return `<div class="dim" data-act="closeOverlay"></div><section tabindex="-1" class="sheet" role="dialog" aria-modal="true" aria-label="שינוי שם">
      <div class="handle"></div>
      <h3 class="sheet-title">איך לקרוא ל${esc(firstName(p.real_name || p.name))}?</h3>
      <p class="muted">רק ${g('אתה', 'את')} ${g('רואה', 'רואה')} את השם הזה. אפשר גם לכתוב אותו בתזכורת, למשל ״תזכירי ל${esc(firstName(p.name) || 'אהובי')}…״.</p>
      <form id="renameForm" class="stack">
        <input id="renameInput" class="field" maxlength="30" value="${esc(p.name || '')}">
        <div class="actions">${p.real_name && p.real_name !== p.name ? `<button type="button" class="btn ghost-dark" data-act="resetName">לשם המקורי</button>` : ''}<button class="btn green" type="submit">שמירה</button></div>
      </form>
      <button class="link center" data-act="closeOverlay">סגירה</button></section>`;
  }
  if (S.overlay === 'join') {
    const j = S.joinInfo || {};
    const f = j.from_gender === 'f';
    return `<div class="dim"></div><section tabindex="-1" class="sheet" role="dialog" aria-modal="true" aria-label="הזמנה">
      <div class="handle"></div>
      <div class="center-icon">${ICON.logo(64)}</div>
      <h3 class="sheet-title center-text">${esc(firstName(j.from_name))} ${f ? 'רוצה' : 'רוצה'} שהנודניקית תזכיר לכם דברים</h3>
      <p class="muted center-text">אם ${g('תאשר', 'תאשרי')}, ${f ? 'היא תוכל' : 'הוא יוכל'} לשלוח ${g('לך', 'לך')} תזכורות, ${g('ואתה', 'ואת')} ${f ? 'לה' : 'לו'}. אפשר לנתק בכל רגע מההגדרות.</p>
      <div class="actions"><button class="btn ghost-dark" data-act="declineJoin">לא עכשיו</button><button class="btn green" data-act="acceptJoin">לאשר</button></div>
    </section>`;
  }
  if (S.overlay === 'settings') return viewSettings();
  if (S.overlay === 'disconnect') {
    const p = personById(S.disconnectId) || {};
    return `<div class="dim" data-act="closeOverlay"></div><section tabindex="-1" class="sheet" role="dialog" aria-modal="true" aria-label="ניתוק">
      <div class="handle"></div>
      <h3 class="sheet-title">לנתק את ${esc(firstName(p.name))}?</h3>
      <p class="muted">לא תוכלו לשלוח תזכורות אחד לשני, והתזכורות הפתוחות ביניכם ייסגרו. אפשר להתחבר מחדש עם הזמנה חדשה.</p>
      <div class="actions"><button class="btn ghost-dark" data-act="closeOverlay">ביטול</button><button class="btn red" data-act="confirmDisconnect">לנתק</button></div>
    </section>`;
  }
  return '';
}

function viewSettings() {
  const st = S.push;
  const sg = S.setGender || S.me.gender;
  const pushLabel = { granted: 'פעילות', denied: 'חסומות בהגדרות הטלפון', default: 'עוד לא אושרו', unsupported: 'הדפדפן הזה לא תומך', unknown: 'בודקת…' }[st] || st;
  return `<div class="dim" data-act="closeOverlay"></div><section tabindex="-1" class="sheet tall" role="dialog" aria-modal="true" aria-label="הגדרות">
    <div class="handle"></div>
    <h3 class="sheet-title">הגדרות</h3>
    <form id="profileForm" class="stack">
      <label class="lbl" for="setName">השם שלי</label>
      <input id="setName" class="field" value="${esc(S.me.name)}" maxlength="30">
      <span class="lbl">איך לפנות אלייך?</span>
      <div class="seg" role="radiogroup" aria-label="איך לפנות אלייך">
        <button type="button" role="radio" aria-checked="${sg === 'f'}" class="seg-btn ${sg === 'f' ? 'on' : ''}" data-act="setg" data-v="f">את</button>
        <button type="button" role="radio" aria-checked="${sg === 'm'}" class="seg-btn ${sg === 'm' ? 'on' : ''}" data-act="setg" data-v="m">אתה</button>
      </div>
      <label class="lbl" for="setEmail">המייל שלי</label>
      <input id="setEmail" class="field" type="email" dir="ltr" inputmode="email" maxlength="200" value="${esc(S.myEmail || '')}" placeholder="name@gmail.com">
      <button class="btn ghost-dark" type="submit">שמירה</button>
    </form>
    <div class="lbl mt22">התראות</div>
    <div class="setrow"><span>מצב: ${esc(pushLabel)}</span>${st === 'denied' ? '' : st !== 'granted' && st !== 'unsupported' ? `<button class="btn small red" data-act="enablePush">לאשר</button>` : `<button class="btn small dark" data-act="testPush">התראת בדיקה</button>`}</div>
    ${st === 'denied' ? `<p class="muted small mt8">כדי לפתוח: הגדרות הטלפון › התראות › התראות אפליקציה › הנודניקית (או Chrome) › להפעיל. אם עדיין חסום: ב-Chrome, ⋮ › הגדרות › הגדרות אתר › התראות › לאפשר לאתר.</p>` : ''}
    <details class="tips"><summary>הפושים לא מגיעים בסמסונג?</summary>
      ${(() => {
        // Installed from Chrome = its own app ("הנודניקית") for notifications; Chrome still receives the pushes,
        // so Chrome's battery settings matter either way.
        const app = ENV.standalone ? 'הנודניקית' : 'Chrome';
        const both = ENV.standalone ? 'Chrome ואת הנודניקית' : 'Chrome';
        return `<ol>
        <li>הגדרות › אפליקציות › Chrome › סוללה › לבחור <b>ללא הגבלה</b>.${ENV.standalone ? ' ואותו דבר גם ל<b>הנודניקית</b>.' : ''}</li>
        <li>הגדרות › סוללה › מגבלות שימוש ברקע › להוסיף את ${both} ל<b>״אפליקציות שאף פעם לא במצב שינה״</b>, ולוודא ש${ENV.standalone ? 'הן לא מופיעות' : 'היא לא מופיעה'} ברשימות ״אפליקציות במצב שינה״ או ״שינה עמוקה״. (בגרסאות ישנות זה תחת ״טיפול בסוללה ובמכשיר״. הכי קל: לחפש בהגדרות ״מגבלות שימוש ברקע״.)</li>
        <li>הגדרות › התראות › התראות אפליקציה › ${app} › <b>מופעל</b>, ובפנים לוודא שההתראות מוגדרות ל״התראה״ עם צליל ולא ״שקט״.</li>
        <li>אם ״נא לא להפריע״ פועל: הגדרות › התראות › נא לא להפריע › אפליקציות › להוסיף את ${app}.</li>
        <li>״חיסכון בסוללה״ עלול לעכב התראות בכמה דקות. ${g('תבדוק', 'תבדקי')} עם ״התראת בדיקה״ כשהמסך נעול.</li>
      </ol>`;
      })()}
    </details>
    <div class="lbl mt22">מחוברים</div>
    ${S.people.length ? S.people.map(p => `<div class="setrow"><span>${esc(p.name)}${p.real_name && p.real_name !== p.name ? ` <span class="muted small">(${esc(p.real_name)})</span>` : ''}</span><span class="row-btns"><button class="btn small ghost-dark" data-act="rename" data-id="${esc(p.id)}">שינוי שם</button><button class="btn small ghost-dark" data-act="askDisconnect" data-id="${esc(p.id)}">ניתוק</button></span></div>`).join('') : '<p class="muted">עוד אין. אפשר להוסיף מהמסך הראשי.</p>'}
    ${S.api.mode === 'mock' ? `<div class="lbl mt22">מצב הדגמה</div><div class="setrow"><span>אין חיבור לשרת. הכול נשמר רק בטלפון הזה.</span><button class="btn small ghost-dark" data-act="resetMock">איפוס</button></div>` : ''}
    <p class="muted small mt22 center-text">הנודניקית · גרסה 1.0</p>
    <button class="link center" data-act="closeOverlay">סגירה</button>
  </section>`;
}

function viewBanner() {
  const b = S.banner; if (!b) return '';
  const partner = b.role === 'partner';
  const labels = { done: 'עשיתי', snooze: 'סנוז', notnow: 'לא עכשיו', escalate: 'הסלמה', leave: 'עזבי' };
  return `<div class="banner" role="status">
    <div class="banner-head"><span class="notif-icon">${ICON.logo(24)}</span><div class="banner-text"><b>${partner ? `הדגמה · מה ש${esc(b.partnerName || 'טוהר')} רואה` : 'הנודניקית'}</b><div>${esc(b.body)}</div></div><button class="icon-btn light" data-act="closeBanner" aria-label="סגירה">${ICON.close}</button></div>
    ${b.actions?.length ? `<div class="banner-actions">${b.actions.map(a => `<button class="btn small ${a === 'done' || a === 'escalate' ? 'red' : 'plum'}" data-act="bannerAct" data-a="${a}">${labels[a] || a}</button>`).join('')}</div>` : ''}
  </div>`;
}

function viewToast() {
  if (!S.toast) return '';
  return `<div class="toast ${S.sheetId || S.overlay ? 'top' : ''}"><span>${esc(S.toast.text)}</span>${S.toast.undo ? '<button class="link light" data-act="undo">ביטול</button>' : ''}</div>`;
}

/* ---------------- events ---------------- */
function bind() {
  $app.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', onClick));
  const ob = document.getElementById('obForm');
  if (ob) {
    ob.addEventListener('submit', async e => {
      e.preventDefault();
      const name = document.getElementById('obName').value.trim();
      const email = document.getElementById('obEmail').value.trim();
      if (!name) { document.getElementById('obName').focus(); return; }
      if (!EMAIL_RE.test(email)) { toast('צריך מייל תקין, כדי שיוכלו להוסיף אותך.'); document.getElementById('obEmail').focus(); return; }
      S.me = await S.api.onboard({ name, gender: S.obGender || 'f' });
      try { S.myEmail = await S.api.setEmail(email); }
      catch (err) { S.myEmail = null; toast(/taken/.test(err?.message || '') ? 'המייל הזה כבר רשום אצל מישהו אחר. אפשר לעדכן בהגדרות.' : 'לא הצלחתי לשמור את המייל. אפשר לעדכן בהגדרות.'); }
      await afterLogin();
    });
    document.getElementById('obName').addEventListener('input', e => { S.obName = e.target.value; });
    document.getElementById('obEmail').addEventListener('input', e => { S.obEmail = e.target.value; });
  }
  const addF = document.getElementById('addEmailForm');
  if (addF) addF.addEventListener('submit', async e => {
    e.preventDefault();
    const v = document.getElementById('addEmail').value.trim();
    if (!EMAIL_RE.test(v)) { toast('המייל לא נראה תקין.'); return; }
    try {
      const r = await S.api.addByEmail(v);
      await refresh();
      toast({ connected: 'מחוברים! אפשר לנדנד.', requested: 'שלחתי בקשה. כשיאשר, תתחברו.', waiting: 'שמרתי. כשייכנס לנודניקית עם המייל הזה, הוא יקבל בקשה לאשר.', self: 'זה המייל שלך 🙂' }[r] || 'נשמר.');
      if (r !== 'self') { S.overlay = r === 'connected' ? null : 'invite'; }
      render();
    } catch (err) { toast(/too many/.test(err?.message || '') ? 'יותר מדי בקשות היום. מחר.' : 'לא הצלחתי להוסיף. נסו שוב.'); }
  });
  const renF = document.getElementById('renameForm');
  if (renF) renF.addEventListener('submit', async e => {
    e.preventDefault();
    try { await S.api.setNickname(S.renameId, document.getElementById('renameInput').value.trim()); await refresh(); S.overlay = 'settings'; toast('השם עודכן.'); render(); }
    catch { toast('לא הצלחתי לשנות. נסו שוב.'); }
  });
  const comp = document.getElementById('composer');
  if (comp) {
    const inp = document.getElementById('draft');
    inp.addEventListener('input', e => { S.draft = e.target.value; });
    comp.addEventListener('submit', e => { e.preventDefault(); submitComposer(inp.value); });
  }
  const ed = document.getElementById('editForm');
  if (ed) ed.addEventListener('submit', e => { e.preventDefault(); const n = S.notes.find(x => x.id === ed.dataset.id); if (n) saveEdit(n, document.getElementById('editDraft').value); });
  const pf = document.getElementById('profileForm');
  if (pf) pf.addEventListener('submit', async e => {
    e.preventDefault();
    const name = document.getElementById('setName').value.trim();
    if (!name) return;
    S.me = await S.api.updateProfile({ name, gender: S.setGender || S.me.gender });
    const em = document.getElementById('setEmail').value.trim();
    if (em && em.toLowerCase() !== (S.myEmail || '')) {
      if (!EMAIL_RE.test(em)) { toast('המייל לא נראה תקין.'); return; }
      try { S.myEmail = await S.api.setEmail(em); }
      catch (err) { toast(/taken/.test(err?.message || '') ? 'המייל הזה כבר רשום אצל מישהו אחר.' : 'לא הצלחתי לשמור את המייל.'); return; }
    }
    toast('נשמר.');
  });
  $app.querySelectorAll('[data-swipe]').forEach(bindSwipe);
}

function bindSwipe(el) {
  if (el.classList.contains('nodelete')) return;
  const card = el.querySelector('.note');
  let x0 = null, y0 = null, dx = 0, moved = false, base = 0;
  card.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; base = S.openSwipe === el.dataset.swipe ? -88 : 0; card.style.transition = 'none'; });
  card.addEventListener('pointermove', e => {
    if (x0 == null) return;
    const ddx = e.clientX - x0, ddy = e.clientY - y0;
    if (!moved && Math.abs(ddy) > Math.abs(ddx) && Math.abs(ddy) > 8) { x0 = null; card.style.transition = ''; return; }
    if (Math.abs(ddx) > 6) moved = true;
    if (!moved) return;
    el.classList.add('reveal');
    let x = base + ddx;
    if (x > 0) x = 0;
    if (x < -88) x = -88 + (x + 88) * 0.25;
    dx = x; card.style.transform = `translateX(${x}px)`;
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null; card.style.transition = ''; card.style.transform = '';
    if (moved) { S.openSwipe = dx < -44 ? el.dataset.swipe : null; card.dataset.swiped = '1'; render(); }
  };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end); card.addEventListener('pointerleave', end);
}

async function onClick(e) {
  const el = e.currentTarget; const a = el.dataset.act; const id = el.dataset.id;
  if (el.dataset.swiped) { delete el.dataset.swiped; return; }
  switch (a) {
    case 'reload': location.reload(); break;
    case 'obg': S.obGender = el.dataset.v; render(); break;
    case 'setg': S.setGender = el.dataset.v; render(); break;
    case 'cancelAsk': S.pending = null; S.ask = null; render(); break;
    case 'open':
      if (S.openSwipe) { S.openSwipe = null; render(); break; }
      S.sheetId = id; render(); break;
    case 'closeSheet': S.sheetId = null; render(); break;
    case 'delete': { const n = S.notes.find(x => x.id === id); if (n) deleteNote(n); break; }
    case 'sheetAct': { const n = S.notes.find(x => x.id === S.sheetId); if (n) doAct(n, el.dataset.a); break; }
    case 'backHome': S.screen = 'home'; S.confirm = null; render(); break;
    case 'editConfirm': {
      const c = S.confirm; const rec = personById(c.recipientId);
      const hh = `${c.due.getHours()}:${String(c.due.getMinutes()).padStart(2, '0')}`;
      S.draft = c.recipientId === S.me.id ? `תזכירי לי ${c.task} ב-${hh}` : `תזכירי ל${firstName(rec?.name)} ${c.task} ב-${hh}`;
      S.screen = 'home'; S.confirm = null; render(); focusComposer(); break;
    }
    case 'intensity': S.confirm.intensity = el.dataset.v; render(); break;
    case 'send': sendConfirm(); break;
    case 'settings': S.overlay = 'settings'; S.setGender = null; render(); break;
    case 'closeOverlay': S.overlay = null; render(); break;
    case 'invite': S.overlay = 'invite'; render(); setTimeout(() => document.getElementById('addEmail')?.focus(), 50); break;
    case 'shareApp': {
      const url = `${location.origin}${location.pathname}`;
      const text = `${firstName(S.me.name)} ${g('רוצה', 'רוצה')} שהנודניקית תזכיר לנו דברים. ${g('תוריד', 'תורידי')} כאן ותיכנס עם המייל שלך: ${url}`;
      if (navigator.share) { try { await navigator.share({ text }); break; } catch {} }
      location.href = 'https://wa.me/?text=' + encodeURIComponent(text);
      break;
    }
    case 'cancelPending': try { await S.api.cancelRequest(id); await refresh(); render(); } catch { toast('לא הצלחתי לבטל. נסו שוב.'); } break;
    case 'answerReq':
      try { await S.api.answerRequest(id, el.dataset.v === '1'); await refresh(); toast(el.dataset.v === '1' ? 'מחוברים. מעכשיו אני מתווכת ביניכם.' : 'בסדר, לא חיברתי.'); render(); }
      catch { toast('לא הצלחתי. נסו שוב.'); }
      break;
    case 'rename': S.renameId = id; S.overlay = 'rename'; render(); setTimeout(() => document.getElementById('renameInput')?.select(), 50); break;
    case 'resetName': try { await S.api.setNickname(S.renameId, null); await refresh(); S.overlay = 'settings'; render(); } catch { toast('לא הצלחתי. נסו שוב.'); } break;
    case 'acceptJoin':
      try { await S.api.acceptInvite(S.joinCode); S.joinCode = null; S.overlay = null; await refresh(); toast('מחוברים. מעכשיו אני מתווכת ביניכם.'); }
      catch (err) { toast(/expired|used|invalid/.test(err?.message || '') ? 'הקישור כבר לא בתוקף.' : 'לא הצלחתי לאשר. נסו שוב.'); S.overlay = null; S.joinCode = null; }
      render(); break;
    case 'declineJoin': S.joinCode = null; S.overlay = null; render(); break;
    case 'askDisconnect': S.disconnectId = id; S.overlay = 'disconnect'; render(); break;
    case 'confirmDisconnect': await S.api.disconnect(S.disconnectId); S.overlay = null; await refresh(); toast('נותק.'); render(); break;
    case 'enablePush': S.push = await requestPush(S.api, CONFIG); render(); if (S.push === 'granted') toast('מעולה. עכשיו אני יכולה לנדנד.'); else if (S.push === 'denied') toast('ההתראות חסומות. אפשר לפתוח אותן בהגדרות.'); break;
    case 'testPush': sendTestPush(); break;
    case 'install': {
      const ev = installEvt; installEvt = null;
      if (ev) { ev.prompt(); const r = await ev.userChoice.catch(() => null); if (r?.outcome === 'accepted') ENV.installed = true; }
      render(); break;
    }
    case 'installLater': localStorage.setItem(INSTALL_SNOOZE, String(Date.now() + 7 * 86400000)); render(); break;
    case 'resetMock': await S.api.reset(); location.reload(); break;
    case 'closeBanner': S.banner = null; render(); break;
    case 'bannerAct': {
      const b = S.banner; S.banner = null;
      if (b.role === 'partner') await S.api.simulatePartner(b.note.id, el.dataset.a);
      else await doAct(S.notes.find(x => x.id === b.note.id) || b.note, el.dataset.a);
      render(); break;
    }
    case 'undo': { const u = S.toast?.undo; S.toast = null; render(); if (u) await u(); toast('בוטל.'); break; }
  }
}

async function sendTestPush() {
  const due = new Date(Date.now() + 15000);
  const lines = { category: 'general', first: 'זו בדיקה. אם רואים את זה, אני עובדת. תמיד עובדת.', snooze: ['עדיין בדיקה.', 'עדיין בדיקה.', 'עדיין בדיקה.', 'עדיין בדיקה.'], done: 'יופי. הבדיקה עברה.', notnow: 'בסדר. גם בבדיקה אומרים לי לא.', escalation: ['בדיקה', 'בדיקה', 'בדיקה', 'בדיקה', 'בדיקה'], sheet: 'זו רק בדיקה.' };
  await S.api.createNote({ recipientId: S.me.id, task: 'בדיקת התראה', due, intensity: 'gentle', lines });
  await refresh(); S.overlay = null; render();
  toast(S.api.mode === 'mock' ? 'ההתראה תקפוץ בעוד כ-15 שניות.' : 'ההתראה תקפוץ בתוך דקה בערך.');
}

function focusComposer() { setTimeout(() => document.getElementById('draft')?.focus(), 30); }

// periodic refresh so "time" labels and statuses stay fresh
setInterval(async () => { if (S.screen === 'home' && S.api && !document.hidden) { await refresh(); if (!S.sheetId && !S.overlay && document.activeElement?.id !== 'draft') render(); } }, 30000);
document.addEventListener('visibilitychange', async () => { if (!document.hidden && S.api && S.me) { await refresh(); render(); } });
navigator.serviceWorker?.addEventListener('message', async e => { if (e.data?.type === 'acted' && S.api && S.me) { await refresh(); render(); } });

boot();
