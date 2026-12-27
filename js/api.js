// Backend adapters with one interface. SupabaseAPI = real; MockAPI = local demo (simulated partner "טוהר").
import { applyAction, OPEN } from './logic.js';

const rid = (n = 24) => {
  const a = new Uint8Array(n); crypto.getRandomValues(a);
  return Array.from(a, b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : rid(32));
const WEEK = 7 * 86400000;

/* ------------------------------------------------------------------ */
export class MockAPI {
  constructor() {
    this.mode = 'mock';
    this.key = 'nud_mock_db_v1';
    this.listeners = new Set();
    this.db = this._load();
  }
  _load() {
    try { const d = JSON.parse(localStorage.getItem(this.key)); if (d) return d; } catch {}
    return { me: null, uid: 'me-' + rid(6), people: [], notes: [], invites: {} };
  }
  _save() { try { localStorage.setItem(this.key, JSON.stringify(this.db)); } catch {} }
  _emit(ev) { this.listeners.forEach(cb => { try { cb(ev); } catch (e) { console.error(e); } }); }
  async init() {
    this.uid = this.db.uid;
    clearInterval(this._timer);
    this._timer = setInterval(() => this._tick(), 3000);
    return this;
  }
  async me() { return this.db.me; }
  async onboard({ name, gender }) {
    this.db.me = { id: this.uid, name, gender };
    if (!this.db.people.length) this.db.people = [{ id: 'toher', name: 'טוהר', gender: 'm', demo: true }];
    this._save();
    return this.db.me;
  }
  async updateProfile(p) { this.db.me = { ...this.db.me, ...p }; this._save(); return this.db.me; }
  async people() { return this.db.people; }
  async myEmail() { return this.db.email || null; }
  async setEmail(e) { this.db.email = e.trim().toLowerCase(); this._save(); return this.db.email; }
  async addByEmail(e) {
    e = e.trim().toLowerCase(); this.db.pending = this.db.pending || [];
    if (e === this.db.email) return 'self';
    if (!this.db.pending.includes(e)) this.db.pending.push(e);
    this._save(); return 'waiting';
  }
  async myRequests() { return this.db.requests || []; }
  async myPending() { return (this.db.pending || []).map(email => ({ email })); }
  async answerRequest(id, ok) {
    const r = (this.db.requests || []).find(x => x.from_id === id);
    this.db.requests = (this.db.requests || []).filter(x => x.from_id !== id);
    if (ok && r) this.db.people.push({ id: r.from_id, name: r.name, gender: r.gender });
    this._save(); return ok;
  }
  async cancelRequest(e) { this.db.pending = (this.db.pending || []).filter(x => x !== e); this._save(); }
  async setNickname(id, nick) {
    const p = this.db.people.find(x => x.id === id); if (!p) return;
    p.real_name = p.real_name || p.name; p.name = nick?.trim() || p.real_name; this._save();
  }
  async createInvite() {
    const code = rid(6).toUpperCase();
    this.db.invites[code] = { from: this.uid, created: Date.now() };
    this._save();
    return code;
  }
  async getInvite(code) { return code ? { from_name: 'טוהר', from_gender: 'm' } : null; }
  async acceptInvite() {
    if (!this.db.people.find(p => p.id === 'toher')) this.db.people.push({ id: 'toher', name: 'טוהר', gender: 'm', demo: true });
    this._save(); return true;
  }
  async disconnect(id) { this.db.people = this.db.people.filter(p => p.id !== id); this._save(); this._emit({ kind: 'changed' }); }
  async listNotes() {
    return this.db.notes.filter(n => OPEN.includes(n.status)).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  }
  async doneThisWeek() {
    const since = Date.now() - WEEK;
    return this.db.notes.filter(n => n.status === 'done' && new Date(n.done_at || n.updated_at) > since).length;
  }
  async createNote({ recipientId, task, due, intensity, lines }) {
    const n = {
      id: uuid(), sender: this.uid, recipient: recipientId, task, category: lines.category, intensity,
      due_at: due.toISOString(), next_fire_at: due.toISOString(), status: 'scheduled', snoozes: 0, escalation: 0,
      lines, next_body: lines.first, recipient_token: rid(), sender_token: rid(),
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    this.db.notes.push(n); this._save(); this._emit({ kind: 'changed' });
    return n;
  }
  async updateNote(id, patch) {
    const n = this.db.notes.find(x => x.id === id); if (!n) return null;
    Object.assign(n, patch, { updated_at: new Date().toISOString() });
    this._save(); this._emit({ kind: 'changed' }); return n;
  }
  async deleteNote(id) { return this.updateNote(id, { status: 'deleted', next_fire_at: null }); }
  async restoreNote(snapshot) {
    const i = this.db.notes.findIndex(x => x.id === snapshot.id);
    if (i >= 0) this.db.notes[i] = snapshot; else this.db.notes.push(snapshot);
    this._save(); this._emit({ kind: 'changed' });
  }
  async act(note, action) {
    const i = this.db.notes.findIndex(x => x.id === note.id);
    if (i < 0) return { ok: false, error: 'missing' };
    const r = applyAction(this.db.notes[i], action);
    if (r.error) return { ok: false, error: r.error };
    this.db.notes[i] = r.note; this._save();
    this._deliver(r.note, r.pushes);
    this._emit({ kind: 'changed' });
    return { ok: true, note: r.note };
  }
  _deliver(note, pushes) {
    for (const p of pushes) {
      const toId = p.to === 'recipient' ? note.recipient : note.sender;
      this._emit({ kind: 'push', toMe: toId === this.uid, toId, role: p.to, body: p.body, actions: p.actions || [], silent: !!p.silent, note });
    }
  }
  _tick() {
    const now = new Date();
    let changed = false;
    for (let i = 0; i < this.db.notes.length; i++) {
      const n = this.db.notes[i];
      if (['scheduled', 'snoozed'].includes(n.status) && n.next_fire_at && new Date(n.next_fire_at) <= now) {
        const r = applyAction(n, 'fire', now);
        if (!r.error) { this.db.notes[i] = r.note; this._deliver(r.note, r.pushes); changed = true; }
      }
    }
    if (changed) { this._save(); this._emit({ kind: 'changed' }); }
  }
  // Demo helper: make the simulated partner press a button.
  async simulatePartner(noteId, action) {
    const n = this.db.notes.find(x => x.id === noteId);
    if (n) return this.act(n, action);
  }
  async fireNow(noteId) {
    const n = this.db.notes.find(x => x.id === noteId);
    if (n) { n.next_fire_at = new Date(Date.now() - 1000).toISOString(); this._save(); this._tick(); }
  }
  subscribe(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  async savePush() { return true; }
  pushReady() { return false; }
  async reset() { localStorage.removeItem(this.key); this.db = this._load(); this.uid = this.db.uid; }
}

/* ------------------------------------------------------------------ */
export class SupabaseAPI {
  constructor(cfg) { this.cfg = cfg; this.mode = 'live'; this.listeners = new Set(); }
  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    this.sb = createClient(this.cfg.url, this.cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'nud_auth' } });
    let { data: { session } } = await this.sb.auth.getSession();
    if (!session) {
      const r = await this.sb.auth.signInAnonymously();
      if (r.error) throw r.error;
      session = r.data.session;
    }
    this.uid = session.user.id;
    this._realtime();
    return this;
  }
  _emit(ev) { this.listeners.forEach(cb => { try { cb(ev); } catch (e) { console.error(e); } }); }
  _realtime() {
    if (this.chan) return;
    this.chan = this.sb.channel('notes-' + this.uid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, payload => {
        this._emit({ kind: 'changed', payload });
      })
      .subscribe();
  }
  async _q(p) { const { data, error } = await p; if (error) throw error; return data; }
  async me() { return this._q(this.sb.from('profiles').select('id,name,gender').eq('id', this.uid).maybeSingle()); }
  async onboard({ name, gender }) {
    return this._q(this.sb.from('profiles').upsert({ id: this.uid, name, gender }).select().single());
  }
  async updateProfile(p) { return this._q(this.sb.from('profiles').update(p).eq('id', this.uid).select().single()); }
  async people() {
    try { return (await this._q(this.sb.rpc('my_people_v2'))) || []; }
    catch { return (await this._q(this.sb.rpc('my_people'))) || []; }
  }
  async myEmail() { return this._q(this.sb.rpc('my_email')); }
  async setEmail(e) { return this._q(this.sb.rpc('set_my_email', { p_email: e })); }
  async addByEmail(e) { return this._q(this.sb.rpc('add_by_email', { p_email: e })); }
  async myRequests() { try { return (await this._q(this.sb.rpc('my_requests'))) || []; } catch { return []; } }
  async myPending() { try { return (await this._q(this.sb.rpc('my_pending'))) || []; } catch { return []; } }
  async answerRequest(id, ok) { const r = await this._q(this.sb.rpc('answer_request', { p_from: id, p_accept: ok })); this._emit({ kind: 'changed' }); return r; }
  async cancelRequest(e) { return this._q(this.sb.rpc('cancel_request', { p_email: e })); }
  async setNickname(id, nick) { return this._q(this.sb.rpc('set_nickname', { p_other: id, p_nick: nick || null })); }
  async createInvite() { return this._q(this.sb.rpc('create_invite')); }
  async getInvite(code) { const r = await this._q(this.sb.rpc('get_invite', { p_code: code })); return Array.isArray(r) ? r[0] : r; }
  async acceptInvite(code) { return this._q(this.sb.rpc('accept_invite', { p_code: code })); }
  async disconnect(id) { await this._q(this.sb.rpc('disconnect', { p_other: id })); this._emit({ kind: 'changed' }); }
  async listNotes() {
    return this._q(this.sb.from('notes').select('*').in('status', OPEN)
      .or(`sender.eq.${this.uid},recipient.eq.${this.uid}`).order('due_at', { ascending: true }));
  }
  async doneThisWeek() {
    const since = new Date(Date.now() - WEEK).toISOString();
    const { count, error } = await this.sb.from('notes').select('id', { count: 'exact', head: true })
      .eq('status', 'done').gte('done_at', since).or(`sender.eq.${this.uid},recipient.eq.${this.uid}`);
    if (error) throw error; return count || 0;
  }
  async createNote({ recipientId, task, due, intensity, lines }) {
    const row = {
      sender: this.uid, recipient: recipientId, task, category: lines.category, intensity,
      due_at: due.toISOString(), next_fire_at: due.toISOString(), status: 'scheduled',
      lines, next_body: lines.first,
    };
    return this._q(this.sb.from('notes').insert(row).select().single());
  }
  async updateNote(id, patch) { return this._q(this.sb.from('notes').update(patch).eq('id', id).select().single()); }
  async deleteNote(id) { return this.updateNote(id, { status: 'deleted', next_fire_at: null }); }
  async restoreNote(s) {
    const { id, status, next_fire_at, task, due_at, lines, next_body } = s;
    return this.updateNote(id, { status, next_fire_at, task, due_at, lines, next_body });
  }
  async act(note, action) {
    const { data: { session } } = await this.sb.auth.getSession();
    let j;
    try {
      const res = await fetch(this.cfg.url + '/functions/v1/act', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: this.cfg.anonKey, Authorization: 'Bearer ' + (session?.access_token || '') },
        body: JSON.stringify({ noteId: note.id, action }),
      });
      j = await res.json().catch(() => ({ ok: false, error: 'network' }));
    } catch { j = { ok: false, error: 'network' }; }
    this._emit({ kind: 'changed' });
    return j;
  }
  subscribe(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  async savePush(sub) {
    const j = sub.toJSON();
    return this._q(this.sb.from('push_subscriptions').upsert({
      user_id: this.uid, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    }, { onConflict: 'endpoint' }));
  }
  pushReady() { return true; }
}

export async function makeAPI(cfg) {
  const forceMock = new URLSearchParams(location.search).has('mock');
  const api = (!forceMock && cfg && cfg.url && cfg.anonKey) ? new SupabaseAPI(cfg) : new MockAPI();
  await api.init();
  return api;
}
