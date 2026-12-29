import { q, one } from './db.js';

const MAX_FILE = 10 * 1024 * 1024, MAX_TOTAL = 25 * 1024 * 1024;

await q(`CREATE TABLE IF NOT EXISTS ticket_attachments (
  id SERIAL PRIMARY KEY, ticket_id INT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  filename TEXT NOT NULL, content_type TEXT, size INT NOT NULL, data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);

const toBuffer = a => a.content || Buffer.from(String(a.data || ''), 'base64');

export function checkAttachments(list = []) {
  const sizes = list.map(a => toBuffer(a).length);
  if (sizes.some(s => s > MAX_FILE) || sizes.reduce((x, y) => x + y, 0) > MAX_TOTAL)
    throw Object.assign(new Error('Attachments are limited to 10 MB each and 25 MB in total'), { status: 400 });
}

export async function saveAttachments(ticketId, list = []) {
  for (const a of list) {
    const data = toBuffer(a);
    if (data.length > MAX_TOTAL) { console.log('Attachment too large, skipped:', a.filename); continue; }
    await q('INSERT INTO ticket_attachments(ticket_id,filename,content_type,size,data) VALUES($1,$2,$3,$4,$5)',
      [ticketId, a.filename || 'attachment', a.contentType || 'application/octet-stream', data.length, data]);
  }
}

export function attachmentRoutes(app, auth, wrap) {
  app.get('/api/tickets/:id/attachments', auth, wrap(async (req, res) =>
    res.json(await q('SELECT id,filename,size,created_at FROM ticket_attachments WHERE ticket_id=$1 ORDER BY id', [req.params.id]))));
  app.get('/api/attachments/:id', auth, wrap(async (req, res) => {
    const a = await one('SELECT filename,content_type,data FROM ticket_attachments WHERE id=$1', [req.params.id]);
    if (!a) return res.status(404).json({ error: 'Attachment not found' });
    res.json({ filename: a.filename, type: a.content_type, data: a.data.toString('base64') });
  }));
}
