import { attachmentRoutes } from './attachments.js';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { q, one } from './db.js';
import * as wf from './flowable.js';
import { startMailPoller } from './mail.js';
import { URC_ARRAYS } from './urcCodes.js';
import { createTicketFromEmail, createManualTicket, ownerForCode, act, escalate, handedOn, notifyMentions } from './tickets.js';
import { authRoutes, sendWelcome, ensurePasswordResetTable } from './auth.js';

const app = express();
app.use(cors()); app.use(express.json({ limit: '35mb' }));

const wrap = fn => (req, res) => fn(req, res).catch(e => res.status(e.status || 500).json({ error: e.message }));
const auth = (req, res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Unauthorized' }); }
};

// ---- auth
app.post('/api/login', wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE email=$1 AND active', [req.body.email]);
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  const user = { id: u.id, name: u.name, role: u.role, zone_id: u.zone_id };
  res.json({ token: jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '12h' }), user });
}));

// ---- users & hierarchy (DB only) : BR-5, BR-6
// 50 URC codes live in 5 region arrays (src/urcCodes.js) synced into urc_catalog.
// A TSE (regional or HO) may take codes of ANY region; one code belongs to one TSE only.
const CAN_CREATE = { SUPERADMIN: ['MANAGER_HO', 'RM', 'TSE'], MANAGER_HO: ['TSE', 'RM'], RM: ['TSE'], TSE: [] };
const http = (status, msg) => Object.assign(new Error(msg), { status });
const parseCodes = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[,\s]+/)).map(x => String(x).trim()).filter(Boolean))];
const NUM = col => `NULLIF(regexp_replace(${col},'[^0-9]','','g'),'')::int`;

async function checkTseCodes(tseId, codes) {
  if (codes.length) {
    const known = (await q('SELECT code FROM urc_catalog WHERE code=ANY($1::text[])', [codes])).map(r => r.code);
    const unknown = codes.filter(c => !known.includes(c));
    if (unknown.length) throw http(400, `Unknown URC code: ${unknown.join(', ')}`);
  }
  for (const c of codes) {
    const t = await one('SELECT user_id FROM urc_codes WHERE code=$1', [c]);
    if (t && t.user_id !== tseId) throw http(409, `URC ${c} is already assigned to another TSE`);
  }
}
async function setTseCodes(tseId, codes) {
  await q('DELETE FROM urc_codes WHERE user_id=$1', [tseId]);
  if (codes.length) await q('INSERT INTO urc_codes(code,user_id) SELECT unnest($1::text[]),$2', [codes, tseId]);
}

app.get('/api/zones', auth, wrap(async (_, res) => res.json(await q('SELECT * FROM zones ORDER BY id'))));

// every URC code with its region and the TSE holding it (null = free)
app.get('/api/urc-catalog', auth, wrap(async (_, res) => res.json(await q(
  `SELECT cat.code, z.name AS zone, u.id AS holder_id, u.name AS holder
   FROM urc_catalog cat JOIN zones z ON z.id=cat.zone_id
   LEFT JOIN urc_codes c ON c.code=cat.code LEFT JOIN users u ON u.id=c.user_id
   ORDER BY ${NUM('cat.code')}, cat.code`))));

app.get('/api/users', auth, wrap(async (req, res) => {
  const rows = await q(
    `SELECT u.id,u.name,u.email,u.role,u.zone_id,z.name AS zone,u.parent_id,
            COALESCE(array_agg(c.code ORDER BY ${NUM('c.code')}, c.code) FILTER (WHERE c.code IS NOT NULL),'{}') AS codes,
            COALESCE((SELECT array_agg(p.code ORDER BY ${NUM('p.code')}) FROM urc_catalog p WHERE u.role='RM' AND p.zone_id=u.zone_id),'{}') AS pool
     FROM users u LEFT JOIN zones z ON z.id=u.zone_id LEFT JOIN urc_codes c ON c.user_id=u.id
     WHERE u.active GROUP BY u.id,z.name ORDER BY u.name`);
  res.json(rows);
}));

// assign search: type a URC code to see which TSE holds it, or a name; "22-Amit" = code 22 + name Amit
app.get('/api/assign-search', auth, wrap(async (req, res) => {
  const s = (req.query.q || '').trim();
  if (!s) return res.json({ codes: [], people: [] });
  const m = /^(\w+)-(.+)$/.exec(s);
  const codeQ = m ? m[1] : s, nameQ = m ? m[2] : null;
  const codes = /^\w+$/.test(codeQ) || m ? await q(
    `SELECT cat.code, z.name AS zone, u.id AS user_id, u.name AS holder, u.role, uz.name AS holder_zone
     FROM urc_catalog cat JOIN zones z ON z.id=cat.zone_id
     LEFT JOIN urc_codes c ON c.code=cat.code LEFT JOIN users u ON u.id=c.user_id AND u.active
     LEFT JOIN zones uz ON uz.id=u.zone_id
     WHERE cat.code ILIKE $1||'%' AND ($2::text IS NULL OR u.name ILIKE '%'||$2||'%')
     ORDER BY ${NUM('cat.code')} LIMIT 20`, [codeQ, nameQ]) : [];
  const people = /^\d+$/.test(s) || m ? [] : await q(
    `SELECT u.id,u.name,u.role,z.name AS zone,
            COALESCE(array_agg(c.code ORDER BY ${NUM('c.code')}) FILTER (WHERE c.code IS NOT NULL),'{}') AS codes
     FROM users u LEFT JOIN zones z ON z.id=u.zone_id LEFT JOIN urc_codes c ON c.user_id=u.id
     WHERE u.active AND u.name ILIKE '%'||$1||'%' GROUP BY u.id,z.name ORDER BY u.name LIMIT 10`, [s]);
  res.json({ codes, people });
}));

// who a URC code leads to: its TSE, else the RM of its region, else Manager HO
app.get('/api/urc-owner/:code', auth, wrap(async (req, res) => {
  const code = String(req.params.code).trim();
  const cat = await one('SELECT cat.code, z.name AS zone FROM urc_catalog cat JOIN zones z ON z.id=cat.zone_id WHERE cat.code=$1', [code]);
  if (!cat) return res.json({ known: false, code });
  const o = await ownerForCode(code);
  const user = o ? await one('SELECT u.id,u.name,u.role,z.name AS zone FROM users u LEFT JOIN zones z ON z.id=u.zone_id WHERE u.id=$1', [o.id]) : null;
  res.json({ known: true, code, region: cat.zone, via: o?.via || null, user });
}));

app.post('/api/users', auth, wrap(async (req, res) => {
  const { name, email, password, role } = req.body;
  let zoneId = req.body.zoneId || null;
  const codes = parseCodes(req.body.codes);
  if (!CAN_CREATE[req.user.role]?.includes(role)) throw http(403, `${req.user.role} cannot create ${role}`);
    if (!String(password || '').trim()) throw http(400, 'Set a password for the new user');
  if (role === 'MANAGER_HO') zoneId = null;                     // Manager HO is always Head Office
  if (role === 'TSE' && req.user.role === 'RM' && !zoneId) zoneId = req.user.zone_id;
  if (role === 'RM' && !zoneId) throw http(400, 'RM needs a zone');
  if (role === 'TSE') await checkTseCodes(null, codes);
  let parent = req.user.id;
  if (role === 'TSE' && zoneId) parent = (await one("SELECT id FROM users WHERE role='RM' AND zone_id=$1 AND active LIMIT 1", [zoneId]))?.id ?? parent;
  else if (role === 'TSE' || role === 'RM') parent = (await one("SELECT id FROM users WHERE role='MANAGER_HO' AND active LIMIT 1"))?.id ?? parent;
  const u = await one(
    `INSERT INTO users(name,email,password_hash,role,zone_id,parent_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,email,role`,
    [name, email, bcrypt.hashSync(password, 10), role, zoneId, parent, req.user.id]);
  if (role === 'TSE') await setTseCodes(u.id, codes);
  res.json(u);
  await sendWelcome(u, { zoneId, codes, password });
}));

// replace the URC codes of a TSE (codes from any region)
app.put('/api/users/:id/codes', auth, wrap(async (req, res) => {
  if (!['SUPERADMIN', 'MANAGER_HO', 'RM'].includes(req.user.role)) throw http(403, 'Forbidden');
  const tse = await one("SELECT id FROM users WHERE id=$1 AND role='TSE'", [req.params.id]);
  if (!tse) throw http(400, 'URC codes are assigned to TSEs');
  if (!tse) throw http(400, 'URC codes are assigned to TSEs');
  const codes = parseCodes(req.body.codes);
  await checkTseCodes(tse.id, codes);
  await setTseCodes(tse.id, codes);
  res.json({ ok: true });
}));

// SuperAdmin removes a user (soft delete: login stops, URC codes are freed, history stays)
app.delete('/api/users/:id', auth, wrap(async (req, res) => {
  if (req.user.role !== 'SUPERADMIN') throw http(403, 'Only the SuperAdmin can remove users');
  const u = await one('SELECT id,role,name FROM users WHERE id=$1 AND active', [req.params.id]);
  if (!u) throw http(404, 'User not found');
  if (u.role === 'SUPERADMIN') throw http(400, 'The SuperAdmin cannot be removed');
  const open = await one("SELECT count(*)::int AS n FROM tickets WHERE owner_id=$1 AND status<>'RESOLVED'", [u.id]);
  if (open.n) throw http(400, `${u.name} still owns ${open.n} open ticket(s). Reassign them first.`);
  const team = await one('SELECT count(*)::int AS n FROM users WHERE parent_id=$1 AND active', [u.id]);
  if (team.n) throw http(400, `${u.name} still has ${team.n} team member(s) reporting to them. Remove or move them first.`);
  await q('DELETE FROM urc_codes WHERE user_id=$1', [u.id]);
  await q("UPDATE users SET active=false, email=email||'.removed.'||id WHERE id=$1", [u.id]);
  res.json({ ok: true });
}));


// ---- tickets
app.get('/api/tickets', auth, wrap(async (req, res) => {
  const { role, id, zone_id } = req.user;
  const handed = `(t.created_by=$1::int OR EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id=t.id AND e.type='ASSIGN' AND e.actor_id=$1::int))`;
  const scope = role === 'TSE' ? `WHERE (t.owner_id=$1::int OR ${handed}) AND $2::int=$2::int`
    : role === 'RM' ? `WHERE $1::int=$1::int AND (o.zone_id=$2::int OR t.status='TRIAGE' OR t.owner_id=$1::int OR ${handed})` : 'WHERE $1::int=$1::int AND $2::int=$2::int';
  res.json(await q(`SELECT t.id,t.subject,t.customer_email,t.urc_code,t.status,t.created_at,t.last_activity_at,t.owner_id,o.name AS owner,
      (t.owner_id<>$1::int AND ${handed}) AS assigned_by_me
    FROM tickets t LEFT JOIN users o ON o.id=t.owner_id ${scope} ORDER BY t.created_at DESC LIMIT 200`, [id, zone_id ?? 0]));
}));

app.post('/api/tickets', auth, wrap(async (req, res) => { const t = await createManualTicket(req.user, req.body); res.json({ id: t.id }); }));

app.get('/api/tickets/:id', auth, wrap(async (req, res) => {
  const t = await one('SELECT t.*,o.name AS owner,o.role AS owner_role,cb.name AS created_by_name FROM tickets t LEFT JOIN users o ON o.id=t.owner_id LEFT JOIN users cb ON cb.id=t.created_by WHERE t.id=$1', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Not found' });
  const events = await q('SELECT e.*,u.name AS actor,u.role AS actor_role FROM ticket_events e LEFT JOIN users u ON u.id=e.actor_id WHERE ticket_id=$1 ORDER BY e.id', [t.id]);
  res.json({ ...t, events, handed_on: await handedOn(t.id, req.user.id) });
}));

app.post('/api/tickets/:id/actions', auth, wrap(async (req, res) => { await act(+req.params.id, req.user, req.body); res.json({ ok: true }); }));

// internal note: stored on the ticket, never emailed, does not touch the workflow
app.post('/api/tickets/:id/notes', auth, wrap(async (req, res) => {
  const t = await one('SELECT owner_id FROM tickets WHERE id=$1', [req.params.id]);
  if (!t) throw http(404, 'Ticket not found');
  if (req.user.role === 'TSE' && t.owner_id !== req.user.id && !(await handedOn(req.params.id, req.user.id))) throw http(403, 'You cannot add notes on this ticket');
  const note = (req.body.note || '').trim();
  if (!note) throw http(400, 'Write a note first');
  await q('INSERT INTO ticket_events(ticket_id,actor_id,type,note) VALUES($1,$2,$3,$4)', [req.params.id, req.user.id, 'NOTE', note]);
  await notifyMentions(+req.params.id, req.user.id, note);
  res.json({ ok: true });
}));

app.get('/api/alerts', auth, wrap(async (req, res) =>
  res.json(await q('SELECT * FROM alerts WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [req.user.id]))));
app.post('/api/alerts/read', auth, wrap(async (req, res) => { await q('UPDATE alerts SET is_read=true WHERE user_id=$1', [req.user.id]); res.json({ ok: true }); }));

attachmentRoutes(app, auth, wrap);
authRoutes(app, wrap, auth);

// ---- called by Flowable timers
app.post('/internal/escalate', wrap(async (req, res) => {
  if (req.headers['x-internal-key'] !== process.env.INTERNAL_KEY) return res.status(403).end();
  console.log('Flowable timer ->', req.query.kind, 'ticket', req.query.ticketId);
  res.json(await escalate(+req.query.ticketId, req.query.kind));
}));

// ---- dev helper: pretend a customer emailed us
if (process.env.DEV_MODE === 'true')
  app.post('/api/dev/simulate-email', wrap(async (req, res) => {
    const { from = 'customer@example.com', subject = 'Help', body = '' } = req.body;
    res.json(await createTicketFromEmail({ messageId: `dev-${Date.now()}`, from, subject, body }));
  }));

async function seed() {
  await q('DROP TABLE IF EXISTS rm_urc_codes');
  await q("ALTER TABLE tickets ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'EMAIL'");
  await q('ALTER TABLE tickets ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id)');
  await q('ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_status_check');
  await q("ALTER TABLE tickets ADD CONSTRAINT tickets_status_check CHECK (status IN ('TRIAGE','OPEN','IN_PROGRESS','RESOLVED'))");
  await q("UPDATE tickets t SET status='OPEN' WHERE status='IN_PROGRESS' AND NOT EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id=t.id AND e.type IN ('REPLY','PROGRESS'))");
  await q('CREATE TABLE IF NOT EXISTS urc_catalog (code TEXT PRIMARY KEY, zone_id INT NOT NULL REFERENCES zones(id))');
  for (const [zone, codes] of Object.entries(URC_ARRAYS))      // sync region arrays from src/urcCodes.js
    await q('INSERT INTO urc_catalog(code,zone_id) SELECT unnest($1::text[]), id FROM zones WHERE name=$2 ON CONFLICT (code) DO UPDATE SET zone_id=EXCLUDED.zone_id', [codes.map(String), zone]);
  if ((await one('SELECT count(*)::int AS n FROM users')).n > 0) return;
  await q("INSERT INTO users(name,email,password_hash,role) VALUES('Super Admin',$1,$2,'SUPERADMIN')",
       [process.env.SEED_ADMIN_EMAIL, bcrypt.hashSync(process.env.SEED_ADMIN_PASSWORD, 10)]);
  console.log('Seeded SuperAdmin', process.env.SEED_ADMIN_EMAIL);
}

await seed();
await ensurePasswordResetTable();
await wf.ensureDeployed();
startMailPoller();
app.listen(process.env.PORT, () => console.log('API on', process.env.PORT));

// Safety net next to the Flowable timers: sweeps open tickets every 15 s. escalate() is idempotent,
// so an alert is never sent twice. It also covers tickets started on an older workflow version.
if (process.env.ESCALATION_SCHEDULER !== 'false')
  setInterval(async () => {
    try {
      for (const t of await q("SELECT id,status FROM tickets WHERE status<>'RESOLVED'"))
        await escalate(t.id, t.status === 'TRIAGE' ? 'NO_CODE' : 'IDLE');
    } catch (e) { console.error('Escalation sweep:', e.message); }
  }, 15000);