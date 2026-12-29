import { FilePicker, readFiles } from './Attachments.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';

const ROLE = { MANAGER_HO: 'Manager HO', RM: 'Regional manager', TSE: 'Support engineer' };
const GROUPS = [['TSE', 'Support engineers'], ['RM', 'Regional managers'], ['MANAGER_HO', 'Head office managers']];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLORS = ['#6e5dc6', '#0c66e4', '#1f845a', '#c9372c', '#e56910', '#206a83', '#ae4787'];
const colorFor = s => { let h = 0; for (const ch of s || '?') h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const initials = s => (s || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const Av = ({ name }) => <span className="nt-av" style={{ background: colorFor(name) }}>{initials(name)}</span>;

const CSS = `
.nt-grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:16px;align-items:start;margin-bottom:14px}
.nt-form{display:grid;gap:14px}.nt-field{display:grid;gap:4px}.nt-field .field-in{width:100%}
.nt-text{height:120px;padding:10px;resize:vertical}
.nt-hit{margin-top:8px;padding:9px 12px;border-radius:6px;background:#e9f2ff;border:1px solid #cfe1fd;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.nt-hit.bad{background:#ffeceb;border-color:#efc2bf;color:#5d1f1a}.nt-hit button{margin-left:auto}
.nt-note{display:block;color:#626f86;font-size:12px;width:100%}
.nt-sel{display:flex;align-items:center;gap:10px;margin-top:10px;padding:10px 12px;border-radius:6px;background:#dcfff1;border:1px solid #b5ecd2}
.nt-sel small{display:block;color:#44546f}
.nt-pick{margin-top:10px;max-height:380px;overflow-y:auto;border:1px solid #dcdfe4;border-radius:6px;background:#fff}
.nt-group{position:sticky;top:0;padding:6px 12px;background:#f7f8f9;border-bottom:1px solid #dcdfe4;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#626f86}
.nt-row{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border-bottom:1px solid #eef0f3;background:#fff;text-align:left;cursor:pointer}
.nt-row:hover{background:#f7f8f9}.nt-row.on{background:#e9f2ff;box-shadow:inset 3px 0 0 #0c66e4}
.nt-av{width:30px;height:30px;border-radius:50%;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;flex:none}
.nt-main{min-width:0;flex:1}.nt-name{font-weight:600;font-size:13.5px}
.nt-meta{font-size:12px;color:#626f86}
.nt-codes{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.nt-chip{padding:0 6px;border-radius:4px;background:#f1f2f4;border:1px solid #dcdfe4;font-size:11.5px;color:#44546f}
.nt-empty{padding:18px;text-align:center;color:#626f86;font-size:13px}
@media (max-width:860px){.nt-grid{grid-template-columns:1fr}}`;

// Manual ticket: any signed-in user. Customer name and phone are compulsory; email and call date/time are optional.
// Typing a URC code shows who it leads to (its TSE, else the region's RM, else Manager HO) and selects that person.
export default function NewTicket() {
  const [f, setF] = useState({ customerName: '', customerPhone: '', customerEmail: '', callReceivedAt: '', subject: '', body: '', urcCode: '' });
  const [files, setFiles] = useState([]);
  const [users, setUsers] = useState([]); const [search, setSearch] = useState(''); const [pick, setPick] = useState(null);
  const [hit, setHit] = useState(null); const [searchHit, setSearchHit] = useState(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = key => e => setF({ ...f, [key]: e.target.value });

  useEffect(() => { api('/users').then(u => setUsers(u.filter(x => ROLE[x.role]))); }, []);

  // URC code field -> who it leads to
  useEffect(() => {
    const c = f.urcCode.trim();
    if (!c) { setHit(null); return; }
    const t = setTimeout(() => api('/urc-owner/' + encodeURIComponent(c)).then(r => {
      setHit(r);
      const u = r.known && r.user && users.find(x => x.id === r.user.id);
      if (u) setPick(u);
    }).catch(() => setHit(null)), 300);
    return () => clearTimeout(t);
  }, [f.urcCode, users]);

  // search box with a number -> who holds that code
  useEffect(() => {
    const c = search.trim();
    if (!/^\d+$/.test(c)) { setSearchHit(null); return; }
    const t = setTimeout(() => api('/urc-owner/' + c).then(setSearchHit).catch(() => setSearchHit(null)), 250);
    return () => clearTimeout(t);
  }, [search]);

  const s = search.trim().toLowerCase();
  const match = u => !s || `${u.name} ${u.email} ${u.zone || ''} ${ROLE[u.role]}`.toLowerCase().includes(s) || u.codes.some(c => c.startsWith(s));

  const submit = async () => {
    setErr('');
    const email = f.customerEmail.trim();
    if (!f.customerName.trim()) return setErr('Enter the customer name.');
    if (f.customerPhone.replace(/\D/g, '').length < 7) return setErr('Enter a valid customer phone number.');
    if (email && !EMAIL_RE.test(email)) return setErr('The email address is not valid.');
    if (!f.subject.trim()) return setErr('Enter a subject.');
    if (!pick) return setErr('Choose who this ticket is assigned to.');
    setBusy(true);
    try {
      const callReceivedAt = f.callReceivedAt ? new Date(f.callReceivedAt).toISOString() : null;
      const r = await api('/tickets', 'POST', { ...f, callReceivedAt, assigneeId: pick.id, attachments: await readFiles(files) });
      location.hash = '/tickets/' + r.id;
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  const Hit = ({ r, onSelect }) => !r ? null : !r.known
    ? <div className="nt-hit bad">URC {r.code} is not a valid code. Valid codes are 1 to 50.</div>
    : <div className="nt-hit"><span><b>URC {r.code}</b> · {r.region} region →{' '}
      {r.user ? <><b>{r.user.name}</b> ({ROLE[r.user.role]}{r.user.zone ? ', ' + r.user.zone : ''})</> : 'nobody available'}</span>
      {onSelect && r.user && <button type="button" className="btn btn-outline" onClick={onSelect}>Select</button>}
      {r.via && r.via !== 'TSE' && <span className="nt-note">No TSE holds this code, so it goes to the {r.via}.</span>}</div>;

  return (<div>
    <style>{CSS}</style>
    <a className="back" href="#/tickets">&lsaquo; Back to tickets</a>
    <div className="page-head"><div><h1>New ticket</h1><div className="subtitle">Create a ticket by hand and assign it straight to a person.</div></div></div>
    <div className="nt-grid">
      <div className="card"><div className="card-head"><h3>Ticket details</h3></div><div className="card-body nt-form">
              <div className="nt-field"><label className="td-label" htmlFor="nt-urc">URC code (optional)</label>
          <input id="nt-urc" className="field-in" placeholder="e.g. 23, the matching person is selected for you" value={f.urcCode} onChange={set('urcCode')} />
          <Hit r={hit} /></div>
        <label className="nt-field"><span className="td-label">Customer name *</span>
          <input className="field-in" placeholder="Customer’s full name" value={f.customerName} onChange={set('customerName')} /></label>
        <label className="nt-field"><span className="td-label">Customer phone *</span>
          <input className="field-in" type="tel" placeholder="+91 98765 43210" value={f.customerPhone} onChange={set('customerPhone')} /></label>
        <label className="nt-field"><span className="td-label">Customer email (optional)</span>
          <input className="field-in" type="email" placeholder="customer@company.com" value={f.customerEmail} onChange={set('customerEmail')} /></label>
        <label className="nt-field"><span className="td-label">Call received on (optional)</span>
          <input className="field-in" type="datetime-local" value={f.callReceivedAt} onChange={set('callReceivedAt')} /></label>
        <label className="nt-field"><span className="td-label">Subject *</span>
          <input className="field-in" placeholder="Short summary of the problem" value={f.subject} onChange={set('subject')} /></label>
        <label className="nt-field"><span className="td-label">Description</span>
          <textarea className="field-in nt-text" placeholder="What does the customer need?" value={f.body} onChange={set('body')} /></label>
        <FilePicker files={files} setFiles={setFiles} />

      </div></div>

      <div className="card"><div className="card-head"><h3>Assign to *</h3></div><div className="card-body">
        {pick ? <div className="nt-sel"><Av name={pick.name} /><div><b>{pick.name}</b><small>{ROLE[pick.role]} · {pick.zone || 'Head Office'}{pick.codes.length ? ' · URC ' + pick.codes.join(', ') : ''}</small></div>
          <button type="button" className="btn btn-outline" style={{ marginLeft: 'auto' }} onClick={() => setPick(null)}>Change</button></div>
          : <p className="muted small" style={{ marginBottom: 8 }}>Nobody selected yet.</p>}
        <input className="field-in wide-in" placeholder="Search by name, region or URC code" value={search} onChange={e => setSearch(e.target.value)} />
        <Hit r={searchHit} onSelect={() => { const u = users.find(x => x.id === searchHit.user?.id); if (u) setPick(u); }} />
        <div className="nt-pick">
          {GROUPS.map(([role, label]) => {
            const rows = users.filter(u => u.role === role && match(u));
            return rows.length ? <div key={role}><div className="nt-group">{label}</div>
              {rows.map(u => <button type="button" key={u.id} className={'nt-row' + (pick?.id === u.id ? ' on' : '')} onClick={() => setPick(u)}>
                <Av name={u.name} /><span className="nt-main"><span className="nt-name">{u.name}</span>
                  <span className="nt-meta"> · {u.zone || 'Head Office'}</span>
                  {u.codes.length > 0 && <span className="nt-codes">{u.codes.slice(0, 8).map(c => <span key={c} className="nt-chip">URC {c}</span>)}{u.codes.length > 8 && <span className="nt-chip">+{u.codes.length - 8}</span>}</span>}</span></button>)}</div> : null;
          })}
          {!users.some(match) && <div className="nt-empty">No one matches.</div>}
        </div>
      </div></div>
    </div>
    {err && <p className="err banner">{err}</p>}
    <div className="row" style={{ marginTop: 6 }}>
      <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Creating...' : 'Create ticket'}</button>
      <a className="btn btn-outline" href="#/tickets">Cancel</a>
    </div>
  </div>);
}