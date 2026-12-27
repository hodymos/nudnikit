// Shared note state machine. Used by the app's mock backend AND by the Supabase edge functions
// (copied to supabase/functions/_shared/logic.js at deploy). Pure: no I/O.
export const SNOOZE_MIN = 10;
export const ESC_COOLDOWN_MIN = 10;
export const MAX_ESC = 5;
export const OPEN = ['scheduled', 'fired', 'snoozed', 'notnow'];
export const RECIPIENT_ACTIONS = ['done', 'snooze', 'notnow'];
export const SENDER_ACTIONS = ['escalate', 'leave', 'self'];

const SNOOZE_ACK_FALLBACK = 'בסדר. עוד 10 דקות. אני סופרת.';

export function isOpen(n) { return OPEN.includes(n.status); }

function iso(d) { return d ? new Date(d).toISOString() : null; }

// note: { sender, recipient, status, snoozes, escalation, last_escalated_at, sender_seen_stuck, lines, next_body }
// returns { note, pushes:[{to:'recipient'|'sender', body, actions?:[], silent?:bool}], error? }
export function applyAction(note, action, now = new Date()) {
  const n = { ...note };
  const L = n.lines || {};
  const self = n.sender === n.recipient;
  const pushes = [];
  const at = i => Math.max(0, Math.min(i, 3));
  const recipientActions = ['done', 'snooze', 'notnow'];

  if (action === 'fire') {
    if (!['scheduled', 'snoozed'].includes(n.status)) return { note: n, pushes, error: 'not-due' };
    n.status = 'fired';
    pushes.push({ to: 'recipient', body: n.next_body || L.first, actions: recipientActions });
    n.next_fire_at = null;
    n.updated_at = iso(now);
    // QA: never emit a push with an empty/undefined body (lines missing on old/edited rows)
    return { note: n, pushes: pushes.filter(p => p.body) };
  }

  if (!isOpen(n)) return { note: n, pushes, error: 'closed' };

  switch (action) {
    case 'done':
      n.status = 'done';
      n.next_fire_at = null;
      n.done_at = iso(now);
      pushes.push({ to: 'recipient', body: L.done, silent: true });
      if (!self) pushes.push({ to: 'sender', body: L.senderDone });
      break;
    case 'snooze':
      n.snoozes = (n.snoozes || 0) + 1;
      n.status = 'snoozed';
      n.next_fire_at = iso(new Date(now.getTime() + SNOOZE_MIN * 60000));
      n.next_body = (L.snooze || [])[at(n.snoozes - 1)] || L.first;
      pushes.push({ to: 'recipient', body: L.snoozeAck || SNOOZE_ACK_FALLBACK, silent: true });
      if (!self) {
        if (n.snoozes >= 3 && !n.sender_seen_stuck) {
          n.sender_seen_stuck = true;
          pushes.push({ to: 'sender', body: L.senderStuck, actions: ['escalate', 'leave'] });
        } else {
          pushes.push({ to: 'sender', body: (L.senderSnooze || [])[at(n.snoozes - 1)] });
        }
      }
      break;
    case 'notnow':
      n.status = 'notnow';
      n.next_fire_at = null;
      pushes.push({ to: 'recipient', body: L.notnow, silent: true });
      if (!self) {
        n.sender_seen_stuck = true;
        pushes.push({ to: 'sender', body: L.senderNotnow, actions: ['escalate', 'leave'] });
      }
      break;
    case 'escalate': {
      if (n.status === 'scheduled') return { note: n, pushes, error: 'not-yet' };
      const lvl = n.escalation || 0;
      if (lvl >= MAX_ESC) return { note: n, pushes, error: 'max' };
      if (n.last_escalated_at && now - new Date(n.last_escalated_at) < ESC_COOLDOWN_MIN * 60000) return { note: n, pushes, error: 'cooldown' };
      n.escalation = lvl + 1;
      n.last_escalated_at = iso(now);
      n.status = 'fired';
      n.next_fire_at = null;
      const body = (L.escalation || [])[Math.min(n.escalation, 5) - 1] || L.first;
      pushes.push({ to: 'recipient', body, actions: n.escalation >= MAX_ESC ? ['done'] : recipientActions });
      break;
    }
    case 'leave':
      n.status = 'left';
      n.next_fire_at = null;
      break;
    case 'self':
      n.status = 'done';
      n.done_by_sender = true;
      n.next_fire_at = null;
      n.done_at = iso(now);
      break;
    case 'tomorrow': {
      const base = n.due_at ? new Date(n.due_at) : now;
      const d = new Date(Math.max(base.getTime(), now.getTime()));
      d.setDate(d.getDate() + 1);
      n.due_at = iso(d);
      n.next_fire_at = iso(d);
      n.status = 'scheduled';
      n.next_body = L.first;
      break;
    }
    default:
      return { note: n, pushes, error: 'bad-action' };
  }
  n.updated_at = iso(now);
  return { note: n, pushes: pushes.filter(p => p.body) };
}

export function canEscalate(n, now = new Date()) {
  if (!isOpen(n)) return { ok: false, why: 'closed' };
  if (n.status === 'scheduled') return { ok: false, why: 'not-yet' };
  if ((n.escalation || 0) >= MAX_ESC) return { ok: false, why: 'max' };
  if (n.last_escalated_at) {
    const left = ESC_COOLDOWN_MIN * 60000 - (now - new Date(n.last_escalated_at));
    if (left > 0) return { ok: false, why: 'cooldown', minutes: Math.ceil(left / 60000) };
  }
  return { ok: true };
}
