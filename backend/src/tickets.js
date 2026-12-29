import { saveAttachments, checkAttachments } from './attachments.js';
import { q, one } from './db.js';
import * as wf from './flowable.js';
import { sendMail } from './mail.js';
import { looksAutomatic } from './filters.js';

// "URC 23", "urc code 23", "URC code: 23", "URC-23" ... (same line only, so it can never run into the next word)
const URC_RE = /\bURC(?:[ \t]*(?:code|no\.?|number))?[ \t]*(?:is|[:#\-])?[ \t]*(\d{1,4})\b/gi;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
// true if this user created the ticket or has reassigned it before
export const handedOn = async (ticketId, userId) => !!(await one(
  "SELECT 1 FROM tickets t WHERE t.id=$1 AND (t.created_by=$2 OR EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id=t.id AND e.type='ASSIGN' AND e.actor_id=$2))",
  [ticketId, userId]));
// first URC code in the text that really exists in the catalog
async function findValidCode(text) {
  const cands = [...String(text).matchAll(URC_RE)].map(m => String(+m[1]));
  if (!cands.length) return null;
  const known = new Set((await q('SELECT code FROM urc_catalog WHERE code=ANY($1::text[])', [cands])).map(r => r.code));
  return cands.find(c => known.has(c)) || null;
}

// who gets a ticket for a valid code: its TSE, else the RM of the code's region, else Manager HO
export async function ownerForCode(code) {
  const h = await one('SELECT user_id FROM urc_codes WHERE code=$1', [code]);
  if (h) return { id: h.user_id, via: 'TSE' };
  const rm = await one("SELECT u.id FROM urc_catalog c JOIN users u ON u.zone_id=c.zone_id AND u.role='RM' AND u.active WHERE c.code=$1 ORDER BY u.id LIMIT 1", [code]);
  if (rm) return { id: rm.id, via: 'Regional Manager' };
  const mh = await one("SELECT id FROM users WHERE role='MANAGER_HO' AND active ORDER BY id LIMIT 1");
  return mh ? { id: mh.id, via: 'Manager HO' } : null;
}

export async function event(ticketId, actorId, type, note) {
  await q('INSERT INTO ticket_events(ticket_id,actor_id,type,note) VALUES($1,$2,$3,$4)', [ticketId, actorId, type, note]);
  await q('UPDATE tickets SET last_activity_at=now(), escalation_level=0 WHERE id=$1', [ticketId]);
  if (type === 'NOTE') await notifyMentions(ticketId, actorId, note);
}

// "@Name" in an internal note puts a bell alert on that person
export async function notifyMentions(ticketId, actorId, note) {
  let text = String(note || '').toLowerCase();
  if (!text.includes('@')) return;
  const users = await q('SELECT id,name FROM users WHERE active');
  const actor = users.find(u => String(u.id) === String(actorId));
  for (const u of [...users].sort((a, b) => b.name.length - a.name.length)) {   // longest name first
    const name = u.name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`@${name}(?![\\p{L}\\p{N}_])`, 'gu');
    if (!name || !re.test(text)) continue;
    text = text.replace(re, ' ');
    if (u !== actor) await alertUser(ticketId, u.id, `${actor?.name || 'Someone'} mentioned you on ticket #${ticketId}.`, false);
  }
}

export async function alertUser(ticketId, userId, message, mail = true) {
  const u = await one('SELECT email FROM users WHERE id=$1', [userId]);
  await q('INSERT INTO alerts(ticket_id,user_id,message) VALUES($1,$2,$3)', [ticketId, userId, message]);
  if (u && mail) await sendMail(u.email, `[Ticket #${ticketId}] Alert`, message);
}

// Customers are NOT emailed about progress (received, replies, status changes, resolved).
// The only mail that ever reaches them is askForUrcCode() below. Set CUSTOMER_MAIL_MODE=all to email every update (BRD BR-8).
const notifyCustomer = async (t, text) => {
  if (t.customer_email && process.env.CUSTOMER_MAIL_MODE === 'all') await sendMail(t.customer_email, `[Ticket #${t.id}] ${t.subject || ''}`, text);
};

// automatic reply when the email has no valid URC code (BR-3); never sent to no-reply / bounce addresses
const askForUrcCode = async t => {
  if (!t.customer_email || /no-?reply|mailer-daemon|postmaster/i.test(t.customer_email)) return;
  await sendMail(t.customer_email, `[Ticket #${t.id}] Please send your URC code`,
    `Hello,\n\nWe received your request (ticket #${t.id}), but your email does not contain a valid URC code.\n` +
    `Please reply with your valid URC code so we can pass it to the right support engineer.\n\nThank you,\nSupport desk`);
};

// BR-1, BR-2, BR-3
export async function createTicketFromEmail({ messageId, from, subject, body, attachments }) {
  if (looksAutomatic({ from: from || '', subject: subject || '' })) { console.log('Ignored automatic mail:', subject); return null; }
  if (messageId && await one('SELECT 1 FROM tickets WHERE message_id=$1', [messageId])) return;
  const code = await findValidCode(`${subject}\n${body}`);
  const target = code ? await ownerForCode(code) : null;
  const mgr = await one("SELECT id FROM users WHERE role='MANAGER_HO' AND active ORDER BY id LIMIT 1");
  const owner = target?.id ?? mgr?.id ?? (await one("SELECT id FROM users WHERE role='SUPERADMIN' ORDER BY id LIMIT 1")).id;

  const t = await one(
    `INSERT INTO tickets(message_id,customer_email,subject,body,urc_code,owner_id,status)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [messageId, from, subject, body, target ? code : null, owner, target ? 'OPEN' : 'TRIAGE']);

  await saveAttachments(t.id, attachments);
  const pi = await wf.startProcess(t.id, !!target, owner);
  await q('UPDATE tickets SET process_instance_id=$1 WHERE id=$2', [pi.id, t.id]);
  await event(t.id, null, 'CREATED', !target ? 'No valid URC code; held by Manager HO'
    : target.via === 'TSE' ? `Auto-assigned via URC ${code}` : `Auto-assigned via URC ${code}: no TSE holds it, so it went to the ${target.via}`);

  if (target) await alertUser(t.id, owner, `Ticket #${t.id} was assigned to you.`, false);
  else {
    await askForUrcCode(t);
    await alertUser(t.id, owner, `Ticket #${t.id} has no valid URC code and is waiting with you.`, false);   // bell only, no mail
  }
  return t;
}

// manual ticket: customer name and phone required; email and call date/time optional
export async function createManualTicket(actor, { customerName, customerPhone, customerEmail, callReceivedAt, subject, body, assigneeId, urcCode, attachments }) {
  const name = String(customerName || '').trim();
  const phone = String(customerPhone || '').trim();
  const email = String(customerEmail || '').trim().toLowerCase() || null;
  if (!name) throw bad('Customer name is required');
  if (!/^\+?[\d\s()-]+$/.test(phone) || phone.replace(/\D/g, '').length < 7) throw bad('Enter a valid customer phone number');
  if (email && !EMAIL_RE.test(email)) throw bad('Customer email is not a valid address');
  const calledAt = callReceivedAt ? new Date(callReceivedAt) : null;
  if (calledAt && Number.isNaN(calledAt.getTime())) throw bad('Call date and time is not valid');
  if (!String(subject || '').trim()) throw bad('Subject is required');
  checkAttachments(attachments);
  const a = await one("SELECT id,name FROM users WHERE id=$1 AND active AND role IN ('TSE','RM','MANAGER_HO')", [assigneeId]);
  if (!a) throw bad('Choose a TSE, RM or Manager HO to assign this ticket to');
  const code = String(urcCode || '').trim() || null;
  if (code && !(await one('SELECT 1 FROM urc_catalog WHERE code=$1', [code]))) throw bad(`Unknown URC code: ${code}`);

  const t = await one(
    `INSERT INTO tickets(customer_name,customer_phone,customer_email,call_received_at,subject,body,urc_code,owner_id,status,source,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,'OPEN','MANUAL',$9) RETURNING *`,
    [name, phone, email, calledAt, String(subject).trim(), body || '', code, a.id, actor.id]);
  try {
    const pi = await wf.startProcess(t.id, true, a.id);          // straight to the work step, owner = assignee
    await q('UPDATE tickets SET process_instance_id=$1 WHERE id=$2', [pi.id, t.id]);
  } catch (e) { await q('DELETE FROM tickets WHERE id=$1', [t.id]); throw e; }
  await saveAttachments(t.id, attachments);
  await event(t.id, actor.id, 'CREATED', `Created manually by ${actor.name}, assigned to ${a.name}`);
  if (a.id !== actor.id) await alertUser(t.id, a.id, `Ticket #${t.id} was assigned to you by ${actor.name}.`, false);
  return t;
}

async function resolveTarget({ assignToUserId, assignToCode }) {
  if (assignToCode) {
    const r = await one('SELECT user_id FROM urc_codes WHERE code=$1', [assignToCode]);
    if (!r) throw new Error('URC code not found');
    return r.user_id;
  }
  const u = await one('SELECT id FROM users WHERE id=$1 AND active', [assignToUserId]);
  if (!u) throw new Error('User not found');
  return u.id;
}

// BR-4, BR-7, BR-8 : every action drives the Flowable task
// A resolved ticket can be reopened. Its old workflow already ended, so a fresh one is started for the same owner.
async function reopen(t, actor, action, note) {
  if (!['reopen', 'progress'].includes(action)) throw bad('This ticket is resolved. Set its status to Open or In progress to reopen it');
  const status = action === 'progress' ? 'IN_PROGRESS' : 'OPEN';
  const pi = await wf.startProcess(t.id, true, t.owner_id);
  await q('UPDATE tickets SET status=$1, process_instance_id=$2, resolved_at=NULL WHERE id=$3', [status, pi.id, t.id]);
  await event(t.id, actor.id, 'REOPENED', [status === 'OPEN' ? 'Reopened' : 'Reopened as In progress', note].filter(Boolean).join(' - '));
  if (t.owner_id !== actor.id) await alertUser(t.id, t.owner_id, `Ticket #${t.id} was reopened by ${actor.name}.`, false);   // bell only, no mail
}

// BR-4, BR-7, BR-8 : every action drives the Flowable task
export async function act(ticketId, actor, body) {
  const t = await one('SELECT * FROM tickets WHERE id=$1', [ticketId]);
  if (!t) throw bad('Ticket not found', 404);
  // the owner, anyone above TSE level, and a TSE who created or reassigned this ticket may act on it
  if (actor.role === 'TSE' && t.owner_id !== actor.id && !(await handedOn(ticketId, actor.id)))
    throw bad('Only the current owner, or the person who assigned this ticket, can act on it', 403);
  const { action, note } = body;
  if (t.status === 'RESOLVED') return reopen(t, actor, action, note);   // a closed ticket can always be reopened

  const task = await wf.currentTask(t.process_instance_id);
  if (!task) throw new Error('No active workflow task');
  const triage = task.taskDefinitionKey === 'triage';
  if (action === 'update' && !(note || '').trim()) throw bad('Write a reply first');
  let owner = t.owner_id, status = t.status, urc = t.urc_code, vars, msg;

  if (action === 'keep' && triage) { vars = { triageAction: 'keep', ownerId: String(owner) }; msg = 'Kept with Manager HO, waiting for URC code'; }
  else if (action === 'addCode' && triage) {
    const code = String(body.urcCode || '').trim();
    if (!(await one('SELECT 1 FROM urc_catalog WHERE code=$1', [code]))) throw bad('Unknown URC code');
    const tgt = await ownerForCode(code);
    if (!tgt) throw bad('Nobody available to assign this code to');
    owner = tgt.id; urc = code; status = 'OPEN';
    vars = { triageAction: 'assign', ownerId: String(owner) }; msg = `URC ${urc} added; assigned to ${tgt.via === 'TSE' ? 'its TSE' : 'the ' + tgt.via}`;
  } else if (action === 'assign') {
    owner = await resolveTarget(body); status = 'OPEN';          // newly assigned: Open until the TSE updates it
    vars = triage ? { triageAction: 'assign', ownerId: String(owner) } : { workAction: 'again', ownerId: String(owner) };
    msg = `Assigned to user #${owner}`;
  } else if (action === 'update' && !triage) { vars = { workAction: 'again', ownerId: String(owner) }; status = 'IN_PROGRESS'; msg = 'TSE update'; }
  else if (action === 'progress' && !triage) { vars = { workAction: 'again', ownerId: String(owner) }; status = 'IN_PROGRESS'; msg = 'Status changed to In progress'; }
  else if (action === 'resolve' && !triage) { vars = { workAction: 'resolve' }; status = 'RESOLVED'; msg = 'Resolved'; }
  else throw bad(`Action "${action}" not allowed in this step`);

  await wf.completeTask(task.id, vars);
  await q('UPDATE tickets SET owner_id=$1,status=$2,urc_code=$3,resolved_at=CASE WHEN $2=\'RESOLVED\' THEN now() END WHERE id=$4', [owner, status, urc, ticketId]);
  await event(ticketId, actor.id, action === 'update' ? 'REPLY' : action.toUpperCase(), action === 'update' ? note : [msg, note].filter(Boolean).join(' - '));
  await notifyCustomer(t, action === 'update' ? note : `Update on ticket #${ticketId}: ${msg}.${note ? '\n\n' + note : ''}`);   // BR-8
  if (owner !== t.owner_id) await alertUser(ticketId, owner, `Ticket #${ticketId} was assigned to you.`, false);   // bell only, no mail
}

// BR-9, BR-10, BR-11 : Flowable's timer ticks every few seconds; the rule below decides when an alert is due.
// ALERT_FIRST_MIN = idle time before the first alert, ALERT_STEP_MIN = gap between later alerts (each goes one level higher).
const human = m => (m >= 120 ? `${Math.round(m / 60)} hours` : `${m} minutes`);

const MAX_ALERTS = 2;   // alert 1: the owner (or the RMs for a code-less ticket); alert 2: one level higher. Never more.

export async function escalate(ticketId, kind) {
  if (process.env.SKIP_SUNDAY !== 'false' && new Date().getDay() === 0) return { skipped: 'Sunday (non-business day)' };
  const t = await one('SELECT * FROM tickets WHERE id=$1', [ticketId]);
  if (!t || t.status === 'RESOLVED') return { skipped: 'closed' };
  if (t.escalation_level >= MAX_ALERTS) return { skipped: 'both alerts already sent' };

  const first = +process.env.ALERT_FIRST_MIN || 1440, step = +process.env.ALERT_STEP_MIN || 1440;
  const idleMin = (Date.now() - new Date(t.last_activity_at).getTime()) / 60000;
  const due = Math.min(MAX_ALERTS, idleMin >= first ? 1 + Math.floor((idleMin - first) / step) : 0);
  if (t.escalation_level >= due) return { skipped: 'not due yet', idleMin: Math.round(idleMin) };
  const level = due - t.escalation_level > 1 ? due - 1 : t.escalation_level;   // far behind: send only the current step

  let targets = [];
  if (kind === 'NO_CODE') {                       // no URC code: RMs first, then Manager HO
    targets = (await q(level === 0 ? "SELECT id FROM users WHERE role='RM' AND active" : "SELECT id FROM users WHERE role='MANAGER_HO' AND active")).map(r => r.id);
  } else {                                        // idle ticket: the owner first, then the owner's head
    const o = await one('SELECT id,parent_id,role FROM users WHERE id=$1', [t.owner_id]);
    if (o) targets = level === 0 ? [o.id] : (o.role !== 'MANAGER_HO' && o.parent_id ? [o.parent_id] : []);
  }

  // claim this step atomically, so the Flowable timer and the sweep can never both send it
  const won = await one('UPDATE tickets SET escalation_level=$2 WHERE id=$1 AND escalation_level=$3 RETURNING id', [ticketId, level + 1, t.escalation_level]);
  if (!won) return { skipped: 'already handled' };
  if (!targets.length) return { skipped: 'nobody to alert at this level', level };

  const mins = Math.round(idleMin);
  const owner = await one('SELECT name FROM users WHERE id=$1', [t.owner_id]);
  const msg = kind === 'NO_CODE'
    ? `Ticket #${ticketId} still has no URC code after ${human(mins)}.`
    : `Ticket #${ticketId} (owner: ${owner?.name}) has had no update for ${human(mins)}.`;
  console.log(`Alert ticket #${ticketId} step ${level + 1}/${MAX_ALERTS} (idle ${mins} min) -> users ${targets.join(',')}`);
  for (const id of targets) await alertUser(ticketId, id, msg);
  return { alerted: targets, level };
}