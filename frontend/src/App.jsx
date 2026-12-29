import { Attachments } from './Attachments.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { api, setToken } from './api.js';
import { exportTickets } from './exportTickets.js';
import NewTicket from './NewTicket.jsx';
const STATUS = { TRIAGE: 'Needs URC code', OPEN: 'Open', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved' };
const STATUS_BADGE = { TRIAGE: 'badge-warn', OPEN: 'badge-purple', IN_PROGRESS: 'badge-primary', RESOLVED: 'badge-success' };
const ROLE = { SUPERADMIN: 'Super admin', MANAGER_HO: 'MGMT HO', RM: 'Regional manager', TSE: 'Support engineer' };
const mgmt = s => String(s ?? '').replaceAll('Manager HO', 'MGMT HO');
const fmt = d => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const nameOf = e => { const n = (e || '').split('@')[0].replace(/[._\d]+/g, ' ').trim(); return n ? n.replace(/\b\w/g, c => c.toUpperCase()) : e; };
const initials = s => (s || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const idle = t => t.status !== 'RESOLVED' && Date.now() - new Date(t.last_activity_at) > 864e5;

const AVATAR_COLORS = ['#6e5dc6', '#0c66e4', '#1f845a', '#c9372c', '#e56910', '#206a83', '#ae4787'];
const colorFor = s => { let h = 0; for (const ch of s || '?') h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVATAR_COLORS[h % AVATAR_COLORS.length]; };
const Avatar = ({ name, big, sm }) => <span className={'avatar' + (big ? ' lg' : sm ? ' sm' : '')} style={{ background: colorFor(name) }} title={name}>{initials(name)}</span>;

const ICONS = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  ticket: <path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4v0a2 2 0 0 0 0-4V6H3z" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500" /><path d="M16 4.500a3.500 3.500 0 0 1 0 7M18 14.800c1.900.7 3.100 2.300 3.500 5.200" /></>,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />,
  search: <><circle cx="11" cy="11" r="6.500" /><path d="m20 20-4.200-4.200" /></>,
  out: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
};
const Icon = ({ n }) => <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[n]}</svg>;
const Pill = ({ status }) => <span className={'badge ' + STATUS_BADGE[status]}>{STATUS[status]}</span>;
const ExportBtn = ({ rows, file, sheet }) => (
  <button className="btn" style={{ marginLeft: 'auto', background: '#1f845a', color: '#fff' }} disabled={!rows.length}
    title="Download these tickets as an Excel file"
    onClick={() => exportTickets(rows, { file, sheet, status: STATUS, idle })}>Export Excel ({rows.length})</button>);
const Logo = () => <img src="/image.png" alt="PS QuickIT" className="brand-image" />;

function Login({ onLogin }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [err, setErr] = useState('');
  const [mode, setMode] = useState('login'); const [note, setNote] = useState('');   // login | forgot | sent
  const go = async () => { try { const d = await api('/login', 'POST', { email, password }); setToken(d.token); onLogin(d.user); } catch (e) { setErr(e.message); } };
  const forgot = async () => { try { const d = await api('/forgot-password', 'POST', { email }); setNote(d.message); setErr(''); setMode('sent'); } catch (e) { setErr(e.message); } };
  const back = () => { setMode('login'); setErr(''); setNote(''); };
  return (
    <div className="login-split">
      <section className="login-info">
        <div className="login-info-inner">
          <span className="login-eyebrow">PS QuickIT</span>
          <h2>Support desk, built for URC tickets</h2>
          <p className="login-lead">Every email to the support inbox becomes a ticket, reaches the right support engineer and is tracked until it is resolved.</p>
          <ul className="login-points">
            <li><b>Tickets from email</b><span>Customer mails turn into tickets automatically. Nothing is typed in twice.</span></li>
            <li><b>URC code routing</b><span>The URC code on a ticket decides which support engineer owns it.</span></li>
            <li><b>Zones and roles</b><span>Super admin, MGMT HO, Regional managers and Support engineers each see what they need.</span></li>
            <li><b>Never goes quiet</b><span>Tickets with no update in 24 hours are flagged and alert the owner's head.</span></li>
          </ul>
        </div>
        <div className="login-info-foot">&copy; PS QuickIT &middot; Support desk</div>
      </section>
      <section className="login-pane">
        <div className="login-card">
          <div className="brand"><div className="brand-container"><Logo /><div className="brand-sub">Support desk</div></div></div>
          {mode === 'login' && <>
            <h1>Sign in</h1>
            <input placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
            <input placeholder="Password (optional)" type="password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />
            <button className="btn btn-primary" onClick={go}>Sign in</button>
            <button type="button" className="notif-link" style={{ justifySelf: 'center' }} onClick={() => { setMode('forgot'); setErr(''); }}>Forgot password?</button>
            {err && <p className="err">{err}</p>}</>}
          {mode === 'forgot' && <>
            <h1>Forgot password</h1>
            <p className="muted small">Enter your account email. We will send you a link to choose a new password.</p>
            <input placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && forgot()} />
            <button className="btn btn-primary" onClick={forgot}>Send reset link</button>
            <button type="button" className="notif-link" style={{ justifySelf: 'center' }} onClick={back}>Back to sign in</button>
            {err && <p className="err">{err}</p>}</>}
          {mode === 'sent' && <>
            <h1>Check your email</h1>
            <p className="muted">{note}</p>
            <button className="btn btn-primary" onClick={back}>Back to sign in</button></>}
          <p className="login-foot">Secure sign-in &middot; PS QuickIT Support desk</p>
        </div>
      </section>
    </div>);
}

// opened from the link in the welcome / reset mail:  #/reset?token=...
function ResetPassword({ token }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const go = async () => {
    if (pw.length < 8) return setErr('Use at least 8 characters.');
    if (pw !== pw2) return setErr('The two passwords do not match.');
    try { await api('/reset-password', 'POST', { token, password: pw }); setDone(true); setErr(''); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="login-pane" style={{ minHeight: '100vh' }}>
      <div className="login-card">
        <div className="brand"><div className="brand-container"><Logo /><div className="brand-sub">Support desk</div></div></div>
        {done ? <>
          <h1>Password updated</h1>
          <p className="muted">You can now sign in with your new password.</p>
          <a className="btn btn-primary" href="#/dashboard">Go to sign in</a></> : <>
          <h1>Set your password</h1>
          <input placeholder="New password (at least 8 characters)" type="password" value={pw} onChange={e => setPw(e.target.value)} />
          <input placeholder="Repeat the new password" type="password" value={pw2} onChange={e => setPw2(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />
          <button className="btn btn-primary" onClick={go}>Save password</button>
          {err && <p className="err">{err}</p>}</>}
      </div>
    </div>);
}

const SCOL = { TRIAGE: '#e56910', OPEN: '#6e5dc6', IN_PROGRESS: '#0c66e4', RESOLVED: '#1f845a' };
const dayKey = d => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };

function Donut({ data, total }) {
  const R = 48, C = 2 * Math.PI * R; let off = 0;
  return (<svg viewBox="0 0 120 120" width="160" height="160">
    <circle cx="60" cy="60" r={R} fill="none" stroke="#eef0f3" strokeWidth="16" />
    {data.filter(d => d.v > 0).map(d => {
      const len = C * d.v / (total || 1);
      const el = <circle key={d.k} cx="60" cy="60" r={R} fill="none" stroke={d.c} strokeWidth="16"
        strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 60 60)"><title>{d.l}: {d.v}</title></circle>;
      off += len; return el;
    })}
    <text x="60" y="59" textAnchor="middle" fontSize="22" fontWeight="600" fill="#172b4d">{total}</text>
    <text x="60" y="75" textAnchor="middle" fontSize="10" fill="#626f86">tickets</text>
  </svg>);
}

function Trend({ rows }) {
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return d; });
  const data = days.map(d => { const k = dayKey(d); return { d, c: rows.filter(t => dayKey(t.created_at) === k).length, r: rows.filter(t => t.resolved_at && dayKey(t.resolved_at) === k).length }; });
  const max = Math.max(1, ...data.map(x => Math.max(x.c, x.r)));
  const W = 600, H = 200, P = 20, bw = (W - P * 2) / 14, ch = H - 44;
  return (<svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }}>
    {[0, .5, 1].map(f => <line key={f} x1={P} x2={W - P} y1={8 + ch * (1 - f)} y2={8 + ch * (1 - f)} stroke="#eef0f3" />)}
    <text x={2} y={12} fontSize="9" fill="#626f86">{max}</text>
    {data.map((x, i) => { const x0 = P + i * bw, h1 = ch * x.c / max, h2 = ch * x.r / max; return (<g key={i}>
      <rect x={x0 + 3} y={8 + ch - h1} width={bw / 2 - 4} height={h1} rx="2" fill="#0c66e4"><title>{x.d.toDateString()}: {x.c} created</title></rect>
      <rect x={x0 + bw / 2} y={8 + ch - h2} width={bw / 2 - 4} height={h2} rx="2" fill="#1f845a"><title>{x.d.toDateString()}: {x.r} resolved</title></rect>
      <text x={x0 + bw / 2} y={H - 10} textAnchor="middle" fontSize="9" fill="#626f86">{x.d.getDate()}</text></g>); })}
  </svg>);
}

function Dashboard() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api('/tickets').then(setRows); }, []);
  const n = f => rows.filter(f).length;
  const attention = rows.filter(t => t.status === 'TRIAGE' || idle(t));
  const total = rows.length, resolved = n(t => t.status === 'RESOLVED');
  const donut = Object.entries(STATUS).map(([k, l]) => ({ k, l, c: SCOL[k], v: n(t => t.status === k) }));
  const owners = Object.entries(rows.filter(t => t.status !== 'RESOLVED').reduce((m, t) => ((m[t.owner] = (m[t.owner] || 0) + 1), m), {}))
    .sort((a, b) => b[1] - a[1]);
  const topOwner = owners[0]?.[1] || 1;
  const kpi = (label, value, color, to, extra) => <a className="kpi kpi-link" href={'#/tickets' + (to ? '?status=' + to : '')} style={{ borderTopColor: color }} title={'View: ' + label}><div className="kpi-label">{label}</div><div className="kpi-value" style={extra}>{value}</div></a>;
  return (<div>
    <div className="page-head"><div><h1>Dashboard</h1><div className="subtitle">Ticket overview and performance</div></div></div>
    <div className="dash-kpis">
      {kpi('Total tickets', total, '#172b4d', '')}
      {kpi('Needs URC code', n(t => t.status === 'TRIAGE'), '#e56910', 'TRIAGE')}
      {kpi('Open', n(t => t.status === 'OPEN'), '#6e5dc6', 'OPEN')}
      {kpi('In progress', n(t => t.status === 'IN_PROGRESS'), '#0c66e4', 'IN_PROGRESS')}
      {kpi('No update in 24h', n(idle), '#c9372c', 'IDLE', n(idle) > 0 ? { color: '#c9372c' } : undefined)}
      {kpi('Resolved', `${resolved}${total ? ` · ${Math.round(resolved * 100 / total)}%` : ''}`, '#1f845a', 'RESOLVED')}
    </div>
    <div className="dash-grid">
      <div className="card"><div className="card-head"><h3>Tickets by status</h3></div><div className="card-body donut-wrap">
        <Donut data={donut} total={total} />
        <ul className="legend">{donut.map(d => <li key={d.k}><a className="legend-link" href={'#/tickets?status=' + d.k}><i style={{ background: d.c }} />{d.l}<b>{d.v}</b></a></li>)}</ul></div></div>
      <div className="card"><div className="card-head"><h3>Last 14 days</h3>
        <span className="legend-inline"><i style={{ background: '#0c66e4' }} />Created<i style={{ background: '#1f845a' }} />Resolved</span></div>
        <div className="card-body"><Trend rows={rows} /></div></div>
      <div className="card"><div className="card-head"><h3>Open tickets by owner</h3></div><div className="card-body">
        {owners.length === 0 && <p className="muted">No open tickets.</p>}
                <div style={{ maxHeight: 230, overflowY: 'auto' }}>{owners.map(([name, c]) => <a key={name} href={'#/tickets?owner=' + encodeURIComponent(name)} className="hbar" title={'Open tickets of ' + name}>
          <span className="cell-user"><Avatar name={name} sm />{name}</span>
          <div className="hbar-track"><div style={{ width: `${c * 100 / topOwner}%` }} /></div><b>{c}</b></a>)}</div></div></div>
        </div>
    <div className="card flush"><div className="card-head"><h3>Needs attention</h3><span className="count">{attention.length}</span><ExportBtn rows={attention} file="Needs-attention" sheet="Needs attention" /></div>
      {attention.length === 0 ? <div className="empty"><b>Nothing is waiting</b>New emails to the support inbox show up here.</div> : <TicketTable rows={attention} />}</div>
    <div className="card flush"><div className="card-head"><h3>Latest tickets</h3><a className="notif-link" href="#/tickets">View all</a><ExportBtn rows={rows.slice(0, 8)} file="Latest-tickets" sheet="Latest tickets" /></div>
      {rows.length === 0 ? <div className="empty"><b>No tickets yet</b></div> : <TicketTable rows={rows.slice(0, 8)} />}</div>
  </div>);
}
function TicketTable({ rows }) {
  return (<div className="scroll"><table className="table"><thead><tr><th>Ticket</th><th>Subject</th><th>Customer</th><th>URC</th><th>Owner</th><th>Status</th><th>Last update</th></tr></thead>
    <tbody>{rows.map(t => (
      <tr key={t.id} className="click" onClick={() => (location.hash = '/tickets/' + t.id)}>
        <td className="ticket-key">TKT-{t.id}</td>
        <td style={{ maxWidth: 360, fontWeight: 500 }}>{t.subject}</td>
        <td className="cell-muted">{t.customer_email}</td>
        <td className="cell-muted">{t.urc_code || '-'}</td>
        <td><span className="cell-user"><Avatar name={t.owner} sm /> {t.owner}</span></td>
        <td><Pill status={t.status} />{idle(t) && <span className="badge badge-danger pill-end">idle</span>}</td>
        <td className="cell-muted nowrap">{fmt(t.last_activity_at)}</td></tr>))}</tbody></table></div>);
}
const VIEWS = {
  MINE: ['My tickets', (t, me) => t.owner_id === me && t.status !== 'RESOLVED'],
  OTHERS: ['Assigned to others', t => t.assigned_by_me && t.status !== 'RESOLVED'],
  ATTENTION: ['Needs attention', t => t.status === 'TRIAGE' || idle(t)],
  IDLE: ['No update in 24h', idle],
};

const localDay = d => new Date(d).toLocaleDateString('en-CA');   // YYYY-MM-DD in your time zone

function Tickets({ query, f, user }) {
  const owner = new URLSearchParams(location.hash.split('?')[1] || '').get('owner');
  const [rows, setRows] = useState([]);
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  useEffect(() => { api('/tickets').then(setRows); }, []);
  const q = query.trim().toLowerCase();
  const shown = rows.filter(t => (!owner || (t.owner === owner && t.status !== 'RESOLVED')) &&
    (f === 'ALL' || (VIEWS[f] ? VIEWS[f][1](t, user.id) : t.status === f)) &&
    (!from || localDay(t.created_at) >= from) && (!to || localDay(t.created_at) <= to) &&
    (!q || `tkt-${t.id} ${t.subject} ${t.customer_email} ${t.urc_code || ''}`.toLowerCase().includes(q)));
  const label = f === 'ALL' ? 'All' : VIEWS[f]?.[0] || STATUS[f];
  const range = (from ? '-from-' + from : '') + (to ? '-to-' + to : '');
  const chips = [['ALL', 'All'], ...Object.entries(VIEWS).map(([k, v]) => [k, v[0]]), ...Object.entries(STATUS)];
  return (<div>
    <div className="page-head"><div><h1>Tickets</h1><div className="subtitle">{shown.length} ticket{shown.length === 1 ? '' : 's'}</div></div></div>
    <div className="toolbar">{chips.map(([k, l]) =>
      <button key={k} className={'zone-chip' + (f === k ? ' active' : '')} onClick={() => { location.hash = k === 'ALL' ? '/tickets' : '/tickets?status=' + k; }}>{l}</button>)}</div>
    <div className="toolbar">
      <label className="row">From <input type="date" className="field-in sm" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
      <label className="row">To <input type="date" className="field-in sm" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
      {(from || to) && <button className="btn btn-outline" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>}
      {owner && <button className="zone-chip active" onClick={() => { location.hash = '/tickets'; }}>Owner: {owner} ✕</button>}
      <ExportBtn rows={shown} file={'Tickets-' + label + range + (q ? '-search' : '')} sheet={label} />
    </div>
    <div className="card flush">{shown.length === 0
      ? <div className="empty"><b>No tickets found</b>No tickets match.</div> : <TicketTable rows={shown} />}</div>
  </div>);
}
function MentionBox({ value, onChange, enabled, placeholder }) {
  const ref = useRef(null);
  const [q, setQ] = useState(null); const [people, setPeople] = useState([]);
  useEffect(() => {
    setPeople([]);
    if (q === null) return;
    let live = true;
    api('/assign-search?q=' + encodeURIComponent(q.trim())).then(d => live && setPeople(d.people)).catch(() => {});
    return () => { live = false; };
  }, [q]);
  const type = e => {
    const { value: v, selectionStart: pos } = e.target;
    const m = v.slice(0, pos).match(/(?:^|\s)@([^@\s]*(?: [^@\s]*)?)$/);
    onChange(v); setQ(m ? m[1] : null);
  };
  const pick = name => {
    const pos = ref.current.selectionStart;
    const head = value.slice(0, pos).replace(/@[^@]*$/, () => '@' + name + ' ');
    onChange(head + value.slice(pos)); setQ(null);
    setTimeout(() => ref.current.setSelectionRange(head.length, head.length));
  };
  return (<div>
    <textarea ref={ref} placeholder={placeholder} value={value} onChange={type} />
    {enabled && people.length > 0 && <div className="pick-list">{people.map(u =>
      <button type="button" key={u.id} className="pick-row" onMouseDown={e => e.preventDefault()} onClick={() => pick(u.name)}>
        <b>{u.name}</b><small>{ROLE[u.role]}</small></button>)}</div>}
  </div>);
}

function Ticket({ id, user }) {
  const [t, setT] = useState(null); const [tab, setTab] = useState('note'); const [text, setText] = useState('');
  const [code, setCode] = useState(''); const [search, setSearch] = useState(''); const [found, setFound] = useState({ codes: [], people: [] }); const [err, setErr] = useState('');
  const load = () => api('/tickets/' + id).then(setT);
  useEffect(() => { load(); }, [id]);
  useEffect(() => { if (search) api('/assign-search?q=' + encodeURIComponent(search)).then(setFound); else setFound({ codes: [], people: [] }); }, [search]);
  if (!t) return null;
  const triage = t.status === 'TRIAGE', open = t.status !== 'RESOLVED';
  // who may work on this ticket: its owner, anyone above TSE level, and a TSE who created or reassigned it
  const canHandle = user.role !== 'TSE' || t.owner_id === user.id || !!t.handed_on;
  const canAct = open && canHandle;
  const run = async fn => { setErr(''); try { await fn(); setText(''); setSearch(''); setCode(''); load(); } catch (e) { setErr(e.message); } };
  const act = body => run(() => api(`/tickets/${id}/actions`, 'POST', body));
  const submit = () => tab === 'note' ? run(() => api(`/tickets/${id}/notes`, 'POST', { note: text })) : act({ action: 'update', note: text });
  const isMsg = e => ['NOTE', 'REPLY', 'CUSTOMER'].includes(e.type);
  const comments = t.events.filter(isMsg);
  const activity = t.events.filter(e => !isMsg(e));
  const steps = Object.entries(STATUS);
  const stepIdx = steps.findIndex(([k]) => k === t.status);
  // a closed ticket can be reopened: from Resolved you can go back to Open or In progress
  const canGo = { OPEN: t.status === 'RESOLVED', IN_PROGRESS: ['OPEN', 'RESOLVED'].includes(t.status), RESOLVED: ['OPEN', 'IN_PROGRESS'].includes(t.status) };
  const changeStatus = v => {
    if (v === 'OPEN') act({ action: 'reopen' });
    else if (v === 'IN_PROGRESS') act({ action: 'progress' });
    else if (v === 'RESOLVED') act({ action: 'resolve', note: tab === 'reply' ? text : '' });
  };
  return (<div>
    <a className="back" href="#/tickets">&lsaquo; Back to tickets</a>
    <div className="td-layout">
      <div className="td-main">
        <div className="card"><div className="card-body">
          <div className="td-head"><div style={{ flex: 1, minWidth: 0 }}>
            <div className="td-kicker">TKT-{t.id} · {t.urc_code ? 'URC code ' + t.urc_code : 'No URC code'}</div>
            <h1 className="td-title">{t.subject}</h1>
            <div className="td-muted">Opened by {nameOf(t.customer_email)} · via email · {fmt(t.created_at)}</div></div>
            <span className={'td-pill pill-' + t.status}>{STATUS[t.status]}</span></div>
          <pre className="td-msg">{t.body || '(empty message)'}</pre>
          {triage && canAct && <div className="row triage"><input className="field-in" placeholder="URC code from the customer" value={code} onChange={e => setCode(e.target.value)} />
            <button className="btn btn-primary" onClick={() => act({ action: 'addCode', urcCode: code })}>Add URC code</button>
            <button className="btn btn-outline" onClick={() => act({ action: 'keep' })}>Keep and wait</button></div>}
        </div></div>

        <Attachments ticketId={t.id} />

        <div className="card"><div className="card-body">
          <h3 className="row" style={{ marginBottom: 14 }}>Comments <span className="count">{comments.length}</span></h3>
          {comments.length === 0 && <p className="muted">No comments yet.</p>}
          {comments.map(c => { const cust = c.type === 'CUSTOMER'; const who = cust ? nameOf(t.customer_email) : c.actor;
            return <div key={c.id} className={'ct-item ' + (c.type === 'NOTE' ? 'internal' : cust ? 'customer' : 'public')}>
              <Avatar name={who} /><div className="ct-body"><div className="ct-item-head"><b>{who}</b><span className="ct-tag">{cust ? 'Customer' : ROLE[c.actor_role]}</span>
                <span className={'ct-vis ' + c.type}>{c.type === 'NOTE' ? 'Internal note · hidden from customer' : cust ? 'Customer reply · received by email' : 'Visible to customer · emailed'}</span><span className="ct-time">{fmt(c.created_at)}</span></div>
                <p className="ct-text">{c.note}</p></div></div>; })}
          {canHandle ? <div className="composer">
            <MentionBox value={text} onChange={setText} enabled={tab === 'note'}
              placeholder="Write a comment. Type @ to tag someone..." />
            <div className="foot"><span className="muted small">{tab === 'note' ? 'Only your team can see this note.' : 'This is sent to ' + t.customer_email + '.'}</span>
              <button className="btn btn-primary" onClick={submit}>Add</button></div>
            {err && <p className="err">{err}</p>}</div>
            : <p className="muted">Only the current owner, or the person who assigned this ticket, can comment on it.</p>}
        </div></div>

        <div className="card"><div className="card-body"><h3 style={{ marginBottom: 14 }}>Activity</h3>
          <ul className="timeline">{activity.map(e => <li key={e.id} className="tl-item"><span className="tl-dot" /><div><div className="tl-title"><b>{e.type[0] + e.type.slice(1).toLowerCase()}</b> {e.note}</div>
            <div className="tl-sub">{e.actor || 'System'} · {fmt(e.created_at)}</div></div></li>)}</ul></div></div>
      </div>

      <aside className="td-side">
        <div className="card"><div className="card-body"><h4>Status</h4>
          <div className="stepbar" aria-hidden="true">{steps.map(([k], i) => <i key={k} className={i <= stepIdx ? 'on' : ''} style={i <= stepIdx ? { background: SCOL[t.status] } : undefined} />)}</div>
          <select className="field-in status-select" value={t.status} disabled={!canHandle || triage} onChange={e => changeStatus(e.target.value)} aria-label="Ticket status">
            {steps.map(([k, l]) => <option key={k} value={k} disabled={k !== t.status && !canGo[k]}>{l}</option>)}
          </select>
          {err && !canHandle ? null : err && <p className="err">{err}</p>}
          <p className="td-note">{triage ? 'Add a URC code to move this ticket forward.' : open ? `Step ${stepIdx + 1} of ${steps.length}` : canHandle ? 'This ticket is resolved. Change the status to reopen it.' : 'This ticket is resolved.'}</p>
        </div></div>
        <div className="card"><div className="card-body"><h4>Details</h4>
          <div className="td-label">Customer</div>
          <div className="td-person"><Avatar name={nameOf(t.customer_email)} /><div style={{ minWidth: 0 }}><b>{nameOf(t.customer_email)}</b><div className="td-muted">{t.customer_email}</div></div></div>
          <div className="td-grid" style={{ marginTop: 14 }}>
            {t.customer_name && <div><div className="td-label">Name</div><div className="td-value">{t.customer_name}</div></div>}
            {t.customer_phone && <div><div className="td-label">Phone</div><div className="td-value">{t.customer_phone}</div></div>}
            {t.call_received_at && <div><div className="td-label">Call received</div><div className="td-value">{fmt(t.call_received_at)}</div></div>}
            <div><div className="td-label">URC code</div><div className="td-value">{t.urc_code || 'Missing'}</div></div>
            <div><div className="td-label">Received</div><div className="td-value">{fmt(t.created_at)}</div></div>
            <div><div className="td-label">Last update</div><div className="td-value">{fmt(t.last_activity_at)}</div></div>
            <div><div className="td-label">Source</div><div className="td-value">Support email</div></div></div></div></div>
        <div className="card"><div className="card-body"><h4>Assignment</h4>
          <div className="td-person"><Avatar name={t.owner} big /><div><b>{t.owner}</b><div className="td-muted">{ROLE[t.owner_role]}</div></div></div>
          {canAct && t.owner_id !== user.id && <button className="btn btn-outline btn-block" onClick={() => act({ action: 'assign', assignToUserId: user.id })}>Assign to me</button>}
          {canAct && <><input className="field-in wide-in" placeholder="Search a URC code or name, e.g. 22 or 22-Amit" value={search} onChange={e => setSearch(e.target.value)} />
            {found.codes.map(c => <div key={c.code} className="found"><span><b>URC {c.code}</b> <small>{c.zone} list</small><br />
              {c.holder ? <>{c.holder} <small>{ROLE[c.role]}{c.holder_zone ? ' · ' + c.holder_zone : ' · Head Office'}</small></> : <small>Not assigned to any TSE</small>}</span>
              {c.user_id && <button className="btn btn-outline" onClick={() => act({ action: 'assign', assignToUserId: c.user_id })}>Assign</button>}</div>)}
            {found.people.map(u => <div key={u.id} className="found"><span>{u.name}<small className="muted"> {ROLE[u.role]}{u.codes.length ? ' · URC ' + u.codes.join(', ') : ''}</small></span>
              <button className="btn btn-outline" onClick={() => act({ action: 'assign', assignToUserId: u.id })}>Assign</button></div>)}</>}
          {open && <p className="td-note">If nobody updates this ticket for 24 business hours, the owner's head is alerted.</p>}
        </div></div>
      </aside></div></div>);}

const REGIONS = ['North', 'South', 'East', 'West', 'Center'];
const parse = v => [...new Set(v.split(/[,\s]+/).filter(Boolean))];
const norm = v => parse(v).sort().join(',');

function RegionButtons({ catalog, value, onChange }) {
  return (<div className="region-btns">{REGIONS.map(r => {
    const free = catalog.filter(c => c.zone === r && !c.holder_id).map(c => c.code);
    return <button type="button" key={r} className="zone-chip" disabled={!free.length} title={`Add all free ${r} codes`}
      onClick={() => onChange([...new Set([...parse(value), ...free])].join(', '))}>+ {r} ({free.length} free)</button>;
  })}</div>);
}

function CodeEditor({ value, onSave }) {
  const [t, setT] = useState(value.join(', '));
  useEffect(() => setT(value.join(', ')), [value.join(',')]);
  const dirty = norm(t) !== [...value].sort().join(',');
  return (
    <div className="row">
      <input className="field-in sm" size="22" placeholder="e.g. 1, 2, 11" value={t} onChange={e => setT(e.target.value)} />
      {dirty && <button className="btn btn-primary" onClick={() => onSave(t)}>Save</button>}
    </div>
  );
}

function Users({ user }) {
  const [users, setUsers] = useState([]); const [zones, setZones] = useState([]); const [catalog, setCatalog] = useState([]); const [err, setErr] = useState('');
  const [ed, setEd] = useState(null); const [edErr, setEdErr] = useState('');
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'TSE', zoneId: user.role === 'RM' ? String(user.zone_id) : '', codes: '' });
  const load = () => { api('/users').then(setUsers); api('/urc-catalog').then(setCatalog); };
  useEffect(() => { load(); api('/zones').then(setZones); }, []);
  const roles = { SUPERADMIN: ['MANAGER_HO', 'RM', 'TSE'], MANAGER_HO: ['TSE', 'RM'], RM: ['TSE'], TSE: [] }[user.role];
  const create = async () => { try { await api('/users', 'POST', { ...f, zoneId: f.zoneId || null }); setErr(''); setF({ ...f, name: '', email: '', password: '', codes: '' }); load(); } catch (e) { setErr(e.message); } };
  const save = async (id, codes) => { try { await api(`/users/${id}/codes`, 'PUT', { codes }); setErr(''); load(); } catch (e) { setErr(e.message); } };
  const openEdit = u => { setEdErr(''); setEd({ id: u.id, name: u.name, email: u.email, role: u.role, password: '', zoneId: u.zone_id ? String(u.zone_id) : '' }); };
  const saveEdit = async () => {
    try { await api(`/users/${ed.id}`, 'PUT', { name: ed.name, email: ed.email, password: ed.password, zoneId: ed.zoneId || null }); setEd(null); setErr(''); load(); }
    catch (e) { setEdErr(e.message); }
  };
  const remove = async u => {
    if (!window.confirm(`Remove ${u.name} (${ROLE[u.role]})? Their URC codes become free.`)) return;
    try { await api(`/users/${u.id}`, 'DELETE'); setErr(''); load(); } catch (e) { setErr(e.message); }
  };
  return (
    <div>

      {roles.length > 0 && <div className="card"><div className="card-head"><h3>New user</h3></div><div className="card-body"><div className="form-grid">
        <input placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <input placeholder="Email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <input placeholder="Password" type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        <select value={f.role} onChange={e => setF({ ...f, role: e.target.value })}>{roles.map(r => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
        <select value={f.zoneId} onChange={e => setF({ ...f, zoneId: e.target.value })}><option value="">Head Office</option>{zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
        <button className="btn btn-primary" onClick={create}>Create user</button></div>
        {f.role === 'TSE' && <><input className="field-in wide-in" placeholder={f.zoneId ? 'URC codes (required): 1, 2, 11' : 'URC codes (optional for Head Office): type them or add a region below'} value={f.codes} onChange={e => setF({ ...f, codes: e.target.value })} />
         </>}
      </div></div>}
      <div className="card"><div className="card-head"><h3>URC directory</h3></div><div className="card-body">
        {REGIONS.map(r => <div key={r} className="region"><b>{r}</b><div className="codes">{catalog.filter(c => c.zone === r).map(c =>
          <span key={c.code} className={'code' + (c.holder_id ? ' taken' : '')} title={c.holder ? `Assigned to ${c.holder}` : 'Free'}>{c.code}</span>)}</div></div>)}
        <p className="muted small" style={{ marginTop: 10 }}>Filled chips are assigned to a TSE (hover to see who). The region lists are set in the backend file src/urcCodes.js.</p></div></div>
      {err && <p className="err banner">{err}</p>}
      <div className="card flush scroll"><table className="table"><thead><tr><th>Name</th><th>Role</th><th>Zone</th><th>URC codes</th><th></th></tr></thead>
        <tbody>{users.map(u => <tr key={u.id}><td><span className="cell-user"><Avatar name={u.name} /><span><span className="u-name">{u.name}</span><br /><span className="cell-muted">{u.email}</span></span></span></td>
          <td><span className="badge badge-neutral">{ROLE[u.role]}</span></td><td className="cell-muted nowrap">{u.zone || 'Head Office'}</td>
          <td>{u.role === 'RM' && <><span className="cell-muted">Region list</span><div>{u.pool.join(', ') || '-'}</div></>}
            {u.role === 'MANAGER_HO' && <><span className="cell-muted">Region lists</span><div>All regions ({REGIONS.join(', ')})</div></>}
            {u.role === 'TSE' && (user.role === 'TSE' ? u.codes.join(', ') || '-' : <CodeEditor value={u.codes} catalog={catalog} showRegions={!u.zone_id} onSave={c => save(u.id, c)} />)}</td>
          <td className="nowrap">{user.role === 'SUPERADMIN' && <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="btn btn-outline" onClick={() => openEdit(u)}>Edit</button>
            {u.role !== 'SUPERADMIN' && <button className="btn btn-danger" onClick={() => remove(u)}>Remove</button>}</div>}</td></tr>)}</tbody></table></div>
      {ed && <div className="modal-back" onClick={() => setEd(null)}><div className="modal card" onClick={e => e.stopPropagation()}>
        <div className="card-head"><h3>Edit {ROLE[ed.role]}</h3></div>
        <div className="card-body modal-form">
          <label>Name<input value={ed.name} onChange={e => setEd({ ...ed, name: e.target.value })} /></label>
          <label>Email<input value={ed.email} onChange={e => setEd({ ...ed, email: e.target.value })} /></label>
          <label>New password <small>(leave empty to keep the current one)</small><input type="password" value={ed.password} onChange={e => setEd({ ...ed, password: e.target.value })} /></label>
          {(ed.role === 'RM' || ed.role === 'TSE') && <label>Zone<select value={ed.zoneId} onChange={e => setEd({ ...ed, zoneId: e.target.value })}>
            {ed.role === 'TSE' && <option value="">Head Office</option>}{zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>}
          {edErr && <p className="err">{edErr}</p>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn btn-outline" onClick={() => setEd(null)}>Cancel</button><button className="btn btn-primary" onClick={saveEdit}>Save changes</button></div>
        </div></div></div>}
    </div>);
}

function Bell() {
  const [a, setA] = useState([]); const [open, setOpen] = useState(false);
  const load = () => api('/alerts').then(setA).catch(() => {});
  useEffect(() => { load(); const i = setInterval(load, 30000); return () => clearInterval(i); }, []);
  const unread = a.filter(x => !x.is_read).length;
  return (<div className="notif-wrap"><button className="icon-btn" aria-label="Alerts" onClick={() => setOpen(!open)}><Icon n="bell" />{unread > 0 && <span className="notif-badge">{unread}</span>}</button>
    {open && <div className="notif-panel"><div className="notif-head"><b>Alerts</b>{unread > 0 && <button className="notif-link" onClick={() => api('/alerts/read', 'POST').then(load)}>Mark all read</button>}</div>
      <div className="notif-list">
        {a.length === 0 && <div className="notif-empty">No alerts</div>}
        {a.map(x => <button key={x.id} className={'notif-item ' + (x.is_read ? 'read' : 'unread')} onClick={() => { setOpen(false); location.hash = '/tickets/' + x.ticket_id; }}>
          <span className="notif-dot" /><span><span className="notif-text">{x.message}</span><span className="notif-time">{fmt(x.created_at)}</span></span></button>)}</div></div>}</div>);
}

function useHash() {
  const [h, setH] = useState(location.hash.slice(1) || '/dashboard');
  useEffect(() => { const f = () => setH(location.hash.slice(1) || '/dashboard'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h;
}

export default function App() {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } });
  const [query, setQuery] = useState(''); const hash = useHash();
  const login = u => { localStorage.setItem('user', JSON.stringify(u)); setUser(u); };
  const logout = () => { setToken(null); localStorage.removeItem('user'); setUser(null); };
  if (hash.startsWith('/reset')) return <ResetPassword token={new URLSearchParams(hash.split('?')[1] || '').get('token')} />;
  if (!user) return <Login onLogin={login} />;
  const [path, qs = ''] = hash.split('?'); const [, page, id] = path.split('/');
  const filter = new URLSearchParams(qs).get('status') || 'ALL';
  const nav = (p, label, icon) => <a href={'#/' + p} className={'nav-item' + (page === p ? ' active' : '')}><Icon n={icon} />{label}</a>;
  const crumb = page === 'tickets' ? (id ? 'Ticket' : 'Tickets') : page === 'users' ? 'Users and codes' : 'Dashboard';
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><div className="brand-container"><Logo /><div className="brand-sub">Support desk</div></div></div>
        <div className="nav-section">Workspace</div>{nav('dashboard', 'Dashboard', 'grid')}{nav('tickets', 'Tickets', 'ticket')}
        {user.role !== 'TSE' && <><div className="nav-section">Administration</div>{nav('users', 'Users and codes', 'users')}</>}
        <div className="sidebar-footer">Tickets are created automatically from support mail.</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="crumbs">PS QuickIt &nbsp;/&nbsp; <strong>{crumb}</strong></div>
          <label className="search"><Icon n="search" /><input placeholder="Search tickets by number, subject or customer" value={query}
            onChange={e => { setQuery(e.target.value); if (page !== 'tickets' || id) location.hash = '/tickets'; }} /></label>
          <div className="top-actions">
          <a className="btn btn-primary" href="#/tickets/new">+ New ticket</a>
            <Bell />
            <div className="user-chip"><Avatar name={user.name} /><div className="who"><b>{user.name}</b><span>{ROLE[user.role]}</span></div></div>
            <button className="icon-btn" aria-label="Sign out" title="Sign out" onClick={logout}><Icon n="out" /></button>
          </div>
        </header>
            <main className="content">
          {page === 'tickets' && id === 'new' ? <NewTicket />
            : page === 'tickets' && id ? <Ticket key={id} id={id} user={user} />
             : page === 'tickets' ? <Tickets query={query} f={filter} user={user} />
            : page === 'users' ? <><div className="page-head"><div><h1>Users and codes</h1><div className="subtitle">Manage people and the URC codes each support engineer owns.</div></div></div><Users user={user} /></>
            : <Dashboard />}
        </main>
      </div>
    </div>);
}