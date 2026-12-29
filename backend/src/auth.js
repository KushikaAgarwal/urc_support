import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';
import { sendMail } from './mail.js';

const appUrl = () => (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const bad = (m, s = 400) => Object.assign(new Error(m), { status: s });
const ROLE_NAME = { SUPERADMIN: 'Super admin', MANAGER_HO: 'MGMT HO', RM: 'Regional Manager', TSE: 'Support Engineer' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function ensurePasswordResetTable() {
  // one plain line on purpose: no multi-line template string to get damaged when the file is copied around
  await q("CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'RESET', expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");
}

// only a hash of the token is stored, so a copy of the database cannot be used to reset anyone's password
async function newToken(userId, hours, kind) {
  const token = crypto.randomBytes(32).toString('hex');
  await q('INSERT INTO password_resets(token_hash,user_id,kind,expires_at) VALUES($1,$2,$3, now() + make_interval(hours => $4::int))',
    [sha(token), userId, kind, hours]);
  return token;
}

// welcome mail for a new member. The password is set by the admin only: it is NOT put in the mail,
// unless WELCOME_MAIL_PASSWORD=true is set in .env.local.
export async function sendWelcome(u, { zoneId, codes = [], password } = {}) {
  try {
    const withPassword = process.env.WELCOME_MAIL_PASSWORD === 'true' && !!password;
    const zone = zoneId ? await one('SELECT name FROM zones WHERE id=$1', [zoneId]) : null;
    const lines = [`Hello ${u.name},`, '', 'An account has been created for you on the PS QuickIT Support desk.', '',
      `Role: ${ROLE_NAME[u.role] || u.role}`];
    if (zone) lines.push(`Region: ${zone.name}`);
    if (codes.length) lines.push(`Your URC codes: ${codes.join(', ')}`);
    lines.push(`Login email: ${u.email}`);
    if (withPassword) lines.push(`Password: ${password}`);
    lines.push('', `Sign in here: ${appUrl()}/`, '',
      withPassword ? 'This password was set by your administrator.' : 'Your password is set by your administrator, who will share it with you.',
      'If you ever forget your password, use "Forgot password?" on the sign-in page.', '', 'Support desk');
    await sendMail(u.email, 'Your PS QuickIT Support desk account', lines.join('\n'));
  } catch (e) { console.error('Welcome mail failed:', e.message); }     // never block creating the user
}

const asked = new Map();   // email -> times of recent reset requests (keeps the mailbox from being flooded)

export function authRoutes(app, wrap, auth) {
  // "Forgot password?": always answers the same, so nobody can find out which emails have an account
  app.post('/api/forgot-password', wrap(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw bad('Enter your email address');
    const generic = { ok: true, message: 'If this email belongs to an active account, a password reset link has been sent. It works for 1 hour.' };
    const now = Date.now();
    const recent = (asked.get(email) || []).filter(t => now - t < 3600e3);
    if (recent.length >= 5 || (recent.length && now - recent[recent.length - 1] < 60e3)) return res.json(generic);
    asked.set(email, [...recent, now]);
    const u = await one('SELECT id,name,email FROM users WHERE lower(email)=$1 AND active', [email]);
    if (u) {
      const token = await newToken(u.id, 1, 'RESET');
      await sendMail(u.email, 'Reset your PS QuickIT Support desk password',
        `Hello ${u.name},\n\nWe received a request to reset your password.\n\nChoose a new password here (the link works for 1 hour):\n${appUrl()}/#/reset?token=${token}\n\n` +
        'If you did not ask for this, ignore this email. Your password stays the same.\n\nSupport desk');
    }
    res.json(generic);
  }));

  // opens from the link in the mail: sets the new password and kills every open link of that user
  app.post('/api/reset-password', wrap(async (req, res) => {
    const password = String(req.body.password || '');
    if (password.length < 8) throw bad('Use at least 8 characters for the password');
    const r = await one('SELECT user_id FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()', [sha(String(req.body.token || ''))]);
    if (!r) throw bad('This link is not valid any more. Use "Forgot password?" to get a new one');
    const u = await one('SELECT id FROM users WHERE id=$1 AND active', [r.user_id]);
    if (!u) throw bad('This account is no longer active');
    await q('UPDATE users SET password_hash=$1 WHERE id=$2', [bcrypt.hashSync(password, 10), u.id]);
    await q('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [u.id]);
    res.json({ ok: true });
  }));

  // SuperAdmin edits a user (the Edit button on Users and codes)
  app.put('/api/users/:id', auth, wrap(async (req, res) => {
    if (req.user.role !== 'SUPERADMIN') throw bad('Only the SuperAdmin can edit users', 403);
    const u = await one('SELECT id,role FROM users WHERE id=$1 AND active', [req.params.id]);
    if (!u) throw bad('User not found', 404);
    const name = String(req.body.name || '').trim(), email = String(req.body.email || '').trim().toLowerCase();
    if (!name || !EMAIL_RE.test(email)) throw bad('A name and a valid email are required');
    if (await one('SELECT 1 FROM users WHERE lower(email)=$1 AND id<>$2', [email, u.id])) throw bad('That email already belongs to another user', 409);
    let zoneId = req.body.zoneId || null;
    if (u.role === 'RM' && !zoneId) throw bad('A Regional Manager needs a zone');
    if (!['RM', 'TSE'].includes(u.role)) zoneId = null;                      // Super admin and MGMT HO stay in Head Office
    const pw = String(req.body.password || '');
    if (pw && pw.length < 8) throw bad('Use at least 8 characters for the password');
    await q('UPDATE users SET name=$1,email=$2,zone_id=$3 WHERE id=$4', [name, email, zoneId, u.id]);
    if (u.role === 'TSE') {                                                  // a TSE reports to the RM of their zone, or to MGMT HO
      const head = zoneId ? await one("SELECT id FROM users WHERE role='RM' AND zone_id=$1 AND active ORDER BY id LIMIT 1", [zoneId]) : null;
      const parent = head || await one("SELECT id FROM users WHERE role='MANAGER_HO' AND active ORDER BY id LIMIT 1");
      if (parent) await q('UPDATE users SET parent_id=$1 WHERE id=$2', [parent.id, u.id]);
    }
    if (pw) await q('UPDATE users SET password_hash=$1 WHERE id=$2', [bcrypt.hashSync(pw, 10), u.id]);
    res.json({ ok: true });
  }));
}