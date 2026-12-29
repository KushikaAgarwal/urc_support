import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { createTicketFromEmail } from './tickets.js';
import { looksAutomatic } from './filters.js';

const tx = nodemailer.createTransport({
  pool: true, maxConnections: 1, rateDelta: 1000, rateLimit: 1,   // one logged-in connection, max 1 mail/second (Yahoo blocks bursts)
  host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 25,
  secure: process.env.SMTP_SECURE === 'true' || +process.env.SMTP_PORT === 465,
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
});

if (process.env.SMTP_VERIFY !== 'false') tx.verify().then(() => console.log('SMTP ready:', process.env.SMTP_HOST)).catch(e => console.error('SMTP problem:', e.message));

export async function sendMail(to, subject, text) {
  try { await tx.sendMail({ from: process.env.MAIL_FROM, to, subject, text }); }
  catch (e) { console.error('Mail send failed:', e.message); }
}

async function pollOnce() {
  const c = new ImapFlow({
    host: process.env.IMAP_HOST, port: +process.env.IMAP_PORT, secure: true,
    auth: { user: process.env.IMAP_USER, pass: process.env.IMAP_PASS }, logger: false
  });
  await c.connect();
  const lock = await c.getMailboxLock('INBOX');
  try {
    const query = { seen: false };
    if (process.env.IMAP_SINCE) query.since = new Date(process.env.IMAP_SINCE);   // ignore older unread mail
    const uids = await c.search(query);
    for (const uid of uids) {
      const msg = await c.fetchOne(uid, { source: true });
      const m = await simpleParser(msg.source);
      const from = m.from?.value?.[0]?.address;
      if (from && from.toLowerCase() === process.env.IMAP_USER.toLowerCase()) { await c.messageFlagsAdd(uid, ['\\Seen']); continue; }   // never ticket our own mail
      if (looksAutomatic({ from, subject: m.subject || '', headers: m.headers })) { await c.messageFlagsAdd(uid, ['\\Seen']); continue; }   // bounces and auto-replies never become tickets
      await createTicketFromEmail({
        messageId: m.messageId, from: m.from?.value?.[0]?.address,
        subject: m.subject || '(no subject)', body: m.text || '',
        attachments: (m.attachments || []).filter(a => !(a.related && a.size < 10240))   // skips tiny signature logos
      });
      await c.messageFlagsAdd(uid, ['\\Seen']);
    }
  } finally { lock.release(); await c.logout(); }
}

export function startMailPoller() {
  if (!process.env.IMAP_HOST) return console.log('IMAP disabled (IMAP_HOST empty)');
  const every = (+process.env.IMAP_POLL_SEC || 60) * 1000;
  const loop = async () => {
    let wait = every;
    try { await pollOnce(); } catch (e) { console.error('IMAP poll:', e.message); wait = 5 * 60 * 1000; }   // after a failure wait 5 min, never hammer the login
    setTimeout(loop, wait);
  };
  loop();
}