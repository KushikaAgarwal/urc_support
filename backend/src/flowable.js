import fs from 'fs';
const base = process.env.FLOWABLE_URL;
const auth = 'Basic ' + Buffer.from(`${process.env.FLOWABLE_USER}:${process.env.FLOWABLE_PASS}`).toString('base64');

async function fl(path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { Authorization: auth, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Flowable ${r.status} ${path}: ${await r.text()}`);
  const text = await r.text();                 // Flowable answers some calls (e.g. complete task) with an empty body
  return text ? JSON.parse(text) : null;
}
const vars = o => Object.entries(o).map(([name, value]) => ({ name, value }));

export async function ensureDeployed() {
  for (let i = 0; i < 40; i++) {           // wait for Flowable to boot
    try {
      const d = await fl('/repository/process-definitions?key=urcTicket&latest=true');
      if (d.total > 0) return;
      const fd = new FormData();
      fd.append('file', new Blob([fs.readFileSync(process.env.BPMN_FILE)], { type: 'text/xml' }), 'urc-ticket.bpmn20.xml');
      await fl('/repository/deployments', { method: 'POST', body: fd });
      console.log('BPMN deployed to Flowable');
      return;
    } catch (e) { console.log('Waiting for Flowable...', e.message.slice(0, 80)); await new Promise(r => setTimeout(r, 5000)); }
  }
  throw new Error('Flowable not reachable');
}

export const startProcess = (ticketId, hasValidUrc, ownerId) =>
  fl('/runtime/process-instances', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      processDefinitionKey: 'urcTicket', businessKey: String(ticketId),
      variables: vars({ ticketId, hasValidUrc, ownerId: String(ownerId), internalKey: process.env.INTERNAL_KEY })
    })
  });

export async function currentTask(processInstanceId) {
  const r = await fl(`/runtime/tasks?processInstanceId=${processInstanceId}&size=1`);
  return r.data[0] || null;
}

export const completeTask = (taskId, v) =>
  fl(`/runtime/tasks/${taskId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'complete', variables: vars(v) })
  });