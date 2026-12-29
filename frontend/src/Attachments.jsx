import React, { useEffect, useState } from 'react';
import { api } from './api.js';

const size = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

export const readFiles = files => Promise.all(files.map(file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve({ filename: file.name, contentType: file.type, data: String(r.result).split(',')[1] || '' });
  r.onerror = () => reject(new Error('Could not read ' + file.name));
  r.readAsDataURL(file);
})));

export function FilePicker({ files, setFiles }) {
  return (<div className="nt-field"><span className="td-label">Attachments (optional, 10 MB each, 25 MB total)</span>
    <input type="file" multiple onChange={e => { const added = [...e.target.files]; setFiles([...files, ...added]); e.target.value = ''; }} />
    {files.map((f, i) => <div key={i} className="found"><span>{f.name} <small>{size(f.size)}</small></span>
      <button type="button" className="btn btn-outline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button></div>)}
  </div>);
}

export function Attachments({ ticketId }) {
  const [list, setList] = useState([]); const [err, setErr] = useState('');
  useEffect(() => { api(`/tickets/${ticketId}/attachments`).then(setList).catch(e => setErr(e.message)); }, [ticketId]);
  const download = async id => {
    try {
      const a = await api('/attachments/' + id);
      const bytes = Uint8Array.from(atob(a.data), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: a.type }));
      const link = Object.assign(document.createElement('a'), { href: url, download: a.filename });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setErr(e.message); }
  };
  return (<div className="card"><div className="card-body">
    <h3 className="row" style={{ marginBottom: 10 }}>Attachments <span className="count">{list.length}</span></h3>
    {list.length === 0 && !err && <p className="muted">No attachments.</p>}
    {list.map(a => <div key={a.id} className="found"><span>{a.filename} <small>{size(a.size)}</small></span>
      <button type="button" className="btn btn-outline" onClick={() => download(a.id)}>Download</button></div>)}
    {err && <p className="err">{err}</p>}
  </div></div>);
}
